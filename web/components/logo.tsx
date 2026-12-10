/** The Cited mark: a citation marker, two brackets around the source they point to. */
export function Logo({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <path d="M11 6H6v20h5M21 6h5v20h-5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" />
      <circle cx="16" cy="16" r="3.4" fill="currentColor" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className ?? ""}`}>
      <Logo size={20} />
      Cited
    </span>
  );
}
