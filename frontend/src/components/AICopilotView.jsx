import React, { useState, useRef, useEffect } from 'react';
import { Send, Sparkles, Bot, User, CheckCircle2, AlertCircle } from 'lucide-react';
import api, { formatApiError } from '../api';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

const EVIDENCE_SKIP_KEYS = new Set([
  'recent_transactions', 'all_categories', 'categories', 'monthly', 'transactions', 'projections',
]);
const MONEY_KEY = /amount|income|expense|saving|cash_flow|remainder|total|purchase/;

function formatEvidenceValue(key, value) {
  if (value == null) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    if (MONEY_KEY.test(key)) return currency.format(value);
    return value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }
  return String(value);
}

function EvidenceDetails({ evidence }) {
  if (!evidence || typeof evidence !== 'object') return null;
  const rows = [];
  for (const [key, value] of Object.entries(evidence)) {
    if (value == null || EVIDENCE_SKIP_KEYS.has(key)) continue;
    if (typeof value === 'object' && !Array.isArray(value)) {
      for (const [subKey, subValue] of Object.entries(value)) {
        if (subValue == null || typeof subValue === 'object') continue;
        rows.push([`${key} · ${subKey}`, subValue]);
      }
      continue;
    }
    if (typeof value === 'object') continue;
    rows.push([key, value]);
  }
  if (!rows.length) return null;
  return (
    <details className="mt-2 rounded-md border border-slate-200/70 bg-white/70 px-2.5 py-1.5">
      <summary className="cursor-pointer text-[10px] font-bold text-indigo-600 select-none">
        Evidence & calculation
      </summary>
      <dl className="mt-1.5 space-y-1">
        {rows.slice(0, 10).map(([key, value]) => (
          <div key={key} className="flex items-baseline justify-between gap-3 text-[10px]">
            <dt className="text-slate-500 capitalize">{key.replace(/_/g, ' ')}</dt>
            <dd className="font-semibold text-slate-800 text-right">{formatEvidenceValue(key, value)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-[9px] text-slate-400">
        Computed deterministically from your recorded transactions — estimates, not financial advice.
      </p>
    </details>
  );
}

const DEFAULT_SUGGESTIONS = [
  'Where did my money go this month?',
  'Detect unusual spending transactions',
  'Can I afford a ₹25,000 purchase?',
  'Estimate my next month cash flow',
  'What is my biggest expense category?',
];

export default function AICopilotView() {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: "Hello! I am your FinSight AI Financial Analyst. I inspect your verified financial records with deterministic Python calculations rather than guessing numbers. How can I assist you with your spending, cash flow, or affordability today?",
      tool: null,
      followups: DEFAULT_SUGGESTIONS.slice(0, 3),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(false);
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading]);

  const sendMessage = async (textToSend) => {
    const text = (textToSend || input).trim();
    if (!text || loadingRef.current) return;
    loadingRef.current = true;

    const userMessage = { role: 'user', text };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setLoading(true);

    try {
      const res = await api.post('/ai/copilot', {
        message: text,
        history: messages.slice(-4).map((m) => ({ role: m.role, content: m.text })),
      });

      const assistantMessage = {
        role: 'assistant',
        text: res.data.reply,
        tool: res.data.tool_called,
        evidence: res.data.evidence,
        followups: res.data.suggested_followups || [],
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: formatApiError(err, 'Could not complete the financial analysis. Please try again.'),
          isError: true,
        },
      ]);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      <div className="panel p-4 flex items-center justify-between border-indigo-100 bg-indigo-50/40">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white grid place-items-center">
            <Sparkles size={16} />
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900">FinSight AI Financial Co-Pilot</h3>
            <p className="text-[11px] text-slate-500">
              Every figure is computed from your records by deterministic rules; AI only phrases the explanation.
              Expand &quot;Evidence&quot; on any answer to inspect the exact records behind it.
            </p>
          </div>
        </div>
      </div>

      {/* Suggested Quick Prompts */}
      <div className="chips-row">
        {DEFAULT_SUGGESTIONS.map((s, i) => (
          <button
            key={i}
            onClick={() => sendMessage(s)}
            className="chip-btn flex items-center gap-1.5"
            disabled={loading}
          >
            <span>✨</span> {s}
          </button>
        ))}
      </div>

      {/* Chat Messages Container */}
      <div className="chat-container">
        <div className="chat-messages">
          {messages.map((m, idx) => (
            <div key={idx} className={`chat-bubble ${m.role} ${m.isError ? 'border-rose-300 bg-rose-50' : ''}`}>
              <div className="flex items-center gap-2 mb-1.5 font-semibold text-[11px] opacity-75">
                {m.role === 'user' ? <User size={13} /> : <Bot size={13} />}
                <span>{m.role === 'user' ? 'You' : 'FinSight Analyst'}</span>
              </div>

              {m.tool && (
                <div className="tool-badge">
                  <CheckCircle2 size={12} /> Executed tool: <code>{m.tool}()</code>
                </div>
              )}

              <div className="whitespace-pre-line text-xs">
                {m.text.split('**').map((part, i) =>
                  i % 2 === 1 ? <strong key={i} className="font-semibold">{part}</strong> : part
                )}
              </div>

              {m.evidence && <EvidenceDetails evidence={m.evidence} />}

              {/* Contextual Follow-up chips */}
              {m.followups && m.followups.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-200/50 flex flex-wrap gap-1.5">
                  <span className="text-[10px] text-slate-500 w-full mb-1">Suggested follow-ups:</span>
                  {m.followups.map((f, fi) => (
                    <button
                      key={fi}
                      onClick={() => sendMessage(f)}
                      className="text-[10px] py-1 px-2.5 rounded-full bg-white border border-slate-200 hover:border-indigo-400 text-slate-700 font-medium transition"
                    >
                      {f} →
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="chat-bubble assistant">
              <div className="flex items-center gap-2 text-xs text-indigo-600 font-medium">
                <Sparkles size={14} className="animate-spin" />
                Querying financial database and executing analytical tools...
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Chat Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="chat-input-area"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about your expenses, budgets, cash flow projections, or affordability..."
            className="form-input text-xs"
            disabled={loading}
          />
          <button type="submit" disabled={loading || !input.trim()} className="primary-button text-xs px-4">
            <Send size={14} /> Send
          </button>
        </form>
      </div>
    </div>
  );
}
