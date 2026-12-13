import { useState, useEffect } from 'react';
import { BrowserRouter, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import Sidebar from './components/layout/Sidebar';
import TopNavbar from './components/layout/TopNavbar';
import ComplianceGate from './features/compliance/ComplianceGate';
import AppRoutes from './routes/AppRoutes';

function AppShell() {
  const { local, user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="app-shell">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} onOpen={() => setSidebarOpen(true)} />
      <div className="app-main">
        <TopNavbar />
        <main className="app-content">
          {local && user?._id === 'sample' && pathname !== '/' &&
            <p className="sample-notice">Fictional sample · Changes reset on reload. Choose My budget to save your own.</p>}
          <Outlet />
        </main>
      </div>
      {import.meta.env.VITE_BROWSER_APP !== 'true' && <ComplianceGate />}
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppRoutes shell={AppShell} />
    </BrowserRouter>
  );
}
