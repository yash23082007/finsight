import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import api from '../api';
import { useToast } from './Toast';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

const monthKeyOf = (dateVal) => {
  const d = dateVal instanceof Date ? dateVal : new Date(`${String(dateVal).slice(0, 10)}T00:00:00`);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function MoneyBriefing({ transactions }) {
  const [budgets, setBudgets] = useState([]);
  const [goals, setGoals] = useState([]);
  const toast = useToast();
  const navigate = useNavigate();

  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysElapsed = Math.min(now.getDate(), daysInMonth);
  const daysLeft = Math.max(daysInMonth - now.getDate(), 0);

  useEffect(() => {
    api.get(`/budgets?month_year=${currentMonth}`).then((res) => setBudgets(res.data)).catch(() => { setBudgets([]); toast.error('Could not load budgets for the briefing.'); });
    api.get('/goals').then((res) => setGoals(res.data.filter((g) => g.status !== 'archived'))).catch(() => { setGoals([]); toast.error('Could not load goals for the briefing.'); });
  }, [currentMonth]);

  const briefing = useMemo(() => {
    const monthTx = transactions.filter((tx) => monthKeyOf(tx.date) === currentMonth);
    const income = monthTx.filter((tx) => tx.type === 'Income').reduce((s, tx) => s + Number(tx.amount || 0), 0);
    const expenses = monthTx.filter((tx) => tx.type === 'Expense').reduce((s, tx) => s + Number(tx.amount || 0), 0);

    const budgetRows = budgets.map((b) => {
      const limit = Number(b.amount || 0);
      const spent = monthTx
        .filter((tx) => tx.type === 'Expense' && (tx.category || '').toLowerCase() === (b.category || '').toLowerCase())
        .reduce((s, tx) => s + Number(tx.amount || 0), 0);
      const expectedByNow = limit * (daysElapsed / daysInMonth);
      const projectedEnd = spent + ((spent / Math.max(daysElapsed, 1)) * daysLeft);
      return { ...b, limit, spent, over: spent > limit, aheadOfPace: spent > expectedByNow && spent <= limit, projectedEnd };
    });

    const otherCount = monthTx.filter((tx) => tx.type === 'Expense' && (!tx.category || tx.category === 'Other')).length;
    const overBudget = budgetRows.filter((b) => b.over);
    const goalRows = goals.map((g) => {
      const target = Number(g.target_amount || 0);
      const current = Number(g.current_amount || 0);
      const remaining = Math.max(target - current, 0);
      const monthsLeft = g.target_date
        ? Math.max(((new Date(`${g.target_date}T00:00:00`) - now) / (1000 * 60 * 60 * 24 * 30)), 0.5)
        : 12;
      return { ...g, remaining, monthlyNeeded: remaining / monthsLeft };
    }).filter((g) => g.remaining > 0);

    const actions = [];
    if (otherCount > 0) actions.push({ icon: Info, text: `Review ${otherCount} expense${otherCount === 1 ? '' : 's'} still categorized as "Other" this month.`, to: '/transactions' });
    overBudget.forEach((b) => actions.push({ icon: AlertTriangle, text: `${b.category} is over its ${monthLabel} budget by ${currency.format(b.spent - b.limit)}.`, to: '/budget' }));
    budgetRows.filter((b) => b.aheadOfPace && !b.over).slice(0, 2).forEach((b) => actions.push({ icon: AlertTriangle, text: `${b.category} spending is ahead of its monthly pace (${currency.format(b.spent)} of ${currency.format(b.limit)} with ${daysLeft} days left).`, to: '/budget' }));
    if (income === 0 && monthTx.length > 0) actions.push({ icon: Info, text: 'No income recorded this month — add your salary to improve cash-flow estimates.', to: '/transactions' });
    goalRows.slice(0, 2).forEach((g) => actions.push({ icon: CheckCircle2, text: `"${g.title}" needs about ${currency.format(g.monthlyNeeded)}/month to stay on track.`, to: '/goals' }));

    return { monthTx, income, expenses, savings: income - expenses, budgetRows, actions: actions.slice(0, 3) };
  }, [transactions, budgets, goals, currentMonth, daysElapsed, daysInMonth, daysLeft, monthLabel, now]);

  if (briefing.monthTx.length === 0 && budgets.length === 0 && goals.length === 0) return null;

  return (
    <section className="panel briefing-panel" aria-label={`Money briefing for ${monthLabel}`}>
      <div className="panel-heading">
        <div>
          <h2>Money briefing · {monthLabel}</h2>
          <p>Computed from your recorded transactions, budgets, and goals — estimates, not account-verified balances.</p>
        </div>
        <span className="badge category">{briefing.monthTx.length} records this month</span>
      </div>

      <div className="briefing-grid">
        <div className="briefing-stat">
          <span>Recorded income</span>
          <strong>{currency.format(briefing.income)}</strong>
        </div>
        <div className="briefing-stat">
          <span>Recorded spending</span>
          <strong>{currency.format(briefing.expenses)}</strong>
        </div>
        <div className="briefing-stat">
          <span>Net recorded</span>
          <strong className={briefing.savings >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{currency.format(briefing.savings)}</strong>
        </div>
        <div className="briefing-stat">
          <span>Days left in month</span>
          <strong>{daysLeft}</strong>
        </div>
      </div>

      {briefing.budgetRows.length > 0 && (
        <div className="briefing-budgets">
          {briefing.budgetRows.slice(0, 4).map((b) => (
            <div key={b.id} className="briefing-budget-row">
              <span className="briefing-budget-name">{b.category}</span>
              <span className="briefing-budget-values">
                {currency.format(b.spent)} / {currency.format(b.limit)}
                <em className={b.over ? 'over' : b.aheadOfPace ? 'ahead' : ''}>
                  {b.over ? 'over budget' : b.aheadOfPace ? 'ahead of pace' : `${Math.round((b.spent / Math.max(b.limit, 1)) * 100)}% used`}
                </em>
              </span>
            </div>
          ))}
        </div>
      )}

      {briefing.actions.length > 0 && (
        <ul className="briefing-actions">
          {briefing.actions.map((action, i) => (
            <li key={i}>
              <button className="checklist-step" onClick={() => navigate(action.to)}>
                <action.icon size={15} className={action.icon === AlertTriangle ? 'text-amber-500' : 'text-indigo-500'} />
                <span>{action.text}</span>
                <ArrowRight size={13} className="ml-auto text-slate-300" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
