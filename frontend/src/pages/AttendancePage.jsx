import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  LogIn,
  LogOut,
  Check,
  X,
  CalendarCheck,
  Loader2,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';
import Pagination from '../components/Pagination';
import SortableHeader from '../components/SortableHeader';
import useResponsivePageSize from '../hooks/useResponsivePageSize';
import { Skeleton, TableSkeletonRows } from '../components/Skeleton';

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

function toYMDLocal(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toYMDInTimezone(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function fmtTime(iso, timezone) {
  if (!iso) return '--:--';
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone || 'Asia/Kolkata',
  });
}

function fmtWorkingHoursHMS(checkIn, checkOut, nowDate = new Date()) {
  if (!checkIn) return '00:00:00';
  const end = checkOut ? new Date(checkOut).getTime() : nowDate.getTime();
  const secs = Math.max(0, Math.floor((end - new Date(checkIn).getTime()) / 1000));
  const hrs = String(Math.floor(secs / 3600)).padStart(2, '0');
  const mins = String(Math.floor((secs % 3600) / 60)).padStart(2, '0');
  const remSecs = String(secs % 60).padStart(2, '0');
  return `${hrs}:${mins}:${remSecs}`;
}

function fmtWorkingHours(checkIn, checkOut) {
  if (!checkIn) return '--:--';
  const end = checkOut ? new Date(checkOut).getTime() : Date.now();
  const secs = Math.max(0, Math.floor((end - new Date(checkIn).getTime()) / 1000));
  const hrs = String(Math.floor(secs / 3600)).padStart(2, '0');
  const mins = String(Math.floor((secs % 3600) / 60)).padStart(2, '0');
  return `${hrs}h ${mins}m`;
}

export default function AttendancePage() {
  const { user } = useAuth();
  const canReview = ['OWNER', 'HR', 'MANAGER', 'JUNIOR_MANAGER', 'TEAM_LEADER'].includes(user?.role);

  const [activeTab, setActiveTab] = useState('CALENDAR');
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [records, setRecords] = useState([]);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [employees, setEmployees] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState(String(user?.id || ''));
  const [policy, setPolicy] = useState(null);
  const calendarInitialized = useRef(false);
  const regularizationFormInitialized = useRef(false);
  const [nowTick, setNowTick] = useState(new Date());

  // Regularization state
  const [regularizations, setRegularizations] = useState([]);
  const [regLoading, setRegLoading] = useState(true);
  const [regQuota, setRegQuota] = useState({ limit: 3, used: 0, remaining: 3 });
  const [regPage, setRegPage] = useState(1);
  const [regLimit, setRegLimit, regLimitIsAutomatic] = useResponsivePageSize();
  const [regPagination, setRegPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [regSearch, setRegSearch] = useState('');
  const [regStatusFilter, setRegStatusFilter] = useState('');
  const [regSortBy, setRegSortBy] = useState('created_at');
  const [regSortDir, setRegSortDir] = useState('desc');
  const [regModalOpen, setRegModalOpen] = useState(false);
  const [regForm, setRegForm] = useState({
    work_date: toYMDInTimezone(new Date(), 'Asia/Kolkata'),
    requested_check_in: '10:00',
    requested_check_out: '19:00',
    reason: '',
  });

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submittingReg, setSubmittingReg] = useState(false);
  const [checkInBusy, setCheckInBusy] = useState(false);
  const [checkOutBusy, setCheckOutBusy] = useState(false);
  const [reviewingRegId, setReviewingRegId] = useState(null);
  const [reviewingRegStatus, setReviewingRegStatus] = useState(null);

  useEffect(() => {
    const t = setInterval(() => setNowTick(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const monthStr = `${monthCursor.getFullYear()}-${String(monthCursor.getMonth() + 1).padStart(2, '0')}`;

  const loadCalendarData = async () => {
    setCalendarLoading(true);
    try {
      const targetUid = selectedUserId || user?.id;
      const [attRes, polRes] = await Promise.all([
        api.get('/attendance', { params: { month: monthStr, user_id: targetUid } }),
        api.get('/policies'),
      ]);
      setRecords(attRes.data.attendance || []);
      setPolicy(polRes.data.policy);
      if (!calendarInitialized.current) {
        const companyToday = toYMDInTimezone(new Date(), polRes.data.policy?.company_timezone);
        const [companyYear, companyMonth] = companyToday.split('-').map(Number);
        setMonthCursor(new Date(companyYear, companyMonth - 1, 1));
        calendarInitialized.current = true;
      }
      if (!regularizationFormInitialized.current) {
        setRegForm((current) => ({
          ...current,
          work_date: toYMDInTimezone(new Date(), polRes.data.policy?.company_timezone),
        }));
        regularizationFormInitialized.current = true;
      }
      if (canReview && employees.length === 0) {
        const empRes = await api.get('/employees', { params: { limit: 200 } });
        setEmployees(empRes.data.employees || []);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load attendance');
    } finally {
      setCalendarLoading(false);
    }
  };

  const loadRegularizations = async (page = regPage, limit = regLimit) => {
    setRegLoading(true);
    try {
      const params = { page, limit, sortBy: regSortBy, sortDir: regSortDir };
      if (regStatusFilter) params.status = regStatusFilter;
      if (regSearch.trim()) params.search = regSearch.trim();
      const res = await api.get('/regularizations', { params });
      setRegularizations(res.data.regularizations || []);
      if (res.data.quota) setRegQuota(res.data.quota);
      if (res.data.pagination) setRegPagination(res.data.pagination);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load regularizations');
    } finally {
      setRegLoading(false);
    }
  };

  useEffect(() => {
    loadCalendarData();
  }, [monthStr, selectedUserId]);

  useEffect(() => {
    loadRegularizations(regPage, regLimit);
  }, [regPage, regLimit, regStatusFilter, regSearch, regSortBy, regSortDir]);

  const handleRegSort = (col) => {
    if (regSortBy === col) {
      setRegSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setRegSortBy(col);
      setRegSortDir('asc');
    }
    setRegPage(1);
  };

  useEffect(() => {
    if (regPage > regPagination.totalPages) setRegPage(regPagination.totalPages);
  }, [regPage, regPagination.totalPages]);

  const handleCheckIn = async () => {
    setError('');
    setSuccess('');
    setCheckInBusy(true);
    try {
      await api.post('/attendance/check-in');
      setSuccess('Checked in for today.');
      await loadCalendarData();
    } catch (err) {
      setError(err.response?.data?.error || 'Check-in failed');
    } finally {
      setCheckInBusy(false);
    }
  };

  const handleCheckOut = async () => {
    setError('');
    setSuccess('');
    setCheckOutBusy(true);
    try {
      await api.post('/attendance/check-out');
      setSuccess('Checked out for today.');
      await loadCalendarData();
    } catch (err) {
      setError(err.response?.data?.error || 'Check-out failed');
    } finally {
      setCheckOutBusy(false);
    }
  };

  const openRegForDate = (ymd) => {
    setRegForm({
      work_date: ymd,
      requested_check_in: policy?.shift_start_time || '10:00',
      requested_check_out: policy?.shift_end_time || '19:00',
      reason: '',
    });
    setRegModalOpen(true);
  };

  const handleSubmitReg = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmittingReg(true);
    try {
      await api.post('/regularizations', regForm);
      setRegModalOpen(false);
      setSuccess('Regularization request submitted.');
      setActiveTab('REGULARIZATION');
      await loadRegularizations(1);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to submit regularization');
    } finally {
      setSubmittingReg(false);
    }
  };

  const handleReviewReg = async (id, status) => {
    setError('');
    setSuccess('');
    setReviewingRegId(id);
    setReviewingRegStatus(status);
    try {
      await api.patch(`/regularizations/${id}`, { status });
      setSuccess(`Regularization ${status.toLowerCase()}.`);
      await Promise.all([loadRegularizations(regPage), loadCalendarData()]);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to review regularization');
    } finally {
      setReviewingRegId(null);
      setReviewingRegStatus(null);
    }
  };

  // Build calendar cells for monthCursor
  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayJs = new Date(year, month, 1).getDay(); // 0=Sun..6=Sat
  const leadingBlanks = (firstDayJs + 6) % 7; // Mon=0..Sun=6
  const todayYmd = toYMDInTimezone(new Date(), policy?.company_timezone);

  const recordByDate = Object.fromEntries(
    records.map((r) => [String(r.work_date).slice(0, 10), r])
  );
  const todayRecord = recordByDate[todayYmd] || null;

  const monthLabel = `${monthCursor.toLocaleString('default', { month: 'short' })} 01 - ${monthCursor.toLocaleString('default', { month: 'short' })} ${String(daysInMonth).padStart(2, '0')}, ${year}`;

  return (
    <div className="space-y-4">
      {/* Unified Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Attendance &amp; Regularization</h2>
          <p className="text-sm text-slate-500">
            Track monthly attendance, check-in/out timings, and submit regularization requests
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1.5 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold border border-indigo-200">
            Regularizations this month: {regQuota.used} / {regQuota.limit} used
          </span>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('CALENDAR')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            activeTab === 'CALENDAR'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          My Attendance
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('REGULARIZATION')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
            activeTab === 'REGULARIZATION'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          My Regularization
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
          {success}
        </div>
      )}

      {activeTab === 'CALENDAR' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Calendar Panel */}
          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMonthCursor(new Date(year, month - 1, 1))}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-bold text-slate-900 min-w-[175px] text-center">
                  {monthLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setMonthCursor(new Date(year, month + 1, 1))}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {canReview && employees.length > 0 && (
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-medium bg-white"
                >
                  <option value={user?.id}>My Calendar ({user?.name})</option>
                  {employees
                    .filter((e) => e.id !== user?.id)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({e.employee_code})
                      </option>
                    ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-semibold text-slate-500 mb-2">
              {WEEKDAYS.map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-2" aria-busy={calendarLoading}>
              {calendarLoading ? Array.from({ length: leadingBlanks + daysInMonth }, (_, index) => (
                <Skeleton key={`calendar-skeleton-${index}`} className="h-[82px] rounded-xl" />
              )) : <>
              {Array.from({ length: leadingBlanks }).map((_, i) => (
                <div key={`blank-${i}`} className="h-20 rounded-xl bg-slate-50/50" />
              ))}

              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const dayNum = idx + 1;
                const dateObj = new Date(year, month, dayNum);
                const ymd = toYMDLocal(dateObj);
                const dow = dateObj.getDay();
                const isWeekend = dow === 0 || dow === 6;
                const isFuture = ymd > todayYmd;
                const rec = recordByDate[ymd];

                let cardStyle = 'bg-slate-50 border-slate-200 text-slate-600';
                let label = isFuture ? '' : 'Absent';
                let badgeBg = 'bg-slate-400 text-white';

                if (isWeekend) {
                  cardStyle = 'bg-slate-50 border-slate-200 text-slate-500';
                  label = 'Weekend';
                  badgeBg = 'bg-slate-500 text-white';
                } else if (rec) {
                  if (rec.check_in && rec.check_out) {
                    cardStyle = 'bg-emerald-50 border-emerald-200 text-emerald-900';
                    label = 'Present';
                    badgeBg = 'bg-emerald-600 text-white';
                  } else if (rec.check_in && ymd === todayYmd) {
                    cardStyle = 'bg-emerald-50 border-emerald-300 text-emerald-900';
                    label = 'Checked In';
                    badgeBg = 'bg-emerald-600 text-white';
                  } else if (rec.check_in && !rec.check_out) {
                    cardStyle = 'bg-rose-50 border-rose-200 text-rose-900';
                    label = 'Missed Out';
                    badgeBg = 'bg-rose-600 text-white';
                  }
                } else if (!isFuture) {
                  cardStyle = 'bg-rose-50 border-rose-200 text-rose-900';
                  label = 'Absent';
                  badgeBg = 'bg-rose-500 text-white';
                }

                const canRegularize =
                  String(selectedUserId) === String(user?.id) &&
                  !isWeekend &&
                  !isFuture &&
                  (!rec || !rec.check_out);

                return (
                  <div
                    key={ymd}
                    onClick={() => canRegularize && openRegForDate(ymd)}
                    title={canRegularize ? 'Click to request regularization' : undefined}
                    className={`min-h-[82px] rounded-xl border p-2 flex flex-col justify-between text-left transition ${cardStyle} ${
                      canRegularize ? 'cursor-pointer hover:ring-2 hover:ring-indigo-400' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center ${
                          ymd === todayYmd ? 'bg-indigo-600 text-white' : badgeBg
                        }`}
                      >
                        {dayNum}
                      </span>
                      <span className="text-[10px] font-semibold truncate">{label}</span>
                    </div>
                    <div className="text-[10px] leading-tight opacity-85 mt-1">
                      <div>In: {rec?.check_in ? fmtTime(rec.check_in, policy?.company_timezone) : '--:--'}</div>
                      <div>Out: {rec?.check_out ? fmtTime(rec.check_out, policy?.company_timezone) : '--:--'}</div>
                    </div>
                  </div>
                );
              })}
              </>}
            </div>
          </div>

          {/* Right Sidebar: Live Clock + Check-In/Out + Shift Details */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs text-center">
              <div className="flex items-center justify-center gap-1.5 text-sm font-semibold text-indigo-600 mb-1">
                <Clock className="w-4 h-4" />
                Working Hours Today
              </div>
              <p className="text-xs text-slate-500">
                {nowTick.toLocaleDateString(undefined, {
                  weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
                  timeZone: policy?.company_timezone || 'Asia/Kolkata',
                })}
              </p>
              <div className="text-3xl font-bold font-mono text-slate-900 my-2">
                {calendarLoading ? <Skeleton className="mx-auto h-9 w-40" /> : fmtWorkingHoursHMS(todayRecord?.check_in, todayRecord?.check_out, nowTick)}
              </div>

              <div className="grid grid-cols-3 gap-2 py-3 border-y border-slate-100 my-3 text-xs">
                <div>
                  <p className="text-slate-400">Check In</p>
                  <p className="mt-1 font-bold text-slate-800">{calendarLoading ? <Skeleton className="mx-auto h-3.5 w-12" /> : fmtTime(todayRecord?.check_in, policy?.company_timezone)}</p>
                </div>
                <div>
                  <p className="text-slate-400">Working Hr</p>
                  <p className="font-bold text-indigo-700 mt-0.5">
                    {calendarLoading ? <Skeleton className="mx-auto h-3.5 w-12" /> : fmtWorkingHours(todayRecord?.check_in, todayRecord?.check_out)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Check Out</p>
                  <p className="mt-1 font-bold text-slate-800">{calendarLoading ? <Skeleton className="mx-auto h-3.5 w-12" /> : fmtTime(todayRecord?.check_out, policy?.company_timezone)}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCheckIn}
                  disabled={Boolean(todayRecord?.check_in) || checkInBusy || calendarLoading}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {checkInBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                  {checkInBusy ? 'Checking In…' : 'Check In'}
                </button>
                <button
                  type="button"
                  onClick={handleCheckOut}
                  disabled={!todayRecord?.check_in || Boolean(todayRecord?.check_out) || checkOutBusy || calendarLoading}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {checkOutBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
                  {checkOutBusy ? 'Checking Out…' : 'Check Out'}
                </button>
              </div>
            </div>

            {/* Shift Details Card */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <CalendarCheck className="w-4 h-4 text-indigo-600" />
                  Shift Details
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                  ACTIVE
                </span>
              </div>
              <div className="text-xs space-y-2 text-slate-600">
                <div className="flex justify-between">
                  <span>Shift Window</span>
                  <strong className="text-slate-900">
                    {policy?.shift_start_time || '10:00'} – {policy?.shift_end_time || '19:00'}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Grace Period</span>
                  <strong className="text-slate-900">{policy?.grace_minutes ?? 15} mins</strong>
                </div>
                <div className="flex justify-between">
                  <span>Monthly Regularizations</span>
                  <strong className="text-slate-900">
                    {regQuota.remaining} / {regQuota.limit} left
                  </strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openRegForDate(todayYmd)}
                className="w-full py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold cursor-pointer"
              >
                Request Regularization
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Regularizations Tab */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-4">
            <div>
              <h3 className="font-semibold text-slate-900">Attendance Regularizations</h3>
              <p className="text-xs text-slate-500">
                Remaining monthly quota: <strong>{regQuota.remaining}</strong> of {regQuota.limit}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openRegForDate(todayYmd)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
            >
              + New Regularization
            </button>
          </div>

          <div className="flex flex-wrap gap-3">
            <input
              type="text"
              placeholder="Search by employee or reason..."
              value={regSearch}
              onChange={(e) => { setRegSearch(e.target.value); setRegPage(1); }}
              className="flex-1 min-w-[200px] px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm"
            />
            <select
              value={regStatusFilter}
              onChange={(e) => { setRegStatusFilter(e.target.value); setRegPage(1); }}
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
              <table className="w-full text-sm text-left" aria-busy={regLoading}>
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 sticky top-0 z-10">
                <tr>
                  <SortableHeader label="Date" column="work_date" sortBy={regSortBy} sortDir={regSortDir} onSort={handleRegSort} />
                  <SortableHeader label="Employee" column="employee_name" sortBy={regSortBy} sortDir={regSortDir} onSort={handleRegSort} />
                  <th className="px-4 py-3">Requested Time</th>
                  <th className="px-4 py-3">Reason</th>
                  <SortableHeader label="Status" column="status" sortBy={regSortBy} sortDir={regSortDir} onSort={handleRegSort} />
                  {canReview && <th className="px-4 py-3 text-right">Review</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {regLoading ? (
                  <TableSkeletonRows rows={Math.min(regLimit, 20)} columns={canReview ? 6 : 5} />
                ) : regularizations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                      No regularization requests yet.
                    </td>
                  </tr>
                ) : (
                  regularizations.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {String(r.work_date).slice(0, 10)}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{r.employee_name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">
                        {fmtTime(r.requested_check_in, policy?.company_timezone)} → {fmtTime(r.requested_check_out, policy?.company_timezone)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{r.reason}</td>
                      <td className="px-4 py-3">
                        <StatusBadge value={r.status} />
                      </td>
                      {canReview && (
                        <td className="px-4 py-3 text-right">
                          {r.status === 'PENDING' && r.user_id !== user?.id && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={reviewingRegId === r.id}
                                onClick={() => handleReviewReg(r.id, 'APPROVED')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer"
                              >
                                {reviewingRegId === r.id && reviewingRegStatus === 'APPROVED' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                {reviewingRegId === r.id && reviewingRegStatus === 'APPROVED' ? 'Saving…' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                disabled={reviewingRegId === r.id}
                                onClick={() => handleReviewReg(r.id, 'REJECTED')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 rounded-lg cursor-pointer"
                              >
                                {reviewingRegId === r.id && reviewingRegStatus === 'REJECTED' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                                {reviewingRegId === r.id && reviewingRegStatus === 'REJECTED' ? 'Saving…' : 'Reject'}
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
              page={regPagination.page}
              totalPages={regPagination.totalPages}
              total={regPagination.total}
              limit={regLimit}
              limitIsAutomatic={regLimitIsAutomatic}
              onPageChange={(p) => setRegPage(p)}
              onLimitChange={(nextLimit) => { setRegLimit(nextLimit); setRegPage(1); }}
            />
          </div>
        </div>
      )}

      {/* Request Regularization Modal */}
      {regModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 px-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">Request Regularization</h3>
              <button
                type="button"
                onClick={() => setRegModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitReg} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Work Date</label>
                <input
                  type="date"
                  required
                  value={regForm.work_date}
                  onChange={(e) => setRegForm({ ...regForm, work_date: e.target.value })}
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Check-In</label>
                  <input
                    type="time"
                    required
                    value={regForm.requested_check_in}
                    onChange={(e) => setRegForm({ ...regForm, requested_check_in: e.target.value })}
                    className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Check-Out</label>
                  <input
                    type="time"
                    required
                    value={regForm.requested_check_out}
                    onChange={(e) => setRegForm({ ...regForm, requested_check_out: e.target.value })}
                    className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Reason</label>
                <input
                  required
                  placeholder="e.g. Missed checkout / Client site visit"
                  value={regForm.reason}
                  onChange={(e) => setRegForm({ ...regForm, reason: e.target.value })}
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRegModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingReg}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-xs transition disabled:opacity-60 cursor-pointer"
                >
                  {submittingReg && <Loader2 className="w-4 h-4 animate-spin" />}
                  {submittingReg ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
