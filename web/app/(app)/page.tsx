import { ChatView } from "@/components/chat-view";

export default async function NewChatPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  return <ChatView key={`new-${q ?? ""}`} initialQuestion={q} />;
}
