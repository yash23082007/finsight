import React, { useEffect, useState } from 'react';
import { AlertTriangle, Info, Check } from 'lucide-react';
import api, { formatApiError } from '../api';

export default function NotificationsView() {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [prefs, setPrefs] = useState(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsSaved, setPrefsSaved] = useState(false);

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
    api.get('/alerts/preferences')
      .then((res) => setPrefs(res.data))
      .catch(() => setPrefs(null));
  }, []);

  const handleSavePrefs = async () => {
    if (!prefs) return;
    setSavingPrefs(true);
    setPrefsSaved(false);
    try {
      const res = await api.put('/alerts/preferences', {
        alerts_enabled: prefs.alerts_enabled,
        budget_threshold_pct: Number(prefs.budget_threshold_pct),
        frequency: prefs.frequency,
      });
      setPrefs(res.data);
      setPrefsSaved(true);
      loadAlerts();
    } catch (err) {
      setError(formatApiError(err, 'Could not save alert preferences.'));
    } finally {
      setSavingPrefs(false);
    }
  };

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

      {prefs && (
        <div className="panel p-4">
          <h3 className="text-sm font-bold text-slate-900">Alert preferences</h3>
          <p className="text-[11px] text-slate-500 mt-1">
            Budget alerts are evaluated in-app when you open this page. No email or marketing messages are sent.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={prefs.alerts_enabled}
                onChange={(e) => setPrefs({ ...prefs, alerts_enabled: e.target.checked })}
              />
              Enable budget alerts
            </label>
            <label className="text-xs text-slate-700">
              <span className="block mb-1">Alert when budget reaches</span>
              <select
                value={prefs.budget_threshold_pct}
                onChange={(e) => setPrefs({ ...prefs, budget_threshold_pct: Number(e.target.value) })}
                className="form-input text-xs"
                disabled={!prefs.alerts_enabled}
              >
                {[50, 60, 70, 75, 80, 85, 90, 95, 100].map((pct) => (
                  <option key={pct} value={pct}>{pct}%</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-700">
              <span className="block mb-1">Repeat frequency</span>
              <select
                value={prefs.frequency}
                onChange={(e) => setPrefs({ ...prefs, frequency: e.target.value })}
                className="form-input text-xs"
                disabled={!prefs.alerts_enabled}
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </label>
          </div>
          <div className="flex items-center gap-3 mt-4">
            <button onClick={handleSavePrefs} disabled={savingPrefs} className="primary-button text-xs">
              {savingPrefs ? 'Saving...' : 'Save preferences'}
            </button>
            {prefsSaved && <span className="text-[11px] text-emerald-600">Saved.</span>}
          </div>
        </div>
      )}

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
