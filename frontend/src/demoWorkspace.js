import { DEMO_TRANSACTIONS } from './demoData.js';
import Papa from 'papaparse';

// Each visit gets a new isolated ledger. There is deliberately no network fallback.
export function createDemoWorkspace() {
  let nextId = 1;
  const tables = {
    transactions: DEMO_TRANSACTIONS.map((row) => ({ ...row, id: String(nextId++) })),
    goals: [
      {
        id: 1,
        title: 'Emergency fund',
        current_amount: 30000,
        target_amount: 150000,
        category: 'Emergency Fund',
      },
    ],
    budgets: [
      { id: 2, category: 'Groceries', amount: 9000, month_year: DEMO_TRANSACTIONS[0].date.slice(0, 7) },
    ],
  };
  const deleted = new Map();
  const result = (data) => ({ data: structuredClone(data) });
  return {
    async get(path) {
      const [table, query] = path.slice(1).split('?');
      const month = new URLSearchParams(query).get('month_year');
      if (path === '/export/csv')
        return result(new Blob([Papa.unparse(tables.transactions, { escapeFormulae: true })]));
      if (path === '/budgets/suggestions') return result([]);
      if (path === '/analytics/recurring') return result({ items: [] });
      if (path === '/insights')
        return result([
          {
            title: 'How much do small payments add up to?',
            description: 'Explore your UPI habits in the leak detector above.',
          },
        ]);
      if (table === 'budgets' && month) return result(tables.budgets.filter((b) => b.month_year === month));
      return result(tables[table] || []);
    },
    async post(path, data) {
      const [, table, id, action] = path.split('/');
      if (path === '/ledger/search') {
        const { cursor, limit, search, type, category, start_date, sort_by, direction } = data;
        const rows = tables.transactions.filter(
          (row) =>
            (!type || row.type === type) &&
            (!category || row.category === category) &&
            (!start_date || row.date >= start_date) &&
            [row.description, row.merchant, row.category, row.notes]
              .join(' ')
              .toLowerCase()
              .includes(search.toLowerCase()),
        );
        rows.sort(
          (a, b) =>
            (direction === 'asc' ? 1 : -1) *
            (sort_by === 'amount'
              ? a.amount - b.amount
              : String(a[sort_by] || '').localeCompare(b[sort_by] || '')),
        );
        const start = Number(cursor);
        return result({
          items: rows.slice(start, start + limit),
          next_cursor: rows.length > start + limit ? start + limit : null,
          categories: [...new Set(tables.transactions.map((t) => t.category))],
        });
      }
      if (action === 'restore') {
        if (deleted.has(id)) tables.transactions.push(deleted.get(id));
        deleted.delete(id);
        return result(null);
      }
      if (action === 'split') {
        await this.delete('/transactions/' + id);
        const parts = data.parts.map((part) => ({ ...deleted.get(id), ...part, id: String(nextId++) }));
        tables.transactions.push(...parts);
        return result(parts);
      }
      const row = { ...data, id: String(nextId++) };
      tables[table].push(row);
      return result(row);
    },
    async put(path, data) {
      const [, table, id] = path.split('/');
      return result(
        Object.assign(
          tables[table].find((row) => String(row.id) === id),
          data,
        ),
      );
    },
    async patch(path, { ids, category }) {
      tables.transactions.forEach((row) => {
        if (ids.includes(row.id)) row.category = category;
      });
    },
    async delete(path) {
      const [, table, id] = path.split('/');
      const rows = tables[table];
      const index = rows.findIndex((row) => String(row.id) === id);
      if (index < 0) return;
      const [row] = rows.splice(index, 1);
      if (table === 'transactions') deleted.set(id, row);
    },
  };
}
