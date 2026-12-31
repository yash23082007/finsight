import React, { useMemo, useRef, useState, useEffect } from 'react';
import { Download, Repeat2, Share2 } from 'lucide-react';
import { detectPatterns, spendingCard } from '../moneyTools';
import Modal from './Modal';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
function paint(canvas, data) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#18392f';
  ctx.fillRect(0, 0, 1080, 1350);
  for (let r = 130; r < 550; r += 55) {
    ctx.beginPath();
    ctx.strokeStyle = '#295144';
    ctx.lineWidth = 3;
    ctx.arc(1060, 410, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  function line(text, y, size, color = '#fff', weight = 700) {
    ctx.fillStyle = color;
    ctx.font = weight + ' ' + size + 'px Arial, sans-serif';
    ctx.fillText(text, 80, y, 920);
  }
  line('FinSight   /   Spending health', 125, 42);
  line(data.month, 240, 48, '#bbd9c8', 400);
  line(data.saved, 485, 162, '#ffac87');
  line('of recorded income saved', 555, 42, '#d8eee4', 400);
  line('TOP SHARE OF SPENDING', 735, 30, '#a0c8b4');
  line(data.top, 820, 66);
  line('POSITIVE SAVINGS STREAK', 965, 30, '#a0c8b4');
  line(data.streak + ' month' + (data.streak === 1 ? '' : 's'), 1050, 66);
  ctx.fillStyle = '#739d88';
  ctx.fillRect(80, 1140, 920, 2);
  line(
    data.income === undefined
      ? 'Monthly recap   /   Recorded activity only'
      : 'Income ' + inr.format(data.income) + '    Expenses ' + inr.format(data.expenses),
    1240,
    39,
    '#d8eee4',
    400,
  );
}

function Wrapped({ rows, onClose }) {
  const canvas = useRef(null);
  const months = useMemo(
    () =>
      [...new Set(rows.map((r) => +new Date(r.date.getFullYear(), r.date.getMonth(), 1)))].sort(
        (a, b) => b - a,
      ),
    [rows],
  );
  const [month, setMonth] = useState(months[0]);
  const [amounts, setAmounts] = useState(false);
  const data = useMemo(() => spendingCard(rows, new Date(month), amounts), [rows, month, amounts]);
  useEffect(() => paint(canvas.current, data), [data]);
  const download = () => {
    const link = document.createElement('a');
    link.href = canvas.current.toDataURL('image/png');
    link.download = 'finsight-month.png';
    link.click();
  };
  return (
    <Modal title="Spending health card" onClose={onClose}>
      <section className="modal-card space-y-4 text-sm">
        <div className="modal-header">
          <h2>Spending health card</h2>
          <button onClick={onClose}>Close</button>
        </div>
        <select
          className="form-input"
          aria-label="Card month"
          value={month}
          onChange={(e) => setMonth(Number(e.target.value))}
        >
          {months.map((m) => (
            <option key={m} value={m}>
              {new Date(m).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
            </option>
          ))}
        </select>
        <canvas
          width={1080}
          height={1350}
          className="mx-auto rounded-xl w-72 max-w-full"
          ref={canvas}
          aria-label={
            data.month +
            ', ' +
            data.saved +
            ' saved, ' +
            data.top +
            ', ' +
            data.streak +
            ' months of positive savings'
          }
        />
        <label className="block">
          <input type="checkbox" checked={amounts} onChange={(e) => setAmounts(e.target.checked)} /> Include
          income and expenses in rupees
        </label>
        <p className="text-xs text-slate-600">
          Custom category names appear as Other. Review your card before sharing.
        </p>
        <button className="primary-button" onClick={download}>
          <Download size={15} /> Download PNG
        </button>
      </section>
    </Modal>
  );
}

export default function MoneyTools({ rows }) {
  const patterns = useMemo(() => detectPatterns(rows), [rows]);
  const [open, setOpen] = useState(false);
  const [share, setShare] = useState(false);
  return (
    <section className="bottom-grid text-sm">
      <div className="panel">
        <p className="kicker flex gap-2">
          <Repeat2 size={14} /> Subscription & UPI leak detector
        </p>
        <button className="text-left font-bold" aria-expanded={open} onClick={() => setOpen(!open)}>
          {patterns.length
            ? inr.format(patterns.reduce((a, p) => a + p.yearly, 0)) +
              ' per year in potential repeat spending'
            : 'No repeating patterns yet'}
          <span className="text-button ml-2">{open ? 'Hide details' : 'Review patterns'}</span>
        </button>
        {open && (
          <div className="mt-3 space-y-3 text-xs">
            {patterns.map((p) => (
              <div key={p.name} className="flex flex-wrap justify-between gap-2 border-t pt-2">
                <span className="break-all">
                  {p.name} · {p.kind} × {p.count}
                </span>
                <strong>{inr.format(p.yearly)}/yr</strong>
              </div>
            ))}
            <p>
              Estimates use the last four calendar months including this month. Bills repeat at similar dates
              and amounts for at least three consecutive months. Small UPI payments of ₹250 or less occur on
              at least five days. Bills use the monthly average × 12. UPI totals use the daily average over
              the window × 365. These may include essential spending.
            </p>
          </div>
        )}
      </div>
      <div className="panel">
        <p className="kicker flex gap-2">
          <Share2 size={14} /> Monthly recap
        </p>
        <button className="text-button" onClick={() => setShare(true)}>
          Create a spending health card ↗
        </button>
        <p className="mt-1 text-xs text-slate-600">Percentages and streaks. Amounts are hidden by default.</p>
      </div>
      {share && <Wrapped rows={rows} onClose={() => setShare(false)} />}
    </section>
  );
}
