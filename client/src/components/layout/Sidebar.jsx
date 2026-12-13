import {
  ChartNoAxesCombined,
  Sparkles, PiggyBank, FilePlus2, ArrowUpRight, LockKeyhole,
  CalendarDays,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  ReceiptText,
  ShieldCheck,
  Settings,
  Smartphone,
  WalletCards,
  X,
} from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

const links = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/planner', label: 'Planner', icon: CalendarDays },
  { to: '/coach', label: 'AI coach', icon: Sparkles },
  { to: '/targets', label: 'Goals & limits', icon: PiggyBank },
  { to: '/payday-setup', label: 'Payday Setup', icon: WalletCards },
  { to: '/protected-essentials', label: 'Protected Essentials', icon: ShieldCheck },
  { to: '/transactions', label: 'Transactions', icon: ReceiptText },
  { to: '/smart-add', label: 'Smart Add', icon: FilePlus2 },
  { to: '/connect-bank', label: 'Connect Bank', icon: Landmark },
  { to: '/mini-guard', label: 'Mini Guard', icon: Smartphone },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export default function Sidebar({ open, onClose, onOpen }) {
  const { logout, local, user } = useAuth();
  const personal = user?._id === 'private';
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    if (!local) navigate('/login');
  };

  return (
    <>
      <button className="mobile-menu-button" onClick={onOpen} aria-label="Open navigation"><Menu size={21} /></button>
      {local && <nav className="device-dock" aria-label="Quick navigation">
        {[
          ['/', 'Home', LayoutDashboard], ['/planner', 'Planner', CalendarDays], ['/transactions', 'Ledger', ReceiptText],
          ['/coach', 'AI coach', Sparkles], ['/targets', 'Goals', PiggyBank],
        ].map(([to, label, Icon]) =>
          <NavLink key={to} to={to} end onClick={onClose}><Icon size={18}/>{label}</NavLink>)}
      </nav>}
      {open && <button className="sidebar-overlay" onClick={onClose} aria-label="Close navigation" />}
      <aside className={`sidebar ${open ? 'sidebar--open' : ''}`}>
        <div className="sidebar__brand">
          <div className="sidebar__brand-mark"><ChartNoAxesCombined size={21} /></div>
          <div><strong>BudgetBrain</strong><span>{local ? personal ? 'Personal budget' : 'Fictional sample' : 'Payday guardrail'}</span></div>
          <button className="sidebar__close" onClick={onClose} aria-label="Close navigation"><X size={20} /></button>
        </div>

        <nav className="sidebar__nav">
          <p className="sidebar__label">Workspace</p>
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onClose}
              className={({ isActive }) => `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`}
            >
              <Icon size={19} />
              <span>{local && to === '/connect-bank' ? personal ? 'Balance & imports' : 'Demo bank' : label}</span>
            </NavLink>
          ))}
          {local && <a className="sidebar__link" href="/try/" target="_blank" rel="noreferrer">
            <ArrowUpRight size={19}/>Payday simulator
          </a>}
        </nav>

        <div className="sidebar__footer">
          {local ? <button className="sidebar__link sidebar__logout" onClick={handleLogout}>
            <LockKeyhole size={19}/>{personal ? 'Lock budget' : 'My budget'}
          </button> : <>
          <div className="sidebar__secure">
            <ReceiptText size={17} />
            <div><strong>Protected essentials</strong><span>Safe-to-spend first</span></div>
          </div>
          <button className="sidebar__link sidebar__logout" onClick={handleLogout}>
            <LogOut size={19} /><span>Logout</span>
          </button></>}
        </div>
      </aside>
    </>
  );
}
