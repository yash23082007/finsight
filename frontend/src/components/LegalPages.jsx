import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';

export const SUPPORT_EMAIL = 'support@finsight.app';

export const LEGAL_PAGES = {
  '/privacy': { title: 'Privacy Policy', updated: 'December 30, 2026' },
  '/terms': { title: 'Terms of Service', updated: 'December 30, 2026' },
  '/support': { title: 'Support', updated: 'December 30, 2026' },
};

function LegalShell({ title, updated, children }) {
  const navigate = useNavigate();
  return (
    <div className="legal-shell">
      <div className="legal-card">
        <button className="text-button mb-5" onClick={()=>window.history.state?.idx ? navigate(-1) : navigate("/")}>← Back</button><div className="auth-brand"><span className="brand-mark">F</span><strong>FinSight</strong></div>
        <p className="kicker">Legal & support</p>
        <h1>{title}</h1>
        <p className="legal-updated">Last updated: {updated}</p>
        <div className="legal-body">{children}</div>
        <nav className="legal-nav" aria-label="Legal pages">
          <NavLink to="/privacy">Privacy</NavLink>
          <span aria-hidden="true">·</span>
          <NavLink to="/terms">Terms</NavLink>
          <span aria-hidden="true">·</span>
          <NavLink to="/support">Support</NavLink>
          <span aria-hidden="true">·</span>
          <Link to="/">Back to app</Link>
        </nav>
      </div>
    </div>
  );
}

function PrivacyPage() {
  return (
    <LegalShell title="Privacy Policy" updated="December 30, 2026">
      <p>FinSight is designed so that your financial records stay yours. This policy explains what we store, why, and how to remove it.</p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Account details:</strong> your name and email address, used to sign you in.</li>
        <li><strong>Financial records you provide:</strong> transactions you enter manually or import from statement files (CSV, Excel, or PDF), plus budgets, savings goals, and alerts you create.</li>
        <li><strong>Session cookie:</strong> a signed, HttpOnly cookie that keeps you signed in. It expires after 30 days and is cleared when you sign out or delete your account.</li>
      </ul>

      <h2>What we never ask for</h2>
      <ul>
        <li>Bank account passwords, PINs, or OTPs.</li>
        <li>Access to your bank accounts through SMS reading or screen scraping.</li>
        <li>Selling or sharing your financial data with third parties for advertising.</li>
      </ul>

      <h2>How statement imports work</h2>
      <p>The local tool reads CSVs and text PDFs in your browser. PDF passwords stay in memory. Choosing to remember a category saves the merchant or VPA and category in this browser until you clear rules. Anyone using this browser profile may be able to read them. Downloaded files remain on your device.</p>
      <p>Transactions → Import Statement uploads the file for server processing. Import Data sends only the reviewed rows if you explicitly choose to save them to your account. We show you a preview and require confirmation before anything is saved. Where supported, an import batch can be rolled back without touching unrelated transactions. Export your history from Settings → Export Backup (CSV).</p>

      <h2>How we store and protect data</h2>
      <ul>
        <li>Passwords are hashed with PBKDF2-SHA256; we never store them in readable form.</li>
        <li>All traffic is encrypted in transit (HTTPS).</li>
        <li>Data is stored in a managed MongoDB database operated for FinSight, hosted on Render.</li>
        <li>Every record is scoped to your account; no user can read another user&apos;s data.</li>
      </ul>

      <h2>Analytics</h2>
      <p>We do not run third-party advertising or behavioral trackers. Operational logs contain request metadata, not transaction descriptions, account numbers, or statement contents.</p>

      <h2>Retention and deletion</h2>
      <p>You can delete your account at any time from <strong>Settings → Delete account</strong>. This permanently removes your profile and all associated transactions, budgets, goals, alerts, and billing records. Export your data first if you want a copy. For other deletion or access requests, email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>

      <h2>Changes</h2>
      <p>If this policy changes, the updated version will be posted on this page with a new &quot;Last updated&quot; date.</p>
    </LegalShell>
  );
}

function TermsPage() {
  return (
    <LegalShell title="Terms of Service" updated="December 30, 2026">
      <h2>The service</h2>
      <p>FinSight is an educational personal-finance tool. It helps you record, import, and visualize your own financial data and surfaces rule-based insights calculated from that data.</p>

      <h2>Not financial advice</h2>
      <p>FinSight does not provide financial, investment, tax, or legal advice, and nothing in the app is a recommendation to buy, sell, or move money. Figures shown are calculations over the records you have entered or imported — they are not verified account balances. Always verify important decisions with a qualified professional.</p>

      <h2>Accuracy of imports and insights</h2>
      <p>Automatic categorization, recurring-payment detection, anomaly flags, forecasts, and health scores are heuristic. They can be wrong. Review imported rows and correct categories before relying on totals. A &quot;recurring payment&quot; is a candidate, not a confirmed subscription; a health score is not a credit score.</p>

      <h2>Your responsibilities</h2>
      <ul>
        <li>Only import statements and data you are authorized to use.</li>
        <li>Keep your password confidential; you are responsible for activity under your account.</li>
        <li>Do not attempt to access other users&apos; data, probe the service, or interfere with its operation.</li>
      </ul>

      <h2>Availability</h2>
      <p>The service is provided on a best-effort basis, including during its beta period. We may change, suspend, or discontinue features with reasonable notice where practical.</p>

      <h2>Contact</h2>
      <p>Questions about these terms: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>
    </LegalShell>
  );
}

function SupportPage() {
  return (
    <LegalShell title="Support" updated="December 30, 2026">
      <h2>Get help</h2>
      <p>Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. Please include your account email and a description of the problem. <strong>Never send passwords, OTPs, PINs, or full statement files containing account numbers.</strong></p>

      <h2>Export your data</h2>
      <p>Signed in? Go to <strong>Settings → Export Backup (CSV)</strong> to download your transaction history. For a complete copy before closing your account, export first, then use <strong>Settings → Delete account</strong>.</p>

      <h2>Importing statements</h2>
      <ul>
        <li>Supported today: CSV files with <code>date, description, amount, type</code> columns (Excel and text-based PDF import are also handled where parseable).</li>
        <li>Use Import Data for local CSV or text PDF review. Use Transactions → Import Statement for server processing including Excel. Check warnings and totals before saving.</li>
        <li>A sample CSV is available on the Import Data page.</li>
        <li>Re-importing the same file skips duplicate rows.</li>
      </ul>

      <h2>Account deletion</h2>
      <p><strong>Settings → Delete account</strong> permanently removes your profile, transactions, budgets, goals, alerts, and billing records. This cannot be undone — export first if needed.</p>

      <h2>Known limitations</h2>
      <ul>
        <li>Forecasts need at least three months of transaction history.</li>
        <li>Insights, health scores, and recurring-payment detection are heuristic estimates.</li>
        <li>Paid plans are not yet purchasable; checkout is disabled until billing is verified.</li>
      </ul>
    </LegalShell>
  );
}

export default function PublicPage({ page }) {
  if (page === '/privacy') return <PrivacyPage />;
  if (page === '/terms') return <TermsPage />;
  if (page === '/support') return <SupportPage />;
  return null;
}
