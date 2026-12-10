const STYLES: Record<string, { label: string; color: string }> = {
  pdf: { label: "PDF", color: "#e5484d" },
  docx: { label: "DOC", color: "#2b7de9" },
  pptx: { label: "PPT", color: "#e8590c" },
  md: { label: "MD", color: "#8e4ec6" },
  txt: { label: "TXT", color: "#7d7d7d" },
};

export const kindOf = (filename: string) => filename.toLowerCase().split(".").pop() ?? "";

/** A file-type badge shaped like a page with a folded corner, coloured per format. */
export function FileIcon({ kind, size = 28 }: { kind: string; size?: number }) {
  const style = STYLES[kind] ?? { label: "FILE", color: "#7d7d7d" };
  return (
    <svg width={size * 0.82} height={size} viewBox="0 0 23 28" className="shrink-0" role="img" aria-label={`${style.label} file`}>
      <path d="M2.5 1h12L21.5 8v17a2 2 0 0 1-2 2h-17a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Z" fill="var(--bg)" stroke="var(--border-strong)" />
      <path d="M14.5 1v5a2 2 0 0 0 2 2h5" fill="none" stroke="var(--border-strong)" />
      <rect x="0" y="13" width="23" height="10" rx="2" fill={style.color} />
      <text x="11.5" y="20.4" textAnchor="middle" fontSize="6.6" fontWeight="700" fill="#fff" fontFamily="var(--font-geist-sans), sans-serif" letterSpacing="0.2">
        {style.label}
      </text>
    </svg>
  );
}
