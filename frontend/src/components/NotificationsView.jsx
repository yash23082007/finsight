import React, { useEffect, useState } from 'react';
import { AlertTriangle, Info, Check } from 'lucide-react';
import api, { formatApiError } from '../api';

export default function NotificationsView() {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAlerts = () => {
    setLoading(true);
    setError('');
    api.get('/alerts')
      .then((res) => setAlerts(res.data))
      .catch((err) => setError(formatApiError(err, 'Could not load notifications.')))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadAlerts();
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await api.post(`/alerts/${id}/read`);
      setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, is_read: true } : a)));
    } catch (err) {
      setError(formatApiError(err, 'Could not mark this notification as read.'));
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Notifications & Smart Alerts</h2>
          <p className="text-xs text-slate-500 mt-1">
            In-app budget alerts are evaluated when this page loads. Email and scheduled alerts are not enabled.
          </p>
        </div>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="panel p-0 overflow-hidden">
        <div className="divide-y divide-slate-100">
          {alerts.map((a) => {
            const isWarning = a.severity === 'warning' || a.severity === 'critical';
            return (
              <div
                key={a.id}
                className={`p-4 flex items-start justify-between gap-4 transition ${
                  a.is_read ? 'bg-white opacity-70' : 'bg-slate-50/60'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-8 h-8 rounded-lg grid place-items-center flex-shrink-0 mt-0.5 ${
                      isWarning ? 'bg-rose-100 text-rose-600' : 'bg-indigo-100 text-indigo-600'
                    }`}
                  >
                    {isWarning ? <AlertTriangle size={16} /> : <Info size={16} />}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs font-bold text-slate-900">{a.title}</h4>
                      {!a.is_read && <span className="badge warning text-[9px]">Unread</span>}
                      <span className="badge category text-[9px] uppercase">{a.alert_type}</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{a.message}</p>
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      {a.created_at ? a.created_at.replace('T', ' ').slice(0, 16) : 'Recently'}
                    </span>
                  </div>
                </div>

                {!a.is_read && (
                  <button
                    onClick={() => handleMarkRead(a.id)}
                    className="secondary-button text-[11px] py-1 px-2.5 flex-shrink-0"
                    title="Mark as read"
                  >
                    <Check size={12} /> Mark Read
                  </button>
                )}
              </div>
            );
          })}

          {loading && (
            <div className="py-8 text-center text-xs text-slate-500" role="status">Loading notifications...</div>
          )}
          {alerts.length === 0 && !loading && !error && (
            <div className="py-12 text-center text-xs text-slate-400">
              No alerts are available right now. This does not indicate that every financial indicator is on track.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
