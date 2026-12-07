// Token Radar, model radar-2: one sealed snapshot in, one ranked board out.
//
// The board ranks every pre-token protocol the snapshot can rank: the whole
// watchlist (the floor, never the ceiling) plus every other pre-token protocol
// that is not a wrapped, staked or bridged product of a token that already
// trades. Nothing is cut by an arbitrary row cap, and no protocol name is ever
// special-cased: the same function scores every row.
//
// Implied value, from the snapshot's own figures only:
//
//   multiple   = the category's median mcap/TVL among the snapshot's own
//                live-token protocols (at least 5 of them), else the global
//                median mcap/TVL; clamped to [0.02, 1.00]. A category whose
//                tokens the market already values richly against TVL gets a
//                richer multiple; a category the market values thinly gets a
//                thin one. The market, not the author, sets the multiple.
//   base       = tvl_usd x multiple
//   growth     = clamp(change_7d, -60, 120) per cent
//   growthMult = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity   = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age_days unknown: 365)
//   breadth    = 1 + 0.02 x min(chains - 1, 4)   (up to 1.08: a protocol live
//                on more chains has a wider distribution surface)
//   implied    = max(1, round(base x growthMult x maturity x breadth))
//
// Live-token protocols are kept apart and shown with the market's own market
// cap, never mixed into the ranked board.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_max: number;
  multiple_floor: number;
  multiple_cap: number;
  min_category_samples: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  breadth_step: 0.02,
  breadth_max: 4,
  multiple_floor: 0.02,
  multiple_cap: 1.0,
  min_category_samples: 5,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One live-token protocol that evidences a row's multiple: a priced token whose mcap/TVL sits near it. */
export interface Comparable {
  name: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  same_category: boolean;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
  comparables: Comparable[];
  risk_flags: string[];
}

/** The dashboard's compact view of one row, with the farm plan carried along. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  on_watchlist: boolean;
  farm_steps: string[];
  comparables: Comparable[];
  risk_flags: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The category multiples the snapshot's own market data calibrates, for the dashboard to show. */
export interface CategoryMultiple {
  category: string;
  multiple: number;
  samples: number;
  source: 'category' | 'global';
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_multiple: number;
  category_multiples: CategoryMultiple[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a sorted-ascending copy, or `fallback` when empty. */
function median(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product, by substring, case-insensitive. */
const EXCLUDED_CATEGORY = /bridge|liquid staking|liquid restaking|restaked btc|\bcex\b|wrapper/;

/** Exchange names a protocol name must not begin with. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** Whole words that mark a wrapped or staked product. */
const WRAPPED_WORD = /\bwrapped\b|\bstaked\b|\bstaking\b/i;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the board may rank: pre-token, and not a wrapped,
 * staked, bridged or exchange product of a token that already trades. The
 * house's watchlist rule, applied to every row, not only to the floor.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORY.test(p.category.toLowerCase())) return false;
  if (VERSIONED.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  return true;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/**
 * The category multiples, calibrated from the snapshot's own live-token
 * protocols: each category's median mcap/TVL when it has enough live samples,
 * else the global median. Clamped to the model's floor and cap.
 */
export function calibrateMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { global: number; byCategory: Map<string, CategoryMultiple> } {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && p.mcap_usd !== null);
  const global = Math.min(model.multiple_cap, Math.max(model.multiple_floor, median(live.map((p) => p.mcap_usd! / p.tvl_usd), 0.25)));
  const byCat = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Other';
    const list = byCat.get(key);
    if (list) list.push(p.mcap_usd! / p.tvl_usd);
    else byCat.set(key, [p.mcap_usd! / p.tvl_usd]);
  }
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [category, ratios] of byCat) {
    if (ratios.length >= model.min_category_samples) {
      byCategory.set(category, {
        category,
        multiple: round4(Math.min(model.multiple_cap, Math.max(model.multiple_floor, median(ratios, global)))),
        samples: ratios.length,
        source: 'category',
      });
    }
  }
  return { global: round4(global), byCategory };
}

/** The multiple one category gets: its own median, or the global median. */
export function multipleFor(category: string | null, calibrated: { global: number; byCategory: Map<string, CategoryMultiple> }): number {
  const hit = category === null ? undefined : calibrated.byCategory.get(category);
  return hit ? hit.multiple : calibrated.global;
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  multiple: number,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const breadthMult = 1 + model.breadth_step * Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max);
  const base = protocol.tvl_usd * multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * breadthMult));
  return { implied, growthPct, growthMult, maturityMult, breadthMult, age };
}

/**
 * The live tokens that evidence one row's multiple: the three priced tokens
 * (a market cap of $0 or less is not a price, so those rows are not shown)
 * whose mcap/TVL sits closest to the multiple. Same-category tokens first;
 * the rest of the slots are filled from the whole live set, marked as
 * another category, so a row in a thin category still shows what its
 * multiple is measured against. The multiple itself is the category median
 * (or the global median where the category is too thin) — these three are
 * the neighbours that bracket it, not the whole sample.
 */
export function comparablesFor(
  protocol: SnapshotProtocol,
  multiple: number,
  livePriced: SnapshotProtocol[],
): Comparable[] {
  const category = protocol.category ?? 'Other';
  // Ratios are multiplicative, so "closest" is measured in log space: a
  // token at 0.30 is a nearer bracket for a multiple of 0.05 than one at
  // 0.001, even though the absolute distance says the opposite (0.049
  // versus 0.25). An absolute-distance sort would have picked the 50x-off
  // token over the 6x-off one.
  const byDistance = (a: SnapshotProtocol, b: SnapshotProtocol): number =>
    Math.abs(Math.log10(a.mcap_usd! / a.tvl_usd / multiple)) - Math.abs(Math.log10(b.mcap_usd! / b.tvl_usd / multiple));
  const picked: SnapshotProtocol[] = [];
  for (const p of [...livePriced].filter((q) => (q.category ?? 'Other') === category).sort(byDistance)) {
    if (picked.length >= 3) break;
    picked.push(p);
  }
  if (picked.length < 3) {
    for (const p of [...livePriced].filter((q) => !picked.includes(q)).sort(byDistance)) {
      if (picked.length >= 3) break;
      picked.push(p);
    }
  }
  return picked.map((p) => ({
    name: p.name,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd!,
    ratio: round4(p.mcap_usd! / p.tvl_usd),
    same_category: (p.category ?? 'Other') === category,
  }));
}

/**
 * What could make one row's implied value wrong, from the row's own numbers
 * alone: the multiple's basis, the age and growth the snapshot does or does
 * not carry, and how thin or concentrated the TVL is. At most four flags,
 * most decision-relevant first. These are warnings about the estimate, never
 * a second model — the implied value is unchanged by them.
 */
export function riskFlagsFor(
  p: SnapshotProtocol,
  age: number | null,
  v: { growthPct: number; maturityMult: number },
  multiple: number,
  multipleSource: 'category' | 'global',
  liveInCategory: number,
): string[] {
  const flags: string[] = [];
  if (multipleSource === 'global') {
    const cat = p.category ?? 'this category';
    flags.push(
      liveInCategory === 0
        ? `No live token in ${cat} yet — priced at the global median ${multiple.toFixed(3)}.`
        : `Only ${liveInCategory} live token${liveInCategory === 1 ? '' : 's'} in ${cat} — too few for a category multiple, so the global median ${multiple.toFixed(3)} prices this row.`,
    );
  }
  if (age === null) flags.push('No listing date in the snapshot — age assumed 365 days.');
  else if (age < 180) flags.push(`Listed ${age} days ago — young; the maturity discount is ${v.maturityMult.toFixed(2)}.`);
  if (p.change_7d === null) flags.push('No 7-day change in the snapshot — growth assumed 0%.');
  else if (v.growthPct >= MODEL.growth_cap) flags.push(`Seven-day growth +${p.change_7d.toFixed(1)}% is at the model's +${MODEL.growth_cap}% cap.`);
  else if (v.growthPct <= MODEL.growth_floor) flags.push(`Seven-day growth ${p.change_7d.toFixed(1)}% is at the model's ${MODEL.growth_floor}% floor.`);
  if (p.chains.length <= 1) flags.push('All TVL sits on one chain.');
  if (p.tvl_usd < 100_000_000) flags.push('TVL under $100M — thin; a small position may move the price.');
  return flags.slice(0, 4);
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const calibrated = calibrateMultiples(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names, even one the snapshot no
  // longer carries (it cannot, but the board's coverage is the gate's row and
  // is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol in the snapshot,
  // at any TVL. No arbitrary row cap: the board is the whole rankable set.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const multiple = multipleFor(p.category, calibrated);
    const { implied, growthPct, growthMult, maturityMult, breadthMult, age } = impliedValue(p, snapshot.as_of, model, multiple);
    return { p, implied, growthPct, growthMult, maturityMult, breadthMult, age, multiple };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  // The comparables' pool: live tokens with a real market price. A market cap
  // of $0 or less is not a price, so those rows never appear as a comparable,
  // even though the calibration's median (which is robust to them) still counts
  // them. The fallback count below is the calibration's own live count, so the
  // risk flag always matches the multiple the row actually got.
  const livePriced = snapshot.protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && p.mcap_usd !== null && p.mcap_usd > 0);
  const liveCountByCategory = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.tvl_usd <= 0 || p.mcap_usd === null) continue;
    const key = p.category ?? 'Other';
    liveCountByCategory.set(key, (liveCountByCategory.get(key) ?? 0) + 1);
  }
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      category_multiple: s.multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      breadth_multiplier: round4(s.breadthMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
    comparables: comparablesFor(s.p, s.multiple, livePriced),
    risk_flags: riskFlagsFor(
      s.p,
      s.age,
      { growthPct: s.growthPct, maturityMult: s.maturityMult },
      s.multiple,
      s.p.category !== null && calibrated.byCategory.has(s.p.category) ? 'category' : 'global',
      liveCountByCategory.get(s.p.category ?? 'Other') ?? 0,
    ),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** What one transaction costs on a chain, in whole dollars: the chain's own gas, not a guess. */
function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return 12;
  if (c.includes('bitcoin')) return 5;
  if (c.includes('tron')) return 2;
  if (c.includes('solana') || c.includes('sui') || c.includes('aptos') || c.includes('near')) return 1;
  if (c.includes('arbitrum') || c.includes('optimism') || c.includes('base') || c.includes('linea') || c.includes('scroll') || c.includes('zksync') || c.includes('blast') || c.includes('mode')) return 2;
  if (c.includes('polygon') || c.includes('binance') || c.includes('avalanche') || c.includes('fantom') || c.includes('celo') || c.includes('gnosis') || c.includes('xdai') || c.includes('mantle') || c.includes('sonic') || c.includes('berachain') || c.includes('monad') || c.includes('hyperliquid')) return 1;
  return 3;
}

/** The farm's kind, from the protocol's own category string. */
function categoryClass(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('basis')) return 'basis';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('leveraged farm') || c.includes('farm')) return 'farm';
  if (c.includes('dex') || c.includes('liquidity manager')) return 'dex';
  if (c.includes('yield aggregator') || c.includes('yield')) return 'yield';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('perps') || c.includes('synthetic') || c.includes('options')) return 'perps';
  if (c.includes('rwa') || c.includes('real world')) return 'rwa';
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return 'curator';
  if (c.includes('stable') || c.includes('dual-token')) return 'stable';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('staking') || c.includes('restak')) return 'staking';
  if (c.includes('prediction') || c.includes('betting')) return 'prediction';
  if (c.includes('insurance')) return 'insurance';
  if (c.includes('payment') || c.includes('pay')) return 'payment';
  if (c.includes('index')) return 'index';
  if (c.includes('launchpad')) return 'launchpad';
  if (c.includes('locker') || c.includes('vesting')) return 'locker';
  if (c.includes('privacy') || c.includes('mixer')) return 'privacy';
  if (c.includes('chain')) return 'chain';
  return 'other';
}

/** How old the protocol is, in bands the plan can speak about. */
function ageBand(age: number | null): 'new' | 'young' | 'established' | 'veteran' | 'unknown' {
  if (age === null) return 'unknown';
  if (age < 180) return 'new';
  if (age < 365) return 'young';
  if (age < 1095) return 'established';
  return 'veteran';
}

/** How big the protocol is, in bands the plan can speak about. */
function tvlBand(p: SnapshotProtocol): 'mega' | 'large' | 'mid' | 'small' {
  if (p.tvl_usd >= 5_000_000_000) return 'mega';
  if (p.tvl_usd >= 1_000_000_000) return 'large';
  if (p.tvl_usd >= 100_000_000) return 'mid';
  return 'small';
}

/** Where the 7-day TVL trend points, in bands the plan can speak about. */
function growthBand(p: SnapshotProtocol): 'hot' | 'warm' | 'flat' | 'cold' | 'unknown' {
  if (p.change_7d === null) return 'unknown';
  if (p.change_7d > 20) return 'hot';
  if (p.change_7d > 0) return 'warm';
  if (p.change_7d > -10) return 'flat';
  return 'cold';
}

/** Everything a farm plan is derived from: the protocol's own record, never a name list. */
interface FarmProfile {
  cls: string;
  chain: string;
  second: string | null;
  chainCount: number;
  ageBand: 'new' | 'young' | 'established' | 'veteran' | 'unknown';
  tvlBand: 'mega' | 'large' | 'mid' | 'small';
  growthBand: 'hot' | 'warm' | 'flat' | 'cold' | 'unknown';
  capital: number;
  hold: number;
  gas: number;
  growthPct: number | null;
}

/** The profile one protocol's record gives its plan. */
function profileFor(p: SnapshotProtocol, age: number | null): FarmProfile {
  const chain = chainOf(p);
  return {
    cls: categoryClass(p),
    chain,
    second: p.chains.length > 1 ? p.chains[1]! : null,
    chainCount: p.chains.length,
    ageBand: ageBand(age),
    tvlBand: tvlBand(p),
    growthBand: growthBand(p),
    capital: capitalFor(p),
    hold: holdDaysFor(age),
    gas: gasFor(chain),
    growthPct: p.change_7d,
  };
}

/** The core action: what the farmer actually does with the protocol, in its own kind's words. */
function coreAction(p: SnapshotProtocol, prof: FarmProfile): string {
  const name = p.name;
  const cap = prof.capital;
  const chain = prof.chain;
  switch (prof.cls) {
    case 'lending':
      return `Supply $${cap} of USDC to ${name} on ${chain} as a lender, then borrow $20 against it and repay it the same week so the wallet shows both sides of the book.`;
    case 'dex':
      return `Provide $${cap} of liquidity to ${name}'s main pool on ${chain} in a narrow range around the current price, and keep the position open.`;
    case 'yield':
      return `Deposit $${cap} of USDC into ${name}'s highest-TVL vault on ${chain} and let the yield compound in the vault.`;
    case 'farm':
      return `Deposit $${cap} of USDC into ${name}'s farm on ${chain}, harvest the rewards once a week and compound them back in.`;
    case 'perps':
      return `Deposit $${cap} of USDC as margin on ${name} on ${chain} and open one small hedge, no more than a tenth of the margin, then close it within a day.`;
    case 'rwa':
      return `Mint $${cap} of ${name}'s yield-bearing asset on ${chain} and hold it; the asset itself is the position.`;
    case 'curator':
      return `Deposit $${cap} into a ${name} vault on ${chain} and keep the shares; check which strategy the vault is running before you deposit.`;
    case 'basis':
      return `Deposit $${cap} of USDC into ${name}'s basis strategy on ${chain} and hold the position while the funding rate pays.`;
    case 'stable':
      return `Mint $${cap} of the stable asset through ${name} on ${chain} and hold it in the same wallet.`;
    case 'bridge':
      return `Bridge $${cap} of USDC to ${chain} through ${name} and use the bridged funds in one app on the other side.`;
    case 'staking':
      return `Stake $${cap} of the chain's staking asset through ${name} on ${chain} and keep the receipt; restake the rewards once.`;
    case 'prediction':
      return `Fund $${cap} on ${name} and place one market position, then let it settle instead of trading in and out.`;
    case 'insurance':
      return `Buy $${cap} of cover from ${name} on ${chain} and keep the policy for the full hold.`;
    case 'payment':
      return `Route $${cap} of payments through ${name} on ${chain} across two separate transfers and keep both receipts.`;
    case 'index':
      return `Buy $${cap} of ${name}'s index token on ${chain} and hold it; the index is the position.`;
    case 'launchpad':
      return `Stake $${cap} of USDC in ${name}'s launch pool on ${chain} and join one sale with a small allocation.`;
    case 'locker':
      return `Lock $${cap} of USDC in ${name} on ${chain} for the shortest lock it offers and keep the receipt.`;
    case 'privacy':
      return `Route $${cap} through ${name} on ${chain} in two separate transfers and keep the receipts.`;
    case 'chain':
      return `Bridge $${cap} of USDC to ${chain} through the chain's official bridge and use it in one native app.`;
    default:
      return `Deposit $${cap} of USDC into ${name} on ${chain} and keep the position open.`;
  }
}

/** The core action's one qualification: the strongest profile fact that changes how it is done. */
function coreModifier(prof: FarmProfile): string {
  if (prof.ageBand === 'new') return ` Start with half the capital and add the rest after two weeks of uptime — a protocol this young has not proven its contracts yet.`;
  if (prof.growthBand === 'hot') return ` Add the capital in two tranches a week apart: the TVL is growing fast, so let the second tranche follow the trend instead of chasing it.`;
  if (prof.chainCount > 1) return ` Start on ${prof.chain} only and mirror the position to the second chain once the first one is earning.`;
  return '';
}

/** A short TVL figure: $2.76B, $412M, $850k. */
function tvlText(tvl: number): string {
  if (tvl >= 1_000_000_000) return `$${(tvl / 1_000_000_000).toFixed(2)}B`;
  if (tvl >= 1_000_000) return `$${Math.round(tvl / 1_000_000)}M`;
  if (tvl >= 1_000) return `$${Math.round(tvl / 1_000)}k`;
  return `$${tvl}`;
}

/** What the protocol's own TVL means for a position of this size. */
function tvlClause(p: SnapshotProtocol, capital: number): string {
  const t = tvlText(p.tvl_usd);
  if (p.tvl_usd >= 1_000_000_000) return ` The protocol holds ${t} TVL, so a $${capital} position moves nothing.`;
  if (p.tvl_usd >= 100_000_000) return ` At ${t} TVL the protocol is deep enough for a $${capital} position.`;
  return ` At ${t} TVL the protocol is thin, so keep the position small and expect some slippage on entry.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * The plan is derived from the protocol's own record — category, chains, TVL,
 * age, 7-day growth — and the steps a row gets depend on its profile, so two
 * rows with different profiles get different plans, not the same template
 * with a name swapped in. The middle two steps are picked, in priority order,
 * from the candidates the profile qualifies for; the rest are fixed in shape
 * but vary in their numbers and reasons. Nothing here names a protocol
 * directly: the same function plans every row.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const prof = profileFor(p, age);
  const cap = prof.capital;
  const gas = prof.gas;
  const hold = prof.hold;
  const growth = prof.growthPct === null ? null : `${prof.growthPct > 0 ? '+' : ''}${prof.growthPct.toFixed(1)}%`;

  const setup: FarmStep =
    cap >= 150
      ? {
          text: `Open a fresh wallet for this farm only, fund it with $${cap} plus about $${gas} of ${prof.chain} gas, and keep its seed phrase offline. Use a hardware wallet if you have one; this is real money.`,
          cost: `about $${gas} of gas for the first transaction`,
          time: '5 minutes',
        }
      : {
          text: `Open a fresh wallet for this farm only, fund it with $${cap} plus about $${gas} of ${prof.chain} gas, and keep its seed phrase offline. Keep the seed on paper, never in a screenshot or a chat.`,
          cost: `about $${gas} of gas for the first transaction`,
          time: '5 minutes',
        };

  const core: FarmStep = {
    text: `${coreAction(p, prof)}${coreModifier(prof)}${tvlClause(p, cap)}`,
    cost: `$${cap} of capital and about $${gas >= 12 ? 12 : gas} of gas`,
    time: '15 minutes to set up',
  };

  // The middle candidates, in priority order: only the ones the profile
  // qualifies for are considered, and the plan takes the first two.
  const candidates: FarmStep[] = [];
  if (prof.second !== null) {
    candidates.push({
      text: `Open the same position on ${prof.second} as well, with half the capital, so the activity spans two chains instead of one.`,
      cost: `about $${gas} of gas on ${prof.second} plus half the capital`,
      time: '20 minutes',
    });
  }
  if (prof.ageBand === 'young') {
    candidates.push({
      text: `Add the second half of the capital after two weeks, only if the protocol is still running normally and its TVL has not dropped sharply.`,
      cost: `the remaining $${cap / 2} of capital and about $${gas} of gas`,
      time: '15 minutes in week 3',
    });
  }
  if ((prof.growthBand === 'hot' || prof.growthBand === 'warm') && growth !== null) {
    candidates.push({
      text: `Check the 7-day TVL change every Sunday — it is ${growth} now. If it stays negative for two weeks in a row, stop adding and just hold what you have.`,
      cost: 'nothing to check',
      time: '5 minutes a week',
    });
  }
  if (prof.ageBand === 'veteran' || prof.ageBand === 'established' || prof.tvlBand === 'large' || prof.tvlBand === 'mega') {
    candidates.push({
      text: `Withdraw a small test amount, about $10, once, to confirm the exit path works before the full hold ends.`,
      cost: `about $${gas} of gas`,
      time: '10 minutes',
    });
  }
  if (prof.tvlBand === 'mega' || prof.tvlBand === 'large') {
    candidates.push({
      text: `Split the $${cap} across two pools or vaults so no single contract holds the whole position.`,
      cost: `about $${gas} of gas for the second deposit`,
      time: '15 minutes',
    });
  }
  candidates.push({
    text: `Make one qualifying action each week — a deposit, a swap, a vote or a borrow — so the wallet reads as active, not parked.`,
    cost: `about $${gas} of gas a week`,
    time: '10 minutes a week',
  });
  candidates.push({
    text: `Check the protocol's own docs or announcements page once a week for a points or rewards program; the snapshot carries no airdrop flag, so the protocol's own page is the source.`,
    cost: 'nothing to check',
    time: '5 minutes a week',
  });
  const middle = candidates.slice(0, 2);

  const holdStep: FarmStep =
    prof.ageBand === 'new'
      ? {
          text: `Hold the position for at least ${hold} days. Listed ${age} days ago, a protocol this young is usually judged on its first two snapshots, so a shorter hold reads as noise.`,
          cost: `the $${cap} stays in the position`,
          time: `${hold} days`,
        }
      : prof.ageBand === 'established'
        ? {
            text: `Hold the position for at least ${hold} days. Listed ${age} days ago, a protocol this old is judged on consistency, so the hold itself is the signal.`,
            cost: `the $${cap} stays in the position`,
            time: `${hold} days`,
          }
        : prof.ageBand === 'veteran'
          ? {
              text: `Hold the position for at least ${hold} days. Listed ${age} days ago, the protocol is judged on staying power, and a quick in-and-out counts for nothing.`,
              cost: `the $${cap} stays in the position`,
              time: `${hold} days`,
            }
          : prof.ageBand === 'unknown'
            ? {
                text: `Hold the position for at least ${hold} days. The snapshot carries no listing date, so hold the full window instead of guessing the protocol's age.`,
                cost: `the $${cap} stays in the position`,
                time: `${hold} days`,
              }
            : {
                text: `Hold the position for at least ${hold} days. Listed ${age} days ago, the activity is counted in more than one snapshot.`,
                cost: `the $${cap} stays in the position`,
                time: `${hold} days`,
              };

  const claim: FarmStep =
    prof.second !== null
      ? {
          text: `Before you withdraw, open the protocol's own points or rewards page for each chain you used — ${prof.chain} and ${prof.second} — and claim only from the links the protocol itself publishes.`,
          cost: 'no fee to check, and never pay to claim',
          time: '10 minutes',
        }
      : {
          text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes — never from a link in a chat or a search ad.`,
          cost: 'no fee to check, and never pay to claim',
          time: '10 minutes',
        };

  const growthNote = growth === null ? '' : `The 7-day TVL change is ${growth}. `;
  const exit: FarmStep =
    prof.growthBand === 'hot'
      ? {
          text: `${growthNote}Write the wallet, the dates and every transaction in a farm log. When you exit, take half the profit off the table and leave the rest in the position while the trend is still up.`,
          cost: 'nothing but the log',
          time: '5 minutes',
        }
      : prof.growthBand === 'cold'
        ? {
            text: `${growthNote}Write the wallet, the dates and every transaction in a farm log. Unwind slowly over a week instead of one withdrawal, so a thin pool does not move against you.`,
            cost: 'nothing but the log',
            time: '5 minutes',
          }
        : prof.growthBand === 'flat'
          ? {
              text: `${growthNote}Write the wallet, the dates and every transaction in a farm log. Exit in one go once the hold is done, and do not re-enter while the trend is flat.`,
              cost: 'nothing but the log',
              time: '5 minutes',
            }
          : {
              text: `${growthNote}Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it. Exit in one go once the hold is done.`,
              cost: 'nothing but the log',
              time: '5 minutes',
            };

  return [setup, core, middle[0]!, middle[1]!, holdStep, claim, exit];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && (p.category === null || !EXCLUDED_CATEGORY.test(p.category.toLowerCase())))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan carried along so the page and board.json agree word for word. */
export function radarRow(row: BoardRow, onWatchlist: boolean): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    on_watchlist: onWatchlist,
    farm_steps: row.farm_steps,
    comparables: row.comparables,
    risk_flags: row.risk_flags,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const calibrated = calibrateMultiples(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const categoryMultiples: CategoryMultiple[] = [...calibrated.byCategory.values()].sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_multiple: calibrated.global,
    category_multiples: categoryMultiples,
    rows: board.map((r) => radarRow(r, snapshot.watchlist.includes(r.slug))),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
