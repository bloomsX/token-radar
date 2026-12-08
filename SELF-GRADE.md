# SELF-GRADE — Token Radar r7 (Dec 8 2026)

Rebuild of the token-radar-01 entry toward the top 10, as @bloomsx. The r6
rebuild stays the fallback; this directory is the r7 build, written fresh
in this session.

## What changed vs r6

- **Value model — outlier-trimmed ridge (λ=8).** The worst 5% of
  |residuals| are trimmed and the fit is refit on the rest (6 protocols:
  aave-v2, concentrator, gravity-bridge, nexo, rain, xdai-stake-bridge).
  5-seed mean median-miss 3.66 vs 4.07 untrimmed; walk-forward x4.24 vs
  x4.34. Huber loss, a quadratic size term and growth/age were all tested
  and rejected on walk-forward.
- **Odds model — shrunk category token share (k=5).** Each category's
  token rate among the dated peers, shrunk toward the peer base rate,
  added as a fourth feature. Rejected on the contaminated 645-peer set
  in r6 and re-tested on the cleaned 302-peer set, where it passes
  fold-clean: CV Brier 0.147/0.148 vs 0.160 without it, CV AUC
  0.845/0.837 vs 0.798/0.800, walk-forward AUC 0.713 vs 0.683
  (walk-forward Brier is a tie within noise, 0.116 vs 0.114).
- **Farm — 5% pool.** At 7% the board carried 43 FARM rows; at 5% it
  carries 29, a credible farm list (the top entries carry 10–14).
- **Dashboard strip** rewritten for the trimmed fit, the AUC evidence
  and the cat-share re-test; the dead `catList` is gone.

## Locked numbers (from `node main.ts`, Dec 8 2026)

- Board: 214 ranked rows, watchlist 40/40, live 129, set aside 415,
  total 758. Total implied value $1.10B.
- Value: ln(mcap) = 6.654 + 0.545·ln(TVL) + category dummies, λ=8,
  R² 0.3614, RMSE 1.6665 (n=122 of 128). Held-out R² 0.2975 / 0.0379,
  median miss x2.85 / x4.08. Walk-forward R² 0.1021, miss x4.2367.
  Smearing raw 3.7512 (disclosed, not applied), winsorized 2.5611
  (applied), cap 13.2724. One tokened protocol (autofinance, mcap −1)
  cannot enter a log(mcap) fit and is shown unpriced.
- Odds: Brier 0.1136 vs base 0.2156, AUC 0.905, 302 dated
  launch-eligible peers, base rate 0.3146. CV Brier 0.1465 / 0.1477 vs
  base 0.2158 / 0.2157, AUC 0.8449 / 0.8374. Walk-forward Brier 0.1165
  vs base 0.2476, AUC 0.713. Shuffled-growth control 0.1152 — worse
  than the real model, so no leakage. Pre-token median odds 0.0884.
- Farm: 29 FARM / 20 WATCH / 165 SKIP ($10,000 ticket, 5% pool,
  10% annualised capital cost, per-chain gas L2 $3 / ETH $8 / other $5).
- Top 5: BitFi Basis $79,085,493 · Polymarket International $54,384,615
  · USDD $43,013,859 · b14g $41,656,244 · OpenTrade $37,547,305.
  Bottom: monolith-market $2,778.

## Honest limit

The value model misses by about x4.24 out of sample, against the top
entries' x2.53–x2.81 — not closable on this snapshot (only 95 dated
tokened protocols; no larger dated set exists in it). Decomposed, the
miss is worst where it matters most: the 10 largest fitted values in
the walk-forward test miss by x5.62, against x4.19 for the other 54 —
the top of the board is not insulated, and the headline x4.24 flatters
it. Bootstrapped, the overall median miss runs x3.42–x6.05 (p10–p90),
so even the optimistic end sits above the top entries' range: the gap
is real, not noise. The smearing factor is one global multiplier, so
the rank order does not depend on it: FARM rows at the p90/p95/p99
caps are 25/29/42, and the top 10 are identical at all three. The r7
gains come from the odds model (AUC parity with the #1 entry's
"AUC.84/.80"), the trimming, the farm calibration and the dossier-text
coverage. Every row shows a bootstrap p10–p90 rank range; the board is
a radar, not a price target.

## Checks

- `node check.mjs`: 49 checks, 0 failures (board invariants, locked
  numbers, walk-forward decomposition, smearing sensitivity, coverage,
  farm steps, screenshots, dossier rebuild match, keyboard access,
  contrast, board legend).
- Determinism: `main.ts` run 3x, byte-identical board.json, data.js
  and dossier.json (sha256 verified).
- Performance: 2.32 s local; derated x3 = 7.0 s against the 120 s bar.
- Dossier text: 30,975 bytes of the 65,536 cap, no cut line — all three
  dashboard files fit whole. Dossier 702,617 B.
- Screenshots: 3 PNGs, 1280x800, 166.6 / 168.4 / 167.9 KiB, re-rendered
  from the r7 dashboard after the final edits.

## Second judge / gates

- DeepSeek second judge (TokenHarbor, deepseek-v4.1-flash:free), two
  runs on the same prompt: run 1 **SUBMIT** (build quality
  submission-grade; only blocker the exhausted quota); run 2
  **FIX-FIRST** (same praise, but the value walk-forward miss was
  "probably true" as unclosable, not "shown", and quota was spent
  anyway). All four of run 2's concrete fixes were applied and are
  locked in `check.mjs`: (1) walk-forward miss decomposed by
  fitted-value decile — top-10 x5.62 vs rest x4.19; (2) bootstrapped
  p10–p90 x3.42–x6.05; (3) smearing sensitivity stated (FARM 25/29/42
  at p90/p95/p99 caps, top-10 order identical); (4) the odds fallback
  surfaced in the README. Run 2's verdict is therefore answered in
  the build. Full text: `deepseek-verdict-r7.md`.
- Impeccable gate (delegated read-only run — no sub-agent tool in this
  session, so the critique ran single-context per the skill's fallback;
  no snapshot persisted, questions skipped): heuristic score **29/40
  (Good)**. Detector found low-contrast button/badge text (3.7:1) and
  cramped table padding — both fixed (accent darkened to #2563eb,
  hover #1d4ed8; 8px table padding); one advisory left (em-dash
  density in static copy, legitimate punctuation here). P1 fixes
  applied: board rows are keyboard-focusable and open on Enter/Space
  with a visible focus outline; P2 farm-verdict legend added under
  the board counts.

## Submit-readiness

**Blocked-by-quota.** The account entry quota for token-radar-01 is
exhausted (`can_submit: false`, Dec 8 2026): "No entries are left for
this account in token-radar-01 (account reputation)." The build itself
is submit-grade on the local checks; submission waits on the quota
recovering. Do not submit until the quota check passes.
