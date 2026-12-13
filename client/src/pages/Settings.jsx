import DeviceSettings from '../local/DeviceSettings';
import { Download, KeyRound, Landmark, LogOut, ShieldCheck, Sparkles, Trash2, UserCog } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import PageContainer from '../components/layout/PageContainer';
import { useAuth } from '../hooks/useAuth';
import { useFinance } from '../hooks/useFinance';
import { accountError, authService } from '../services/authService';

const local = import.meta.env.VITE_BROWSER_APP === 'true';
const tabs = local ? { account: 'Budget & backup', payday: 'Payday', notifications: 'Notifications', ai: 'AI & privacy' } : {
  account: 'Account', security: 'Security', payday: 'Payday', demo: 'Demo Bank',
  privacy: 'Data & Privacy', ai: 'AI Settings', notifications: 'Notifications',
};
const notifications = {
  lowSafeAlert: 'Low safe-to-spend alert',
  recoveryAlert: 'Recovery Mode alert',
  paydayReminder: 'Payday reminder',
  billDueReminder: 'Bill due reminder',
  dataOutdatedReminder: 'Data outdated reminder',
};
const preferenceKeys = {
  payday: ['defaultPayday', 'paydayCadence', 'currency', 'timezone', 'weekStart'],
  notifications: Object.keys(notifications),
  ai: ['allowAiFinancialSummary', 'currentPassword'],
};
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const zones = Intl.supportedValuesOf?.('timeZone') || ['Australia/Sydney', 'Pacific/Auckland', 'Asia/Kathmandu'];
const removals = {
  finance: ['Clear financial data', 'Delete transactions, schedules, shifts, balances, budgets, savings and debts? Any linked bank will be disconnected. Documents and chats are separate.'],
  documents: ['Delete uploaded documents', 'Delete pending document and Quick Add previews? Previously confirmed transactions will stay in your ledger.'],
  history: ['Clear AI history', 'Delete chats and messages? AI usage counts will stay in place.'],
  account: ['Delete account', 'Permanently delete your account and all saved data? Any linked bank will be disconnected.'],
};

export default function Settings() {
  const { user, logout, endSession, updateAccount, savePreferences } = useAuth();
  const { disconnectDemoBank, refreshTransactions } = useFinance();
  const navigate = useNavigate();
  const hash = useLocation().hash.slice(1).toLowerCase();
  const active = Object.hasOwn(tabs, hash) ? hash : 'account';
  const [profile, setProfile] = useState({ name: user.name, email: user.email, currentPassword: '', newPassword: '' });
  const [prefs, setPrefs] = useState({ ...user.preferences, currentPassword: '' });
  const [deletePassword, setDeletePassword] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStatus('');
    setDeletePassword('');
    setPrefs({ ...user.preferences, currentPassword: '' });
    setProfile({ name: user.name, email: user.email, currentPassword: '', newPassword: '' });
  }, [active]);

  const run = async (work) => {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      await work();
    } catch (error) {
      setStatus(accountError(error, 'Unable to complete the request. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const refresh = async (message) => {
    try {
      await refreshTransactions();
      setStatus(message);
    } catch {
      setStatus(message + ' Reload to see the latest figures.');
    }
  };

  const saveProfile = (event) => {
    event.preventDefault();
    run(async () => {
      const next = await updateAccount({
        name: profile.name.trim(),
        email: profile.email !== user.email ? profile.email : undefined,
        newPassword: profile.newPassword || undefined,
        currentPassword: profile.currentPassword,
      });
      setProfile({ name: next.name, email: next.email, currentPassword: '', newPassword: '' });
      setStatus(next.verificationSent ? 'Account updated. Check your new inbox for the verification link.' : 'Account settings updated.');
    });
  };

  const savePrefs = (event) => {
    event.preventDefault();
    run(async () => {
      // Each tab sends only its own fields so ordinary preferences never
      // request reauthentication or silently modify an AI permission.
      const changes = Object.fromEntries(preferenceKeys[active].map((key) => [key, prefs[key]]));
      const next = await savePreferences(changes);
      setPrefs({ ...next, currentPassword: '' });
      await refresh('Settings saved.');
    });
  };

  const downloadData = async () => {
    const data = await authService.exportData();
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `budgetbrain-data-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus('Your data export is ready.');
  };

  const remove = (kind) => {
    if (!deletePassword || !window.confirm(removals[kind][1])) return;
    run(async () => {
      if (kind === 'account') {
        await authService.deleteAccount(deletePassword);
        endSession();
        navigate('/login', { replace: true });
        return;
      }
      await authService.clearData(kind, deletePassword);
      setDeletePassword('');
      await refresh({ finance: 'Financial data cleared.', documents: 'Pending previews deleted.', history: 'AI history cleared.' }[kind]);
    });
  };

  const pref = (field) => (event) => {
    const { type, value, checked } = event.target;
    setPrefs((current) => ({ ...current, [field]: type === 'checkbox' ? checked : value }));
  };
  const account = (field) => (event) => {
    const { value } = event.target;
    setProfile((current) => ({ ...current, [field]: value }));
  };

  return (
    <PageContainer eyebrow={local ? 'This browser' : 'Account'} title="Settings" description={local ? 'Your budget, payday defaults and reminders.' : 'Manage your account, payday defaults and privacy choices.'}>
      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        {Object.entries(tabs).map(([key, tab]) => (
          <button key={key} type="button" className={active === key ? 'settings-tabs__active' : ''} onClick={() => navigate({ hash: key }, { replace: true })} role="tab" aria-selected={active === key} disabled={busy}>{tab}</button>
        ))}
      </div>

      {local && active === 'account' && <DeviceSettings/>}
      {!local && active === 'account' && (
        <SettingsCard icon={UserCog} title="Account" text="Enter your current password when changing your email or password.">
          <div className="account-verification">
            {user.emailVerified ? <p>Email verified</p> : (
              <>
                <p>{!user.mailEnabled ? 'Email verification is unavailable until email delivery is configured.' :
                  user.verificationSent ? 'Verification sent. Check your inbox.' : 'Verify your email to link an Australian bank account.'}</p>
                {user.mailEnabled && <Button type="button" variant="secondary" size="small" disabled={busy}
                  onClick={() => run(async () => setStatus((await authService.resendVerification()).message))}>Send verification email</Button>}
              </>
            )}
          </div>
          <form className="settings-form" onSubmit={saveProfile}>
            <Input label="Name" minLength={2} maxLength={100} required value={profile.name} onChange={account('name')} />
            <Input label="Email" type="email" required value={profile.email} onChange={account('email')} />
            <Input label="New password" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={profile.newPassword} onChange={account('newPassword')} />
            <Input label="Current password for sensitive changes" type="password" autoComplete="current-password" required={Boolean(profile.newPassword || profile.email !== user.email)} value={profile.currentPassword} onChange={account('currentPassword')} />
            <Button disabled={busy}>Save account</Button>
          </form>
        </SettingsCard>
      )}

      {active === 'security' && (
        <SettingsCard icon={KeyRound} title="Security" text="Ending your sessions signs you out on all devices when the server is reachable.">
          <Link className="text-link" to="/settings#account">Change password</Link>
          <Link className="text-link" to="/forgot-password">Request a password reset link</Link>
          <Button type="button" variant="secondary" icon={LogOut} onClick={logout}>Sign out everywhere</Button>
        </SettingsCard>
      )}

      {active === 'payday' && (
        <SettingsCard icon={ShieldCheck} title="Payday preferences" text="Defaults for a new plan. Changing the currency changes display labels only. Amounts are never converted.">
          <form className="settings-form" onSubmit={savePrefs}>
            <label>Default payday<select value={prefs.defaultPayday} onChange={pref('defaultPayday')}>{days.map((day) => <option key={day}>{day}</option>)}</select></label>
            <label>Income frequency<select value={prefs.paydayCadence} onChange={pref('paydayCadence')}><option value="weekly">Weekly</option><option value="fortnightly">Fortnightly</option><option value="monthly">Monthly</option></select></label>
            <label>Currency<select value={prefs.currency} onChange={pref('currency')}><option>AUD</option><option>USD</option><option>NZD</option></select></label>
            <Input label="Timezone" list="timezones" value={prefs.timezone} onChange={pref('timezone')} required />
            <datalist id="timezones">{[...zones, 'UTC'].map((zone) => <option key={zone} value={zone} />)}</datalist>
            <label>Week start day<select value={prefs.weekStart} onChange={pref('weekStart')}><option>Monday</option><option>Sunday</option></select></label>
            <Button disabled={busy}>Save payday preferences</Button>
          </form>
        </SettingsCard>
      )}

      {active === 'demo' && (
        <SettingsCard icon={Landmark} title="Demo bank" text="Sample bank records let you explore the app with fictional data.">
          <div className="settings-actions">
            <Button type="button" onClick={() => navigate('/connect-bank')}>Manage bank connections</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => run(async () => {
              const result = await disconnectDemoBank();
              setStatus(result.ok ? 'Demo data reset.' : result.message);
            })}>Reset demo data</Button>
          </div>
        </SettingsCard>
      )}

      {active === 'privacy' && (
        <SettingsCard icon={Trash2} title="Data & Privacy" text="Your JSON export contains sensitive information. Keep it in a private location.">
          <Button variant="secondary" icon={Download} disabled={busy} onClick={() => run(downloadData)}>Export my data</Button>
          <p>Enter your password before deleting anything. These actions are permanent.</p>
          <Input label="Current password" type="password" autoComplete="current-password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} />
          <div className="settings-actions">
            {Object.entries(removals).map(([key, [label]]) => (
              <Button key={key} variant={key === 'account' ? 'danger' : 'secondary'} disabled={!deletePassword || busy} onClick={() => remove(key)}>{label}</Button>
            ))}
          </div>
          <div className="inline-links"><Link to="/privacy">Privacy notice</Link><Link to="/terms">Terms</Link></div>
        </SettingsCard>
      )}

      {local && active === 'ai' && <SettingsCard icon={Sparkles} title="On-device AI" text="BudgetBrain recognises short English questions on your device. It uses the forecast to calculate amounts and can miss unfamiliar phrasing.">
        <p>Questions and budget figures stay in this browser. The spending forecast compares your recent daily average with weekday estimates when enough history is available.</p>
        <Link className="text-link" to="/coach">Ask BudgetBrain</Link>
        <Link className="text-link" to="/privacy">Privacy notice</Link>
      </SettingsCard>}
      {!local && active === 'ai' && (
        <SettingsCard icon={Sparkles} title="AI Settings" text="AI explanations are educational only. You can use the budgeting tools with AI turned off.">
          <form className="settings-form" onSubmit={savePrefs}>
            <label className="settings-toggle"><input type="checkbox" checked={Boolean(prefs.allowAiFinancialSummary)} onChange={pref('allowAiFinancialSummary')} /> Enable AI explanations</label>
            <p>When enabled, requesting an explanation sends your financial summary to Groq. See the <Link className="text-link" to="/privacy">privacy notice</Link>.</p>
            <Input label="Current password for AI privacy changes" type="password" autoComplete="current-password" required value={prefs.currentPassword} onChange={pref('currentPassword')} />
            <Button disabled={busy}>Save AI settings</Button>
          </form>
        </SettingsCard>
      )}

      {active === 'notifications' && (
        <SettingsCard icon={ShieldCheck} title="Notifications" text="Choose which alerts you want to see in the app.">
          <form className="settings-form" onSubmit={savePrefs}>
            {Object.entries(notifications).map(([key, label]) => (
              <label className="settings-toggle" key={key}><input type="checkbox" checked={Boolean(prefs[key])} onChange={pref(key)} /> {label}</label>
            ))}
            <Button disabled={busy}>Save notifications</Button>
          </form>
        </SettingsCard>
      )}
      {status && <p className="status-message" role="status">{status}</p>}
    </PageContainer>
  );
}

function SettingsCard({ icon: Icon, title, text, children }) {
  return (
    <Card className="settings-card settings-card--focused" role="tabpanel" aria-label={title}>
      <Icon size={22} />
      <div><h2>{title}</h2><p>{text}</p></div>
      {children}
    </Card>
  );
}
