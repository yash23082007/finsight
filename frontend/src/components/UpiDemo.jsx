import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, RotateCcw } from 'lucide-react';
import example from '../../public/data/upi-demo.csv?raw';
import { parseCsv } from '../statements';

// Run the same reconciliation as the reader, with one fictional payment omitted.
const original = parseCsv(example);
const incomplete = parseCsv(example.split(/\r?\n/).filter(line => !line.includes('cafe@demo/104')).join('\n'));
const gap = Math.abs(incomplete.difference);
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export default function UpiDemo() {
  const [guess, setGuess] = useState(null);
  const solved = guess === gap;
  const statement = solved ? original : incomplete;
  const calculated = statement.closing - statement.difference;
  return (
    <main className="upi-demo">
      <header className="flex justify-between items-center gap-3">
        <Link className="flex items-center gap-2 text-xl font-bold" to="/">
          <span className="brand-mark">F</span> FinSight
        </Link>
        <span className="text-xs font-semibold text-slate-600">Fictional statement</span>
      </header>
      <h1>{solved ? 'You found the missing payment.' : 'One UPI payment is missing.'}</h1>
      <p className="text-slate-600">
        {solved ? 'The café payment is back in the export. Both balances now agree.' :
          'A payment dropped out of this CSV. How much was it?'}
      </p>
      <section className="upi-balances" aria-label="Closing balances">
        <div>Bank statement<strong>{money.format(statement.closing)}</strong></div>
        <div>CSV total<strong>{money.format(calculated)}</strong></div>
      </section>
      <div aria-live="polite">
        {solved ? (
          <div className="upi-result">
            <CheckCircle2 size={22} />
            <div><strong>{statement.status}</strong><p>₹85 restored · {money.format(statement.difference)} difference</p></div>
            <button className="ml-auto" aria-label="Try again" onClick={() => setGuess(null)}><RotateCcw size={19} /></button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3">
              {[420, 85, 1410].map(amount => (
                <button key={amount} className="upi-choice" onClick={() => setGuess(amount)}>
                  {money.format(amount)}
                </button>
              ))}
            </div>
            {guess !== null && <p className="mt-3 text-sm text-orange-900">{money.format(guess)} is too much. Subtract the bank balance from the CSV total.</p>}
          </>
        )}
      </div>
      <section className="upi-ledger" aria-label="Example transactions">
        <div><span>1 Nov</span>Opening balance<b>{money.format(statement.opening)}</b></div>
        {statement.rows.map(row => (
          <div key={row.date} className={row.date.endsWith('-06') ? 'restored' : ''}>
            <span>{Number(row.date.slice(-2))} Nov</span>
            {row.description.startsWith('UPI/') ? row.description.split('/')[1] : row.description}
            <b>{row.type === 'Income' ? '+' : '−'}{money.format(row.amount)}</b>
          </div>
        ))}
      </section>
      <Link to="/local" className="primary-button w-full justify-center">
        Check your own statement <ArrowRight size={17} />
      </Link>
      <p className="text-xs text-center mt-3 text-slate-600">No sign-in. CSV and text PDF files stay in your browser.</p>
    </main>
  );
}
