import { useEffect, useState } from 'react';
import { ShieldCheck, Save, Clock, CalendarOff, CheckCircle2, Loader2 } from 'lucide-react';
import api from '../api/client';
import { Skeleton } from '../components/Skeleton';

export default function PoliciesPage() {
  const [form, setForm] = useState({
    casual_leaves_per_year: 12,
    sick_leaves_per_year: 8,
    earned_leaves_per_year: 15,
    regularizations_per_month: 3,
    shift_start_time: '10:00',
    shift_end_time: '19:00',
    grace_minutes: 15,
    company_timezone: 'Asia/Kolkata',
    updated_at: null,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    api
      .get('/policies')
      .then((res) => {
        if (res.data.policy) setForm(res.data.policy);
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load policies'))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const res = await api.patch('/policies', {
        casual_leaves_per_year: Number(form.casual_leaves_per_year),
        sick_leaves_per_year: Number(form.sick_leaves_per_year),
        earned_leaves_per_year: Number(form.earned_leaves_per_year),
        regularizations_per_month: Number(form.regularizations_per_month),
        shift_start_time: form.shift_start_time,
        shift_end_time: form.shift_end_time,
        grace_minutes: Number(form.grace_minutes),
        company_timezone: form.company_timezone,
      });
      setForm(res.data.policy);
      setSuccess('Company HR policies updated and enforced across all employees.');
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save policies');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-5 w-full" aria-busy="true">
        <header className="space-y-2">
          <Skeleton className="h-6 w-72" />
          <Skeleton className="h-4 w-full max-w-2xl" />
        </header>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <Skeleton className="h-[430px] rounded-xl lg:col-span-8" />
          <Skeleton className="h-[300px] rounded-xl lg:col-span-4" />
        </div>
      </div>
    );
  }

  const totalAnnualLeaves =
    Number(form.casual_leaves_per_year || 0) +
    Number(form.sick_leaves_per_year || 0) +
    Number(form.earned_leaves_per_year || 0);

  return (
    <div className="space-y-5 w-full">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-600" />
            HR Leave &amp; Attendance Policies
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Configure annual leave quotas, monthly regularization limits, and company shift schedules enforced across all teams.
          </p>
        </div>
        <span className="px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200">
          Policy Active · {totalAnnualLeaves} Total Paid Leaves / Year
        </span>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Form Panels */}
        <form onSubmit={handleSave} className="lg:col-span-8 space-y-5">
          {/* Leave Quotas Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <CalendarOff className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Annual Leave Quotas (Days / Year)</h3>
              </div>
              <span className="text-xs font-semibold text-slate-500">Enforced on Leave Apply</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Casual Leaves</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={form.casual_leaves_per_year}
                  onChange={(e) => setForm({ ...form, casual_leaves_per_year: e.target.value })}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold"
                />
                <p className="text-[11px] text-slate-400 mt-1">Short personal / urgent time off</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Sick Leaves</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={form.sick_leaves_per_year}
                  onChange={(e) => setForm({ ...form, sick_leaves_per_year: e.target.value })}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold"
                />
                <p className="text-[11px] text-slate-400 mt-1">Medical &amp; recovery leave</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Earned Leaves</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={form.earned_leaves_per_year}
                  onChange={(e) => setForm({ ...form, earned_leaves_per_year: e.target.value })}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold"
                />
                <p className="text-[11px] text-slate-400 mt-1">Planned annual vacation</p>
              </div>
            </div>
          </div>

          {/* Shift & Regularization Rules Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Shift &amp; Attendance Regularization Rules</h3>
              </div>
              <span className="text-xs font-semibold text-slate-500">Enforced Monthly</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Regularizations / Month</label>
                <input
                  type="number"
                  min={0}
                  max={31}
                  value={form.regularizations_per_month}
                  onChange={(e) => setForm({ ...form, regularizations_per_month: e.target.value })}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold"
                />
                <p className="text-[11px] text-slate-400 mt-1">Max requests per employee</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Shift Start</label>
                <input
                  type="time"
                  value={form.shift_start_time}
                  onChange={(e) => setForm({ ...form, shift_start_time: e.target.value })}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold"
                />
                <p className="text-[11px] text-slate-400 mt-1">Standard check-in time</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Shift End</label>
                <input
                  type="time"
                  value={form.shift_end_time}
                  onChange={(e) => setForm({ ...form, shift_end_time: e.target.value })}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold"
                />
                <p className="text-[11px] text-slate-400 mt-1">Standard check-out time</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Grace Period (mins)</label>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={form.grace_minutes}
                  onChange={(e) => setForm({ ...form, grace_minutes: e.target.value })}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold"
                />
                <p className="text-[11px] text-slate-400 mt-1">Allowed late check-in buffer</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Company Timezone</label>
                <input
                  type="text"
                  required
                  value={form.company_timezone || 'Asia/Kolkata'}
                  onChange={(e) => setForm({ ...form, company_timezone: e.target.value })}
                  placeholder="Asia/Kolkata"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold"
                />
                <p className="text-[11px] text-slate-400 mt-1">IANA name, e.g. Asia/Kolkata</p>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs disabled:opacity-60 cursor-pointer"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {saving ? 'Saving...' : 'Save Company Policies'}
              </button>
            </div>
          </div>
        </form>

        {/* Right Policy Summary & Enforcement Card */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Active Enforcement Rules</h3>
            <ul className="space-y-2.5 text-xs text-slate-600">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-800">Annual Leave Cap:</strong> Employees cannot exceed{' '}
                  {form.casual_leaves_per_year} Casual, {form.sick_leaves_per_year} Sick, or{' '}
                  {form.earned_leaves_per_year} Earned days per year.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-800">Monthly Regularization Cap:</strong> Limited to{' '}
                  {form.regularizations_per_month} requests per calendar month per employee.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-800">Desktop Auto Check-In:</strong> First task timer start marks
                  today&apos;s attendance automatically if not yet checked in.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-800">No Self-Approval:</strong> Leaves and regularizations require
                  Team Leader or another HR approval.
                </span>
              </li>
            </ul>
            {form.updated_at && (
              <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-400">
                Last updated: {new Date(form.updated_at).toLocaleString()}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
