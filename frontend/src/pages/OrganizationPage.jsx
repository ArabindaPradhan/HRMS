import { useEffect, useState } from 'react';
import { Network, RefreshCw, Users, GitBranch, List } from 'lucide-react';
import api from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { Skeleton } from '../components/Skeleton';

function OrgCard({ person }) {
  return (
    <div className="w-56 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs text-left hover:border-indigo-300 transition">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold text-slate-900">{person.name}</h3>
          <p className="truncate text-xs text-slate-600 mt-0.5">{person.designation || person.role.replace(/_/g, ' ')}</p>
        </div>
        <StatusBadge value={person.role} />
      </div>
      <p className="mt-2 pt-2 border-t border-slate-100 truncate text-[11px] text-slate-500">
        {[person.department, person.team_name].filter(Boolean).join(' · ') || 'Executive / Unassigned'}
      </p>
    </div>
  );
}

function TreeBranch({ person }) {
  const hasReports = person.reports && person.reports.length > 0;
  return (
    <div className="flex flex-col items-center">
      <OrgCard person={person} />
      {hasReports && (
        <>
          <div className="w-px h-5 bg-slate-300" />
          <div className="flex items-start gap-4 pt-4 border-t border-slate-300">
            {person.reports.map((child) => (
              <div key={child.id} className="flex flex-col items-center relative">
                <div className="w-px h-4 bg-slate-300 -mt-4" />
                <TreeBranch person={child} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ListNode({ person }) {
  return (
    <li>
      <article className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold text-slate-900 text-sm">{person.name}</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {person.designation || 'No designation'} · {[person.department, person.team_name].filter(Boolean).join(' · ') || 'Executive'}
          </p>
        </div>
        <StatusBadge value={person.role} />
      </article>
      {person.reports?.length > 0 && (
        <ul className="ml-5 mt-2.5 space-y-2.5 border-l-2 border-indigo-100 pl-4">
          {person.reports.map((report) => (
            <ListNode key={report.id} person={report} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function OrganizationPage() {
  const [hierarchy, setHierarchy] = useState([]);
  const [count, setCount] = useState(0);
  const [viewMode, setViewMode] = useState('TREE');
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

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Network className="h-5 w-5 text-indigo-600" />
            Organization Hierarchy
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Active reporting structure across Owner, Management, HR, Team Leaders, and Employees
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="mr-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <Users className="h-4 w-4" />
            {loading && hierarchy.length === 0 ? <Skeleton className="h-3.5 w-16" /> : `${count} people`}
          </span>
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('TREE')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                viewMode === 'TREE' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              Chart
            </button>
            <button
              type="button"
              onClick={() => setViewMode('LIST')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                viewMode === 'LIST' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              List
            </button>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading && hierarchy.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6" aria-busy="true">
          <div className="flex flex-col items-center gap-4">
            <Skeleton className="h-20 w-56 rounded-xl" />
            <Skeleton className="h-5 w-px rounded-none" />
            <div className="grid w-full grid-cols-1 justify-items-center gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => <Skeleton key={`org-skeleton-${index}`} className="h-20 w-full max-w-56 rounded-xl" />)}
            </div>
          </div>
        </div>
      ) : hierarchy.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No active employees have been added yet.
        </div>
      ) : viewMode === 'TREE' ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 overflow-x-auto">
          <div className="inline-flex min-w-full justify-center gap-8">
            {hierarchy.map((root) => (
              <TreeBranch key={root.id} person={root} />
            ))}
          </div>
        </div>
      ) : (
        <ul className="space-y-3">
          {hierarchy.map((person) => (
            <ListNode key={person.id} person={person} />
          ))}
        </ul>
      )}
    </div>
  );
}
