import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Link, useLocation, useNavigate } from 'react-router-dom';
import server, { formatApiError } from './api';
import PublicPage, { LEGAL_PAGES } from './components/LegalPages';
import ActivationChecklist from './components/ActivationChecklist';
import MoneyTools from './components/MoneyTools';
import MoneyBriefing from './components/MoneyBriefing';
import { Landing, AuthScreen } from './components/PublicHome';
import { createDemoWorkspace } from './demoWorkspace';
import { createRules } from './rules';
import TransactionForm from './components/TransactionForm';
import { LogOut, Lightbulb, ReceiptText, PiggyBank } from 'lucide-react';
import { ToastProvider, useToast } from './components/Toast';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  CircleHelp,
  Eye,
  EyeOff,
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

const AICopilotView = React.lazy(() => import('./components/AICopilotView'));
const BudgetView = React.lazy(() => import('./components/BudgetView'));
const ForecastView = React.lazy(() => import('./components/ForecastView'));
const GoalsView = React.lazy(() => import('./components/GoalsView'));
const InsightsView = React.lazy(() => import('./components/InsightsView'));
const LocalStatement = React.lazy(() => import('./components/LocalStatement'));
const UpiDemo = React.lazy(() => import('./components/UpiDemo'));
const NotificationsView = React.lazy(() => import('./components/NotificationsView'));
const ReportsView = React.lazy(() => import('./components/ReportsView'));
const SettingsView = React.lazy(() => import('./components/SettingsView'));
const TransactionsView = React.lazy(() => import('./components/TransactionsView'));

const COLORS = ['#d95d39', '#2f6f68', '#e7a83f', '#6574a8', '#a85b78', '#6a8f62', '#9a7654'];
const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const compactCurrency = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const localMonthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const formatSafeDate = (dateVal, options) => {
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  return !isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', options) : String(dateVal);
};

function Root() {
  const toast = useToast();
  const [user, setUser] = useState(null);
  const [demo, setDemo] = useState(null);
  const [checking, setChecking] = useState(true);
  const [authError, setAuthError] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const local = pathname === '/local' || pathname === '/upi';
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  useEffect(() => {
    if (local || demo || user) return;
    const controller = new AbortController();
    server
      .get('/auth/me', { signal: controller.signal, timeout: 12000 })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setUser(data);
          setAuthError(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setAuthError(!err.response || err.response.status >= 500);
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false);
      });
    return () => controller.abort();
  }, [local, demo, user]);
  const enterDemo = () => {
    setDemo(createDemoWorkspace());
    navigate('/');
  };
  const logout = async () => {
    try {
      if (demo) setDemo(null);
      else {
        await server.post('/auth/logout');
        setUser(null);
      }
      navigate('/');
    } catch (error) {
      if (error.response?.status === 401) {
        setUser(null);
        navigate('/login');
      } else toast.error(formatApiError(error, 'Could not sign out.'));
    }
  };
  if (LEGAL_PAGES[pathname]) return <PublicPage page={pathname} />;
  if (local)
    return (
      <React.Suspense fallback={<LoadingSkeleton />}>
        {pathname === '/upi' ? <UpiDemo /> : <LocalStatement />}
      </React.Suspense>
    );
  if (!user && !demo) {
    if (['/login', '/signup'].includes(pathname))
      return <AuthScreen key={pathname} signup={pathname === '/signup'} onAuthenticated={setUser} />;
    if (checking && pathname !== '/') return <LoadingSkeleton />;
    return <Landing unavailable={authError} onDemo={enterDemo} />;
  }
  return (
    <App
      key={demo ? 'demo' : user.id}
      api={demo || server}
      demoMode={!!demo}
      onDemo={enterDemo}
      user={demo ? { name: 'Asha', email: 'demo@example.invalid', id: 'demo' } : user}
      onLogout={logout}
    />
  );
}

const demoViews = [
  'Overview',
  'Transactions',
  'Budget Management',
  'Financial Goals',
  'Reports',
  'Expense Analysis',
  'Monthly Summary',
  'Import Data',
];

function App({ user, onLogout, demoMode, api, onDemo }) {
  const rules = useMemo(() => createRules(user.id), [user.id]);
  const animateCharts = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
  const [emailVisible, setEmailVisible] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const view = viewFromPath(location.pathname);
  const activeView = demoMode && !demoViews.includes(view) ? 'Overview' : view;
  const [type, setType] = useState('All');
  const request = useRef(0);
  useEffect(() => {
    setFiltersOpen(false);
    setNotificationsOpen(false);
    setMenuOpen(false);
    setShowTransactionForm(false);
  }, [location.pathname]);
  useEffect(() => {
    const dismiss = (event) => {
      if (event.type === 'keydown' && event.key !== 'Escape') return;
      if (!event.target.closest?.('.toolbar') || event.key === 'Escape') setFiltersOpen(false);
      if (!event.target.closest?.('.notification-wrap') || event.key === 'Escape')
        setNotificationsOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', dismiss);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const sidebar = sidebarRef.current;
    const focusableSelector =
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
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
    const seq = ++request.current;
    api
      .get('/insights')
      .then(({ data }) => {
        if (seq === request.current) setInsights(data);
      })
      .catch(() => {
        if (seq === request.current) setInsights([]);
      });
    setApiError('');
    api
      .get('/transactions')
      .then((transactionResponse) =>
        (transactionResponse.data || []).map((row) => ({
          ...row,
          amount: Number(row.amount),
          date: new Date(`${row.date}T00:00:00`),
        })),
      )
      .then((rows) => {
        if (seq === request.current) {
          setTransactions(rows);
          loadAlerts();
        }
      })
      .catch(() => {
        if (seq !== request.current) return;
        setApiError('The financial API is unavailable. Check the deployment and try again.');
      })
      .finally(() => {
        if (seq === request.current) setLoading(false);
      });
  };

  useEffect(() => {
    loadTransactions();
  }, []);

  const loadAlerts = () => {
    setAlertsError('');
    api
      .get('/alerts')
      .then(({ data }) => setAlerts(data))
      .catch((error) => setAlertsError(formatApiError(error, 'Could not load notifications.')));
  };

  const addTransaction = async (payload) => {
    await api.post('/transactions', payload);
    loadTransactions();
  };

  const filteredTransactions = useMemo(() => {
    let cutoff = null;
    if (dateRange !== 'All time') {
      const now = new Date();
      const count = dateRange === 'Last 6 months' ? 6 : 12;
      cutoff = new Date(now.getFullYear(), now.getMonth() - count + 1, 1);
    }
    return transactions.filter((transaction) => {
      const txDate =
        transaction.date instanceof Date && !isNaN(transaction.date)
          ? transaction.date
          : new Date(transaction.date);
      const matchesDate = !cutoff || txDate >= cutoff;
      const search = query.toLowerCase();
      const matchesQuery =
        !search ||
        [transaction.description, transaction.category, transaction.merchant, transaction.notes]
          .join(' ')
          .toLowerCase()
          .includes(search);
      return matchesDate && matchesQuery && (type === 'All' || transaction.type === type);
    });
  }, [transactions, query, dateRange, type]);

  const metrics = useMemo(() => {
    const income = filteredTransactions
      .filter((item) => item.type === 'Income')
      .reduce((sum, item) => sum + item.amount, 0);
    const expenses = filteredTransactions
      .filter((item) => item.type === 'Expense')
      .reduce((sum, item) => sum + item.amount, 0);
    return {
      income,
      expenses,
      savings: income - expenses,
      rate: income ? ((income - expenses) / income) * 100 : 0,
    };
  }, [filteredTransactions]);

  const monthlyData = useMemo(() => {
    const months = new Map();
    filteredTransactions.forEach((item) => {
      const key = `${item.date.getFullYear()}-${String(item.date.getMonth() + 1).padStart(2, '0')}`;
      if (!months.has(key))
        months.set(key, {
          month: item.date
            .toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
            .replace(' ', " '"),
          income: 0,
          expenses: 0,
          sort: item.date.getFullYear() * 12 + item.date.getMonth(),
        });
      months.get(key)[item.type === 'Income' ? 'income' : 'expenses'] += item.amount;
    });
    return [...months.values()].sort((a, b) => a.sort - b.sort);
  }, [filteredTransactions]);

  const categoryData = useMemo(() => {
    const categories = new Map();
    filteredTransactions
      .filter((item) => item.type === 'Expense')
      .forEach((item) => {
        categories.set(item.category, (categories.get(item.category) || 0) + item.amount);
      });
    const sorted = [...categories.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
    if (sorted.length <= 5) return sorted;
    return [
      ...sorted.slice(0, 4),
      { name: 'Remaining categories', value: sorted.slice(4).reduce((total, item) => total + item.value, 0) },
    ];
  }, [filteredTransactions]);

  const recentTransactions = [...filteredTransactions].sort((a, b) => b.date - a.date).slice(0, 6);
  const navItems = [
    { label: 'Overview', icon: LayoutDashboard },
    { label: 'Transactions', icon: ReceiptText },
    { label: 'AI Financial Analyst', icon: Sparkles },
    { label: 'Smart Insights', icon: Lightbulb },
    { label: 'Budget Management', icon: PiggyBank },
    { label: 'Financial Goals', icon: Target },
    { label: 'Cash-Flow Forecast', icon: TrendingUp },
    { label: 'Reports', icon: BarChart3 },
    { label: 'Notifications', icon: Bell },
    { label: 'Import Data', icon: Upload },
  ];

  const userName = user?.name || 'User';
  const userInitials = (userName || 'U').slice(0, 2).toUpperCase();
  const userFirstName = userName.split(' ')[0] || 'there';
  const maskedEmail = user?.email ? user.email.replace(/^(.).*(@.*)$/, '$1•••$2') : '';
  const unreadAlerts = alerts.filter((alert) => !alert.is_read);

  return (
    <div className="app-shell">
      <aside id="mobile-navigation" ref={sidebarRef} className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <span className="brand-mark">F</span>
          <span>FinSight</span>
        </div>
        <div className="workspace-switcher">
          <span className="avatar">{userInitials}</span>
          <span>
            <strong>{userName}&apos;s workspace</strong>
            <small className="flex items-center gap-1">
              {emailVisible ? user.email : maskedEmail}
              <button
                className="text-slate-400 hover:text-slate-200"
                onClick={() => setEmailVisible(!emailVisible)}
                aria-label={emailVisible ? 'Hide email' : 'Show email'}
                title={emailVisible ? 'Hide email' : 'Show email'}
              >
                {emailVisible ? <EyeOff size={11} /> : <Eye size={11} />}
              </button>
            </small>
          </span>
          <button
            className="logout-button"
            onClick={onLogout}
            aria-label={demoMode ? 'Leave workspace' : 'Sign out'}
            title={demoMode ? 'Exit demo' : 'Sign out'}
          >
            <LogOut size={17} />
          </button>
        </div>
        <nav className="main-nav" aria-label="Main navigation">
          <p className="eyebrow">Workspace</p>
          {navItems
            .filter((item) => !demoMode || demoViews.includes(item.label))
            .map(({ label, icon: Icon }) => (
              <button
                key={label}
                className={`nav-item ${activeView === label ? 'active' : ''}`}
                onClick={() => {
                  navigate(pathForView(label));
                  setMenuOpen(false);
                }}
              >
                <Icon size={18} />
                <span>{label}</span>
                {label === 'Smart Insights' && unreadAlerts.length > 0 && <span className="nav-dot" />}
              </button>
            ))}
          {!demoMode && (
            <>
              <p className="eyebrow nav-spacer">Manage</p>
              <button
                className={`nav-item ${activeView === 'Settings' ? 'active' : ''}`}
                onClick={() => navigate('/settings')}
              >
                <Settings size={18} />
                <span>Settings</span>
              </button>
            </>
          )}
        </nav>
        <div className="sidebar-footer">
          <Link to="/support" className="help-card">
            <CircleHelp size={18} />
            <div>
              <strong>Need a hand?</strong>
              <span>Visit support</span>
            </div>
            <ArrowUpRight size={15} />
          </Link>
          <span className="version">FinSight v1.0 · Educational use</span>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button
            ref={mobileMenuRef}
            className="icon-button mobile-menu"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
            aria-controls="mobile-navigation"
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="breadcrumb">
            <span>Workspace</span>
            <span>/</span>
            <strong>{activeView}</strong>
          </div>
          {demoMode && (
            <div className="demo-heading" role="status">
              <strong>Demo workspace</strong>
              <span>Four months of sample data</span>
              <button className="secondary-button" onClick={onLogout}>
                Exit demo
              </button>
            </div>
          )}
          <div className="top-actions">
            {!demoMode && (
              <>
                <div className="notification-wrap">
                  <button
                    className="icon-button"
                    aria-label={`Notifications${unreadAlerts.length ? `, ${unreadAlerts.length} unread` : ''}`}
                    onClick={() => {
                      const opening = !notificationsOpen;
                      setNotificationsOpen(opening);
                      if (opening) loadAlerts();
                    }}
                  >
                    <Bell size={19} />
                    {unreadAlerts.length > 0 && <i />}
                  </button>
                  {notificationsOpen && (
                    <div className="popover">
                      <strong>
                        Notifications{unreadAlerts.length > 0 ? ` (${unreadAlerts.length} unread)` : ''}
                      </strong>
                      {alertsError ? (
                        <span role="alert">{alertsError}</span>
                      ) : alerts.length ? (
                        <>
                          {alerts.slice(0, 3).map((alert) => (
                            <button
                              key={alert.id}
                              className="notification-preview"
                              onClick={() => {
                                setNotificationsOpen(false);
                                navigate('/notifications');
                              }}
                            >
                              <b>{alert.title}</b>
                              <span>{alert.message}</span>
                            </button>
                          ))}
                          <button
                            className="text-button"
                            onClick={() => {
                              setNotificationsOpen(false);
                              navigate('/notifications');
                            }}
                          >
                            View all notifications
                          </button>
                        </>
                      ) : (
                        <span>No notifications yet.</span>
                      )}
                    </div>
                  )}
                </div>
                <button
                  className="top-avatar"
                  aria-label="Account settings"
                  onClick={() => navigate('/settings')}
                >
                  {userInitials}
                </button>
              </>
            )}
          </div>
        </header>

        <div className="content-wrap">
          {activeView === 'Overview' && (
            <div className="page-heading">
              <div>
                <p className="kicker">
                  {new Intl.DateTimeFormat('en-US', {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric',
                  }).format(new Date())}
                </p>
                <h1>
                  Hello, {userFirstName}
                  <span className="accent">.</span>
                </h1>
                <p className="subheading">
                  {demoMode
                    ? 'Fictional sample data. Edits disappear on exit or reload.'
                    : 'Here’s what’s happening with your money.'}
                </p>
              </div>
              <button className="primary-button" onClick={() => setShowTransactionForm(true)}>
                <Plus size={17} /> Add transaction
              </button>
            </div>
          )}
          {(activeView === 'Overview' ||
            activeView === 'Expense Analysis' ||
            activeView === 'Monthly Summary') && (
            <div className="toolbar">
              <div className="search-box">
                <Search size={17} />
                <input
                  aria-label="Search transactions"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search transactions"
                />
              </div>
              <select
                value={dateRange}
                onChange={(event) => setDateRange(event.target.value)}
                aria-label="Date range"
              >
                <option>Last 6 months</option>
                <option>Last 12 months</option>
                <option>All time</option>
              </select>
              <button
                className="icon-button"
                aria-label="Transaction filters"
                aria-expanded={filtersOpen}
                disabled={!transactions.length}
                title={transactions.length ? 'Transaction filters' : 'Add transactions to use filters'}
                onClick={() => setFiltersOpen(!filtersOpen)}
              >
                <MoreHorizontal size={19} />
              </button>
              {filtersOpen && transactions.length > 0 && (
                <div className="popover filter-popover">
                  <strong>Filters</strong>
                  <select
                    aria-label="Transaction type"
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                  >
                    <option>All</option>
                    <option>Income</option>
                    <option>Expense</option>
                  </select>
                  <button
                    className="text-button"
                    onClick={() => {
                      setType('All');
                      setQuery('');
                      setDateRange('Last 6 months');
                      setFiltersOpen(false);
                    }}
                  >
                    Reset filters
                  </button>
                </div>
              )}
            </div>
          )}

          <React.Suspense fallback={<LoadingSkeleton />}>
            <div key={activeView} className="view-swap">
              {loading ? (
                <LoadingSkeleton />
              ) : apiError ? (
                <div className="loading-state">
                  <p>{apiError}</p>
                  <button className="secondary-button" onClick={loadTransactions}>
                    Retry
                  </button>
                </div>
              ) : activeView === 'Overview' ? (
                transactions.length === 0 && !demoMode ? (
                  <OverviewEmptyState
                    onAdd={() => setShowTransactionForm(true)}
                    onImport={() => navigate('/import-data')}
                    onDemo={onDemo}
                  />
                ) : (
                  <>
                    <section className="metric-grid" aria-label="Financial summary">
                      <MetricCard
                        label="Net savings"
                        value={metrics.savings}
                        detail="for selected period"
                        icon={Wallet}
                        tone="dark"
                      />
                      <MetricCard
                        label="Income"
                        value={metrics.income}
                        detail="for selected period"
                        icon={ArrowDownRight}
                        tone="green"
                      />
                      <MetricCard
                        label="Expenses"
                        value={metrics.expenses}
                        detail="for selected period"
                        icon={ArrowUpRight}
                        tone="orange"
                      />
                      <div className="metric-card savings-card">
                        <div className="metric-icon">
                          <TrendingUp size={18} />
                        </div>
                        <span className="metric-label">Savings rate</span>
                        <strong className="metric-value">{metrics.rate.toFixed(1)}%</strong>
                        <div className="progress-track">
                          <span style={{ width: `${Math.max(0, Math.min(metrics.rate, 100))}%` }} />
                        </div>
                        <span className="metric-detail">
                          Against a 20% target{' '}
                          <b className={metrics.rate >= 20 ? '' : 'negative'}>
                            {metrics.rate >= 20 ? 'On track' : 'Below target'}
                          </b>
                        </span>
                      </div>
                    </section>

                    <section className="chart-grid">
                      <div className="panel trend-panel">
                        <PanelHeading title="Cash flow" subtitle="Income and expenses over time" />
                        <div className="chart-legend">
                          <span>
                            <i className="legend-income" />
                            Income
                          </span>
                          <span>
                            <i className="legend-expenses" />
                            Expenses
                          </span>
                        </div>
                        <div className="chart-area">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart
                              data={monthlyData}
                              margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                            >
                              <defs>
                                <linearGradient id="incomeFill" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#2f6f68" stopOpacity={0.2} />
                                  <stop offset="100%" stopColor="#2f6f68" stopOpacity={0} />
                                </linearGradient>
                                <linearGradient id="expenseFill" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#d95d39" stopOpacity={0.14} />
                                  <stop offset="100%" stopColor="#d95d39" stopOpacity={0} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid vertical={false} stroke="#e9e9e3" />
                              <XAxis
                                dataKey="month"
                                axisLine={false}
                                tickLine={false}
                                tick={{ fill: '#8b918b', fontSize: 12 }}
                              />
                              <YAxis
                                axisLine={false}
                                tickLine={false}
                                tick={{ fill: '#8b918b', fontSize: 11 }}
                                tickFormatter={(value) => `₹${compactCurrency.format(value)}`}
                              />
                              <Tooltip
                                formatter={(value) => currency.format(value)}
                                contentStyle={{
                                  border: '1px solid #e5e6df',
                                  borderRadius: 8,
                                  boxShadow: '0 8px 20px #26352a14',
                                }}
                              />
                              <Area
                                isAnimationActive={animateCharts}
                                type="monotone"
                                dataKey="income"
                                stroke="#2f6f68"
                                strokeWidth={2.5}
                                fill="url(#incomeFill)"
                              />
                              <Area
                                isAnimationActive={animateCharts}
                                type="monotone"
                                dataKey="expenses"
                                stroke="#d95d39"
                                strokeWidth={2.5}
                                fill="url(#expenseFill)"
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                      <div className="panel category-panel">
                        <PanelHeading
                          title="Where your money goes"
                          subtitle="Spending by category"
                          action={
                            <button className="text-button" onClick={() => navigate('/expense-analysis')}>
                              View details <ArrowUpRight size={14} />
                            </button>
                          }
                        />
                        <div className="donut-wrap">
                          <ResponsiveContainer width="52%" height="100%">
                            <PieChart>
                              <Pie
                                isAnimationActive={animateCharts}
                                data={categoryData}
                                dataKey="value"
                                nameKey="name"
                                innerRadius="63%"
                                outerRadius="90%"
                                paddingAngle={categoryData.length === 1 ? 0 : 3}
                                stroke="none"
                              >
                                {categoryData.map((entry, index) => (
                                  <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />
                                ))}
                              </Pie>
                              <Tooltip formatter={(value) => currency.format(value)} />
                            </PieChart>
                          </ResponsiveContainer>
                          <div className="category-list">
                            {categoryData.slice(0, 5).map((category, index) => (
                              <div className="category-row" key={category.name}>
                                <span>
                                  <i style={{ background: COLORS[index % COLORS.length] }} />
                                  {category.name}
                                </span>
                                <strong>{currency.format(category.value)}</strong>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </section>

                    {transactions.length > 0 && <MoneyTools rows={transactions} />}
                    <MoneyBriefing api={api} transactions={transactions} />
                    <section className="bottom-grid">
                      <div className="panel transactions-panel">
                        <PanelHeading
                          title="Recent transactions"
                          subtitle="Your latest activity"
                          action={
                            <button className="text-button" onClick={() => navigate('/transactions')}>
                              See all <ArrowUpRight size={14} />
                            </button>
                          }
                        />
                        <div className="transaction-list">
                          {recentTransactions.map((transaction) => (
                            <div className="transaction-row" key={transaction.id}>
                              <div className={`transaction-icon ${transaction.type.toLowerCase()}`}>
                                {transaction.type === 'Income' ? (
                                  <ArrowDownRight size={17} />
                                ) : (
                                  <ArrowUpRight size={17} />
                                )}
                              </div>
                              <div className="transaction-main">
                                <strong>{transaction.merchant || transaction.description}</strong>
                                <span>
                                  {transaction.category} ·{' '}
                                  {formatSafeDate(transaction.date, { day: 'numeric', month: 'short' })}
                                </span>
                              </div>
                              <strong className={transaction.type === 'Income' ? 'income-text' : ''}>
                                {transaction.type === 'Income' ? '+' : '-'}
                                {currency.format(transaction.amount)}
                              </strong>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="panel insight-panel">
                        <div className="insight-orbit">
                          <Sparkles size={20} />
                        </div>
                        <p className="kicker">Based on your transactions</p>
                        <h2>{insights[0]?.title || 'Your financial insights'}</h2>
                        <p>
                          {insights[0]?.description ||
                            'Add transactions to see patterns from your financial activity.'}
                        </p>
                        <button
                          className="secondary-button"
                          onClick={() => navigate(demoMode ? '/reports' : '/insights')}
                        >
                          {demoMode ? 'Explore reports' : 'Explore insights'} <ArrowUpRight size={15} />
                        </button>
                      </div>
                    </section>
                  </>
                )
              ) : (
                <FeaturePage
                  view={activeView}
                  transactions={filteredTransactions}
                  allTransactions={transactions}
                  user={user}
                  api={api}
                  rules={rules}
                  demoMode={demoMode}
                  onRefresh={loadTransactions}
                  onLogout={onLogout}
                />
              )}
            </div>
          </React.Suspense>
          {activeView === 'Overview' && !loading && !demoMode && transactions.length <= 5 && (
            <ActivationChecklist userId={user.id} hasTransactions={transactions.length > 0} />
          )}
          <footer className="disclaimer">
            FinSight is an educational financial analysis tool. It does not provide financial advice.
          </footer>
        </div>
      </main>
      {showTransactionForm && (
        <TransactionForm
          rules={rules}
          onClose={() => setShowTransactionForm(false)}
          onSubmit={addTransaction}
        />
      )}
    </div>
  );
}

function OverviewEmptyState({ onAdd, onImport, onDemo }) {
  return (
    <section className="panel empty-hero">
      <p className="kicker">Welcome to FinSight</p>
      <h2>Your financial picture starts here.</h2>
      <p className="empty-hero-copy">
        Add a transaction, import a bank or UPI statement, or explore a clearly labeled demo to see how
        dashboards, budgets, and reports work — before you share any real data.
      </p>
      <div className="empty-hero-actions">
        <button className="primary-button" onClick={onAdd}>
          <Plus size={16} /> Add your first transaction
        </button>
        <button className="secondary-button" onClick={onImport}>
          <Upload size={16} /> Import a statement
        </button>
        <button className="secondary-button" onClick={onDemo}>
          <Sparkles size={16} /> Explore demo data
        </button>
      </div>
      <p className="empty-hero-note">
        Demo data is fictional sample content and is never saved to your account.
      </p>
    </section>
  );
}

function LoadingSkeleton() {
  return (
    <div className="loading-state" role="status" aria-label="Loading your financial picture">
      <div className="skeleton-wrap">
        <div className="skeleton-grid">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton-card" />
          ))}
        </div>
        <div className="skeleton-grid" style={{ gridTemplateColumns: '1.38fr 1fr' }}>
          <div className="skeleton-panel" />
          <div className="skeleton-panel" />
        </div>
        <p className="loading-state-text" style={{ textAlign: 'center', color: '#9aa39b', fontSize: 12 }}>
          Loading your financial picture...
        </p>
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
    if (from === to) {
      setDisplay(to);
      return undefined;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(to);
      return undefined;
    }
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

function MetricCard({ label, value, detail, icon: Icon, tone }) {
  return (
    <div className={`metric-card ${tone}`}>
      <div className="metric-icon">
        <Icon size={18} />
      </div>
      <span className="metric-label">{label}</span>
      <strong className="metric-value">
        <AnimatedNumber value={value} format={(n) => currency.format(n)} />
      </strong>
      <span className="metric-detail">{detail}</span>
    </div>
  );
}
function PanelHeading({ title, subtitle, action }) {
  return (
    <div className="panel-heading">
      <div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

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
  'Import Data': '/import-data',
  'Expense Analysis': '/expense-analysis',
  'Monthly Summary': '/monthly-summary',
  Settings: '/settings',
};

function pathForView(view) {
  return VIEW_ROUTES[view] || '/';
}

function FeaturePage(props) {
  const { view, user, onRefresh, onLogout, api, rules, demoMode, allTransactions } = props;
  const dedicatedViews = {
    Transactions: <TransactionsView api={api} rules={rules} demoMode={demoMode} onRefresh={onRefresh} />,
    'AI Financial Analyst': <AICopilotView />,
    'Budget Management': <BudgetView api={api} />,
    'Smart Insights': <InsightsView />,
    'Financial Goals': <GoalsView api={api} transactions={allTransactions} />,
    'Cash-Flow Forecast': <ForecastView />,
    Reports: <ReportsView api={api} />,
    Notifications: <NotificationsView />,
    Settings: <SettingsView rules={rules} user={user} onLogout={onLogout} />,
  };
  if (view === 'Import Data')
    return <LocalStatement embedded rules={rules} demoMode={demoMode} onRefresh={onRefresh} />;
  if (dedicatedViews[view]) return dedicatedViews[view];
  return <LegacyFeaturePage {...props} />;
}

function LegacyFeaturePage({ view, transactions }) {
  const descriptions = {
    'Expense Analysis': 'Understand your spending by category.',
    'Monthly Summary': 'Review income, expenses, and savings by month.',
  };
  const expenses = transactions.filter((item) => item.type === 'Expense');
  const income = transactions.filter((item) => item.type === 'Income');
  const totalExpenses = expenses.reduce((sum, item) => sum + item.amount, 0);
  const totalIncome = income.reduce((sum, item) => sum + item.amount, 0);
  const categories = [
    ...expenses
      .reduce((map, item) => map.set(item.category, (map.get(item.category) || 0) + item.amount), new Map())
      .entries(),
  ].sort((a, b) => b[1] - a[1]);
  return (
    <div className="feature-view">
      <div className="feature-hero">
        <div>
          <p className="kicker">FinSight workspace</p>
          <h2>{view}</h2>
          <p>{descriptions[view]}</p>
        </div>
      </div>
      {(view === 'Expense Analysis' || view === 'Monthly Summary') && (
        <>
          <div className="feature-stat-grid">
            <div className="panel feature-stat">
              <span>Total income</span>
              <strong>{currency.format(totalIncome)}</strong>
            </div>
            <div className="panel feature-stat">
              <span>Total expenses</span>
              <strong>{currency.format(totalExpenses)}</strong>
            </div>
            <div className="panel feature-stat">
              <span>Net savings</span>
              <strong>{currency.format(totalIncome - totalExpenses)}</strong>
            </div>
          </div>
          <div className="panel">
            <PanelHeading
              title={view === 'Monthly Summary' ? 'Monthly summary' : 'Spending by category'}
              subtitle="Based on your transactions"
            />
            {view === 'Monthly Summary'
              ? [
                  ...transactions.reduce((map, row) => {
                    const d = row.date instanceof Date ? row.date : new Date(row.date);
                    const key = localMonthKey(d);
                    const v = map.get(key) || { income: 0, expenses: 0 };
                    v[row.type === 'Income' ? 'income' : 'expenses'] += row.amount;
                    map.set(key, v);
                    return map;
                  }, new Map()),
                ]
                  .sort(([a], [b]) => b.localeCompare(a))
                  .map(([month, v]) => (
                    <div className="feature-bar" key={month}>
                      <div>
                        <span>{month}</span>
                        <strong>
                          Income {currency.format(v.income)} &middot; Expenses {currency.format(v.expenses)}{' '}
                          &middot; Savings {currency.format(v.income - v.expenses)}
                        </strong>
                      </div>
                    </div>
                  ))
              : categories.map(([name, amount], i) => (
                  <div className="feature-bar" key={name}>
                    <div>
                      <span>{name}</span>
                      <strong>{currency.format(amount)}</strong>
                    </div>
                    <i>
                      <b
                        style={{
                          width: `${Math.max(4, (amount / (categories[0]?.[1] || 1)) * 100)}%`,
                          background: COLORS[i % COLORS.length],
                        }}
                      />
                    </i>
                  </div>
                ))}
          </div>
        </>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <HashRouter>
    <ToastProvider>
      <Root />
    </ToastProvider>
  </HashRouter>,
);
