export function merchantKey(row) {
  const text = [row.vpa, row.merchant, row.description].filter(Boolean).join(' ');
  const vpa = text.match(/[\w.-]+@[\w.-]+/);
  return (vpa?.[0] || row.merchant || row.description || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function categoryPath(parts) {
  return parts
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' → ');
}

export function createRules(scope) {
  const key = 'finsight.rules.v1.' + scope;
  let entries = new Map();
  if (scope !== 'demo') {
    try {
      entries = new Map(JSON.parse(localStorage.getItem(key) || '[]'));
    } catch {
      /* private storage */
    }
  }
  const persist = () => {
    if (scope === 'demo') return true;
    try {
      if (entries.size) localStorage.setItem(key, JSON.stringify([...entries]));
      else localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  };
  return {
    lookup: (row) => entries.get(merchantKey(row)),
    remember(row, value) {
      const id = merchantKey(row);
      if (!id) return false;
      if (value) entries.set(id, value);
      else entries.delete(id);
      return persist();
    },
    list: () => [...entries],
    clear() {
      entries.clear();
      return persist();
    },
  };
}

export function matchesBudget(category, budget) {
  const path = (category || '').trim().toLowerCase();
  const name = (budget || '').trim().toLowerCase();
  return path === name || path.startsWith(name + ' → ');
}
