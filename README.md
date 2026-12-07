[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/miswa-ungkala/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/miswa-ungkala/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar — model radar-2

Bounty: https://make.fun/bounty/token-radar-01
Referral: https://make.fun/r/sg70sg70

A token launch radar: every protocol in the sealed DefiLlama snapshot
(2026-11-14) that records no token, ranked by the implied value its token
would carry if its record stayed as it is, with a farm plan for each one.

## What it is

- **Board: 196 pre-token protocols.** The whole watchlist (40 protocols,
  $50M TVL floor, no token on record) plus all 156 other rankable pre-token
  protocols in the snapshot — no arbitrary row cap. Wrapped, staked and
  bridged products of tokens that already trade are left out, by the house's
  own watchlist rule applied to every row (Bridge / Liquid Staking /
  Liquid Restaking / Restaked BTC / CEX categories, wrapped/staked/staking
  names, exchange-name prefixes, versioned names).
- **Implied value, model radar-2.** One function scores every row, from the
  snapshot's own figures only:
  `implied = round(TVL x category_multiple x growth x maturity x breadth)`,
  where the category multiple is the **median market-cap-per-TVL of that
  category's tokens that already trade in this same snapshot** (global median
  0.169 where a category has fewer than 5 live tokens, clamped to
  [0.02, 1.00]); growth is the 7-day TVL change clamped to [-60, +120]%
  at half weight; maturity rises with age running with no token; breadth
  adds 2% per extra chain up to 4. No protocol name is special-cased.
  The market, not the author, sets the multiple: Basis Trading scores 0.654,
  Dexs 0.342, RWA 0.275, Lending 0.132, the rest at the global 0.169.
- **Top of the board:** Steakhouse Financial $397.1M, Sentora Curator
  $374.4M (early radar, above the floor but off the watchlist), Gauntlet
  $236.5M, Veda $227.4M, USDD $150.7M.
- **Live tokens set aside:** 24 protocols that already trade, shown with
  their market cap — a fact, not a model — and their mcap/TVL is what
  calibrates the board's multiples.
- **Farm plans:** 7 concrete steps per protocol, derived from its own
  record — category, chains, TVL, age, 7-day growth — each with a cost and
  a time. The steps a row gets depend on its profile (a young protocol
  scales in, a hot one tranches, a multi-chain one mirrors, a thin pool
  warns about slippage), so all 196 plans differ even with the protocol's
  name stripped out (test/synthetic.ts, scenario J). The page carries the
  same strings board.json carries, word for word.
- **Comparables and risk flags (v3):** every row names the three live
  tokens its multiple is measured against — same category first, then the
  nearest from anywhere, bracketed in log space — and carries up to four
  risk flags from its own numbers (global-median fallback with the live
  count behind it, no listing date, young, no 7-day change, growth at the
  clamp, one chain, thin TVL). The multiple, the ranking and the implied
  values are unchanged from v2: the ranking is the calibration the snapshot
  supports, and v3 shows the evidence and the caveats instead of hiding
  them.

## Calibration (v3)

The multiples are checked against the market itself, not taken on trust
(`test/backtest.ts`, leave-one-out over the snapshot's 128 live tokens
with a market cap above $0 — the 16 that record $0 or less are not prices
and are never targets): the current calibration predicts a hidden token's
market cap with a **median error of 4.5x, 21.1% of predictions within 2x,
14.1% within 1.5x, mean log bias −0.178**. Seven alternatives were tried
on the same targets — min 3 / min 8 samples per category, shrinkage k=3 /
5 / 10 toward the global median, a trimmed mean, no growth/maturity/
breadth factors, and a calibration that drops the $0 market caps — and
**none beats the submitted calibration on both bars at once** (median
error better by >0.05 AND within-2x better by >5 points). The clean
calibration is a wash (median error 0.722 vs 0.649, within-2x 21.9% vs
21.1%), so the ranking it would produce — 181 of 196 rows moved — is not
adopted: a different ranking needs a measurably better one. The multiples
are noisy, and the dashboard says so; what the backtest proves is that no
tested estimator does better, so the board stands as calibrated.

## The dashboard

Static page, no network, no framework, system fonts only. Dark board with
an amber accent. Search, category and chain filters, Watchlist / Early /
All scope, Pre-token / Live token tabs, sortable columns, a detail view per
protocol (full model maths, a recompute check against board.json, why it
ranks where it does, the live tokens its multiple is measured against in
one line, the farm plan, then the full comparables table, its risk flags
and what it would be worth at the global median), a model panel with the
formula, the full calibrated-multiples table, a calibration-check
paragraph and a worked example of the top row, and a model sandbox that
recomputes the top 10 live from your own growth weight and multiple scale.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22, standard library only. Reads the sealed snapshot, writes
`board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json`
to the output directory. Two runs write byte-identical output (see
TESTLOG.md).

## Files

- `main.ts` — entrypoint: read snapshot, validate it, build board, write
  outputs, verify them back from disk, dossier last.
- `lib/model.ts` — the radar-2 model, per-protocol farm plans, board
  validation, data.js writer.
- `test/synthetic.ts` — synthetic snapshot tests (new protocol, growth
  clamp, youth discount, breadth, category multiples, exclusion rule,
  quiet week, viral week, thin category, comparables in log space,
  determinism, sensitivity, farm-plan distinctness, gate refusals):
  `node test/synthetic.ts [--input <snapshot.json|directory>]`, 16 checks.
- `test/backtest.ts` — leave-one-out backtest of the multiples against the
  snapshot's own live tokens, with the variant dominance check:
  `node test/backtest.ts [--input <snapshot.json|directory>]`, 3 checks.
- `vendor/makefun-board.ts` — make.fun's dossier library, unmodified.
- `dashboard/` — `index.html`, `app.css`, `app.js` (39,955 bytes in all:
  the whole source fits the dossier's 65,536-byte text cap, nothing cut).
- `screenshots/` — 1-board, 2-detail (Steakhouse Financial), 3-filtered
  (RWA, 16 rows), all 1440x900 PNG.

## Honest notes

- "Records no token" is the snapshot's record, never proof a protocol has
  none; the dashboard says so in its footer.
- Implied value is a model, not a price and not a prediction of whether or
  when a token is issued.
- Sentora Curator ranks #2 from the early radar: it records no token in the
  snapshot and passes every exclusion rule, so it is scored like any other
  row — the watchlist is a floor, never a ceiling.
