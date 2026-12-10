import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import api, { formatApiError } from '../api';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export default function ReportsView() {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/dashboard')
      .then((res) => setSummary(res.data))
      .catch((err) => setError(formatApiError(err, 'Could not load your financial summary.')))
      .finally(() => setLoading(false));
  }, []);

  const handleExportCsv = async () => {
    try {
      const res = await api.get('/export/csv', { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `finsight-statement-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(formatApiError(err, 'Failed to export CSV'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Financial Summary & Export</h2>
          <p className="text-xs text-slate-500 mt-1">
            Review totals calculated from your recorded transactions and download your ledger.
          </p>
        </div>
        <button onClick={handleExportCsv} className="primary-button text-xs">
          <Download size={14} /> Export Full Ledger (CSV)
        </button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      {/* Monthly Summary Statement Preview */}
      <div className="panel">
        <div className="panel-heading">
          <div>
            <h2>Recorded Activity Summary</h2>
            <p>Totals reflect transactions currently in FinSight; they are not bank-verified balances.</p>
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500" role="status">Loading your recorded totals...</p>
        ) : summary && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs mt-3">
            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-500 block">Total Income</span>
              <strong className="text-sm text-emerald-600 block mt-1">{currency.format(summary.income)}</strong>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-500 block">Total Expenses</span>
              <strong className="text-sm text-rose-600 block mt-1">{currency.format(summary.expenses)}</strong>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-500 block">Net Surplus</span>
              <strong className="text-sm text-slate-900 block mt-1">{currency.format(summary.savings)}</strong>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-500 block">Savings Rate</span>
              <strong className="text-sm text-indigo-600 block mt-1">{summary.savings_rate.toFixed(1)}%</strong>
            </div>
          </div>
        )}
      </div>

      <p className="text-xs text-slate-500">
        PDF reports and paid report checkout are not available yet. No report purchase will be simulated or charged.
      </p>
    </div>
  );
}
