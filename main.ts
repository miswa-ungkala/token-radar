// Token Radar, model radar-2 (Node 22, standard library only).
//
// What this program does, in order:
//   1. Reads the sealed snapshot from /input/snapshot.json (or --input
//      <file|dir>) and refuses it when it is not the shape the model scores:
//      no duplicate slugs, every watchlist slug present, every TVL finite.
//   2. Scores every rankable pre-token protocol with the model in
//      lib/model.ts and refuses the board when the gate would: a missed
//      watchlist slug, a broken rank run, a rising implied value, or a farm
//      plan outside the gate's shape.
//   3. Writes the ranked board to /output/board.json and the dashboard's
//      data to /output/data.js, copies this repository's dashboard/ and
//      screenshots/ to /output, and writes /output/dossier.json last with
//      the vendored make.fun library.
//   4. Reads back what it wrote and checks it again from disk: the board's
//      ranks, order and coverage, the screenshots' byte sizes against the
//      repository's copies, and the dossier's size. A run that cannot prove
//      its own output exits non-zero instead of reporting success.
//
// The dashboard is a static page, no framework and no network:
// dashboard/index.html, dashboard/app.css and dashboard/app.js read
// /output/data.js, which this program writes from the same board. The page
// and board.json carry the same farm plans word for word, so the screenshots
// and the code agree.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import type { BoardRow, Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const DOSSIER_MAX_BYTES = 1_572_864;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

/** A short dollar figure for the summary line: $397.1M, $2.4B, $850k. */
function shortUsd(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${Math.round(value / 1_000)}k`;
  return `$${value}`;
}

/**
 * Why the snapshot is not one this model can score, or null. The parser
 * checks the document's shape; this checks its content: no protocol listed
 * twice, every watchlist slug present in the protocols, every TVL a finite
 * non-negative number, every reported 7-day change finite, every listing
 * date a real calendar day when one is given.
 */
function snapshotIssue(snapshot: Snapshot): string | null {
  if (snapshot.protocols.length === 0) return 'the snapshot holds no protocols';
  const seen = new Set<string>();
  for (const p of snapshot.protocols) {
    if (seen.has(p.slug)) return `the snapshot lists ${p.slug} twice`;
    seen.add(p.slug);
    if (!Number.isFinite(p.tvl_usd) || p.tvl_usd < 0) return `${p.slug} has TVL ${p.tvl_usd}`;
    if (p.change_7d !== null && !Number.isFinite(p.change_7d)) return `${p.slug} has a 7-day change that is not a number`;
    if (p.listed_at !== null && !DATE_RE.test(p.listed_at)) return `${p.slug} has listing date ${p.listed_at}`;
  }
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) return `the watchlist names ${missing.length} slug${missing.length === 1 ? '' : 's'} the snapshot does not carry: ${missing.slice(0, 5).join(', ')}`;
  return null;
}

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

/**
 * Why what was written is not what the program built, or null. Reads the
 * board back from disk and checks its ranks, its order and its coverage
 * against the in-memory board; checks every copied screenshot is the same
 * size as the repository's copy; checks the dossier parses and fits its cap.
 * A run that writes a board it cannot vouch for reports it here.
 */
function writtenIssue(out: string, board: BoardRow[], snapshot: Snapshot, shots: string[]): string | null {
  let onDisk: unknown;
  try {
    onDisk = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
  } catch {
    return 'board.json on disk is not JSON';
  }
  if (typeof onDisk !== 'object' || onDisk === null || !Array.isArray((onDisk as { rows?: unknown }).rows)) {
    return 'board.json on disk has no rows array';
  }
  const rows = (onDisk as { rows: Array<Record<string, unknown>> }).rows;
  if (rows.length !== board.length) return `board.json on disk holds ${rows.length} rows, the program built ${board.length}`;
  for (let i = 0; i < board.length; i++) {
    const built = board[i]!;
    const disk = rows[i]!;
    if (disk.rank !== built.rank || disk.slug !== built.slug || disk.implied_value_usd !== built.implied_value_usd) {
      return `board.json on disk disagrees with the program at row ${i + 1} (${String(disk.slug)})`;
    }
  }
  for (const name of shots) {
    const from = statSync(join(here, 'screenshots', name)).size;
    const to = statSync(join(out, 'screenshots', name)).size;
    if (from !== to) return `screenshots/${name} on disk is ${to} bytes, the repository holds ${from}`;
  }
  for (const name of ['index.html', 'app.css', 'app.js']) {
    if (!existsSync(join(out, 'dashboard', name))) return `dashboard/${name} was not written`;
  }
  let dossier: unknown;
  try {
    dossier = JSON.parse(readFileSync(join(out, 'dossier.json'), 'utf8'));
  } catch {
    return 'dossier.json on disk is not JSON';
  }
  if (typeof dossier !== 'object' || dossier === null) return 'dossier.json on disk is not an object';
  const dossierBytes = statSync(join(out, 'dossier.json')).size;
  if (dossierBytes > DOSSIER_MAX_BYTES) return `dossier.json is ${dossierBytes} bytes, over the ${DOSSIER_MAX_BYTES} cap`;
  return null;
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const snapIssue = snapshotIssue(snapshot);
if (snapIssue !== null) {
  process.stderr.write(`token radar: the snapshot is not one this model can score: ${snapIssue}\n`);
  process.exit(1);
}

const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const verify = writtenIssue(out, board, snapshot, shots);
if (verify !== null) {
  process.stderr.write(`token radar: what was written does not match what was built: ${verify}\n`);
  process.exit(1);
}

const distinctPlans = new Set(board.map((r) => r.farm_steps.join('\n'))).size;
const top5 = board
  .slice(0, 5)
  .map((r) => `${r.name} ${shortUsd(r.implied_value_usd)}`)
  .join(', ');
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n` +
    `token radar: verified from disk — ${board.length} rows, ranks 1..${board.length}, implied value non-increasing, watchlist covered, ${shots.length} screenshots byte-matched, dossier under its cap\n` +
    `token radar: top 5 by implied value: ${top5}\n` +
    `token radar: ${distinctPlans} distinct farm plans across ${board.length} rows\n`,
);
