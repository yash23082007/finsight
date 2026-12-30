import { matchesBudget } from '../rules';
import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Target, AlertTriangle, CheckCircle, Trash2, X } from 'lucide-react';
import { formatApiError } from '../api';
import { useToast } from './Toast';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const currentMonthKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function BudgetView({ api }) {
  const toast = useToast();
  const [budgets, setBudgets] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey());

  const [form, setForm] = useState({
    category: '',
    amount: '',
    month_year: currentMonthKey(),
  });
  const [editingBudget, setEditingBudget] = useState(null);
  const [suggestions, setSuggestions] = useState([]);

  const loadData = () => {
    setLoading(true);
    setError('');
    Promise.all([
      api.get(`/budgets?month_year=${selectedMonth}`).then((res) => res.data),
      api.get('/budgets/suggestions').then((res) => res.data).catch(() => []),
      api.get('/transactions').then((res) => res.data),
    ])
      .then(([budgetsData, suggestionsData, txData]) => {
        setBudgets(budgetsData);
        setSuggestions(suggestionsData || []);
        setTransactions(txData);
      })
      .catch((err) => setError(formatApiError(err, 'Failed to load budgets and transactions.')))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, [selectedMonth]);

  const resetForm = () => {
    setEditingBudget(null);
    setForm({ category: '', amount: '', month_year: selectedMonth });
  };

  const startEdit = (budget) => {
    setEditingBudget(budget);
    setForm({
      category: budget.category || '',
      amount: String(budget.amount ?? ''),
      month_year: budget.month_year || selectedMonth,
    });
  };

  const handleSaveBudget = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        category: form.category.trim(),
        amount: Number(form.amount),
        month_year: form.month_year || selectedMonth,
      };
      if (editingBudget) {
        await api.put(`/budgets/${editingBudget.id}`, payload);
      } else {
        await api.post('/budgets', payload);
      }
      resetForm();
      loadData();
    } catch (err) {
      toast.error(formatApiError(err, 'Could not save budget'));
    }
  };

  const handleDeleteBudget = async (budget) => {
    if (!window.confirm(`Delete the ${budget.category} budget for ${budget.month_year}?`)) return;
    try {
      await api.delete(`/budgets/${budget.id}`);
      if (editingBudget?.id === budget.id) resetForm();
      loadData();
    } catch (err) {
      toast.error(formatApiError(err, 'Could not delete budget'));
    }
  };

  // Compute spent per category for the selected month
  const budgetsWithSpent = budgets.map((b) => {
    const spent = transactions
      .filter((tx) => {
        if (tx.type !== 'Expense') return false;
        if (!matchesBudget(tx.category,b.category)) return false;
        const txMonth = tx.date ? tx.date.slice(0, 7) : '';
        return txMonth === selectedMonth;
      })
      .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

    const limit = Number(b.amount || 1);
    const pct = Math.round((spent / limit) * 100);
    return {
      ...b,
      spent,
      pct,
    };
  });

  const totalBudgeted = budgetsWithSpent.reduce((sum, b) => sum + Number(b.amount || 0), 0);
  const totalSpent = budgetsWithSpent.reduce((sum, b) => sum + b.spent, 0);

  return (
    <div className="space-y-6">
      {/* Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="panel py-4">
          <span className="text-xs text-slate-500 font-medium">Total Allocated Budget</span>
          <div className="text-xl font-bold text-slate-900 mt-1">{currency.format(totalBudgeted)}</div>
          <span className="text-[11px] text-slate-400">For {selectedMonth}</span>
        </div>
        <div className="panel py-4">
          <span className="text-xs text-slate-500 font-medium">Actual Spending</span>
          <div className="text-xl font-bold text-slate-900 mt-1">{currency.format(totalSpent)}</div>
          <span className="text-[11px] text-slate-400">Across budgeted categories</span>
        </div>
        <div className="panel py-4">
          <span className="text-xs text-slate-500 font-medium">Overall Utilization</span>
          <div className="text-xl font-bold text-slate-900 mt-1">
            {totalBudgeted > 0 ? Math.round((totalSpent / totalBudgeted) * 100) : 0}%
          </div>
          <span className="text-[11px] text-slate-400">
            {totalSpent <= totalBudgeted ? 'Within safe parameters' : 'Over allocated limit'}
          </span>
        </div>
      </div>

      {/* Main Budget Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form Panel */}
        <div className="panel lg:col-span-1">
          <div className="panel-heading">
            <div>
              <h2>Set Category Limit</h2>
              <p>Allocate monthly spending bounds</p>
            </div>
          </div>

          <form onSubmit={handleSaveBudget} className="space-y-4">
            {editingBudget && (
              <div className="flex items-center justify-between p-2 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-800">
                <span>Editing {editingBudget.category} · {editingBudget.month_year}</span>
                <button type="button" onClick={resetForm} className="text-indigo-600 font-bold" aria-label="Cancel edit"><X size={14} /></button>
              </div>
            )}
            <div>
              <label className="form-label">Category</label>
              <input
                type="text"
                required
                placeholder="e.g. Groceries, Entertainment, Dining"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="form-input text-xs"
              />
            </div>

            <div>
              <label className="form-label">Monthly Limit (₹)</label>
              <input
                type="number"
                min="100"
                step="50"
                required
                placeholder="e.g. 8000"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="form-input text-xs"
              />
              {(() => {
                const match = suggestions.find(
                  (s) => s.category.toLowerCase() === form.category.trim().toLowerCase()
                );
                return match ? (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Suggested ₹{match.suggested_amount.toLocaleString('en-IN')} — {match.basis} across {match.months_used} month{match.months_used === 1 ? '' : 's'}.
                  </p>
                ) : null;
              })()}
            </div>

            <div>
              <label className="form-label">Budget Month</label>
              <input
                type="month"
                value={form.month_year || selectedMonth}
                onChange={(e) => setForm({ ...form, month_year: e.target.value })}
                className="form-input text-xs"
              />
            </div>

            <button type="submit" className="primary-button text-xs w-full">
              <Plus size={14} /> {editingBudget ? 'Update Budget' : 'Save Category Budget'}
            </button>
            {editingBudget && (
              <button type="button" onClick={resetForm} className="secondary-button text-xs w-full">
                Cancel edit
              </button>
            )}
          </form>
        </div>

        {/* Budgets List with Progress Bars */}
        <div className="panel lg:col-span-2">
          <div className="panel-heading">
            <div>
              <h2>Active Budgets ({selectedMonth})</h2>
              <p>Real-time burn rate vs target</p>
            </div>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="text-xs py-1 px-2 border border-slate-200 rounded-md bg-white text-slate-700 outline-none"
            />
          </div>

          <div className="space-y-4 mt-2">
            {loading && <p className="text-xs text-slate-500" role="status">Loading budgets and transactions...</p>}
            {error && <p className="form-error" role="alert">{error}</p>}
            {budgetsWithSpent.map((b) => {
              const isOver = b.pct >= 100;
              const isNear = b.pct >= 80 && !isOver;
              const barColor = isOver ? 'bg-rose-500' : isNear ? 'bg-amber-500' : 'bg-emerald-500';

              return (
                <div key={b.id} className="p-4 rounded-xl border border-slate-100 bg-slate-50/50 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900 text-sm">{b.category}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-600 font-semibold">
                        {currency.format(b.spent)} / {currency.format(Number(b.amount))}
                      </span>
                      <span
                        className={`badge ${isOver ? 'expense' : isNear ? 'warning' : 'income'} text-[10px]`}
                      >
                        {b.pct}%
                      </span>
                      <button
                        onClick={() => startEdit(b)}
                        className="text-slate-400 hover:text-indigo-600 transition p-1"
                        title="Edit budget"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        onClick={() => handleDeleteBudget(b)}
                        className="text-slate-400 hover:text-rose-600 transition p-1"
                        title="Delete budget"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${Math.min(100, b.pct)}%` }}
                    />
                  </div>

                  {isOver && (
                    <div className="text-[11px] text-rose-600 font-semibold flex items-center gap-1 mt-1">
                      <AlertTriangle size={12} /> Over budget by {currency.format(b.spent - Number(b.amount))}!
                    </div>
                  )}
                </div>
              );
            })}

            {budgetsWithSpent.length === 0 && !loading && !error && (
              <div className="py-12 text-center text-xs text-slate-400">
                No category budgets set for {selectedMonth}. Create one using the form on the left!
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
