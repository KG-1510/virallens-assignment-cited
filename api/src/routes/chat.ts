import { Router, type Response } from "express";
import { z } from "zod";
import { userId } from "../auth.js";
import { query } from "../db.js";
import { AppError } from "../errors.js";
import { ANSWER_SYSTEM, NOT_FOUND, NOT_FOUND_MESSAGE, buildPrompt, condenseQuestion, finalizeAnswer, type Turn } from "../rag/answer.js";
import { streamText } from "../rag/gemini.js";
import { retrieve, type Retrieved } from "../rag/retrieve.js";

const body = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1, "Type a question.").max(2000, "Keep questions under 2,000 characters."),
});

type Citation = { n: number; chunkId: string; documentId: string; filename: string; version: number; unit: string; page: number; snippet: string };

const toCitation = (c: Retrieved, n: number): Citation => ({
  n,
  chunkId: c.id,
  documentId: c.documentId,
  filename: c.filename,
  version: c.version,
  unit: c.unit,
  page: c.pageStart,
  snippet: c.content.slice(0, 700),
});

type Step = { label: string; detail?: string };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const send = (res: Response, event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

export const chatRouter = Router();

chatRouter.get("/conversations", async (_req, res) => {
  const conversations = await query(
    `select id, title, updated_at as "updatedAt" from conversations where user_id = $1 order by updated_at desc limit 100`,
    [userId(res)],
  );
  res.json({ conversations });
});

chatRouter.get("/conversations/:id", async (req, res) => {
  const uid = userId(res);
  const id = String(req.params.id);
  if (!z.string().uuid().safeParse(id).success) throw new AppError(404, "Conversation not found.");
  const conv = await query(`select id, title from conversations where id = $1 and user_id = $2`, [id, uid]);
  if (!conv[0]) throw new AppError(404, "Conversation not found.");
  const messages = await query<{ citations: Citation[] }>(
    `select id, role, content, status, citations, steps from messages where conversation_id = $1 and user_id = $2 order by created_at`,
    [id, uid],
  );
  // Flag citations whose document has since been replaced by a newer version.
  const current = new Map(
    (await query<{ id: string; version: number }>("select id, version from documents where user_id = $1", [uid])).map((d) => [d.id, d.version]),
  );
  for (const m of messages) {
    m.citations = m.citations.map((c) => ({ ...c, superseded: (current.get(c.documentId) ?? c.version) > c.version }));
  }
  res.json({ conversation: conv[0], messages });
});

chatRouter.delete("/conversations/:id", async (req, res) => {
  const id = String(req.params.id);
  if (!z.string().uuid().safeParse(id).success) throw new AppError(404, "Conversation not found.");
  const rows = await query("delete from conversations where id = $1 and user_id = $2 returning id", [id, userId(res)]);
  if (!rows.length) throw new AppError(404, "Conversation not found.");
  res.json({ deleted: true });
});

chatRouter.post("/chat", async (req, res) => {
  const uid = userId(res);
  const parsed = body.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, "Type a question of up to 2,000 characters and try again.");
  const { message } = parsed.data;

  let conversationId = parsed.data.conversationId;
  if (conversationId) {
    const owned = await query("select 1 from conversations where id = $1 and user_id = $2", [conversationId, uid]);
    if (!owned.length) throw new AppError(404, "Conversation not found.");
  } else {
    const title = message.length > 60 ? `${message.slice(0, 57)}...` : message;
    conversationId = (await query<{ id: string }>("insert into conversations (user_id, title) values ($1, $2) returning id", [uid, title]))[0]!.id;
  }
  const history = (
    await query<Turn>(
      `select role, content from messages where conversation_id = $1 and user_id = $2 and status <> 'redacted'
        order by created_at desc limit 6`,
      [conversationId, uid],
    )
  ).reverse();
  await query("insert into messages (conversation_id, user_id, role, content) values ($1, $2, 'user', $3)", [conversationId, uid, message]);

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
  send(res, "conversation", { id: conversationId });

  // The thought chain: what the pipeline actually did, streamed as it happens and saved with the answer.
  const steps: Step[] = [];
  const step = (label: string, detail?: string) => {
    steps.push({ label, detail });
    send(res, "step", { label, detail });
  };

  const finish = async (status: string, text: string, citations: Citation[]) => {
    await query(
      "insert into messages (conversation_id, user_id, role, content, status, citations, steps) values ($1, $2, 'assistant', $3, $4, $5, $6)",
      [conversationId, uid, text, status, JSON.stringify(citations), JSON.stringify(steps)],
    );
    await query("update conversations set updated_at = now() where id = $1 and user_id = $2", [conversationId, uid]);
    send(res, "done", { status, content: text, citations, steps });
    res.end();
  };

  try {
    const question = await condenseQuestion(history, message);
    step("Understood the question", question !== message ? `Read as: "${question}"` : undefined);

    const { chunks, confident } = await retrieve(uid, question);
    const files = [...new Set(chunks.map((c) => c.filename))];
    step(
      "Searched your documents",
      chunks.length
        ? `Meaning and keyword search found ${plural(chunks.length, "passage")} in ${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more` : ""}`
        : "No passages matched",
    );
    if (!confident) {
      step("Stopped before answering", "Nothing was close enough to the question to answer from");
      return await finish("not_found", NOT_FOUND_MESSAGE, []);
    }

    step("Reading the passages", "Answering only from what they say");
    let raw = "";
    let streaming = false;
    for await (const token of streamText({ system: ANSWER_SYSTEM, prompt: buildPrompt(question, chunks) })) {
      raw += token;
      // Hold the first characters back until we know the model is not saying NOT_FOUND.
      if (!streaming && raw.length >= NOT_FOUND.length + 2) {
        if (raw.trimStart().toUpperCase().startsWith(NOT_FOUND)) continue;
        streaming = true;
        send(res, "token", { text: raw });
      } else if (streaming) {
        send(res, "token", { text: token });
      }
    }
    const final = finalizeAnswer(raw, chunks.length);
    step(
      "Checked the citations",
      final.status === "answered"
        ? `Every cited source exists: ${final.used.length} of ${plural(chunks.length, "passage")} used`
        : "The passages did not contain the answer, so none is given",
    );
    await finish(final.status, final.text, final.used.map((n) => toCitation(chunks[n - 1]!, n)));
  } catch (err) {
    const text = err instanceof AppError ? err.message : "Something went wrong while answering. Please try again.";
    if (!(err instanceof AppError)) console.error("chat failed:", (err as Error).message);
    send(res, "error", { message: text });
    res.end();
  }
});
