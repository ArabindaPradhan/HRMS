import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import SsoPage from './pages/SsoPage';
import DashboardPage from './pages/DashboardPage';
import EmployeesPage from './pages/EmployeesPage';
import TeamsPage from './pages/TeamsPage';
import TasksPage from './pages/TasksPage';
import AttendancePage from './pages/AttendancePage';
import LeavesPage from './pages/LeavesPage';
import PoliciesPage from './pages/PoliciesPage';
import AuditPage from './pages/AuditPage';
import TimerReviewPage from './pages/TimerReviewPage';
import OrganizationPage from './pages/OrganizationPage';
import { Skeleton } from './components/Skeleton';

function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen bg-slate-50" aria-busy="true">
        <aside className="hidden w-60 shrink-0 flex-col gap-5 bg-slate-950 p-5 lg:flex">
          <Skeleton className="skeleton-dark h-9 w-32" />
          <div className="space-y-3">
            {Array.from({ length: 7 }, (_, index) => <Skeleton key={`nav-skeleton-${index}`} className="skeleton-dark h-9 rounded-lg" />)}
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-5">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-6 w-20 rounded-full" />
          </header>
          <main className="flex-1 space-y-4 p-5 lg:p-6">
            <Skeleton className="h-24 rounded-xl" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => <Skeleton key={`page-skeleton-${index}`} className="h-28 rounded-xl" />)}
            </div>
            <Skeleton className="h-72 rounded-xl" />
          </main>
        </div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (roles && user.role !== 'OWNER' && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/sso" element={<SsoPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="organization" element={<OrganizationPage />} />
            <Route
              path="employees"
              element={
                <ProtectedRoute roles={['HR', 'TEAM_LEADER', 'MANAGER', 'JUNIOR_MANAGER']}>
                  <EmployeesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="teams"
              element={
                <ProtectedRoute roles={['HR', 'TEAM_LEADER']}>
                  <TeamsPage />
                </ProtectedRoute>
              }
            />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route path="leaves" element={<LeavesPage />} />
            <Route
              path="policies"
              element={
                <ProtectedRoute roles={['HR']}>
                  <PoliciesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="audit"
              element={
                <ProtectedRoute roles={['HR']}>
                  <AuditPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="timer-review"
              element={
                <ProtectedRoute roles={['HR']}>
                  <TimerReviewPage />
                </ProtectedRoute>
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
