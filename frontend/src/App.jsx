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

function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-8 text-sm text-slate-500">Loading...</div>;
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
