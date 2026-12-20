import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, useLocation, useNavigate } from 'react-router-dom';
import api, { formatApiError } from './api';
import AICopilotView from './components/AICopilotView';
import BudgetView from './components/BudgetView';
import ForecastView from './components/ForecastView';
import GoalsView from './components/GoalsView';
import InsightsView from './components/InsightsView';
import PublicPage, { LEGAL_PAGES } from './components/LegalPages';
import ActivationChecklist from './components/ActivationChecklist';
import MoneyBriefing from './components/MoneyBriefing';
import { DEMO_NOTE, DEMO_TRANSACTIONS } from './demoData';
import NotificationsView from './components/NotificationsView';
import ReportsView from './components/ReportsView';
import SettingsView from './components/SettingsView';
import SubscriptionView from './components/SubscriptionView';
import { ToastProvider, useToast } from './components/Toast';
import TransactionsView from './components/TransactionsView';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  ChevronDown,
  CircleHelp,
  CreditCard,
  LayoutDashboard,
  Menu,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Sparkles,
  Target,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import './styles.css';

const COLORS = ['#d95d39', '#2f6f68', '#e7a83f', '#6574a8', '#a85b78', '#6a8f62', '#9a7654'];
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const compactCurrency = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const localDateInput = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; };
const localMonthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const formatSafeDate = (dateVal, options) => {
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  return !isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', options) : String(dateVal);
};

function Root() {
  const toast = useToast();
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [authError, setAuthError] = useState(false);
  const location = useLocation();

  useEffect(() => {
    api.get('/auth/me').then((response) => setUser(response.data)).catch((error) => {
      if (!error.response || error.response.status >= 500) setAuthError(true);
      else setUser(null);
    }).finally(() => setChecking(false));
  }, []);

  if (LEGAL_PAGES[location.pathname]) return <PublicPage page={location.pathname} />;
  if (checking) return <div className="auth-shell"><div className="auth-card"><div className="brand"><span className="brand-mark">F</span><span>finsight</span></div><p>Loading your secure workspace...</p></div></div>;
  if (authError) return <div className="auth-shell"><div className="auth-card"><div className="brand"><span className="brand-mark">F</span><span>finsight</span></div><h1>Service unavailable</h1><p className="auth-copy">FinSight could not reach its API. Check the API deployment and try again.</p><button className="primary-button auth-submit" onClick={() => window.location.reload()}>Retry connection</button></div></div>;
  if (!user) return <AuthScreen onAuthenticated={setUser} />;
  const logout = async () => {
    try {
      await api.post('/auth/logout');
      setUser(null);
    } catch (error) {
      toast.error(formatApiError(error, 'Could not sign out. Please try again.'));
    }
  };
  return <App user={user} onLogout={logout} />;
}

function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    const payload = mode === 'signup'
      ? { ...form, email: form.email.trim() }
      : { email: form.email.trim(), password: form.password };
    api.post(`/auth/${mode}`, payload).then((response) => {
      onAuthenticated(response.data.user);
    }).catch((requestError) => setError(formatApiError(requestError, 'Unable to authenticate. Please try again.'))).finally(() => setBusy(false));
  };
  return <div className="auth-shell"><div className="auth-card"><div className="auth-brand"><span className="brand-mark">F</span><strong>finsight</strong></div><p className="kicker">Your money, made clear</p><h1>{mode === 'login' ? 'Welcome back.' : 'Start your journey.'}</h1><p className="auth-copy">Securely track spending, understand your habits, and build a healthier financial future.</p><form onSubmit={submit} className="auth-form">{mode === 'signup' && <input required minLength="2" placeholder="Full name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />}<input required type="email" placeholder="Email address" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /><input required minLength="8" type="password" placeholder="Password (8+ characters)" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />{error && <p className="form-error">{error}</p>}<button className="primary-button auth-submit" disabled={busy}>{busy ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}</button></form><p className="auth-switch">{mode === 'login' ? 'New to FinSight?' : 'Already have an account?'} <button onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); }}> {mode === 'login' ? 'Create an account' : 'Sign in'}</button></p><p className="auth-legal"><a href="#/privacy">Privacy</a><span aria-hidden="true"> · </span><a href="#/terms">Terms</a><span aria-hidden="true"> · </span><a href="#/support">Support</a></p></div></div>;
}

function App({ user, onLogout }) {
  const [transactions, setTransactions] = useState([]);
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const sidebarRef = useRef(null);
  const mobileMenuRef = useRef(null);
  const [dateRange, setDateRange] = useState('Last 6 months');
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');
  const [insights, setInsights] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [alertsError, setAlertsError] = useState('');
  const [showTransactionForm, setShowTransactionForm] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const demoRows = useMemo(() => DEMO_TRANSACTIONS.map((row) => ({
    ...row,
    amount: Number(row.amount),
    date: new Date(`${row.date}T00:00:00`),
  })), []);
  const sourceTransactions = demoMode ? demoRows : transactions;
  const location = useLocation();
  const navigate = useNavigate();
  const activeView = viewFromPath(location.pathname);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const sidebar = sidebarRef.current;
    const focusableSelector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    sidebar?.querySelector('.main-nav .nav-item')?.focus();

    const handleMenuKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        mobileMenuRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab' || !sidebar) return;
      const focusable = Array.from(sidebar.querySelectorAll(focusableSelector));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleMenuKeyDown);
    return () => document.removeEventListener('keydown', handleMenuKeyDown);
  }, [menuOpen]);

  const loadTransactions = () => {
    setLoading(true);
    api.get('/insights').then((response) => setInsights(response.data)).catch(() => setInsights([]));
    setApiError('');
    api.get('/transactions')
      .then((transactionResponse) => transactionResponse.data.map((row) => ({
        ...row,
        amount: Number(row.amount),
        date: new Date(`${row.date}T00:00:00`),
      })))
      .then(setTransactions)
      .catch(() => {
        setTransactions([]);
        setApiError('The financial API is unavailable. Check the deployment and try again.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadTransactions(); }, []);

  const loadAlerts = () => {
    setAlertsError('');
    api.get('/alerts')
      .then(({ data }) => setAlerts(data))
      .catch((error) => setAlertsError(formatApiError(error, 'Could not load notifications.')));
  };

  useEffect(() => { loadAlerts(); }, []);

  const addTransaction = (payload) => api.post('/transactions', payload).then(() => { setShowTransactionForm(false); loadTransactions(); }).catch((error) => { throw new Error(formatApiError(error, 'Could not save transaction.')); });
  const removeTransaction = (id) => {
    if (!window.confirm('Delete this transaction?')) return;
    api.delete(`/transactions/${id}`).then(loadTransactions).catch((error) => setApiError(formatApiError(error, 'Could not delete the transaction.')));
  };

  const filteredTransactions = useMemo(() => {
    let cutoff = null;
    if (dateRange === 'Last 6 months') {
      cutoff = new Date();
      const day = cutoff.getDate();
      cutoff.setDate(1);
      cutoff.setMonth(cutoff.getMonth() - 6);
      cutoff.setDate(Math.min(day, new Date(cutoff.getFullYear(), cutoff.getMonth() + 1, 0).getDate()));
    } else if (dateRange === 'Last 12 months') {
      cutoff = new Date();
      const day = cutoff.getDate();
      cutoff.setDate(1);
      cutoff.setMonth(cutoff.getMonth() - 12);
      cutoff.setDate(Math.min(day, new Date(cutoff.getFullYear(), cutoff.getMonth() + 1, 0).getDate()));
    }
    return sourceTransactions.filter((transaction) => {
      const txDate = transaction.date instanceof Date && !isNaN(transaction.date) ? transaction.date : new Date(transaction.date);
      const matchesDate = !cutoff || txDate >= cutoff;
      const search = query.toLowerCase();
      const matchesQuery = !search || [transaction.description, transaction.category, transaction.merchant]
        .join(' ').toLowerCase().includes(search);
      return matchesDate && matchesQuery;
    });
  }, [sourceTransactions, query, dateRange]);

  const metrics = useMemo(() => {
    const income = filteredTransactions.filter((item) => item.type === 'Income').reduce((sum, item) => sum + item.amount, 0);
    const expenses = filteredTransactions.filter((item) => item.type === 'Expense').reduce((sum, item) => sum + item.amount, 0);
    return { income, expenses, savings: income - expenses, rate: income ? ((income - expenses) / income) * 100 : 0 };
  }, [filteredTransactions]);

  const monthlyData = useMemo(() => {
    const months = new Map();
    filteredTransactions.forEach((item) => {
      const key = `${item.date.getFullYear()}-${String(item.date.getMonth() + 1).padStart(2, '0')}`;
      if (!months.has(key)) months.set(key, { month: item.date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }), income: 0, expenses: 0, sort: item.date.getFullYear() * 12 + item.date.getMonth() });
      months.get(key)[item.type === 'Income' ? 'income' : 'expenses'] += item.amount;
    });
    return [...months.values()].sort((a, b) => a.sort - b.sort);
  }, [filteredTransactions]);

  const categoryData = useMemo(() => {
    const categories = new Map();
    filteredTransactions.filter((item) => item.type === 'Expense').forEach((item) => {
      categories.set(item.category, (categories.get(item.category) || 0) + item.amount);
    });
    return [...categories.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 7);
  }, [filteredTransactions]);

  const copyDemoToAccount = async () => {
    setDemoBusy(true);
    setApiError('');
    try {
      for (let i = 0; i < demoRows.length; i += 10) {
        await Promise.all(demoRows.slice(i, i + 10).map((row) => api.post('/transactions', {
          date: row.date instanceof Date ? row.date.toISOString().slice(0, 10) : row.date,
          description: row.description,
          amount: row.amount,
          type: row.type,
          category: row.category,
          payment_method: row.payment_method,
          merchant: row.merchant,
          notes: row.notes,
        })));
      }
      setDemoMode(false);
      loadTransactions();
    } catch (error) {
      setApiError(formatApiError(error, 'Could not copy demo data. Some rows may already be saved.'));
    } finally {
      setDemoBusy(false);
    }
  };

  const recentTransactions = [...filteredTransactions].sort((a, b) => b.date - a.date).slice(0, 6);
  const navItems = [
    { label: 'Overview', icon: LayoutDashboard },
    { label: 'Transactions', icon: CreditCard },
    { label: 'AI Financial Analyst', icon: Sparkles },
    { label: 'Smart Insights', icon: BarChart3 },
    { label: 'Budget Management', icon: Target },
    { label: 'Financial Goals', icon: Target },
    { label: 'Cash-Flow Forecast', icon: TrendingUp },
    { label: 'Reports', icon: BarChart3 },
    { label: 'Notifications', icon: Bell },
    { label: 'Subscription', icon: CreditCard },
    { label: 'Import Data', icon: Plus },
  ];

  const userName = user?.name || 'User';
  const userInitials = (userName || 'U').slice(0, 2).toUpperCase();
  const userFirstName = userName.split(' ')[0] || 'there';
  const unreadAlerts = alerts.filter((alert) => !alert.is_read);

  return (
    <div className="app-shell">
        <aside id="mobile-navigation" ref={sidebarRef} className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand"><span className="brand-mark">F</span><span>finsight</span></div>
        <div className="workspace-switcher"><span className="avatar">{userInitials}</span><span><strong>{userName}&apos;s workspace</strong><small>{user.email}</small></span><button className="logout-button" onClick={onLogout} title="Sign out">↪</button></div>
        <nav className="main-nav" aria-label="Main navigation">
          <p className="eyebrow">Workspace</p>
          {navItems.map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${activeView === label ? 'active' : ''}`} onClick={() => { navigate(pathForView(label)); setMenuOpen(false); }}><Icon size={18} /><span>{label}</span>{label === 'Smart Insights' && <span className="nav-dot" />}</button>)}
          <p className="eyebrow nav-spacer">Manage</p>
          <button className={`nav-item ${activeView === 'Settings' ? 'active' : ''}`} onClick={() => navigate('/settings')}><Settings size={18} /><span>Settings</span></button>
        </nav>
        <div className="sidebar-footer"><div className="help-card"><CircleHelp size={18} /><div><strong>Need a hand?</strong><span>Read our quick guide</span></div><ArrowUpRight size={15} /></div><span className="version">Finsight v1.0 · Educational use</span></div>
      </aside>

      <main className="main-content">
        <header className="topbar"><button ref={mobileMenuRef} className="icon-button mobile-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-controls="mobile-navigation" aria-expanded={menuOpen}>{menuOpen ? <X size={20} /> : <Menu size={20} />}</button><div className="breadcrumb"><span>Workspace</span><span>/</span><strong>{activeView}</strong></div><div className="top-actions"><div className="notification-wrap"><button className="icon-button" aria-label={`Notifications${unreadAlerts.length ? `, ${unreadAlerts.length} unread` : ''}`} onClick={() => { const opening = !notificationsOpen; setNotificationsOpen(opening); if (opening) loadAlerts(); }}><Bell size={19} />{unreadAlerts.length > 0 && <i />}</button>{notificationsOpen && <div className="popover"><strong>Notifications{unreadAlerts.length > 0 ? ` (${unreadAlerts.length} unread)` : ''}</strong>{alertsError ? <span role="alert">{alertsError}</span> : alerts.length ? <>{alerts.slice(0, 3).map((alert) => <button key={alert.id} className="notification-preview" onClick={() => { setNotificationsOpen(false); navigate('/notifications'); }}><b>{alert.title}</b><span>{alert.message}</span></button>)}<button className="text-button" onClick={() => { setNotificationsOpen(false); navigate('/notifications'); }}>View all notifications</button></> : <span>No notifications yet.</span>}</div>}</div><div className="top-avatar">{userInitials}</div></div></header>

        <div className="content-wrap">
          <div className="page-heading"><div><p className="kicker">{new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date())}</p><h1>Good morning, {userFirstName}<span className="accent">.</span></h1><p className="subheading">Here&apos;s what&apos;s happening with your money.</p></div><button className="primary-button" onClick={() => setShowTransactionForm(true)}><Plus size={17} /> Add transaction</button></div>
          <div className="toolbar"><div className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search transactions" /></div><select value={dateRange} onChange={(event) => setDateRange(event.target.value)} aria-label="Date range"><option>Last 6 months</option><option>Last 12 months</option><option>All time</option></select><button className="icon-button" aria-label="Transaction filters" onClick={() => setFiltersOpen(!filtersOpen)}><MoreHorizontal size={19} /></button>{filtersOpen && <div className="popover filter-popover"><strong>Filters</strong><button className="text-button" onClick={() => { setQuery(''); setDateRange('Last 6 months'); setFiltersOpen(false); }}>Reset filters</button></div>}</div>

          {demoMode && (
            <div className="demo-banner" role="status">
              <div>
                <strong>Demo mode</strong>
                <span>{DEMO_NOTE}</span>
              </div>
              <div className="demo-banner-actions">
                <button className="primary-button" disabled={demoBusy} onClick={copyDemoToAccount}>
                  {demoBusy ? 'Copying...' : 'Copy demo data to my account'}
                </button>
                <button className="secondary-button" onClick={() => setDemoMode(false)}>Exit demo</button>
              </div>
            </div>
          )}

          <div key={activeView} className="view-swap">
          {loading ? <LoadingSkeleton /> : apiError ? <div className="loading-state"><p>{apiError}</p><button className="secondary-button" onClick={() => window.location.reload()}>Retry</button></div> : activeView === 'Overview' ? (transactions.length === 0 && !demoMode ? <OverviewEmptyState onAdd={() => setShowTransactionForm(true)} onImport={() => navigate('/import-data')} onDemo={() => setDemoMode(true)} /> : <>
            <MoneyBriefing transactions={sourceTransactions} />
            <section className="metric-grid" aria-label="Financial summary">
              <MetricCard label="Net savings" value={metrics.savings} detail="for selected period" icon={Wallet} tone="dark" />
              <MetricCard label="Income" value={metrics.income} detail="for selected period" icon={ArrowDownRight} tone="green" />
              <MetricCard label="Expenses" value={metrics.expenses} detail="for selected period" icon={ArrowUpRight} tone="orange" />
              <div className="metric-card savings-card"><div className="metric-icon"><TrendingUp size={18} /></div><span className="metric-label">Savings rate</span><strong className="metric-value">{metrics.rate.toFixed(1)}%</strong><div className="progress-track"><span style={{ width: `${Math.max(0, Math.min(metrics.rate, 100))}%` }} /></div><span className="metric-detail">Against a 20% target <b className={metrics.rate >= 20 ? "" : "negative"}>{metrics.rate >= 20 ? "On track" : "Below target"}</b></span></div>
            </section>

            <section className="chart-grid"><div className="panel trend-panel"><PanelHeading title="Cash flow" subtitle="Income and expenses over time" action={<select value={dateRange} onChange={(event) => setDateRange(event.target.value)}><option>Last 6 months</option><option>Last 12 months</option><option>All time</option></select>} /><div className="chart-legend"><span><i className="legend-income" />Income</span><span><i className="legend-expenses" />Expenses</span></div><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><AreaChart data={monthlyData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}><defs><linearGradient id="incomeFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2f6f68" stopOpacity={0.2} /><stop offset="100%" stopColor="#2f6f68" stopOpacity={0} /></linearGradient><linearGradient id="expenseFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#d95d39" stopOpacity={0.14} /><stop offset="100%" stopColor="#d95d39" stopOpacity={0} /></linearGradient></defs><CartesianGrid vertical={false} stroke="#e9e9e3" /><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: '#8b918b', fontSize: 12 }} /><YAxis axisLine={false} tickLine={false} tick={{ fill: '#8b918b', fontSize: 11 }} tickFormatter={(value) => `₹${compactCurrency.format(value)}`} /><Tooltip formatter={(value) => currency.format(value)} contentStyle={{ border: '1px solid #e5e6df', borderRadius: 8, boxShadow: '0 8px 20px #26352a14' }} /><Area type="monotone" dataKey="income" stroke="#2f6f68" strokeWidth={2.5} fill="url(#incomeFill)" /><Area type="monotone" dataKey="expenses" stroke="#d95d39" strokeWidth={2.5} fill="url(#expenseFill)" /></AreaChart></ResponsiveContainer></div></div><div className="panel category-panel"><PanelHeading title="Where your money goes" subtitle="Spending by category" action={<button className="text-button" onClick={() => navigate('/expense-analysis')}>View details <ArrowUpRight size={14} /></button>} /><div className="donut-wrap"><ResponsiveContainer width="52%" height="100%"><PieChart><Pie data={categoryData} dataKey="value" nameKey="name" innerRadius={66} outerRadius={93} paddingAngle={3} stroke="none">{categoryData.map((entry, index) => <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />)}</Pie><Tooltip formatter={(value) => currency.format(value)} /></PieChart></ResponsiveContainer><div className="category-list">{categoryData.slice(0, 5).map((category, index) => <div className="category-row" key={category.name}><span><i style={{ background: COLORS[index % COLORS.length] }} />{category.name}</span><strong>{currency.format(category.value)}</strong></div>)}</div></div></div></section>

            <section className="bottom-grid"><div className="panel transactions-panel"><PanelHeading title="Recent transactions" subtitle="Your latest activity" action={<button className="text-button" onClick={() => navigate('/transactions')}>See all <ArrowUpRight size={14} /></button>} /><div className="transaction-list">{recentTransactions.map((transaction) => <div className="transaction-row" key={transaction.id}><div className={`transaction-icon ${transaction.type.toLowerCase()}`}>{transaction.type === 'Income' ? <ArrowDownRight size={17} /> : <ArrowUpRight size={17} />}</div><div className="transaction-main"><strong>{transaction.merchant || transaction.description}</strong><span>{transaction.category} · {formatSafeDate(transaction.date, { day: 'numeric', month: 'short' })}</span></div><strong className={transaction.type === 'Income' ? 'income-text' : ''}>{transaction.type === 'Income' ? '+' : '-'}{currency.format(transaction.amount)}</strong></div>)}</div></div><div className="panel insight-panel"><div className="insight-orbit"><Sparkles size={20} /></div><p className="kicker">Based on your transactions</p><h2>{insights[0]?.title || "Your financial insights"}</h2><p>{insights[0]?.description || "Add transactions to see patterns from your financial activity."}</p><button className="secondary-button" onClick={() => navigate('/insights')}>Explore insights <ArrowUpRight size={15} /></button></div></section>
          </>) : <FeaturePage view={activeView} transactions={filteredTransactions} allTransactions={transactions} user={user} onAdd={() => setShowTransactionForm(true)} onDelete={removeTransaction} onRefresh={loadTransactions} onLogout={onLogout} />}
          </div>
          {activeView === 'Overview' && !demoMode && transactions.length <= 5 && (
            <ActivationChecklist hasTransactions={transactions.length > 0} />
          )}
          <footer className="disclaimer">FinSight is an educational financial analysis tool. It does not provide financial advice.</footer>
        </div>
      </main>
      {showTransactionForm && <TransactionForm onClose={() => setShowTransactionForm(false)} onSubmit={addTransaction} />}
    </div>
  );
}

function OverviewEmptyState({ onAdd, onImport, onDemo }) {
  return (
    <section className="panel empty-hero">
      <p className="kicker">Welcome to FinSight</p>
      <h2>Your financial picture starts here.</h2>
      <p className="empty-hero-copy">
        Add a transaction, import a bank or UPI statement, or explore a clearly labeled demo
        to see how dashboards, budgets, and insights work — before you share any real data.
      </p>
      <div className="empty-hero-actions">
        <button className="primary-button" onClick={onAdd}><Plus size={16} /> Add your first transaction</button>
        <button className="secondary-button" onClick={onImport}><Upload size={16} /> Import a statement</button>
        <button className="secondary-button" onClick={onDemo}><Sparkles size={16} /> Explore demo data</button>
      </div>
      <p className="empty-hero-note">Demo data is fictional sample content and is never saved to your account unless you choose to copy it.</p>
    </section>
  );
}

function LoadingSkeleton() {
  return (
    <div className="loading-state" role="status" aria-label="Loading your financial picture">
      <div className="skeleton-wrap">
        <div className="skeleton-grid">
          {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton-card" />)}
        </div>
        <div className="skeleton-grid" style={{ gridTemplateColumns: '1.38fr 1fr' }}>
          <div className="skeleton-panel" />
          <div className="skeleton-panel" />
        </div>
        <p className="loading-state-text" style={{ textAlign: 'center', color: '#9aa39b', fontSize: 12 }}>Loading your financial picture...</p>
      </div>
    </div>
  );
}

function AnimatedNumber({ value, format }) {
  const [display, setDisplay] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const from = prev.current;
    const to = Number(value) || 0;
    prev.current = to;
    if (from === to) { setDisplay(to); return undefined; }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setDisplay(to); return undefined; }
    const start = performance.now();
    const duration = 700;
    let raf;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(from + (to - from) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(display)}</>;
}

function MetricCard({ label, value, detail, icon: Icon, tone }) { return <div className={`metric-card ${tone}`}><div className="metric-icon"><Icon size={18} /></div><span className="metric-label">{label}</span><strong className="metric-value"><AnimatedNumber value={value} format={(n) => currency.format(n)} /></strong><span className="metric-detail">{detail}</span></div>; }
function PanelHeading({ title, subtitle, action }) { return <div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>; }

function viewFromPath(pathname) {
  return Object.entries(VIEW_ROUTES).find(([, path]) => path === pathname)?.[0] || 'Overview';
}

const VIEW_ROUTES = {
  Overview: '/',
  Transactions: '/transactions',
  'AI Financial Analyst': '/ai',
  'Smart Insights': '/insights',
  'Budget Management': '/budget',
  'Financial Goals': '/goals',
  'Cash-Flow Forecast': '/forecast',
  Reports: '/reports',
  Notifications: '/notifications',
  Subscription: '/subscription',
  'Import Data': '/import-data',
  'Expense Analysis': '/expense-analysis',
  'Monthly Summary': '/monthly-summary',
  Settings: '/settings',
};

function pathForView(view) {
  return VIEW_ROUTES[view] || '/';
}

function FeaturePage(props) {
  const { view, user, onRefresh, onLogout } = props;
  const dedicatedViews = {
    Transactions: <TransactionsView onRefresh={onRefresh} />,
    'AI Financial Analyst': <AICopilotView />,
    'Budget Management': <BudgetView />,
    'Smart Insights': <InsightsView />,
    'Financial Goals': <GoalsView />,
    'Cash-Flow Forecast': <ForecastView />,
    Reports: <ReportsView />,
    Notifications: <NotificationsView />,
    Subscription: <SubscriptionView />,
    Settings: <SettingsView user={user} onLogout={onLogout} />,
  };
  if (dedicatedViews[view]) return dedicatedViews[view];
  return <LegacyFeaturePage {...props} />;
}

function LegacyFeaturePage({ view, transactions, allTransactions, user, onAdd, onDelete, onRefresh, onLogout }) {
  const toast = useToast();
  const [insights, setInsights] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [csvFile, setCsvFile] = useState(null);
  const [csvPreview, setCsvPreview] = useState(null);
  const [previewingCsv, setPreviewingCsv] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [budget, setBudget] = useState({ category: '', amount: '', month_year: localMonthKey(new Date()) });
  useEffect(() => {
    if (view === 'Insights') api.get('/insights').then(({ data }) => setInsights(data)).catch((e) => setError(formatApiError(e, 'Could not load insights.')));
    if (view === 'Budget') api.get('/budgets').then(({ data }) => setBudgets(data)).catch((e) => setError(formatApiError(e, 'Could not load budgets.')));
  }, [view]);
  const descriptions = {
    Transactions: 'Review, search, and manage every transaction in one place.',
    'Expense Analysis': 'Understand your spending by category.', Budget: 'Set monthly spending limits by category.',
    'Monthly Summary': 'Review income, expenses, and savings by month.', Insights: 'Patterns calculated from your transaction history.',
    'Import Data': 'Import a CSV export of your transactions.', Settings: 'Your workspace settings.',
  };
  const expenses = transactions.filter((item) => item.type === 'Expense');
  const income = transactions.filter((item) => item.type === 'Income');
  const totalExpenses = expenses.reduce((sum, item) => sum + item.amount, 0);
  const totalIncome = income.reduce((sum, item) => sum + item.amount, 0);
  const categories = [...expenses.reduce((map, item) => map.set(item.category, (map.get(item.category) || 0) + item.amount), new Map()).entries()].sort((a, b) => b[1] - a[1]);
  const uploadCsv = async (event) => {
    const file = event.target.files?.[0]; if (!file) return;
    setError(''); setMessage(''); setCsvPreview(null); setCsvFile(null); setPreviewingCsv(true);
    const body = new FormData(); body.append('file', file);
    try { const { data } = await api.post('/import/csv/preview', body); setCsvFile(file); setCsvPreview(data); }
    catch (e) { setError(formatApiError(e, 'Could not preview this CSV.')); } finally { setPreviewingCsv(false); event.target.value = ''; }
  };
  const confirmCsvImport = async () => {
    if (!csvFile) return;
    setError(''); setMessage(''); setImportingCsv(true);
    const body = new FormData(); body.append('file', csvFile); body.append('confirm', 'true');
    try {
      const { data } = await api.post('/import/csv', body);
      setMessage(`Imported ${data.imported} rows; ${data.report?.duplicates_skipped || 0} duplicates and ${data.report?.invalid_rows_removed || 0} invalid rows skipped.`);
      setCsvPreview(null); setCsvFile(null); onRefresh();
    } catch (e) { setError(formatApiError(e, 'CSV import failed.')); } finally { setImportingCsv(false); }
  };
  const saveBudget = async (event) => {
    event.preventDefault(); setError('');
    try { await api.post('/budgets', { ...budget, amount: Number(budget.amount) }); const { data } = await api.get('/budgets'); setBudgets(data); setBudget({ ...budget, category: '', amount: '' }); }
    catch (e) { setError(formatApiError(e, 'Could not save budget.')); }
  };
  return <div className="feature-view"><div className="feature-hero"><div><p className="kicker">FinSight workspace</p><h2>{view}</h2><p>{descriptions[view]}</p></div>{view === 'Transactions' && <button className="primary-button" onClick={onAdd}><Plus size={15} /> Add transaction</button>}{view === 'Import Data' && <label className="secondary-button upload-button">{previewingCsv ? 'Preparing preview...' : <><Plus size={15} /> Choose CSV</>}<input type="file" accept=".csv,text/csv" onChange={uploadCsv} disabled={previewingCsv || importingCsv} /></label>}</div>
    {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="success-message" role="status">{message}</p>}
    {view === 'Transactions' && <div className="panel"><PanelHeading title="Transactions" subtitle={`${transactions.length} records in the selected period`} /><div className="transaction-list">{transactions.map((item) => <div className="transaction-row" key={item.id}><div className={`transaction-icon ${item.type.toLowerCase()}`}>{item.type === 'Income' ? <ArrowDownRight size={17} /> : <ArrowUpRight size={17} />}</div><div className="transaction-main"><strong>{item.merchant || item.description}</strong><span>{item.category} &middot; {formatSafeDate(item.date)}</span></div><strong className={item.type === 'Income' ? 'income-text' : ''}>{item.type === 'Income' ? '+' : '-'}{currency.format(item.amount)}</strong><button className="delete-button" onClick={() => onDelete(item.id)} aria-label={`Delete ${item.description}`}>&times;</button></div>)}</div>{!transactions.length && <p className="empty-state">No transactions match this view.</p>}</div>}
    {view === 'Import Data' && (
      <div className="panel">
        <h2>Import your transaction history</h2>
        <p>CSV must include date, description, amount, and type. Review the preview before adding rows. Imports append to your history; re-imported rows with the same content or transaction ID are skipped.</p>
        <a className="secondary-button" href="/data/sample_transactions.csv" download="sample_transactions.csv">Download sample CSV</a>
        {csvPreview && (
          <section className="csv-import-preview" aria-label="CSV import preview">
            <h3>Review {csvPreview.filename}</h3>
            <p>{csvPreview.valid_rows} valid rows · {csvPreview.invalid_rows} invalid rows will be skipped · Existing transactions will stay in your history.</p>
            {csvPreview.row_errors?.length > 0 && (
              <div className="import-row-errors" role="status">
                <strong>Rows that will be skipped</strong>
                <ul>
                  {csvPreview.row_errors.map(({ row, errors }) => (
                    <li key={row}>Row {row}: {errors.join('; ')}</li>
                  ))}
                </ul>
                {csvPreview.row_errors_truncated && <p>More row issues were omitted from this preview.</p>}
              </div>
            )}
            <div className="transaction-list">
              {csvPreview.preview_rows.map((row, index) => (
                <div className="transaction-row" key={`${row.date}-${row.description}-${index}`}>
                  <div className="transaction-main">
                    <strong>{row.description}</strong>
                    <span>{row.date} · {row.type} · {row.category}</span>
                  </div>
                  <strong>{currency.format(row.amount)}</strong>
                </div>
              ))}
            </div>
            {csvPreview.preview_truncated && <p className="empty-state">Showing the first {csvPreview.preview_rows.length} rows of {csvPreview.valid_rows}.</p>}
            <div className="modal-actions">
              <button className="secondary-button" disabled={importingCsv} onClick={() => { setCsvFile(null); setCsvPreview(null); }}>Cancel</button>
              <button className="primary-button" disabled={importingCsv || !csvPreview.valid_rows} onClick={confirmCsvImport}>{importingCsv ? 'Importing...' : `Import ${csvPreview.valid_rows} rows`}</button>
            </div>
          </section>
        )}
        {previewingCsv && <p role="status">Validating the CSV and preparing a preview...</p>}
      </div>
    )}
    {view === 'Insights' && <div className="panel"><PanelHeading title="Insights from your data" subtitle="Calculated from your transaction history" />{insights.map((item, i) => <div className="feature-bar" key={`${item.title}-${i}`}><div><span>{item.title}</span><strong>{item.metric || ''}</strong></div><p>{item.description}</p></div>)}{!insights.length && <p className="empty-state">Add transactions to generate insights.</p>}</div>}
    {view === 'Budget' && <><form className="panel budget-form" onSubmit={saveBudget}><PanelHeading title="Monthly budgets" subtitle="Set a spending limit for each category" /><div className="form-grid"><input required placeholder="Category" value={budget.category} onChange={(e) => setBudget({ ...budget, category: e.target.value })} /><input required type="number" min="0.01" step="0.01" placeholder="Amount" value={budget.amount} onChange={(e) => setBudget({ ...budget, amount: e.target.value })} /><input required type="month" value={budget.month_year} onChange={(e) => setBudget({ ...budget, month_year: e.target.value })} /></div><button className="primary-button">Save budget</button></form><div className="panel">{budgets.map((item) => { const spent = allTransactions.filter((row) => row.type === 'Expense' && (row.category || '').toLowerCase() === (item.category || '').toLowerCase() && localMonthKey(row.date instanceof Date ? row.date : new Date(row.date)) === item.month_year).reduce((sum, row) => sum + row.amount, 0); return <div className="feature-bar" key={item.id}><div><span>{item.category} &middot; {item.month_year}</span><strong>{currency.format(spent)} / {currency.format(Number(item.amount))}</strong></div><i><b style={{ width: `${Math.min(100, Number(item.amount) > 0 ? spent / Number(item.amount) * 100 : 0)}%` }} /></i></div>; })}{!budgets.length && <p className="empty-state">No budgets saved yet.</p>}</div></>}
    {view === 'Settings' && <div className="panel settings-panel"><PanelHeading title="Account" subtitle="Signed-in workspace details" /><p><strong>{user.name}</strong></p><p>{user.email}</p><button className="secondary-button" onClick={() => { api.get('/export/csv', { responseType: 'blob' }).then((res) => { const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv' })); const a = document.createElement('a'); a.href = url; a.download = 'finsight-transactions.csv'; a.click(); URL.revokeObjectURL(url); }).catch((e) => toast.error(formatApiError(e, 'Could not export CSV.'))); }}>Export transactions as CSV</button><button className="text-button" onClick={onLogout}>Sign out</button></div>}
    {(view === 'Expense Analysis' || view === 'Monthly Summary') && <><div className="feature-stat-grid"><div className="panel feature-stat"><span>Total income</span><strong>{currency.format(totalIncome)}</strong></div><div className="panel feature-stat"><span>Total expenses</span><strong>{currency.format(totalExpenses)}</strong></div><div className="panel feature-stat"><span>Net savings</span><strong>{currency.format(totalIncome - totalExpenses)}</strong></div></div><div className="panel"><PanelHeading title={view === 'Monthly Summary' ? 'Monthly summary' : 'Spending by category'} subtitle="Based on your transactions" />{view === 'Monthly Summary' ? [...transactions.reduce((map, row) => { const d = row.date instanceof Date ? row.date : new Date(row.date); const key = localMonthKey(d); const v = map.get(key) || { income: 0, expenses: 0 }; v[row.type === 'Income' ? 'income' : 'expenses'] += row.amount; map.set(key, v); return map; }, new Map())].sort(([a], [b]) => b.localeCompare(a)).map(([month, v]) => <div className="feature-bar" key={month}><div><span>{month}</span><strong>Income {currency.format(v.income)} &middot; Expenses {currency.format(v.expenses)} &middot; Savings {currency.format(v.income - v.expenses)}</strong></div></div>) : categories.map(([name, amount], i) => <div className="feature-bar" key={name}><div><span>{name}</span><strong>{currency.format(amount)}</strong></div><i><b style={{ width: `${Math.max(4, amount / (categories[0]?.[1] || 1) * 100)}%`, background: COLORS[i % COLORS.length] }} /></i></div>)}</div></>}
  </div>;
}

function TransactionForm({ onClose, onSubmit }) {
  const [form, setForm] = useState({ date: localDateInput(), description: '', amount: '', type: 'Expense', category: 'Other', payment_method: 'UPI', merchant: '', notes: '' });
  const [error, setError] = useState('');
  const update = (key, value) => setForm({ ...form, [key]: value });
  return <div className="modal-backdrop"><form className="modal-card" onSubmit={(event) => { event.preventDefault(); onSubmit({ ...form, category: form.category.trim() || 'Other', amount: Number(form.amount) }).catch((error) => setError(error.message)); }}><div className="modal-header"><div><p className="kicker">Workspace</p><h2>Add transaction</h2></div><button type="button" className="icon-button" onClick={onClose}><X size={19} /></button></div><div className="form-grid"><input required type="date" value={form.date} onChange={(event) => update('date', event.target.value)} /><select value={form.type} onChange={(event) => update('type', event.target.value)}><option>Expense</option><option>Income</option></select><input required placeholder="Description" value={form.description} onChange={(event) => update('description', event.target.value)} /><input required min="0.01" step="0.01" type="number" placeholder="Amount" value={form.amount} onChange={(event) => update('amount', event.target.value)} /><input placeholder="Category" value={form.category} onChange={(event) => update('category', event.target.value)} /><input placeholder="Merchant" value={form.merchant} onChange={(event) => update('merchant', event.target.value)} /></div>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button">Save transaction</button></div></form></div>;
}

createRoot(document.getElementById('root')).render(<HashRouter><ToastProvider><Root /></ToastProvider></HashRouter>);
