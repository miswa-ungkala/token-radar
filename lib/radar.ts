// Board assembly: accounting funnel, ranking by expected value
// (implied value x fitted launch odds), comparables, risk flags,
// sensitivities, and the data payload the dashboard renders.

import {
  OddsModel,
  ValueModel,
  crossValidate,
  isCandidate,
  leaveOneOut,
  median,
  naiveBaseline,
  recordsToken,
  validateOdds,
  walkForward,
  type Protocol,
  type Snapshot,
} from './model.ts';
import { farmPlan, type RowFacts } from './farm.ts';

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface RadarData {
  asOf: string;
  source: string;
  accounting: { label: string; count: number }[];
  validation: { label: string; n: number; medianFold: number; within3x: number }[];
  placebos: { label: string; medianFold: number; verdict: string }[];
  odds: { n: number; baseRate: number; auc: number; brier: number; baseBrier: number; calibration: { bin: string; predicted: number; observed: number; count: number }[] };
  coefficients: { term: string; value: number }[];
  categoryOffsets: { category: string; offset: number; comps: number }[];
  band50: number;
  band80: number;
  rows: Record<string, unknown>[];
  liveSeparated: number;
  watchlistCovered: number;
  watchlistTotal: number;
}

function flagsFor(p: Protocol, categoryComps: number, odds: number, asOf: string): string[] {
  const flags: string[] = [];
  if (categoryComps < 3) flags.push(`Thin evidence: ${categoryComps} live comparable(s) in category`);
  if ((p.change_7d ?? 0) < -10) flags.push(`TVL bleeding ${(p.change_7d ?? 0).toFixed(1)}% in 7d`);
  if (p.chains.length === 1) flags.push(`Single-chain (${p.chains[0]}) concentration`);
  if (!p.listed_at) flags.push('No listing date in snapshot');
  else {
    const years = (Date.parse(asOf) - Date.parse(p.listed_at)) / (365.25 * 24 * 3600 * 1000);
    if (years > 4) flags.push(`${years.toFixed(1)}y tracked with no token recorded`);
    if (years < 0.5) flags.push(`Only ${(years * 12).toFixed(0)} months tracked`);
  }
  if (odds < 0.3) flags.push(`Low launch-odds proxy ${(odds * 100).toFixed(0)}%`);
  if (p.tvl_usd < 10_000_000) flags.push('Small TVL, value estimate is fragile');
  return flags;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const valueModel = new ValueModel(snapshot);
  const oddsModel = new OddsModel(snapshot);
  const live = valueModel.trainingSet();
  const fit = valueModel.fit(live);
  const oddsBeta = oddsModel.fit(oddsModel.universe());

  const cv = crossValidate(valueModel, 'core');
  const loo = leaveOneOut(valueModel);
  const wf = walkForward(valueModel);
  const naive = naiveBaseline(valueModel);
  const sortedResid = [...cv.residuals].sort((a, b) => a - b);
  const band50 = Math.exp(sortedResid[Math.floor(0.5 * sortedResid.length)]!);
  const band80 = Math.exp(sortedResid[Math.floor(0.8 * sortedResid.length)]!);

  const placeboVariants = [
    { variant: 'plus-age' as const, label: '+ age term' },
    { variant: 'plus-quad' as const, label: '+ size-curve quadratic' },
    { variant: 'plus-share' as const, label: '+ category TVL share' },
    { variant: 'ols' as const, label: 'OLS instead of median regression' },
    { variant: 'huber' as const, label: 'Huber instead of median regression' },
  ];
  const placebos = placeboVariants.map(({ variant, label }) => {
    const r = crossValidate(valueModel, variant, 12);
    return {
      label,
      medianFold: r.medianFold,
      verdict: r.medianFold < cv.medianFold ? 'kept under review' : 'dropped: CV worse',
    };
  });

  const oddsValidation = validateOdds(oddsModel);

  const candidates = snapshot.protocols.filter(isCandidate);
  const watchlist = new Set(snapshot.watchlist);
  const compsByCategory = new Map<string, number>();
  for (const p of live) compsByCategory.set(p.category ?? 'Uncategorised', (compsByCategory.get(p.category ?? 'Uncategorised') ?? 0) + 1);

  const facts: RowFacts[] = candidates.map((p) => {
    const valueUsd = Math.exp(valueModel.predictLog(fit, p));
    const odds = oddsModel.predict(oddsBeta, p);
    const comparables = live
      .filter((q) => (q.category ?? 'Uncategorised') === (p.category ?? 'Uncategorised'))
      .map((q) => ({ name: q.name, ratio: q.mcap_usd! / q.tvl_usd, tvl: q.tvl_usd, dist: Math.abs(Math.log(q.tvl_usd) - Math.log(p.tvl_usd)) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 3)
      .map(({ name, ratio, tvl }) => ({ name, ratio, tvl }));
    const categoryComps = compsByCategory.get(p.category ?? 'Uncategorised') ?? 0;
    const slope = fit.beta[1]!;
    return {
      protocol: p,
      rank: 0,
      valueUsd,
      odds,
      expectedUsd: valueUsd * odds,
      band50,
      band80,
      watchlist: watchlist.has(p.slug),
      comparables,
      categoryComps,
      flags: flagsFor(p, categoryComps, odds, snapshot.as_of),
      sensitivities: [
        { label: 'TVL +25%', effect: `value x${Math.pow(1.25, slope).toFixed(2)} (size slope ${slope.toFixed(2)})` },
        { label: 'Growth +10pp', effect: `value x${Math.exp(fit.beta[2]! * (Math.tanh(((p.change_7d ?? 0) + 10) / 15) - Math.tanh((p.change_7d ?? 0) / 15))).toFixed(2)}` },
        { label: 'Category offset', effect: `x${Math.exp(fit.offsets.get(p.category ?? 'Uncategorised') ?? 0).toFixed(2)} vs global curve (${categoryComps} comps)` },
        { label: 'Odds +10pp', effect: `expected value +${Math.round(valueUsd * 0.1).toLocaleString('en-US')} USD` },
      ],
    };
  });

  // Rank by expected value; implied_value_usd carries that same expected
  // value so the board's stated value falls monotonically with rank.
  facts.sort((a, b) => b.expectedUsd - a.expectedUsd || (a.protocol.slug < b.protocol.slug ? -1 : 1));
  facts.forEach((f, i) => (f.rank = i + 1));

  const board: BoardRow[] = [];
  const rows: Record<string, unknown>[] = [];
  for (const f of facts) {
    const plan = farmPlan(f);
    const implied = Math.max(1, Math.round(f.expectedUsd));
    board.push({
      slug: f.protocol.slug,
      name: f.protocol.name,
      rank: f.rank,
      implied_value_usd: implied,
      farm_steps: plan.steps,
    });
    rows.push({
      rank: f.rank,
      slug: f.protocol.slug,
      name: f.protocol.name,
      category: f.protocol.category ?? 'Uncategorised',
      chains: f.protocol.chains,
      tvl: f.protocol.tvl_usd,
      growth7d: f.protocol.change_7d,
      listedAt: f.protocol.listed_at,
      watchlist: f.watchlist,
      valueUsd: Math.round(f.valueUsd),
      odds: Math.round(f.odds * 1000) / 1000,
      expectedUsd: implied,
      band50: Math.round(f.band50 * 100) / 100,
      band80: Math.round(f.band80 * 100) / 100,
      verdict: plan.verdict,
      monthlyCost: Math.round(plan.monthlyCost * 100) / 100,
      minutesPerWeek: plan.minutesPerWeek,
      comparables: f.comparables,
      categoryComps: f.categoryComps,
      flags: f.flags,
      sensitivities: f.sensitivities,
      farmSteps: plan.steps,
    });
  }
  // Enforce monotone implied values after rounding.
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      board[i]!.implied_value_usd = board[i - 1]!.implied_value_usd;
      (rows[i] as { expectedUsd: number }).expectedUsd = board[i]!.implied_value_usd;
    }
  }

  const noToken = snapshot.protocols.filter((p) => !recordsToken(p)).length;
  const liveSeparated = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0).length;
  const radar: RadarData = {
    asOf: snapshot.as_of,
    source: snapshot.source,
    accounting: [
      { label: 'protocols scanned', count: snapshot.protocols.length },
      { label: 'record a token', count: snapshot.protocols.length - noToken },
      { label: 'record no token', count: noToken },
      { label: 'excluded wrapped/staked/versioned', count: noToken - candidates.length },
      { label: 'ranked pre-token', count: candidates.length },
      { label: 'watchlist covered', count: facts.filter((f) => f.watchlist).length },
      { label: 'live tokens separated', count: liveSeparated },
      { label: 'value-model training comps', count: live.length },
    ],
    validation: [
      { label: cv.label, n: live.length, medianFold: cv.medianFold, within3x: cv.within3x },
      { label: loo.label, n: loo.n, medianFold: loo.medianFold, within3x: loo.within3x },
      { label: wf.label, n: wf.n, medianFold: wf.medianFold, within3x: wf.within3x },
      { label: naive.label, n: live.length, medianFold: naive.medianFold, within3x: naive.within3x },
    ],
    placebos,
    odds: oddsValidation,
    coefficients: [
      { term: 'intercept', value: fit.beta[0]! },
      { term: 'log TVL slope', value: fit.beta[1]! },
      { term: 'growth (tanh 7d/15)', value: fit.beta[2]! },
      { term: 'log chains', value: fit.beta[3]! },
    ],
    categoryOffsets: [...fit.offsets.entries()]
      .map(([category, offset]) => ({ category, offset, comps: compsByCategory.get(category) ?? 0 }))
      .sort((a, b) => b.offset - a.offset),
    band50,
    band80,
    rows,
    liveSeparated,
    watchlistCovered: facts.filter((f) => f.watchlist).length,
    watchlistTotal: snapshot.watchlist.length,
  };
  return { board, radar };
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

/** Self-check mirroring the gate's board rules; returns the first issue or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `rows ${board.length} outside 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const ranks = new Set<number>();
  for (const row of board) {
    if (!slugs.has(row.slug)) return `invented slug ${row.slug}`;
    if (seen.has(row.slug)) return `duplicate slug ${row.slug}`;
    seen.add(row.slug);
    if (!row.name) return `empty name ${row.slug}`;
    if (!Number.isInteger(row.rank) || row.rank < 1) return `bad rank ${row.slug}`;
    ranks.add(row.rank);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1) return `bad value ${row.slug}`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `farm steps count ${row.slug}`;
    for (const s of row.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `farm step length ${row.slug}: ${t.length}`;
    }
  }
  for (let r = 1; r <= board.length; r++) if (!ranks.has(r)) return `missing rank ${r}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return 'implied value rises with rank';
  }
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist missing ${slug}`;
  const plans = new Set(board.map((r) => r.farm_steps.join('|')));
  if (plans.size !== board.length) return `farm plans not unique: ${plans.size}/${board.length}`;
  return null;
}

export { median };
