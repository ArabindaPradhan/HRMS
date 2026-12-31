import { ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';

export default function SortableHeader({ label, column, sortBy, sortDir, onSort, className = '' }) {
  const active = sortBy === column;
  const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;

  return (
    <th className={`px-4 py-3 ${className}`}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide cursor-pointer hover:text-slate-900 transition ${
          active ? 'text-indigo-700' : 'text-slate-500'
        }`}
      >
        <span>{label}</span>
        <Icon className="w-3.5 h-3.5 shrink-0" />
      </button>
    </th>
  );
}
