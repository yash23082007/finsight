import React, { useEffect, useState } from 'react';
import { TrendingUp, AlertCircle, ArrowUpRight, ArrowDownRight, ShieldCheck } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';
import api, { formatApiError } from '../api';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const compactCurrency = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

export default function ForecastView() {
  const [forecast, setForecast] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/analytics/forecast')
      .then((res) => setForecast(res.data))
      .catch((err) => setError(formatApiError(err, 'Could not load a cash-flow estimate.')))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="loading-state">Calculating a historical trend estimate...</div>;
  }

  if (error) {
    return <div role="alert" className="panel text-sm text-rose-700">{error}</div>;
  }

  if (!forecast || forecast.available === false) {
    return (
      <div className="panel space-y-2">
        <h2 className="text-base font-bold text-slate-900">Cash-flow estimate unavailable</h2>
        <p className="text-sm text-slate-600">{forecast?.message || 'No forecast data is available yet.'}</p>
        <p className="text-xs text-slate-500">
          FinSight does not substitute sample values for your financial history. Estimates are based on recorded transactions and are not guarantees.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Overview Banner */}
      <div className="panel bg-gradient-to-r from-slate-900 to-slate-800 text-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-teal-400 uppercase tracking-wider">
              Historical Trend Estimate
            </span>
            {forecast.preliminary && (
              <span className="ml-2 inline-block px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 text-[10px] font-bold align-middle">
                Preliminary — limited history
              </span>
            )}
            <h2 className="text-2xl font-extrabold mt-1 text-white">Cash-Flow Estimate & Projections</h2>
            <p className="text-xs text-slate-300 mt-1 max-w-xl">
              A simple estimate based on recorded monthly activity. Historical variability is shown as a range, not a guarantee.
            </p>
          </div>
          <div className="bg-white/10 px-6 py-3 rounded-xl border border-white/15 text-center">
            <span className="text-[11px] text-slate-300 block">Projected Savings Rate</span>
            <span className="text-2xl font-black text-emerald-400">{forecast.projected_savings_rate}%</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6 pt-6 border-t border-white/10 text-xs">
          <div className="bg-white/5 p-3 rounded-lg">
            <span className="text-slate-400 block">Expected Monthly Expenses</span>
            <strong className="text-base text-rose-400 mt-1 block">
              {currency.format(forecast.projected_monthly_expense)}
            </strong>
          </div>
          <div className="bg-white/5 p-3 rounded-lg">
            <span className="text-slate-400 block">Expected Monthly Inflow</span>
            <strong className="text-base text-emerald-400 mt-1 block">
              {currency.format(forecast.projected_monthly_income)}
            </strong>
          </div>
          <div className="bg-white/5 p-3 rounded-lg">
            <span className="text-slate-400 block">Expected Monthly Surplus</span>
            <strong className="text-base text-white mt-1 block">
              {currency.format(forecast.projected_monthly_income - forecast.projected_monthly_expense)}
            </strong>
          </div>
        </div>
      </div>

      {/* Projection Chart */}
      <div className="panel">
        <div className="panel-heading">
          <div>
            <h2>Projected Trajectory with Confidence Intervals</h2>
            <p>{forecast.confidence_level}</p>
          </div>
        </div>

        <div className="h-72 mt-4">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={forecast.projections} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="boundFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#9faea0" stopOpacity={0.2} />
                  <stop offset="100%" stopColor="#9faea0" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#e9e9e3" />
              <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#8b918b' }} />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#8b918b' }}
                tickFormatter={(v) => `₹${compactCurrency.format(v)}`}
              />
              <Tooltip formatter={(v) => currency.format(v)} />
              <Area type="monotone" dataKey="upper_bound" stroke="#9faea0" strokeDasharray="3 3" fill="url(#boundFill)" name="Upper Bound" />
              <Area type="monotone" dataKey="projected_expense" stroke="#d95d39" strokeWidth={2.5} fill="none" name="Projected Expense" />
              <Area type="monotone" dataKey="projected_income" stroke="#2f6f68" strokeWidth={2.5} fill="none" name="Projected Income" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Monthly Projection Table */}
      <div className="panel p-0 overflow-hidden">
        <div className="p-4 border-b border-slate-100 font-bold text-xs text-slate-800">
          Detailed Monthly Projection Schedule
        </div>
        <table className="data-table text-xs">
          <thead>
            <tr>
              <th>Forecast Period</th>
              <th>Projected Inflow</th>
              <th>Projected Outflow</th>
              <th>Expected Net Cash Flow</th>
              <th>80% Uncertainty Range</th>
            </tr>
          </thead>
          <tbody>
            {forecast.projections.map((p, idx) => (
              <tr key={idx}>
                <td className="font-semibold text-slate-900">{p.month}</td>
                <td className="text-emerald-600 font-semibold">{currency.format(p.projected_income)}</td>
                <td className="text-rose-600 font-semibold">{currency.format(p.projected_expense)}</td>
                <td className="font-bold text-slate-900">{currency.format(p.net_cashflow)}</td>
                <td className="text-slate-500">
                  {currency.format(p.lower_bound)} – {currency.format(p.upper_bound)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
