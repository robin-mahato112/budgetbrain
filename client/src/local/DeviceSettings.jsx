import { useState } from 'react';
import { Download, KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import Input from '../components/common/Input';
import Card from '../components/common/Card';
import Button from '../components/common/Button';
import { encryptedBackup, removeBudget, changePassphrase } from './session.js';

export default function DeviceSettings() {
  const { user, logout, updateAccount, sample } = useAuth();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(work) {
    setBusy(true);
    setStatus('');
    try { setStatus(await work()); }
    catch (err) { setStatus(err.message); }
    finally { setBusy(false); }
  }
  async function download() {
    const body = await encryptedBackup();
    const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'BudgetBrain-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return 'Backup created. Keep it safe with the passphrase you used today.';
  }
  const saveName = e => {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get('name');
    run(async () => { await updateAccount({ name }); return 'Budget name updated.'; });
  };
  const update = e => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    run(async () => {
      if (data.get('new') !== data.get('confirm')) throw new Error('The new passphrases must match.');
      await changePassphrase(data.get('current'), data.get('new'));
      form.reset();
      return 'Passphrase changed. Older backups still need their original passphrase.';
    });
  };
  const remove = e => {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get('current');
    if (!window.confirm('Permanently delete the personal budget from this browser? Only a downloaded backup can restore it.')) return;
    run(async () => { await removeBudget(password); sample(); });
  };
  return <div className="device-settings" role="tabpanel">
    {status && <p role="status" className="status-message">{status}</p>}
    {user._id === 'sample' ? <Card className="plan-card">
      <h2>Sample budget</h2>
      <p>Explore fictional data. Sample changes disappear when you reload or leave the sample. Use a personal budget to save your own records.</p>
      <div className="plan-actions"><Button onClick={logout}>Open my budget</Button>
        <Button variant="secondary" icon={RefreshCw} onClick={() => { if (confirm('Reset all sample edits?')) sample(); }}>Reset sample</Button></div>
    </Card> : <>
      <Card className="plan-card">
        <h2>This device</h2>
        <p>Your budget is encrypted in this browser. Reloading or 15 minutes of inactivity locks it. Clearing site data or losing the passphrase can make it unrecoverable.</p>
        <form className="stack-form" onSubmit={saveName}>
          <Input name="name" label="Budget name" required maxLength={100} defaultValue={user.name}/>
          <Button disabled={busy}>Save name</Button>
        </form>
        <div className="plan-actions"><Button icon={Download} variant="secondary" disabled={busy} onClick={() => run(download)}>Download encrypted backup</Button>
          <Button variant="ghost" onClick={logout}>Lock budget</Button></div>
        <p>Restore by selecting “My budget” and then “Restore encrypted backup” in a browser without a personal budget. You’ll need the original passphrase.</p>
      </Card>
      <Card className="plan-card">
        <h2>Change passphrase</h2>
        <form className="stack-form" onSubmit={update}>
          <Input name="current" type="password" label="Current passphrase" autoComplete="current-password" required/>
          <Input name="new" type="password" label="New passphrase" autoComplete="new-password" minLength={12} maxLength={256} required/>
          <Input name="confirm" type="password" label="Confirm new passphrase" autoComplete="new-password" required/>
          <Button variant="secondary" icon={KeyRound} disabled={busy}>Change passphrase</Button>
        </form>
      </Card>
      <Card className="plan-card">
        <details><summary>Delete this budget</summary>
          <form className="stack-form" onSubmit={remove}>
            <Input id="delete-passphrase" name="current" type="password" label="Passphrase to delete" autoComplete="current-password" required/>
            <Button variant="danger" icon={Trash2} disabled={busy}>Delete this budget</Button>
          </form>
        </details>
      </Card>
    </>}
    <div className="inline-links"><Link to="/privacy">Privacy notice</Link><Link to="/terms">Terms</Link></div>
  </div>;
}
