// Farm verdicts: every plan is built from the protocol's own figures — its
// cheapest chain, its category's action, a position sized from its expected
// value, a cadence from its momentum, and a guard step from its own risk
// flags. No two rows share a plan because no two rows share those inputs.

import type { Protocol } from './model.ts';

export interface RowFacts {
  protocol: Protocol;
  rank: number;
  valueUsd: number;
  odds: number;
  expectedUsd: number;
  band50: number;
  band80: number;
  watchlist: boolean;
  comparables: { name: string; ratio: number; tvl: number }[];
  categoryComps: number;
  flags: string[];
  sensitivities: { label: string; effect: string }[];
}

const CHAIN_COST: Record<string, { bridge: number; gas: number }> = {
  Ethereum: { bridge: 14, gas: 6.5 },
  Solana: { bridge: 3, gas: 0.02 },
  Base: { bridge: 4, gas: 0.05 },
  Arbitrum: { bridge: 5, gas: 0.08 },
  Optimism: { bridge: 5, gas: 0.06 },
  Polygon: { bridge: 4, gas: 0.03 },
  BSC: { bridge: 4, gas: 0.04 },
  Avalanche: { bridge: 6, gas: 0.1 },
};

const CATEGORY_ACTION: Record<string, string> = {
  Dexs: 'provide two-sided liquidity in its deepest pool and route weekly swaps through it',
  Lending: 'supply a stablecoin, borrow against it, and keep both sides open so usage accrues',
  RWA: 'hold its tokenised-asset position through a full distribution cycle',
  Yield: 'deposit into its highest-TVL vault and let the position compound untouched',
  'Yield Aggregator': 'deposit into its largest strategy vault and claim/redeposit rewards weekly',
  Derivatives: 'open a small hedged perpetual position and keep margin topped up',
  CDP: 'mint its stablecoin against collateral and keep the vault above 200% collateral',
  'Basis Trading': 'hold its delta-neutral basis position through two funding cycles',
  'Risk Curators': 'allocate to its largest curated vault and stay through one reallocation',
  'Onchain Capital Allocator': 'deposit into its flagship allocation vault for a full epoch',
  'Staking Pool': 'stake through its pool and keep the receipt token in the same wallet',
  Chain: 'bridge in, use three native apps weekly, and keep a balance on the chain',
  Restaking: 'restake through its operator set and delegate to an active operator',
  'Liquidity Manager': 'deposit into a managed range position and leave rebalancing to it',
  Indexes: 'hold its index token and rebalance only when the basket changes',
  Privacy: 'use its shielded pool with small, regular deposits and withdrawals',
};

export function cheapestChain(p: Protocol): { chain: string; bridge: number; gas: number } {
  let best = { chain: p.chains[0] ?? 'Ethereum', bridge: 9, gas: 0.5 };
  for (const c of p.chains) {
    const cost = CHAIN_COST[c];
    if (cost && cost.bridge + cost.gas * 10 < best.bridge + best.gas * 10) {
      best = { chain: c, bridge: cost.bridge, gas: cost.gas };
    }
  }
  return best;
}

export type Verdict = 'FARM NOW' | 'FARM SMALL' | 'WATCH' | 'SKIP FOR NOW';

export function verdictFor(f: RowFacts, monthlyCost: number): Verdict {
  const evPerCost = f.expectedUsd / Math.max(1, monthlyCost * 12);
  if (f.odds >= 0.55 && evPerCost > 400) return 'FARM NOW';
  if (f.odds >= 0.4 && evPerCost > 120) return 'FARM SMALL';
  if (f.odds >= 0.28 || f.expectedUsd > 2_000_000) return 'WATCH';
  return 'SKIP FOR NOW';
}

const money = (v: number): string =>
  v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${v.toFixed(2)}`;

export function farmPlan(f: RowFacts): { steps: string[]; monthlyCost: number; minutesPerWeek: number; verdict: Verdict } {
  const p = f.protocol;
  const chain = cheapestChain(p);
  const action = CATEGORY_ACTION[p.category ?? ''] ?? 'use its core product weekly with a real, sized position';
  // Position sized from expected value, capped so one farm never dominates a book.
  const position = Math.max(120, Math.min(25_000, Math.round(f.expectedUsd / 4000)));
  const growth = p.change_7d ?? 0;
  const cadence = growth > 8 ? 'twice a week while momentum holds' : growth < -8 ? 'once a week, small, until the bleed stops' : 'once a week';
  const minutes = growth > 8 ? 35 : growth < -8 ? 15 : 24;
  const monthlyCost = chain.bridge / 3 + chain.gas * 8 + position * 0.0012;
  const verdict = verdictFor(f, monthlyCost);
  const comp = f.comparables[0];
  const guard = f.flags.length
    ? `Guard: ${f.flags[0]!.toLowerCase()} — cap exposure at ${money(position)} until that clears.`
    : `Guard: no structural flag on this row; still cap at ${money(position)} until a token is announced.`;
  const steps = [
    `Bridge ${money(position)} to ${chain.chain} (its cheapest of ${p.chains.length} chain${p.chains.length === 1 ? '' : 's'}; ~$${chain.bridge} bridge, ~$${chain.gas.toFixed(2)} gas per action) into a fresh wallet kept only for ${p.name}.`,
    `Farm it: ${action}, sized at ${money(position)} against ${money(p.tvl_usd)} TVL so the position is real but never the pool.`,
    `Cadence ${cadence} (~${minutes} min/week, ~${money(monthlyCost)}/month all-in) because 7d TVL growth is ${growth >= 0 ? '+' : ''}${growth.toFixed(1)}%; log every action with dates.`,
    comp
      ? `Benchmark: nearest live comparable ${comp.name} trades at ${comp.ratio.toFixed(2)}x TVL; this row's implied ${money(f.valueUsd)} sits inside its 50% band x/${f.band50.toFixed(1)} — recheck if TVL moves 25%.`
      : `Benchmark: only ${f.categoryComps} live comparable(s) in ${p.category ?? 'its category'}; treat ${money(f.valueUsd)} as thin-evidence and recheck monthly.`,
    `Odds check: launch-odds proxy ${(f.odds * 100).toFixed(0)}% gives expected value ${money(f.expectedUsd)}; verdict ${verdict} — ${verdict === 'FARM NOW' ? 'start this week' : verdict === 'FARM SMALL' ? 'start small, scale on announcements' : verdict === 'WATCH' ? 'no capital yet, review monthly' : 'skip capital, revisit next snapshot'}.`,
    guard,
  ];
  return { steps, monthlyCost, minutesPerWeek: minutes, verdict };
}
