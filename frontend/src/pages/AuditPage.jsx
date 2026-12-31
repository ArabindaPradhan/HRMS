import { useEffect, useState } from 'react';
import { History, RefreshCw } from 'lucide-react';
import api from '../api/client';
import Pagination from '../components/Pagination';
import useResponsivePageSize from '../hooks/useResponsivePageSize';
import { Skeleton } from '../components/Skeleton';

function formatJson(value) {
  if (value === null || value === undefined) return '—';
  return JSON.stringify(value, null, 2);
}

export default function AuditPage() {
  const [events, setEvents] = useState([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit, limitIsAutomatic] = useResponsivePageSize({ rowHeight: 88, headerHeight: 0, minPageSize: 4 });
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [entityType, setEntityType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadEvents = async (targetPage = page, targetLimit = limit, targetEntity = entityType) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/audit', {
        params: {
          page: targetPage,
          limit: targetLimit,
          ...(targetEntity ? { entity_type: targetEntity } : {}),
        },
      });
      setEvents(res.data.events || []);
      setPagination(res.data.pagination || { page: targetPage, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load audit events');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEvents(page, limit, entityType);
  }, [page, limit, entityType]);

  useEffect(() => {
    if (page > pagination.totalPages) setPage(pagination.totalPages);
  }, [page, pagination.totalPages]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <History className="w-5 h-5 text-indigo-600" /> HR Audit Log
          </h2>
          <p className="text-sm text-slate-500 mt-1">Review account, team, task, leave, attendance, and policy changes.</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="audit-entity" className="sr-only">Filter by record type</label>
          <select
            id="audit-entity"
            value={entityType}
            onChange={(event) => { setEntityType(event.target.value); setPage(1); }}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
          >
            <option value="">All record types</option>
            <option value="user">Employees</option>
            <option value="team">Teams</option>
            <option value="task">Tasks</option>
            <option value="leave">Leaves</option>
            <option value="attendance">Attendance</option>
            <option value="attendance_regularization">Regularizations</option>
            <option value="hr_policy">Policies</option>
            <option value="time_log">Timers</option>
          </select>
          <button
            type="button"
            onClick={() => loadEvents(page, limit, entityType)}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">{error}</div>}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="max-h-[calc(100vh-330px)] min-h-[300px] overflow-auto divide-y divide-slate-100" aria-busy="true">
            {Array.from({ length: Math.min(limit, 8) }, (_, index) => (
              <article key={`audit-skeleton-${index}`} aria-hidden="true" className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-4">
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-3 w-1/4" />
                </div>
                <Skeleton className="mt-3 h-3.5 w-2/3" />
                <Skeleton className="mt-2 h-3 w-1/2" />
              </article>
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No audit events found.</div>
        ) : (
          <div className="max-h-[calc(100vh-330px)] min-h-[300px] overflow-auto divide-y divide-slate-100">
            {events.map((event) => (
              <article key={event.id} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{event.action}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {event.entity_type} {event.entity_id ? `#${event.entity_id}` : ''}
                      {' · '}{event.actor_name || 'System'}
                      {event.actor_email ? ` (${event.actor_email})` : ''}
                    </p>
                  </div>
                  <time className="text-xs text-slate-500" dateTime={event.created_at}>
                    {new Date(event.created_at).toLocaleString()}
                  </time>
                </div>
                {event.reason && <p className="mt-2 text-sm text-slate-700">Reason: {event.reason}</p>}
                {(event.before_data || event.after_data) && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-semibold text-indigo-700">Show change details</summary>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-3">
                      <div>
                        <p className="mb-1 text-[11px] font-semibold uppercase text-slate-500">Before</p>
                        <pre className="max-h-64 overflow-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{formatJson(event.before_data)}</pre>
                      </div>
                      <div>
                        <p className="mb-1 text-[11px] font-semibold uppercase text-slate-500">After</p>
                        <pre className="max-h-64 overflow-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{formatJson(event.after_data)}</pre>
                      </div>
                    </div>
                  </details>
                )}
              </article>
            ))}
          </div>
        )}
        <Pagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          limit={limit}
          limitIsAutomatic={limitIsAutomatic}
          onPageChange={setPage}
          onLimitChange={(nextLimit) => { setLimit(nextLimit); setPage(1); }}
        />
      </div>
    </div>
  );
}
