import React, { useState } from 'react';
import { X } from 'lucide-react';
import Modal from './Modal';
import { categoryPath, merchantKey } from '../rules';
import { formatApiError } from '../api';
import { useToast } from './Toast';

const methods = ['UPI', 'Debit/Credit Card', 'Net Banking', 'Cash', 'Other'];
const today = () => {
  const now = new Date();
  return new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export function CategoryFields({ value, onChange }) {
  const [first = '', second = '', third = ''] = value.split(' → ');
  return (
    <>
      {['Category', 'Subcategory', 'Detail'].map((label, i) => (
        <label className="form-label" key={label}>
          {label}
          <input
            required={!i}
            maxLength={80}
            value={[first, second, third][i]}
            placeholder={['Food & Dining', 'Eating out', 'Late night UPI'][i]}
            onChange={(e) => {
              const parts = [first, second, third];
              parts[i] = e.target.value;
              onChange(parts.join(' → '));
            }}
          />
        </label>
      ))}
    </>
  );
}

export default function TransactionForm({ original, rules, onClose, onSubmit }) {
  const toast = useToast();
  const [form, setForm] = useState({
    date: original?.date || today(),
    description: original?.description || '',
    amount: original?.amount ?? '',
    type: original?.type || 'Expense',
    payment_method: original?.payment_method || 'UPI',
    merchant: original?.merchant || '',
    notes: original?.notes || '',
  });
  const [category, setCategory] = useState(original?.category ?? null);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = original ? 'Edit Transaction' : 'Add Transaction';
  const bind = (name) => ({
    name,
    value: form[name],
    onChange: (e) => setForm({ ...form, [name]: e.target.value }),
  });
  const suggested = rules.lookup(form);
  const value = category ?? suggested ?? (form.type === 'Income' ? 'Salary' : 'Other');
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const parts = value.split(' → ').map((s) => s.trim());
    const path = categoryPath(parts);
    if (!form.description.trim()) return setError('Enter a description.');
    if (!parts[0] || (parts[2] && !parts[1]) || parts.length > 3 || path.length > 80)
      return setError('Use up to three consecutive category levels, within 80 characters total.');
    setBusy(true);
    try {
      await onSubmit({
        ...form,
        category: path,
        description: form.description.trim(),
        amount: Number(form.amount),
      });
      if (remember && !rules.remember(form, path)) toast.error('Rule could not be stored on this device.');
      onClose();
    } catch (err) {
      setError(formatApiError(err, 'Could not save transaction.'));
      setBusy(false);
    }
  };
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Modal title={title} onClose={close}>
      <form className="modal-card" onSubmit={submit}>
        <div className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="form-grid">
          <label className="form-label">
            Date
            <input required type="date" max={today()} {...bind('date')} />
          </label>
          <label className="form-label">
            Type
            <select
              value={form.type}
              onChange={(e) => {
                const type = e.target.value;
                const nextForm = { ...form, type, payment_method: type === 'Income' ? 'Net Banking' : 'UPI' };
                setForm(nextForm);
                setCategory(rules.lookup(nextForm) ?? (type === 'Income' ? 'Salary' : 'Groceries'));
              }}
            >
              <option>Expense</option>
              <option>Income</option>
            </select>
          </label>
          <label className="form-label form-full">
            Description / Narration
            <input required maxLength={200} {...bind('description')} />
          </label>
          <label className="form-label">
            Amount (₹)
            <input required type="number" min="0.01" max="9999999999.99" step="0.01" {...bind('amount')} />
          </label>
          <label className="form-label">
            Payment Method
            <select {...bind('payment_method')}>
              {[...new Set([...methods, form.payment_method])].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label className="form-label">
            Merchant or VPA
            <input maxLength={120} {...bind('merchant')} />
          </label>
          <CategoryFields value={value} onChange={setCategory} />
          <label className="form-label form-full">
            Notes
            <input maxLength={500} {...bind('notes')} />
          </label>
        </div>
        {suggested && category === null && <p className="text-xs">Applied saved merchant rule</p>}
        {merchantKey(form) && (
          <label className="text-xs break-all">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />{' '}
            Remember category for “{merchantKey(form)}” on this device
          </label>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={close}>
            Cancel
          </button>
          <button className="primary-button" disabled={busy}>
            {busy ? 'Saving…' : original ? 'Save Changes' : 'Save transaction'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
