import { useEffect, useState } from 'react';
import { UserPlus, Search, Loader2 } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';
import Pagination from '../components/Pagination';

export default function EmployeesPage() {
  const { user } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [teams, setTeams] = useState([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(8);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'EMPLOYEE',
    designation: '',
    department: '',
    team_id: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = async (targetPage = page, targetLimit = limit) => {
    try {
      const params = { page: targetPage, limit: targetLimit };
      if (roleFilter) params.role = roleFilter;
      const [empRes, teamRes] = await Promise.all([api.get('/employees', { params }), api.get('/teams')]);
      setEmployees(empRes.data.employees || []);
      if (empRes.data.pagination) setPagination(empRes.data.pagination);
      setTeams(teamRes.data.teams || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load employees');
    }
  };

  useEffect(() => {
    loadData(page, limit);
  }, [page, limit, roleFilter]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      await api.post('/employees', {
        ...form,
        team_id: form.team_id ? Number(form.team_id) : null,
      });
      setForm({
        name: '',
        email: '',
        password: '',
        role: 'EMPLOYEE',
        designation: '',
        department: '',
        team_id: '',
      });
      setShowForm(false);
      setSuccess('Employee onboarded successfully.');
      await loadData();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to onboard employee');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActive = async (emp) => {
    setError('');
    setSuccess('');
    try {
      await api.patch(`/employees/${emp.id}`, { is_active: !emp.is_active });
      setSuccess(`${emp.name} is now ${!emp.is_active ? 'Active' : 'Inactive'}.`);
      await loadData();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update status');
    }
  };

  const handleDeactivate = async (emp) => {
    if (!confirm(`Deactivate ${emp.name}?`)) return;
    setError('');
    setSuccess('');
    try {
      await api.delete(`/employees/${emp.id}`);
      setSuccess(`${emp.name} deactivated.`);
      await loadData();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to deactivate employee');
    }
  };

  const filtered = employees.filter((e) => {
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      e.name.toLowerCase().includes(q) ||
      e.email.toLowerCase().includes(q) ||
      (e.employee_code || '').toLowerCase().includes(q);
    const matchesRole = !roleFilter || e.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Employee Directory</h2>
          <p className="text-sm text-slate-500">
            {user?.role === 'HR'
              ? `${employees.length} total employees across company teams`
              : `${employees.length} members in your team`}
          </p>
        </div>
        {user?.role === 'HR' && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            {showForm ? 'Close Form' : 'Onboard Employee'}
          </button>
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

      {user?.role === 'HR' && showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 shadow-xs"
        >
          <h3 className="font-semibold text-slate-900">Onboard New Employee</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              required
              placeholder="Full Name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <input
              required
              type="email"
              placeholder="Work Email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <input
              required
              minLength={12}
              type="password"
              placeholder="Initial Password (12+ chars)"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            >
              <option value="EMPLOYEE">Employee</option>
              <option value="TEAM_LEADER">Team Leader</option>
              <option value="HR">HR</option>
            </select>
            <input
              placeholder="Designation (e.g. Frontend Dev)"
              value={form.designation}
              onChange={(e) => setForm({ ...form, designation: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <select
              value={form.team_id}
              onChange={(e) => setForm({ ...form, team_id: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            >
              <option value="">-- Assign Team --</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs transition disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {submitting ? 'Creating...' : 'Create Employee'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name, email, or employee code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
          className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
        >
          <option value="">All Roles</option>
          <option value="HR">HR</option>
          <option value="TEAM_LEADER">Team Leader</option>
          <option value="EMPLOYEE">Employee</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col">
        <div className="overflow-auto h-[calc(100vh-330px)] min-h-[300px]">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 sticky top-0 z-10">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Designation</th>
              <th className="px-4 py-3">Team</th>
              <th className="px-4 py-3">Status</th>
              {user?.role === 'HR' && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                  No employees match your filters.
                </td>
              </tr>
            ) : (
              filtered.map((emp) => (
                <tr key={emp.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{emp.name}</p>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono">{emp.employee_code}</span> · {emp.email}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge value={emp.role} />
                  </td>
                  <td className="px-4 py-3 text-slate-600">{emp.designation || '—'}</td>
                  <td className="px-4 py-3 text-slate-600">{emp.team_name || 'Unassigned'}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                        emp.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {emp.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  {user?.role === 'HR' && (
                    <td className="px-4 py-3 text-right space-x-3">
                      <button
                        onClick={() => toggleActive(emp)}
                        className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
                      >
                        {emp.is_active ? 'Disable' : 'Enable'}
                      </button>
                      {emp.is_active && (
                        <button
                          onClick={() => handleDeactivate(emp)}
                          className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                        >
                          Deactivate
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
          </table>
        </div>
        <Pagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          limit={limit}
          onPageChange={(p) => setPage(p)}
          onLimitChange={(nextLimit) => { setLimit(nextLimit); setPage(1); }}
        />
      </div>
    </div>
  );
}
