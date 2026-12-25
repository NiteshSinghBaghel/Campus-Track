import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AccountProvider, useAccounts } from './context/AccountContext.js';
import { AppLayout } from './layouts/AppLayout.js';
import { Dashboard } from './pages/Dashboard.js';
import { AccountsPage } from './pages/AccountsPage.js';
import { ScannerPage } from './pages/ScannerPage.js';
import { AttendancePage } from './pages/AttendancePage.js';
import { TimetablePage } from './pages/TimetablePage.js';
import { LoginPage } from './pages/LoginPage.js';
import { InstallAppModal } from './components/InstallAppModal.js';

const ProtectedLayout: React.FC = () => {
  const { isAuthenticated, loading, accounts } = useAccounts();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-white">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-indigo-500 border-t-white rounded-full animate-spin" />
          <p className="text-xs text-slate-400 font-medium">Loading student workspace...</p>
        </div>
      </div>
    );
  }

  // Must have a valid auth token AND at least 1 registered primary account
  if (!isAuthenticated || accounts.length === 0) {
    return <Navigate to="/login" replace />;
  }

  return <AppLayout />;
};

const LoginRoute: React.FC = () => {
  const { isAuthenticated, loading, accounts } = useAccounts();

  if (loading) {
    return null;
  }

  if (isAuthenticated && accounts.length > 0) {
    return <Navigate to="/" replace />;
  }

  return <LoginPage />;
};

export function App() {
  return (
    <AccountProvider>
      <BrowserRouter>
        <InstallAppModal />
        <Routes>
          <Route path="/login" element={<LoginRoute />} />
          <Route path="/" element={<ProtectedLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="accounts" element={<AccountsPage />} />
            <Route path="scanner" element={<ScannerPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route path="timetable" element={<TimetablePage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AccountProvider>
  );
}

export default App;

