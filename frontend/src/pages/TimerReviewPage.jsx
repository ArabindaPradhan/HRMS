import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Clock, RefreshCw, Loader2 } from 'lucide-react';
import api from '../api/client';
import { CardSkeleton } from '../components/Skeleton';

function formatAge(seconds) {
  const wholeMinutes = Math.floor((seconds || 0) / 60);
  if (wholeMinutes < 1) return `${Math.max(0, seconds || 0)} sec`;
  const hours = Math.floor(wholeMinutes / 60);
  const minutes = wholeMinutes % 60;
  return hours ? `${hours} hr ${minutes} min` : `${minutes} min`;
}

function formatStamp(value, timezone) {
  return new Date(value).toLocaleString(undefined, { timeZone: timezone || 'Asia/Kolkata' });
}

export default function TimerReviewPage() {
  const [timers, setTimers] = useState([]);
  const [staleAfter, setStaleAfter] = useState(120);
  const [companyTimezone, setCompanyTimezone] = useState('Asia/Kolkata');
  const [forms, setForms] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadTimers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, policyRes] = await Promise.all([api.get('/timers/review'), api.get('/policies')]);
      const nextTimers = res.data.timers || [];
      setTimers(nextTimers);
      setStaleAfter(res.data.stale_after_seconds || 120);
      setCompanyTimezone(policyRes.data.policy?.company_timezone || 'Asia/Kolkata');
      setForms((current) => {
        const next = {};
        for (const timer of nextTimers) {
          const key = String(timer.id);
          next[key] = current[key] || {
            minutes: Math.floor((timer.suggested_duration_seconds || 0) / 60),
            reason: '',
          };
        }
        return next;
      });
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load stale timers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTimers();
  }, [loadTimers]);

  const updateForm = (timerId, updates) => {
    const key = String(timerId);
    setForms((current) => ({ ...current, [key]: { ...current[key], ...updates } }));
  };

  const reviewTimer = async (timer) => {
    const form = forms[String(timer.id)] || {};
    setError('');
    setSuccess('');
    if (!form.reason?.trim() || form.reason.trim().length < 5) {
      setError(`Add a correction reason for ${timer.employee_name}.`);
      return;
    }
    setSavingId(timer.id);
    try {
      await api.post(`/timers/review/${timer.id}`, {
        duration_seconds: Math.round(Number(form.minutes || 0) * 60),
        reason: form.reason.trim(),
      });
      setSuccess(`Timer for ${timer.employee_name} was corrected and closed.`);
      await loadTimers();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to review this timer');
      await loadTimers();
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <AlertTriangle className="h-5 w-5 text-amber-600" /> Stale Timer Review
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Timers appear here after {formatAge(staleAfter)} without a heartbeat. They remain open until HR reviews them.
          </p>
        </div>
        <button
          type="button"
          onClick={loadTimers}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
      {success && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{success}</div>}

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <CardSkeleton className="min-h-36 border-amber-100" />
          <CardSkeleton className="min-h-36 border-amber-100" />
        </div>
      ) : timers.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <Clock className="mx-auto h-8 w-8 text-emerald-500" />
          <p className="mt-2 text-sm font-semibold text-slate-800">No stale timers need review</p>
          <p className="mt-1 text-xs text-slate-500">Active timers stay on the employee’s account until they stop or HR resolves a stale session.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {timers.map((timer) => {
            const form = forms[String(timer.id)] || { minutes: 0, reason: '' };
            const suggestedMinutes = Math.floor((timer.suggested_duration_seconds || 0) / 60);
            return (
              <article key={timer.id} className="rounded-xl border border-amber-200 bg-white p-4 shadow-xs sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900">{timer.employee_name} · {timer.task_title}</h3>
                    <p className="mt-1 text-xs text-slate-500">
                      {timer.employee_code || 'No employee code'} · {timer.employee_email}
                    </p>
                  </div>
                  <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                    No heartbeat for {formatAge(timer.heartbeat_age_seconds)}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-slate-600 sm:grid-cols-3">
                  <p>Started: <strong>{formatStamp(timer.started_at, companyTimezone)}</strong></p>
                  <p>Last heartbeat: <strong>{formatStamp(timer.last_heartbeat, companyTimezone)}</strong></p>
                  <p>Time through heartbeat: <strong>{suggestedMinutes} min</strong></p>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[180px_1fr_auto] md:items-end">
                  <label className="text-xs font-semibold text-slate-600">
                    Correct session duration (minutes)
                    <input
                      type="number"
                      min="0"
                      max="44640"
                      step="1"
                      value={form.minutes}
                      onChange={(event) => updateForm(timer.id, { minutes: event.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800"
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Reason for correction
                    <input
                      type="text"
                      minLength="5"
                      maxLength="1000"
                      value={form.reason}
                      onChange={(event) => updateForm(timer.id, { reason: event.target.value })}
                      placeholder="Explain the employee/HR confirmed correction"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={savingId === timer.id}
                    onClick={() => reviewTimer(timer)}
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {savingId === timer.id && <Loader2 className="mr-1.5 inline h-4 w-4 animate-spin" />}
                    {savingId === timer.id ? 'Saving…' : 'Correct and close'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
