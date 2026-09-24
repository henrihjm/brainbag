/** State-model: "Loading" — skeleton rows; the prior list stays visible on refetch. */
export default function NotesLoading() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading notes">
      <div className="h-8 w-48 animate-pulse rounded bg-neutral-100" />
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="h-10 animate-pulse rounded bg-neutral-100" />
      ))}
    </div>
  );
}
