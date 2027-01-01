import { useState } from 'react';
import { Sheet } from './ui.jsx';
import { parseBirthday, birthdayLabel, daysInMonth } from './birthday.js';
import { burst } from './fx.js';

const MONTHS = ['⛄', '💝', '🌷', '🌦️', '🌼', '🏖️', '🍉', '🌻', '🍂', '🎃', '🍁', '🎄'];
const monthName = (i) => new Date(2000, i, 1).toLocaleDateString([], { month: 'short' });
const pad = (n) => String(n).padStart(2, '0');

// Month, then day, then year: three taps, with a cake that fills in as you go.
export default function BirthdayPicker({ value, hideYear, onDone, onClose }) {
  const start = parseBirthday(value);
  const now = new Date();
  const [month, setMonth] = useState(start?.month || 0);
  const [day, setDay] = useState(start?.day || 0);
  const [year, setYear] = useState(start?.year || 0);
  const [decade, setDecade] = useState(Math.floor((start?.year || 2000) / 10) * 10);
  const [hide, setHide] = useState(hideYear);
  const [step, setStep] = useState(0);

  const days = month ? daysInMonth(year || 2000, month) : 31;
  const date = month && day && year ? `${year}-${pad(month)}-${pad(Math.min(day, days))}` : '';
  const future = date && new Date(year, month - 1, day) > now;
  const preview = date ? birthdayLabel(hide ? '--' + date.slice(5) : date)
    : [day || '??', month ? monthName(month - 1) : '???', hide ? '' : year || '????'].join(' ');

  return <Sheet onClose={onClose} label="Choose your birthday">
    <div className="cake" aria-hidden="true"><span key={preview}>🎂</span></div>
    <b className="cake-date">{preview}</b>
    <div className="steps">
      {['Month', 'Day', 'Year'].map((name, i) => <button key={name} type="button" className={step === i ? 'on' : ''} onClick={() => setStep(i)}>{name}</button>)}
    </div>
    <div className="picker" key={step + '-' + decade}>
      {step === 0 && <div className="months">
        {MONTHS.map((icon, i) => <button key={i} type="button" className={month === i + 1 ? 'on' : ''}
          onClick={() => { setMonth(i + 1); setStep(1); }}><i>{icon}</i>{monthName(i)}</button>)}
      </div>}
      {step === 1 && <div className="days">
        {Array.from({ length: days }, (_, i) => <button key={i} type="button" className={day === i + 1 ? 'on' : ''}
          onClick={() => { setDay(i + 1); setStep(2); }}>{i + 1}</button>)}
      </div>}
      {step === 2 && <>
        <div className="decades">
          {Array.from({ length: Math.floor((now.getFullYear() - 1930) / 10) + 1 }, (_, i) => 1930 + i * 10).reverse().map((d) =>
            <button key={d} type="button" className={decade === d ? 'on' : ''} onClick={() => setDecade(d)}>{d}s</button>)}
        </div>
        <div className="years">
          {Array.from({ length: 10 }, (_, i) => decade + i).filter((y) => y <= now.getFullYear()).map((y) =>
            <button key={y} type="button" className={year === y ? 'on' : ''} onClick={(e) => { setYear(y); burst(e.currentTarget, ['🎈', '✨', '🎉']); }}>{y}</button>)}
        </div>
      </>}
    </div>
    <label className="setting"><span>Hide my birth year<small>Others see only the day and month</small></span>
      <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /></label>
    {future && <p className="error">That date has not happened yet.</p>}
    <div className="actions">
      {value && <button type="button" className="quiet" onClick={() => onDone('', false)}>Remove</button>}
      <button type="button" className="glass" onClick={onClose}>Cancel</button>
      <button type="button" disabled={!date || future} onClick={() => onDone(date, hide)}>Done</button>
    </div>
  </Sheet>;
}
