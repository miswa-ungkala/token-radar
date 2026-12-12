# Token Radar v5 — 758 accounted, 198 ranked by value x fitted odds

[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![entry rank](https://make.fun/badge/token-radar-01/miswa-ungkala/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![entry reward](https://make.fun/badge/token-radar-01/miswa-ungkala/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A token launch radar that accounts for all 758 protocols in the sealed snapshot,
separates the 128 whose token already trades, and ranks the 198 pre-token
protocols by expected value: a median-regression implied value multiplied by a
calibrated launch-odds proxy. Every number is computed by the program from the
snapshot's own figures; nothing is hardcoded from names.

## Models, tested held-out

- **Value model** — median (L1) regression of log market cap on log TVL,
  damped 7-day growth and chain count, plus shrunk median category offsets,
  fitted on the 94 live tokens that survive the house exclusion rule.
  Walk-forward by listing date, repeated 5-fold CV and leave-one-out are all
  computed in-program, on identical folds against a naive category-median
  ratio baseline. Age, size-quadratic, category-share, OLS and Huber variants
  are placebo-tested on the same folds and dropped when CV worsens.
- **Launch-odds model** — logistic regression (size, growth, chains, age,
  category and chain dummies) for the token-recorded rate on the same
  exclusion universe, validated held-out with AUC, Brier score and a
  calibration table. It is a proxy, labelled as one everywhere it appears.
- **Board** — 198 rows, watchlist 40/40 covered, ranked by expected value
  with 50%/80% uncertainty bands from CV residuals, nearest live comparables,
  risk flags, what-moves-the-value sensitivities, and a costed farm verdict
  per protocol (cheapest chain, category action, position sized from expected
  value, cadence from momentum, guard step from its own flags). No two farm
  plans are alike because no two rows share those inputs.

## Run

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22, standard library only. Deterministic: two runs are byte-identical.
Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` to the output directory.

Bounty: https://make.fun/bounty/token-radar-01

Optional: earn referral rewards with code `sg70sg70` — https://make.fun/r/sg70sg70
