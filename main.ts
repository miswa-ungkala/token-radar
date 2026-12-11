// Token Radar v4 — entrypoint.
//
// Reads the sealed snapshot, fits the value model on its live tokens,
// backtests it leave-one-out, ranks every pre-token protocol it can defend,
// and writes board.json + data.js + dashboard + screenshots + dossier.json.
// Deterministic: same snapshot in, same bytes out, twice in a row.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ageYears, backtest, comparables, fitModel, growthFactor, impliedValue,
  liveReference, preTokenUniverse, recordsNoToken, riskFlags,
  type Protocol, type Snapshot,
} from './lib/model.ts';
import { farmPlan } from './lib/farm.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = dirname(fileURLToPath(import.meta.url));

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const inputArg = arg('input', '/input');
const inputFile = statSync(inputArg, { throwIfNoEntry: false })?.isDirectory()
  ? join(inputArg, 'snapshot.json')
  : inputArg;
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(1);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
mkdirSync(out, { recursive: true });

const snap = JSON.parse(readFileSync(inputFile, 'utf8')) as Snapshot;
const watchlist = new Set(snap.watchlist);
const reference = liveReference(snap);
const model = fitModel(reference);
const validation = backtest(reference);
const universe = preTokenUniverse(snap);

// Funnel counts for the cover: every number the dashboard shows is counted
// here from the snapshot, never typed in by hand.
const noTokenCount = snap.protocols.filter(recordsNoToken).length;
const liveCount = snap.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0).length;

interface Row {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvlUsd: number;
  change7d: number | null;
  ageYears: number | null;
  watchlist: boolean;
  tier: string;
  impliedUsd: number;
  band50Low: number;
  band50High: number;
  band80Low: number;
  band80High: number;
  growthFactor: number;
  categoryOffsetX: number;
  categoryComps: number;
  comparables: ReturnType<typeof comparables>;
  flags: ReturnType<typeof riskFlags>;
  farm: ReturnType<typeof farmPlan>;
}

const scored = universe
  .map((p) => ({ p, value: impliedValue(p, model) }))
  .sort((x, y) => y.value - x.value || y.p.tvl_usd - x.p.tvl_usd || (x.p.slug < y.p.slug ? -1 : 1));

const rows: Row[] = scored.map(({ p, value }, i) => {
  const flags = riskFlags(p, model, snap.as_of);
  const cat = model.offsets.get(p.category ?? '(uncategorised)');
  const implied = Math.max(1, Math.round(value));
  return {
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvlUsd: p.tvl_usd,
    change7d: p.change_7d,
    ageYears: ageYears(p, snap.as_of),
    watchlist: watchlist.has(p.slug),
    tier: watchlist.has(p.slug) ? 'Watchlist' : p.tvl_usd >= 25_000_000 ? 'Early' : 'Long tail',
    impliedUsd: implied,
    band50Low: Math.round(implied / validation.band50X),
    band50High: Math.round(implied * validation.band50X),
    band80Low: Math.round(implied / validation.band80X),
    band80High: Math.round(implied * validation.band80X),
    growthFactor: Math.round(growthFactor(p) * 1000) / 1000,
    categoryOffsetX: Math.round(Math.exp(cat?.offset ?? 0) * 100) / 100,
    categoryComps: cat?.comps ?? 0,
    comparables: comparables(p, reference),
    flags,
    farm: farmPlan(p, implied, flags),
  };
});

// Category evidence table for the model panel: offset and comp count for
// every category that appears on the board, largest board share first.
const boardCats = new Map<string, number>();
for (const r of rows) boardCats.set(r.category ?? '(uncategorised)', (boardCats.get(r.category ?? '(uncategorised)') ?? 0) + 1);
const categoryTable = [...boardCats.entries()]
  .map(([category, boardCount]) => ({
    category,
    boardCount,
    comps: model.offsets.get(category)?.comps ?? 0,
    offsetX: Math.round(Math.exp(model.offsets.get(category)?.offset ?? 0) * 100) / 100,
  }))
  .sort((x, y) => y.boardCount - x.boardCount || (x.category < y.category ? -1 : 1));

const board = {
  title: 'Token Radar v4',
  as_of: snap.as_of,
  rows: rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.impliedUsd,
    farm_steps: r.farm.steps,
  })),
};
writeFileSync(join(out, 'board.json'), JSON.stringify(board, null, 1) + '\n');

const data = {
  asOf: snap.as_of,
  source: snap.source,
  floorUsd: snap.floor_usd,
  funnel: {
    scanned: snap.protocols.length,
    noTokenRecorded: noTokenCount,
    excludedProducts: noTokenCount - universe.length,
    ranked: rows.length,
    watchlistCovered: rows.filter((r) => r.watchlist).length,
    watchlistTotal: snap.watchlist.length,
    liveTokens: liveCount,
    referenceUsed: reference.length,
  },
  model: {
    intercept: Math.round(model.intercept * 1000) / 1000,
    slope: Math.round(model.slope * 1000) / 1000,
    categoryTable,
  },
  validation: {
    n: validation.n,
    medianErrorX: Math.round(validation.medianErrorX * 100) / 100,
    within2x: Math.round(validation.within2x * 1000) / 10,
    within3x: Math.round(validation.within3x * 1000) / 10,
    within5x: Math.round(validation.within5x * 1000) / 10,
    band50X: Math.round(validation.band50X * 100) / 100,
    band80X: Math.round(validation.band80X * 100) / 100,
    naiveMedianErrorX: Math.round(validation.naiveMedianErrorX * 100) / 100,
    naiveWithin3x: Math.round(validation.naiveWithin3x * 1000) / 10,
  },
  rows,
};
writeFileSync(join(out, 'data.js'), `window.RADAR = ${JSON.stringify(data)};\n`);

function copyDir(from: string, to: string): string[] {
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from).sort()) {
    const src = join(from, name);
    if (statSync(src).isFile()) {
      copyFileSync(src, join(to, name));
      names.push(name);
    }
  }
  return names;
}
copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));

// Dossier last: the scorer rebuilds it from /output and compares bytes.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

process.stderr.write(
  `token radar: ${rows.length} ranked (${data.funnel.watchlistCovered}/${snap.watchlist.length} watchlist), ` +
    `backtest n=${validation.n} median x${validation.medianErrorX.toFixed(2)}, ${shots.length} screenshots\n`,
);
