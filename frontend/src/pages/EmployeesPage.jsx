import { useEffect, useState } from 'react';
import { UserPlus, Search, Loader2, Pencil, X } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';
import Pagination from '../components/Pagination';
import ConfirmModal from '../components/ConfirmModal';
import FormModal from '../components/FormModal';
import SortableHeader from '../components/SortableHeader';
import useResponsivePageSize from '../hooks/useResponsivePageSize';
import { TableSkeletonRows } from '../components/Skeleton';

const ALL_ROLES = ['OWNER', 'HR', 'MANAGER', 'JUNIOR_MANAGER', 'TEAM_LEADER', 'EMPLOYEE'];
const HR_ASSIGNABLE_ROLES = ['MANAGER', 'JUNIOR_MANAGER', 'TEAM_LEADER', 'EMPLOYEE'];
const ROLE_RANK = {
  OWNER: 5,
  HR: 4,
  MANAGER: 3,
  JUNIOR_MANAGER: 2,
  TEAM_LEADER: 1,
  EMPLOYEE: 0,
};

export default function EmployeesPage() {
  const { user } = useAuth();
  const isOwner = user?.role === 'OWNER';
  const canOnboard = isOwner || user?.role === 'HR';

  const [employees, setEmployees] = useState([]);
  const [allManagers, setAllManagers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit, limitIsAutomatic] = useResponsivePageSize();
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [sortBy, setSortBy] = useState('id');
  const [sortDir, setSortDir] = useState('asc');
  const [showForm, setShowForm] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'EMPLOYEE',
    designation: '',
    department: '',
    team_id: '',
    manager_id: '',
  });

  const [editingEmp, setEditingEmp] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    role: 'EMPLOYEE',
    designation: '',
    department: '',
    team_id: '',
    manager_id: '',
  });

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deactivateEmp, setDeactivateEmp] = useState(null);
  const [deactivating, setDeactivating] = useState(false);

  const loadData = async (targetPage = page, targetLimit = limit) => {
    setLoading(true);
    try {
      const params = { page: targetPage, limit: targetLimit, sortBy, sortDir };
      if (roleFilter) params.role = roleFilter;
      if (activeFilter) params.active = activeFilter;
      if (search.trim()) params.search = search.trim();
      const requests = [api.get('/employees', { params }), api.get('/teams')];
      if (canOnboard) {
        requests.push(api.get('/employees', { params: { limit: 200, active: 'true' } }));
      }
      const [empRes, teamRes, mgrRes] = await Promise.all(requests);
      setEmployees(empRes.data.employees || []);
      if (empRes.data.pagination) setPagination(empRes.data.pagination);
      setTeams(teamRes.data.teams || []);
      if (mgrRes) setAllManagers(mgrRes.data.employees || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load employees');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(page, limit);
  }, [page, limit, roleFilter, activeFilter, search, sortBy, sortDir]);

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

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      await api.post('/employees', {
        ...form,
        team_id: form.team_id ? Number(form.team_id) : null,
        manager_id: form.manager_id ? Number(form.manager_id) : null,
      });
      setForm({
        name: '',
        email: '',
        password: '',
        role: 'EMPLOYEE',
        designation: '',
        department: '',
        team_id: '',
        manager_id: '',
      });
      setShowForm(false);
      setSuccess('Employee onboarded successfully.');
      await loadData(1, limit);
      setPage(1);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to onboard employee');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (emp) => {
    setEditingEmp(emp);
    setEditForm({
      name: emp.name || '',
      role: emp.role || 'EMPLOYEE',
      designation: emp.designation || '',
      department: emp.department || '',
      team_id: emp.team_id ? String(emp.team_id) : '',
      manager_id: emp.manager_id ? String(emp.manager_id) : '',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingEmp) return;
    setError('');
    setSuccess('');
    setSavingEdit(true);
    try {
      const payload = {
        name: editForm.name,
        designation: editForm.designation || null,
        department: editForm.department || null,
        team_id: editForm.team_id ? Number(editForm.team_id) : null,
        manager_id: editForm.manager_id ? Number(editForm.manager_id) : null,
      };
      if (isOwner || (editingEmp.id !== user?.id && ROLE_RANK[editingEmp.role] < ROLE_RANK[user?.role])) {
        payload.role = editForm.role;
      }
      await api.patch(`/employees/${editingEmp.id}`, payload);
      setSuccess(`Updated ${editForm.name}.`);
      setEditingEmp(null);
      await loadData(page, limit);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update employee');
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleActive = async (emp) => {
    setError('');
    setSuccess('');
    try {
      await api.patch(`/employees/${emp.id}`, { is_active: !emp.is_active });
      setSuccess(`${emp.name} is now ${!emp.is_active ? 'Active' : 'Inactive'}.`);
      await loadData(page, limit);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update status');
    }
  };

  const handleDeactivate = async () => {
    if (!deactivateEmp) return;
    setError('');
    setSuccess('');
    setDeactivating(true);
    try {
      await api.delete(`/employees/${deactivateEmp.id}`);
      setSuccess(`${deactivateEmp.name} deactivated.`);
      setDeactivateEmp(null);
      await loadData(page, limit);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to deactivate employee');
    } finally {
      setDeactivating(false);
    }
  };

  const filtered = employees.filter((e) => {
    const q = search.toLowerCase();
    return (
      !q ||
      e.name.toLowerCase().includes(q) ||
      e.email.toLowerCase().includes(q) ||
      (e.employee_code || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Employee Directory</h2>
          <p className="text-sm text-slate-500">
            {canOnboard
              ? `${pagination.total} people · Onboard staff, assign roles, and set reporting lines`
              : `${pagination.total} people in your reporting or team scope`}
          </p>
        </div>
        {canOnboard && (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Onboard Employee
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

      {canOnboard && (
        <FormModal
          open={showForm}
          title="Onboard New Person"
          description="Add the employee and assign their role, team, and reporting line."
          onClose={() => setShowForm(false)}
          busy={submitting}
          maxWidth="max-w-4xl"
        >
        <form onSubmit={handleCreate} className="space-y-4">
          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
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
              {(isOwner ? ALL_ROLES : HR_ASSIGNABLE_ROLES).map((r) => (
                <option key={r} value={r}>
                  {r.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <input
              placeholder="Designation (e.g. Senior Engineer)"
              value={form.designation}
              onChange={(e) => setForm({ ...form, designation: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <input
              placeholder="Department (e.g. Engineering)"
              value={form.department}
              onChange={(e) => setForm({ ...form, department: e.target.value })}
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
            <select
              value={form.manager_id}
              onChange={(e) => setForm({ ...form, manager_id: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            >
              <option value="">-- Reports To (Optional) --</option>
              {allManagers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.role.replace(/_/g, ' ')})
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              disabled={submitting}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              Close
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
        </FormModal>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name, email, or employee code..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full pl-10 pr-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setPage(1);
          }}
          className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
        >
          <option value="">All Roles</option>
          {ALL_ROLES.map((r) => (
            <option key={r} value={r}>
              {r.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
        <select
          value={activeFilter}
          onChange={(e) => {
            setActiveFilter(e.target.value);
            setPage(1);
          }}
          className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
        >
          <option value="">All Statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col">
        <div className="overflow-auto h-[calc(100vh-330px)] min-h-[300px]">
          <table className="w-full text-sm text-left" aria-busy={loading}>
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 sticky top-0 z-10">
              <tr>
                <SortableHeader label="Employee" column="name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortableHeader label="Role" column="role" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortableHeader label="Reports To" column="manager_name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortableHeader label="Team" column="team_name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortableHeader label="Status" column="is_active" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                {canOnboard && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <TableSkeletonRows rows={Math.min(limit, 20)} columns={canOnboard ? 6 : 5} />
              ) : filtered.length === 0 ? (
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
                        <span className="font-mono">{emp.employee_code}</span> · {emp.designation || emp.email}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={emp.role} />
                    </td>
                    <td className="px-4 py-3 text-slate-600">{emp.manager_name || '—'}</td>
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
                    {canOnboard && (
                      <td className="px-4 py-3 text-right space-x-2.5">
                        {(isOwner || emp.id === user?.id || ROLE_RANK[emp.role] < ROLE_RANK[user?.role]) && (
                          <button
                            type="button"
                            onClick={() => openEditModal(emp)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-indigo-700 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                        )}
                        {(isOwner || ROLE_RANK[emp.role] < ROLE_RANK[user?.role]) && emp.id !== user?.id && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleActive(emp)}
                              className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
                            >
                              {emp.is_active ? 'Disable' : 'Enable'}
                            </button>
                            {emp.is_active && (
                              <button
                                type="button"
                                onClick={() => setDeactivateEmp(emp)}
                                className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                              >
                                Deactivate
                              </button>
                            )}
                          </>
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
          limitIsAutomatic={limitIsAutomatic}
          onPageChange={(p) => setPage(p)}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      </div>

      {/* Edit Employee / Role / Reporting Line Modal */}
      {editingEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 px-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-xl p-6">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Edit Employee</h3>
                <p className="text-xs text-slate-500 mt-0.5">{editingEmp.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEmp(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                  <input
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                {(isOwner || (editingEmp.id !== user?.id && ROLE_RANK[editingEmp.role] < ROLE_RANK[user?.role])) && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Access Role</label>
                    <select
                      value={editForm.role}
                      onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    >
                      {(isOwner ? ALL_ROLES : HR_ASSIGNABLE_ROLES).map((r) => (
                        <option key={r} value={r}>
                          {r.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Designation</label>
                  <input
                    value={editForm.designation}
                    onChange={(e) => setEditForm({ ...editForm, designation: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Department</label>
                  <input
                    value={editForm.department}
                    onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Team</label>
                  <select
                    value={editForm.team_id}
                    onChange={(e) => setEditForm({ ...editForm, team_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  >
                    <option value="">-- No Team --</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Reports To</label>
                  <select
                    value={editForm.manager_id}
                    onChange={(e) => setEditForm({ ...editForm, manager_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  >
                    <option value="">-- Top / No Manager --</option>
                    {allManagers
                      .filter((m) => m.id !== editingEmp.id)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.role.replace(/_/g, ' ')})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingEmp(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {savingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deactivateEmp)}
        title="Deactivate Employee?"
        message={`Are you sure you want to deactivate ${deactivateEmp?.name || 'this employee'}? Their historical tasks, attendance, and time logs will be preserved.`}
        confirmLabel={deactivating ? 'Deactivating...' : 'Deactivate'}
        busy={deactivating}
        onConfirm={handleDeactivate}
        onCancel={() => setDeactivateEmp(null)}
      />
    </div>
  );
}
