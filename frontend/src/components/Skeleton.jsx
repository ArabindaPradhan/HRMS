export function Skeleton({ className = '' }) {
  return <span aria-hidden="true" className={`skeleton rounded-md ${className}`} />;
}

export function TableSkeletonRows({ rows = 8, columns = 5 }) {
  return Array.from({ length: rows }, (_, rowIndex) => (
    <tr key={`skeleton-row-${rowIndex}`} aria-hidden="true">
      {Array.from({ length: columns }, (_, columnIndex) => (
        <td key={`skeleton-cell-${rowIndex}-${columnIndex}`} className="px-4 py-3.5">
          <div className="space-y-2">
            <Skeleton className={`h-3.5 ${columnIndex === 0 ? 'w-3/4' : columnIndex % 2 ? 'w-1/2' : 'w-2/3'}`} />
            {(columnIndex === 0 || columnIndex === 1) && <Skeleton className="h-3 w-1/2" />}
          </div>
        </td>
      ))}
    </tr>
  ));
}

export function CardSkeleton({ className = '' }) {
  return (
    <div aria-hidden="true" className={`rounded-xl border border-slate-200 bg-white p-5 ${className}`}>
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="mt-3 h-3.5 w-4/5" />
      <Skeleton className="mt-2 h-3.5 w-3/5" />
    </div>
  );
}

export function StatCardSkeleton() {
  return (
    <div aria-hidden="true" className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="mt-3 h-8 w-1/4" />
      <Skeleton className="mt-2 h-3.5 w-3/4" />
    </div>
  );
}
