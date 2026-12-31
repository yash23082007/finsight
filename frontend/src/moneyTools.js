import { merchantKey } from './rules.js';

const monthIndex = (date) => date.getFullYear() * 12 + date.getMonth();
const sum = (rows) => rows.reduce((total, row) => total + Math.round(row.amount * 100), 0) / 100;

export function detectPatterns(rows, today = new Date()) {
  const groups = new Map();
  const current = monthIndex(today);
  for (const row of rows) {
    if (row.type !== 'Expense' || row.date > today || monthIndex(row.date) < current - 3) continue;
    const key = merchantKey(row);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const results = [];
  for (const [name, charges] of groups) {
    const buckets = new Map();
    for (const charge of charges) {
      const month = monthIndex(charge.date);
      if (!buckets.has(month)) buckets.set(month, []);
      buckets.get(month).push(charge);
    }
    const months = [...buckets.keys()].sort((a, b) => b - a);
    if (months[0] < current - 1) continue;
    const recurring = [];
    for (const month of months) {
      const [charge, ...others] = buckets.get(month);
      if (others.length || months[0] - month !== recurring.length) break;
      if (
        recurring.length &&
        (Math.abs(charge.amount - recurring[0].amount) > recurring[0].amount * 0.1 ||
          Math.abs(charge.date.getDate() - recurring[0].date.getDate()) > 5)
      )
        break;
      recurring.push(charge);
    }
    if (recurring.length >= 3) {
      results.push({
        name,
        kind: 'Recurring bill',
        count: recurring.length,
        yearly: (sum(recurring) * 12) / recurring.length,
      });
      continue;
    }
    const small = charges.filter((c) => c.payment_method?.toUpperCase() === 'UPI' && c.amount <= 250);
    const days = new Set(small.map((c) => c.date.toDateString()));
    if (days.size >= 5) {
      const first = new Date(today.getFullYear(), today.getMonth() - 3, 1);
      const elapsed = Math.max(1, Math.floor((today - first) / 86400000) + 1);
      results.push({
        name,
        kind: 'Small UPI payments',
        count: small.length,
        yearly: (sum(small) * 365) / elapsed,
      });
    }
  }
  return results.sort((a, b) => b.yearly - a.yearly);
}

// No free text from the ledger is allowed in a share image.
const safeNames = [
  'Groceries',
  'Food',
  'Food & Dining',
  'Dining',
  'Rent',
  'Transport',
  'Entertainment',
  'Travel',
  'Utilities',
  'Shopping',
  'Health',
  'Healthcare',
  'Education',
  'Bills',
];
export function spendingCard(rows, month, includeAmounts = false) {
  const monthly = new Map();
  for (const row of rows) {
    const key = monthIndex(row.date);
    if (!monthly.has(key)) monthly.set(key, { income: 0, expenses: 0, categories: new Map() });
    const bucket = monthly.get(key);
    const amount = Math.round(row.amount * 100);
    if (row.type === 'Income') bucket.income += amount;
    if (row.type === 'Expense') {
      bucket.expenses += amount;
      const category = (row.category || 'Other').split(' → ')[0];
      bucket.categories.set(category, (bucket.categories.get(category) || 0) + amount);
    }
  }
  const key = monthIndex(month);
  const { income, expenses, categories } = monthly.get(key);
  const [name, value] = [...categories.entries()].sort((a, b) => b[1] - a[1])[0] || [];
  let streak = 0;
  while (monthly.get(key - streak)?.income > monthly.get(key - streak)?.expenses) streak++;
  return {
    month: month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    saved: income ? (((income - expenses) * 100) / income).toFixed(1) + '%' : 'No income',
    top: expenses
      ? (safeNames.includes(name) ? name : 'Other') + ' · ' + Math.round((100 * value) / expenses) + '%'
      : 'No expenses',
    streak,
    ...(includeAmounts ? { income: income / 100, expenses: expenses / 100 } : {}),
  };
}

export function simulate(rows, form) {
  const count = new Set(rows.map((r) => monthIndex(r.date))).size || 1;
  const income =
    form.monthly_income === ''
      ? sum(rows.filter((r) => r.type === 'Income')) / count
      : Number(form.monthly_income);
  const expenses = sum(rows.filter((r) => r.type === 'Expense')) / count;
  const target = Number(form.target_goal_amount);
  const purchase = Number(form.planned_purchase_amount);
  if (!(income > 0 && target > 0 && purchase >= 0)) return null;
  const baseline = income - expenses;
  const cut = Math.min(expenses, form.monthly_expense_reduction);
  const projected = baseline + cut + form.monthly_savings_addition;
  const months = (rate) => (rate > 0 ? Math.ceil((target + purchase) / rate - 1e-10) : null);
  const current = months(baseline),
    improved = months(projected);
  const horizon = Math.min(120, Math.max(12, current || 0, improved || 0));
  const timeline = Array.from({ length: horizon + 1 }, (_, month) => ({
    month,
    current: month ? month * baseline - purchase : 0,
    adjusted: month ? month * projected - purchase : 0,
  }));
  return {
    current,
    improved,
    cut,
    baseline,
    projected,
    timeline,
    months_to_reach_target: improved,
    projected_monthly_savings: projected,
    projected_net_savings_over_horizon: timeline[12].adjusted,
    income_source: form.monthly_income === '' ? 'recorded_average' : 'user_provided',
    purchase_affordability_verdict:
      purchase > projected * 12
        ? 'The scenario ends year one below zero.'
        : 'The projection deducts any purchase in month one. It excludes existing balances and interest.',
  };
}
