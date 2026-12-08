import {
  ChartNoAxesCombined,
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
import { useEffect, useRef } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

const links = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/connect-bank', label: 'Financial Sources', icon: Landmark },
  { to: '/payday-setup', label: 'Payday Setup', icon: WalletCards },
  { to: '/protected-essentials', label: 'Protected Essentials', icon: ShieldCheck },
  { to: '/transactions', label: 'Transactions', icon: ReceiptText },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export default function Sidebar({ open, onClose, onOpen }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const navigationRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    let frame;
    const focusDrawer = () => {
      const closeButton = navigationRef.current?.querySelector('button');
      // Responsive visibility can settle after the opening render.
      if (closeButton && getComputedStyle(closeButton).visibility === 'visible') closeButton.focus();
      else frame = requestAnimationFrame(focusDrawer);
    };
    frame = requestAnimationFrame(focusDrawer);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      triggerRef.current?.focus();
    };
  }, [open]);

  const handleNavigationKey = (event) => {
    if (!open) return;
    if (event.key === 'Escape') { onClose(); return; }
    if (event.key !== 'Tab') return;
    const items = navigationRef.current.querySelectorAll('a[href], button:not(:disabled)');
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <>
      <button ref={triggerRef} className="mobile-menu-button" onClick={onOpen} aria-label="Open navigation" aria-expanded={open} aria-controls="app-navigation"><Menu size={21} /></button>
      {open && <button className="sidebar-overlay" onClick={onClose} aria-label="Close navigation" />}
      <aside id="app-navigation" ref={navigationRef} onKeyDown={handleNavigationKey} className={`sidebar ${open ? 'sidebar--open' : ''}`} aria-label="Main navigation">
        <div className="sidebar__brand">
          <div className="sidebar__brand-mark"><ChartNoAxesCombined size={21} /></div>
          <div><strong>BudgetBrain</strong><span>Payday guardrail</span></div>
          <button className="sidebar__close" onClick={onClose} aria-label="Close navigation"><X size={20} /></button>
        </div>

        <nav className="sidebar__nav">
          <p className="sidebar__label">Your workspace</p>
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onClose}
              className={({ isActive }) => `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`}
            >
              <Icon size={19} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar__footer">
          <div className="sidebar__secure">
            <ReceiptText size={17} />
            <div><strong>Make room for life.</strong><span>Essentials first. Always.</span></div>
          </div>
          <button className="sidebar__link sidebar__logout" onClick={handleLogout}>
            <LogOut size={19} /><span>Logout</span>
          </button>
        </div>
      </aside>
    </>
  );
}
