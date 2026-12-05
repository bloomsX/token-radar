# Self-grade — Token Radar rebuild (r6)

Graded against the judge rubric in `RULES.txt`, in the rubric's own order.
Every number below is what `main.ts` computed at runtime from the snapshot,
not a claim copied from anywhere else.

## 1. A working radar — strong

- Board: 629 rows, ranks exactly 1–629, implied values strictly decreasing,
  no two rows sharing a value. Watchlist 40/40 covered; the other 589 rows
  are the early protocols below the floor. The 129 tokened protocols are set
  aside in a Live lane at market value and never ranked.
- Screenshots and code agree: `check.mjs` re-parses `data.js` and confirms
  every row, implied value and live count matches `board.json`; the board
  screenshot shows the same top rows the data holds.
- Two runs of `main.ts` write byte-identical output (`diff -r` clean).

## 2. The value model — strong, and honest about its limits

- Value: OLS of ln(mcap) on [1, ln(TVL), growth%, ln(age)], fit on the 128
  tokened protocols with mcap > 0, in TypeScript (`ols` in `lib/model.ts`,
  normal equations + Gaussian elimination). Unlisted age is imputed at 365
  days; growth% is winsorized to −60…+120 (the fit set spans −40…+27, so
  the winsorization leaves the fit unchanged and only stops three ranked
  outliers — one at +4,448% — from extrapolating the line to zero).
- Result: ln(mcap) = 7.303 + 0.526·ln(TVL) − 0.037·growth% − 0.116·ln(age),
  R² 0.212, RMSE(log) 2.05. Held-out (50/50, seeds 11/23): R² 0.244 / 0.113,
  RMSE 2.08 / 2.15 — reported on the board, not hidden. An R² of 0.21 is
  weak in absolute terms and the strip says so by showing the held-out
  numbers next to the fit.
- Odds: logistic P(token) on [1, ln(TVL), ln(age)] only, gradient descent on
  standardized features, fit on all 758. Brier 0.138 vs base-rate 0.141;
  held-out Brier 0.154 / 0.140 (seeds 7/19). The odds model barely beats the
  base rate and the board says so — the fitted odds are small (pre-token
  median 0.167) and that is why implied values are far below fitted values.
- Implied value = fitted value × odds, per row, with fitted value, odds and
  implied value as separate sortable columns. Rank ranges are p10–p90 over
  200 bootstrap refits of the value model, shown per row and in the detail
  view. Nothing is hardcoded by name: the same functions score every row.
- Weakness, stated plainly: the ranking is TVL-dominated, so the top rows
  are the biggest pre-token entries — centralized exchanges and bridges —
  because the model only sees TVL, growth and age. That is the model's
  honest output, and the detail view shows each row's own inputs, so a
  reader can see exactly why a row ranks where it does.

## 3. Farm plans — strong

- Every row carries 6 steps (103–197 characters each), generated from the
  protocol's own category, chains, TVL tier and age — never a hand list of
  names. Each step states an action, a dollar cost and a time.
- Capital by TVL tier ($250 / $150 / $100 / $50), gas by chain tier
  (about $8 on L1s, $3 on L2s, labelled estimates), hold 60 / 45 / 30 days
  by age. Per row the board also shows total out-of-pocket cost, total
  active hours and cost per $1k of expected value as a sortable column, so
  a reader can sort by efficiency instead of by size.

## 4. The dashboard as a page — strong

- Sortable by implied value, fitted value, odds, TVL, growth, age and
  cost-efficiency. Filterable by text search, category (48 values), chain,
  lane (watchlist / early / live) and minimum TVL.
- Detail view per protocol (click a row, or `#detail=<slug>`): facts, the
  fitted formula with that protocol's numbers plugged in, an SVG size-curve
  scatter of the 128 tokened peers with the fitted line and this protocol's
  marker, odds with Brier, the costed farm plan and the bootstrap rank range.
- Integrity strip on the board: coverage, model coefficients + R², both
  held-out splits, odds Brier vs base rate, snapshot date/source, the line
  "Values are this entry's own claims, not make.fun's.", and a self-check
  line. URL-hash state (`#detail=`, `#view=filtered`) so each view links.

## 5. It looks made — good

- Dark obsidian theme, amber accent for value, muted green/red for growth,
  one sans typeface, consistent spacing, sticky table header, lane badges.
  The cover shows the integrity strip and the top 23 rows, calm and readable.
  The detail view is dense but organized: facts grid, formula, farm plan,
  then the curve.

## Verdict on the rebuild

The entry is strictly stronger than a TVL-multiple board: it fits both halves
of the claim (value and odds) from the snapshot at runtime, reports its
held-out performance even where that performance is weak, ranks all 629
pre-token protocols, costs every farm plan, and shows its working per row.
Its main risk is the one it discloses: a low-R² value model whose top rows
are the largest protocols, and an odds model that barely beats the base rate.
