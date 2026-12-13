import { Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import Modal from '../components/common/Modal';
import PageContainer from '../components/layout/PageContainer';
import { useFinance } from '../hooks/useFinance';
import { budgetService } from '../services/budgetService';
import { formatCurrency } from '../utils/formatCurrency';
import '../styles/ledger.css';

const pageSize = 50;
const sources = {
  demo_bank: 'Demo bank', linked_bank: 'Linked bank', csv: 'CSV import', manual: 'Manual',
  ai_document: 'Document', receipt_upload: 'Receipt', payslip_upload: 'Payslip', bill_upload: 'Bill',
  screenshot_upload: 'Screenshot', invoice_upload: 'Invoice', quick_add: 'Quick Add',
  schedule: 'Schedule', shift: 'Shift', sample: 'Sample', document: 'Smart Add',
};
const categories = ['Housing', 'Groceries', 'Transport', 'Bills', 'Insurance', 'Debt', 'Subscriptions', 'Dining', 'Shopping', 'Health', 'Education', 'Other'];
const needsReview = (item) => ['Uncategorised', 'Mixed / Needs Review', 'Needs Review'].includes(item.category);
const synced = (item) => ['demo_bank', 'linked_bank'].includes(item.source);
const message = (error, fallback) => error.response?.data?.message || fallback;

function CsvImport({ busy, onImport }) {
  const fileInput = useRef(null);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const choose = async (event) => {
    const next = event.target.files?.[0];
    setFile(null);
    setError('');
    setStatus('');
    if (!next) return;
    if (next.size > 256 * 1024) return setError('Choose a CSV up to 256 KB.');
    try {
      const text = await readFileText(next);
      if (fileInput.current?.files[0] !== next) return;
      if (!text.trim()) return setError('Choose a CSV with transactions.');
      setFile({ name: next.name, text });
    } catch {
      setError('Could not read that file. Try another CSV.');
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!file || busy) return;
    setError('');
    setStatus('');
    try {
      const result = await onImport(file.text);
      if (!result.ok) return setError(result.message || 'CSV import failed.');
      const count = result.imported;
      const skipped = result.skipped ? ` Skipped ${result.skipped} duplicate${result.skipped === 1 ? '' : 's'}.` : '';
      setStatus(`${count} transaction${count === 1 ? '' : 's'} imported and categorized.${skipped}`);
      setFile(null);
      if (fileInput.current) fileInput.current.value = '';
    } catch (error) {
      setError(message(error, 'Could not confirm the import. Check your transactions before trying again.'));
    }
  };

  return (
    <Card className="import-card">
      <div className="card-heading"><div>
        <span className="card-heading__eyebrow">CSV import</span>
        <h2>Upload transactions</h2>
      </div></div>
      <form className="stack-form" onSubmit={submit}>
        <label className="file-drop">
          <Upload size={22} />
          <strong>{file?.name || 'Choose a CSV file'}</strong>
          <span>Up to 500 rows and 256 KB</span>
          <input ref={fileInput} type="file" accept=".csv,text/csv" onChange={choose} disabled={busy} />
        </label>
        <p>Use these columns and a date in YYYY-MM-DD format.</p>
        <pre className="csv-example">{'date,description,amount,type\n2026-06-01,Woolworths,-82.40,expense\n2026-06-02,Salary,1400.00,income'}</pre>
        <p>Repeat imports skip matching entries. Use an optional transaction_id column to distinguish identical purchases across statements.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {status && <p className="status-message" role="status">{status}</p>}
        <Button type="submit" disabled={!file || busy}>Import CSV</Button>
      </form>
    </Card>
  );
}

function TransactionDialog({ action, today, onSave, onClose, busy, error }) {
  const { item, mode } = action;
  const isDelete = mode === 'delete';
  const isSynced = synced(item);
  const [form, setForm] = useState({
    merchant: item.merchant || '', type: item.type || 'expense',
    category: needsReview(item) ? '' : item.category || 'Other',
    amount: item.amount ? Math.abs(item.amount) : '',
    occurredAt: item.day || item.occurredAt?.slice(0, 10) || today,
    description: item.description || '',
  });
  const edit = (key) => (event) => {
    const value = event.target.value;
    const category = { income: 'Income', expense: 'Other', saving: 'Savings' }[value];
    setForm((current) => ({ ...current, [key]: value, ...(key === 'type' ? { category } : {}) }));
  };
  const submit = (event) => {
    event.preventDefault();
    const data = { ...form, amount: Number(form.amount), description: form.description.trim() || null };
    // Keep the exact bank or entry timestamp when correcting a label.
    if (item.day === form.occurredAt || (mode === 'create' && form.occurredAt === today)) delete data.occurredAt;
    onSave(isSynced ? { category: form.category } : data);
  };
  const title = isDelete ? 'Delete transaction' : mode === 'create' ? 'Add transaction' : 'Edit transaction';
  return (
    <Modal open title={title} onClose={onClose}>
      <form className="stack-form ledger-form" onSubmit={submit}>
        {isDelete ? (
          <p>Delete <strong>{item.merchant}</strong> ({formatCurrency(item.amount, { decimals: 2 })}) from your ledger? This cannot be undone.</p>
        ) : (
          <>
            {isSynced && <p>Only the category can be changed on a synced transaction.</p>}
            <Input label="Merchant or description" required minLength={2} maxLength={120} value={form.merchant} onChange={edit('merchant')} disabled={isSynced} />
            <div className="form-grid">
              <label className="field"><span className="field__label">Type</span>
                <select aria-label="Type" className="input" value={form.type} onChange={edit('type')} disabled={isSynced}>
                  <option value="expense">Expense</option><option value="income">Income</option><option value="saving">Savings</option>
                </select>
              </label>
              <Input label="Amount" type="number" required min="0.01" max="100000000" step="0.01" value={form.amount} onChange={edit('amount')} disabled={isSynced} />
              <Input label="Transaction date" required type="date" max={today} value={form.occurredAt} onChange={edit('occurredAt')} disabled={isSynced} />
              <label className="field"><span className="field__label">Category</span>
                <select aria-label="Category" className="input" value={form.category} onChange={edit('category')} required disabled={form.type !== 'expense'}>
                  <option value="">Select a category</option>
                  {form.category && !categories.includes(form.category) && <option>{form.category}</option>}
                  {categories.map((value) => <option key={value}>{value}</option>)}
                </select>
              </label>
            </div>
            {!isSynced && <Input label="Notes (optional)" maxLength={500} value={form.description} onChange={edit('description')} />}
          </>
        )}
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="ledger-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant={isDelete ? 'danger' : 'primary'} disabled={busy}>
            {isDelete ? 'Confirm deletion' : 'Save transaction'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Transactions() {
  const { transactions, insights, refreshTransactions, importTransactions } = useFinance();
  const [search, setSearch] = useState('');
  const [view, setView] = useState(null);
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const rows = view?.rows ?? transactions;
  const page = view?.page ?? 0;
  const more = view ? rows.length > pageSize : rows.length >= pageSize;
  const today = insights?.forecast?.today || new Intl.DateTimeFormat('en-CA').format(new Date());

  const reset = () => {
    setSearch('');
    setView(null);
    setError('');
  };

  const load = async (query, target = 0) => {
    if (busy) return;
    setBusy(true);
    setStatus('');
    setError('');
    try {
      const result = await budgetService.getTransactions(pageSize + 1, query, target * pageSize);
      if (!result.length && target > 0) {
        setStatus('You have reached the end of your transactions.');
      } else {
        setView({ rows: result, query, page: target });
      }
    } catch (error) {
      setError(message(error, 'Could not load transactions. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const upload = async (text) => {
    setBusy(true);
    setStatus('');
    try {
      const result = await importTransactions(text);
      if (result.ok) reset();
      return result;
    } finally {
      setBusy(false);
    }
  };

  const open = (mode, item = {}) => {
    setStatus('');
    setError('');
    setAction({ mode, item });
  };
  const close = useCallback(() => {
    if (busy) return;
    setAction(null);
    setError('');
  }, [busy]);

  const save = async (data) => {
    if (busy) return;
    const { item, mode } = action;
    setBusy(true);
    setError('');
    try {
      if (mode === 'delete') await budgetService.deleteTransaction(item.id);
      else if (mode === 'edit') await budgetService.updateTransaction(item.id, data);
      else await budgetService.createTransaction(data);
      setAction(null);
      reset();
      setStatus(mode === 'delete' ? 'Transaction deleted.' : 'Transaction saved.');
      try {
        await refreshTransactions();
      } catch {
        setError('The change was saved. Refresh this page to see the latest totals.');
      }
    } catch (error) {
      setError(message(error, 'That transaction could not be updated.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageContainer eyebrow="Transactions" title="Import and review transactions"
      description="Record money in or out, import a statement and correct entries that need review.">
      {insights?.demoBank?.connected && (
        <p className="data-warning">Demo bank is active. Your earlier entries are hidden. {import.meta.env.VITE_BROWSER_APP === 'true'
          ? 'Edits and imports stay in this sample until you leave it or reload.'
          : 'Any entries you add or import here will stay in your personal ledger after disconnecting.'}</p>
      )}
      <div className="transactions-layout ledger-layout">
        <CsvImport busy={busy} onImport={upload} />
        <Card className="transactions-table-card ledger-card">
          <div className="card-heading">
            <div>
              <span className="card-heading__eyebrow">Ledger</span>
              <h2>Transaction history</h2>
            </div>
            <Button type="button" size="small" icon={Plus} onClick={() => open('create')} disabled={busy}>Add transaction</Button>
          </div>
          <form className="transaction-search" onSubmit={(event) => { event.preventDefault(); load(search.trim()); }}>
            <Input aria-label="Search transactions" maxLength={120} placeholder="Search descriptions or categories" value={search} onChange={(event) => setSearch(event.target.value)} />
            <Button type="submit" variant="secondary" icon={Search} disabled={busy}>Search</Button>
          </form>
          {view && <div className="ledger-actions">
            <span>{view.query ? `Results for “${view.query}”` : 'All transactions'}</span>
            <button type="button" className="text-link" onClick={reset} disabled={busy}>Clear search</button>
          </div>}
          {error && !action && <p className="form-error" role="alert">{error}</p>}
          {status && <p className="status-message" role="status">{status}</p>}
          <div className="transactions-table-wrap">
            <table className="transactions-table">
              <thead>
                <tr><th>Date</th><th>Description</th><th>Amount</th><th>Category</th><th>Source</th><th>Review status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {rows.slice(0, pageSize).map((item) => (
                  <tr key={item.id}>
                    <td title={item.day}>{item.date}</td>
                    <td>{item.merchant}</td>
                    <td className={item.amount >= 0 ? 'amount-positive' : ''}>{formatCurrency(item.amount, { decimals: 2 })}</td>
                    <td>{item.category}</td>
                    <td>{sources[item.source] || item.source || 'Manual'}</td>
                    <td>{needsReview(item) ? <strong className="ledger-warning">Needs Review</strong> : 'Clean'}</td>
                    <td>
                      <div className="ledger-actions">
                        {(!synced(item) || item.type === 'expense') && <button className="icon-button" aria-label={`Edit ${item.merchant}`} type="button" onClick={() => open('edit', item)} disabled={busy}><Pencil size={15} /></button>}
                        {!synced(item) && <button className="icon-button" aria-label={`Delete ${item.merchant}`} type="button" onClick={() => open('delete', item)} disabled={busy}><Trash2 size={15} /></button>}
                        {synced(item) && item.type !== 'expense' && <span>Synced</span>}
                      </div>
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan="7">{view?.query ? 'No matching transactions.' : 'No transactions yet. Add one or import a CSV.'}</td></tr>}
              </tbody>
            </table>
          </div>
          {(page > 0 || more) && <nav className="ledger-actions" aria-label="Transaction pages">
            <Button type="button" size="small" variant="secondary" onClick={() => load(view.query, page - 1)} disabled={!page || busy}>Previous</Button>
            <span>Page {page + 1}</span>
            <Button type="button" size="small" variant="secondary" onClick={() => load(view?.query || '', page + 1)} disabled={!more || busy}>Next</Button>
          </nav>}
        </Card>
      </div>
      {action && <TransactionDialog {...{ action, today, busy, error }} onSave={save} onClose={close} />}
    </PageContainer>
  );
}

function readFileText(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
