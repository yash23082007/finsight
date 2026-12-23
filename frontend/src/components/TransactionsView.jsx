import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
  FileSpreadsheet,
  CheckCircle,
  AlertTriangle,
  Scissors,
} from 'lucide-react';
import api, { formatApiError } from '../api';
import { useToast } from './Toast';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const todayInputDate = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
};

export default function TransactionsView({ onRefresh }) {
  const toast = useToast();
  const [transactions, setTransactions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('All');
  const [nextCursor, setNextCursor] = useState(null);
  const [cursorStack, setCursorStack] = useState([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingTx, setEditingTx] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [lastDeleted, setLastDeleted] = useState(null);
  const undoTimer = useRef(null);
  const [splitTx, setSplitTx] = useState(null);
  const [splitParts, setSplitParts] = useState([]);
  const [savingSplit, setSavingSplit] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showBatchesModal, setShowBatchesModal] = useState(false);
  const [batches, setBatches] = useState([]);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => { resetLedger(); }, [debouncedSearch, typeFilter, categoryFilter, dateFilter]);

  // Import flow state
  const [uploadFile, setUploadFile] = useState(null);
  const [importPreview, setImportPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSuccess, setImportSuccess] = useState('');

  // Add transaction form state
  const [newTx, setNewTx] = useState({
    date: todayInputDate(),
    description: '',
    amount: '',
    type: 'Expense',
    category: 'Other',
    merchant: '',
    payment_method: 'UPI',
    notes: '',
  });

  const ledgerQuery = (cursor) => {
    const now = new Date();
    const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let startDate = null;
    if (dateFilter === '30 days') { const d = new Date(now); d.setDate(d.getDate() - 29); startDate = isoDay(d); }
    if (dateFilter === '90 days') { const d = new Date(now); d.setDate(d.getDate() - 89); startDate = isoDay(d); }
    if (dateFilter === 'This year') startDate = `${now.getFullYear()}-01-01`;
    return {
      cursor: cursor || null,
      limit: PAGE_SIZE,
      search: debouncedSearch,
      type: typeFilter === 'All' ? null : typeFilter,
      category: categoryFilter === 'All' ? null : categoryFilter,
      start_date: startDate,
      include_categories: true,
    };
  };

  const fetchPage = (cursor, stack, index) => {
    setLoading(true);
    setError('');
    api.post('/ledger/search', ledgerQuery(cursor))
      .then((res) => {
        const data = res.data || {};
        setTransactions(data.items || []);
        if (Array.isArray(data.categories)) setCategories(data.categories.filter(Boolean).sort());
        setNextCursor(data.next_cursor || null);
        setCursorStack(stack);
        setPageIndex(index);
        setSelectedIds(new Set());
      })
      .catch((err) => setError(formatApiError(err, 'Failed to load transactions')))
      .finally(() => setLoading(false));
  };

  const resetLedger = () => {
    setCursorStack([]);
    setPageIndex(0);
    setNextCursor(null);
    fetchPage(null, [], 0);
  };

  const loadData = resetLedger;

  const goNext = () => {
    if (!nextCursor) return;
    fetchPage(nextCursor, [...cursorStack, nextCursor], pageIndex + 1);
  };

  const goPrev = () => {
    if (pageIndex === 0) return;
    const prevCursor = pageIndex === 1 ? null : cursorStack[pageIndex - 1];
    fetchPage(prevCursor, cursorStack.slice(0, -1), pageIndex - 1);
  };

  const loadBatches = () => {
    api.get('/import/batches')
      .then((res) => setBatches(res.data))
      .catch(() => setBatches([]));
  };

  useEffect(() => {
    loadBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post('/transactions', {
        ...newTx,
        amount: Number(newTx.amount),
      });
      setShowAddModal(false);
      setNewTx({
        date: todayInputDate(),
        description: '',
        amount: '',
        type: 'Expense',
        category: 'Other',
        merchant: '',
        payment_method: 'UPI',
        notes: '',
      });
      loadData();
      if (onRefresh) onRefresh();
    } catch (err) {
      toast.error(formatApiError(err, 'Could not save transaction'));
    }
  };

  const openEdit = (tx) => {
    setEditingTx(tx);
    setEditForm({
      date: tx.date,
      description: tx.description || '',
      amount: String(tx.amount),
      type: tx.type || 'Expense',
      category: tx.category || 'Other',
      merchant: tx.merchant || '',
      payment_method: tx.payment_method || 'Other',
      notes: tx.notes || '',
    });
  };

  const closeEdit = () => {
    setEditingTx(null);
    setEditForm(null);
  };

  const PAGE_SIZE = 50;

  const toggleSelected = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allPageSelected = transactions.length > 0 && transactions.every((tx) => selectedIds.has(tx.id));
  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) transactions.forEach((tx) => next.delete(tx.id));
      else transactions.forEach((tx) => next.add(tx.id));
      return next;
    });
  };

  const handleBulkCategory = async () => {
    if (!bulkCategory.trim() || selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      await api.patch('/ledger/category', { ids: Array.from(selectedIds), category: bulkCategory.trim() });
      toast.success(`Updated category for ${selectedIds.size} transaction${selectedIds.size === 1 ? '' : 's'}`);
      setBulkCategory('');
      resetLedger();
      if (onRefresh) onRefresh();
    } catch (err) {
      toast.error(formatApiError(err, 'Could not update categories'));
    } finally {
      setBulkBusy(false);
    }
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editingTx) return;
    const original = editingTx;
    setSavingEdit(true);
    try {
      await api.put(`/transactions/${editingTx.id}`, {
        ...editForm,
        amount: Number(editForm.amount),
      });
      closeEdit();
      loadData();
      if (onRefresh) onRefresh();
      toast.success('Transaction updated', {
        label: 'Undo',
        onClick: () => undoEdit(original),
      });
    } catch (err) {
      toast.error(formatApiError(err, 'Could not update transaction'));
    } finally {
      setSavingEdit(false);
    }
  };

  const undoEdit = async (original) => {
    try {
      await api.put(`/transactions/${original.id}`, {
        date: original.date,
        description: original.description || '',
        amount: Number(original.amount),
        type: original.type || 'Expense',
        category: original.category || 'Other',
        merchant: original.merchant || '',
        payment_method: original.payment_method || 'Other',
        notes: original.notes || '',
      });
      loadData();
      if (onRefresh) onRefresh();
    } catch (err) {
      toast.error(formatApiError(err, 'Could not undo the edit'));
    }
  };

  const handleDelete = async (id) => {
    const tx = transactions.find((item) => item.id === id);
    if (!window.confirm('Are you sure you want to delete this transaction?')) return;
    try {
      await api.delete(`/transactions/${id}`);
      setLastDeleted({ id, label: tx ? `${tx.description || 'Transaction'} — ₹${Number(tx.amount).toLocaleString('en-IN')}` : id });
      clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setLastDeleted(null), 15000);
      loadData();
      if (onRefresh) onRefresh();
    } catch (err) {
      toast.error(formatApiError(err, 'Could not delete transaction'));
    }
  };

  const openSplit = (tx) => {
    setSplitTx(tx);
    setSplitParts([
      { category: tx.category || '', amount: '', notes: '' },
      { category: '', amount: '', notes: '' },
    ]);
  };

  const splitTotal = splitParts.reduce((sum, part) => sum + (Number(part.amount) || 0), 0);
  const splitTarget = splitTx ? Number(splitTx.amount) : 0;

  const handleSplit = async (e) => {
    e.preventDefault();
    if (!splitTx) return;
    const original = splitTx;
    setSavingSplit(true);
    try {
      const res = await api.post(`/transactions/${splitTx.id}/split`, {
        parts: splitParts
          .filter((part) => part.category.trim() && Number(part.amount) > 0)
          .map((part) => ({ category: part.category.trim(), amount: Number(part.amount), notes: part.notes || null })),
      });
      const partIds = (res.data || []).map((part) => part.id).filter(Boolean);
      setSplitTx(null);
      setSplitParts([]);
      loadData();
      if (onRefresh) onRefresh();
      toast.success('Transaction split', {
        label: 'Undo',
        onClick: () => undoSplit(original.id, partIds),
      });
    } catch (err) {
      toast.error(formatApiError(err, 'Could not split transaction'));
    } finally {
      setSavingSplit(false);
    }
  };

  const undoSplit = async (originalId, partIds) => {
    try {
      await api.post(`/transactions/${originalId}/restore`);
      for (const partId of partIds) {
        await api.delete(`/transactions/${partId}`).catch(() => {});
      }
      loadData();
      if (onRefresh) onRefresh();
    } catch (err) {
      toast.error(formatApiError(err, 'Could not undo the split — the original may already be restored'));
    }
  };

  const handleUndoDelete = async () => {
    if (!lastDeleted) return;
    try {
      await api.post(`/transactions/${lastDeleted.id}/restore`);
      setLastDeleted(null);
      loadData();
      if (onRefresh) onRefresh();
    } catch (err) {
      toast.error(formatApiError(err, 'Could not restore transaction'));
    }
  };

  const handleFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadFile(file);
    setPreviewing(true);
    setImportPreview(null);
    setImportSuccess('');

    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await api.post('/import/preview', formData);
      setImportPreview(res.data);
    } catch (err) {
      toast.error(formatApiError(err, 'Could not parse statement'));
      setUploadFile(null);
    } finally {
      setPreviewing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!uploadFile) return;
    setImporting(true);
    const formData = new FormData();
    formData.append('file', uploadFile);
    formData.append('confirm', 'true');

    try {
      const res = await api.post('/import', formData);
      setImportSuccess(
        `Successfully imported ${res.data.imported} transactions! (${res.data.report?.duplicates_skipped || 0} duplicates skipped)`
      );
      setImportPreview(null);
      setUploadFile(null);
      loadData();
      loadBatches();
      if (onRefresh) onRefresh();
    } catch (err) {
      toast.error(formatApiError(err, 'Import failed'));
    } finally {
      setImporting(false);
    }
  };

  const handleRollbackBatch = async (batchId) => {
    if (!window.confirm('Roll back this import batch? All imported rows from this file will be removed.')) return;
    try {
      const res = await api.post(`/import/batches/${batchId}/rollback`);
      toast.success(res.data.message);
      loadData();
      loadBatches();
      if (onRefresh) onRefresh();
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to rollback batch'));
    }
  };

  const handleDownloadSample = async () => {
    try {
      const res = await api.get('/import/sample.csv', { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'finsight-sample-statement.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(formatApiError(err, 'Could not download sample file'));
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await api.get('/export/csv', { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'finsight-transactions.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(formatApiError(err, 'Could not export CSV'));
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="flex items-center gap-2 bg-white px-3 py-2 border border-slate-200 rounded-lg w-72">
            <Search size={16} className="text-slate-400" />
            <input
              type="text"
              placeholder="Search description, merchant..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full text-xs outline-none bg-transparent"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="text-xs py-2 px-3 bg-white border border-slate-200 rounded-lg text-slate-700 outline-none"
          >
            <option value="All">All Types</option>
            <option value="Expense">Expenses Only</option>
            <option value="Income">Income Only</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="text-xs py-2 px-3 bg-white border border-slate-200 rounded-lg text-slate-700 outline-none max-w-[160px]"
          >
            <option value="All">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="text-xs py-2 px-3 bg-white border border-slate-200 rounded-lg text-slate-700 outline-none"
            aria-label="Filter transactions by date"
          >
            <option value="All">All Dates</option>
            <option value="30 days">Last 30 Days</option>
            <option value="90 days">Last 90 Days</option>
            <option value="This year">This Year</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowBatchesModal(true)}
            className="secondary-button text-xs"
            title="Import History & Rollback"
          >
            <RotateCcw size={14} /> Batches ({batches.length})
          </button>
          <button onClick={handleExportCsv} className="secondary-button text-xs" title="Export CSV">
            <Download size={14} /> Export
          </button>
          <button onClick={() => setShowImportModal(true)} className="secondary-button text-xs">
            <Upload size={14} /> Import Statement
          </button>
          <button onClick={() => setShowAddModal(true)} className="primary-button text-xs">
            <Plus size={14} /> Add Transaction
          </button>
        </div>
      </div>

      {importSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle size={15} /> {importSuccess}
          </span>
          <button onClick={() => setImportSuccess('')} className="text-emerald-700 font-bold">
            &times;
          </button>
        </div>
      )}
      {lastDeleted && (
        <div className="p-3 bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs flex items-center justify-between">
          <span>Deleted: <strong>{lastDeleted.label}</strong>. You can restore it from Settings → recently deleted, or undo now.</span>
          <span className="flex items-center gap-3">
            <button onClick={handleUndoDelete} className="text-button">Undo</button>
            <button onClick={() => setLastDeleted(null)} className="text-slate-400 font-bold">&times;</button>
          </span>
        </div>
      )}
      {error && (
        <div className="form-error flex items-center justify-between gap-3" role="alert">
          <span>{error}</span>
          <button type="button" className="text-button" onClick={loadData}>Retry</button>
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 p-3 bg-indigo-50 border border-indigo-200 rounded-lg text-xs">
          <span className="font-semibold text-indigo-900">{selectedIds.size} selected</span>
          <select
            value={bulkCategory}
            onChange={(e) => setBulkCategory(e.target.value)}
            className="text-xs py-1.5 px-2 bg-white border border-indigo-200 rounded-md text-slate-700 outline-none"
          >
            <option value="">Set category…</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button
            onClick={handleBulkCategory}
            disabled={!bulkCategory.trim() || bulkBusy}
            className="primary-button text-xs"
          >
            {bulkBusy ? 'Applying…' : 'Apply to selected'}
          </button>
          <button onClick={() => setSelectedIds(new Set())} className="text-slate-500 hover:text-slate-700 font-semibold">
            Clear
          </button>
        </div>
      )}

      {/* Transactions Table Panel */}
      <div className="panel p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th className="w-8">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectPage}
                    aria-label="Select all transactions on this page"
                  />
                </th>
                <th>Date</th>
                <th>Narration & Merchant</th>
                <th>Category</th>
                <th>Method</th>
                <th className="text-right">Amount</th>
                <th className="text-center w-16">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500" role="status">
                    Loading transactions...
                  </td>
                </tr>
              )}
              {transactions.map((tx) => (
                <tr key={tx.id} className={selectedIds.has(tx.id) ? 'bg-indigo-50/50' : ''}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selectedIds.has(tx.id)}
                      onChange={() => toggleSelected(tx.id)}
                      aria-label={`Select transaction ${tx.description || tx.id}`}
                    />
                  </td>
                  <td className="text-xs text-slate-500 whitespace-nowrap">{tx.date}</td>
                  <td>
                    <div className="font-semibold text-slate-900 text-xs">
                      {tx.merchant || tx.description}
                    </div>
                    {tx.merchant && tx.description !== tx.merchant && (
                      <div className="text-[11px] text-slate-400 truncate max-w-xs">{tx.description}</div>
                    )}
                  </td>
                  <td>
                    <span className="badge category">{tx.category || 'Other'}</span>
                    {tx.categorization_confidence != null && tx.categorization_confidence < 0.7 && (
                      <span
                        className="flex items-center gap-0.5 text-[10px] text-amber-600 mt-0.5"
                        title="Auto-categorized with low confidence — use edit to correct"
                      >
                        <AlertTriangle size={10} /> review
                      </span>
                    )}
                  </td>
                  <td>
                    <span className={`badge ${tx.payment_method === 'UPI' ? 'upi' : 'category'}`}>
                      {tx.payment_method || 'Other'}
                    </span>
                  </td>
                  <td
                    className={`text-right font-bold text-xs whitespace-nowrap ${
                      tx.type === 'Income' ? 'text-emerald-600' : 'text-slate-900'
                    }`}
                  >
                    {tx.type === 'Income' ? '+' : '-'} {currency.format(tx.amount)}
                  </td>
                  <td className="text-center whitespace-nowrap">
                    <button
                      onClick={() => openEdit(tx)}
                      className="text-slate-400 hover:text-indigo-600 transition p-1"
                      title="Edit transaction"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      onClick={() => openSplit(tx)}
                      className="text-slate-400 hover:text-violet-600 transition p-1"
                      title="Split transaction"
                    >
                      <Scissors size={15} />
                    </button>
                    <button
                      onClick={() => handleDelete(tx.id)}
                      className="text-slate-400 hover:text-rose-600 transition p-1"
                      title="Delete transaction"
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
              {transactions.length === 0 && !loading && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-xs text-slate-400">
                    No transactions match your search or filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {(transactions.length > 0 || nextCursor || pageIndex > 0) && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 text-xs text-slate-500">
            <span>
              Page {pageIndex + 1} · {transactions.length} transaction{transactions.length === 1 ? '' : 's'} shown
              {nextCursor ? ' · more available' : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                className="secondary-button text-xs"
                disabled={pageIndex === 0 || loading}
                onClick={goPrev}
              >
                Previous
              </button>
              <button
                className="secondary-button text-xs"
                disabled={!nextCursor || loading}
                onClick={goNext}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ADD TRANSACTION MODAL */}
      {splitTx && (
        <div className="modal-backdrop">
          <form className="modal-card" onSubmit={handleSplit}>
            <div className="modal-header">
              <h2>Split Transaction</h2>
              <button type="button" onClick={() => setSplitTx(null)} className="text-slate-400 hover:text-slate-600">
                <X size={20} />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Split <strong>{splitTx.description}</strong> (₹{currency.format(splitTx.amount)}) across categories.
              Parts must add up to the full amount.
            </p>
            <div className="space-y-3">
              {splitParts.map((part, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-5">
                    <label className="form-label">Category</label>
                    <input
                      type="text"
                      required={idx === 0}
                      placeholder="e.g. Groceries"
                      value={part.category}
                      onChange={(e) => setSplitParts(splitParts.map((p, i) => i === idx ? { ...p, category: e.target.value } : p))}
                      className="form-input text-xs"
                    />
                  </div>
                  <div className="col-span-4">
                    <label className="form-label">Amount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required={idx === 0}
                      placeholder="0.00"
                      value={part.amount}
                      onChange={(e) => setSplitParts(splitParts.map((p, i) => i === idx ? { ...p, amount: e.target.value } : p))}
                      className="form-input text-xs"
                    />
                  </div>
                  <div className="col-span-3">
                    {splitParts.length > 2 ? (
                      <button type="button" onClick={() => setSplitParts(splitParts.filter((_, i) => i !== idx))} className="secondary-button text-xs w-full">
                        Remove
                      </button>
                    ) : <span />}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between mt-3">
              <button type="button" onClick={() => setSplitParts([...splitParts, { category: '', amount: '', notes: '' }])} className="text-button text-xs">
                + Add part
              </button>
              <span className={`text-xs font-semibold ${Math.abs(splitTotal - splitTarget) < 0.01 ? 'text-emerald-600' : 'text-rose-600'}`}>
                ₹{splitTotal.toLocaleString('en-IN')} / ₹{splitTarget.toLocaleString('en-IN')}
              </span>
            </div>
            <button
              type="submit"
              disabled={savingSplit || splitParts.filter((p) => p.category.trim() && Number(p.amount) > 0).length < 2 || Math.abs(splitTotal - splitTarget) >= 0.01}
              className="primary-button text-xs w-full mt-4"
            >
              {savingSplit ? 'Splitting...' : 'Apply split'}
            </button>
          </form>
        </div>
      )}

      {showAddModal && (
        <div className="modal-backdrop">
          <form className="modal-card" onSubmit={handleCreate}>
            <div className="modal-header">
              <h2>Add Transaction</h2>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-600">
                <X size={20} />
              </button>
            </div>
            <div className="form-grid">
              <div>
                <label className="form-label">Date</label>
                <input
                  type="date"
                  required
                  value={newTx.date}
                  onChange={(e) => setNewTx({ ...newTx, date: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Type</label>
                <select
                  value={newTx.type}
                  onChange={(e) => setNewTx({ ...newTx, type: e.target.value })}
                  className="form-input"
                >
                  <option value="Expense">Expense</option>
                  <option value="Income">Income</option>
                </select>
              </div>
              <div className="form-full">
                <label className="form-label">Description / Narration</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Swiggy Bangalore, Salary Credit"
                  value={newTx.description}
                  onChange={(e) => setNewTx({ ...newTx, description: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Amount (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={newTx.amount}
                  onChange={(e) => setNewTx({ ...newTx, amount: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Category</label>
                <input
                  type="text"
                  placeholder="e.g. Food & Dining, Shopping"
                  value={newTx.category}
                  onChange={(e) => setNewTx({ ...newTx, category: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Merchant (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Swiggy, Amazon"
                  value={newTx.merchant}
                  onChange={(e) => setNewTx({ ...newTx, merchant: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Payment Method</label>
                <select
                  value={newTx.payment_method}
                  onChange={(e) => setNewTx({ ...newTx, payment_method: e.target.value })}
                  className="form-input"
                >
                  <option value="UPI">UPI</option>
                  <option value="Debit/Credit Card">Debit/Credit Card</option>
                  <option value="Net Banking">Net Banking</option>
                  <option value="Cash">Cash</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" onClick={() => setShowAddModal(false)} className="secondary-button text-xs">
                Cancel
              </button>
              <button type="submit" className="primary-button text-xs">
                Save Transaction
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT TRANSACTION MODAL */}
      {editingTx && editForm && (
        <div className="modal-backdrop">
          <form className="modal-card" onSubmit={handleUpdate}>
            <div className="modal-header">
              <h2>Edit Transaction</h2>
              <button type="button" onClick={closeEdit} className="text-slate-400 hover:text-slate-600">
                <X size={20} />
              </button>
            </div>
            <div className="form-grid">
              <div>
                <label className="form-label">Date</label>
                <input
                  type="date"
                  required
                  value={editForm.date}
                  onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Type</label>
                <select
                  value={editForm.type}
                  onChange={(e) => setEditForm({ ...editForm, type: e.target.value })}
                  className="form-input"
                >
                  <option value="Expense">Expense</option>
                  <option value="Income">Income</option>
                </select>
              </div>
              <div className="form-full">
                <label className="form-label">Description / Narration</label>
                <input
                  type="text"
                  required
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Amount (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={editForm.amount}
                  onChange={(e) => setEditForm({ ...editForm, amount: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Category</label>
                <input
                  type="text"
                  value={editForm.category}
                  onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Merchant (Optional)</label>
                <input
                  type="text"
                  value={editForm.merchant}
                  onChange={(e) => setEditForm({ ...editForm, merchant: e.target.value })}
                  className="form-input"
                />
              </div>
              <div>
                <label className="form-label">Payment Method</label>
                <select
                  value={editForm.payment_method}
                  onChange={(e) => setEditForm({ ...editForm, payment_method: e.target.value })}
                  className="form-input"
                >
                  <option value="UPI">UPI</option>
                  <option value="Debit/Credit Card">Debit/Credit Card</option>
                  <option value="Net Banking">Net Banking</option>
                  <option value="Cash">Cash</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="form-full">
                <label className="form-label">Notes (Optional)</label>
                <input
                  type="text"
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="form-input"
                />
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" onClick={closeEdit} className="secondary-button text-xs">
                Cancel
              </button>
              <button type="submit" disabled={savingEdit} className="primary-button text-xs">
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STATEMENT IMPORT MODAL */}
      {showImportModal && (
        <div className="modal-backdrop">
          <div className="modal-card max-w-xl">
            <div className="modal-header">
              <div>
                <h2>Import Bank Statement</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Supports CSV, Excel (.xlsx/.xls), and PDF bank statements (HDFC, SBI, ICICI, Axis).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowImportModal(false);
                  setImportPreview(null);
                  setUploadFile(null);
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={20} />
              </button>
            </div>

            {!importPreview && (
              <div className="border-2 border-dashed border-slate-200 rounded-xl p-8 text-center bg-slate-50/50">
                <FileSpreadsheet size={36} className="mx-auto text-slate-400 mb-3" />
                <h4 className="text-sm font-semibold text-slate-800">Choose a statement file</h4>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto mb-4">
                  Select your bank statement export. FinSight will automatically parse dates, amounts, and UPI descriptions.
                </p>
                <button type="button" onClick={handleDownloadSample} className="text-xs text-indigo-600 hover:underline mb-3">
                  Download a sample CSV to try the format
                </button>
                <label className="primary-button text-xs cursor-pointer inline-flex">
                  <span>Browse File</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls,.pdf"
                    onChange={handleFileSelect}
                    className="hidden"
                    disabled={previewing}
                  />
                </label>
                {previewing && <div className="text-xs text-indigo-600 mt-3 font-semibold">Parsing statement preview...</div>}
              </div>
            )}

            {importPreview && (
              <div className="space-y-4">
                <div className="bg-slate-50 p-3 rounded-lg text-xs space-y-1">
                  <div className="font-semibold text-slate-900">{importPreview.filename}</div>
                  <div className="text-slate-600">
                    Format: <span className="font-semibold">{importPreview.format}</span> · Found{' '}
                    <span className="font-semibold text-emerald-600">{importPreview.valid_rows} valid transactions</span>
                    {' '}· {importPreview.invalid_rows} invalid rows will be skipped
                  </div>
                  {(importPreview.credits_total || importPreview.debits_total) && (
                    <div className="text-slate-600">
                      Parsed totals: credits ₹{Number(importPreview.credits_total || 0).toLocaleString('en-IN')}
                      {' · '}debits ₹{Number(importPreview.debits_total || 0).toLocaleString('en-IN')}
                      <span className="text-slate-400"> (from file rows, not bank-verified)</span>
                    </div>
                  )}
                </div>

                {importPreview.row_errors?.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900" role="status">
                    <p className="font-semibold">Rows that will be skipped</p>
                    <ul className="mt-1 list-disc space-y-1 pl-5">
                      {importPreview.row_errors.map(({ row, errors }) => (
                        <li key={row}>Row {row}: {errors.join('; ')}</li>
                      ))}
                    </ul>
                    {importPreview.row_errors_truncated && (
                      <p className="mt-2">More row issues were omitted from this preview.</p>
                    )}
                  </div>
                )}

                <div className="border border-slate-200 rounded-lg max-h-48 overflow-y-auto">
                  <table className="data-table text-xs">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Narration</th>
                        <th>Category</th>
                        <th className="text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importPreview.preview_rows.map((row, i) => (
                        <tr key={i}>
                          <td className="text-slate-500 whitespace-nowrap">{row.date}</td>
                          <td className="font-medium text-slate-800 truncate max-w-[180px]">{row.description}</td>
                          <td>
                            <span className="badge category text-[10px]">{row.category}</span>
                          </td>
                          <td className="text-right font-semibold">{currency.format(row.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="modal-actions">
                  <button
                    type="button"
                    onClick={() => {
                      setImportPreview(null);
                      setUploadFile(null);
                    }}
                    className="secondary-button text-xs"
                    disabled={importing}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    disabled={importing || !importPreview.valid_rows}
                    className="primary-button text-xs"
                  >
                    {importing ? 'Importing...' : `Confirm & Save ${importPreview.valid_rows} Transactions`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* BATCHES & ROLLBACK DRAWER */}
      {showBatchesModal && (
        <div className="modal-backdrop">
          <div className="modal-card max-w-lg">
            <div className="modal-header">
              <div>
                <h2>Statement Import History</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Review previously imported files or roll back an erroneous batch.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchesModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-3 max-h-80 overflow-y-auto">
              {batches.map((b) => (
                <div key={b.id} className="p-3 border border-slate-200 rounded-xl flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{b.filename}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {b.inserted_records} imported · {b.duplicate_records} duplicates · {b.created_at?.split('T')[0]}
                    </div>
                  </div>
                  <div>
                    {b.status === 'rolled_back' ? (
                      <span className="badge warning">Rolled Back</span>
                    ) : (
                      <button
                        onClick={() => handleRollbackBatch(b.id)}
                        className="danger-button"
                        title="Rollback this batch"
                      >
                        <RotateCcw size={12} /> Rollback
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {batches.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-400">
                  No statement import batches recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
