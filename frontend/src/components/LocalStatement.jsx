import React, { useMemo, useState } from 'react';
import { ShieldCheck, Upload } from 'lucide-react';
import Papa from 'papaparse';
import { Link } from 'react-router-dom';
import api, { formatApiError } from '../api';
import { createRules, categoryPath, merchantKey } from '../rules';
import { prepareReader, readPdf } from '../pdfReader';
import { parseCsv, parseLines } from '../statements';
import Modal from './Modal';
import { CategoryFields } from './TransactionForm';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
function download(content, ext) {
  const url = URL.createObjectURL(
    new Blob([content], { type: ext === 'csv' ? 'text/csv' : 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'finsight-local.' + ext;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function LocalStatement({ embedded, rules: workspaceRules, demoMode, onRefresh }) {
  const rules = useMemo(() => workspaceRules || createRules('local'), [workspaceRules]);
  const [offline, setOffline] = useState(false);
  React.useEffect(() => {
    prepareReader()
      .then(() => setOffline(true))
      .catch(() => setOffline(false));
  }, []);
  const [saved, setSaved] = useState(rules.list);
  const [file, setFile] = useState(null);
  const [password, setPassword] = useState('');
  const [card, setCard] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [page, setPage] = useState(0);
  const rows = result?.rows || [];
  const totals = useMemo(
    () =>
      rows.reduce(
        (a, row) => {
          a[row.type] += Math.round(row.amount * 100);
          return a;
        },
        { Income: 0, Expense: 0 },
      ),
    [rows],
  );
  const choose = (next) => {
    if (busy) return;
    setFile(next);
    setCard(false);
    setPassword('');
    setError('');
    setMessage('');
    setPage(0);
    setResult(null);
  };
  const parse = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    setResult(null);
    setPage(0);
    try {
      if (!/\.(csv|pdf)$/i.test(file.name) || file.size > 10 * 1024 * 1024)
        throw Error('Choose a CSV or PDF up to 10 MB.');
      if (/\.pdf$/i.test(file.name)) await prepareReader();
      setResult(
        /\.pdf$/i.test(file.name)
          ? parseLines(await readPdf(file, password), rules, card)
          : parseCsv(await file.text(), rules, card),
      );
    } catch (err) {
      setError(
        err.name === 'PasswordException' ? 'Enter the correct PDF password and try again.' : err.message,
      );
    } finally {
      setPassword('');
      setBusy(false);
    }
  };
  const save = async () => {
    if (
      !embedded ||
      demoMode ||
      busy ||
      !window.confirm(
        'Send the reviewed transaction rows to your FinSight account? The original file and PDF password stay on this device.',
      )
    )
      return;
    if (
      rows.some(
        (r) =>
          r.transaction_id?.length > 512 ||
          r.description.length > 200 ||
          r.category.length > 80 ||
          r.merchant.length > 120 ||
          r.notes.length > 500 ||
          r.payment_method.length > 80,
      )
    ) {
      setError(
        'A row exceeds account field lengths. Download the CSV and shorten transaction IDs to 512, descriptions to 200, categories and methods to 80, merchants to 120 and notes to 500 characters.',
      );
      return;
    }
    const body = new FormData();
    const fields = [
      'date',
      'description',
      'amount',
      'type',
      'category',
      'payment_method',
      'merchant',
      'notes',
    ];
    if (rows.some((row) => row.transaction_id)) fields.push('transaction_id');
    body.append(
      'file',
      new Blob([Papa.unparse(rows, { columns: fields })], { type: 'text/csv' }),
      'reviewed.csv',
    );
    body.append('confirm', 'true');
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/import/csv', body);
      setMessage(
        'Saved ' +
          data.imported +
          ' transactions. Skipped ' +
          (data.report?.duplicates_skipped || 0) +
          ' duplicates and ' +
          (data.report?.invalid_rows_removed || 0) +
          ' invalid rows.',
      );
      onRefresh();
    } catch (err) {
      setError(formatApiError(err, 'Could not import these rows.'));
    } finally {
      setBusy(false);
    }
  };
  const changeCategory = (e) => {
    e.preventDefault();
    const parts = editing.value.split(' → ').map((x) => x.trim());
    const category = categoryPath(parts);
    if (!parts[0] || (parts[2] && !parts[1]) || parts.length > 3 || category.length > 80) {
      setEditing({ ...editing, error: 'Use consecutive levels with at most 80 characters in total.' });
      return;
    }
    const row = rows[editing.index];
    if (editing.remember) {
      if (!rules.remember(row, category)) setError('This browser could not store the rule.');
      setSaved(rules.list());
    }
    setResult({
      ...result,
      rows: rows.map((r, i) =>
        i === editing.index || (editing.remember && merchantKey(r) === merchantKey(row))
          ? { ...r, category }
          : r,
      ),
    });
    setEditing(null);
  };
  const start = page * 25;
  return (
    <section className={(embedded ? '' : 'max-w-5xl mx-auto p-5 md:p-12 ') + 'space-y-5 text-sm'}>
      {!embedded && (
        <a className="text-button" href="#/">
          ← Back to FinSight
        </a>
      )}
      <div>
        <p className="kicker flex gap-2 items-center">
          <ShieldCheck size={16} /> Local privacy mode {offline && '· Ready offline in this tab'}
        </p>
        <h1 className="text-2xl font-bold">{embedded ? 'Import Data' : 'Review a bank statement'}</h1>
        <p className="text-slate-600 mt-2">
          CSV and text PDF parsing stays in this browser.{' '}
          {embedded && !demoMode && 'Only “Save rows to account” sends reviewed rows to FinSight.'}
        </p>
      </div>
      <div className="panel space-y-4">
        <label
          className="drop-area"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            choose(e.dataTransfer.files[0]);
          }}
        >
          <Upload size={22} />
          <strong>{file?.name || 'Drop a statement here or choose a file'}</strong>
          <span>CSV or PDF · Up to 10 MB</span>
          <input
            type="file"
            accept=".csv,.pdf"
            aria-label="Choose statement"
            disabled={busy}
            onChange={(e) => {
              choose(e.target.files[0]);
              e.target.value = '';
            }}
          />
        </label>
        <p className="text-xs text-slate-600">
          Common HDFC, SBI, ICICI, Kotak and credit card layouts. Use day-first or ISO dates. Scans need a
          text export. For signed CSV amounts, positive values count as income unless you select credit card.
        </p>
        {file && (
          <div className="flex items-center flex-wrap gap-4">
            {/\.pdf$/i.test(file.name) && (
              <label>
                PDF password (if required)
                <input
                  className="form-input"
                  type="password"
                  autoComplete="off"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}
            <label>
              <input
                type="checkbox"
                checked={card}
                disabled={busy}
                onChange={(e) => {
                  setCard(e.target.checked);
                  setResult(null);
                }}
              />{' '}
              Credit card statement
            </label>
            <button className="primary-button" disabled={busy} onClick={parse}>
              {busy ? 'Processing…' : 'Review locally'}
            </button>
            <button className="secondary-button" disabled={busy} onClick={() => choose(null)}>
              Clear statement
            </button>
          </div>
        )}
        <div className="flex flex-wrap gap-5">
          {!embedded && !file && <Link className="text-button" to="/upi">Try the missing UPI payment demo →</Link>}
          <a className="text-button" href="/data/sample_transactions.csv" download>
            Download sample CSV
          </a>
          <a className="text-button" href="/data/upi-demo.csv" download>
            Download fictional UPI statement
          </a>
        </div>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="success-message">
            {message}
          </p>
        )}
      </div>
      {result && (
        <div className="panel space-y-4">
          <h2 className="font-bold">
            {result.bank} · {rows.length} transactions
          </h2>
          <p>
            Credits {inr.format(totals.Income / 100)} · Debits {inr.format(totals.Expense / 100)}
          </p>
          <div className={result.status === 'Mismatch' ? 'form-error' : 'rounded-lg p-3 bg-slate-50 text-xs'}>
            <strong>{result.status}</strong> · {result.checks} balance checks · {result.mismatches}{' '}
            {result.mismatches === 1 ? 'discrepancy' : 'discrepancies'}
            {result.discrepancies.length > 0 && (
              <div className="my-2">
                <strong>First difference at {result.discrepancies[0].date}</strong>
                <p>Expected {inr.format(result.discrepancies[0].expected)} · Statement {inr.format(result.discrepancies[0].actual)}</p>
                <p>Check for missing, duplicated or misread entries up to this point.</p>
              </div>
            )}
            <p>
              Opening {result.opening === null ? 'unavailable' : inr.format(result.opening)} · Closing{' '}
              {result.closing === null ? 'unavailable' : inr.format(result.closing)} ·{' '}
              {result.difference === null
                ? 'Cannot verify the closing balance.'
                : 'Difference ' + inr.format(result.difference)}
            </p>
            <p>
              Check the row count against your original. Matching balances alone cannot rule out missing
              entries.
            </p>
          </div>
          {result.issues.length > 0 && (
            <details open>
              <summary>{result.issues.length} parsing issues · Review skipped rows</summary>
              <ul className="max-h-36 overflow-auto text-xs">
                {result.issues.map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Narration</th>
                  <th>Category</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(start, start + 25).map((row, i) => (
                  <tr key={i}>
                    <td>{row.date}</td>
                    <td className="break-all">{row.description}</td>
                    <td>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => setEditing({ index: start + i, value: row.category, remember: false })}
                      >
                        {row.category} · Edit
                      </button>
                    </td>
                    <td>
                      {row.type === 'Income' ? '+' : '−'}
                      {inr.format(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 25 && (
            <div className="flex gap-4">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              Page {page + 1}
              <button disabled={start + 25 >= rows.length} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              className="secondary-button"
              onClick={() => download(Papa.unparse(rows, { escapeFormulae: /^[\s\uFEFF]*[=+@-]/ }), 'csv')}
            >
              Download categorized CSV
            </button>
            <button
              className="secondary-button"
              onClick={() => download(JSON.stringify(result, null, 2), 'json')}
            >
              Download JSON backup
            </button>
            {embedded && !demoMode && (
              <button
                className="primary-button"
                disabled={busy || result.status === 'Mismatch'}
                onClick={save}
              >
                Save rows to account
              </button>
            )}
          </div>
        </div>
      )}
      {saved.length > 0 && (
        <details className="panel">
          <summary>Saved merchant rules ({saved.length})</summary>
          {saved.map(([key, value]) => (
            <p className="break-all my-2" key={key}>
              {key} → {value}{' '}
              <button
                className="text-button"
                onClick={() => {
                  if (!rules.remember({ merchant: key }, null)) setError('Could not clear saved rule.');
                  setSaved(rules.list());
                }}
              >
                Forget
              </button>
            </p>
          ))}
        </details>
      )}
      {editing && (
        <Modal title="Edit category" onClose={() => setEditing(null)}>
          <form className="modal-card space-y-4" onSubmit={changeCategory}>
            <h2 className="font-bold">Edit category</h2>
            <CategoryFields value={editing.value} onChange={(value) => setEditing({ ...editing, value })} />
            <label className="break-all">
              <input
                type="checkbox"
                checked={editing.remember}
                onChange={(e) => setEditing({ ...editing, remember: e.target.checked })}
              />{' '}
              Apply to all “{merchantKey(rows[editing.index])}” rows and remember on this device
            </label>
            {editing.error && (
              <p role="alert" className="form-error">
                {editing.error}
              </p>
            )}
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="primary-button">Update category</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
