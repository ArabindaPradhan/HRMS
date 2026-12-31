import { useEffect, useState } from 'react';
import { Plus, Search, SlidersHorizontal, X, FolderKanban, Loader2 } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';
import Pagination from '../components/Pagination';
import SortableHeader from '../components/SortableHeader';
import useResponsivePageSize from '../hooks/useResponsivePageSize';
import { TableSkeletonRows } from '../components/Skeleton';
import FormModal from '../components/FormModal';

function formatDuration(seconds) {
  const mins = Math.floor((seconds || 0) / 60);
  const secs = (seconds || 0) % 60;
  return `${mins}m ${secs}s`;
}

export default function TasksPage() {
  const { user } = useAuth();
  const canManage = ['OWNER', 'HR', 'MANAGER', 'JUNIOR_MANAGER', 'TEAM_LEADER'].includes(user?.role);

  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit, limitIsAutomatic] = useResponsivePageSize();
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });

  const [adjustTask, setAdjustTask] = useState(null);
  const [newTargetMinutes, setNewTargetMinutes] = useState(60);
  const [savingTarget, setSavingTarget] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [sortBy, setSortBy] = useState('');
  const [sortDir, setSortDir] = useState('asc');
  const [showForm, setShowForm] = useState(false);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [projectForm, setProjectForm] = useState({ name: '', description: '' });

  const [form, setForm] = useState({
    title: '',
    description: '',
    assigned_to: '',
    project_id: '',
    target_minutes: 60,
    priority: 'MEDIUM',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
  const [submittingProject, setSubmittingProject] = useState(false);
  const [submittingTask, setSubmittingTask] = useState(false);

  const loadData = async (targetPage = page, targetLimit = limit) => {
    setLoading(true);
    try {
      const params = { page: targetPage, limit: targetLimit };
      if (statusFilter) params.status = statusFilter;
      if (priorityFilter) params.priority = priorityFilter;
      if (projectFilter) params.project_id = projectFilter;
      if (search.trim()) params.search = search.trim();
      if (sortBy) {
        params.sortBy = sortBy;
        params.sortDir = sortDir;
      }

      const [taskRes, projRes] = await Promise.all([
        api.get('/tasks', { params }),
        api.get('/projects'),
      ]);
      setTasks(taskRes.data.tasks || []);
      if (taskRes.data.pagination) setPagination(taskRes.data.pagination);
      setProjects(projRes.data.projects || []);

      if (canManage && employees.length === 0) {
        const empRes = await api.get('/employees', { params: { limit: 200 } });
        setEmployees(empRes.data.employees || []);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(page, limit);
  }, [page, limit, statusFilter, priorityFilter, projectFilter, search, sortBy, sortDir]);

  const handleSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
    setPage(1);
  };

  useEffect(() => {
    if (page > pagination.totalPages) setPage(pagination.totalPages);
  }, [page, pagination.totalPages]);

  const handleCreateProject = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmittingProject(true);
    try {
      await api.post('/projects', projectForm);
      setProjectForm({ name: '', description: '' });
      setShowProjectForm(false);
      setSuccess('Project created successfully.');
      await loadData(page);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to create project');
    } finally {
      setSubmittingProject(false);
    }
  };

  const handleAssign = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmittingTask(true);
    try {
      await api.post('/tasks', {
        ...form,
        assigned_to: Number(form.assigned_to),
        project_id: form.project_id ? Number(form.project_id) : null,
        target_minutes: Number(form.target_minutes),
      });
      setForm({ title: '', description: '', assigned_to: '', project_id: '', target_minutes: 60, priority: 'MEDIUM' });
      setShowForm(false);
      setSuccess('Task assigned successfully.');
      await loadData(1);
      setPage(1);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to assign task');
    } finally {
      setSubmittingTask(false);
    }
  };

  const openAdjustModal = (task) => {
    setAdjustTask(task);
    setNewTargetMinutes(task.target_minutes);
  };

  const handleSaveTargetTime = async (e) => {
    e.preventDefault();
    if (!adjustTask) return;
    setError('');
    setSuccess('');
    setSavingTarget(true);
    try {
      const targetVal = Math.max(1, Math.floor(Number(newTargetMinutes) || adjustTask.target_minutes));
      await api.patch(`/tasks/${adjustTask.id}`, { target_minutes: targetVal });
      setSuccess(`Updated "${adjustTask.title}" target time to ${targetVal} mins.`);
      setAdjustTask(null);
      await loadData(page);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update target time');
    } finally {
      setSavingTarget(false);
    }
  };

  const filtered = tasks.filter((t) => {
    const q = search.toLowerCase();
    return (
      !q ||
      t.title.toLowerCase().includes(q) ||
      (t.assignee_name || '').toLowerCase().includes(q) ||
      (t.project_name || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Projects &amp; Tasks</h2>
          <p className="text-sm text-slate-500">
            {canManage
              ? 'Organize tasks under projects, set target times, and adjust limits'
              : 'Your assigned tasks grouped by project and target vs. actual time'}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => { setShowProjectForm(true); setShowForm(false); }}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-xl text-sm font-semibold shadow-2xs cursor-pointer"
            >
              <FolderKanban className="w-4 h-4 text-indigo-600" />
              New Project
            </button>
            <button
              type="button"
              onClick={() => { setShowForm(true); setShowProjectForm(false); }}
              className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Assign Task
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
          {success}
        </div>
      )}

      {canManage && (
        <FormModal
          open={showProjectForm}
          title="Create Project"
          description="Add a project to organize related tasks."
          onClose={() => setShowProjectForm(false)}
          busy={submittingProject}
          maxWidth="max-w-2xl"
        >
        <form onSubmit={handleCreateProject} className="space-y-4">
          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              required
              placeholder="Project Name (e.g. Mobile App v2)"
              value={projectForm.name}
              onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <input
              placeholder="Short description"
              value={projectForm.description}
              onChange={(e) => setProjectForm({ ...projectForm, description: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={submittingProject} onClick={() => setShowProjectForm(false)} className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
              Close
            </button>
            <button
              type="submit"
              disabled={submittingProject}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs transition disabled:opacity-60 cursor-pointer"
            >
              {submittingProject && <Loader2 className="w-4 h-4 animate-spin" />}
              {submittingProject ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
        </FormModal>
      )}

      {canManage && (
        <FormModal
          open={showForm}
          title="Assign New Task"
          description="Choose an employee, set a target, and add optional project details."
          onClose={() => setShowForm(false)}
          busy={submittingTask}
          maxWidth="max-w-4xl"
        >
        <form onSubmit={handleAssign} className="space-y-4">
          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              required
              placeholder="Task Title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm md:col-span-2"
            />
            <select
              value={form.project_id}
              onChange={(e) => setForm({ ...form, project_id: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            >
              <option value="">-- Project (Optional) --</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              required
              value={form.assigned_to}
              onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            >
              <option value="">-- Assign Employee --</option>
              {employees
                .filter((e) => e.is_active && e.role !== 'HR')
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.employee_code}{e.role === 'TEAM_LEADER' ? ' · TL' : ''})
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              placeholder="Task description / instructions"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm md:col-span-2"
            />
            <input
              required
              type="number"
              min={5}
              placeholder="Target (mins)"
              value={form.target_minutes}
              onChange={(e) => setForm({ ...form, target_minutes: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <select
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            >
              <option value="LOW">Low Priority</option>
              <option value="MEDIUM">Medium Priority</option>
              <option value="HIGH">High Priority</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={submittingTask} onClick={() => setShowForm(false)} className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
              Close
            </button>
            <button
              type="submit"
              disabled={submittingTask}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs transition disabled:opacity-60 cursor-pointer"
            >
              {submittingTask && <Loader2 className="w-4 h-4 animate-spin" />}
              {submittingTask ? 'Assigning...' : 'Assign Task'}
            </button>
          </div>
        </form>
        </FormModal>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search tasks, projects, or assignees..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-10 pr-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
          />
        </div>
        <select
          value={projectFilter}
          onChange={(e) => { setProjectFilter(e.target.value); setPage(1); }}
          className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }}
          className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
        >
          <option value="">All Priorities</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="COMPLETED">Completed</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col">
        <div className="overflow-auto h-[calc(100vh-330px)] min-h-[300px]">
          <table className="w-full text-sm text-left" aria-busy={loading}>
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 sticky top-0 z-10">
            <tr>
              <SortableHeader label="Task & Project" column="title" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              <SortableHeader label="Assignee" column="assignee_name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              <SortableHeader label="Target / Progress" column="target_minutes" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              <th className="px-4 py-3">Time Status</th>
              <SortableHeader label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              {canManage && <th className="px-4 py-3 text-right">Adjust Target</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <TableSkeletonRows rows={Math.min(limit, 20)} columns={canManage ? 6 : 5} />
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                  No tasks found.
                </td>
              </tr>
            ) : (
              filtered.map((t) => {
                const targetSecs = Math.max(1, t.target_minutes * 60);
                const pct = Math.min(100, Math.round(((t.actual_seconds || 0) / targetSecs) * 100));
                const exceeded = t.time_status === 'EXCEEDED';

                return (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold text-slate-900">{t.title}</p>
                        <StatusBadge value={t.priority} />
                        {t.project_name && (
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-medium">
                            {t.project_name}
                          </span>
                        )}
                      </div>
                      {t.description && <p className="text-xs text-slate-500 mt-0.5">{t.description}</p>}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <p className="font-medium">{t.assignee_name}</p>
                      <p className="text-xs text-slate-400">By {t.assigned_by_name || 'System'}</p>
                    </td>
                    <td className="px-4 py-3 min-w-[180px]">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-mono text-slate-700">
                          {formatDuration(t.actual_seconds)} / {t.target_minutes}m
                        </span>
                        {t.is_timer_running && (
                          <span className="text-emerald-600 font-semibold animate-pulse">● Live</span>
                        )}
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${exceeded ? 'bg-rose-500' : 'bg-indigo-600'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={t.time_status} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={t.status} />
                    </td>
                    {canManage && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openAdjustModal(t)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white text-slate-700 border border-slate-300 rounded-lg hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 shadow-2xs transition cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          Adjust Time
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
          </table>
        </div>
        <Pagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          limit={limit}
          limitIsAutomatic={limitIsAutomatic}
          onPageChange={(p) => setPage(p)}
          onLimitChange={(nextLimit) => { setLimit(nextLimit); setPage(1); }}
        />
      </div>

      {/* Adjust Target Time Modal */}
      {adjustTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 px-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-6">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Adjust Target Time</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {adjustTask.title} · {adjustTask.assignee_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTask(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTargetTime} className="space-y-4">
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <span className="text-slate-500">Current Target</span>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{adjustTask.target_minutes} mins</p>
                </div>
                <div>
                  <span className="text-slate-500">Tracked So Far</span>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{formatDuration(adjustTask.actual_seconds)}</p>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                  New Target Time (minutes)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={10000}
                  value={newTargetMinutes}
                  onChange={(e) => setNewTargetMinutes(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold"
                />
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {[-15, -5, 5, 10, 15, 30].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => setNewTargetMinutes((prev) => Math.max(1, (Number(prev) || 0) + delta))}
                      className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 cursor-pointer"
                    >
                      {delta > 0 ? `+${delta}m` : `${delta}m`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setAdjustTask(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={savingTarget} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer">
                  {savingTarget && <Loader2 className="h-4 w-4 animate-spin" />}
                  {savingTarget ? 'Saving...' : 'Save Target Time'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
