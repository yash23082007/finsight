import Papa from 'papaparse';

const dateToken = /^(\d{1,4}[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/. ]\d{2,4})(?=\s|$)/;
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
function parseDate(value) {
  const token = value?.match(dateToken)?.[1];
  if (!token) return null;
  const [first, middle, last] = token.split(/[-/. ]/);
  const [d, y] = first.length === 4 ? [last, first] : [first, last];
  const m = Number(middle) || months.indexOf(middle.slice(0, 3).toLowerCase()) + 1;
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  const date = new Date(Date.UTC(year, m - 1, Number(d)));
  if (year < 1900 || !m || m > 12 || date.getUTCDate() !== Number(d)) return null;
  return date.toISOString().slice(0, 10);
}

// Money and balance checks use integer paise throughout.
function money(value = '') {
  const clean = value
    .replace(/^(?:INR|Rs\.?|₹)\s*/i, '')
    .replace(/\s*(?:cr|dr)\.?$/i, '')
    .trim();
  if (!clean || clean === '-') return null;
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.\d{1,2})?$/.test(clean)) return NaN;
  return Math.round(Number(clean.replaceAll(',', '')) * 100) * (/dr\.?$/i.test(value) ? -1 : 1);
}

function classify(description, type) {
  if (type === 'Income') return /salary/i.test(description) ? 'Salary' : 'Other income';
  const matches = [
    [/zomato|swiggy|cafe|restaurant|food/i, 'Food & Dining → Eating out'],
    [/grocery|groceries|bigbasket|dmart|blinkit/i, 'Groceries'],
    [/uber|ola\b|metro|irctc|fuel/i, 'Transport'],
    [/netflix|spotify|hotstar|prime video/i, 'Entertainment → Subscriptions'],
    [/electric|broadband|recharge/i, 'Utilities'],
    [/\brent\b/i, 'Rent'],
  ];
  return matches.find(([pattern]) => pattern.test(description))?.[1] || 'Other';
}

function normalize(row, rules) {
  const date = parseDate(row.date);
  const description = row.description?.trim();
  if (!date || !description) throw Error('Missing narration or invalid date');
  const debit = money(row.debit),
    credit = money(row.credit);
  if ([debit, credit].some(Number.isNaN) || (debit && credit)) throw Error('Check debit and credit columns');
  const signed = money(row.amount);
  const amount = Math.abs(debit || credit || signed);
  if (!amount || !Number.isSafeInteger(amount) || amount > 999999999999) throw Error('Invalid amount');
  const marker = row.type || row.amount?.match(/(cr|dr)\.?$/i)?.[1];
  let type;
  if (debit) type = 'Expense';
  else if (credit) type = 'Income';
  else if (/^(income|credit|cr|c|deposit)$/i.test(marker)) type = 'Income';
  else if (/^(expense|debit|dr|d|withdrawal)$/i.test(marker)) type = 'Expense';
  else if (marker) throw Error('Unknown debit or credit marker');
  else type = signed < 0 || row.card ? 'Expense' : 'Income';
  const upi = /\bupi\b/i.test(description);
  const merchant =
    row.merchant ||
    description.match(/[\w.-]+@[\w.-]+/)?.[0] ||
    (upi
      ? description
          .split(/[/-]/)
          .map((x) => x.trim())
          .find((x) => /[a-z]/i.test(x) && !/^(upi|p2a|p2m|dr|cr)$/i.test(x))
      : '') ||
    '';
  const result = {
    date,
    description,
    amount: amount / 100,
    type,
    merchant,
    payment_method: row.method || (upi ? 'UPI' : row.card ? 'Card' : 'Other'),
    notes: row.notes || '',
  };
  if (row.transaction_id) result.transaction_id = row.transaction_id;
  result.category = rules?.lookup(result) || row.category || classify(description, type);
  const balance = money(row.balance);
  if (Number.isNaN(balance)) throw Error('Invalid running balance');
  return { row: result, balance, delta: type === 'Income' ? amount : -amount };
}

function summary(records, issues, opening, closing, bank, card) {
  if (!records.length)
    throw Error(
      'No readable transactions. Use a CSV with dates, narration and amounts, or a PDF with selectable text. ' +
        (issues[0] || ''),
    );
  const ordered = [...records];
  if (ordered[0].row.date > ordered.at(-1).row.date) ordered.reverse();
  const direction = card ? -1 : 1;
  const total = ordered.reduce((sum, r) => sum + direction * r.delta, 0);
  let balance = opening, checks = 0;
  const discrepancies = [];
  const check = (actual, date) => {
    if (balance === null) return;
    checks++;
    if (balance !== actual) {
      discrepancies.push({ date, expected: balance / 100, actual: actual / 100, gap: (actual - balance) / 100 });
    }
  };
  for (const r of ordered) {
    if (balance !== null) balance += direction * r.delta;
    if (r.balance !== null) {
      check(r.balance, r.row.date);
      balance = r.balance;
    }
  }
  // Check the footer independently, even when no opening balance was supplied.
  if (closing !== null) check(closing, 'Closing balance');
  const mismatches = discrepancies.length;
  const end = closing ?? ordered.at(-1).balance;
  const difference = opening !== null && end !== null ? (end - opening - total) / 100 : null;
  const status =
    mismatches || difference
      ? 'Mismatch'
      : issues.length
        ? 'Review required'
        : difference === 0
          ? 'Balances match'
          : checks
            ? 'Running balances match'
            : 'Unverified';
  return {
    rows: records.map((r) => r.row),
    issues,
    bank,
    checks,
    mismatches,
    discrepancies,
    difference,
    status,
    opening: opening === null ? null : opening / 100,
    closing: end === null ? null : end / 100,
  };
}

function metadata(text) {
  const bank = text.match(/\b(HDFC|SBI|ICICI|Kotak|State Bank of India)\b/i)?.[0] || 'Statement';
  const card = /^\s*(?:[a-z ]+ )?credit\s*card(?: statement| account|$)/im.test(text);
  const balance = (name) => {
    const m = text.match(
      new RegExp(
        '(?:^|\\n)\\s*' +
          name +
          '\\s+(?:balance|bal\\.?)[\\s,:₹]*(?:INR|Rs\\.?)?\\s*([+-]?\\d[\\d,]*(?:\\.\\d{1,2})?(?: *(?:Dr|Cr))?)',
        'i',
      ),
    );
    const value = money(m?.[1]);
    return Number.isFinite(value) ? value : null;
  };
  return { bank, card, opening: balance('opening'), closing: balance('closing') };
}

const columns = {
  date: /^(date|txndate|transactiondate|postingdate|transdate|trandate|transactiondatetime|valuedate)$/,
  description:
    /^(narration|description|transactiondescription|transactionremarks|remarks|particulars|details|transactiondetails|transactionparticulars)$/,
  debit: /^(withdrawals?|debit|dr)(amt|amount)?$/,
  credit: /^(deposits?|credit|cr)(amt|amount)?$/,
  balance: /^(closing|running|available)?(balance|bal)$/,
  type: /^(type|transactiontype|drcr|crdr|debitcredit)$/,
  amount: /^(amount|amt|transactionamount)$/,
  category: /^category$/,
  method: /^paymentmethod$/,
  merchant: /^merchant$/,
  notes: /^notes$/,
  transaction_id: /^(transactionid|id)$/,
};

export function parseCsv(text, rules, cardOverride = false) {
  const { bank, card, opening, closing } = metadata(text);
  const headerLine = text
    .split(/\r?\n/)
    .find((line) => /date/i.test(line) && /narration|description|remarks|particulars|details/i.test(line));
  const delimiter = [',', '\t', ';', '|'].sort(
    (a, b) => (headerLine || '').split(b).length - (headerLine || '').split(a).length,
  )[0];
  const { data, errors } = Papa.parse(text.trim(), { skipEmptyLines: 'greedy', delimiter });
  let header, width;
  const records = [],
    issues = errors.map((e) => 'CSV ' + e.message);
  for (const [index, cells] of data.entries()) {
    if (!header) {
      const labels = cells.map((s) =>
        s
          .toLowerCase()
          .replace(/[^a-z]/g, '')
          .replace(/(inr|rs)$/, ''),
      );
      const fields = Object.entries(columns).map(([key, pattern]) => [
        key,
        labels.findIndex((s) => pattern.test(s)),
      ]);
      const candidate = Object.fromEntries(fields.filter(([, i]) => i >= 0));
      const dateColumn = labels.findIndex((label) => label !== 'valuedate' && columns.date.test(label));
      if (dateColumn >= 0) candidate.date = dateColumn;
      if ('date' in candidate && 'description' in candidate) {
        header = candidate;
        width = cells.length;
      }
      continue;
    }
    if (/^(opening|closing)\s+bal/i.test(cells.join(' ').trim())) continue;
    if (cells.length > width && cells.slice(width).some((s) => s.trim())) {
      issues.push('Row ' + (index + 1) + ' · Extra columns. Check quoting and thousands separators.');
      continue;
    }
    const row = Object.fromEntries(Object.entries(header).map(([k, i]) => [k, cells[i]?.trim() || '']));
    try {
      records.push(normalize({ ...row, card: cardOverride || card }, rules));
    } catch (err) {
      issues.push('Row ' + (index + 1) + ' · ' + err.message);
    }
  }
  if (!header) throw Error('Cannot find a date and description or narration header.');
  return summary(records, issues, opening, closing, bank, cardOverride || card);
}

// PDF text rows carry optional column positions. Prefer an explicit Dr/Cr marker,
// then a debit/credit column, then a running-balance delta. Never guess a debit
// from a positive unsigned bank amount without a direction.
export function parseLines(lines, rules, cardOverride = false) {
  const { bank, card, opening, closing } = metadata(lines.map((l) => l.text).join('\n'));
  const isCard = cardOverride || card;
  const records = [],
    issues = [];
  let previous = opening,
    debitX,
    creditX;
  for (const [index, { text, items = [] }] of lines.entries()) {
    const date = text.match(dateToken)?.[1];
    if (!date) {
      const debit = items.find((i) => /^(debit|withdrawal|dr\b)/i.test(i.str));
      const credit = items.find((i) => /^(credit|deposit|cr\b)/i.test(i.str));
      if (debit && credit) {
        debitX = debit.x;
        creditX = credit.x;
      }
      continue;
    }
    const tail = text.slice(date.length).trim();
    const numbers = [...tail.matchAll(/(?:^|\s)(?:₹|INR)?\s*([+-]?\d[\d,]*\.\d{2})\s*(dr|cr)?\.?(?=\s|$)/gi)];
    try {
      if (!numbers.length || numbers.length > 3) throw Error('Unrecognized amount layout');
      const balance = numbers.length > 1 ? numbers.at(-1)[1] + (numbers.at(-1)[2] || '') : undefined;
      const item = numbers.length === 3 && !money(numbers[0][1]) ? numbers[1] : numbers[0];
      if (numbers.length === 3 && money(numbers[0][1]) && money(numbers[1][1]))
        throw Error('Multiple nonzero amounts');
      const description = tail.slice(0, numbers[0].index).replace(dateToken, '').trim();
      let type = item[2] || description.match(/\s(dr|cr)$/i)?.[1];
      const amount = item[1];
      const position = items.find((i) => i.str.includes(amount))?.x;
      if (!type && numbers.length === 3) type = item === numbers[0] ? 'Dr' : 'Cr';
      if (!type && position != null && debitX != null)
        type = Math.abs(position - debitX) < Math.abs(position - creditX) ? 'Dr' : 'Cr';
      if (
        !type &&
        previous !== null &&
        balance &&
        Math.abs(money(balance) - previous) === Math.abs(money(amount))
      ) {
        type = money(balance) > previous !== isCard ? 'Cr' : 'Dr';
      }
      if (!type && !isCard && !/^[+-]/.test(amount)) throw Error('Missing debit or credit direction');
      const entry = normalize({ date, description, amount, type, balance, card: isCard }, rules);
      records.push(entry);
      previous = entry.balance;
    } catch (err) {
      issues.push('Line ' + (index + 1) + ' · ' + err.message);
      previous = null;
    }
  }
  return summary(records, issues, opening, closing, bank, isCard);
}
