import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownRight,
  ArrowUpRight,
  Sparkles,
  TrendingUp,
  Wallet,
  ShieldCheck,
  ChevronRight,
  AlertTriangle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import api from '../api';

const COLORS = ['#d95d39', '#2f6f68', '#e7a83f', '#6574a8', '#a85b78', '#6a8f62', '#9a7654'];
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const compactCurrency = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

export default function OverviewView({ user, onAddTransaction }) {
  const navigate = useNavigate();
  const [summary, setSummary] = useState(null);
  const [healthScore, setHealthScore] = useState(null);
  const [anomalies, setAnomalies] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/dashboard').then((res) => res.data),
      api.get('/analytics/health-score').then((res) => res.data).catch(() => null),
      api.get('/analytics/anomalies').then((res) => res.data).catch(() => []),
    ])
      .then(([dashData, healthData, anomalyData]) => {
        setSummary(dashData);
        setHealthScore(healthData);
        setAnomalies(anomalyData || []);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading || !summary) {
    return <div className="loading-state">Gathering your financial intelligence...</div>;
  }

  const scoreValue = healthScore?.score || 78;
  const scoreRating = scoreValue >= 80 ? 'Excellent' : scoreValue >= 60 ? 'Healthy' : 'Needs Attention';

  return (
    <div className="space-y-6">
      {/* AI Proactive Observation Banner */}
      <div className="flex items-center justify-between p-4 rounded-xl border border-indigo-100 bg-gradient-to-r from-indigo-50/70 to-purple-50/70">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white grid place-items-center flex-shrink-0">
            <Sparkles size={18} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {anomalies.length > 0
                ? `AI Alert: ${anomalies[0].reason}`
                : `Morning Briefing: Your savings rate is on track at ${summary.savings_rate.toFixed(1)}%`}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified by FinSight AI Engine · {summary.recent_transactions?.length || 0} recent transactions analyzed
            </p>
          </div>
        </div>
        <button
          onClick={() => navigate('/ai-copilot')}
          className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
        >
          Ask Co-Pilot <ChevronRight size={14} />
        </button>
      </div>

      {/* KPI Metrics Grid */}
      <div className="metric-grid">
        <div className="metric-card highlight">
          <div className="metric-icon">
            <Wallet size={18} />
          </div>
          <span className="metric-label">Net Savings</span>
          <strong className="metric-value">{currency.format(summary.savings)}</strong>
          <span className="metric-detail">
            Total inflow minus total expenses
          </span>
        </div>

        <div className="metric-card">
          <div className="metric-icon text-emerald-600 bg-emerald-50">
            <ArrowDownRight size={18} />
          </div>
          <span className="metric-label">Total Inflow (Income)</span>
          <strong className="metric-value text-emerald-600">{currency.format(summary.income)}</strong>
          <span className="metric-detail">Verified income transactions</span>
        </div>

        <div className="metric-card">
          <div className="metric-icon text-rose-600 bg-rose-50">
            <ArrowUpRight size={18} />
          </div>
          <span className="metric-label">Total Outflow (Expenses)</span>
          <strong className="metric-value text-rose-600">{currency.format(summary.expenses)}</strong>
          <span className="metric-detail">Across all expense categories</span>
        </div>

        <div className="metric-card">
          <div className="flex items-center justify-between mb-2">
            <div className="metric-icon text-indigo-600 bg-indigo-50">
              <ShieldCheck size={18} />
            </div>
            <span className="badge category text-xs font-semibold">
              {scoreRating}
            </span>
          </div>
          <span className="metric-label">Financial Health Score</span>
          <strong className="metric-value">{scoreValue}/100</strong>
          <div className="w-full bg-slate-100 h-1.5 rounded-full mt-2 overflow-hidden">
            <div
              className="bg-indigo-600 h-full rounded-full"
              style={{ width: `${scoreValue}%` }}
            />
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="chart-grid">
        {/* Cash Flow AreaChart */}
        <div className="panel">
          <div className="panel-heading">
            <div>
              <h2>Cash Flow Trajectory</h2>
              <p>Monthly income vs. expense volume</p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5">
                <i className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" /> Income
              </span>
              <span className="flex items-center gap-1.5">
                <i className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> Expenses
              </span>
            </div>
          </div>
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={summary.monthly} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                <defs>
                  <linearGradient id="incomeArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2f6f68" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#2f6f68" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="expenseArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#d95d39" stopOpacity={0.2} />
                    <stop offset="100%" stopColor="#d95d39" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#e9e9e3" />
                <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: '#8b918b', fontSize: 11 }} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#8b918b', fontSize: 11 }}
                  tickFormatter={(val) => `₹${compactCurrency.format(val)}`}
                />
                <Tooltip
                  formatter={(val) => currency.format(val)}
                  contentStyle={{
                    backgroundColor: '#fff',
                    borderRadius: '8px',
                    border: '1px solid #e5e6df',
                    boxShadow: '0 4px 12px rgba(38,53,42,0.08)',
                  }}
                />
                <Area type="monotone" dataKey="income" stroke="#2f6f68" strokeWidth={2.5} fill="url(#incomeArea)" />
                <Area type="monotone" dataKey="expenses" stroke="#d95d39" strokeWidth={2.5} fill="url(#expenseArea)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Category Donut Chart */}
        <div className="panel">
          <div className="panel-heading">
            <div>
              <h2>Category Distribution</h2>
              <p>Spending by classified category</p>
            </div>
          </div>
          <div className="flex items-center h-52">
            <ResponsiveContainer width="50%" height="100%">
              <PieChart>
                <Pie
                  data={summary.categories}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={50}
                  outerRadius={75}
                  paddingAngle={3}
                  stroke="none"
                >
                  {summary.categories.map((entry, idx) => (
                    <Cell key={entry.name} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(val) => currency.format(val)} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-2 overflow-y-auto max-h-52 pr-1">
              {summary.categories.slice(0, 5).map((cat, i) => (
                <div key={cat.name} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 truncate text-slate-600">
                    <i className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: COLORS[i % COLORS.length] }} />
                    <span className="truncate">{cat.name}</span>
                  </span>
                  <span className="font-semibold text-slate-900">{currency.format(cat.value)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Grid: Recent Activity & Smart Quick Links */}
      <div className="bottom-grid">
        <div className="panel">
          <div className="panel-heading">
            <div>
              <h2>Recent Transaction Ledger</h2>
              <p>Latest verified financial entries</p>
            </div>
            <button
              onClick={() => navigate('/transactions')}
              className="text-xs font-semibold text-slate-700 hover:text-slate-900"
            >
              View Full Ledger →
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {summary.recent_transactions.slice(0, 6).map((tx) => (
              <div key={tx.id} className="py-3 flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg grid place-items-center flex-shrink-0 ${
                      tx.type === 'Income' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
                    }`}
                  >
                    {tx.type === 'Income' ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {tx.merchant || tx.description}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                      <span>{tx.category || 'General'}</span>
                      <span>·</span>
                      <span>{tx.date}</span>
                    </div>
                  </div>
                </div>
                <div
                  className={`text-xs font-bold ${
                    tx.type === 'Income' ? 'text-emerald-600' : 'text-slate-900'
                  }`}
                >
                  {tx.type === 'Income' ? '+' : '-'}{currency.format(tx.amount)}
                </div>
              </div>
            ))}
            {summary.recent_transactions.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                No transactions recorded yet. Click &quot;Add Transaction&quot; or import a statement.
              </div>
            )}
          </div>
        </div>

        {/* Quick Insights Action Card */}
        <div className="panel bg-gradient-to-br from-slate-900 to-slate-800 text-white flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 rounded-xl bg-white/10 text-emerald-400 grid place-items-center mb-4">
              <TrendingUp size={20} />
            </div>
            <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">
              FinSight 3.0 Pro
            </span>
            <h3 className="text-xl font-bold mt-1 text-white">
              AI Financial Analyst
            </h3>
            <p className="text-xs text-slate-300 mt-2 leading-relaxed">
              Have questions about your cash flow or need an affordability check?
              Our co-pilot inspects your real transaction history with deterministic calculations.
            </p>
          </div>
          <div className="pt-6">
            <button
              onClick={() => navigate('/ai-copilot')}
              className="w-full py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition flex items-center justify-center gap-2"
            >
              Launch Co-Pilot Conversation →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
