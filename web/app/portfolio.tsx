'use client';

import { createContext, useContext, useEffect, useState, type ReactNode, type FormEvent } from 'react';
import { calculatePortfolio, emptyHoldings, parseQuantity, validHoldings, SYMBOLS, type Holdings, type Market } from './portfolio-math';

const STORAGE_KEY = 'crypto-market-intelligence.portfolio.v1';
const currency = new Intl.NumberFormat('sl-SI', { style: 'currency', currency: 'EUR' });
const quantityFormat = new Intl.NumberFormat('sl-SI', { maximumFractionDigits: 12, useGrouping: false });
const percentage = new Intl.NumberFormat('sl-SI', { style: 'percent', maximumFractionDigits: 2, minimumFractionDigits: 2, signDisplay: 'exceptZero' });
const signedMoney = new Intl.NumberFormat('sl-SI', { style: 'currency', currency: 'EUR', signDisplay: 'exceptZero' });
const colors = { BTC: '#f7be69', ETH: '#9b9eff', AVAX: '#f47786' };
const Context = createContext<ReturnType<typeof calculatePortfolio> | null>(null);
const formatMoney = (v: number | null) => v === null ? '—' : currency.format(v);

export function PortfolioProvider({ markets, children }: { markets: Market[]; children: ReactNode }) {
  const [holdings, setHoldings] = useState<Holdings | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (validHoldings(parsed)) setHoldings(parsed);
      }
    } catch { setError('Browser storage is unavailable or invalid. Saved holdings may not persist.'); }
    setLoaded(true);
  }, []);
  const portfolio = holdings ? calculatePortfolio(markets, holdings) : null;
  function edit() {
    setDraft(Object.fromEntries(SYMBOLS.map(s => [s, holdings ? String(holdings[s]) : ''])));
    setError('');
    setEditing(true);
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = emptyHoldings();
    for (const s of SYMBOLS) {
      const n = parseQuantity(draft[s] ?? '');
      if (n === null) { setError('Enter a non-negative quantity using a decimal comma or point, without thousands separators.'); return; }
      next[s] = n;
    }
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); }
    catch { setError('Could not save to browser storage. Your previous holdings have not been changed.'); return; }
    setHoldings(next);
    setEditing(false);
    setError('');
  }
  function clear() {
    try { localStorage.removeItem(STORAGE_KEY); }
    catch { setError('Could not clear browser storage.'); return; }
    setHoldings(null); setEditing(false); setDraft({}); setError('');
  }

  return <Context.Provider value={portfolio}>
    <section className="panel portfolio">
      <div className="portfolio-head">
        <div><div className="eyebrow">PERSONAL PORTFOLIO</div><h2>Total value <span>(EUR)</span></h2></div>
        {loaded && !editing && <button className="portfolio-btn" type="button" onClick={edit}>{holdings ? 'Edit holdings' : 'Set up portfolio'}</button>}
      </div>
      {portfolio ? <>
        <div className="portfolio-total">{formatMoney(portfolio.total)}</div>
        <div className="portfolio-performance">{portfolio.performance.map(p => <div key={p.period}>
          <small>{p.period === '1' ? '24 hours' : p.period === '7' ? '7 days' : '30 days'}</small>
          <strong className={p.percent === null || p.percent === 0 ? '' : p.percent > 0 ? 'positive' : 'negative'}>{p.percent === null ? '—' : percentage.format(p.percent / 100)}</strong>
          <span className={p.delta === null || p.delta === 0 ? '' : p.delta > 0 ? 'positive' : 'negative'}>{p.delta === null ? 'Unavailable' : signedMoney.format(p.delta)}</span>
        </div>)}</div>
        <div className="portfolio-allocation">
          <div className="eyebrow">ALLOCATION</div>
          {portfolio.total !== null && portfolio.total > 0 && <div className="portfolio-bar" aria-hidden="true">{portfolio.positions.map(p => <span key={p.symbol} style={{width: `${p.allocation ?? 0}%`, background: colors[p.symbol]}} />)}</div>}
          <div className="portfolio-legend">{portfolio.positions.map(p => <span key={p.symbol}><i style={{background: colors[p.symbol]}} />{p.symbol} {p.allocation === null ? '—' : (p.allocation / 100).toLocaleString('sl-SI', {style:'percent', maximumFractionDigits:1})}</span>)}</div>
        </div>
        <p className="portfolio-note">Changes estimate the value of your current quantities over each period, using historical EUR prices sampled up to two hours before the comparison time. They are not transaction-adjusted profit or loss. Missing prices are shown as unavailable.</p>
      </> : <p>{loaded ? 'Enter your coin quantities to see your personal valuation and market-value changes.' : 'Loading browser-local portfolio…'}</p>}
      {editing && <form className="portfolio-form" onSubmit={save} autoComplete="off">
        <div className="portfolio-inputs">{SYMBOLS.map(s => <label key={s}>{s}<input type="text" inputMode="decimal" value={draft[s] ?? ''} placeholder="0" onChange={e => setDraft(prev => ({...prev, [s]: e.target.value}))} /></label>)}</div>
        <div className="portfolio-actions"><button className="portfolio-btn" type="submit">Save holdings</button><button className="portfolio-btn secondary" type="button" onClick={() => {setEditing(false);setError('');}}>Cancel</button>{holdings && <button className="portfolio-btn secondary" type="button" onClick={clear}>Clear portfolio</button>}</div>
      </form>}
      {error && <p role="alert" className="negative">{error}</p>}
      <p className="portfolio-note">Private to this browser profile; holdings are not uploaded or synchronized. Values use the report's EUR snapshot, not live exchange prices.</p>
    </section>
    {children}
  </Context.Provider>;
}

export function CoinHolding({ symbol }: { symbol: string }) {
  const portfolio = useContext(Context);
  const position = portfolio?.positions.find(p => p.symbol === symbol);
  if (!position) return null;
  return <div className="coin-holding"><small>Your investment value</small><strong>{formatMoney(position.value)}</strong><span>{quantityFormat.format(position.quantity)} {symbol}</span></div>;
}
