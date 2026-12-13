import AppLink from '../common/AppLink';
import { useEffect, useState } from 'react';
import { FileUp, Save, Trash2 } from 'lucide-react';
import { budgetService } from '../../services/budgetService';
import { useFinance } from '../../hooks/useFinance';
import Button from '../common/Button';
import Card from '../common/Card';
import '../../styles/smart-entry.css';

const kinds = ['receipt', 'payslip', 'bill', 'invoice', 'screenshot'];
const browserApp = import.meta.env.VITE_BROWSER_APP === 'true';
const label = (value) => value.charAt(0).toUpperCase() + value.slice(1);
const errorMessage = (error) => error.response?.data?.message || (browserApp && error.message) || 'Could not reach BudgetBrain. Please try again.';

export default function SmartEntryPanel({ initialKind = 'receipt' }) {
  const { refreshTransactions, insights } = useFinance();
  const payslipOnly = initialKind === 'payslip';
  const [kind, setKind] = useState(initialKind);
  const [file, setFile] = useState(null);
  const [documentText, setDocumentText] = useState('');
  const [text, setText] = useState('');
  const [pending, setPending] = useState([]);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    budgetService.getDocumentPreviews?.().then((data) => {
      if (active) setPending(data);
    }).catch(() => {
      if (active) setError('Could not load pending previews.');
    });
    return () => { active = false; };
  }, []);

  const act = async (operation) => {
    if (busy) return;
    setError('');
    setStatus('');
    setBusy(true);
    try { await operation(); } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  };

  const close = () => {
    setPending((items) => items.filter((item) => item.id !== draft.id));
    setDraft(null);
    setText('');
    setDocumentText('');
    setFile(null);
  };

  const submit = (event) => {
    event.preventDefault();
    act(async () => {
      const result = await budgetService.confirmDocument(draft.id, draft.extractedData);
      close();
      setStatus(result.schedule ? 'Bill added to your payment schedule.' :
        result.saved + ' confirmed item' + (result.saved === 1 ? '' : 's') + ' saved.');
      try { await refreshTransactions(); }
      catch { setError('Saved successfully. Refresh to update the totals.'); }
    });
  };

  const discard = () => act(async () => {
    try { await budgetService.deleteDocument(draft.id); }
    catch (err) { if (err.response?.status !== 404 && err.statusCode !== 404) throw err; }
    close();
    setStatus('Preview discarded.');
  });

  const previews = pending.filter((item) => !payslipOnly || item.kind === 'payslip');
  const isSchedule = draft?.extractedData.paymentStatus === 'due';
  const manual = browserApp && file && !(file.type === 'text/plain' || (!file.type && /\.txt$/i.test(file.name)));
  return (
    <Card className="smart-entry-card">
      <div className="card-heading">
        <div>
          <span className="card-heading__eyebrow">Smart Add</span>
          <h2>{payslipOnly ? (browserApp ? 'Add a payslip' : 'Upload payslip') : 'Update your payday guardrail'}</h2>
        </div>
      </div>
      {insights?.demoBank?.connected && <p className="data-warning">
        {browserApp
          ? 'The demo bank is active. Entries stay in the sample until you reload or leave it.'
          : 'Demo mode is on. Anything you save here stays in your personal ledger after you disconnect the demo.'}
        Disconnect first to schedule bills.
      </p>}
      {!draft && (
        <>
          <div className={'smart-entry-options' + (payslipOnly ? ' smart-entry-single' : '')}>
            <form onSubmit={(event) => {
              event.preventDefault();
              const source = browserApp && documentText.trim()
                ? new File([documentText], 'Pasted ' + kind + '.txt', { type: 'text/plain' }) : file;
              if (source) act(async () => setDraft(await budgetService.uploadDocument({ file: source, kind })));
            }}>
              {!payslipOnly && <label>Document type
                <select value={kind} onChange={(event) => setKind(event.target.value)} disabled={busy}>
                  {kinds.map((value) => <option key={value} value={value}>{label(value)}</option>)}
                </select>
              </label>}
              {browserApp && !file && (
                <label>Paste document text
                  <textarea value={documentText} disabled={busy} maxLength={131072}
                    placeholder={'Copy the text from your ' + kind + ' here.'}
                    onChange={(event) => setDocumentText(event.target.value)} />
                </label>
              )}
              {!documentText.trim() && (
                <label className="file-drop file-drop--compact">
                  <FileUp size={20} />
                  <strong>{file?.name || 'Choose a PNG, JPEG, PDF or text file'}</strong>
                  <input type="file" accept=".png,.jpg,.jpeg,.pdf,.txt" disabled={busy}
                    onChange={(event) => {
                      setFile(event.target.files?.[0] || null);
                      if (browserApp) event.target.value = '';
                    }} />
                </label>
              )}
              {browserApp && file && <button className="text-link" type="button" disabled={busy} onClick={() => setFile(null)}>Clear file</button>}
              <small>{browserApp
                ? 'Paste text or choose a .txt file up to 128 KB for suggestions. Photos and PDFs require manual entry. Files stay on your device. Resume previews for up to 24 hours.'
                : 'Processed on this server. We check the first three PDF text pages or the first scanned page. Preview fields expire in 24 hours.'}</small>
              <Button type="submit" size="small" disabled={busy || (!file && !documentText.trim())}>
                {manual ? 'Enter details manually' : payslipOnly ? 'Preview payslip' : 'Detect details'}
              </Button>
            </form>
            {!payslipOnly && (
              <div>
                <label>Quick add sentence
                  <textarea maxLength={1000} disabled={busy} value={text} onChange={(event) => setText(event.target.value)}
                    placeholder="I spent $25 on lunch and $60 on petrol today." />
                </label>
                <small>Preview first. Nothing is posted until you confirm.</small>
                <Button type="button" size="small" variant="secondary" disabled={busy || !text.trim()}
                  onClick={() => act(async () => setDraft(await budgetService.quickAddPreview(text)))}>Preview sentence</Button>
                <small>Import a bank CSV in <AppLink href="/transactions">Transactions</AppLink>.</small>
              </div>
            )}
          </div>
          {previews.length > 0 && (
            <details className="smart-entry-pending">
              <summary>Resume a preview ({previews.length})</summary>
              {previews.map((item) => (
                <Button key={item.id} type="button" size="small" variant="secondary" disabled={busy}
                  onClick={() => { setDraft(item); setError(''); setStatus(''); }}>
                  {item.fileName} · {new Date(item.createdAt).toLocaleString('en-AU')}
                </Button>
              ))}
            </details>
          )}
        </>
      )}
      {draft && (
        <form className="extraction-preview" onSubmit={submit}>
          <span>{draft.kind === 'quick_add' ? 'Quick add' : label(draft.kind || kind)} · Review before saving</span>
          {draft.extractionMessage && <small>{draft.extractionMessage}</small>}
          <EditablePreview data={draft.extractedData} kind={draft.kind || kind}
            onChange={(extractedData) => setDraft((current) => ({ ...current, extractedData }))} />
          <small>{isSchedule ? 'This unpaid bill will be added to protected essentials.' :
            'Only confirm payments that have already happened. Check for existing entries first.'}</small>
          <div className="preview-actions">
            <Button type="submit" disabled={busy} size="small" icon={Save}>{isSchedule ? 'Schedule bill' : 'Save confirmed'}</Button>
            <Button type="button" disabled={busy} size="small" variant="secondary" icon={Trash2} onClick={discard}>Discard</Button>
          </div>
        </form>
      )}
      {busy && <small role="status">Processing…</small>}
      {status && <p className="status-message" role="status">{status}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Card>
  );
}

function EditablePreview({ data, kind, onChange }) {
  if (Array.isArray(data.items)) {
    return (
      <div className="quick-preview-list">
        {data.items.map((item, index) => (
          <fieldset key={index} className="preview-grid">
            <legend>Item {index + 1}</legend>
            <EntryFields data={item} kind="quick_add" prefix={'Item ' + (index + 1) + ' '}
              onChange={(next) => onChange({ items: data.items.map((old, i) => i === index ? next : old) })} />
          </fieldset>
        ))}
      </div>
    );
  }
  return <div className="preview-grid"><EntryFields data={data} kind={kind} onChange={onChange} /></div>;
}

function EntryFields({ data, kind, prefix = '', onChange }) {
  const change = (key) => (event) => onChange({ ...data, [key]: event.target.value });
  const input = (key, title, type = 'text') => (
    <label>{title}
      <input type={type} required aria-label={prefix ? prefix + title.toLowerCase() : title}
        {...(type === 'number' ? { step: '0.01', min: '0.01', max: 100000000 } :
          { maxLength: key === 'category' ? 80 : key === 'provider' ? 100 : 120 })}
        value={data[key] ?? ''} onChange={change(key)} />
    </label>
  );
  if (kind === 'payslip') {
    return <>
      {input('employer', 'Employer')}
      {input('netPay', 'Net pay', 'number')}
      {input('payDate', 'Pay date', 'date')}
      <small>Confirm only the net pay you received. Gross pay and tax are excluded.</small>
    </>;
  }
  if (kind === 'bill' || kind === 'invoice') {
    const due = data.paymentStatus === 'due';
    return <>
      {input('provider', 'Provider')}
      {input('amountDue', 'Amount due', 'number')}
      <label>Payment status<select value={data.paymentStatus} onChange={change('paymentStatus')}>
        <option value="due">Unpaid</option><option value="paid">Already paid</option>
      </select></label>
      {input('dueDate', due ? 'Due date' : 'Paid on', 'date')}
      {input('category', 'Category')}
      {due && <label>Frequency<select value={data.frequency} onChange={change('frequency')}>
        {['one-time', 'weekly', 'fortnightly', 'monthly'].map((value) => <option key={value} value={value}>{label(value)}</option>)}
      </select></label>}
    </>;
  }
  return <>
    {kind === 'quick_add' ? input('description', 'Description') : input('merchant', 'Merchant')}
    {input('amount', 'Amount', 'number')}
    <label>Type<select aria-label={prefix ? prefix + 'type' : 'Type'} value={data.type || 'expense'}
      onChange={(event) => onChange({ ...data, type: event.target.value, category: event.target.value === 'income' ? 'Income' : 'Other' })}>
      <option value="expense">Expense</option><option value="income">Income</option>
    </select></label>
    {input('occurredAt', 'Date', 'date')}
    {data.type !== 'income' && input('category', 'Category')}
  </>;
}
