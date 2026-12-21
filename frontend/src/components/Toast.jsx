import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { CheckCircle, AlertTriangle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef({});

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    clearTimeout(timers.current[id]);
    delete timers.current[id];
  }, []);

  const push = useCallback((message, kind = 'info', duration = 4500, action = null) => {
    const id = nextId++;
    setToasts((prev) => [...prev.slice(-4), { id, message, kind, action }]);
    timers.current[id] = setTimeout(() => dismiss(id), duration);
  }, [dismiss]);

  const api = {
    success: (msg, action) => push(msg, 'success', 6000, action),
    error: (msg) => push(msg, 'error', 7000),
    info: (msg, action) => push(msg, 'info', 5000, action),
  };

  const icons = { success: CheckCircle, error: AlertTriangle, info: Info };
  const styles = {
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    error: 'border-rose-200 bg-rose-50 text-rose-800',
    info: 'border-slate-200 bg-white text-slate-700',
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-sm" role="status" aria-live="polite">
        {toasts.map((t) => {
          const Icon = icons[t.kind] || Info;
          return (
            <div key={t.id} className={`toast-card flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs shadow-lg ${styles[t.kind]}`}>
              <Icon size={15} className="mt-0.5 shrink-0" />
              <span className="flex-1">{t.message}</span>
              {t.action && (
                <button
                  onClick={() => { t.action.onClick(); dismiss(t.id); }}
                  className="font-bold underline underline-offset-2 hover:opacity-80"
                >
                  {t.action.label}
                </button>
              )}
              <button onClick={() => dismiss(t.id)} className="opacity-60 hover:opacity-100" aria-label="Dismiss notification">
                <X size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    // Safe fallback so components still work if provider is missing
    return { success: (m) => console.log(m), error: (m) => console.error(m), info: (m) => console.log(m) };
  }
  return ctx;
}
