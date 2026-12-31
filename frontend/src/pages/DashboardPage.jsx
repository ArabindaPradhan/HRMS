import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  CheckCircle2,
  AlertTriangle,
  Clock,
  CalendarOff,
  ArrowRight,
  Activity,
  Database,
  Trash2,
  Loader2,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatCard from '../components/StatCard';
import StatusBadge from '../components/StatusBadge';
import ConfirmModal from '../components/ConfirmModal';
import { Skeleton, StatCardSkeleton } from '../components/Skeleton';

function formatDuration(seconds) {
  const hrs = Math.floor((seconds || 0) / 3600);
  const mins = Math.floor(((seconds || 0) % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const isOwner = user?.role === 'OWNER';
  const [summary, setSummary] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [sampleStatus, setSampleStatus] = useState(null);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [removeModalOpen, setRemoveModalOpen] = useState(false);
  const [sampleNotice, setSampleNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const reqs = [api.get('/reports/summary'), api.get('/tasks'), api.get('/leaves')];
      if (isOwner) reqs.push(api.get('/sample-data/status'));
      const [sumRes, taskRes, leaveRes, sampleRes] = await Promise.all(reqs);
      setSummary(sumRes.data.summary);
      setTasks((taskRes.data.tasks || []).slice(0, 5));
      setLeaves((leaveRes.data.leaves || []).slice(0, 5));
      if (sampleRes) setSampleStatus(sampleRes.data);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [isOwner]);

  const handleLoadSample = async () => {
    setError('');
    setSampleNotice('');
    setSampleBusy(true);
    try {
      const res = await api.post('/sample-data/load');
      setSampleStatus(res.data);
      setSampleNotice('Sample teams, employees, projects, and tasks loaded.');
      await loadDashboard();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load sample data');
    } finally {
      setSampleBusy(false);
    }
  };

  const handleRemoveSample = async () => {
    setError('');
    setSampleNotice('');
    setSampleBusy(true);
    try {
      await api.delete('/sample-data');
      setSampleStatus({
        loaded: false,
        counts: { users: 0, teams: 0, projects: 0, tasks: 0, leaves: 0, regularizations: 0, attendance: 0 },
      });
      setRemoveModalOpen(false);
      setSampleNotice('Sample data removed. All manual company records were preserved.');
      await loadDashboard();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to remove sample data');
    } finally {
      setSampleBusy(false);
    }
  };

  const completedTotal = summary?.completed_tasks || 0;
  const withinPct = completedTotal
    ? Math.round(((summary?.within_time_tasks || 0) / completedTotal) * 100)
    : 100;

  return (
    <div className="space-y-4">
      {/* Hero Banner */}
      <div className="bg-gradient-to-r from-indigo-600 to-slate-900 rounded-xl px-5 py-4 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-sm">
        <div>
          <div className="flex items-center gap-2 text-xs text-indigo-200 font-medium mb-1">
            <span>{user?.team_name ? `Team: ${user.team_name}` : 'Company Workspace'}</span>
            <span>·</span>
            <span>{user?.designation || user?.role}</span>
          </div>
          <h2 className="text-2xl font-bold">Welcome back, {user?.name}</h2>
          <p className="text-sm text-indigo-100 mt-1">
            {user?.role === 'OWNER' && 'Full company control across hierarchy, workforce, teams, tasks, and policies.'}
            {user?.role === 'HR' && 'Monitor company workforce, attendance, leaves, and task delivery.'}
            {(user?.role === 'MANAGER' || user?.role === 'JUNIOR_MANAGER') && 'Oversee your reporting hierarchy, tasks, and approvals.'}
            {user?.role === 'TEAM_LEADER' && 'Track your team’s active timers, target times, and leave approvals.'}
            {user?.role === 'EMPLOYEE' && 'Review your assigned tasks, time performance, attendance, and leaves.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/tasks"
            className="px-4 py-2 rounded-xl bg-white text-indigo-700 text-xs font-semibold hover:bg-indigo-50 transition"
          >
            View Tasks
          </Link>
          <Link
            to="/leaves"
            className="px-4 py-2 rounded-xl bg-white/15 text-white text-xs font-semibold hover:bg-white/25 transition"
          >
            {user?.role === 'EMPLOYEE' ? 'Apply Leave' : 'Review Leaves'}
          </Link>
        </div>
      </div>

      {sampleNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
          {sampleNotice}
        </div>
      )}

      {/* Owner-only Sample Data Sandbox Control */}
      {isOwner && loading && !sampleStatus && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4" aria-busy="true">
          <div className="space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3.5 w-80 max-w-full" />
          </div>
          <Skeleton className="h-9 w-36 rounded-xl" />
        </div>
      )}
      {isOwner && sampleStatus && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600 shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {sampleStatus.loaded ? 'Sample Data Active' : 'Sample Data'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {sampleStatus.loaded
                  ? `${sampleStatus.counts.users} users · ${sampleStatus.counts.teams} teams · ${sampleStatus.counts.tasks} tasks · ${sampleStatus.counts.attendance || 0} attendance · ${sampleStatus.counts.regularizations || 0} regularizations loaded.`
                  : 'Load demo teams, Team Leaders, employees, projects, tasks, attendance, regularizations, leaves, and a stale timer to preview all workflows.'}
              </p>
            </div>
          </div>

          {sampleStatus.loaded ? (
            <button
              type="button"
              disabled={sampleBusy}
              onClick={() => setRemoveModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs transition disabled:opacity-60 cursor-pointer"
            >
              {sampleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              {sampleBusy ? 'Removing...' : 'Remove Sample Data'}
            </button>
          ) : (
            <button
              type="button"
              disabled={sampleBusy}
              onClick={handleLoadSample}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition disabled:opacity-60 cursor-pointer"
            >
              {sampleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
              {sampleBusy ? 'Loading...' : 'Load Sample Data'}
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* KPI Grid */}
      {summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title="Active &amp; Total Tasks"
            value={summary.total_tasks}
            subtitle={`${summary.in_progress_tasks} in progress · ${summary.active_timers} live timer(s)`}
            icon={Clock}
            accent="indigo"
          />
          <StatCard
            title="Completed Within Time"
            value={summary.within_time_tasks}
            subtitle={`${withinPct}% on-time rate (${completedTotal} completed)`}
            icon={CheckCircle2}
            accent="emerald"
          />
          <StatCard
            title="Target Time Exceeded"
            value={summary.exceeded_tasks}
            subtitle="Completed over target limit"
            icon={AlertTriangle}
            accent="rose"
          />
          {user?.role === 'EMPLOYEE' ? (
            <StatCard
              title="Pending Leaves"
              value={summary.pending_leaves}
              subtitle={`${summary.today_attendance > 0 ? 'Checked in today' : 'Not checked in today'}`}
              icon={CalendarOff}
              accent="amber"
            />
          ) : (
            <StatCard
              title="Active Workforce"
              value={summary.total_employees}
              subtitle={`${summary.today_attendance} checked in · ${summary.pending_leaves} pending leaves`}
              icon={Users}
              accent="amber"
            />
          )}
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <StatCardSkeleton key={i} />)}
        </div>
      ) : (
        <div role="status" className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
          Dashboard summary is unavailable right now.
        </div>
      )}

      {/* Performance Bar */}
      {summary && completedTotal > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-sm mb-2">
            <span className="font-semibold text-slate-800">Task Time Delivery Rate</span>
            <span className="text-xs font-semibold text-emerald-600">{withinPct}% Within Target Time</span>
          </div>
          <div className="w-full h-2.5 bg-rose-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all"
              style={{ width: `${withinPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Two-Column Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent Tasks */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <h3 className="font-semibold text-slate-900 flex items-center gap-2 text-sm">
              <Activity className="w-4 h-4 text-indigo-600" />
              Recent Tasks
            </h3>
            <Link to="/tasks" className="text-xs font-medium text-indigo-600 hover:underline flex items-center gap-1">
              All Tasks <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          {loading ? (
            <div className="space-y-4 py-2" aria-busy="true">
              {[1, 2, 3].map((index) => (
                <div key={`dashboard-task-${index}`} className="space-y-2 border-b border-slate-100 pb-3">
                  <Skeleton className="h-4 w-3/5" />
                  <Skeleton className="h-3 w-4/5" />
                </div>
              ))}
            </div>
          ) : tasks.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">No tasks found.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[220px] overflow-y-auto pr-1">
              {tasks.map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{t.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t.assignee_name} · Target {t.target_minutes}m · Actual {formatDuration(t.actual_seconds)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge value={t.time_status} />
                    <StatusBadge value={t.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Leaves */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <h3 className="font-semibold text-slate-900 flex items-center gap-2 text-sm">
              <CalendarOff className="w-4 h-4 text-amber-600" />
              Recent Leave Requests
            </h3>
            <Link to="/leaves" className="text-xs font-medium text-indigo-600 hover:underline flex items-center gap-1">
              All Leaves <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          {loading ? (
            <div className="space-y-4 py-2" aria-busy="true">
              {[1, 2, 3].map((index) => (
                <div key={`dashboard-leave-${index}`} className="space-y-2 border-b border-slate-100 pb-3">
                  <Skeleton className="h-4 w-3/5" />
                  <Skeleton className="h-3 w-2/5" />
                </div>
              ))}
            </div>
          ) : leaves.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">No leave requests yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[220px] overflow-y-auto pr-1">
              {leaves.map((l) => (
                <div key={l.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {l.employee_name} <span className="text-xs text-slate-400">({l.leave_type})</span>
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {String(l.start_date).slice(0, 10)} → {String(l.end_date).slice(0, 10)}
                    </p>
                  </div>
                  <StatusBadge value={l.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={removeModalOpen}
        title="Remove Sample Data?"
        message="This will remove only the loaded sample teams, employees, projects, tasks, attendance, regularizations, and leaves. Your manually created company records will remain untouched."
        confirmLabel={sampleBusy ? 'Removing...' : 'Remove Sample Data'}
        busy={sampleBusy}
        onConfirm={handleRemoveSample}
        onCancel={() => setRemoveModalOpen(false)}
      />
    </div>
  );
}
