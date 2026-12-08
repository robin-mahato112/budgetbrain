import { Download, History, KeyRound, Landmark, LogOut, Trash2, UserCog } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import PageContainer from '../components/layout/PageContainer';
import { useAuth } from '../hooks/useAuth';
import { useFinance } from '../hooks/useFinance';
import { authService } from '../services/authService';
import PlanHistory from '../components/settings/PlanHistory';
import './PlanHistory.css';

const tabs = ['Account', 'Security', 'Demo Bank', 'Plan history', 'Data & Privacy'];

export default function Settings() {
  const { user, logout, updateProfile } = useAuth();
  const { disconnectDemoBank } = useFinance();
  const navigate = useNavigate();
  const [active, setActive] = useState(tabFromHash());
  const [profile, setProfile] = useState({ name: user?.name || '', email: user?.email || '', currentPassword: '', newPassword: '' });
  const [deletePassword, setDeletePassword] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    const onHash = () => setActive(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy('profile');
    setStatus('');
    try {
      const email = profile.email.trim().toLowerCase();
      const saved = await updateProfile({
        name: profile.name,
        email: email !== user?.email ? email : undefined,
        newPassword: profile.newPassword || undefined,
        currentPassword: profile.currentPassword,
      });
      setStatus('Account settings updated.');
      setProfile({ name: saved.name, email: saved.email, currentPassword: '', newPassword: '' });
    } catch (error) {
      setStatus(error.response?.data?.message || 'Account update failed.');
    } finally {
      setBusy('');
    }
  };

  const downloadData = async () => {
    setBusy('export');
    setStatus('');
    try {
      const data = await authService.exportData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `budgetbrain-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setStatus('Your data export has downloaded.');
    } catch {
      setStatus('Data export failed. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const removeAccount = async () => {
    if (!deletePassword.trim() || !window.confirm('Permanently delete your account and saved data?')) return;
    setBusy('delete');
    try {
      await authService.deleteAccount(deletePassword);
      logout();
      navigate('/login');
    } catch (error) {
      setStatus(error.response?.data?.message || 'Account deletion failed.');
      setBusy('');
    }
  };

  return (
    <PageContainer eyebrow="Account" title="Settings" description="Manage your account, review plan changes and export your data.">
      <div className="settings-tabs" role="tablist">
        {tabs.map((tab) => (
          <button key={tab} type="button" className={active === tab ? 'settings-tabs__active' : ''} onClick={() => setActive(tab)} role="tab" aria-selected={active === tab}>{tab}</button>
        ))}
      </div>

      {active === 'Account' && (
        <SettingsCard icon={UserCog} title="Account" text="Update profile details. Email and password changes require your current password.">
          <form className="settings-form" onSubmit={saveProfile}>
            <Input label="Name" value={profile.name} onChange={(event) => setProfile((current) => ({ ...current, name: event.target.value }))} />
            <Input label="Email" type="email" value={profile.email} onChange={(event) => setProfile((current) => ({ ...current, email: event.target.value }))} />
            <Input label="New password" type="password" value={profile.newPassword} onChange={(event) => setProfile((current) => ({ ...current, newPassword: event.target.value }))} />
            <Input label="Current password for sensitive changes" type="password" value={profile.currentPassword} onChange={(event) => setProfile((current) => ({ ...current, currentPassword: event.target.value }))} />
            <Button disabled={busy === 'profile'}>{busy === 'profile' ? 'Saving...' : 'Save account'}</Button>
          </form>
          <div className="settings-actions">
            <Button type="button" variant="secondary" onClick={() => navigate('/payday-setup')}>Change safety buffer</Button>
            <Button type="button" variant="secondary" onClick={() => navigate('/protected-essentials')}>Edit or pause bills</Button>
          </div>
        </SettingsCard>
      )}

      {active === 'Security' && (
        <SettingsCard icon={KeyRound} title="Security" text="Sensitive actions require your current password.">
          <Button type="button" variant="secondary" onClick={() => setActive('Account')}>Change email or password</Button>
          <Button type="button" variant="secondary" icon={LogOut} onClick={logout}>Logout current session</Button>
        </SettingsCard>
      )}

      {active === 'Demo Bank' && (
        <SettingsCard icon={Landmark} title="Demo Bank" text="Demo data is for testing and portfolio demonstration only. No real bank account is connected.">
          <div className="settings-actions">
            <Button type="button" onClick={() => navigate('/connect-bank')}>Review fictional sample data</Button>
            <Button type="button" variant="secondary" onClick={async () => { const result = await disconnectDemoBank(); setStatus(result.ok ? 'Demo bank data reset.' : result.message); }}>Reset demo data</Button>
          </div>
        </SettingsCard>
      )}

      {active === 'Data & Privacy' && (
        <SettingsCard icon={Trash2} title="Data & Privacy" text="Download your plan, bills, transactions and change history, or permanently delete this account.">
          <div className="settings-actions">
            <Button variant="secondary" icon={Download} disabled={Boolean(busy)} onClick={downloadData}>{busy === 'export' ? 'Preparing...' : 'Export my data'}</Button>
          </div>
          <Input label="Current password to delete account" type="password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} />
          <Button variant="danger" disabled={!deletePassword.trim() || Boolean(busy)} onClick={removeAccount}>{busy === 'delete' ? 'Deleting...' : 'Delete account'}</Button>
        </SettingsCard>
      )}

      {active === 'Plan history' && (
        <SettingsCard icon={History} title="Plan history" text="Expand a change to see the previous and updated values. History starts when change tracking was enabled.">
          <PlanHistory />
        </SettingsCard>
      )}

      {status && <p className="status-message" role="status">{status}</p>}
    </PageContainer>
  );
}

function SettingsCard({ icon: Icon, title, text, children }) {
  return (
    <Card className="settings-card settings-card--focused">
      <Icon size={22} />
      <div><h2>{title}</h2><p>{text}</p></div>
      {children}
    </Card>
  );
}

function tabFromHash() {
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (hash === 'security') return 'Security';
  if (hash === 'privacy') return 'Data & Privacy';
  if (hash === 'history') return 'Plan history';
  return 'Account';
}
