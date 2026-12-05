# Token Radar — fitted value × fitted odds

A token launch radar for the make.fun `token-radar-01` bounty. It reads the
sealed snapshot (`/input/snapshot.json`, 758 protocols as of 2026-11-14),
fits two models from the snapshot itself at runtime, and ranks all 214
strict pre-token protocols by implied value. Strict pre-token means a
protocol records no market cap, no CoinGecko id and no symbol. The 129
protocols that already record a traded token are set aside in a Live lane
at market value, never ranked, and the 415 pre-token protocols that record
a symbol or belong to a never-launch category (CEX, bridges, liquid staking
and restaking) are set aside in their own lane with the reason shown — so
the board still covers all 758 protocols.

## The model

- **Value** — OLS of `ln(mcap)` on `[1, ln(TVL), growth%, ln(age)]`, fit on
  the 128 tokened protocols with mcap > 0. Unlisted age is imputed at 365
  days; growth% is winsorized to −60…+120 (the fit set spans −40…+27, so the
  fit itself is unchanged). Result: `ln(mcap) = 7.303 + 0.526·ln(TVL) −
  0.037·growth% − 0.116·ln(age)`, R² 0.212, RMSE(log) 2.05. Held-out 50/50
  splits (seeds 11, 23): R² 0.244 / 0.113, RMSE 2.08 / 2.15.
- **Odds** — logistic P(token) on `[1, ln(TVL), ln(age)]`, gradient descent
  on standardized features, fit on all 758. Brier 0.138 vs base-rate 0.141;
  held-out Brier 0.154 / 0.140 (seeds 7, 19). Pre-token median odds 0.167.
- **Implied value** — fitted value × odds, rounded to whole dollars and
  forced strictly decreasing down the ranking. Rank ranges are p10–p90 over
  200 bootstrap refits of the value model, clamped to contain each row's
  own point rank.
- **Quarantine** — only strict pre-token protocols outside CEX, Bridge,
  Canonical Bridge, Liquid Staking, Liquid Restaking and Restaked BTC are
  ranked (214 rows, watchlist 40 inside). The rule is read off the
  snapshot's own fields plus the competition's watchlist rule (which names
  WBTC and Binance staked ETH as off-list); no protocol name is ever
  special-cased. Set-aside reasons are shown per row in the Set-aside lane.
- **Farm plans** — 6 costed steps per row, generated from category, chains,
  TVL tier and age. Capital $250 / $150 / $100 / $50 by TVL; gas about $8 on
  L1s, $3 on L2s (estimates); hold 60 / 45 / 30 days by age. Total cost,
  total active hours and cost per $1k of expected value are computed per row.

Values are this entry's own claims, not make.fun's.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
node check.mjs out   # gate-check: coverage, ranks, steps, dossier, screenshots
```

`main.ts` writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` to the output directory. Two runs write byte-identical output.

## Layout

- `main.ts` — entrypoint: parse, fit, rank, write outputs, build the dossier.
- `lib/model.ts` — snapshot parsing, OLS + logistic fits, bootstrap rank
  ranges, farm plans, board assembly and gate checks.
- `vendor/makefun-board.ts` — make.fun's dossier library (copied from the kit).
- `dashboard/` — the page: `index.html`, `app.css`, `app.js` (27,761 bytes
  total, no network). State via URL hash: `#detail=<slug>`, `#view=filtered`.
- `screenshots/` — 1-board (the board), 2-detail (a protocol's detail view,
  scrolled to the full size curve), 3-filtered (the Lending filter), each 1280×800.
- `check.mjs` — local gate-check of an output directory.
- `SELF-GRADE.md` — self-grade against the judge rubric.
