import { useEffect, useState } from 'react';
import { CalendarPlus, Check, X, Loader2, Search } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';
import Pagination from '../components/Pagination';
import SortableHeader from '../components/SortableHeader';
import useResponsivePageSize from '../hooks/useResponsivePageSize';
import { TableSkeletonRows } from '../components/Skeleton';
import FormModal from '../components/FormModal';

export default function LeavesPage() {
  const { user } = useAuth();
  const canReview = ['OWNER', 'HR', 'MANAGER', 'JUNIOR_MANAGER', 'TEAM_LEADER'].includes(user?.role);

  const [leaves, setLeaves] = useState([]);
  const [quotas, setQuotas] = useState(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit, limitIsAutomatic] = useResponsivePageSize();
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState('desc');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    leave_type: 'CASUAL',
    start_date: '',
    end_date: '',
    reason: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [reviewingId, setReviewingId] = useState(null);
  const [reviewingStatus, setReviewingStatus] = useState(null);

  const loadLeaves = async (targetPage = page, targetLimit = limit) => {
    setLoading(true);
    try {
      const params = { page: targetPage, limit: targetLimit, sortBy, sortDir };
      if (typeFilter) params.leave_type = typeFilter;
      if (statusFilter) params.status = statusFilter;
      if (search.trim()) params.search = search.trim();
      const res = await api.get('/leaves', { params });
      setLeaves(res.data.leaves || []);
      if (res.data.quotas) setQuotas(res.data.quotas);
      if (res.data.pagination) setPagination(res.data.pagination);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load leaves');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLeaves(page, limit);
  }, [page, limit, typeFilter, statusFilter, search, sortBy, sortDir]);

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

  const handleApply = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      await api.post('/leaves', form);
      setForm({ leave_type: 'CASUAL', start_date: '', end_date: '', reason: '' });
      setShowForm(false);
      setSuccess('Leave request submitted.');
      await loadLeaves();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to submit leave request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (id, status) => {
    setError('');
    setSuccess('');
    setReviewingId(id);
    setReviewingStatus(status);
    try {
      await api.patch(`/leaves/${id}`, { status });
      setSuccess(`Leave request ${status.toLowerCase()}.`);
      await loadLeaves();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update leave status');
    } finally {
      setReviewingId(null);
      setReviewingStatus(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Leave Management</h2>
          <p className="text-sm text-slate-500">
            {canReview ? 'Apply for leave or review team leave requests' : 'Apply for leave and track approval status'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs cursor-pointer"
        >
          <CalendarPlus className="w-4 h-4" />
          Apply for Leave
        </button>
      </div>

      {quotas && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {['CASUAL', 'SICK', 'EARNED'].map((type) => {
            const q = quotas[type] || { used: 0, limit: 0 };
            const rem = Math.max(0, q.limit - q.used);
            return (
              <div key={type} className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex items-center justify-between shadow-2xs">
                <div>
                  <p className="text-xs font-semibold text-slate-500">{type} LEAVE</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">
                    {rem} days left <span className="text-xs font-normal text-slate-400">({q.used}/{q.limit} used)</span>
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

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

      <FormModal
        open={showForm}
        title="Apply for Leave"
        description="Choose the leave type and dates, then add a short reason."
        onClose={() => setShowForm(false)}
        busy={submitting}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleApply} className="space-y-4">
          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              value={form.leave_type}
              onChange={(e) => setForm({ ...form, leave_type: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            >
              <option value="CASUAL">Casual Leave</option>
              <option value="SICK">Sick Leave</option>
              <option value="EARNED">Earned Leave</option>
              <option value="UNPAID">Unpaid Leave</option>
            </select>
            <input
              required
              type="date"
              value={form.start_date}
              onChange={(e) => setForm({ ...form, start_date: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <input
              required
              type="date"
              value={form.end_date}
              onChange={(e) => setForm({ ...form, end_date: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <input
              required
              placeholder="Reason"
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              className="px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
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
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {submitting ? 'Submitting...' : 'Apply for Leave'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Search & Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by employee or reason..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-10 pr-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}
          className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
        >
          <option value="">All Types</option>
          <option value="CASUAL">Casual</option>
          <option value="SICK">Sick</option>
          <option value="EARNED">Earned</option>
          <option value="UNPAID">Unpaid</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col">
        <div className="overflow-auto h-[calc(100vh-330px)] min-h-[300px]">
          <table className="w-full text-sm text-left" aria-busy={loading}>
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 sticky top-0 z-10">
            <tr>
              <SortableHeader label="Employee" column="employee_name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              <SortableHeader label="Type" column="leave_type" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              <SortableHeader label="Dates" column="start_date" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              <th className="px-4 py-3">Reason</th>
              <SortableHeader label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              {canReview && <th className="px-4 py-3 text-right">Review</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <TableSkeletonRows rows={Math.min(limit, 20)} columns={canReview ? 6 : 5} />
            ) : leaves.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                  No leave requests yet.
                </td>
              </tr>
            ) : (
              leaves.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900">{l.employee_name}</td>
                  <td className="px-4 py-3 text-xs font-medium text-slate-600">{l.leave_type}</td>
                  <td className="px-4 py-3 text-slate-600 font-mono text-xs">
                    {String(l.start_date).slice(0, 10)} → {String(l.end_date).slice(0, 10)}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{l.reason}</td>
                  <td className="px-4 py-3">
                    <StatusBadge value={l.status} />
                  </td>
                  {canReview && (
                    <td className="px-4 py-3 text-right">
                      {l.status === 'PENDING' && l.user_id !== user?.id && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={reviewingId === l.id}
                            onClick={() => handleReview(l.id, 'APPROVED')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-2xs transition disabled:opacity-60 cursor-pointer"
                          >
                            {reviewingId === l.id && reviewingStatus === 'APPROVED' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                            {reviewingId === l.id && reviewingStatus === 'APPROVED' ? 'Saving…' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={reviewingId === l.id}
                            onClick={() => handleReview(l.id, 'REJECTED')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 rounded-lg shadow-2xs transition disabled:opacity-60 cursor-pointer"
                          >
                            {reviewingId === l.id && reviewingStatus === 'REJECTED' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                            {reviewingId === l.id && reviewingStatus === 'REJECTED' ? 'Saving…' : 'Reject'}
                          </button>
                        </div>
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
          onLimitChange={(nextLimit) => { setLimit(nextLimit); setPage(1); }}
        />
      </div>
    </div>
  );
}
