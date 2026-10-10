/**
 * Shown the moment a link is clicked, while the server renders the next page.
 * Every page here is rendered per request, so without this a click looked
 * like nothing happened.
 */
export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite" className="animate-[fade-in_200ms_ease-out]">
      <span className="sr-only">Loading…</span>
      <div className="mb-6 space-y-3">
        <div className="h-6 w-48 rounded-md bg-surface-2 animate-pulse" />
        <div className="h-4 w-full max-w-lg rounded-md bg-surface-2/70 animate-pulse" />
      </div>
      <div className="mb-4 flex gap-2">
        <div className="h-9 flex-1 rounded-lg bg-surface-2/70 animate-pulse" />
        <div className="hidden h-9 w-40 rounded-lg bg-surface-2/70 animate-pulse sm:block" />
      </div>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 border-b border-line px-4 py-3.5 last:border-0">
            <div className="size-2 rounded-full bg-surface-2" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 rounded bg-surface-2 animate-pulse" style={{ width: `${70 - ((i * 13) % 35)}%` }} />
              <div className="h-3 w-1/3 rounded bg-surface-2/60 animate-pulse" />
            </div>
            <div className="hidden h-3.5 w-20 rounded bg-surface-2/60 animate-pulse sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}
