import { DocumentViewer } from "@/components/document-viewer";

export const metadata = { title: "Document · Cited" };

export default async function ViewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ c?: string; p?: string }> }) {
  const [{ id }, { c, p }] = await Promise.all([params, searchParams]);
  const page = Number(p);
  return <DocumentViewer id={id} chunkId={c} page={Number.isInteger(page) && page > 0 ? page : undefined} />;
}
