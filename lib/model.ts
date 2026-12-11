// Token Radar v4 — value model, validation and farm plans.
//
// Model (chosen by leave-one-out backtest on the snapshot's own live tokens,
// not by taste): a robust log-log regression of market cap on TVL fitted to
// the live-token reference set, plus a per-category median residual offset
// shrunk toward zero by sample size and capped, times a damped 7-day growth
// factor. Age was tested as a factor and dropped: it made the backtest worse,
// so age is shown on the board and used in risk flags instead of the value.
//
// Everything here is a pure function of the sealed snapshot: no clock, no
// random, no network. Two runs write the same bytes.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

// ---------------------------------------------------------------- universe

const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX',
]);
const EXCHANGE_PREFIXES = [
  'Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini',
];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

// A wrapped, staked or bridged product of a token that already trades is not
// a protocol waiting on its own launch, and neither is an exchange product
// or a versioned redeploy of an older protocol.
export function isProductOfLiveToken(p: Protocol): boolean {
  if (p.category && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return true;
  return false;
}

export function recordsNoToken(p: Protocol): boolean {
  return !p.gecko_id && !p.symbol;
}

// The board's universe: records no token, not a product of a live token, not
// a versioned redeploy. The watchlist is a floor inside it, never the board.
export function preTokenUniverse(snap: Snapshot): Protocol[] {
  return snap.protocols.filter(
    (p) => recordsNoToken(p) && !isProductOfLiveToken(p) && !VERSION_SUFFIX.test(p.name),
  );
}

// Reference set the model learns from: live tokens with both figures, with
// the same product exclusion so wrapped/staked wrappers do not teach it.
export function liveReference(snap: Snapshot): Protocol[] {
  return snap.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && !isProductOfLiveToken(p),
  );
}

// ------------------------------------------------------------------ stats

export function median(xs: number[]): number {
  const b = [...xs].sort((x, y) => x - y);
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}

export function quantile(xs: number[], q: number): number {
  const b = [...xs].sort((x, y) => x - y);
  return b[Math.min(b.length - 1, Math.floor(q * b.length))];
}

// ------------------------------------------------------------- the model

export interface FittedModel {
  intercept: number; // a in log(mcap) = a + b * log(tvl)
  slope: number; // b
  offsets: Map<string, { offset: number; comps: number }>; // per category
  referenceCount: number;
}

// Iteratively reweighted least squares (Huber weights, 3 passes) so a few
// extreme mcap/TVL outliers cannot drag the line.
export function fitRegression(ref: Protocol[]): { a: number; b: number } {
  const xs = ref.map((p) => Math.log(p.tvl_usd));
  const ys = ref.map((p) => Math.log(p.mcap_usd as number));
  let w = ref.map(() => 1);
  let a = 0;
  let b = 0;
  for (let iter = 0; iter < 3; iter++) {
    const sw = w.reduce((s, x) => s + x, 0);
    const mx = xs.reduce((s, x, i) => s + w[i] * x, 0) / sw;
    const my = ys.reduce((s, y, i) => s + w[i] * y, 0) / sw;
    let num = 0;
    let den = 0;
    xs.forEach((x, i) => {
      num += w[i] * (x - mx) * (ys[i] - my);
      den += w[i] * (x - mx) * (x - mx);
    });
    b = num / den;
    a = my - b * mx;
    const res = ys.map((y, i) => y - (a + b * xs[i]));
    const scale = 1.4826 * median(res.map(Math.abs)) + 1e-9;
    w = res.map((r) => Math.min(1, (1.345 * scale) / Math.abs(r)));
  }
  return { a, b };
}

const OFFSET_SHRINK_K = 4; // pseudo-count pulling category offsets to zero
const OFFSET_CAP = Math.log(3); // a category may move value at most 3x

export function fitModel(ref: Protocol[]): FittedModel {
  const { a, b } = fitRegression(ref);
  const byCat = new Map<string, number[]>();
  for (const p of ref) {
    const key = p.category ?? '(uncategorised)';
    const residual = Math.log(p.mcap_usd as number) - (a + b * Math.log(p.tvl_usd));
    const list = byCat.get(key) ?? [];
    list.push(residual);
    byCat.set(key, list);
  }
  const offsets = new Map<string, { offset: number; comps: number }>();
  for (const [cat, residuals] of byCat) {
    const shrunk = (median(residuals) * residuals.length) / (residuals.length + OFFSET_SHRINK_K);
    offsets.set(cat, {
      offset: Math.max(-OFFSET_CAP, Math.min(OFFSET_CAP, shrunk)),
      comps: residuals.length,
    });
  }
  return { intercept: a, slope: b, offsets, referenceCount: ref.length };
}

// Damped momentum: a hot week lifts value a little, a cold week trims it.
// tanh keeps a one-week spike from dominating the ranking.
export function growthFactor(p: Protocol): number {
  if (p.change_7d === null) return 1;
  return Math.min(1.5, Math.max(0.7, 1 + 0.15 * Math.tanh(p.change_7d / 50)));
}

export function impliedValue(p: Protocol, model: FittedModel): number {
  const cat = model.offsets.get(p.category ?? '(uncategorised)');
  const base = model.intercept + model.slope * Math.log(Math.max(1, p.tvl_usd));
  return Math.exp(base + (cat ? cat.offset : 0)) * growthFactor(p);
}

// ------------------------------------------------------------- validation

export interface Backtest {
  n: number;
  medianErrorX: number; // median |log error| as a multiplier
  within2x: number; // share of live tokens predicted within 2x, 0..1
  within3x: number;
  within5x: number;
  band50X: number; // implied x/div this covers the middle half, LOO-measured
  band80X: number;
  naiveMedianErrorX: number; // category-median-ratio model, same LOO protocol
  naiveWithin3x: number;
}

// Leave-one-out over the live reference set: each live token is predicted by
// a model fitted without it, then compared with the market cap it actually
// trades at. The naive baseline (category median mcap/TVL, the obvious
// model) is scored under the identical protocol so the comparison is fair.
export function backtest(ref: Protocol[]): Backtest {
  const errors: number[] = [];
  const residuals: number[] = [];
  const naiveErrors: number[] = [];
  for (const held of ref) {
    const train = ref.filter((q) => q !== held);
    const model = fitModel(train);
    const pred = impliedValue(held, model);
    const actual = held.mcap_usd as number;
    errors.push(Math.abs(Math.log(pred / actual)));
    residuals.push(Math.log(actual / pred));

    const sameCat = train.filter((q) => q.category === held.category);
    const pool = sameCat.length ? sameCat : train;
    const naiveRatio = median(pool.map((q) => (q.mcap_usd as number) / q.tvl_usd));
    naiveErrors.push(Math.abs(Math.log((held.tvl_usd * naiveRatio) / actual)));
  }
  const within = (errs: number[], k: number) =>
    errs.filter((e) => e <= Math.log(k)).length / errs.length;
  return {
    n: ref.length,
    medianErrorX: Math.exp(median(errors)),
    within2x: within(errors, 2),
    within3x: within(errors, 3),
    within5x: within(errors, 5),
    band50X: Math.exp((quantile(residuals, 0.75) - quantile(residuals, 0.25)) / 2),
    band80X: Math.exp((quantile(residuals, 0.9) - quantile(residuals, 0.1)) / 2),
    naiveMedianErrorX: Math.exp(median(naiveErrors)),
    naiveWithin3x: within(naiveErrors, 3),
  };
}

// ------------------------------------------------------------ comparables

export interface Comparable {
  name: string;
  category: string | null;
  tvlUsd: number;
  mcapUsd: number;
  ratio: number;
}

// Nearest live tokens by TVL, same category first: the evidence a reader
// can sanity-check the implied value against.
export function comparables(p: Protocol, ref: Protocol[], count = 4): Comparable[] {
  const dist = (q: Protocol) => Math.abs(Math.log(q.tvl_usd / Math.max(1, p.tvl_usd)));
  const same = ref.filter((q) => q.category === p.category).sort((x, y) => dist(x) - dist(y));
  const rest = ref.filter((q) => q.category !== p.category).sort((x, y) => dist(x) - dist(y));
  return [...same, ...rest].slice(0, count).map((q) => ({
    name: q.name,
    category: q.category,
    tvlUsd: q.tvl_usd,
    mcapUsd: q.mcap_usd as number,
    ratio: (q.mcap_usd as number) / q.tvl_usd,
  }));
}

// -------------------------------------------------------------- risk flags

export function ageYears(p: Protocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  return (Date.parse(asOf) - Date.parse(p.listed_at)) / 31_557_600_000;
}

export interface RiskFlag {
  label: string;
  detail: string;
}

export function riskFlags(p: Protocol, model: FittedModel, asOf: string): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const age = ageYears(p, asOf);
  if (p.change_7d !== null && p.change_7d <= -15) {
    flags.push({
      label: 'TVL falling fast',
      detail: `TVL ${p.change_7d.toFixed(1)}% in 7 days: capital is leaving, so any points race is against a shrinking base.`,
    });
  } else if (p.change_7d !== null && p.change_7d <= -5) {
    flags.push({
      label: 'TVL shrinking',
      detail: `TVL ${p.change_7d.toFixed(1)}% in 7 days: momentum is against the launch story.`,
    });
  }
  if (p.change_7d !== null && p.change_7d >= 30) {
    flags.push({
      label: 'TVL spike',
      detail: `TVL +${p.change_7d.toFixed(1)}% in 7 days: check whether the inflow is mercenary before sizing up.`,
    });
  }
  if (age !== null && age < 0.5) {
    flags.push({
      label: 'Very young',
      detail: `Tracked for ${Math.max(1, Math.round(age * 12))} months: little operating history behind the TVL.`,
    });
  }
  if (age === null) {
    flags.push({
      label: 'Age unreported',
      detail: 'DefiLlama reports no listing date, so track record cannot be verified from the snapshot.',
    });
  }
  if (p.chains.length <= 1) {
    flags.push({
      label: 'Single chain',
      detail: `All TVL sits on ${p.chains[0] ?? 'one chain'}: one chain incident hits the whole position.`,
    });
  }
  const comps = model.offsets.get(p.category ?? '(uncategorised)')?.comps ?? 0;
  if (comps <= 2) {
    flags.push({
      label: 'Thin evidence',
      detail: `Only ${comps} live comparable${comps === 1 ? '' : 's'} in ${p.category ?? 'its category'}: the category offset is mostly shrunk to the global line.`,
    });
  }
  if (p.tvl_usd < 10_000_000) {
    flags.push({
      label: 'Small TVL',
      detail: 'Under $10M TVL: a modest position is a large share of the protocol, with exit-liquidity risk.',
    });
  }
  return flags;
}
