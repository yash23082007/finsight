import { Link } from 'react-router-dom';
import React, { useEffect, useState } from 'react';
import { Shield, Download, LogOut, Trash2 } from 'lucide-react';
import api, { formatApiError } from '../api';
import { useToast } from './Toast';

export default function SettingsView({ user, rules, onLogout }) {
  const toast = useToast();
  const [adminMetrics, setAdminMetrics] = useState(null);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMessage, setPwMessage] = useState('');
  const [pwError, setPwError] = useState('');
  const [deletedTx, setDeletedTx] = useState([]);

  useEffect(() => {
    api.get('/transactions/deleted')
      .then((res) => setDeletedTx(res.data || []))
      .catch(() => { setDeletedTx([]); toast.error('Could not load recently deleted transactions.'); });
  }, []);

  const handleRestore = async (id) => {
    try {
      await api.post(`/transactions/${id}/restore`);
      setDeletedTx((prev) => prev.filter((tx) => tx.id !== id));
    } catch (err) {
      toast.error(formatApiError(err, 'Could not restore transaction'));
    }
  };

  useEffect(() => {
    if (user?.role !== 'admin') return;
    api.get('/monetization/admin/metrics')
      .then((res) => setAdminMetrics(res.data))
      .catch(() => setAdminMetrics(null));
  }, [user?.role]);

  const handleDeleteAccount = async () => {
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api.delete('/auth/me', { data: { password: deletePassword } });
      rules.clear();
      window.location.reload();
    } catch (err) {
      setDeleteError(formatApiError(err, 'Could not delete account. Check your password and try again.'));
      setDeleteBusy(false);
    }
  };

  const handleChangePassword = async () => {
    setPwBusy(true);
    setPwMessage('');
    setPwError('');
    try {
      const res = await api.post('/auth/change-password', {
        current_password: pwCurrent,
        new_password: pwNew,
      });
      setPwMessage(res.data?.message || 'Password updated. Please sign in again.');
      setPwCurrent('');
      setPwNew('');
      toast.success("Password updated. Sign in again.");
      await onLogout();
    } catch (err) {
      setPwError(formatApiError(err, 'Could not change password. Check your current password and try again.'));
    } finally {
      setPwBusy(false);
    }
  };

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
      toast.error(formatApiError(err, 'Could not export CSV'));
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
            <label className="form-label text-slate-500">Full name (read-only)</label>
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
            <label className="form-label text-slate-500">Reporting currency (read-only)</label>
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

      <div className="panel">
        <div className="panel-heading">
          <div>
            <h2>Privacy &amp; Your Data</h2>
            <p>What FinSight stores and how to take it with you</p>
          </div>
        </div>
        <div className="space-y-3 text-xs text-slate-600 max-w-2xl">
          <p>
            FinSight stores your account details and the transactions, budgets, goals, and alerts you create.
            Statement files you import are parsed to extract transaction rows; you review a preview before anything is saved.
            We never ask for bank passwords, PINs, or OTPs, and we do not sell your data.
          </p>
          <p>
            <strong>Export first:</strong> use &quot;Export Backup (CSV)&quot; above to download your transaction history
            before deleting your account or closing the service.
          </p>
          <p className="flex flex-wrap gap-4">
            <Link to="/privacy" className="text-button">Privacy Policy</Link>
            <Link to="/terms" className="text-button">Terms of Service</Link>
            <Link to="/support" className="text-button">Support &amp; Help</Link>
          </p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-heading">
          <div>
            <h2>Change password</h2>
            <p>Changing your password signs out every device, including this one.</p>
          </div>
        </div>
        <div className="space-y-3 max-w-md text-xs password-fields">
          <input aria-label="Current password"
            type="password"
            autoComplete="current-password"
            placeholder="Current password"
            value={pwCurrent}
            onChange={(event) => setPwCurrent(event.target.value)}
            className="form-input"
          />
          <input aria-label="New password"
            type="password"
            autoComplete="new-password"
            placeholder="New password (min 10 chars, upper, lower, number)"
            value={pwNew}
            onChange={(event) => setPwNew(event.target.value)}
            className="form-input"
          />
          {pwMessage && <p className="form-success text-xs" role="status">{pwMessage}</p>}
          {pwError && <p className="form-error text-xs" role="alert">{pwError}</p>}
          <button
            onClick={handleChangePassword}
            disabled={pwBusy || !pwCurrent || pwNew.length < 10}
            className="secondary-button text-xs"
          >
            {pwBusy ? 'Updating...' : 'Update password'}
          </button>
        </div>
      </div>

      {deletedTx.length > 0 && (
        <div className="panel">
          <div className="panel-heading">
            <div>
              <h2>Recently deleted</h2>
              <p>Transactions you deleted can be restored here.</p>
            </div>
          </div>
          <div className="space-y-2 text-xs">
            {deletedTx.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between gap-3 p-2 bg-slate-50 rounded-lg">
                <span className="truncate">
                  <strong>{tx.description || 'Transaction'}</strong> — ₹{Number(tx.amount || 0).toLocaleString('en-IN')} · {tx.date || ''}
                </span>
                <button onClick={() => handleRestore(tx.id)} className="text-button whitespace-nowrap">Restore</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel border-red-200">
        <div className="panel-heading">
          <div>
            <h2 className="text-red-700">Delete account</h2>
            <p>Permanently removes your profile and all financial records. This cannot be undone.</p>
          </div>
        </div>
        {!showDelete ? (
          <button onClick={() => setShowDelete(true)} className="danger-button text-xs">
            <Trash2 size={14} /> Delete my account
          </button>
        ) : (
          <div className="space-y-3 max-w-md">
            <p className="text-xs text-slate-600">
              Enter your password to confirm. All transactions, budgets, goals, alerts, and billing records
              associated with <strong>{user.email}</strong> will be permanently deleted.
            </p>
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Account password"
              value={deletePassword}
              onChange={(event) => setDeletePassword(event.target.value)}
              className="form-input text-xs"
            />
            {deleteError && <p className="form-error text-xs" role="alert">{deleteError}</p>}
            <div className="flex gap-3">
              <button
                onClick={handleDeleteAccount}
                disabled={deleteBusy || !deletePassword}
                className="danger-button text-xs"
              >
                {deleteBusy ? 'Deleting...' : 'Permanently delete everything'}
              </button>
              <button onClick={() => { setShowDelete(false); setDeletePassword(''); setDeleteError(''); }} className="secondary-button text-xs">
                Cancel
              </button>
            </div>
          </div>
        )}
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
