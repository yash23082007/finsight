import React, { useEffect, useState } from 'react';
import { AlertTriangle, Sparkles } from 'lucide-react';
import api, { formatApiError } from '../api';

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export default function InsightsView() {
  const [healthScore, setHealthScore] = useState(null);
  const [anomalies, setAnomalies] = useState([]);
  const [recurringPayments, setRecurringPayments] = useState(null);
  const [insights, setInsights] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [markingKey, setMarkingKey] = useState(null);
  const [dismissingId, setDismissingId] = useState(null);

  const handleDismissAnomaly = async (anom) => {
    if (dismissingId) return;
    setDismissingId(anom.id);
    try {
      await api.post('/analytics/anomalies/dismissal', { transaction_id: anom.id, dismissed: true });
      setAnomalies((prev) => prev.filter((a) => a.id !== anom.id));
    } catch (err) {
      setError(formatApiError(err, 'Could not dismiss this flag.'));
    } finally {
      setDismissingId(null);
    }
  };

  const handleRecurringMark = async (payment, status) => {
    if (!payment.key || markingKey) return;
    setMarkingKey(payment.key);
    try {
      await api.post('/analytics/recurring/marks', { key: payment.key, status });
      setRecurringPayments((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((p) =>
                p.key === payment.key ? { ...p, status: status === 'cleared' ? null : status } : p,
              ),
            }
          : prev,
      );
    } catch (err) {
      setError(formatApiError(err, 'Could not save this preference.'));
    } finally {
      setMarkingKey(null);
    }
  };

  useEffect(() => {
    api
      .get('/insights/summary')
      .then(({ data }) => {
        setHealthScore(data.health_score);
        setAnomalies(data.anomalies);
        setRecurringPayments(data.recurring_payments);
        setInsights(data.insights);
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
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {/* Explainable Financial Health Score Card */}
      <div className="panel health-score text-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div>
            <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
              Educational indicator
            </span>
            <h2 className="text-2xl font-extrabold mt-1 text-white">Financial Health Score</h2>
            <p className="text-xs text-slate-200 mt-1 max-w-md">
              A rule-based indicator from recorded income and expense activity. It is not a credit score or
              financial advice.
            </p>
            {scoreAvailable && healthScore?.confidence === 'low' && (
              <p className="text-[11px] font-semibold text-amber-200 mt-2" role="status">
                Low confidence — limited transaction history
              </p>
            )}
          </div>

          <div className="text-center bg-white/10 px-8 py-4 rounded-xl border border-white/15">
            <div className="text-4xl font-black text-emerald-400">{scoreAvailable ? score : '—'}</div>
            <div className="text-xs font-semibold text-slate-200 mt-1 uppercase tracking-wide">
              {scoreAvailable ? rating : 'Not enough data'}
            </div>
          </div>
        </div>
        <p className="mt-4 text-xs text-slate-200" role="status">
          {healthScore?.message || 'The score is unavailable until sufficient income history is recorded.'}
        </p>

        {scoreAvailable && (
          <>
            <div className="grid md:grid-cols-3 gap-4 mt-5 text-xs">
              {['Savings Rate', 'Expense Control', 'Consistency'].map((name, i) => (
                <div key={name} className="bg-white/5 p-3 rounded-lg">
                  <span>{['Savings rate', 'Expense-to-income', 'Expense consistency'][i]}</span>
                  <strong className="block text-lg">
                    {healthScore.points?.[name] ?? healthScore.components[name] * [0.4, 0.4, 0.2][i]} /{' '}
                    {[40, 40, 20][i]} pts
                  </strong>
                  {i < 2 && healthScore.ratios && <span>Actual {healthScore.ratios[i]}%</span>}
                </div>
              ))}
            </div>
            <details className="mt-4 text-xs leading-relaxed">
              <summary>How the 40 / 40 / 20 score works</summary>
              <p>
                For the three months ending at your latest entry, savings earn 2 points per percentage point
                saved. Expense control earns 2 per percentage point below 100% of income spent. Both measure
                the same margin, each capped at 40 with a minimum of zero.
              </p>
              <p>
                Consistency earns 20 × (1 − monthly expense sample standard deviation ÷ mean), floored at
                zero. Fewer than two months with expenses earn zero. We round the final sum. Ratings start at
                60 for Healthy and 80 for Excellent.
              </p>
            </details>
          </>
        )}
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
              A category-level quartile heuristic highlights larger-than-usual recorded expenses; flags need
              review.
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

              <div className="flex items-center gap-4">
                <div className="text-right">
                  <div className="text-base font-extrabold text-slate-900">
                    {currency.format(anom.amount)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Typical: ~{currency.format(anom.expected_average)}
                  </div>
                </div>
                <button
                  onClick={() => handleDismissAnomaly(anom)}
                  disabled={dismissingId === anom.id}
                  className="text-[10px] font-semibold text-slate-400 hover:text-slate-600 underline whitespace-nowrap"
                  title="Dismiss this flag — it will not be shown again unless the transaction changes"
                >
                  {dismissingId === anom.id ? 'Dismissing…' : 'Dismiss flag'}
                </button>
              </div>
            </div>
          ))}

          {anomalies.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-400">
              No transactions were flagged by the current category-level heuristic. This does not mean every
              expense is typical.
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
                {payment.key && (
                  <div className="mt-1.5 flex items-center justify-end gap-1.5">
                    {payment.status === 'confirmed' ? (
                      <>
                        <span className="badge income text-[9px]">Confirmed</span>
                        <button
                          onClick={() => handleRecurringMark(payment, 'cleared')}
                          disabled={markingKey === payment.key}
                          className="text-[10px] text-slate-400 hover:text-slate-600 underline"
                        >
                          undo
                        </button>
                      </>
                    ) : payment.status === 'dismissed' ? (
                      <>
                        <span className="badge warning text-[9px]">Dismissed</span>
                        <button
                          onClick={() => handleRecurringMark(payment, 'cleared')}
                          disabled={markingKey === payment.key}
                          className="text-[10px] text-slate-400 hover:text-slate-600 underline"
                        >
                          undo
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => handleRecurringMark(payment, 'confirmed')}
                          disabled={markingKey === payment.key}
                          className="text-[10px] font-semibold text-emerald-600 hover:underline"
                        >
                          Confirm
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          onClick={() => handleRecurringMark(payment, 'dismissed')}
                          disabled={markingKey === payment.key}
                          className="text-[10px] font-semibold text-slate-500 hover:underline"
                        >
                          Not recurring
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          {recurringPayments?.items.length === 0 && (
            <p className="py-6 text-center text-xs text-slate-400">
              No stable recurring expenses were detected. Candidates require at least three regularly spaced
              payments with similar amounts.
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
