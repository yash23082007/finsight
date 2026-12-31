import React, { useState } from 'react';
import { ArrowUpRight, Eye, EyeOff, ShieldCheck, LogIn } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api, { formatApiError } from '../api';
import { SUPPORT_EMAIL } from './LegalPages';

const _SIGNUP_CONFLICT_MESSAGE = 'Could not complete signup. Sign in if you have an account, or try another email.';

function Brand() {
  return (
    <Link className="auth-brand" to="/">
      <span className="brand-mark">F</span>
      <strong>FinSight</strong>
    </Link>
  );
}

const links = (
  <nav className="auth-legal">
    <Link to="/privacy">Privacy</Link>
    <Link to="/terms">Terms</Link>
    <Link to="/support">Support</Link>
  </nav>
);

export function Landing({ onDemo, unavailable }) {
  return (
    <main className="landing">
      <header>
        <Brand />
        <nav className="flex items-center gap-5">
          <Link className="text-button" to="/login">
            Sign in
          </Link>
          <Link className="secondary-button" to="/signup">
            Create account
          </Link>
        </nav>
      </header>
      <section>
        <div>
          <p className="kicker">Personal finance for India</p>
          <h1>
            Where did your
            <br />
            money <em>go?</em>
          </h1>
          <p className="intro">
            Spot recurring bills, add up small UPI payments and see how soon you could reach your next savings
            goal.
          </p>
          <div className="flex flex-wrap gap-3">
            <button className="primary-button" onClick={onDemo}>
              Explore Demo Workspace <ArrowUpRight size={17} />
            </button>
            <Link className="secondary-button" to="/local">
              <ShieldCheck size={17} /> Analyse a statement locally
            </Link>
          </div>
          <p className="mt-4 text-xs text-slate-600">
            No sign-in required. Local CSV and PDF files stay in this browser.
          </p>
          <div className="mt-5">
            <Link className="text-button" style={{ padding: 0 }} to="/upi">
              Can you spot the missing UPI payment? →
            </Link>
          </div>
          {unavailable && (
            <p role="status" className="form-error">
              Account service unavailable. You can still use the demo and local tools.
            </p>
          )}
        </div>
        <aside className="preview-card">
          <div className="flex justify-between text-xs">
            <strong>Monthly overview</strong>
            <span>Sample · INR</span>
          </div>
          <p className="mt-8 text-sm">Net savings</p>
          <strong className="text-4xl">₹32,400</strong>
          <svg viewBox="0 0 350 150" role="img" aria-label="Sample savings trend across four months">
            {[30, 80, 130].map((y) => (
              <path key={y} d={'M0 ' + y + 'h350'} stroke="#ffffff24" strokeDasharray="4 5" />
            ))}
            <path
              d="M5 114 C52 114 64 60 117 60 S179 87 230 87 S295 23 345 23"
              fill="none"
              stroke="#a5dec9"
              strokeWidth="4"
            />
            {[
              [5, 114],
              [117, 60],
              [230, 87],
              [345, 23],
            ].map(([x, y]) => (
              <circle key={x} cx={x} cy={y} r="5" fill="#ff966e" />
            ))}
          </svg>
          <div className="flex justify-between">
            <span>
              Income <b>₹90,000</b>
            </span>
            <span>
              Expenses <b>₹57,600</b>
            </span>
            <span>
              Saved <b>36%</b>
            </span>
          </div>
        </aside>
      </section>
      {links}
    </main>
  );
}

export function AuthScreen({ signup, onAuthenticated }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    data.email = data.email.trim();
    if (signup) data.name = data.name.trim();
    if (signup && data.name.length < 2) return setError('Enter at least two characters for your name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) return setError('Enter a valid email address.');
    if (!data.password) return setError('Enter your password.');
    if (signup && data.password.length < 8) return setError('Use at least 8 characters for your password.');
    setBusy(true);
    setError('');
    try {
      const result = await api.post(signup ? '/auth/signup' : '/auth/login', data);
      onAuthenticated(result.data.user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(
        formatApiError(
          err,
          signup ? 'Could not create account. Please try again.' : 'Could not sign in. Please try again.'
        )
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Brand />
        <h1>{signup ? 'Create your account' : 'Welcome back.'}</h1>
        <p className="auth-copy">
          {signup
            ? 'Start tracking your spending and set your first savings goal.'
            : 'Sign in to review your latest transactions and goals.'}
        </p>
        <form onSubmit={submit} onInput={() => setError('')} noValidate className="auth-form">
          {signup && (
            <label htmlFor="name">
              Full name
              <input id="name" name="name" autoComplete="name" required maxLength={80} />
            </label>
          )}
          <label htmlFor="email">
            Email address
            <input
              id="email"
              name="email"
              autoComplete="email"
              type="email"
              required
              defaultValue={location.state?.email || ''}
            />
          </label>
          <div className="relative">
            <label htmlFor="password">Password{signup && ' (8+ characters)'}</label>
            <input
              required
              type={show ? 'text' : 'password'}
              name="password"
              id="password"
              maxLength={128}
              minLength={signup ? 8 : undefined}
              autoComplete={signup ? 'new-password' : 'current-password'}
            />
            <button
              className="eye"
              type="button"
              aria-label={show ? 'Hide password' : 'Show password'}
              onClick={() => setShow(!show)}
            >
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {signup ? (
            <p>
              By creating an account you agree to the <Link to="/terms">Terms</Link> and acknowledge the{' '}
              <Link to="/privacy">Privacy Policy</Link>.
            </p>
          ) : (
            <details>
              <summary>Forgot password?</summary>Automatic reset emails are unavailable. Contact{' '}
              <a href={'mailto:' + SUPPORT_EMAIL}>{SUPPORT_EMAIL}</a> for account help. Never send your
              password.
            </details>
          )}
          {error === _SIGNUP_CONFLICT_MESSAGE ? (
            <p role="alert" className="form-error conflict-error">
              That email is already registered.{' '}
              <button
                type="button"
                className="signin-instead"
                disabled={busy}
                onClick={() => navigate('/login', { state: { email: document.getElementById('email').value } })}
              >
                Sign in instead <LogIn size={14} />
              </button>
            </p>
          ) : error ? (
            <p role="alert" className="form-error">
              {error}
            </p>
          ) : null}
          <button className="primary-button auth-submit" disabled={busy}>
            {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">
          {signup ? 'Already have an account?' : 'New to FinSight?'}{' '}
          <button type="button" disabled={busy} onClick={() => navigate(signup ? '/login' : '/signup')}>
            {signup ? 'Sign in' : 'Create an account'}
          </button>
        </p>
        {links}
      </section>
    </main>
  );
}
