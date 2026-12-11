// Farm plans: concrete, costed steps generated from each protocol's own
// figures — its category's core action, its cheapest chain's bridge and gas
// costs, a position sized to its TVL and implied value, a cadence matched
// to its momentum, and a risk step taken from its own flags. No two rows
// share a plan because no two rows share the numbers.

import type { Protocol, RiskFlag } from './model.ts';

export interface FarmPlan {
  steps: string[];
  capitalUsd: number; // position size the plan assumes
  estCostUsd: number; // bridge + gas + fees over the whole plan, excl. capital
  weeks: number;
  minutesPerWeek: number;
}

// Rough per-transaction gas and one-way bridge cost by chain, in dollars.
// Deliberately conservative round numbers a reader can budget against.
const CHAIN_COSTS: Record<string, { gas: number; bridge: number }> = {
  Ethereum: { gas: 6.5, bridge: 14 },
  Arbitrum: { gas: 0.35, bridge: 4 },
  Base: { gas: 0.12, bridge: 3 },
  Optimism: { gas: 0.18, bridge: 3 },
  Polygon: { gas: 0.04, bridge: 2 },
  BSC: { gas: 0.25, bridge: 3 },
  Solana: { gas: 0.02, bridge: 5 },
  Avalanche: { gas: 0.3, bridge: 4 },
  Linea: { gas: 0.15, bridge: 3 },
  Scroll: { gas: 0.12, bridge: 3 },
  zkSync: { gas: 0.2, bridge: 3 },
  Blast: { gas: 0.15, bridge: 3 },
  Mantle: { gas: 0.1, bridge: 3 },
  Sei: { gas: 0.05, bridge: 4 },
  Sui: { gas: 0.05, bridge: 5 },
  Aptos: { gas: 0.05, bridge: 5 },
  Hyperliquid: { gas: 0.1, bridge: 6 },
  Berachain: { gas: 0.2, bridge: 4 },
  Sonic: { gas: 0.05, bridge: 4 },
  Unichain: { gas: 0.08, bridge: 3 },
};
const DEFAULT_CHAIN = { gas: 0.5, bridge: 5 };

function cheapestChain(p: Protocol): { name: string; gas: number; bridge: number } {
  let best = { name: p.chains[0] ?? 'Ethereum', ...DEFAULT_CHAIN };
  for (const name of p.chains) {
    const c = CHAIN_COSTS[name] ?? DEFAULT_CHAIN;
    if (c.gas + c.bridge / 10 < best.gas + best.bridge / 10) best = { name, ...c };
  }
  return best;
}

const fmtUsd = (n: number): string =>
  n >= 1000 ? `$${Math.round(n).toLocaleString('en-US')}` : `$${n.toFixed(n < 10 ? 2 : 0)}`;

// The core action a farmer repeats, by category. Each entry: what to do
// with the position, how many transactions one session takes, and the
// ongoing fee drag as a share of capital over the plan.
const CATEGORY_ACTIONS: Record<
  string,
  { action: string; txPerSession: number; feeShare: number }
> = {
  Dexs: {
    action: 'provide liquidity in its two deepest pools and route a few swaps a week through them',
    txPerSession: 4, feeShare: 0.004,
  },
  Lending: {
    action: 'supply stablecoins, borrow against them at under 50% LTV and re-supply once (a single gentle loop)',
    txPerSession: 3, feeShare: 0.002,
  },
  'Risk Curators': {
    action: 'deposit into its curated vaults, split across at least two risk tiers so one curator call cannot wipe the position',
    txPerSession: 2, feeShare: 0.001,
  },
  'Onchain Capital Allocator': {
    action: 'allocate to its flagship strategy vault and leave the allocation untouched between weekly checks',
    txPerSession: 2, feeShare: 0.001,
  },
  Yield: {
    action: 'deposit into its highest-TVL yield vault and auto-compound rewards weekly instead of claiming them',
    txPerSession: 2, feeShare: 0.002,
  },
  'Yield Aggregator': {
    action: 'deposit into its main aggregator vault and let it rotate strategies; check the underlying mix weekly',
    txPerSession: 2, feeShare: 0.002,
  },
  RWA: {
    action: 'mint or buy its tokenised asset and hold it in the protocol, completing any KYC tier it offers',
    txPerSession: 2, feeShare: 0.003,
  },
  Derivatives: {
    action: 'trade perps with small size and tight stops to build volume without paying for it in liquidations',
    txPerSession: 6, feeShare: 0.01,
  },
  'Basis Trading': {
    action: 'run its delta-neutral basis position (long spot, short perp) and rebalance only when funding flips sign',
    txPerSession: 3, feeShare: 0.004,
  },
  CDP: {
    action: 'mint its stablecoin against blue-chip collateral at a conservative ratio and keep the debt open',
    txPerSession: 2, feeShare: 0.002,
  },
  'Prediction Market': {
    action: 'trade its most liquid markets with small tickets, favouring markets that resolve within the plan window',
    txPerSession: 5, feeShare: 0.008,
  },
  Restaking: {
    action: 'restake through its operator set and delegate to at least two operators to spread slashing risk',
    txPerSession: 2, feeShare: 0.001,
  },
  'Liquidity Manager': {
    action: 'deposit into its managed LP ranges and let the manager rebalance; verify range uptime weekly',
    txPerSession: 2, feeShare: 0.003,
  },
  'Leveraged Farming': {
    action: 'open a low-leverage farm (under 2x) and set a liquidation alert before anything else',
    txPerSession: 3, feeShare: 0.006,
  },
  Chain: {
    action: 'bridge in, use its native DEX and lending markets weekly, and hold a small gas-token balance',
    txPerSession: 5, feeShare: 0.004,
  },
  'Staking Pool': {
    action: 'stake through its pool and keep the receipt token in the same wallet for snapshot eligibility',
    txPerSession: 1, feeShare: 0.001,
  },
};
const DEFAULT_ACTION = {
  action: 'use its core product weekly with a real position, not dust transactions',
  txPerSession: 3, feeShare: 0.003,
};

export function farmPlan(p: Protocol, impliedUsd: number, flags: RiskFlag[]): FarmPlan {
  const chain = cheapestChain(p);
  const act = CATEGORY_ACTIONS[p.category ?? ''] ?? DEFAULT_ACTION;

  // Position sized to the opportunity and the protocol's depth: a slice of
  // implied value, capped so it stays a small share of TVL.
  let capital = Math.min(20_000, Math.max(300, impliedUsd * 0.0002));
  capital = Math.min(capital, Math.max(250, p.tvl_usd * 0.0005));
  const shrinking = flags.some((f) => f.label.includes('falling') || f.label.includes('shrinking'));
  if (shrinking) capital *= 0.5;
  capital = Math.round(capital / 10) * 10;

  // Cadence: hotter momentum, shorter and denser plan; quiet protocols get
  // a longer, lighter one. Snapshots reward duration, so never under 8 weeks.
  const hot = (p.change_7d ?? 0) >= 10;
  const weeks = hot ? 8 : (p.change_7d ?? 0) <= -5 ? 14 : 12;
  const sessionsPerWeek = hot ? 3 : 2;
  const minutesPerWeek = sessionsPerWeek * (act.txPerSession * 3 + 6);

  const txCount = 2 + weeks * sessionsPerWeek * act.txPerSession + 2;
  const gasCost = txCount * chain.gas;
  const feeCost = capital * act.feeShare * (weeks / 12);
  const estCost = chain.bridge + gasCost + feeCost;

  const tranche = Math.round(capital / 3 / 10) * 10;
  const steps: string[] = [
    `Bridge ${fmtUsd(capital)} to ${chain.name} (about ${fmtUsd(chain.bridge)} in bridge fees) into a fresh wallet you will keep for this farm alone; one wallet, organic use, no Sybil splitting.`,
    `Enter in three tranches of about ${fmtUsd(tranche)} over the first week: ${act.action}. Staggering entries averages the price and looks like a user, not a snapshot hunter.`,
    `Run ${sessionsPerWeek} sessions a week for ${weeks} weeks (about ${minutesPerWeek} minutes a week, ${txCount} transactions in total at roughly ${fmtUsd(chain.gas)} gas each on ${chain.name}).`,
    `Keep the full ${fmtUsd(capital)} position open through the whole ${weeks} weeks; snapshots are usually unannounced and retroactive, so idle weeks still count and early exits forfeit them.`,
  ];

  const flagStep = flags.find((f) => f.label === 'TVL falling fast' || f.label === 'Very young' || f.label === 'TVL spike');
  if (flagStep?.label === 'TVL falling fast') {
    steps.push(
      `Size is halved on purpose: TVL fell ${Math.abs(p.change_7d ?? 0).toFixed(1)}% in 7 days. Re-check weekly and cut the position if TVL drops another 15% from here.`,
    );
  } else if (flagStep?.label === 'Very young') {
    steps.push(
      'The protocol is young, so keep the position at this size until it has survived a full quarter; do not chase points multipliers with size you cannot afford to lose to a bug.',
    );
  } else if (flagStep?.label === 'TVL spike') {
    steps.push(
      `TVL jumped ${(p.change_7d ?? 0).toFixed(1)}% in a week; wait for two calmer weeks before adding beyond ${fmtUsd(capital)}, in case the inflow is mercenary and leaves.`,
    );
  }

  steps.push(
    `Track any points or leaderboard weekly and screenshot your balance; if a points programme starts, the same ${fmtUsd(capital)} usually earns retroactively for the weeks already farmed.`,
    `Budget about ${fmtUsd(estCost)} all-in for bridge, gas and fees over the ${weeks} weeks, on top of the ${fmtUsd(capital)} position itself; if a token launches, claim in the first window and sell into strength rather than holding the full airdrop.`,
  );

  return {
    steps,
    capitalUsd: capital,
    estCostUsd: Math.round(estCost * 100) / 100,
    weeks,
    minutesPerWeek,
  };
}
