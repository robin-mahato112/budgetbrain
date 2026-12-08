import { useState } from 'react';
import { BrowserRouter, Outlet } from 'react-router-dom';
import Sidebar from './components/layout/Sidebar';
import TopNavbar from './components/layout/TopNavbar';
import ComplianceGate from './features/compliance/ComplianceGate';
import AppRoutes from './routes/AppRoutes';
import { FinanceProvider } from './context/FinanceContext';

function AppShell() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  return (
    <FinanceProvider><div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} onOpen={() => setSidebarOpen(true)} />
      <div className="app-main">
        <TopNavbar />
        <p className="data-provenance">Manual balance snapshot · Demo imports are fictional · No live bank connection. Update your balance after spending.</p>
        <main id="main-content" tabIndex={-1} className="app-content"><Outlet /></main>
      </div>
      <ComplianceGate />
    </div></FinanceProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes shell={AppShell} />
    </BrowserRouter>
  );
}
