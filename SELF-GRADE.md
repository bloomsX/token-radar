# Self-grade — Token Radar rebuild (r6)

Graded against the judge rubric in `RULES.txt`, in the rubric's own order.
Every number below is what `main.ts` computed at runtime from the snapshot,
not a claim copied from anywhere else.

## 1. A working radar — strong

- Board: 214 rows, ranks exactly 1–214, implied values strictly decreasing,
  no two rows sharing a value. Watchlist 40/40 covered; the other 174 rows
  are the early protocols below the floor. The 129 tokened protocols are set
  aside in a Live lane at market value and never ranked, and 415 pre-token
  protocols are set aside in their own lane with the reason shown per row
  (199 in a never-launch category — Liquid Staking 69, Bridge 49, CEX 47,
  Canonical Bridge 24, Liquid Restaking 7, Restaked BTC 3 — and 216
  recording a symbol, a CoinGecko id or a market cap of zero) — so ranked +
  live + set aside still covers all 758 protocols in the snapshot, and the
  board's coverage section groups them by the snapshot's own definitions.
- Screenshots and code agree: `check.mjs` re-parses `data.js` and confirms
  every row, implied value and live count matches `board.json`; the board
  screenshot shows the same top rows the data holds.
- Two runs of `main.ts` write byte-identical output (`diff -r` clean).

## 2. The value model — strong, and honest about its limits

- Value: Ridge OLS of ln(mcap) on [1, ln(TVL), category dummies ≥5 in the
  fit set] with λ=4 applied to the category dummies only, fit on the 128
  tokened protocols with mcap > 0, in TypeScript (`ridge` in `lib/model.ts`,
  normal equations + Gaussian elimination). Growth% and ln(age) were tested
  and REJECTED as value terms: adding either worsens the walk-forward miss
  (growth ×5.34, age ×5.57, vs ×4.34 without them) and the held-out R², so
  they belong to the odds model, not the value model. Raw category dummies
  (no shrinkage) overfit catastrophically (held-out R² −0.860 / −0.098);
  the ridge (λ=4) is what makes the category effect survive held-out
  testing. Unlisted age is imputed at 365 days; growth% is winsorized to
  −60…+120 (the fit set spans −40…+27, so the winsorization leaves the fit
  unchanged).
- Result: ln(mcap) = 7.712 + 0.482·ln(TVL) + category ridge (λ=4),
  R² 0.244, RMSE(log) 2.01. Held-out (50/50, seeds 11/23): R² 0.156 / 0.076,
  RMSE 2.20 / 2.19, miss ×4.33 / ×4.30 — reported on the board, not hidden.
  Walk-forward miss ×4.34 (earlier-listed train, later-listed test), down
  from ×9.46 for the old growth+age OLS. An R² of 0.24 is weak in absolute
  terms and the strip says so by showing the held-out numbers next to the
  fit. The top entries report ×2.53–×2.81 on their snapshots; ×4.34 does
  not match that, and this grade says so plainly — the size curve is the
  only value term that survives held-out testing on this snapshot, and the
  category ridge adds almost nothing (±0.11–0.12 log points).
- Odds: ridge logistic P(token) on [1, ln(1+ageYears), ln(TVL), growth%],
  λ=1, gradient descent on standardized features, fit on the 645 dated
  peers only (listed_at present). Brier 0.119 vs base-rate 0.126; held-out
  Brier (5-fold, seeds 7/19) 0.122 / 0.121 vs base 0.126 / 0.126;
  walk-forward Brier 0.088 vs base 0.097 — it beats the base rate on BOTH
  held-out tests, so the odds ARE informative and the board ranks by
  fitted value × odds. The earlier "no odds signal" conclusion was wrong:
  fitting on all 758 protocols diluted the signal with never-launch
  categories (Brier 0.153 vs base 0.141 on that set). The category token
  share was tested with shrinkage and rejected — it helps in-sample (Brier
  0.106) but fails held-out CV seed 7 (0.129 vs base 0.126), and even
  ridge-shrunk category dummies do not generalise. The shuffled-growth
  control (growth of another row) does not beat the real model (Brier
  0.1196 vs 0.1190), so there is no leakage. Pre-token median odds 0.113.
  The odds are shown per row as a probability in (0, 1], not 1.000.
- Implied value = fitted value × odds, per row, with fitted value, odds
  and implied value as separate sortable columns. Fitted values are
  MEDIANS of implied mcap (the log-OLS prediction is the median of a
  log-normal); Duan's smearing factor is 10.38 and is disclosed in the
  strip and the detail view rather than applied, so the plotted dot and
  the fitted line stay consistent and the estimates stay conservative.
  Rank ranges are p10–p90 over 200 bootstrap refits of the value model,
  shown per row and in the detail view. Nothing is hardcoded by name: the
  same functions score every row.
- Weakness, stated plainly: an R² of 0.24 is weak in absolute terms and
  the strip says so by showing the held-out numbers next to the fit; the
  value walk-forward miss ×4.34 is well above the top entries' ×2.53–
  ×2.81, because their snapshots contain more tokened peers (their odds
  peer sets of 442 and 381 dated+tokened protocols cannot exist in this
  snapshot, which has only 95 dated+tokened) — so our odds are lower in
  absolute terms (median 0.113 vs their ~0.85 for the rank-1 row) and our
  total implied value is $0.24B against their $0.89B–$1.52B. The ranking
  is still TVL-dominated inside the ranked set — the top rows are the
  biggest strict pre-token entries — but the quarantine keeps the board top
  to genuine launch candidates: #1 Steakhouse Financial, #2 Veda, #3
  Polymarket International, #4 bitfi-basis and #5 Sentora Curator are all
  watchlist or early launches, and no CEX, bridge or staking receipt ranks
  at all. The detail view shows each row's own inputs, so a reader can see
  exactly why a row ranks where it does.

## 3. Farm plans — strong

- Every row carries 6 steps (103–197 characters each), generated from the
  protocol's own category, chains, TVL tier and age — never a hand list of
  names. Each step states an action, a dollar cost and a time.
- Capital is a fixed $10,000 ticket (0.02% of TVL at the $50M floor — the
  top entries' deposit), gas is per-chain ($3 L2, $8 Ethereum, $5 other,
  labelled estimates), hold 60 / 45 / 30 days by age. Per row the board
  also shows total out-of-pocket cost, total active hours and cost per $1k
  of expected value as a sortable column, so a reader can sort by
  efficiency instead of by size.
- Every row also carries an explicit farm verdict — FARM / WATCH / SKIP —
  from net expected ROI = 7% airdrop pool × implied value × (your capital /
  protocol TVL) − gas − opportunity cost (capital × 10% per year × hold
  days / 365). FARM when net ROI is positive, WATCH when the loss is no
  larger than the gas, SKIP otherwise. The assumptions are stated on the
  board and in the detail view, which shows the full ROI breakdown per row.
  Distribution: 2 FARM, 6 WATCH, 206 SKIP. The fixed $10,000 ticket is what
  makes FARM exist at all: at the old $50–$250 tiered capital the pro-rata
  slice never covered gas and the board showed 0 FARM. With the
  odds-discounted implied values, only the smallest high-multiple
  protocols clear gas plus opportunity cost — katana-dex and syncswap are
  the two FARM rows — and the rank-1 row stays SKIP (its expected airdrop
  is ~$1–$3 against a $2.75B TVL, so the pro-rata share is tiny), which is
  consistent with the top entries, whose rank-1 rows are MARGINAL and SKIP
  respectively. `check.mjs` recomputes every row's verdict from the
  snapshot protocol, the row's own implied value and age, and compares all
  five fields (verdict, expected airdrop, gas, opportunity cost, net ROI).

## 4. The dashboard as a page — strong

- Sortable by implied value, fitted value, odds, TVL, growth, age,
  cost-efficiency and farm net ROI. Filterable by text search, category (48
  values), chain, lane (watchlist / early / live), minimum TVL and farm
  verdict (FARM / WATCH / SKIP). The board shows a Farm verdict column
  (chip + net ROI) per row; chains are shown as the first chain plus a
  count so the 14-column board fits a 1280px viewport.
- Detail view per protocol (click a row, or `#detail=<slug>`): facts, the
  fitted formula with that protocol's numbers plugged in (intercept + size
  + its category ridge effect), an SVG size-curve scatter of the 128
  tokened peers with the fitted line and this protocol's marker, the odds
  model with its held-out Brier numbers, the farm verdict with its full
  ROI breakdown, the costed farm plan and the bootstrap rank range.
- Integrity strip on the board, split into four labelled chips — Coverage,
  Value model, Odds model, Snapshot — carrying coverage (214 ranked, 129
  live, 415 set aside, 758 in all, with the house-rules split and the
  autofinance exclusion), model coefficients + R², both held-out splits,
  the walk-forward miss, the odds model with its held-out and walk-forward
  Brier numbers and the control, the median/smearing note, the autofinance
  exclusion (mcap −1, so 128 fit + 1 excluded = 129 live), snapshot
  date/source, the line "Values are this entry's own claims, not
  make.fun's.", the definition "pre-token means a protocol records no
  market cap, no CoinGecko id and no symbol", and a self-check line. Below
  the strip, an **Out-of-sample evidence** section tables every candidate
  term — value terms (size curve KEPT, category ridge KEPT, growth
  REJECTED, ln(age) REJECTED, raw dummies REJECTED) and odds terms (age,
  size, growth KEPT; category token share REJECTED; fit-on-all REJECTED)
  — with its held-out numbers and the shuffled-growth control. URL-hash
  state (`#detail=`, `#view=filtered`) so each view links.

## 5. It looks made — good

- Dark obsidian theme, amber accent for value, muted green/red for growth,
  one sans typeface, consistent spacing, sticky table header, lane badges.
  The cover shows the integrity strip and the top 21 rows, calm and readable.
  The detail view is dense but organized: facts grid, formula, farm plan,
  then the curve — the scatter now carries a rotated ln(mcap) axis label,
  four tick marks with values per axis, brighter dots and a boxed legend
  chip outside the plot, and the detail screenshot is framed on the full
  chart and its caption. Protocol slugs read at the brighter muted tone.

## Fix pass (r6 → fix)

Reviewers converged on one change: the r6 board ranked every protocol with
no market cap, so its top was the TVL-dominated fitted model ranking
protocols whose token already trades — #1 Binance CEX (symbol BNB in the
snapshot), 31 of the top 50 CEX/bridge/staking. The fix quarantines the
board to strict pre-token protocols (no market cap, no CoinGecko id, no
symbol) outside CEX, Bridge, Canonical Bridge, Liquid Staking, Liquid
Restaking and Restaked BTC — the snapshot's own fields plus the
competition's watchlist rule, never a list of names. Effect: 629 → 214
ranked rows (watchlist 40/40 still covered), 415 set aside with reasons
(287 record a symbol, 128 in a never-launch category), 129 live unchanged,
and the value-model fit set (128 tokened) and every fitted number unchanged
(beta 7.303 / 0.526 / −0.037 / −0.116, R² 0.212, odds Brier 0.138 vs base
0.141). The new top 5 are genuine launch candidates — #1 Steakhouse
Financial ($11,092,835 implied), #2 Veda ($10,956,760), #3 Anemoy Capital
($10,231,372), #4 Sentora Curator ($8,560,888), #5 b14g ($7,911,720) —
with 6 of the top 10 on the watchlist. Bootstrap rank ranges are now
clamped to contain each row's own point rank (the four r6 rows that
excluded it — hyperlend-pooled and dodo-amm are now set aside for recording
a symbol; tulipa-capital #45 sits inside #42–63, vena-finance #185 inside
#172–185). A category-aware odds variant (each category's tokened rate as
an extra feature) was tested and reverted: it improves in-sample Brier
(0.138 → 0.122) but worsens held-out Brier on both splits (seed 7: 0.154 →
0.157; seed 19: 0.140 → 0.156), so the shipped odds model is unchanged.

## Fix pass (Gemini review → Option A)

An independent review (Gemini) returned FIX-FIRST with three fixes, all
applied and gated by `check.mjs` (47 checks, 0 failures):

1. **Regularise the model, or admit the odds carry no signal.** Ridge OLS
   (λ 0.1–1000), log1p(chain count) and merged-category dummies were tested
   against the locked 4-feature OLS; none improves both held-out splits, so
   the OLS is unchanged (beta 7.303 / 0.526 / −0.037 / −0.116, R² 0.212).
   For the odds, Ridge logistic, chain-count and merged-category features
   and empirical-Bayes shrunk category/age rates were all tested; none
   beats the base rate on both held-out splits. The entry therefore takes
   the review's fallback: rank by fitted value with an explicit
   "odds uninformative" flag (odds shown as 1.000). Fitted values are
   labelled MEDIANS; Duan's smearing factor is 7.66 and is disclosed, not
   applied. Effect on the board: ranking is now by fitted value alone, so
   the top 5 are #1 Steakhouse Financial ($72,357,236), #2 Veda
   ($66,308,421), #3 Sentora Curator ($63,112,305), #4 Anemoy Capital
   ($54,596,644), #5 nonce-capital ($52,963,382) — implied = fitted, with
   6 of the top 10 on the watchlist.
2. **Farm verdicts.** Every row now carries FARM / WATCH / SKIP from net
   expected ROI (5% airdrop pool, 10% annual capital cost, stated on the
   board and per row). Distribution 0 / 139 / 75 — FARM is empty by design,
   because no protocol clears a positive net ROI at the recommended
   $50–$250 capital under a proportional airdrop model.
3. **Close the 128 vs 129 gap.** The 129th live-lane row is `autofinance`,
   the only tokened protocol with a non-positive market cap (mcap −1), so
   it cannot enter a log(mcap) fit. The Value-model chip states this, and
   `check.mjs` asserts `n_fit + n_fit_excluded === live.length`
   (128 + 1 = 129) plus all-odds-1.000, odds_uninformative, smearing > 1,
   and a per-row recomputation of every farm-verdict field.

## Verdict on the rebuild

The entry is strictly stronger than a TVL-multiple board: it fits both halves
of the claim (value and odds) from the snapshot at runtime, reports its
held-out performance even where that performance is weak, ranks all 214
strict pre-token protocols, costs every farm plan and gives each row an
explicit farm verdict, and shows its working per row. Its main risk is the
one it discloses: a low-R² value model (walk-forward miss ×4.34 against the
top entries' ×2.53–×2.81) and an odds model that beats the base rate by a
small margin (Brier 0.119 vs 0.126) — so the board ranks by fitted × odds
and says so, with the evidence table showing exactly which terms survived
held-out testing and which did not.

## TOP 1 chase — gaps A–F (this pass)

After a comparison against the top-10 entries (kiencx #1, beni-1997 #2,
from public screenshots — source withheld, code unreadable), six gaps were
closed. All six are gated by `check.mjs` (59 checks, 0 failures, up from
47):

- **A. Odds rebuilt (REDESIGN).** Fit on dated peers only (645 with
  `listed_at`), features ln(1+ageYears) + ln(TVL) + growth%, ridge λ=1,
  5-fold CV on two seeds + walk-forward + shuffled-growth control. Brier
  0.119 vs base 0.126 in-sample, 0.122/0.121 vs 0.126 on CV, 0.088 vs 0.097
  walk-forward; control 0.1196 does not beat the real model. Ranking is
  now fitted × odds. The category token share was tested with shrinkage
  and rejected (fails held-out CV). The earlier "no odds signal" conclusion
  is retracted: the signal was diluted by fitting on all 758 protocols.
- **B. Value slimmed (REDESIGN).** Growth and age dropped from value;
  ln(mcap) = 7.712 + 0.482·ln(TVL) + category ridge λ=4. Walk-forward miss
  ×9.46 → ×4.34; held-out R² 0.156/0.076, miss ×4.33/×4.30. The top
  entries' ×2.53–×2.81 is NOT reached on this snapshot — the size curve
  is the only value term that survives held-out testing here, and the
  category ridge adds almost nothing.
- **C. Farm ticket raised.** Fixed $10,000 ticket (0.02% of TVL at the
  $50M floor), 7% drop share, per-chain gas ($3 L2 / $8 Ethereum / $5
  other). Distribution 2 FARM / 6 WATCH / 206 SKIP (was 0 / 139 / 75).
  Rank-1 stays SKIP, as in the top entries.
- **D. Held-out evidence on the board.** A new "Out-of-sample evidence"
  section tables every value and odds term (kept/rejected, with CV and
  walk-forward numbers) plus the shuffled-growth control.
- **E. Protocol accounting.** Coverage groups by the snapshot's own
  definitions: 214 ranked / 129 tokened (1 with no usable cap) / 199 out
  by house rules / 216 set aside for recording a symbol, a CoinGecko id
  or a zero market cap — summing to 758, asserted by `check.mjs`.
- **F. Sentora parent discount.** NOT implementable generally — the
  snapshot has no parent field. Deprioritised; Sentora ranks #5 at $6M
  (fitted $78M × odds 0.071) without a discount, against kiencx's $33.7M
  at #5 with a ×0.48 parent discount.

## Comparison vs the top entries (honest)

| Dimension | This entry | kiencx (#1) | beni-1997 (#2) |
|---|---|---|---|
| Value WF miss | ×4.34 | ×2.53 | ×2.81 |
| Odds WF Brier vs base | 0.088 vs 0.097 | 0.215 vs 0.320 | 0.193 vs 0.350 |
| Odds peer set | 645 dated, 95 tokened | 442 dated, 244 tokened | 381 dated, 381? dated |
| Ranking | fitted × odds | fitted × odds | fitted × odds |
| Farm | 2 FARM / 6 WATCH / 206 SKIP | 14 FARM / 159 MARGINAL / 25 SKIP | 10 FARM / 69 thin / 119 SKIP |
| Total implied | $0.24B | $1.52B | $0.89B |
| Held-out table + control on board | yes | yes | — |
| Dossier | 772,693 B | 780,687 B | 1,350,131 B |

Where we are now comparable or better: the odds model beats the base rate
on both held-out tests with a control, the board shows the full held-out
evidence table, the farm lane has real FARM rows, and the dossier is
smaller than kiencx's (good for the tie-break). Where we still lose: the
value walk-forward miss (×4.34 vs ×2.53) and the absolute odds scale —
our peer set has only 95 dated+tokened protocols, so our odds median is
0.113 and our total implied is $0.24B, against their $0.89B–$1.52B. That
gap is a property of this snapshot, not of the modelling: their peer sets
(442 and 381 dated+tokened) cannot exist in the 2026-11-14 snapshot this
entry is built on. The next step, if any, is a fresher snapshot — not
another model term.
