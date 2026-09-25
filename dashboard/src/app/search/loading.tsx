/** State-model: "Loading" — skeleton rows while the server reads the store. */
export default function SearchLoading() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading">
      <div className="h-4 w-24 animate-pulse rounded bg-neutral-100" />
      <div className="h-11 animate-pulse rounded-md bg-neutral-100" />
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="h-16 animate-pulse rounded bg-neutral-100" />
      ))}
    </div>
  );
}
