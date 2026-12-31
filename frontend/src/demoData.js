// Synthetic demo dataset for FinSight's "Explore demo" mode.
// Every merchant and narrative is fictional. Nothing here is a real
// person, account, or transaction. Dates are generated relative to
// "today" so the demo always looks current.

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261220);
const pick = (list) => list[Math.floor(rand() * list.length)];
const between = (min, max) => min + rand() * (max - min);

const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const EXPENSE_TEMPLATES = [
  { merchant: 'Demo Mart Grocery', category: 'Groceries', min: 400, max: 2200, method: 'UPI' },
  { merchant: 'SampleFoods Kitchen', category: 'Dining', min: 250, max: 1400, method: 'UPI' },
  { merchant: 'Fictional Cab Co.', category: 'Transport', min: 120, max: 650, method: 'UPI' },
  { merchant: 'Metro Transit Demo', category: 'Transport', min: 40, max: 200, method: 'Card' },
  { merchant: 'DemoFlix Streaming', category: 'Entertainment', min: 199, max: 649, method: 'Card' },
  { merchant: 'SampleMart Retail', category: 'Shopping', min: 500, max: 4500, method: 'Card' },
  { merchant: 'Utility Board Demo', category: 'Utilities', min: 800, max: 2400, method: 'Net Banking' },
  { merchant: 'DemoPharm Chemist', category: 'Health', min: 150, max: 1800, method: 'UPI' },
  { merchant: 'SampleFuel Station', category: 'Transport', min: 400, max: 1500, method: 'Card' },
];

export function buildDemoTransactions(today = new Date()) {
  const rows = [];

  today.setHours(0, 0, 0, 0);

  // Multiple purchases may share a day, including on the first of the month.
  for (let monthOffset = 3; monthOffset >= 0; monthOffset -= 1) {
    const base = new Date(today.getFullYear(), today.getMonth() - monthOffset, 1);
    const daysInMonth = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    const lastDay = monthOffset === 0 ? today.getDate() : daysInMonth;

    rows.push({
      date: iso(new Date(base.getFullYear(), base.getMonth(), 1)),
      description: 'Salary credit - DemoWorks Inc (sample)',
      amount: Math.round(between(82000, 96000)),
      type: 'Income',
      category: 'Salary',
      merchant: 'DemoWorks Inc',
      payment_method: 'Net Banking',
      notes: 'DEMO DATA - fictional employer',
    });
    rows.push({
      date: iso(new Date(base.getFullYear(), base.getMonth(), Math.min(3, lastDay))),
      description: 'Monthly rent - Sample Residency',
      amount: Math.round(between(16000, 22000)),
      type: 'Expense',
      category: 'Rent',
      merchant: 'Sample Residency',
      payment_method: 'Net Banking',
      notes: 'DEMO DATA - fictional landlord',
    });

    const spendCount = monthOffset === 0 ? 14 : 26;
    rows.push({
      date: iso(base),
      merchant: 'DemoFlix',
      description: 'Streaming plan',
      type: 'Expense',
      category: 'Entertainment',
      amount: 399,
      payment_method: 'Card',
    });
    for (let i = 1; i <= Math.min(lastDay, 10); i++) {
      rows.push({
        date: iso(new Date(base.getFullYear(), base.getMonth(), i)),
        merchant: 'Sample Cafe',
        description: 'Tea break',
        type: 'Expense',
        category: 'Dining',
        amount: 75,
        payment_method: 'UPI',
      });
    }
    for (let i = 0; i < spendCount; i += 1) {
      const day = Math.floor(between(1, lastDay + 1));
      const template = pick(EXPENSE_TEMPLATES);
      const amount = Math.round(between(template.min, template.max) * 100) / 100;
      rows.push({
        date: iso(new Date(base.getFullYear(), base.getMonth(), day)),
        description: `${template.merchant} - demo purchase ${i + 1}`,
        amount,
        type: 'Expense',
        category: template.category,
        merchant: template.merchant,
        payment_method: template.method,
        notes: 'DEMO DATA - fictional transaction',
      });
    }
  }

  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export const DEMO_TRANSACTIONS = buildDemoTransactions();
