import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoTransactions } from '../src/demoData.js';
import { createDemoWorkspace } from '../src/demoWorkspace.js';
import { parseCsv, parseLines } from '../src/statements.js';
import { createRules, matchesBudget } from '../src/rules.js';
import { detectPatterns, spendingCard, simulate } from '../src/moneyTools.js';

test('four calendar months even on the first day and after February', async () => {
  const rows = buildDemoTransactions(new Date(2026, 2, 1));
  assert.equal(new Set(rows.map((r) => r.date.slice(0, 7))).size, 4);
  assert.equal(rows[0].date, '2026-03-01');
  const a = createDemoWorkspace(),
    b = createDemoWorkspace();
  await a.post('/transactions', rows[0]);
  assert.equal((await a.get('/transactions')).data.length, (await b.get('/transactions')).data.length + 1);
});

test('HDFC metadata, Indian grouping, UPI rule and missing row detection', () => {
  const csv =
    'HDFC\nOpening Balance 1000.00\nTxn Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance\n' +
    '01/01/2025,Salary,,"1,00,000.00","1,01,000.00"\n02/01/2025,UPI/tea@bank/123,45.05,,"1,00,954.95"\nClosing Balance 100954.95';
  const rules = createRules('demo');
  rules.remember({ merchant: 'tea@bank' }, 'Food → Tea → UPI');
  const data = parseCsv(csv, rules);
  assert.equal(data.status, 'Balances match');
  assert.equal(data.rows[1].category, 'Food → Tea → UPI');
  assert.equal(data.rows[1].payment_method, 'UPI');
  assert.equal(parseCsv(csv.replace('45.05', '46.05')).status, 'Mismatch');
});

test('SBI reverse order and malformed rows', () => {
  const data = parseCsv(
    'SBI\nDate,Description,Debit,Credit,Balance\n02/01/25,Snacks,90,,910\n01/01/25,Pay,,1000,1000\n31/02/25,Invalid,5,,905',
  );
  assert.equal(data.checks, 1);
  assert.equal(data.issues.length, 1);
  assert.equal(data.status, 'Review required');
});

test('ICICI signed amounts, CSV notes with commas and dates', () => {
  const data = parseCsv(
    'ICICI\nTransaction Date,Transaction Remarks,Amount (INR),Notes\n15-Jan-25,UPI/Store,-320.45,"hello, world"\n2025-01-16,Pay,45000,',
  );
  assert.equal(data.rows[0].type, 'Expense');
  assert.equal(data.rows[1].type, 'Income');
  assert.equal(data.rows[0].notes, 'hello, world');
  assert.equal(data.status, 'Unverified');
});

test('Kotak PDF debit/credit and closing balance', () => {
  const lines = [
    'Kotak',
    'Opening Balance 1000.00',
    '01/01/2025 UPI/CAFE 100.00 Dr 900.00',
    '02/01/2025 SALARY 400.00 Cr 1300.00',
    'Closing Balance 1300.00',
  ].map((text) => ({ text }));
  const result = parseLines(lines);
  assert.equal(result.status, 'Balances match');
  assert.equal(result.rows.length, 2);
  assert.equal(parseLines(lines.filter((_, i) => i !== 2)).status, 'Mismatch');
  assert.throws(() => parseLines([{ text: 'scan' }]), /selectable/);
});

test('credit card charges and credits move outstanding balance in opposite directions', () => {
  const data = parseLines(
    [
      'Credit Card',
      'Opening Balance 0.00',
      '01/01/2025 Market 450.00',
      '03/01/2025 Payment 200.00 Cr',
      'Closing Balance 250.00',
    ].map((text) => ({ text })),
  );
  assert.equal(data.status, 'Balances match');
  assert.equal(data.rows[0].type, 'Expense');
  assert.equal(data.rows[1].type, 'Income');
});

test('share data omits user text, amounts and identifiers by default', () => {
  const date = new Date(2026, 0, 1);
  const rows = [
    { date, type: 'Expense', amount: 2500, category: 'my secret ₹ 2500' },
    { date, type: 'Income', amount: 100000, merchant: 'Secret' },
  ];
  const card = spendingCard(rows, date);
  assert.equal(card.saved, '97.5%');
  assert.equal(card.streak, 1);
  assert.equal(card.top, 'Other · 100%');
  assert.doesNotMatch(JSON.stringify(card), /secret|₹|2500|100000/i);
  assert.equal(spendingCard(rows, date, true).income, 100000);
});

test('UPI habits use distinct days and monthly subscriptions are annualized once', () => {
  const rows = [0, 1, 2].map((m) => ({
    date: new Date(2026, m, 1),
    type: 'Expense',
    amount: 150,
    payment_method: 'UPI',
    merchant: 'Stream',
  }));
  rows.push(
    ...[1, 2, 3, 4, 5].map((day) => ({
      date: new Date(2026, 2, day),
      amount: 25,
      type: 'Expense',
      merchant: 'Tea',
      payment_method: 'UPI',
    })),
  );
  const [bill, habit] = detectPatterns(rows, new Date(2026, 2, 10));
  assert.equal(bill.yearly, 1800);
  assert.equal(habit.count, 5);
});

test('simulation includes a purchase once and caps spending reductions', () => {
  const rows = [{ date: new Date(), type: 'Expense', amount: 2000 }];
  const result = simulate(rows, {
    monthly_income: 5000,
    monthly_expense_reduction: 3000,
    monthly_savings_addition: 0,
    planned_purchase_amount: 2000,
    target_goal_amount: 10000,
  });
  assert.deepEqual([result.current, result.improved, result.cut], [4, 3, 2000]);
  assert.equal(result.timeline[2].adjusted, 8000);
});

test('budget parent includes nested rows while similar category names stay separate', () => {
  assert.equal(matchesBudget('Food → Tea → UPI', 'Food'), true);
  assert.equal(matchesBudget('Food → Tea → UPI', 'Food → Tea'), true);
  assert.equal(matchesBudget('Food shopping', 'Food'), false);
});

test('the public UPI example reconciles and preserves the debit direction', async () => {
  const { readFile } = await import('node:fs/promises');
  const result = parseCsv(await readFile('public/data/upi-demo.csv', 'utf8'));
  assert.equal(result.status, 'Balances match');
  assert.equal(result.rows.length, 5);
  assert.equal(result.rows[1].category, 'Food & Dining → Eating out');
});

test('a conflicting closing balance is flagged even without an opening balance', () => {
  const data = parseCsv('Date,Narration,Debit,Credit,Balance\n01/01/26,Pay,,1000,1000\n02/01/26,Tea,85,,915\nClosing Balance 900');
  assert.equal(data.status, 'Mismatch');
  assert.equal(data.checks, 2);
  assert.deepEqual(data.discrepancies, [{ date: 'Closing balance', expected: 915, actual: 900, gap: -15 }]);
});

test('the first broken running balance identifies the point to review', async () => {
  const { readFile } = await import('node:fs/promises');
  const csv = await readFile('public/data/upi-demo.csv', 'utf8');
  const data = parseCsv(csv.replace(/^06\/11\/2026.*$/m, ''));
  assert.equal(data.status, 'Mismatch');
  assert.equal(data.difference, -85);
  assert.deepEqual(data.discrepancies, [{ date: '2026-11-09', expected: 60085, actual: 60000, gap: -85 }]);
});
