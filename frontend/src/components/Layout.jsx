import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Layers,
  CheckSquare,
  CalendarOff,
  Clock,
  LogOut,
  Timer,
  Menu,
  X,
  ShieldCheck,
  History,
  Network,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import StatusBadge from './StatusBadge';
import api from '../api/client';

const PAGE_TITLES = {
  '/': 'Dashboard Overview',
  '/employees': 'Employee Directory',
  '/teams': 'Teams & Leadership',
  '/tasks': 'Tasks & Time Tracking',
  '/attendance': 'Attendance & Regularization',
  '/leaves': 'Leave Management',
  '/policies': 'HR Policies',
  '/audit': 'HR Audit Log',
  '/timer-review': 'Stale Timer Review',
  '/organization': 'Organization Hierarchy',
};

export default function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordError, setPasswordError] = useState('');
  const [passwordDone, setPasswordDone] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);

  const changePassword = async (event) => {
    event.preventDefault();
    setPasswordError('');
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    setPasswordSaving(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      setPasswordDone(true);
    } catch (err) {
      setPasswordError(err.response?.data?.error || 'Failed to update password.');
    } finally {
      setPasswordSaving(false);
    }
  };

  const navItems = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['HR', 'TEAM_LEADER', 'EMPLOYEE', 'MANAGER', 'JUNIOR_MANAGER'] },
    { to: '/tasks', label: 'Tasks & Timers', icon: CheckSquare, roles: ['HR', 'TEAM_LEADER', 'EMPLOYEE', 'MANAGER', 'JUNIOR_MANAGER'] },
    { to: '/attendance', label: 'Attendance', icon: Clock, roles: ['HR', 'TEAM_LEADER', 'EMPLOYEE', 'MANAGER', 'JUNIOR_MANAGER'] },
    { to: '/leaves', label: 'Leaves', icon: CalendarOff, roles: ['HR', 'TEAM_LEADER', 'EMPLOYEE', 'MANAGER', 'JUNIOR_MANAGER'] },
    { to: '/employees', label: 'Employees', icon: Users, roles: ['HR', 'TEAM_LEADER', 'MANAGER', 'JUNIOR_MANAGER'] },
    { to: '/teams', label: 'Teams', icon: Layers, roles: ['HR', 'TEAM_LEADER'] },
    { to: '/organization', label: 'Organization', icon: Network, roles: ['HR', 'TEAM_LEADER', 'EMPLOYEE', 'MANAGER', 'JUNIOR_MANAGER'] },
    { to: '/policies', label: 'HR Policies', icon: ShieldCheck, roles: ['HR'] },
    { to: '/timer-review', label: 'Timer Review', icon: Clock, roles: ['HR'] },
    { to: '/audit', label: 'Audit Log', icon: History, roles: ['HR'] },
  ].filter((item) => user?.role === 'OWNER' || item.roles.includes(user?.role));

  const initials = (user?.name || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const sidebarContent = (
    <>
      <div className="shrink-0 border-b border-slate-800/80 px-4 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 flex items-center justify-center shadow-sm">
            <Timer className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-white">PulseHR</h1>
            <p className="text-[11px] text-slate-400">Workforce &amp; Time Suite</p>
          </div>
        </div>
        <button
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden text-slate-400 hover:text-white p-1 cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto p-3 space-y-1">
        <p className="px-3 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Workspace
        </p>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              {item.label}
            </NavLink>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-slate-800/80 bg-slate-900/40 p-3.5">
        <div className="flex items-center gap-2.5 mb-2.5">
          <div className="w-8 h-8 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 flex items-center justify-center text-xs font-bold shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">{user?.name}</p>
            <p className="text-[11px] text-slate-400 truncate">{user?.designation || user?.email}</p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <StatusBadge value={user?.role} />
          {user?.team_name && (
            <span className="text-[11px] text-slate-400 truncate">{user.team_name}</span>
          )}
        </div>
        <button
          onClick={() => {
            setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
            setPasswordError('');
            setPasswordDone(false);
            setPasswordModalOpen(true);
          }}
          className="w-full mb-2 px-3 py-1.5 rounded-lg border border-slate-700 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
        >
          Change Password
        </button>
        <button
          onClick={logout}
          className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>

    </>
  );

  return (
    <div className="flex h-screen min-h-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-800 bg-slate-950 text-slate-100 lg:flex">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-50 w-64 max-w-[80vw] bg-slate-950 text-slate-100 flex flex-col">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              {PAGE_TITLES[location.pathname] || 'HRMS Portal'}
            </h2>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="hidden sm:inline font-medium text-slate-600">{todayLabel}</span>
            <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono">
              {user?.employee_code || 'EMP'}
            </span>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto p-5 lg:p-6">
          <div key={location.pathname} className="page-enter w-full max-w-[1920px] mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            {passwordDone ? (
              <div className="space-y-4">
                <h2 className="text-lg font-bold text-slate-900">Password updated</h2>
                <p className="text-sm text-slate-600">Sign in again with your new password. Other sessions have been revoked.</p>
                <button type="button" onClick={logout} className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">
                  Sign in again
                </button>
              </div>
            ) : (
              <form onSubmit={changePassword} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Change password</h2>
                  <p className="mt-1 text-sm text-slate-500">Use at least 12 characters. You will need to sign in again.</p>
                </div>
                {passwordError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{passwordError}</p>}
                <label className="block text-sm font-medium text-slate-700">
                  Current password
                  <input required type="password" autoComplete="current-password" value={passwordForm.currentPassword} onChange={(event) => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  New password
                  <input required minLength={12} type="password" autoComplete="new-password" value={passwordForm.newPassword} onChange={(event) => setPasswordForm({ ...passwordForm, newPassword: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Confirm new password
                  <input required minLength={12} type="password" autoComplete="new-password" value={passwordForm.confirmPassword} onChange={(event) => setPasswordForm({ ...passwordForm, confirmPassword: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setPasswordModalOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button>
                  <button type="submit" disabled={passwordSaving} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                    {passwordSaving && <Loader2 className="mr-1.5 inline h-4 w-4 animate-spin" />}
                    {passwordSaving ? 'Updating…' : 'Update password'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
