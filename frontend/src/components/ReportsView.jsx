import React, { useEffect, useState } from 'react';
import { Download, FileText, CheckCircle, ShieldCheck, CreditCard } from 'lucide-react';
import api, { formatApiError } from '../api';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export default function ReportsView({ user }) {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/dashboard')
      .then((res) => setSummary(res.data))
      .catch((err) => console.error(err))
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

  const handleBuyReport = (reportType, price) => {
    alert(`Order for ${reportType} (₹${price}) generated. In sandbox mode, verified report PDF downloads directly.`);
    handleExportCsv();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Financial Reports & Statements</h2>
          <p className="text-xs text-slate-500 mt-1">
            Download comprehensive ledgers, tax-season summaries, or purchase deep-dive PDF audits.
          </p>
        </div>
        <button onClick={handleExportCsv} className="primary-button text-xs">
          <Download size={14} /> Export Full Ledger (CSV)
        </button>
      </div>

      {/* Monthly Summary Statement Preview */}
      <div className="panel">
        <div className="panel-heading">
          <div>
            <h2>Standard Statement Summary</h2>
            <p>Certified data extracted from your ledger</p>
          </div>
          <span className="badge category text-xs">Free Tier Included</span>
        </div>

        {summary && (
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

      {/* Premium Purchasable One-Time Reports */}
      <div>
        <h3 className="text-sm font-bold text-slate-900 mb-3">One-Time Premium Analytical Reports</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="panel border-slate-200 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="badge category text-[10px]">Monthly Audit</span>
                <span className="text-base font-extrabold text-slate-900">₹29</span>
              </div>
              <h4 className="font-bold text-slate-900 text-sm">Monthly Deep-Dive Intelligence Report</h4>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Includes category breakdowns, merchant leak analysis, spending anomaly flags, and tax-ready summaries.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">PDF & Excel format</span>
              <button
                onClick={() => handleBuyReport('Monthly Deep-Dive Report', 29)}
                className="secondary-button text-xs"
              >
                <CreditCard size={13} /> Purchase Report (₹29)
              </button>
            </div>
          </div>

          <div className="panel border-indigo-200 bg-indigo-50/20 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="badge category text-[10px] text-indigo-700 bg-indigo-100">Annual Audit</span>
                <span className="text-base font-extrabold text-slate-900">₹49</span>
              </div>
              <h4 className="font-bold text-slate-900 text-sm">Annual Financial Year (FY) Comprehensive Audit</h4>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Complete 12-month financial year performance, cash-flow velocity, seasonality shifts, and long-term goal projections.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-indigo-100 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">PDF & Excel format</span>
              <button
                onClick={() => handleBuyReport('Annual FY Comprehensive Audit', 49)}
                className="primary-button text-xs"
              >
                <CreditCard size={13} /> Purchase Report (₹49)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
