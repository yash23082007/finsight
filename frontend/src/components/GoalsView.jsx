import { simulate } from '../moneyTools';
import Modal from './Modal';
import React, { useEffect, useState } from 'react';
import { Plus, Calculator, CheckCircle2, X } from 'lucide-react';
import {
  AreaChart,
  Area,
  ReferenceDot,
  ReferenceLine,
  Legend,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { formatApiError } from '../api';
import { useToast } from './Toast';

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const compactCurrency = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

export default function GoalsView({ api, transactions }) {
  const toast = useToast();
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddGoal, setShowAddGoal] = useState(false);

  const [editId, setEditId] = useState(null);
  const [newGoal, setNewGoal] = useState({
    title: '',
    target_amount: '',
    current_amount: '',
    target_date: '',
    category: 'Emergency Fund',
  });

  // What-If Simulator state
  const [simForm, setSimForm] = useState({
    monthly_income: '',
    monthly_expense_reduction: 2000,
    monthly_savings_addition: 0,
    planned_purchase_amount: 0,
    target_goal_amount: 100000,
  });
  const simResult = React.useMemo(() => simulate(transactions, simForm), [transactions, simForm]);
  const openGoal = (goal) => {
    setEditId(goal?.id ?? null);
    setNewGoal({
      title: goal?.title || '',
      target_amount: goal?.target_amount || '',
      current_amount: goal?.current_amount ?? '',
      target_date: goal?.target_date || '',
      category: goal?.category || 'Emergency Fund',
    });
    setShowAddGoal(true);
  };

  const loadGoals = () => {
    setLoading(true);
    api
      .get('/goals')
      .then((res) => setGoals(res.data))
      .catch((err) => toast.error(formatApiError(err, 'Could not load your savings goals.')))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadGoals();
  }, []);

  const handleCreateGoal = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...newGoal,
        target_amount: Number(newGoal.target_amount),
        current_amount: Number(newGoal.current_amount || 0),
        target_date: newGoal.target_date || null,
      };
      if (editId !== null) await api.put('/goals/' + editId, payload);
      else await api.post('/goals', payload);
      setShowAddGoal(false);
      loadGoals();
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to save goal'));
    }
  };

  const handleDeleteGoal = async (id) => {
    if (!window.confirm('Delete this savings goal?')) return;
    try {
      await api.delete(`/goals/${id}`);
      loadGoals();
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to delete goal'));
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner: Financial Goals */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Financial Goals & Scenario Simulator</h2>
          <p className="text-xs text-slate-500 mt-1">
            Track tangible wealth targets and explore &quot;What-If&quot; cash flow simulations.
          </p>
        </div>
        <button onClick={() => openGoal(null)} className="primary-button text-xs">
          <Plus size={14} /> New Savings Goal
        </button>
      </div>

      {/* Goals Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {goals.map((g) => {
          const current = Number(g.current_amount || 0);
          const target = Number(g.target_amount || 1);
          const pct = Math.min(100, Math.round((current / target) * 100));

          return (
            <div key={g.id} className="panel flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="badge category text-[10px]">{g.category}</span>
                  <button className="text-button" onClick={() => openGoal(g)}>
                    Edit
                  </button>
                  <button
                    aria-label={'Delete ' + g.title}
                    onClick={() => handleDeleteGoal(g.id)}
                    className="text-slate-400 hover:text-rose-600 text-xs font-bold"
                  >
                    &times;
                  </button>
                </div>
                <h3 className="text-base font-bold text-slate-900 truncate">{g.title}</h3>
                <div className="text-xl font-extrabold text-slate-900 mt-2">
                  {currency.format(current)}
                  <span className="text-xs font-normal text-slate-400"> / {currency.format(target)}</span>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Progress</span>
                  <span className="font-bold text-emerald-600">{pct}%</span>
                </div>
                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                  <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${pct}%` }} />
                </div>
                {g.target_date && (
                  <div className="text-[11px] text-slate-400">Target Date: {g.target_date}</div>
                )}
              </div>
            </div>
          );
        })}

        {goals.length === 0 && !loading && (
          <div className="md:col-span-3 py-10 panel text-center text-xs text-slate-400">
            No savings goals established yet. Click &quot;New Savings Goal&quot; above to set your first
            target!
          </div>
        )}
      </div>

      {/* WHAT-IF SIMULATOR PANEL */}
      <div className="panel border-indigo-100 bg-gradient-to-b from-white to-indigo-50/20">
        <div className="panel-heading">
          <div>
            <h2 className="flex items-center gap-2">
              <Calculator size={18} className="text-indigo-600" />
              Interactive &quot;What-If&quot; Scenario Simulator
            </h2>
            <p>Model changes to your spending habits and test large purchases before committing money.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-4">
          {/* Controls */}
          <div className="space-y-4">
            <div>
              <label className="form-label flex justify-between gap-2">
                <span>Monthly Income (optional assumption)</span>
                <span className="font-bold text-indigo-600">
                  {simForm.monthly_income === ''
                    ? 'Using recorded average'
                    : currency.format(Number(simForm.monthly_income))}
                </span>
              </label>
              <input
                type="number"
                min="0"
                step="1000"
                placeholder="e.g. 75k"
                aria-label="Monthly income"
                value={simForm.monthly_income}
                onChange={(e) => {
                  setSimForm({ ...simForm, monthly_income: e.target.value });
                }}
                className="form-input text-xs"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Leave blank to base the simulation on your recorded transaction history, or enter an explicit
                assumption.
              </p>
            </div>

            <div>
              <label className="form-label flex justify-between gap-2">
                <span>Reduce Discretionary Spending By</span>
                <span className="font-bold text-indigo-600">
                  {currency.format(simForm.monthly_expense_reduction)}/mo
                </span>
              </label>
              <input
                type="range"
                min="0"
                max="25000"
                step="500"
                aria-label="Reduce discretionary spending"
                value={simForm.monthly_expense_reduction}
                onChange={(e) => {
                  setSimForm({ ...simForm, monthly_expense_reduction: Number(e.target.value) });
                }}
                className="w-full"
              />
            </div>

            <div>
              <label className="form-label flex justify-between gap-2">
                <span>Add Extra Monthly Savings</span>
                <span className="font-bold text-indigo-600">
                  {currency.format(simForm.monthly_savings_addition)}/mo
                </span>
              </label>
              <input
                type="range"
                min="0"
                max="50000"
                step="1000"
                aria-label="Extra monthly savings"
                value={simForm.monthly_savings_addition}
                onChange={(e) => {
                  setSimForm({ ...simForm, monthly_savings_addition: Number(e.target.value) });
                }}
                className="w-full"
              />
            </div>

            <div>
              <label className="form-label flex justify-between gap-2">
                <span>Planned Major Purchase (Month 1)</span>
                <span className="font-bold text-rose-600">
                  {currency.format(simForm.planned_purchase_amount)}
                </span>
              </label>
              <input
                type="number"
                min="0"
                step="5000"
                placeholder="e.g. 35000 for new phone"
                aria-label="Planned purchase"
                value={simForm.planned_purchase_amount}
                onChange={(e) => {
                  setSimForm({ ...simForm, planned_purchase_amount: Number(e.target.value) });
                }}
                className="form-input text-xs"
              />
            </div>

            <div>
              <label className="form-label flex justify-between gap-2">
                <span>Target Savings Accumulation</span>
                <span className="font-bold text-slate-800">
                  {currency.format(simForm.target_goal_amount)}
                </span>
              </label>
              <input
                type="number"
                min="1"
                step="10000"
                aria-label="Target savings"
                value={simForm.target_goal_amount}
                onChange={(e) => {
                  setSimForm({ ...simForm, target_goal_amount: Number(e.target.value) });
                }}
                className="form-input text-xs"
              />
            </div>

            {goals.some((g) => Number(g.target_amount) > Number(g.current_amount)) && (
              <label className="form-label">
                Use the remaining balance of a goal
                <select
                  className="form-input"
                  value=""
                  onChange={(e) => setSimForm({ ...simForm, target_goal_amount: Number(e.target.value) })}
                >
                  <option value="" disabled>
                    Choose a goal
                  </option>
                  {goals
                    .filter((g) => Number(g.target_amount) > Number(g.current_amount))
                    .map((g) => (
                      <option key={g.id} value={(g.target_amount - g.current_amount).toFixed(2)}>
                        {g.title}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>
          <div className="lg:col-span-2 space-y-4 min-w-0">
            {!simResult && (
              <p className="text-sm text-slate-600">
                Use a positive monthly income and target, and a non-negative purchase amount to see the
                projection.
              </p>
            )}
            {simResult && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div className="p-3 bg-white border border-slate-200 rounded-lg">
                    <span className="text-[11px] text-slate-500">Projected Monthly Savings</span>
                    <div className="text-base font-bold text-emerald-600 mt-0.5">
                      {currency.format(simResult.projected_monthly_savings)}
                    </div>
                  </div>
                  <div className="p-3 bg-white border border-slate-200 rounded-lg">
                    <span className="text-[11px] text-slate-500">12-Month Net Accumulation</span>
                    <div className="text-base font-bold text-slate-900 mt-0.5">
                      {currency.format(simResult.projected_net_savings_over_horizon)}
                    </div>
                  </div>
                  <div className="p-3 bg-white border border-slate-200 rounded-lg col-span-2 md:col-span-1">
                    <span className="text-[11px] text-slate-500">Time to Reach Target</span>
                    <div className="text-base font-bold text-indigo-600 mt-0.5">
                      {simResult.months_to_reach_target
                        ? `${simResult.months_to_reach_target} Months`
                        : 'N/A'}
                    </div>
                  </div>
                </div>

                <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-lg text-xs font-medium text-indigo-900 flex items-center gap-2">
                  <CheckCircle2 size={16} className="text-indigo-600 flex-shrink-0" />
                  <span>{simResult.purchase_affordability_verdict}</span>
                </div>
                <p className="text-[10px] text-slate-400">
                  {simResult.income_source === 'user_provided'
                    ? 'Based on the monthly income you entered as an assumption — not verified account data.'
                    : 'Based on the average of your recorded monthly income and expenses.'}
                </p>

                <div className="live-impact" aria-live="polite">
                  <strong>
                    {currency.format(simForm.target_goal_amount)} ·{' '}
                    {simResult.improved === null
                      ? 'No positive savings yet'
                      : simResult.current === null
                        ? 'Reachable in ' + simResult.improved + ' months'
                        : simResult.current === simResult.improved
                          ? 'Same completion month'
                          : simResult.current -
                            simResult.improved +
                            (simResult.current - simResult.improved === 1
                              ? ' month earlier'
                              : ' months earlier')}
                  </strong>
                  <p>
                    Current path {simResult.current ?? '—'} mo · Adjusted path {simResult.improved ?? '—'} mo
                  </p>
                  <p>
                    Monthly spending cut {currency.format(simResult.cut)} (up to recorded expenses) · Extra
                    savings {currency.format(simForm.monthly_savings_addition)}
                  </p>
                  <p>Both paths include the month-one purchase. The chart shows up to 120 months.</p>
                </div>
                <div className="h-48 mt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={simResult.timeline}
                      margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="simFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#2f6f68" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="#2f6f68" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="#e5e8e2" />
                      <XAxis
                        dataKey="month"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 10, fill: '#8a928b' }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 10, fill: '#8a928b' }}
                        tickFormatter={(v) => `₹${compactCurrency.format(v)}`}
                      />
                      <Tooltip formatter={(v) => currency.format(v)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <ReferenceLine
                        y={Number(simForm.target_goal_amount)}
                        stroke="#728478"
                        strokeDasharray="4 3"
                      />
                      <Area
                        type="linear"
                        name="Current path"
                        dataKey="current"
                        stroke="#c65230"
                        fill="none"
                        strokeWidth={2}
                      />
                      {['current', 'improved'].map((key, i) => {
                        const month = simResult[key];
                        if (!month || !simResult.timeline[month]) return null;
                        return (
                          <ReferenceDot
                            key={key + month}
                            x={month}
                            y={simResult.timeline[month][i ? 'adjusted' : 'current']}
                            className="milestone"
                            r={5}
                            fill={i ? '#2f6f68' : '#c65230'}
                            stroke="white"
                            isFront
                          />
                        );
                      })}
                      <Area
                        type="linear"
                        name="Adjusted path"
                        dataKey="adjusted"
                        stroke="#2f6f68"
                        strokeWidth={2}
                        fill="url(#simFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ADD GOAL MODAL */}
      {showAddGoal && (
        <Modal title="Savings goal" onClose={() => setShowAddGoal(false)}>
          <form className="modal-card" onSubmit={handleCreateGoal}>
            <div className="modal-header">
              <h2>{editId !== null ? 'Edit Savings Goal' : 'New Savings Goal'}</h2>
              <button
                type="button"
                onClick={() => setShowAddGoal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={20} />
              </button>
            </div>
            <div className="form-grid">
              <div className="form-full">
                <label className="form-label">Goal Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 6-Month Emergency Cushion, Europe Trip"
                  aria-label="Goal title"
                  value={newGoal.title}
                  onChange={(e) => setNewGoal({ ...newGoal, title: e.target.value })}
                  className="form-input text-xs"
                />
              </div>
              <div>
                <label className="form-label">Target Amount (₹)</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  placeholder="e.g. 150000"
                  aria-label="Target amount"
                  value={newGoal.target_amount}
                  onChange={(e) => setNewGoal({ ...newGoal, target_amount: e.target.value })}
                  className="form-input text-xs"
                />
              </div>
              <div>
                <label className="form-label">Current Saved Amount (₹)</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0.00"
                  step="0.01"
                  aria-label="Current saved amount"
                  value={newGoal.current_amount}
                  onChange={(e) => setNewGoal({ ...newGoal, current_amount: e.target.value })}
                  className="form-input text-xs"
                />
              </div>
              <div>
                <label className="form-label">Category</label>
                <select
                  aria-label="Category"
                  value={newGoal.category}
                  onChange={(e) => setNewGoal({ ...newGoal, category: e.target.value })}
                  className="form-input text-xs"
                >
                  <option value="Emergency Fund">Emergency Fund</option>
                  <option value="Travel">Travel & Vacation</option>
                  <option value="Vehicle">Vehicle Purchase</option>
                  <option value="Gadgets">Tech & Gadgets</option>
                  <option value="General">General Wealth</option>
                </select>
              </div>
              <div>
                <label className="form-label">Target Completion Date</label>
                <input
                  type="date"
                  aria-label="Target date"
                  value={newGoal.target_date}
                  onChange={(e) => setNewGoal({ ...newGoal, target_date: e.target.value })}
                  className="form-input text-xs"
                />
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => setShowAddGoal(false)}
                className="secondary-button text-xs"
              >
                Cancel
              </button>
              <button type="submit" className="primary-button text-xs">
                {editId !== null ? 'Save changes' : 'Save Goal'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
