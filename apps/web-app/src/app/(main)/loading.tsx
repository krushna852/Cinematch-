export default function Loading() {
  return (
    <div aria-busy="true" role="status">
      <span className="sr-only">Loading films…</span>
      <div className="panel p-5 sm:p-9" aria-hidden="true">
        <div className="skeleton h-11 w-11" />
        <div className="skeleton mt-3 h-8 w-1/2 max-w-72" />
        <div className="skeleton mt-3 h-4 w-3/4 max-w-96" />
      </div>
      <div className="movie-grid mt-6" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i}>
            <div className="skeleton aspect-[2/3]" />
            <div className="skeleton mt-2 h-4 w-3/4" />
            <div className="skeleton mt-2 h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}
