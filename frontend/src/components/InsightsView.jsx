import React, { useEffect, useState } from 'react';
import { AlertTriangle, Sparkles } from 'lucide-react';
import api, { formatApiError } from '../api';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export default function InsightsView() {
  const [healthScore, setHealthScore] = useState(null);
  const [anomalies, setAnomalies] = useState([]);
  const [recurringPayments, setRecurringPayments] = useState(null);
  const [insights, setInsights] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      api.get('/analytics/health-score'),
      api.get('/analytics/anomalies'),
      api.get('/analytics/recurring'),
      api.get('/insights'),
    ])
      .then(([healthResponse, anomalyResponse, recurringResponse, insightResponse]) => {
        setHealthScore(healthResponse.data);
        setAnomalies(anomalyResponse.data);
        setRecurringPayments(recurringResponse.data);
        setInsights(insightResponse.data);
      })
      .catch((requestError) => setError(formatApiError(requestError, 'Could not load financial insights.')))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="loading-state">Analyzing financial patterns and anomaly baselines...</div>;
  }

  const scoreAvailable = healthScore?.available === true;
  const score = healthScore?.score ?? 0;
  const rating = score >= 80 ? 'Excellent' : score >= 60 ? 'Healthy' : 'Needs Optimization';

  return (
    <div className="space-y-6">
      {error && <p className="form-error" role="alert">{error}</p>}
      {/* Explainable Financial Health Score Card */}
      <div className="panel bg-gradient-to-r from-slate-900 to-slate-800 text-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div>
            <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
              Educational indicator
            </span>
            <h2 className="text-2xl font-extrabold mt-1 text-white">Financial Health Score</h2>
            <p className="text-xs text-slate-300 mt-1 max-w-md">
              A rule-based indicator from recorded income and expense activity. It is not a credit score or financial advice.
            </p>
          </div>

          <div className="text-center bg-white/10 px-8 py-4 rounded-xl border border-white/15">
            <div className="text-4xl font-black text-emerald-400">{scoreAvailable ? score : '—'}</div>
            <div className="text-xs font-semibold text-slate-200 mt-1 uppercase tracking-wide">
              {scoreAvailable ? rating : 'Not enough data'}
            </div>
          </div>
        </div>
        {!scoreAvailable && (
          <p className="mt-4 text-xs text-slate-300" role="status">
            {healthScore?.message || 'The score is unavailable until sufficient income history is recorded.'}
          </p>
        )}

        {/* Component breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6 pt-6 border-t border-white/10 text-xs">
          <div className="bg-white/5 p-3 rounded-lg">
            <span className="text-slate-400 block mb-1">Savings Rate</span>
            <strong className="text-sm text-white">
              {scoreAvailable ? `${healthScore.components['Savings Rate']}%` : '—'}
            </strong>
            <p className="text-[11px] text-slate-400 mt-1">Savings-rate contribution</p>
          </div>
          <div className="bg-white/5 p-3 rounded-lg">
            <span className="text-slate-400 block mb-1">Expense-to-Income</span>
            <strong className="text-sm text-white">
              {scoreAvailable ? `${healthScore.components['Expense Control']}%` : '—'}
            </strong>
            <p className="text-[11px] text-slate-400 mt-1">Expense-to-income contribution; budget adherence is not currently scored</p>
          </div>
          <div className="bg-white/5 p-3 rounded-lg">
            <span className="text-slate-400 block mb-1">Expense Consistency</span>
            <strong className="text-sm text-white">
              {scoreAvailable ? `${healthScore.components.Consistency}%` : '—'}
            </strong>
            <p className="text-[11px] text-slate-400 mt-1">Consistency of recorded monthly expenses</p>
          </div>
        </div>
      </div>

      {/* Spending Anomaly Detection Panel */}
      <div className="panel">
        <div className="panel-heading">
          <div>
            <h2 className="flex items-center gap-2">
              <AlertTriangle size={18} className="text-amber-500" />
              Statistical Spending Anomalies
            </h2>
            <p>
              A category-level quartile heuristic highlights larger-than-usual recorded expenses; flags need review.
            </p>
          </div>
          <span className="badge warning">{anomalies.length} Flagged</span>
        </div>

        <div className="space-y-3">
          {anomalies.map((anom) => (
            <div
              key={anom.id}
              className="p-4 border border-amber-200 bg-amber-50/40 rounded-xl flex flex-wrap items-center justify-between gap-4 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-900 text-sm">
                    {anom.merchant || anom.description}
                  </span>
                  <span className="badge category text-[10px]">{anom.category}</span>
                  <span className="badge warning text-[10px]">{anom.deviation_factor}</span>
                </div>
                <p className="text-slate-600">{anom.reason}</p>
                <div className="text-[11px] text-slate-400">Date: {anom.date}</div>
              </div>

              <div className="text-right">
                <div className="text-base font-extrabold text-slate-900">{currency.format(anom.amount)}</div>
                <div className="text-[11px] text-slate-500">Typical: ~{currency.format(anom.expected_average)}</div>
              </div>
            </div>
          ))}

          {anomalies.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-400">
              No transactions were flagged by the current category-level heuristic. This does not mean every expense is typical.
            </div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-heading">
          <div>
            <h2>Possible recurring payments</h2>
            <p>{recurringPayments?.message}</p>
          </div>
          <span className="badge category">{recurringPayments?.items.length || 0} Candidates</span>
        </div>
        <div className="mt-3 divide-y divide-slate-100">
          {recurringPayments?.items.map((payment) => (
            <div
              key={`${payment.merchant}-${payment.frequency}`}
              className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
            >
              <div>
                <strong className="block text-slate-900">{payment.merchant}</strong>
                <span className="mt-1 block text-slate-500">
                  {payment.frequency} · {payment.observed_transactions} recorded payments
                  {payment.category ? ` · ${payment.category}` : ''}
                  {payment.payment_method ? ` · ${payment.payment_method}` : ''}
                </span>
                <span className="mt-1 block text-slate-400">
                  Last: {payment.last_payment_date} · Next estimated: {payment.next_expected_date}
                </span>
              </div>
              <div className="text-right">
                <strong className="block text-sm text-slate-900">
                  {currency.format(Number(payment.average_amount))}
                </strong>
                <span className="text-[11px] text-slate-400">Typical payment</span>
              </div>
            </div>
          ))}
          {recurringPayments?.items.length === 0 && (
            <p className="py-6 text-center text-xs text-slate-400">
              No stable recurring expenses were detected. Candidates require at least three regularly spaced payments with similar amounts.
            </p>
          )}
        </div>
      </div>

      {/* General Pattern Insights */}
      <div className="panel">
        <div className="panel-heading">
          <div>
            <h2 className="flex items-center gap-2">
              <Sparkles size={18} className="text-indigo-600" />
              Automated Financial Patterns
            </h2>
            <p>Calculated behavioral observations from your transaction ledger</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {insights.map((item, i) => (
            <div key={i} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-slate-900">{item.title}</span>
                {item.metric && <span className="badge category text-[10px]">{item.metric}</span>}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
            </div>
          ))}
          {insights.length === 0 && (
            <div className="col-span-2 py-6 text-center text-xs text-slate-400">
              Log more transactions to allow pattern engines to analyze trends.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
