import { useTheme } from '../../hooks/useTheme';
import { Sun, Moon, Bell, LogOut, Settings, ShieldCheck, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useFinance } from '../../hooks/useFinance';

const titles = {
  '/': 'Dashboard',
  '/targets': 'Goals & limits',
  '/coach': 'AI coach',
  '/smart-add': 'Smart Add',
  '/planner': 'Planner',
  '/connect-bank': 'Connect Bank',
  '/payday-setup': 'Payday Setup',
  '/protected-essentials': 'Protected Essentials',
  '/transactions': 'Transactions',
  '/mini-guard': 'Mini Guard',
  '/settings': 'Settings',
};

export default function TopNavbar() {
  const { user, logout, local, sample } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { insights } = useFinance();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const close = (event) => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const handleLogout = () => {
    setOpen(false);
    logout();
    if (!local) navigate('/login');
  };

  return (
    <header className="top-navbar">
      <div className="top-navbar__heading">
        <span className="top-navbar__date">BudgetBrain</span>
        <strong>{local && location.pathname === '/connect-bank' ? (user._id === 'private' ? 'Balance & imports' : 'Demo bank') : titles[location.pathname] || 'Payday Guardrail'}</strong>
      </div>
      <div className="top-navbar__actions">
        {local ? <button className="profile-button device-switch" onClick={handleLogout}>
          <ShieldCheck size={16}/>{user._id === 'private' ? 'Lock budget' : 'My budget'}
        </button> : <div className="sync-pill" aria-label="Sync status">
          <ShieldCheck size={16} />
          <span>{insights?.linkedBalance != null ? 'Bank connected' : insights?.demoBank?.connected ? 'Demo Bank Connected' : 'No bank data connected'}</span>
          <strong>{insights?.confidence?.level || 'Not Ready'}</strong>
        </div>}
        {insights?.alerts?.length > 0 && (
          <Link to="/planner" className="profile-button" aria-label={insights.alerts.length + ' planning alerts'}>
            <Bell size={16} />{insights.alerts.length}
          </Link>
        )}
        <button type="button" className="profile-button" onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <div className="profile-menu" ref={menuRef}>
          <button className="profile-button" onClick={() => setOpen((value) => !value)} aria-label="Open account menu" aria-expanded={open}>
            <UserRound size={18} /><span>{user?.name || 'Profile'}</span>
          </button>
          {open && (
            <div className="profile-menu__panel" role="menu">
              {local ? <>
                <Link to="/settings#account" onClick={() => setOpen(false)} role="menuitem">Budget &amp; backup</Link>
                <Link to="/settings#notifications" onClick={() => setOpen(false)} role="menuitem">Notifications</Link>
                <Link to="/privacy" onClick={() => setOpen(false)} role="menuitem">Privacy</Link>
                {user._id === 'private' && <button type="button" onClick={sample} role="menuitem">Lock and view sample</button>}
              </> : <>
              <Link to="/settings#account" onClick={() => setOpen(false)} role="menuitem"><Settings size={16} />Account settings</Link>
              <Link to="/settings#account" onClick={() => setOpen(false)} role="menuitem">Profile</Link>
              <Link to="/settings#security" onClick={() => setOpen(false)} role="menuitem">Security</Link>
              <Link to="/settings#privacy" onClick={() => setOpen(false)} role="menuitem">Privacy</Link>
              <button type="button" onClick={handleLogout} role="menuitem"><LogOut size={16} />Logout</button>
              </>}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
