# Token Radar — 758 protocols scanned, 198 pre-token ranked by a backtested implied-value model (leave-one-out n=93, median error ×3.2)

[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/miswa-ungkala/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/miswa-ungkala/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A token launch radar for the make.fun bounty
[Build the best token launch radar](https://make.fun/bounty/token-radar-01).
It reads the sealed DefiLlama snapshot (758 protocols), separates the ones whose token
already trades from the ones still to come, and ranks 198 pre-token protocols — the full
40-protocol watchlist plus 158 earlier ones — by what their token would be worth if their
record froze today. Every row carries comparables, risk flags, an uncertainty band and a
costed farm plan.

## The model

Implied value = a robust log-log regression of market cap on TVL fitted to the snapshot's
93 live-token reference set, plus a per-category median residual offset shrunk toward zero
by sample size (capped at 3×), times a damped 7-day growth factor. Wrapped, staked,
bridged and exchange products of tokens that already trade are excluded, as are versioned
redeploys; nothing is hardcoded by name.

Validated leave-one-out on the 93 live tokens (each predicted by a model fitted without
it, compared with the market cap it actually trades at): **median error ×3.2, 47% within
3×**, against ×4.6 for the naive category-median model under the identical protocol. Age
was tested as a factor and dropped because it made the backtest worse. Every implied value
ships with 50% and 80% bands measured from the backtest's own residuals.

## Farm plans

Each protocol's plan is generated from its own figures: its category's core action, its
cheapest chain's bridge and gas costs, a position sized to its TVL and implied value, a
cadence matched to its momentum, and a risk step taken from its own flags — with total
estimated cost and minutes per week. No two rows share a plan.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22.18+; standard library only; no network. Writes `board.json`, `data.js`,
`dashboard/`, `screenshots/` and `dossier.json` to the output directory. Deterministic:
two runs write the same bytes.

---

Built for [make.fun](https://make.fun/r/sg70sg70) — referral code `sg70sg70`.
