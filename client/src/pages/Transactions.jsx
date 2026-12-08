import { Pencil, Search, Trash2, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import PageContainer from '../components/layout/PageContainer';
import { useFinance } from '../hooks/useFinance';
import { budgetService } from '../services/budgetService';
import { formatCurrency } from '../utils/formatCurrency';

const fields = [
  ['date', 'Transaction date'], ['description', 'Description'], ['merchant', 'Merchant'], ['amount', 'Signed amount'],
  ['debit', 'Expense / debit'], ['credit', 'Income / credit'], ['type', 'Direction'], ['category', 'Category'],
  ['currency', 'Currency'], ['accountName', 'Account name'],
];

export default function Transactions() {
  const { transactions, previewCsvImport, confirmCsvImport, refreshTransactions } = useFinance();
  const [fileName, setFileName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({});
  const [mappingDirty, setMappingDirty] = useState(false);
  const selection = useRef(0);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(null);
  const visibleTransactions = useMemo(() => transactions, [transactions]);

  const chooseFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const version = ++selection.current;
    setFileName(''); setCsvText(''); setMapping({}); setMappingDirty(false); setLoading(false);
    setError(''); setStatus(''); setPreview(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') || file.size > 1024 * 1024) {
      setError('Choose a CSV file no larger than 1 MB.'); return;
    }
    setLoading(true);
    try {
      const text = await readFileText(file);
      if (selection.current !== version) return;
      setFileName(file.name); setCsvText(text);
      const result = await previewCsvImport(text, file.name, {});
      if (selection.current !== version) return;
      if (result.ok) { setPreview(result); setMapping(result.suggestedMapping || {}); }
      else { setFileName(''); setError(result.message); }
    } catch { if (version === selection.current) setError('Could not read the CSV. Select it again.'); }
    finally { if (version === selection.current) setLoading(false); }
  };

  const refreshPreview = async () => {
    setLoading(true); setError('');
    setMappingDirty(true);
    try {
      const result = await previewCsvImport(csvText, fileName, mapping);
      if (result.ok) { setPreview(result); setMapping(result.suggestedMapping || mapping); setMappingDirty(false); }
      else setError(result.message);
    } catch { setError('Could not refresh the preview. Try again.'); }
    finally { setLoading(false); }
  };

  const upload = async (event) => {
    event.preventDefault();
    if (!preview?.id || loading || mappingDirty) return;
    setLoading(true); setError(''); setStatus('');
    try {
      const result = await confirmCsvImport(preview.id);
      if (!result.ok) { setError(result.message); setMappingDirty(true); return; }
      const skipped = [];
      if (result.duplicates) skipped.push(countLabel(result.duplicates, 'duplicate'));
      if (result.invalid) skipped.push(countLabel(result.invalid, 'invalid row'));
      const message = countLabel(result.imported, 'transaction') + ' imported.';
      setStatus([message, skipped.length ? 'Skipped ' + skipped.join(' and ') + '.' : '', result.refreshFailed ? result.message : ''].filter(Boolean).join(' '));
      setCsvText(''); setFileName(''); setPreview(null); setMapping({}); setMappingDirty(false);
    } catch { setError('Could not confirm this import. Refresh the preview before retrying.'); setMappingDirty(true); }
    finally { setLoading(false); }
  };

  const runSearch = async (event) => {
    event.preventDefault(); setLoading(true); setError('');
    try { await refreshTransactions(search); }
    catch { setError('Transactions could not be searched right now.'); }
    finally { setLoading(false); }
  };

  const saveEdit = async (event) => {
    event.preventDefault(); setLoading(true); setError('');
    try {
      await budgetService.updateTransaction(editing.id, { merchant: editing.merchant, amount: Math.abs(Number(editing.amount)), type: Number(editing.amount) >= 0 ? 'income' : 'expense', category: editing.category });
      setEditing(null); await refreshTransactions(search); setStatus('Transaction updated.');
    } catch (requestError) { setError(requestError.response?.data?.message || 'Transaction could not be updated.'); }
    finally { setLoading(false); }
  };
  const remove = async (id) => {
    if (!window.confirm('Delete this transaction?')) return;
    try { await budgetService.deleteTransaction(id); await refreshTransactions(search); setStatus('Transaction deleted.'); }
    catch (requestError) { setError(requestError.response?.data?.message || 'Transaction could not be deleted.'); }
  };
  const markRecurring = async (id) => {
    setLoading(true); setStatus(''); setError('');
    try {
      const pattern = await budgetService.markTransactionRecurring(id, 'MONTHLY');
      const messages = { PENDING: 'Monthly payment suggested. Choose Protect in Protected Essentials to include it in Safe to Spend.',
        PROTECTED: 'This monthly payment is already protected.', IGNORED: 'This monthly payment was previously ignored. You can review that decision in Protected Essentials.' };
      setStatus(messages[pattern.protectionStatus]);
    } catch (requestError) { setError(requestError.response?.data?.message || 'Recurring candidate could not be saved.'); }
    finally { setLoading(false); }
  };

  return (
    <PageContainer eyebrow="Transactions" title="Import and understand transactions" description="Preview your statement and confirm which transactions belong in your history. Your manual balance is updated separately.">
      <div className="transactions-layout">
        <Card className="import-card">
          <div className="card-heading"><div><span className="card-heading__eyebrow">Bank CSV</span><h2>Upload transactions</h2></div></div>
          <form className="stack-form" onSubmit={upload}>
            <label className="file-drop">
              <Upload size={22} /><strong>{fileName || 'Choose a CSV file'}</strong>
              <span>Up to 1 MB or 1,000 rows. Match your date, description and amount columns before importing.</span>
              <input type="file" disabled={loading} accept=".csv,text/csv" onChange={chooseFile} />
            </label>
            {preview?.headers?.length > 0 && (
              <div className="csv-mapping">
                <strong>Column mapping</strong>
                {fields.map(([field, label]) => (
                  <label key={field}>{label}
                    <select disabled={loading} value={mapping[field] || ''} onChange={(event) => { setMappingDirty(true); setMapping((current) => ({ ...current, [field]: event.target.value })); }}>
                      <option value="">Not mapped</option>
                      {preview.headers.map((header) => <option key={header} value={header}>{header}</option>)}
                    </select>
                  </label>
                ))}
                <Button type="button" variant="secondary" onClick={refreshPreview} disabled={loading}>Refresh preview</Button>
              </div>
            )}
            {mappingDirty && <p>Refresh the preview before confirming this import.</p>}
            {preview && !mappingDirty && !preview.needsMapping && <ImportSummary preview={preview} />}
            {preview?.needsMapping && !mappingDirty && <p>Map a date, description, and either amount or debit/credit column.</p>}
            {error && <p className="form-error" role="alert">{error}</p>}
            {status && <p className="status-message" role="status">{status}</p>}
            <Button type="submit" disabled={!preview?.id || preview.needsMapping || !preview.counts.valid || mappingDirty || loading}>{loading ? 'Working...' : 'Confirm import'}</Button>
          </form>
        </Card>

        <Card className="transactions-table-card">
          <div className="card-heading"><div><span className="card-heading__eyebrow">Ledger</span><h2>Transaction history</h2></div></div>
          <Link to="/protected-essentials">Review recurring payments</Link>
          <form className="transaction-search" onSubmit={runSearch}>
            <Input aria-label="Search transactions" placeholder="Search descriptions or categories" value={search} onChange={(event) => setSearch(event.target.value)} />
            <Button type="submit" variant="secondary" icon={Search} disabled={loading}>Search</Button>
          </form>
          {editing && <form className="transaction-edit" onSubmit={saveEdit}>
            <Input aria-label="Edit merchant" value={editing.merchant} onChange={(e) => setEditing({ ...editing, merchant: e.target.value })} />
            <Input aria-label="Edit signed amount" type="number" step="0.01" value={editing.amount} onChange={(e) => setEditing({ ...editing, amount: e.target.value })} />
            <Input aria-label="Edit category" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} />
            <div className="row-actions"><Button type="submit" disabled={loading}>Save</Button><Button type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div>
          </form>}
          <div className="transactions-table-wrap">
            <table className="transactions-table">
              <thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Category</th><th>Source</th><th>Review status</th><th>Actions</th></tr></thead>
              <tbody>
                {visibleTransactions.map((transaction) => (
                  <tr key={transaction.id}>
                    <td>{transaction.date}</td><td>{transaction.merchant}</td>
                    <td className={transaction.amount >= 0 ? 'amount-positive' : ''}>{formatCurrency(transaction.amount, { decimals: 2 })}</td>
                    <td>{transaction.category}</td><td>{labelSource(transaction.source)}</td><td>{needsReview(transaction) ? 'Needs review' : 'Confirmed'}</td>
                    <td><div className="row-actions"><button type="button" aria-label={`Edit ${transaction.merchant}`} onClick={() => setEditing({ ...transaction, amount: String(transaction.amount) })}><Pencil size={14} /></button>{transaction.amount < 0 && <button type="button" disabled={loading} aria-label={`Suggest ${transaction.merchant} as monthly`} onClick={() => markRecurring(transaction.id)}>Suggest monthly</button>}<button type="button" aria-label={`Delete ${transaction.merchant}`} onClick={() => remove(transaction.id)}><Trash2 size={14} /></button></div></td>
                  </tr>
                ))}
                {!visibleTransactions.length && <tr><td colSpan="7">No matching transactions. Import a CSV or use Smart Add to add an entry.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </PageContainer>
  );
}

function ImportSummary({ preview }) {
  return (
    <div className="csv-preview">
      <div className="csv-counts"><span><strong>{preview.counts.total}</strong> detected</span><span><strong>{preview.counts.valid}</strong> valid</span><span><strong>{preview.counts.duplicates}</strong> possible {preview.counts.duplicates === 1 ? 'duplicate' : 'duplicates'}</span><span><strong>{preview.counts.invalid}</strong> invalid</span></div>
      {preview.sample?.length > 0 && <div className="csv-preview-list">{preview.sample.slice(0, 5).map((row) => <div key={row.rowNumber}><span>{row.transactionDate?.slice?.(0, 10) || row.transactionDate}</span><strong>{row.description}</strong><span>{row.direction === 'INCOME' ? '+' : '-'}{Number(row.amount).toFixed(2)}</span></div>)}</div>}
      {preview.invalid?.length > 0 && <details><summary>Review invalid rows</summary><ul>{preview.invalid.map((row) => <li key={row.rowNumber}>Row {row.rowNumber}: {row.error}</li>)}</ul></details>}
      {preview.duplicates?.length > 0 && <details><summary>Review possible duplicates</summary><ul>{preview.duplicates.map(row => <li key={row.rowNumber}>Row {row.rowNumber} · {row.description} · {row.amount}</li>)}</ul></details>}
    </div>
  );
}

function countLabel(count, label) { return count + ' ' + label + (count === 1 ? '' : 's'); }
function labelSource(source) { return ({ demo_bank: 'Demo Bank', csv: 'Bank CSV', ynab: 'YNAB', manual: 'Manual', ai_document: 'Document upload', quick_add: 'Quick add', purchase_check: 'Purchase check' })[source] || 'Manual'; }
function needsReview(transaction) { return ['Uncategorised', 'Needs Review', 'Mixed / Needs Review', 'everything'].includes(transaction.category) || String(transaction.merchant || '').trim().length < 2; }
function readFileText(file) { if (typeof file.text === 'function') return file.text(); return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || '')); reader.onerror = () => reject(reader.error); reader.readAsText(file); }); }
