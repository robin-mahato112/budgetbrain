import { useCallback, useEffect, useState } from 'react';
import { ChartNoAxesCombined, HardDrive, LockKeyhole, ShieldCheck } from 'lucide-react';
import App from '../App';
import { AuthContext } from '../context/AuthContext';
import { authService } from '../services/authService';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import { channelId, createBudget, hasVault, lock, startSample, unlock } from './session.js';
import './workspace.css';

function Unlock({ saved, open, sample }) {
  const [mode, setMode] = useState(saved ? 'unlock' : 'create');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const create = mode === 'create';
  const restore = mode === 'restore';
  const title = saved ? 'Unlock your budget' : create ? 'Start your own budget' : 'Restore your budget';
  const submit = async event => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const passphrase = form.get('passphrase');
      if (create && form.get('repeat') !== passphrase) throw new Error('The two passphrases must match.');
      let backup;
      if (restore) {
        const file = form.get('backup');
        if (!file?.size || file.size > 64 * 1024 * 1024) throw new Error('Choose a backup under 64 MB.');
        backup = JSON.parse(await file.text());
        if (!backup) throw new Error('Choose a BudgetBrain backup.');
      }
      const user = create ? await createBudget(form.get('name'), passphrase) : await unlock(passphrase, backup);
      open(user, create ? '/payday-setup' : restore ? '/' : null);
    } catch (e) {
      setError(e instanceof SyntaxError ? 'Choose a valid encrypted BudgetBrain backup.' : e.message);
      setBusy(false);
    }
  };
  return <main className="device-screen">
    <div className="device-card card">
      <div className="device-brand"><ChartNoAxesCombined size={23}/>BudgetBrain</div>
      <h1>{title}</h1>
      <p>{saved ? 'Enter your passphrase to open the budget saved in this browser.' :
        'Saved in this browser only. No email, bank login or cloud account required.'}</p>
      <form className="stack-form" onSubmit={submit} key={mode}>
        {create && <Input name="name" label="Budget name" placeholder="My budget" maxLength={100} autoComplete="off"/>}
        {restore && <Input name="backup" label="Encrypted backup file" type="file" required accept=".json,.bbudget"/>}
        <Input name="passphrase" type="password" label={create ? 'Passphrase · 12 characters minimum' : 'Passphrase'}
          autoComplete={create ? 'new-password' : 'current-password'} minLength={12} maxLength={256} required/>
        {create && <Input name="repeat" type="password" label="Repeat passphrase" autoComplete="new-password" required/>}
        {error && <p role="alert" className="form-error">{error}</p>}
        {!saved && <p className="device-note"><ShieldCheck size={19}/>Keep your passphrase safe. It can’t be reset. Download a backup in Settings before clearing browser data or changing devices.</p>}
        <Button type="submit" icon={LockKeyhole} disabled={busy}>{busy ? 'Opening…' : create ? 'Create my budget' : restore ? 'Restore backup' : 'Unlock budget'}</Button>
      </form>
      {!saved && <Button variant="secondary" icon={HardDrive} onClick={() => { setMode(create ? 'restore' : 'create'); setError(''); }} disabled={busy}>
        {create ? 'Restore encrypted backup' : 'Start a new budget'}</Button>}
      <button className="text-link" type="button" disabled={busy} onClick={sample}>Explore the sample budget</button>
    </div>
  </main>;
}

export default function BrowserWorkspace() {
  const [user, setUser] = useState(null);
  const [saved, setSaved] = useState(null);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);
  const open = useCallback((who, path) => {
    if (path) window.history.replaceState(null, '', path);
    window.scrollTo(0, 0);
    setUser(who);
    setVersion(n => n + 1);
    setMessage('');
    if (who._id === 'private') setSaved(true);
  }, []);
  const sample = useCallback(() => open(startSample(), '/'), [open]);
  const close = useCallback(async () => {
    lock();
    setUser(null);
    setSaved(null);
    try { setSaved(await hasVault()); }
    catch { setMessage('Storage is unavailable. Allow site data to save a personal budget.'); }
  }, []);

  useEffect(() => {
    let active = true;
    hasVault().then(found => {
      if (!active) return;
      setSaved(found);
      if (!found) open(startSample());
    }).catch(() => { if (active) open(startSample()); });
    return () => { active = false; };
  }, [open]);

  useEffect(() => {
    if (user?._id !== 'private') return;
    const idleTime = 15 * 60_000;
    let timer, deadline;
    const extend = () => {
      clearTimeout(timer);
      deadline = Date.now() + idleTime;
      timer = setTimeout(close, idleTime);
    };
    const activity = () => Date.now() >= deadline ? close() : extend();
    const wake = () => { if (Date.now() >= deadline) close(); };
    const events = ['pointerdown', 'keydown', 'scroll'];
    for (const evt of events) window.addEventListener(evt, activity, { passive: true });
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pagehide', close);
    const channel = typeof BroadcastChannel !== 'undefined' && new BroadcastChannel('budgetbrain-change');
    if (channel) channel.onmessage = e => { if (e.data !== channelId()) close(); };
    extend();
    return () => {
      clearTimeout(timer);
      for (const evt of events) window.removeEventListener(evt, activity);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pagehide', close);
      if (channel) channel.close();
    };
  }, [user?._id, close]);

  if (!user && message) return <main className="device-screen"><div className="device-card card">
    <p role="alert">{message}</p><Button onClick={sample}>Use sample budget</Button></div></main>;
  if (!user && saved === null) return <main className="device-screen">Opening BudgetBrain…</main>;
  if (!user) return <Unlock saved={saved} open={open} sample={sample}/>;

  const updateAccount = async changes => {
    const next = await authService.updateProfile(changes);
    setUser(old => old?._id === next._id ? next : old);
    return next;
  };
  const savePreferences = async changes => {
    const preferences = await authService.updatePreferences(changes);
    setUser(old => old?._id === user._id ? { ...old, preferences } : old);
    return preferences;
  };
  return <AuthContext.Provider key={version} value={{
    user, local: true, loading: false, updateAccount, savePreferences,
    logout: close, endSession: close, sample, hasSavedBudget: saved,
  }}><App/></AuthContext.Provider>;
}
