/** A block loading: its frame with flat grey bars at the size of the rows to come, no shimmer. */
export function LoadingBlock({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div className="grid gap-0 rounded-xl bg-card px-5 py-3" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-12 items-center gap-6 border-b border-rule last:border-0">
          <span className="skeleton h-4 w-40" />
          <span className="skeleton h-4 w-56 max-sm:hidden" />
          <span className="skeleton ml-auto h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
