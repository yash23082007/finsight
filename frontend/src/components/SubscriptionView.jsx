import React, { useEffect, useState } from 'react';
import { Check, CreditCard } from 'lucide-react';
import api from '../api';

const PLANS_DATA = [
  {
    code: 'free',
    name: 'Free Plan',
    price_monthly: 0,
    price_annual: 0,
    tagline: 'Core personal finance tracking',
    features: [
      'Manual transaction logging',
      'Basic monthly dashboard & charts',
      'Standard category budgets',
      'CSV file import (up to 4MB)',
      '30-day historical window',
    ],
    highlight: false,
  },
  {
    code: 'pro',
    name: 'FinSight Pro',
    price_monthly: 99,
    price_annual: 799,
    tagline: 'For professionals wanting AI intelligence',
    features: [
      'Everything in Free',
      'AI Financial Co-Pilot with Tool Calling',
      'Statistical & ML Spending Anomaly Detection',
      'Cash-Flow Forecasting with Confidence Bounds',
      'PDF, Excel & Indian Bank Statement Parsing',
      'UPI & Merchant Normalization Pipeline',
      'What-If Scenario Simulator & Goal Projections',
      'One-click Import Batch Rollback',
    ],
    highlight: true,
  },
  {
    code: 'family',
    name: 'FinSight Family',
    price_monthly: 149,
    price_annual: 1299,
    tagline: 'For households managing joint finances',
    features: [
      'Everything in Pro',
      'Up to 5 Household Member Accounts',
      'Shared Household Budgets & Emergency Funds',
      'Private Member Transaction Controls',
      'Combined Net Worth Analytics',
      'Priority Support & Automated Backups',
    ],
    highlight: false,
  },
];

export default function SubscriptionView({ user }) {
  const [billingCycle, setBillingCycle] = useState('monthly');
  const [currentSub, setCurrentSub] = useState(null);
  const [loading, setLoading] = useState(true);
  const [subscriptionError, setSubscriptionError] = useState('');

  const loadSub = () => {
    setLoading(true);
    setSubscriptionError('');
    api.get('/monetization/subscription')
      .then((res) => setCurrentSub(res.data))
      .catch(() => {
        setCurrentSub(null);
        setSubscriptionError('Could not load your current plan. Please retry later.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadSub();
  }, []);

  const currentPlan = currentSub?.plan_code;

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="text-center space-y-2">
        <span className="badge category text-xs uppercase tracking-wider font-bold">
          SaaS Plans & Pricing
        </span>
        <h2 className="text-3xl font-extrabold text-slate-900 tracking-tight">
          Transparent, Fair Pricing for Everyone
        </h2>
        <p className="text-xs text-slate-500 max-w-lg mx-auto">
          Plan prices and features are previews. Secure Razorpay checkout is not yet available, so paid plans cannot currently be purchased or activated.
        </p>

        {/* Billing cycle toggle */}
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200 mt-4">
          <button
            onClick={() => setBillingCycle('monthly')}
            className={`text-xs font-semibold py-1.5 px-4 rounded-lg transition ${
              billingCycle === 'monthly' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Monthly Billing
          </button>
          <button
            onClick={() => setBillingCycle('annual')}
            className={`text-xs font-semibold py-1.5 px-4 rounded-lg transition flex items-center gap-1.5 ${
              billingCycle === 'annual' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Annual Billing <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.5 rounded">Save 33%</span>
          </button>
        </div>
      </div>

      {subscriptionError && <p className="text-center text-xs text-red-600" role="alert">{subscriptionError}</p>}

      {/* Pricing Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {PLANS_DATA.map((plan) => {
          const isCurrent = currentPlan?.toLowerCase() === plan.code.toLowerCase();
          const price = billingCycle === 'annual' ? plan.price_annual : plan.price_monthly;

          return (
            <div
              key={plan.code}
              className={`panel flex flex-col justify-between transition-all duration-200 relative ${
                plan.highlight
                  ? 'border-indigo-500 shadow-xl shadow-indigo-500/5 ring-2 ring-indigo-500/20'
                  : 'border-slate-200'
              }`}
            >
              {plan.highlight && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 py-0.5 px-3 bg-indigo-600 text-white text-[10px] font-bold rounded-full uppercase tracking-wider">
                  Most Popular
                </div>
              )}

              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900">{plan.name}</h3>
                  {isCurrent && (
                    <span className="badge category text-[10px] text-emerald-700 bg-emerald-100 font-bold">
                      Active Plan
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">{plan.tagline}</p>

                <div className="mt-4 mb-6">
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold text-slate-900">
                      ₹{price}
                    </span>
                    <span className="text-xs text-slate-500">
                      /{billingCycle === 'annual' ? 'year' : 'month'}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5 pt-4 border-t border-slate-100">
                  <span className="text-[11px] font-bold text-slate-700 block uppercase tracking-wide">
                    Included Features:
                  </span>
                  {plan.features.map((feat, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs text-slate-600">
                      <Check size={14} className="text-emerald-500 flex-shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-6 mt-6 border-t border-slate-100">
                <button
                  disabled
                  className={`w-full py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
                    isCurrent
                      ? 'bg-slate-100 text-slate-400 cursor-default'
                      : 'bg-slate-100 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <CreditCard size={14} />
                  {loading ? 'Loading plan...' : isCurrent ? 'Current Plan' : 'Checkout unavailable'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
