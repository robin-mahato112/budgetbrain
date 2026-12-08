import { useState } from 'react';
import { FileUp, Save, Sparkles, Trash2 } from 'lucide-react';
import { budgetService } from '../../services/budgetService';
import { useFinance } from '../../hooks/useFinance';
import Button from '../common/Button';
import Card from '../common/Card';

const kinds = [
  { value: 'receipt', label: 'Upload receipt' },
  { value: 'payslip', label: 'Upload payslip' },
  { value: 'bill', label: 'Bill' },
  { value: 'invoice', label: 'Invoice' },
  { value: 'screenshot', label: 'Screenshot' },
];

export default function SmartEntryPanel({ payslipOnly = false }) {
  const { refreshTransactions } = useFinance();
  const [kind, setKind] = useState(payslipOnly ? 'payslip' : 'receipt');
  const [file, setFile] = useState(null);
  const [quickText, setQuickText] = useState('');
  const [preview, setPreview] = useState(null);
  const [edited, setEdited] = useState({});
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [useAi, setUseAi] = useState(false);
  async function perform(action) {
    if (busy) return;
    setBusy(true); setError(''); setStatus('');
    try { await action(); }
    catch (err) { setError(err.response?.data?.message || 'Could not complete this action. Try again.'); }
    finally { setBusy(false); }
  }

  const runUpload = async (event) => {
    event.preventDefault();
    if (!file) return;
    setStatus('');
    const next = await budgetService.uploadDocument({ file, kind });
    setPreview(next);
    setEdited(next.extractedData);
  };

  const runQuickAdd = async () => {
    if (!quickText.trim()) return;
    setStatus('');
    const next = await budgetService.quickAddPreview(quickText, useAi);
    setPreview(next);
    setEdited(next.extractedData);
  };

  const save = async () => {
    if (!preview) return;
    const result = await budgetService.confirmDocument(preview.id, edited);
    setPreview(null);
    setEdited({});
    setFile(null);
    setQuickText('');
    setStatus(result.protectedBill ? 'Unpaid bill added to Protected Essentials.' : `${result.saved} confirmed item${result.saved === 1 ? '' : 's'} saved.`);
    try { await refreshTransactions(); }
    catch { setStatus('Saved. Reload the dashboard for the updated totals.'); }
  };

  const discard = async () => {
    if (preview) await budgetService.deleteDocument(preview.id);
    setPreview(null);
    setEdited({});
  };

  return (
    <Card className="smart-entry-card">
      <div className="card-heading">
        <div>
          <h2>{payslipOnly ? 'Upload payslip' : 'Update your daily plan'}</h2>
        </div>
        <Sparkles size={20} />
      </div>
      {!preview && <div className="smart-entry-options">
        <form onSubmit={event => { event.preventDefault(); void perform(() => runUpload(event)); }}>
          {!payslipOnly && <label>
            Document type
            <select value={kind} onChange={(event) => setKind(event.target.value)}>
              {kinds.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>}
          <label className="file-drop file-drop--compact">
            <FileUp size={20} />
            <strong>{file?.name || 'Upload so BudgetBrain can preview details before saving.'}</strong>
            <input type="file" accept=".png,.jpg,.jpeg,.pdf,.txt,image/png,image/jpeg,application/pdf,text/plain" onChange={(event) => setFile(event.target.files?.[0] || null)} />
          </label>
          <Button type="submit" size="small" disabled={busy || !file}>{payslipOnly ? 'Preview payslip' : 'Preview document'}</Button>
        </form>
        {!payslipOnly && <div>
          <label>
            Quick add sentence
            <textarea value={quickText} onChange={(event) => setQuickText(event.target.value)} placeholder="I spent $25 on lunch and $60 on petrol today." />
          </label>
          <label className="checkbox-field"><input type="checkbox" checked={useAi} onChange={event => setUseAi(event.target.checked)} />Use AI extraction (sends this sentence to Groq)</label>
          <Button type="button" size="small" variant="secondary" onClick={() => perform(runQuickAdd)} disabled={busy || !quickText.trim()}>Preview sentence</Button>
        </div>}
      </div>}
      {preview && (
        <div className="extraction-preview">
          <span>{preview.extractionStatus === 'AI_DETECTED' ? 'AI extraction' : 'Entry preview'} · Review before saving.</span>
          {preview.extractionMessage && <p>{preview.extractionMessage}</p>}
          <p>{edited.paymentStatus === 'due' ? 'This bill counts toward essentials when it is due in this pay cycle.' : 'Saving adds to transaction history. Update your balance separately if it has changed.'}</p>
          <EditablePreview data={edited} onChange={setEdited} />
          <div className="preview-actions">
            <Button type="button" size="small" icon={Save} disabled={busy} onClick={() => perform(save)}>{edited.paymentStatus === 'due' ? 'Protect unpaid bill' : 'Save confirmed'}</Button>
            <Button type="button" size="small" variant="secondary" icon={Trash2} disabled={busy} onClick={() => perform(discard)}>Discard</Button>
          </div>
        </div>
      )}
      {status && <p className="status-message" role="status">{status}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Card>
  );
}

function EditablePreview({ data, onChange }) {
  if (Array.isArray(data.items)) {
    return (
      <div className="quick-preview-list">
        {data.items.map((item, index) => (
          <div key={index} className="quick-preview-row">
            <label>Description
              <input aria-label={`Item ${index + 1} description`} value={item.description || ''} onChange={(event) => updateItem(onChange, data, index, 'description', event.target.value)} />
            </label>
            <label>Amount
              <input aria-label={`Item ${index + 1} amount`} type="number" step="0.01" min="0.01" value={item.amount || ''} onChange={(event) => updateItem(onChange, data, index, 'amount', event.target.value)} />
            </label>
            <label>Type
              <select aria-label={`Item ${index + 1} type`} value={item.type || 'expense'} onChange={event => updateItem(onChange, data, index, 'type', event.target.value)}><option value="expense">Expense</option><option value="income">Income</option></select>
            </label>
            <label>Date
              <input aria-label={`Item ${index + 1} date`} type="date" value={item.occurredAt || ''} onChange={event => updateItem(onChange, data, index, 'occurredAt', event.target.value)} />
            </label>
            <label>Category
              <input aria-label={`Item ${index + 1} category`} value={item.category || ''} onChange={(event) => updateItem(onChange, data, index, 'category', event.target.value)} />
            </label>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="preview-grid">
      {Object.entries(data).filter(([key]) => !['aiDetected','type','recurring','hoursWorked','hourlyRate','superannuation','payPeriod','paymentType','grossPay','taxWithheld'].includes(key)).map(([key, value]) => (
        <label key={key}>
          {labelFor(key)}
          {key === 'paymentStatus' ? <select value={value} onChange={event => onChange({ ...data, [key]: event.target.value })}><option value="due">Unpaid · protect until due</option><option value="paid">Paid · record expense</option></select> :
            <input type={['payDate','dueDate','occurredAt'].includes(key) ? 'date' : 'text'} value={value ?? ''} onChange={(event) => onChange({ ...data, [key]: event.target.value })} />}
        </label>
      ))}
    </div>
  );
}

function updateItem(onChange, data, index, key, value) {
  const items = data.items.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item);
  onChange({ ...data, items });
}

function labelFor(key) {
  return key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());
}
