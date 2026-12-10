import React, { useEffect, useState } from 'react';
import api, { formatApiError } from '../api';

export default function SubscriptionView() {
  const [subscription, setSubscription] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/monetization/subscription')
      .then((response) => setSubscription(response.data))
      .catch((requestError) => setError(formatApiError(requestError, 'Could not load subscription status.')))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Subscription</h2>
        <p className="text-xs text-slate-500 mt-1">
          Review the plan status returned by FinSight. Paid checkout is not enabled.
        </p>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {loading && <p className="text-sm text-slate-500" role="status">Loading subscription status...</p>}

      {!loading && subscription && (
        <section className="panel space-y-4" aria-label="Current subscription">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">Current plan</p>
              <h3 className="text-lg font-bold text-slate-900 capitalize">{subscription.plan_code}</h3>
            </div>
            <span className="badge category capitalize">{subscription.status}</span>
          </div>
          <p className="text-xs text-slate-600">
            Manual transactions, budgets, statement imports, and data export are available on the current app.
            Paid features and family accounts are not available yet.
          </p>
          <p className="text-xs text-slate-500" role="status">
            Razorpay checkout, subscription billing, and paid report purchases are disabled. No payment or purchase is simulated.
          </p>
        </section>
      )}
    </div>
  );
}
