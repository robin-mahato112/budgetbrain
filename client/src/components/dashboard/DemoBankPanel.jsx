import { Landmark, RefreshCw, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useFinance } from '../../hooks/useFinance';
import { budgetService } from '../../services/budgetService';
import Button from '../common/Button';
import Card from '../common/Card';

export default function DemoBankPanel() {
  return import.meta.env.VITE_BROWSER_APP === 'true' ? <BrowserBankPanel /> : <ScenarioPanel />;
}

function BrowserBankPanel() {
  const { user } = useAuth();
  if (user?._id !== 'private') return <ScenarioPanel />;
  return (
    <Card className="demo-bank-card">
      <h2>Manage your balance</h2>
      <p>Live bank connections are unavailable. Switch to the sample budget to try fictional bank scenarios.</p>
      <p>
        <Link className="text-link" to="/payday-setup">Update your balance</Link>
        {' · '}
        <Link className="text-link" to="/transactions">Import a CSV</Link>
      </p>
    </Card>
  );
}

function ScenarioPanel() {
  const { insights, connectDemoBank, disconnectDemoBank } = useFinance();
  const [scenarios, setScenarios] = useState([]);
  const [selection, setSelection] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const connected = insights?.demoBank?.connected;
  const activeScenario = scenarios.find((item) => item.label === insights?.demoBank?.scenarioLabel);
  const scenario = selection || activeScenario?.id || 'freedom';

  useEffect(() => {
    let active = true;
    budgetService.getDemoScenarios()
      .then((items) => active && setScenarios(items))
      .catch(() => active && setError('Demo scenarios could not be loaded.'));
    return () => { active = false; };
  }, []);

  const sync = async () => {
    setLoading(true);
    setError('');
    setStatus('');
    const result = await connectDemoBank(scenario);
    setLoading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setStatus(`${result.message} Last synced: ${formatSyncTime(result.lastSyncedAt)}.`);
  };

  const disconnect = async () => {
    setLoading(true);
    setError('');
    setStatus('');
    const result = await disconnectDemoBank();
    setLoading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setStatus('Demo bank disconnected. Sample transactions were removed.');
  };

  if (insights?.linkedBalance != null) return null;

  return (
    <Card className="demo-bank-card">
      <div className="card-heading">
        <div>
          <span className="card-heading__eyebrow">Demo Bank Connection</span>
          <h2>Build your Payday Guardrail</h2>
        </div>
        <Landmark size={20} />
      </div>
      <p>{import.meta.env.VITE_BROWSER_APP === 'true'
        ? 'These fictional bank scenarios run in your browser. No real bank account is connected.'
        : 'This is demo bank data for portfolio/testing only. No real bank account is connected.'}</p>
      <p>Earlier entries are hidden during the demo. Anything you add or import stays in your ledger after you disconnect.</p>
      <div className="demo-bank-controls">
        <label>
          Choose demo scenario
          <select value={scenario} disabled={loading} onChange={(event) => setSelection(event.target.value)}>
            {scenarios.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <Button type="button" icon={RefreshCw} onClick={sync} disabled={loading || !scenarios.length}>
          {loading ? 'Syncing...' : connected ? 'Sync Demo Bank' : 'Connect Demo Bank'}
        </Button>
        {connected && (
          <Button type="button" variant="secondary" icon={Unplug} onClick={disconnect} disabled={loading}>
            Disconnect
          </Button>
        )}
      </div>
      {connected && (
        <div className="demo-bank-status" role="status">
          <strong>Demo Bank Connected</strong>
          <span>Last synced: {formatSyncTime(insights.demoBank.lastSyncedAt)}</span>
          <span>Confidence: {insights.confidence?.level || 'High'}</span>
        </div>
      )}
      {status && <p className="status-message" role="status">{status}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Card>
  );
}

function formatSyncTime(value) {
  if (!value) return 'Not synced yet';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not synced yet';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
