import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function Pagination({ page, totalPages, total, limit = 8, limitIsAutomatic = false, onPageChange, onLimitChange }) {
  return (
    <div className="px-4 py-3 min-h-[50px] border-t border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 shrink-0">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          {total === 0 ? (
            'No records found'
          ) : totalPages <= 1 ? (
            <>
              Showing <strong className="text-slate-900">{total}</strong>{' '}
              {total === 1 ? 'record' : 'records'}
            </>
          ) : (
            <>
              Page <strong className="text-slate-900">{page}</strong> of{' '}
              <strong className="text-slate-900">{totalPages}</strong> · {total} total records
            </>
          )}
        </span>

        {onLimitChange && (
          <label className="inline-flex items-center gap-1.5 text-slate-500">
            <span>Rows:</span>
            <select
              value={limitIsAutomatic ? 'auto' : limit}
              onChange={(e) => onLimitChange(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}
              className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-800 font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="auto">Auto ({limit})</option>
              {[8, 10, 20, 50, 100].map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
