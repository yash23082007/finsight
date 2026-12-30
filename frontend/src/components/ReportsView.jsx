import { matchesBudget } from '../rules';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Download, FileText, Info } from 'lucide-react';
import { formatApiError } from '../api';
import { useToast } from './Toast';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const currentMonthKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const monthKeyOf = (dateVal) => {
  const d = dateVal instanceof Date ? dateVal : new Date(`${String(dateVal).slice(0, 10)}T00:00:00`);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const shiftMonth = (key, delta) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const FIXED_CATEGORIES = new Set(['rent', 'utilities', 'insurance', 'subscriptions', 'emi', 'loan', 'loan repayment']);

const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};

export default function ReportsView({ api }) {
  const toast = useToast();
  const [transactions, setTransactions] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [goals, setGoals] = useState([]);
  const [recurring, setRecurring] = useState(null);
  const [anomalies, setAnomalies] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey());
  const monthTouched = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [partialWarning, setPartialWarning] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    setPartialWarning('');
    const failedSections = [];
    const optional = (name, fallback) => (err) => { failedSections.push(name); return fallback; };
    Promise.all([
      api.get('/transactions').then((res) => res.data),
      api.get(`/budgets?month_year=${selectedMonth}`).then((res) => res.data).catch(optional('budgets', [])),
      api.get('/goals').then((res) => res.data).catch(optional('goals', [])),
      api.get('/analytics/recurring').then((res) => res.data).catch(optional('recurring analysis', null)),
      api.get('/analytics/anomalies').then((res) => res.data).catch(optional('anomaly detection', [])),
    ])
      .then(([tx, b, g, r, a]) => {
        setTransactions(tx);
        setBudgets(b);
        setGoals(g.filter((goal) => goal.status !== 'archived'));
        setRecurring(r);
        setAnomalies(a || []);
        if (!monthTouched.current) {
          const monthsWithData = [...new Set(tx.map((t) => monthKeyOf(t.date)))].sort();
          if (monthsWithData.length) setSelectedMonth(monthsWithData[monthsWithData.length - 1]);
        }
        if (failedSections.length) setPartialWarning(`Some sections could not be loaded: ${failedSections.join(', ')}.`);
      })
      .catch((err) => setError(formatApiError(err, 'Could not load your financial summary.')))
      .finally(() => setLoading(false));
  }, [selectedMonth]);

  const review = useMemo(() => {
    const prevMonth = shiftMonth(selectedMonth, -1);
    const monthTx = transactions.filter((tx) => monthKeyOf(tx.date) === selectedMonth);
    const prevTx = transactions.filter((tx) => monthKeyOf(tx.date) === prevMonth);
    const sum = (rows, type) => rows.filter((tx) => tx.type === type).reduce((s, tx) => s + Number(tx.amount || 0), 0);

    const income = sum(monthTx, 'Income');
    const expenses = sum(monthTx, 'Expense');
    const prevIncome = sum(prevTx, 'Income');
    const prevExpenses = sum(prevTx, 'Expense');
    const savingsRate = income > 0 ? ((income - expenses) / income) * 100 : null;
    const prevSavingsRate = prevIncome > 0 ? ((prevIncome - prevExpenses) / prevIncome) * 100 : null;

    const byCategory = [...monthTx.filter((tx) => tx.type === 'Expense')
      .reduce((map, tx) => map.set(tx.category || 'Other', (map.get(tx.category || 'Other') || 0) + Number(tx.amount || 0)), new Map())
      .entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
    const prevByCategory = new Map(
      [...prevTx.filter((tx) => tx.type === 'Expense')
        .reduce((map, tx) => map.set(tx.category || 'Other', (map.get(tx.category || 'Other') || 0) + Number(tx.amount || 0)), new Map())
        .entries()]
    );

    const budgetRows = budgets.map((b) => {
      const limit = Number(b.amount || 0);
      const spent = monthTx
        .filter((tx) => tx.type === 'Expense' && matchesBudget(tx.category,b.category))
        .reduce((s, tx) => s + Number(tx.amount || 0), 0);
      return { ...b, limit, spent, pct: limit > 0 ? Math.round((spent / limit) * 100) : 0, over: spent > limit };
    });

    const fixedTotal = byCategory
      .filter((c) => FIXED_CATEGORIES.has(c.name.trim().toLowerCase()))
      .reduce((s, c) => s + c.value, 0);
    const flexibleTotal = Math.max(0, expenses - fixedTotal);
    const fixedShare = expenses > 0 ? Math.round((fixedTotal / expenses) * 100) : null;

    const largest = [...monthTx].sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0)).slice(0, 5);

    const actions = [];
    if (expenses > income && income > 0) actions.push({ icon: AlertTriangle, text: `Spending exceeded recorded income by ${currency.format(expenses - income)} this month.` });
    budgetRows.filter((b) => b.over).forEach((b) => actions.push({ icon: AlertTriangle, text: `${b.category} finished ${monthLabel(selectedMonth)} over budget by ${currency.format(b.spent - b.limit)}.` }));
    const top = byCategory[0];
    if (top && expenses > 0 && top.value / expenses > 0.3) actions.push({ icon: Info, text: `${top.name} was ${Math.round((top.value / expenses) * 100)}% of your ${monthLabel(selectedMonth)} spending.` });
    if (recurring?.items?.length) actions.push({ icon: CheckCircle2, text: `${recurring.items.length} possible recurring payment${recurring.items.length === 1 ? '' : 's'} detected — review them as estimates, not confirmed subscriptions.` });
    goals.filter((g) => Number(g.target_amount) > Number(g.current_amount)).slice(0, 1).forEach((g) => actions.push({ icon: CheckCircle2, text: `Goal "${g.title}" is at ${Math.round((Number(g.current_amount) / Number(g.target_amount)) * 100)}% of its target.` }));

    return {
      hasComparison: !!(monthTx.length && prevTx.length), monthTx, prevMonth, income, expenses, savingsRate, prevSavingsRate,
      prevIncome, prevExpenses, byCategory, prevByCategory, budgetRows, largest,
      fixedTotal, flexibleTotal, fixedShare,
      actions: actions.slice(0, 3),
    };
  }, [transactions, budgets, goals, recurring, selectedMonth]);

  const delta = (current, previous) => {
    if (!review.hasComparison) return null;
    const diff = current - previous;
    return { diff, pct: previous !== 0 ? (diff / Math.abs(previous)) * 100 : null };
  };
  const expenseDelta = delta(review.expenses, review.prevExpenses);
  const incomeDelta = delta(review.income, review.prevIncome);

  const handleExportCsv = async () => {
    try {
      const res = await api.get('/export/csv', { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `finsight-transactions-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to export CSV'));
    }
  };

  const hasData = review.monthTx.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Monthly Money Review</h2>
          <p className="text-xs text-slate-500 mt-1">
            A reproducible review of your recorded transactions for any month. Figures reflect data you entered or imported — not bank-verified balances.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => { monthTouched.current = true; setSelectedMonth(shiftMonth(selectedMonth, -1)); }} className="secondary-button text-xs" aria-label="Previous month">&larr;</button>
          <input type="month" value={selectedMonth} onChange={(e) => { monthTouched.current = true; setSelectedMonth(e.target.value); }} className="text-xs py-2 px-3 bg-white border border-slate-200 rounded-lg text-slate-700 outline-none" aria-label="Review month" />
          <button onClick={() => { monthTouched.current = true; setSelectedMonth(shiftMonth(selectedMonth, 1)); }} className="secondary-button text-xs" aria-label="Next month">&rarr;</button>
          <button onClick={() => window.print()} className="secondary-button text-xs" title="Open print dialog and choose 'Save as PDF'">
            <FileText size={14} /> Save as PDF
          </button>
          <button onClick={handleExportCsv} className="primary-button text-xs">
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {partialWarning && <p className="form-error" role="status" style={{ borderColor: '#d9c9a8', background: '#fdf6e9', color: '#7a6a4d' }}>{partialWarning}</p>}
      {loading && <p className="text-xs text-slate-500" role="status">Loading your monthly review...</p>}

      {!loading && !hasData && (
        <div className="panel py-12 text-center text-xs text-slate-400">
          No recorded transactions for {monthLabel(selectedMonth)}. Add transactions or import a statement first.
        </div>
      )}

      {!loading && hasData && (
        <div className="review-document space-y-6">
          <div className="panel">
            <div className="panel-heading">
              <div>
                <h2>{monthLabel(selectedMonth)} at a glance</h2>
                <p>{review.hasComparison && <>Compared with {monthLabel(review.prevMonth)}.</>} All figures are computed from recorded transactions.</p>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs mt-3">
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-500 block">Income</span>
                <strong className="text-sm text-emerald-600 block mt-1">{currency.format(review.income)}</strong>
                {incomeDelta && <span className="text-[10px] text-slate-400">{incomeDelta.diff >= 0 ? '+' : ''}{currency.format(incomeDelta.diff)} vs prior month</span>}
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-500 block">Expenses</span>
                <strong className="text-sm text-rose-600 block mt-1">{currency.format(review.expenses)}</strong>
                {expenseDelta && <span className="text-[10px] text-slate-400">{expenseDelta.diff >= 0 ? '+' : ''}{currency.format(expenseDelta.diff)} vs prior month</span>}
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-500 block">Net</span>
                <strong className="text-sm text-slate-900 block mt-1">{currency.format(review.income - review.expenses)}</strong>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-500 block">Savings rate</span>
                <strong className="text-sm text-indigo-600 block mt-1">{review.savingsRate === null ? '—' : `${review.savingsRate.toFixed(1)}%`}</strong>
                {review.prevSavingsRate !== null && review.savingsRate !== null && (
                  <span className="text-[10px] text-slate-400">{review.savingsRate - review.prevSavingsRate >= 0 ? '+' : ''}{(review.savingsRate - review.prevSavingsRate).toFixed(1)} pts vs prior month</span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="panel">
              <div className="panel-heading"><div><h2>Spending by category</h2><p>{monthLabel(selectedMonth)} expenses, largest first</p></div></div>
              <div className="space-y-2 mt-3">
                {review.byCategory.map((c) => {
                  const prev = review.prevByCategory.get(c.name) || 0;
                  const share = review.expenses > 0 ? Math.round((c.value / review.expenses) * 100) : 0;
                  return (
                    <div key={c.name} className="feature-bar">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-slate-800">{c.name}</span>
                        <span className="text-slate-500">{currency.format(c.value)} · {share}%</span>
                      </div>
                      {prev > 0 && <p className="text-[10px] text-slate-400 mt-0.5">{c.value >= prev ? '+' : ''}{currency.format(c.value - prev)} vs {monthLabel(review.prevMonth)}</p>}
                    </div>
                  );
                })}
                {!review.byCategory.length && <p className="empty-state">No expenses recorded this month.</p>}
              </div>
            </div>

            <div className="space-y-6">
              <div className="panel">
                <div className="panel-heading"><div><h2>Budget progress</h2><p>Category budgets for {monthLabel(selectedMonth)}</p></div></div>
                <div className="space-y-3 mt-3">
                  {review.budgetRows.map((b) => (
                    <div key={b.id}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-800">{b.category}</span>
                        <span className="text-slate-500">{currency.format(b.spent)} / {currency.format(b.limit)} ({b.pct}%)</span>
                      </div>
                      <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${b.over ? 'bg-rose-500' : b.pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, b.pct)}%` }} />
                      </div>
                    </div>
                  ))}
                  {!review.budgetRows.length && <p className="empty-state">No budgets set for this month.</p>}
                </div>
              </div>

              <div className="panel">
                <div className="panel-heading"><div><h2>Goals snapshot</h2><p>Savings goals and progress</p></div></div>
                <div className="space-y-2 mt-3">
                  {goals.slice(0, 4).map((g) => {
                    const pct = Math.min(100, Math.round((Number(g.current_amount) / Math.max(Number(g.target_amount), 1)) * 100));
                    return (
                      <div key={g.id} className="feature-bar">
                        <div className="flex justify-between text-xs">
                          <span className="font-semibold text-slate-800">{g.title}</span>
                          <span className="text-slate-500">{pct}% · {currency.format(Number(g.current_amount))} / {currency.format(Number(g.target_amount))}</span>
                        </div>
                      </div>
                    );
                  })}
                  {!goals.length && <p className="empty-state">No savings goals yet.</p>}
                </div>
              </div>

              {review.expenses > 0 && (
                <div className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Fixed vs flexible spending</h2>
                      <p>Estimated from category names — correct categories for better accuracy</p>
                    </div>
                  </div>
                  <div className="space-y-3 mt-3">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-800">Fixed obligations</span>
                        <span className="text-slate-500">{currency.format(review.fixedTotal)} · {review.fixedShare}%</span>
                      </div>
                      <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div className="h-full rounded-full bg-indigo-400" style={{ width: `${review.fixedShare}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-800">Flexible spending</span>
                        <span className="text-slate-500">{currency.format(review.flexibleTotal)} · {100 - review.fixedShare}%</span>
                      </div>
                      <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${100 - review.fixedShare}%` }} />
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400">
                      Rent, utilities, insurance, subscriptions, and loan payments count as fixed. Everything else is treated as flexible — an estimate, not financial advice.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="panel">
              <div className="panel-heading"><div><h2>Recurring payment candidates</h2><p>Estimates from repeated amounts — not confirmed subscriptions</p></div></div>
              <div className="space-y-2 mt-3">
                {(recurring?.items || []).slice(0, 5).map((item, i) => (
                  <div key={i} className="feature-bar">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        {item.merchant}
                        {item.status === 'confirmed' && <span className="badge income text-[9px] ml-1.5">Confirmed</span>}
                        {item.status === 'dismissed' && <span className="badge warning text-[9px] ml-1.5">Dismissed</span>}
                      </span>
                      <span className="text-slate-500">
                        ~{currency.format(Number(item.average_amount || 0))}/{String(item.frequency || '').toLowerCase()} · next ~{item.next_expected_date}
                      </span>
                    </div>
                  </div>
                ))}
                {recurring && !recurring.items?.length && <p className="empty-state">No recurring candidates detected yet — they need several months of history.</p>}
                {recurring && <p className="text-[10px] text-slate-400 mt-2">{recurring.message}</p>}
              </div>
            </div>

            <div className="panel">
              <div className="panel-heading"><div><h2>Largest transactions</h2><p>Top {Math.min(5, review.largest.length)} in {monthLabel(selectedMonth)}</p></div></div>
              <div className="transaction-list mt-2">
                {review.largest.map((tx) => (
                  <div className="transaction-row" key={tx.id}>
                    <div className="transaction-main">
                      <strong>{tx.merchant || tx.description}</strong>
                      <span>{tx.category || 'Other'} · {String(tx.date).slice(0, 10)}</span>
                    </div>
                    <strong>{currency.format(Number(tx.amount))}</strong>
                  </div>
                ))}
                {!review.largest.length && <p className="empty-state">No transactions recorded this month.</p>}
              </div>
            </div>
          </div>

          {review.actions.length > 0 && (
            <div className="panel">
              <div className="panel-heading"><div><h2>Suggested next steps</h2><p>Optional, evidence-linked actions — ignore any that don't apply</p></div></div>
              <ul className="briefing-actions mt-3">
                {review.actions.map((action, i) => (
                  <li key={i} className="checklist-step">
                    <action.icon size={15} className={action.icon === AlertTriangle ? 'text-amber-500' : 'text-indigo-500'} />
                    <span>{action.text}</span>
                    <ArrowRight size={13} className="ml-auto text-slate-300" />
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-[11px] text-slate-400">
            This review is generated only from transactions recorded in FinSight. It is not financial advice, and amounts are estimates based on your own entries and imports — verify important decisions independently.
          </p>
        </div>
      )}
    </div>
  );
}
