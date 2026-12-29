export const SYMBOLS = ['BTC', 'ETH', 'AVAX'] as const;
export type Symbol = typeof SYMBOLS[number];
export type Holdings = Record<Symbol, number>;
export type Reference = { price_eur: number; observed_at_utc: string };
export type Market = {
  symbol: string;
  price_eur?: number;
  eur_reference_prices?: Partial<Record<'1' | '7' | '30', Reference | null>>;
};
export const PERIODS = ['1', '7', '30'] as const;
export const emptyHoldings = (): Holdings => ({ BTC: 0, ETH: 0, AVAX: 0 });

export function parseQuantity(raw: string): number | null {
  const clean = raw.trim();
  if (clean === '') return 0;
  // Accept Slovenian decimal commas or decimal points, never grouping separators.
  if (!/^\d+(?:[.,]\d+)?$/.test(clean)) return null;
  const n = Number(clean.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 1e12 ? n : null;
}

export function validHoldings(value: unknown): value is Holdings {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return SYMBOLS.every(s => typeof row[s] === 'number' && Number.isFinite(row[s]) && (row[s] as number) >= 0 && (row[s] as number) <= 1e12);
}

const validPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
export function calculatePortfolio(markets: Market[], quantities: Holdings) {
  const positions = SYMBOLS.map(symbol => {
    const market = markets.find(m => m.symbol === symbol);
    const quantity = quantities[symbol];
    const value = quantity === 0 ? 0 : validPrice(market?.price_eur) ? quantity * market.price_eur : null;
    return { symbol, quantity, value, market };
  });
  const sum = (values: (number | null)[]) => values.some(v => v === null || !Number.isFinite(v)) ? null : values.reduce<number>((a, v) => a + (v ?? 0), 0);
  const total = sum(positions.map(p => p.value));
  const performance = PERIODS.map(period => {
    const prior = sum(positions.map(p => {
      const price = p.market?.eur_reference_prices?.[period]?.price_eur;
      return p.quantity === 0 ? 0 : validPrice(price) ? p.quantity * price : null;
    }));
    const delta = total === null || prior === null ? null : total - prior;
    return { period, delta, percent: delta !== null && prior !== null && prior > 0 ? delta / prior * 100 : null };
  });
  return { total, performance, positions: positions.map(p => ({
    ...p, allocation: total !== null && total > 0 && p.value !== null ? p.value / total * 100 : null,
  })) };
}
