// Synthetic snapshot tests for Token Radar, model radar-2.
//
// The sealed snapshot is one draw. A model that only works on it may be
// memorizing it, so this file scores synthetic snapshots instead: a brand-new
// protocol, a giant that stopped growing, a young protocol growing fast, a
// multi-chain protocol, two categories with different market multiples, and
// the exclusion rule's edge cases. It also checks the model on the real
// snapshot for stability (growth-weight sensitivity, determinism, farm-plan
// distinctness) — the constants must be robust, not knife-edge.
//
// Run from the repository root:
//   node test/synthetic.ts [--input <snapshot.json|directory>]
// Without --input it tries the kit's input/snapshot.json next to this repo;
// when that file is absent the real-snapshot scenarios are skipped and the
// synthetic ones still run. Node 22, standard library only, no network,
// no wall clock: every expected number below is computed by hand from the
// model's formula, so a failure means the model changed, not the test.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODEL,
  ageDays,
  boardIssue,
  buildBoard,
  calibrateMultiples,
  farmSteps,
  impliedValue,
  isRankable,
  parseSnapshot,
  stepText,
} from '../lib/model.ts';
import type { Snapshot, SnapshotProtocol } from '../lib/model.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const NODE = process.argv[1] ?? 'test/synthetic.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail: string): void {
  if (ok) {
    passed++;
    console.log(`  pass  ${name}: ${detail}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL  ${name}: ${detail}`);
  }
}

function near(a: number, b: number, tol: number): boolean {
  return Math.abs(a - b) <= tol;
}

/** One protocol, with the fields the test cares about overridden. */
function proto(over: Partial<SnapshotProtocol> & { slug: string }): SnapshotProtocol {
  return {
    slug: over.slug,
    name: over.name ?? over.slug,
    category: over.category ?? 'Lending',
    chains: over.chains ?? ['Ethereum'],
    tvl_usd: over.tvl_usd ?? 100_000_000,
    change_7d: over.change_7d ?? null,
    mcap_usd: over.mcap_usd ?? null,
    listed_at: over.listed_at ?? null,
    gecko_id: over.gecko_id ?? null,
    symbol: over.symbol ?? null,
  };
}

function snap(protocols: SnapshotProtocol[], watchlist: string[], asOf = '2026-11-14'): Snapshot {
  return { as_of: asOf, source: 'synthetic test snapshot', floor_usd: 50_000_000, protocols, watchlist };
}

/** The multiple every protocol gets in a snapshot with no live-token rows: the 0.25 fallback. */
const NO_LIVE_MULTIPLE = 0.25;

console.log('synthetic snapshots — model radar-2');

// A. A brand-new protocol: no listing date, no 7-day change, small TVL.
//    Maturity falls back to the unknown-age 365 days: 0.6 + 365/1095 x 0.4.
//    implied = 60M x 0.25 x 1.0 x 0.7333 x 1.0 = 11,000,000.
{
  const p = proto({ slug: 'fresh-protocol', tvl_usd: 60_000_000, change_7d: null, listed_at: null });
  const v = impliedValue(p, '2026-11-14', MODEL, NO_LIVE_MULTIPLE);
  check('A new protocol', near(v.implied, 11_000_000, 2) && v.age === null && near(v.maturityMult, 0.7333, 0.0001),
    `implied $${v.implied.toLocaleString('en-US')} (expected $11,000,000), age ${v.age}, maturity ${v.maturityMult.toFixed(4)}`);
}

// B. The growth clamp: +500% is clamped to +120% (multiplier 1.6), -90% to -60% (0.7).
{
  const hot = proto({ slug: 'spike', change_7d: 500 });
  const cold = proto({ slug: 'crash', change_7d: -90 });
  const hv = impliedValue(hot, '2026-11-14', MODEL, NO_LIVE_MULTIPLE);
  const cv = impliedValue(cold, '2026-11-14', MODEL, NO_LIVE_MULTIPLE);
  check('B growth clamp', hv.growthPct === 120 && near(hv.growthMult, 1.6, 0.0001) && cv.growthPct === -60 && near(cv.growthMult, 0.7, 0.0001),
    `+500% -> ${hv.growthPct}% x${hv.growthMult}, -90% -> ${cv.growthPct}% x${cv.growthMult}`);
}

// C. Young and hot vs old and flat, same TVL: the youth discount beats the growth.
//    Young (30 days, +110%): 500M x 0.25 x 1.55 x 0.6110 = ~118.4M.
//    Old (1500 days, 0%):   500M x 0.25 x 1.00 x 1.00  = 125M.
{
  const young = proto({ slug: 'young-hot', tvl_usd: 500_000_000, change_7d: 110, listed_at: '2026-10-15' });
  const old = proto({ slug: 'old-flat', tvl_usd: 500_000_000, change_7d: 0, listed_at: '2022-10-01' });
  const yv = impliedValue(young, '2026-11-14', MODEL, NO_LIVE_MULTIPLE);
  const ov = impliedValue(old, '2026-11-14', MODEL, NO_LIVE_MULTIPLE);
  check('C youth discount', ov.implied > yv.implied && near(yv.implied / ov.implied, 0.947, 0.005) && yv.age === 30,
    `young+hot $${yv.implied.toLocaleString('en-US')} vs old+flat $${ov.implied.toLocaleString('en-US')} (ratio ${(yv.implied / ov.implied).toFixed(3)}, age ${yv.age}d)`);
}

// D. Breadth: five chains beat one chain by exactly 1.08 on the same record.
{
  const one = proto({ slug: 'single-chain', chains: ['Ethereum'] });
  const five = proto({ slug: 'five-chain', chains: ['Ethereum', 'Arbitrum', 'Base', 'Solana', 'Polygon'] });
  const a = impliedValue(one, '2026-11-14', MODEL, NO_LIVE_MULTIPLE);
  const b = impliedValue(five, '2026-11-14', MODEL, NO_LIVE_MULTIPLE);
  check('D breadth', near(b.implied / a.implied, 1.08, 0.001) && near(b.breadthMult, 1.08, 0.0001) && near(a.breadthMult, 1.0, 0.0001),
    `5 chains x${b.breadthMult} vs 1 chain x${a.breadthMult}, implied ratio ${(b.implied / a.implied).toFixed(3)}`);
}

// E. Category multiples come from the snapshot's own live tokens: five live
//    Basis Trading rows at 0.65 and five live Yield Aggregator rows at 0.05
//    give two identical pre-token protocols implied values 13x apart.
{
  const live: SnapshotProtocol[] = [];
  for (let i = 0; i < 5; i++) {
    live.push(proto({ slug: `basis-live-${i}`, category: 'Basis Trading', tvl_usd: 100_000_000, mcap_usd: 65_000_000, gecko_id: `basis-${i}`, symbol: 'BAS' }));
    live.push(proto({ slug: `yield-live-${i}`, category: 'Yield Aggregator', tvl_usd: 100_000_000, mcap_usd: 5_000_000, gecko_id: `yield-${i}`, symbol: 'YLD' }));
  }
  const basis = proto({ slug: 'basis-new', category: 'Basis Trading', tvl_usd: 200_000_000, change_7d: 0, listed_at: '2024-01-01' });
  const yieldAg = proto({ slug: 'yield-new', category: 'Yield Aggregator', tvl_usd: 200_000_000, change_7d: 0, listed_at: '2024-01-01' });
  const s = snap([...live, basis, yieldAg], ['basis-new', 'yield-new']);
  const cal = calibrateMultiples(s, MODEL);
  const board = buildBoard(s, MODEL);
  const bySlug = new Map(board.map((r) => [r.slug, r]));
  const b = bySlug.get('basis-new')!;
  const y = bySlug.get('yield-new')!;
  check('E category multiples', near(b.implied_value_usd / y.implied_value_usd, 13, 0.05) && near(b.model.category_multiple, 0.65, 0.001) && near(y.model.category_multiple, 0.05, 0.001),
    `Basis multiple ${b.model.category_multiple} vs Yield Aggregator ${y.model.category_multiple}, implied ratio ${(b.implied_value_usd / y.implied_value_usd).toFixed(2)} (global ${cal.global})`);
}

// F. The exclusion rule: wrapped, staked, bridged, CEX, versioned and
//    exchange-prefixed names, and every live-token protocol, stay off the
//    board; one clean pre-token protocol stays on it.
{
  const rows = [
    proto({ slug: 'clean-one', name: 'Clean Protocol', category: 'Lending' }),
    proto({ slug: 'wrapped-one', name: 'Wrapped Clean', category: 'Lending' }),
    proto({ slug: 'staked-one', name: 'Staked Clean', category: 'Lending' }),
    proto({ slug: 'bridge-one', name: 'Bridge One', category: 'Bridge' }),
    proto({ slug: 'cex-one', name: 'Cex One', category: 'CEX' }),
    proto({ slug: 'versioned-one', name: 'Clean Protocol V2', category: 'Lending' }),
    proto({ slug: 'exchange-one', name: 'Binance Clean', category: 'Lending' }),
    proto({ slug: 'live-one', name: 'Live One', category: 'Lending', mcap_usd: 10_000_000, gecko_id: 'live', symbol: 'LIVE' }),
  ];
  const s = snap(rows, ['clean-one']);
  const board = buildBoard(s, MODEL);
  const slugs = board.map((r) => r.slug);
  check('F exclusion', slugs.length === 1 && slugs[0] === 'clean-one' && !isRankable(rows[1]!) && !isRankable(rows[7]!),
    `board holds [${slugs.join(', ')}] of ${rows.length} candidates`);
}

// L. A quiet week: every 7-day change is 0, so growth adds nothing and the
//    board ranks by TVL x multiple x maturity x breadth. Two live Lending
//    rows at 0.10 and five live Dexs rows at 0.40 fix the multiples; the
//    global median of the ten live ratios is 0.40 (the upper median).
{
  const live: SnapshotProtocol[] = [];
  for (let i = 0; i < 5; i++) {
    live.push(proto({ slug: `lend-live-${i}`, category: 'Lending', tvl_usd: 100_000_000, mcap_usd: 10_000_000, gecko_id: `lend-${i}`, symbol: 'LEND' }));
    live.push(proto({ slug: `dex-live-${i}`, category: 'Dexs', tvl_usd: 100_000_000, mcap_usd: 40_000_000, gecko_id: `dex-${i}`, symbol: 'DEX' }));
  }
  const rows = [
    proto({ slug: 'd-other', name: 'D Other', category: 'Other', tvl_usd: 1_000_000_000, change_7d: 0, listed_at: '2024-01-01' }),
    proto({ slug: 'b-dex', name: 'B Dex', category: 'Dexs', tvl_usd: 200_000_000, change_7d: 0, listed_at: '2024-01-01' }),
    proto({ slug: 'a-lend', name: 'A Lend', category: 'Lending', tvl_usd: 500_000_000, change_7d: 0, listed_at: '2024-01-01' }),
    proto({ slug: 'c-lend', name: 'C Lend', category: 'Lending', tvl_usd: 100_000_000, change_7d: 0, listed_at: '2024-01-01' }),
  ];
  const s = snap([...live, ...rows], ['d-other', 'b-dex', 'a-lend', 'c-lend']);
  const cal = calibrateMultiples(s, MODEL);
  const board = buildBoard(s, MODEL);
  const order = board.map((r) => r.slug).join(',');
  const bySlug = new Map(board.map((r) => [r.slug, r]));
  check('L quiet week', order === 'd-other,b-dex,a-lend,c-lend' && boardIssue(board, s) === null &&
    near(bySlug.get('a-lend')!.model.category_multiple, 0.1, 0.001) &&
    near(bySlug.get('b-dex')!.model.category_multiple, 0.4, 0.001) &&
    near(bySlug.get('d-other')!.model.category_multiple, 0.4, 0.001) && near(cal.global, 0.4, 0.001),
    `order [${order}] (expected d-other,b-dex,a-lend,c-lend), multiples Lending ${bySlug.get('a-lend')!.model.category_multiple}, Dexs ${bySlug.get('b-dex')!.model.category_multiple}, global ${cal.global}`);
}

// M. A viral week: every 7-day change is +500%, clamped to +120% for every
//    row, so every implied value scales by exactly the same 1.6x and the
//    order is the quiet week's order. A market-wide spike must not reshuffle
//    the board.
{
  const live: SnapshotProtocol[] = [];
  for (let i = 0; i < 5; i++) {
    live.push(proto({ slug: `lend-live-${i}`, category: 'Lending', tvl_usd: 100_000_000, mcap_usd: 10_000_000, gecko_id: `lend-${i}`, symbol: 'LEND' }));
    live.push(proto({ slug: `dex-live-${i}`, category: 'Dexs', tvl_usd: 100_000_000, mcap_usd: 40_000_000, gecko_id: `dex-${i}`, symbol: 'DEX' }));
  }
  const mk = (growth: number): Snapshot => {
    const rows = [
      proto({ slug: 'd-other', name: 'D Other', category: 'Other', tvl_usd: 1_000_000_000, change_7d: growth, listed_at: '2024-01-01' }),
      proto({ slug: 'b-dex', name: 'B Dex', category: 'Dexs', tvl_usd: 200_000_000, change_7d: growth, listed_at: '2024-01-01' }),
      proto({ slug: 'a-lend', name: 'A Lend', category: 'Lending', tvl_usd: 500_000_000, change_7d: growth, listed_at: '2024-01-01' }),
      proto({ slug: 'c-lend', name: 'C Lend', category: 'Lending', tvl_usd: 100_000_000, change_7d: growth, listed_at: '2024-01-01' }),
    ];
    return snap([...live, ...rows], ['d-other', 'b-dex', 'a-lend', 'c-lend']);
  };
  const quiet = buildBoard(mk(0), MODEL);
  const viral = buildBoard(mk(500), MODEL);
  const sameOrder = quiet.map((r) => r.slug).join(',') === viral.map((r) => r.slug).join(',');
  const scaled = viral.every((r, i) => near(r.implied_value_usd / quiet[i]!.implied_value_usd, 1.6, 0.001));
  check('M viral week', sameOrder && scaled && boardIssue(viral, mk(500)) === null,
    `order ${sameOrder ? 'identical to the quiet week' : 'RESHUFFLED'} [${viral.map((r) => r.slug).join(',')}], every implied value 1.6x the quiet one: ${scaled}`);
}

// N. A thin category: two live tokens are not enough for a category
//    multiple (five are needed), so the pre-token row in it is priced at the
//    global median — never at the median of two.
{
  const live: SnapshotProtocol[] = [];
  for (let i = 0; i < 5; i++) {
    live.push(proto({ slug: `lend-live-${i}`, category: 'Lending', tvl_usd: 100_000_000, mcap_usd: 10_000_000, gecko_id: `lend-${i}`, symbol: 'LEND' }));
  }
  live.push(proto({ slug: 'thin-live-0', category: 'Thin Cat', tvl_usd: 100_000_000, mcap_usd: 50_000_000, gecko_id: 'thin-0', symbol: 'THN' }));
  live.push(proto({ slug: 'thin-live-1', category: 'Thin Cat', tvl_usd: 100_000_000, mcap_usd: 60_000_000, gecko_id: 'thin-1', symbol: 'THN' }));
  const thin = proto({ slug: 'thin-new', name: 'Thin New', category: 'Thin Cat', tvl_usd: 100_000_000, change_7d: 0, listed_at: '2024-01-01' });
  const s = snap([...live, thin], ['thin-new']);
  const cal = calibrateMultiples(s, MODEL);
  const board = buildBoard(s, MODEL);
  const row = board.find((r) => r.slug === 'thin-new')!;
  check('N thin category', near(row.model.category_multiple, cal.global, 0.0001) && !cal.byCategory.has('Thin Cat') && board.length === 1,
    `Thin Cat has 2 live tokens: row multiple ${row.model.category_multiple} = global ${cal.global} (the median of two, 0.55, is never used)`);
}

// P. Comparables are bracketed in log space, not absolute space: for a
//    multiple of 0.05, a live token at 0.30 (6x off) is a nearer comparable
//    than one at 0.001 (50x off), even though the absolute distance says
//    the opposite. The category has no live token of its own, so the picks
//    come from other categories and must be the two closest in log space.
{
  const live: SnapshotProtocol[] = [];
  for (let i = 0; i < 2; i++) {
    live.push(proto({ slug: `lend-live-${i}`, category: 'Lending', tvl_usd: 100_000_000, mcap_usd: 5_000_000, gecko_id: `lend-${i}`, symbol: 'LEND' }));
  }
  live.push(proto({ slug: 'far-low', category: 'Dexs', tvl_usd: 100_000_000, mcap_usd: 100_000, gecko_id: 'far-low', symbol: 'LOW' }));
  live.push(proto({ slug: 'near-high', category: 'Dexs', tvl_usd: 100_000_000, mcap_usd: 30_000_000, gecko_id: 'near-high', symbol: 'HI' }));
  const row = proto({ slug: 'new-one', name: 'New One', category: 'Other', tvl_usd: 100_000_000, change_7d: 0, listed_at: '2024-01-01' });
  const s = snap([...live, row], ['new-one']);
  const cal = calibrateMultiples(s, MODEL);
  const board = buildBoard(s, MODEL);
  const got = board[0]!;
  const names = got.comparables.map((c) => c.name);
  check('P comparables in log space', near(cal.global, 0.05, 0.001) && near(got.model.category_multiple, 0.05, 0.001) &&
    names.includes('near-high') && !names.includes('far-low') && got.comparables.every((c) => !c.same_category),
    `global ${cal.global}, comparables [${names.join(', ')}] — 0.30 picked, 0.001 not`);
}

// The real snapshot, when --input finds it.
const argAt = process.argv.indexOf('--input');
const inputArg = argAt >= 0 && argAt + 1 < process.argv.length ? process.argv[argAt + 1]! : join(here, '..', '..', 'token-radar-01-kit', 'token-radar-01-kit', 'input', 'snapshot.json');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  console.log(`real snapshot — skipped: no snapshot at ${inputFile} (pass --input <snapshot.json|directory>)`);
} else {
  const real = parseSnapshot(readFileSync(inputFile, 'utf8'));
  console.log(`real snapshot — ${real.protocols.length} protocols, as_of ${real.as_of}`);

  // G. The sealed board: 196 rows, ranks 1..196, implied non-increasing,
  //    watchlist 40/40, no duplicate slug, and the gate accepts it.
  {
    const board = buildBoard(real, MODEL);
    const ranksOk = board.every((r, i) => r.rank === i + 1);
    const orderOk = board.every((r, i) => i === 0 || r.implied_value_usd <= board[i - 1]!.implied_value_usd);
    const watchOk = real.watchlist.every((s) => board.some((r) => r.slug === s));
    const uniqueOk = new Set(board.map((r) => r.slug)).size === board.length;
    const gateOk = boardIssue(board, real) === null;
    const top = board[0]!;
    check('G sealed board', board.length === 196 && ranksOk && orderOk && watchOk && uniqueOk && gateOk,
      `${board.length} rows, ranks 1..196 ${ranksOk ? 'ok' : 'BROKEN'}, order ${orderOk ? 'ok' : 'BROKEN'}, watchlist ${real.watchlist.length}/${real.watchlist.length}, unique slugs ${uniqueOk}, gate ${gateOk ? 'accepts' : 'REFUSES'}; top: ${top.name} $${top.implied_value_usd.toLocaleString('en-US')}`);
  }

  // H. Determinism: two builds of the same snapshot are byte-identical,
  //    and one protocol's farm plan is identical across calls.
  {
    const a = JSON.stringify(buildBoard(real, MODEL));
    const b = JSON.stringify(buildBoard(real, MODEL));
    const p = real.protocols.find((x) => x.slug === 'steakhouse-financial')!;
    const f1 = farmSteps(p, ageDays(real.as_of, p.listed_at)).map(stepText).join('\n');
    const f2 = farmSteps(p, ageDays(real.as_of, p.listed_at)).map(stepText).join('\n');
    check('H determinism', a === b && f1 === f2, `two buildBoard calls ${a === b ? 'identical' : 'DIFFER'} (${a.length} bytes), farm plan for ${p.slug} ${f1 === f2 ? 'identical' : 'DIFFERS'}`);
  }

  // I. Sensitivity: the growth weight is a choice, not a knife edge. At
  //    0.4 and 0.6 the board's top 3 stay in the top 5, and the gate still
  //    accepts the board. Overlaps are reported, not asserted to a number.
  {
    const base = buildBoard(real, MODEL);
    const top3 = new Set(base.slice(0, 3).map((r) => r.slug));
    const lines: string[] = [];
    let stable = true;
    for (const w of [0.4, 0.6]) {
      const variant = buildBoard(real, { ...MODEL, growth_weight: w });
      const top5 = new Set(variant.slice(0, 5).map((r) => r.slug));
      const top10 = new Set(variant.slice(0, 10).map((r) => r.slug));
      const overlap10 = base.slice(0, 10).filter((r) => top10.has(r.slug)).length;
      const overlap20 = base.slice(0, 20).filter((r) => new Set(variant.slice(0, 20).map((x) => x.slug)).has(r.slug)).length;
      const top3Held = [...top3].every((s) => top5.has(s));
      stable = stable && top3Held && boardIssue(variant, real) === null && variant.length === 196;
      lines.push(`w=${w}: top-10 overlap ${overlap10}/10, top-20 overlap ${overlap20}/20, top 3 in top 5: ${top3Held ? 'yes' : 'NO'}`);
    }
    check('I sensitivity', stable, lines.join('; '));
  }

  // J. Farm plans are per-protocol, not a template: strip the protocol's
  //    own name out and count what is left. Every row has 7 steps, every
  //    step 20..600 characters, and five rows spread across the board read
  //    differently from each other.
  {
    const board = buildBoard(real, MODEL);
    const strip = (r: (typeof board)[number]): string[] =>
      r.farm_steps.map((s) => s.split(r.name).join('').split(r.slug).join(''));
    const plans = new Set(board.map((r) => strip(r).join('\n')));
    const step2 = new Set(board.map((r) => strip(r)[1]));
    const step3 = new Set(board.map((r) => strip(r)[2]));
    const step4 = new Set(board.map((r) => strip(r)[3]));
    const allSeven = board.every((r) => r.farm_steps.length === 7);
    const allSized = board.every((r) => r.farm_steps.every((s) => s.length >= 20 && s.length <= 600));
    const sample = [0, 49, 99, 149, 195].map((i) => board[i]!);
    const sampleStep2 = sample.map((r) => `#${r.rank} ${r.slug}: ${r.farm_steps[1]!.slice(0, 110)}...`);
    check('J farm plans distinct', plans.size >= 190 && step2.size >= 100 && allSeven && allSized,
      `${plans.size}/196 distinct full plans (name stripped), step-2 actions ${step2.size} distinct, step-3 ${step3.size}, step-4 ${step4.size}, all 7 steps ${allSeven}, all 20..600 chars ${allSized}\n    ${sampleStep2.join('\n    ')}`);
  }

  // K. The gate itself: a board missing one watchlist slug is refused, and
  //    a board with a broken rank run is refused — with the reason named.
  {
    const board = buildBoard(real, MODEL);
    const missing = board.filter((r) => r.slug !== real.watchlist[0]);
    const broken = board.map((r, i) => (i === 10 ? { ...r, rank: 999 } : r));
    const m = boardIssue(missing, real);
    const br = boardIssue(broken, real);
    check('K gate refuses', m !== null && m.includes(real.watchlist[0]!) && br !== null,
      `missing watchlist slug -> "${m}", broken rank -> "${br}"`);
  }

  // O. Sensitivity of the other constants: maturity window, breadth step and
  //    the samples a category needs are choices, not knife edges. Each
  //    variant keeps at least 8 of the base top 10, the base top 3 inside its
  //    top 5, 196 rows and a gate that accepts.
  {
    const base = buildBoard(real, MODEL);
    const baseTop10 = new Set(base.slice(0, 10).map((r) => r.slug));
    const baseTop3 = new Set(base.slice(0, 3).map((r) => r.slug));
    const variants: Array<[string, Partial<typeof MODEL>]> = [
      ['maturity 730d', { maturity_days: 730 }],
      ['maturity 1460d', { maturity_days: 1460 }],
      ['breadth 0', { breadth_step: 0 }],
      ['breadth 0.04', { breadth_step: 0.04 }],
      ['min 3 samples', { min_category_samples: 3 }],
      ['min 8 samples', { min_category_samples: 8 }],
    ];
    const lines: string[] = [];
    let stable = true;
    for (const [name, over] of variants) {
      const v = buildBoard(real, { ...MODEL, ...over });
      const top10 = new Set(v.slice(0, 10).map((r) => r.slug));
      const overlap = base.slice(0, 10).filter((r) => top10.has(r.slug)).length;
      const top5 = new Set(v.slice(0, 5).map((r) => r.slug));
      const top3Held = [...baseTop3].every((s) => top5.has(s));
      const ok = overlap >= 8 && top3Held && v.length === 196 && boardIssue(v, real) === null;
      stable = stable && ok;
      lines.push(`${name}: top-10 overlap ${overlap}/10, top 3 in top 5: ${top3Held ? 'yes' : 'NO'}`);
    }
    check('O sensitivity', stable, lines.join('; '));
  }
}

console.log(`\nsynthetic tests: ${passed} passed, ${failed} failed${failed > 0 ? ` (${failures.join(', ')})` : ''}`);
if (failed > 0) process.exit(1);
if (process.argv[1] !== NODE) void 0;
