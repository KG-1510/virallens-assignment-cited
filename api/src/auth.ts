import bcrypt from "bcryptjs";
import { Router, type NextFunction, type Request, type Response } from "express";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { config, isProd } from "./config.js";
import { query } from "./db.js";
import { AppError } from "./errors.js";

const COOKIE = "session";
const WEEK_SECONDS = 60 * 60 * 24 * 7;
const secret = new TextEncoder().encode(config.JWT_SECRET);
// Compared against when the email is unknown, so login timing does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

const credentials = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

async function startSession(res: Response, userId: string) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${WEEK_SECONDS}s`)
    .sign(secret);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: isProd, path: "/", maxAge: WEEK_SECONDS * 1000 });
}

/** Every data route goes through this. The user id comes only from the signed cookie. */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const token = readCookie(req, COOKIE);
    if (!token) throw new Error("no session");
    const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
    if (!payload.sub) throw new Error("no subject");
    res.locals.userId = payload.sub;
    next();
  } catch {
    next(new AppError(401, "Please sign in."));
  }
}

export const userId = (res: Response): string => res.locals.userId as string;

// Small in-memory limiter. On serverless each instance has its own counter, so this slows
// brute force rather than stopping it; see README risks.
const attempts = new Map<string, { count: number; resetAt: number }>();
function rateLimit(req: Request, _res: Response, next: NextFunction) {
  const key = req.ip ?? "unknown";
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) attempts.set(key, { count: 1, resetAt: now + 60_000 });
  else if (++entry.count > 10) return next(new AppError(429, "Too many attempts. Try again in a minute."));
  next();
}

export const authRouter = Router();

authRouter.post("/signup", rateLimit, async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid input");
  const { email, password } = parsed.data;
  const hash = await bcrypt.hash(password, 12);
  const rows = await query<{ id: string }>(
    "insert into users (email, password_hash) values ($1, $2) on conflict (email) do nothing returning id",
    [email, hash],
  );
  const user = rows[0];
  if (!user) throw new AppError(409, "An account with this email already exists.");
  await startSession(res, user.id);
  res.status(201).json({ user: { id: user.id, email } });
});

authRouter.post("/login", rateLimit, async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) throw new AppError(401, "Wrong email or password.");
  const { email, password } = parsed.data;
  const rows = await query<{ id: string; password_hash: string }>("select id, password_hash from users where email = $1", [email]);
  const user = rows[0];
  const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) throw new AppError(401, "Wrong email or password.");
  await startSession(res, user.id);
  res.json({ user: { id: user.id, email } });
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: "lax", secure: isProd, path: "/" });
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (_req, res) => {
  const rows = await query<{ id: string; email: string }>("select id, email from users where id = $1", [userId(res)]);
  if (!rows[0]) throw new AppError(401, "Please sign in.");
  res.json({ user: rows[0] });
});
