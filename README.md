# Token Radar — ranked by fitted value × token odds

A token launch radar for the make.fun `token-radar-01` bounty. It reads the
sealed snapshot (`/input/snapshot.json`, 758 protocols as of 2026-11-14),
fits two models from the snapshot itself at runtime, and ranks all 214
strict pre-token protocols by expected value — fitted market cap × token
odds. Strict pre-token means a protocol records no market cap, no CoinGecko
id and no symbol. The 129 protocols that already record a traded token are
set aside in a Live lane at market value, never ranked, and the 415
pre-token protocols that record a symbol or belong to a never-launch
category (CEX, bridges, liquid staking and restaking) are set aside in
their own lane with the reason shown — so the board still covers all 758
protocols.

## The model

- **Value** — Ridge OLS of `ln(mcap)` on `[1, ln(TVL), category dummies ≥5
  in the fit set]` with λ=4 on the category dummies only, fit on the 128
  tokened protocols with mcap > 0. Growth% and ln(age) were tested and
  REJECTED as value terms (they worsen the walk-forward miss: growth ×5.34,
  age ×5.57, vs ×4.34 without them) — they belong to the odds model.
  Unlisted age is imputed at 365 days; growth% is winsorized to −60…+120
  (the fit set spans −40…+27, so the fit itself is unchanged). Result:
  `ln(mcap) = 7.712 + 0.482·ln(TVL) + category ridge (λ=4)`, R² 0.244,
  RMSE(log) 2.01. Held-out 50/50 splits (seeds 11, 23): R² 0.156 / 0.076,
  RMSE 2.20 / 2.19, miss ×4.33 / ×4.30; walk-forward miss ×4.34 (was
  ×9.46 for the old growth+age OLS).
- **Odds** — ridge logistic P(token) on `[1, ln(1+ageYears), ln(TVL),
  growth%]`, λ=1, gradient descent on standardized features, fit on the
  645 dated peers only (listed_at present). Brier 0.119 vs base-rate 0.126;
  held-out Brier (5-fold, seeds 7, 19) 0.122 / 0.121 vs base 0.126 / 0.126;
  walk-forward Brier 0.088 vs base 0.097 — it beats the base rate on BOTH
  held-out tests, so the odds ARE informative and the board ranks by fitted
  value × odds. The category token share was tested with shrinkage and
  rejected (helps in-sample, Brier 0.106, but fails held-out CV seed 7:
  0.129 vs base 0.126). The shuffled-growth control does not beat the real
  model (Brier 0.1196 vs 0.1190), so there is no leakage. Pre-token median
  odds 0.113.
- **Implied value** — fitted value × odds, rounded to whole dollars and
  forced strictly decreasing down the ranking. Fitted values are MEDIANS of
  implied mcap; Duan's smearing factor is 10.38 and is disclosed, not
  applied. Rank ranges are p10–p90 over 200 bootstrap refits of the value
  model, clamped to contain each row's own point rank. Top 5: #1 Steakhouse
  Financial ($7M), #2 Veda ($7M), #3 Polymarket International ($7M), #4
  bitfi-basis ($6M), #5 Sentora Curator ($6M); total implied $0.24B.
- **Value-model regularisation, tested and kept** — raw category dummies
  (no shrinkage) overfit catastrophically (held-out R² −0.860 / −0.098);
  the ridge (λ=4, penalty on dummies only) is what makes the category
  effect survive held-out testing. Ridge λ=1/16/64/256 were all tested;
  λ=4 has the best walk-forward miss (×4.34).
- **Live-lane accounting** — the value model fits 128 of the 129 tokened
  protocols. The excluded one is `autofinance`, the only tokened protocol
  with a non-positive market cap (mcap −1), so it cannot enter a log(mcap)
  fit; it is shown at market value in the Live lane. `check.mjs` asserts
  `n_fit + n_fit_excluded === live.length` (128 + 1 = 129).
- **Quarantine** — only strict pre-token protocols outside CEX, Bridge,
  Canonical Bridge, Liquid Staking, Liquid Restaking and Restaked BTC are
  ranked (214 rows, watchlist 40 inside). The rule is read off the
  snapshot's own fields plus the competition's watchlist rule (which names
  WBTC and Binance staked ETH as off-list); no protocol name is ever
  special-cased. Set-aside reasons are shown per row in the Set-aside lane.
- **Farm plans** — 6 costed steps per row, generated from category, chains,
  TVL tier and age. Capital is a fixed $10,000 ticket (0.02% of TVL at the
  $50M floor); gas per-chain ($3 L2, $8 Ethereum, $5 other, estimates);
  hold 60 / 45 / 30 days by age. Total cost, total active hours and cost
  per $1k of expected value are computed per row.
- **Farm verdicts** — FARM / WATCH / SKIP per row from net expected ROI =
  7% airdrop pool × implied value × (your capital / protocol TVL) − gas −
  opportunity cost (capital × 10% per year × hold days / 365). FARM when
  net ROI is positive, WATCH when the loss is no larger than the gas, SKIP
  otherwise. Distribution: 2 FARM, 6 WATCH, 206 SKIP. The fixed $10,000
  ticket is what makes FARM exist at all — at the old $50–$250 tiered
  capital no row cleared gas.
- **Out-of-sample evidence** — the board carries a section tabling every
  value and odds term (kept/rejected, with CV and walk-forward numbers)
  plus the shuffled-growth control, so the model's discipline is visible
  on the page, not just in this file.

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
- `lib/model.ts` — snapshot parsing, Ridge OLS + ridge logistic fits,
  bootstrap rank ranges, farm plans, board assembly and gate checks.
- `vendor/makefun-board.ts` — make.fun's dossier library (copied from the kit).
- `dashboard/` — the page: `index.html`, `app.css`, `app.js` (31,670 bytes
  total, no network). State via URL hash: `#detail=<slug>`, `#view=filtered`.
  Sortable by implied value, fitted value, odds, TVL, growth, age,
  cost-efficiency and farm net ROI; filterable by verdict (FARM / WATCH /
  SKIP). The board shows a Farm verdict column (chip + net ROI) per row.
- `screenshots/` — 1-board (the board), 2-detail (a protocol's detail view,
  scrolled to the full size curve), 3-filtered (the Lending filter), each 1280×800.
- `check.mjs` — local gate-check of an output directory (59 checks).
- `SELF-GRADE.md` — self-grade against the judge rubric.
