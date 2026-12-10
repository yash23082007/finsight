import React, { useEffect, useState } from 'react';
import { Shield, Download, LogOut } from 'lucide-react';
import api, { formatApiError } from '../api';

export default function SettingsView({ user, onLogout }) {
  const [adminMetrics, setAdminMetrics] = useState(null);
  const [showAdminPanel, setShowAdminPanel] = useState(false);

  useEffect(() => {
    if (user?.role !== 'admin') return;
    api.get('/monetization/admin/metrics')
      .then((res) => setAdminMetrics(res.data))
      .catch(() => setAdminMetrics(null));
  }, [user?.role]);

  const handleExportCsv = async () => {
    try {
      const res = await api.get('/export/csv', { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'finsight-backup.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(formatApiError(err, 'Could not export CSV'));
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="panel">
        <div className="panel-heading">
          <div>
            <h2>Workspace & Profile Settings</h2>
            <p>Manage your account credentials and personal preferences</p>
          </div>
        </div>

        <div className="space-y-4 max-w-md text-xs">
          <div>
            <label className="form-label text-slate-500">Full Name</label>
            <div className="font-bold text-slate-900 text-sm">{user.name}</div>
          </div>
          <div>
            <label className="form-label text-slate-500">Email Address</label>
            <div className="font-semibold text-slate-700">{user.email}</div>
          </div>
          <div>
            <label className="form-label text-slate-500">Current Plan</label>
            <span className="badge category font-bold uppercase">{user.tier || 'Free'}</span>
          </div>
          <div>
            <label className="form-label text-slate-500">Primary Reporting Currency</label>
            <span className="badge category font-bold">INR (₹)</span>
          </div>

          <div className="pt-4 flex flex-wrap gap-3">
            <button onClick={handleExportCsv} className="secondary-button text-xs">
              <Download size={14} /> Export Backup (CSV)
            </button>
            <button onClick={onLogout} className="danger-button text-xs">
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </div>
      </div>

      {/* ADMIN REVENUE & UNIT ECONOMICS TOGGLE */}
      {user?.role === 'admin' && <div className="panel border-slate-300">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Shield size={16} className="text-indigo-600" />
              SaaS Administration
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Account and usage totals. Revenue metrics remain unavailable until verified billing is implemented.
            </p>
          </div>
          <button
            onClick={() => setShowAdminPanel(!showAdminPanel)}
            className="secondary-button text-xs"
          >
            {showAdminPanel ? 'Hide Dashboard' : 'View Admin Metrics'}
          </button>
        </div>

        {showAdminPanel && adminMetrics && (
          <div className="mt-6 pt-6 border-t border-slate-100 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-xs">
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-500 block">Total Registered Users</span>
                <strong className="text-sm text-slate-900 block mt-1">{adminMetrics.total_users}</strong>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-500 block">Active Paid Subscribers</span>
                <strong className="text-sm text-slate-900 block mt-1">{adminMetrics.paid_subscribers}</strong>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-500 block">Total Transactions Ingested</span>
                <strong className="text-sm text-slate-900 block mt-1">
                  {adminMetrics.total_transactions_managed}
                </strong>
              </div>
            </div>
            <p className="text-xs text-slate-500" role="status">{adminMetrics.revenue_metrics_message}</p>
          </div>
        )}
      </div>}
    </div>
  );
}
