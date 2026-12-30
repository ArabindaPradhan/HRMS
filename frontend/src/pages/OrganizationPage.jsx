import { useEffect, useState } from 'react';
import { Network, RefreshCw, Users } from 'lucide-react';
import api from '../api/client';
import StatusBadge from '../components/StatusBadge';

function PersonNode({ person, depth = 0 }) {
  return (
    <li className="relative">
      <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate font-semibold text-slate-900">{person.name}</h3>
            <p className="mt-0.5 text-sm text-slate-600">{person.designation || 'No designation set'}</p>
            <p className="mt-1 text-xs text-slate-500">
              {[person.department, person.team_name].filter(Boolean).join(' · ') || 'No department or team assigned'}
            </p>
          </div>
          <StatusBadge value={person.role} />
        </div>
      </article>
      {person.reports?.length > 0 && (
        <ul className="ml-4 mt-3 space-y-3 border-l-2 border-indigo-100 pl-4 sm:ml-6 sm:pl-6">
          {person.reports.map((report) => <PersonNode key={report.id} person={report} depth={depth + 1} />)}
        </ul>
      )}
    </li>
  );
}

export default function OrganizationPage() {
  const [hierarchy, setHierarchy] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/organization/hierarchy');
      setHierarchy(response.data.hierarchy || []);
      setCount((response.data.people || []).length);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not load the organization hierarchy.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-indigo-700">
            <Network className="h-5 w-5" />
            <span className="text-xs font-semibold uppercase tracking-wide">Company directory</span>
          </div>
          <h2 className="mt-1 text-xl font-bold text-slate-900">Organization hierarchy</h2>
          <p className="mt-1 text-sm text-slate-500">Active people and their reporting lines.</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-sm text-slate-500"><Users className="h-4 w-4" />{count} people</span>
          <button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </header>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
      {loading && hierarchy.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading hierarchy…</div>
      ) : hierarchy.length ? (
        <ul className="space-y-4">
          {hierarchy.map((person) => <PersonNode key={person.id} person={person} />)}
        </ul>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No active employees have been added yet.
        </div>
      )}
    </div>
  );
}
