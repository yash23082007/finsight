import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Circle, X } from 'lucide-react';
import api from '../api';
import { useToast } from './Toast';



export default function ActivationChecklist({ userId, hasTransactions }) {
  const DISMISS_KEY = 'finsight-checklist-dismissed.'+userId;
  const [imported,setImported] = useState(false);
  const toast = useToast();
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
  });
  const [budgetCount, setBudgetCount] = useState(0);
  const [goalCount, setGoalCount] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    if (dismissed) return;
    api.get('/import/batches').then(({data})=>setImported(data.some(batch=>batch.inserted_records>0 && batch.status !== 'rolled_back'))).catch(()=>{});
    api.get('/budgets').then((res) => setBudgetCount(res.data.length)).catch(() => toast.error('Could not check your budgets.'));
    api.get('/goals').then((res) => setGoalCount(res.data.length)).catch(() => toast.error('Could not check your goals.'));
  }, [dismissed]);

  if (dismissed) return null;

  const steps = [
    { label: 'Add your first transaction or income', done: hasTransactions, action: () => navigate('/transactions') },
    { label: 'Import a bank or UPI statement', done: imported, action: () => navigate('/import-data') },
    { label: 'Set a monthly category budget', done: budgetCount > 0, action: () => navigate('/budget') },
    { label: 'Create a savings goal', done: goalCount > 0, action: () => navigate('/goals') },
  ];
  const completed = steps.filter((s) => s.done).length;

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
    setDismissed(true);
  };

  return (
    <section className="panel checklist-panel" aria-label="Getting started">
      <div className="panel-heading">
        <div>
          <h2>Get the most from FinSight</h2>
          <p>{completed} of {steps.length} steps done — start with whichever fits your money routine.</p>
        </div>
        <button className="icon-button" onClick={dismiss} aria-label="Dismiss checklist" title="Dismiss">
          <X size={16} />
        </button>
      </div>
      <ul className="checklist-list">
        {steps.map((step) => (
          <li key={step.label}>
            <button className={`checklist-step ${step.done ? 'done' : ''}`} onClick={step.action}>
              {step.done ? <CheckCircle2 size={16} className="text-emerald-600" /> : <Circle size={16} className="text-slate-300" />}
              <span>{step.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
