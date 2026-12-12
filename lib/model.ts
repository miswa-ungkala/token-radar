// Token Radar v5 model: a median-regression value model plus a calibrated
// launch-odds model, both fitted and validated inside this program from the
// sealed snapshot alone. Nothing is hardcoded from names: every coefficient,
// offset, validation number and band below is computed from the snapshot's
// own figures at run time, deterministically (seeded shuffles, no clock).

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

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols/watchlist missing');
  }
  return raw;
}

/** Categories that are wrapped/staked/bridged products of a traded token. */
export const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const VERSION_MARKER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export function recordsToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** The house exclusion rule, applied at every size (the watchlist is its >=floor slice). */
export function isCandidate(p: Protocol): boolean {
  if (recordsToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSION_MARKER.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

// ---------- small deterministic numerics ----------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const pos = q * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(s.length - 1, lo + 1);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r]![i]!) > Math.abs(M[piv]![i]!)) piv = r;
    [M[i], M[piv]] = [M[piv]!, M[i]!];
    for (let r = i + 1; r < n; r++) {
      const f = M[r]![i]! / M[i]![i]!;
      for (let c = i; c <= n; c++) M[r]![c]! -= f * M[i]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let acc = M[i]![n]!;
    for (let j = i + 1; j < n; j++) acc -= M[i]![j]! * x[j]!;
    x[i] = acc / M[i]![i]!;
  }
  return x;
}

function weightedRidge(X: number[][], y: number[], w: number[], lambda: number): number[] {
  const n = X[0]!.length;
  const A: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const b = new Array<number>(n).fill(0);
  for (let k = 0; k < X.length; k++) {
    for (let i = 0; i < n; i++) {
      b[i]! += w[k]! * X[k]![i]! * y[k]!;
      for (let j = 0; j < n; j++) A[i]![j]! += w[k]! * X[k]![i]! * X[k]![j]!;
    }
  }
  for (let i = 1; i < n; i++) A[i]![i]! += lambda;
  A[0]![0]! += 1e-9;
  return solveLinear(A, b);
}

const dot = (a: number[], b: number[]): number => a.reduce((s, v, i) => s + v * b[i]!, 0);

// ---------- value model: L1 (median) regression on log market cap ----------

export type ValueVariant = 'core' | 'plus-age' | 'plus-quad' | 'plus-share' | 'ols' | 'huber';

interface ValueFit {
  beta: number[];
  offsets: Map<string, number>;
  variant: ValueVariant;
}

function ageYears(p: Protocol, asOf: string, fallback: number): number {
  if (!p.listed_at) return fallback;
  const ms = Date.parse(asOf) - Date.parse(p.listed_at);
  return Math.max(0, ms / (365.25 * 24 * 3600 * 1000));
}

export class ValueModel {
  private medianAge: number;
  private categoryTvl = new Map<string, number>();
  private snapshot: Snapshot;

  constructor(snapshot: Snapshot) {
    this.snapshot = snapshot;
    const ages = snapshot.protocols
      .filter((p) => p.listed_at)
      .map((p) => ageYears(p, snapshot.as_of, 0));
    this.medianAge = ages.length ? median(ages) : 2;
    for (const p of snapshot.protocols) {
      const c = p.category ?? 'Uncategorised';
      this.categoryTvl.set(c, (this.categoryTvl.get(c) ?? 0) + p.tvl_usd);
    }
  }

  features(p: Protocol, variant: ValueVariant): number[] {
    const lt = Math.log(p.tvl_usd) - 17;
    const growth = Math.tanh((p.change_7d ?? 0) / 15);
    const chains = Math.log1p(p.chains.length) - 1;
    const f = [1, lt, growth, chains];
    if (variant === 'plus-age') f.push(Math.log1p(ageYears(p, this.snapshot.as_of, this.medianAge)) - 1);
    if (variant === 'plus-quad') f.push((lt * lt) / 4);
    if (variant === 'plus-share') {
      const total = this.categoryTvl.get(p.category ?? 'Uncategorised') ?? p.tvl_usd;
      f.push(Math.log(p.tvl_usd / total) + 3);
    }
    return f;
  }

  /** Live training set: a traded token with a positive market cap, house exclusions removed. */
  trainingSet(): Protocol[] {
    return this.snapshot.protocols.filter(
      (p) => p.mcap_usd !== null && p.mcap_usd > 0 && !(p.category !== null && EXCLUDED_CATEGORIES.has(p.category)),
    );
  }

  fit(train: Protocol[], variant: ValueVariant = 'core'): ValueFit {
    const X = train.map((p) => this.features(p, variant));
    const y = train.map((p) => Math.log(p.mcap_usd!));
    let w = train.map(() => 1);
    let beta = weightedRidge(X, y, w, 0.3);
    if (variant !== 'ols') {
      // IRLS: L1 weights for the median regression, Huber weights for the variant.
      for (let iter = 0; iter < 40; iter++) {
        const resid = y.map((yy, k) => yy - dot(beta, X[k]!));
        if (variant === 'huber') {
          const scale = Math.max(0.3, 1.4826 * median(resid.map(Math.abs)));
          const c = 1.345 * scale;
          w = resid.map((r) => (Math.abs(r) <= c ? 1 : c / Math.abs(r)));
        } else {
          w = resid.map((r) => 1 / Math.max(0.15, Math.abs(r)));
        }
        beta = weightedRidge(X, y, w, 0.3);
      }
    }
    // Shrunk median category offset on residuals: thin categories borrow the global curve.
    const byCategory = new Map<string, number[]>();
    train.forEach((p, k) => {
      const c = p.category ?? 'Uncategorised';
      const arr = byCategory.get(c) ?? [];
      arr.push(y[k]! - dot(beta, X[k]!));
      byCategory.set(c, arr);
    });
    const offsets = new Map<string, number>();
    for (const [c, resid] of byCategory) {
      offsets.set(c, (median(resid) * resid.length) / (resid.length + 5));
    }
    return { beta, offsets, variant };
  }

  predictLog(fit: ValueFit, p: Protocol): number {
    return dot(fit.beta, this.features(p, fit.variant)) + (fit.offsets.get(p.category ?? 'Uncategorised') ?? 0);
  }
}

export interface ValidationResult {
  label: string;
  n: number;
  medianFold: number;
  within3x: number;
  residuals: number[];
}

function summarise(label: string, residuals: number[]): ValidationResult {
  if (residuals.length === 0) return { label, n: 0, medianFold: 0, within3x: 0, residuals };
  return {
    label,
    n: residuals.length,
    medianFold: Math.exp(median(residuals)),
    within3x: residuals.filter((r) => r < Math.log(3)).length / residuals.length,
    residuals,
  };
}

/** Repeated seeded 5-fold CV; the same folds judge every variant and the naive baseline. */
export function crossValidate(model: ValueModel, variant: ValueVariant, reps = 24): ValidationResult {
  const live = model.trainingSet();
  const residuals: number[] = [];
  for (let rep = 0; rep < reps; rep++) {
    const rand = mulberry32(1000 + rep);
    const idx = live.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [idx[i], idx[j]] = [idx[j]!, idx[i]!];
    }
    for (let fold = 0; fold < 5; fold++) {
      const testIdx = new Set(idx.filter((_, k) => k % 5 === fold));
      const train = live.filter((_, i) => !testIdx.has(i));
      const fit = model.fit(train, variant);
      for (const i of testIdx) {
        residuals.push(Math.abs(model.predictLog(fit, live[i]!) - Math.log(live[i]!.mcap_usd!)));
      }
    }
  }
  return summarise(`repeated 5-fold CV x${reps}`, residuals);
}

export function leaveOneOut(model: ValueModel): ValidationResult {
  const live = model.trainingSet();
  const residuals: number[] = [];
  for (let i = 0; i < live.length; i++) {
    const fit = model.fit(live.filter((_, k) => k !== i));
    residuals.push(Math.abs(model.predictLog(fit, live[i]!) - Math.log(live[i]!.mcap_usd!)));
  }
  return summarise('leave-one-out', residuals);
}

/** Walk-forward: expanding window over listing date, five future blocks. */
export function walkForward(model: ValueModel): ValidationResult {
  const dated = model
    .trainingSet()
    .filter((p) => p.listed_at)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  if (dated.length < 45) return summarise('walk-forward by listing date', []);
  const start = 40;
  const block = Math.floor((dated.length - start) / 5);
  const residuals: number[] = [];
  for (let k = 0; k < 5; k++) {
    const train = dated.slice(0, start + k * block);
    const test = k < 4 ? dated.slice(start + k * block, start + (k + 1) * block) : dated.slice(start + 4 * block);
    const fit = model.fit(train);
    for (const p of test) residuals.push(Math.abs(model.predictLog(fit, p) - Math.log(p.mcap_usd!)));
  }
  return summarise('walk-forward by listing date', residuals);
}

/** Naive baseline on identical folds: category median mcap/TVL ratio. */
export function naiveBaseline(model: ValueModel, reps = 24): ValidationResult {
  const live = model.trainingSet();
  const residuals: number[] = [];
  for (let rep = 0; rep < reps; rep++) {
    const rand = mulberry32(1000 + rep);
    const idx = live.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [idx[i], idx[j]] = [idx[j]!, idx[i]!];
    }
    for (let fold = 0; fold < 5; fold++) {
      const testIdx = new Set(idx.filter((_, k) => k % 5 === fold));
      const train = live.filter((_, i) => !testIdx.has(i));
      const ratios = new Map<string, number[]>();
      for (const p of train) {
        const c = p.category ?? 'Uncategorised';
        const arr = ratios.get(c) ?? [];
        arr.push(p.mcap_usd! / p.tvl_usd);
        ratios.set(c, arr);
      }
      const global = median(train.map((p) => p.mcap_usd! / p.tvl_usd));
      for (const i of testIdx) {
        const p = live[i]!;
        const v = ratios.get(p.category ?? 'Uncategorised');
        const ratio = v && v.length ? median(v) : global;
        residuals.push(Math.abs(Math.log(p.tvl_usd * ratio) - Math.log(p.mcap_usd!)));
      }
    }
  }
  return summarise('naive category-median ratio', residuals);
}

// ---------- odds model: calibrated logistic for "records a token" ----------

const TOP_CHAINS = ['Ethereum', 'Solana', 'Base', 'Arbitrum', 'BSC', 'Polygon', 'Avalanche', 'Optimism'];

export class OddsModel {
  private categories: string[];
  private medianAge: number;
  private snapshot: Snapshot;

  constructor(snapshot: Snapshot) {
    this.snapshot = snapshot;
    const universe = this.universe();
    this.categories = [...new Set(universe.map((p) => p.category ?? 'Uncategorised'))].sort();
    const ages = snapshot.protocols.filter((p) => p.listed_at).map((p) => ageYears(p, snapshot.as_of, 0));
    this.medianAge = ages.length ? median(ages) : 2;
  }

  /** Same exclusion universe as the board, so odds are fitted where they are used. */
  universe(): Protocol[] {
    return this.snapshot.protocols.filter(
      (p) => !(p.category !== null && EXCLUDED_CATEGORIES.has(p.category)),
    );
  }

  features(p: Protocol): number[] {
    const f = [
      1,
      Math.log(p.tvl_usd) - 17,
      Math.tanh((p.change_7d ?? 0) / 15),
      Math.log1p(p.chains.length) - 1,
      Math.log1p(ageYears(p, this.snapshot.as_of, this.medianAge)) - 1,
    ];
    for (const c of this.categories) f.push((p.category ?? 'Uncategorised') === c ? 1 : 0);
    for (const c of TOP_CHAINS) f.push(p.chains.includes(c) ? 1 : 0);
    return f;
  }

  fit(train: Protocol[]): number[] {
    const X = train.map((p) => this.features(p));
    const y = train.map((p) => (recordsToken(p) ? 1 : 0));
    let beta = new Array<number>(X[0]!.length).fill(0);
    for (let iter = 0; iter < 300; iter++) {
      const grad = new Array<number>(beta.length).fill(0);
      for (let k = 0; k < X.length; k++) {
        const d = sigmoid(dot(beta, X[k]!)) - y[k]!;
        for (let i = 0; i < beta.length; i++) if (X[k]![i]) grad[i]! += (d * X[k]![i]!) / X.length;
      }
      for (let i = 1; i < beta.length; i++) grad[i]! += (3 * beta[i]!) / X.length;
      beta = beta.map((b, i) => b - 0.8 * grad[i]!);
    }
    return beta;
  }

  predict(beta: number[], p: Protocol): number {
    return sigmoid(dot(beta, this.features(p)));
  }
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

export interface OddsValidation {
  n: number;
  baseRate: number;
  auc: number;
  brier: number;
  baseBrier: number;
  calibration: { bin: string; predicted: number; observed: number; count: number }[];
}

export function validateOdds(model: OddsModel, reps = 6): OddsValidation {
  const data = model.universe();
  const pairs: { p: number; y: number }[] = [];
  for (let rep = 0; rep < reps; rep++) {
    const rand = mulberry32(2000 + rep);
    const idx = data.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [idx[i], idx[j]] = [idx[j]!, idx[i]!];
    }
    for (let fold = 0; fold < 5; fold++) {
      const testIdx = new Set(idx.filter((_, k) => k % 5 === fold));
      const beta = model.fit(data.filter((_, i) => !testIdx.has(i)));
      for (const i of testIdx) {
        pairs.push({ p: model.predict(beta, data[i]!), y: recordsToken(data[i]!) ? 1 : 0 });
      }
    }
  }
  const pos = pairs.filter((x) => x.y === 1).map((x) => x.p);
  const neg = pairs.filter((x) => x.y === 0).map((x) => x.p);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  const baseRate = pairs.reduce((s, x) => s + x.y, 0) / pairs.length;
  const calibration = [];
  for (let bin = 0; bin < 5; bin++) {
    const inBin = pairs.filter((x) => x.p >= bin / 5 && x.p < (bin + 1) / 5);
    if (inBin.length) {
      calibration.push({
        bin: `${bin * 20}-${(bin + 1) * 20}%`,
        predicted: inBin.reduce((s, x) => s + x.p, 0) / inBin.length,
        observed: inBin.reduce((s, x) => s + x.y, 0) / inBin.length,
        count: inBin.length,
      });
    }
  }
  return {
    n: data.length,
    baseRate,
    auc: wins / (pos.length * neg.length),
    brier: pairs.reduce((s, x) => s + (x.p - x.y) ** 2, 0) / pairs.length,
    baseBrier: baseRate * (1 - baseRate),
    calibration,
  };
}
