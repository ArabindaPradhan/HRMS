export default function StatusBadge({ value }) {
  const styles = {
    OWNER: 'bg-amber-100 text-amber-900',
    HR: 'bg-purple-100 text-purple-800',
    MANAGER: 'bg-cyan-100 text-cyan-800',
    JUNIOR_MANAGER: 'bg-teal-100 text-teal-800',
    TEAM_LEADER: 'bg-indigo-100 text-indigo-800',
    EMPLOYEE: 'bg-sky-100 text-sky-800',
    PENDING: 'bg-amber-100 text-amber-800',
    IN_PROGRESS: 'bg-blue-100 text-blue-800',
    COMPLETED: 'bg-emerald-100 text-emerald-800',
    APPROVED: 'bg-emerald-100 text-emerald-800',
    REJECTED: 'bg-rose-100 text-rose-800',
    WITHIN_TIME: 'bg-emerald-100 text-emerald-800',
    EXCEEDED: 'bg-rose-100 text-rose-800',
    HIGH: 'bg-rose-100 text-rose-700',
    MEDIUM: 'bg-amber-100 text-amber-700',
    LOW: 'bg-slate-100 text-slate-700',
    PRESENT: 'bg-emerald-100 text-emerald-800',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
        styles[value] || 'bg-slate-100 text-slate-700'
      }`}
    >
      {String(value || '').replace(/_/g, ' ')}
    </span>
  );
}
