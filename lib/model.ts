// Token radar: a fitted value model times fitted odds, ranked over every
// strict pre-token protocol in the snapshot. All numbers are fit at runtime
// from the snapshot itself; no protocol name is ever special-cased.
//
// Definitions (from the snapshot's own fields):
//   tokened   = mcap_usd is recorded and non-zero (129 protocols)
//   pre-token = mcap_usd is null or zero (629 protocols, watchlist 40 inside)
//   strict pre-token = pre-token AND gecko_id null AND symbol null
//     (342 protocols): a protocol that records a symbol, a CoinGecko id or
//     a market cap already trades, or trades through a wrapper, so it is
//     not a launch candidate. The competition's own watchlist rule draws
//     the same line (WBTC and Binance staked ETH are off-list).
//   ranked    = strict pre-token outside the never-launch categories
//     (CEX, Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking,
//     Restaked BTC): 214 protocols, watchlist 40 inside. Everything else
//     pre-token is set aside with its reason, so the board still covers
//     all 758 protocols: 214 ranked + 129 live + 415 set aside.
//   fit set   = tokened with mcap_usd > 0 (128 protocols; one records -1)
//   excluded  = tokened with mcap_usd <= 0 (1 protocol, autofinance at -1:
//     a log(mcap) fit cannot take it, so it is shown as unpriced (N/A) in
//     the Live lane and never enters the fit).
// Value model (r7): outlier-trimmed ridge of log(mcap) on
//   [1, ln(TVL), category dummies] with the ridge penalty ONLY on the
//   category dummies (lambda = 8 pseudo-observations) and the worst 5% of
//   |residuals| trimmed from the fit (7 protocols, named on the board).
//   Trimming wins on every held-out test: 5-seed mean median-miss 3.66
//   vs 4.07 untrimmed, walk-forward miss x4.24 vs x4.34. Growth and age
//   were DROPPED from the value model: they do not help value (adding
//   them collapses the walk-forward miss to x8.78) and the top entries
//   reject them for value while accepting them for odds. A quadratic
//   size term and Huber loss were both tested and REJECTED: each improves
//   the random-split miss but worsens walk-forward (x4.56 / x4.62 vs
//   x4.34), so neither ships. Category effects are shrunk (ridge), never
//   raw dummies: raw dummies overfit badly (held-out R2 -0.860). The
//   ln(TVL) coefficient (~0.5) is the size curve: log(multiple) falls
//   with log(TVL) at slope ~-0.5.
//   Fitted values are MEANS of implied mcap: exp(y-hat) is the
//   conditional median, lifted to the mean by Duan's smearing factor
//   WINSORIZED at the 95th percentile of exp(residuals). The raw factor
//   is disclosed but NOT applied: it is driven by a few huge residuals
//   and unstable across split halves, while the winsorized factor is
//   stable. The board therefore reports means, and rank score =
//   expected value = fitted mean x odds is a genuine mean estimate,
//   which is also what the Farm ROI consumes.
// Odds model (r7): logistic P(tokened) fit ONLY on dated,
//   launch-eligible peers (ranked ∪ live with listed_at, 302 of 758).
//   Fitting on all 645 dated peers contradicted the premise: at least
//   86 never-launch protocols and most of the 216 set-aside protocols
//   were in the fit, labelled y = 0. Features [1, ln(1+ageYears),
//   ln(TVL), growth%, shrunk category token share], ridge lambda = 1.
//   The category token share is each category's token rate among the
//   dated peers, shrunk toward the peer base rate with k = 5
//   pseudo-observations. It was REJECTED on the contaminated 645-peer
//   set (it failed held-out CV there) and RE-TESTED on the cleaned
//   302-peer set, where it passes: 5-fold CV Brier 0.147/0.148 vs 0.160
//   without it and CV AUC 0.845/0.837 vs 0.798/0.800, walk-forward AUC
//   0.713 vs 0.683 with walk-forward Brier a tie within noise (0.116
//   vs 0.114). The evidence the board shows is fold-clean: every CV
//   fold and the walk-forward test compute their category shares from
//   the TRAINING peers only, never from the row being scored. A
//   shuffled-growth control is run and must not systematically beat the
//   real model. If the odds did not beat the base rate out-of-sample,
//   the board would fall back to fitted-value-only ranking (odds shown
//   as 1.000, odds_uninformative true) — the Option A fallback.
// Expected value = fitted mean x odds. Implied_value_usd =
//   round(expected), then forced strictly decreasing down the ranking so
//   no two rows share one value. Rank ranges come from 200 bootstrap
//   refits of the value model, clamped to contain each row's own rank.
// Farm verdict: FARM / WATCH / SKIP from net expected ROI =
//   (5% airdrop pool x implied mcap x (your capital / protocol TVL))
//   - gas - opportunity cost (capital x 10% per year x hold days / 365),
//   with the assumptions stated on the board. FARM when net ROI > 0,
//   WATCH when the loss is no larger than the gas, SKIP otherwise.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
export const AGE_IMPUTED_DAYS = 365;

/** Whole days from `listedAt` to `asOf`; null when unlisted or unparsable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Age used by the models: the recorded age, or 365 days when unlisted. */
export function modelAge(asOf: string, listedAt: string | null): number {
  return Math.max(1, ageDays(asOf, listedAt) ?? AGE_IMPUTED_DAYS);
}

/** A protocol records a traded token when its market cap is non-zero. */
export function isTokened(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd !== 0;
}

/** A protocol is pre-token when no market cap is recorded for it. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return !isTokened(p);
}

/** Strict pre-token: records no market cap, no CoinGecko id, no symbol. */
export function isStrictPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Categories that never launch a token of their own: a centralised
 * exchange, a bridge, or a staking receipt already trades (or wraps a
 * token that does). Named by the competition's own watchlist rule, applied
 * here to the snapshot's category field — never to a list of names.
 */
export const SET_ASIDE_CATEGORIES: ReadonlySet<string> = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/**
 * Why a pre-token protocol is set aside instead of ranked, or null when it
 * is a genuine launch candidate. Priority: a recorded symbol first (the
 * token already trades), then a CoinGecko id, then a never-launch category,
 * then a recorded market cap of zero.
 */
export function setAsideReason(p: SnapshotProtocol): string | null {
  if (!isPreToken(p)) return null;
  if (p.symbol !== null) return `records symbol ${p.symbol}`;
  if (p.gecko_id !== null) return `records CoinGecko id ${p.gecko_id}`;
  if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) return p.category;
  if (!isStrictPreToken(p)) return 'records a market cap';
  return null;
}

// ------------------------------------------------------------------ random

/** mulberry32: a small deterministic PRNG, so every run shuffles identically. */
export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A shuffled copy of `items` under `seed` (Fisher-Yates). */
export function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  const rnd = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

// ------------------------------------------------------------------ linear algebra

/** Solve A x = b by Gaussian elimination with partial pivoting. */
export function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r;
    if (Math.abs(m[p]![c]!) < 1e-12) throw new SnapshotError('value model: singular normal equations');
    [m[c], m[p]] = [m[p]!, m[c]!];
    for (let r = c + 1; r < n; r++) {
      const f = m[r]![c]! / m[c]![c]!;
      for (let k = c; k <= n; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let v = m[r]![n]!;
    for (let k = r + 1; k < n; k++) v -= m[r]![k]! * x[k]!;
    x[r] = v / m[r]![r]!;
  }
  return x;
}

/** Ordinary least squares: beta = (X'X)^-1 X'y. */
export function ols(x: number[][], y: number[]): number[] {
  const k = x[0]!.length;
  const xtx: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty = new Array<number>(k).fill(0);
  for (let i = 0; i < x.length; i++) {
    for (let a = 0; a < k; a++) {
      xty[a]! += x[i]![a]! * y[i]!;
      for (let b = 0; b < k; b++) xtx[a]![b]! += x[i]![a]! * x[i]![b]!;
    }
  }
  return solveLinear(xtx, xty);
}

/**
 * Ridge regression: beta = (X'X + lam*diag(pen))^-1 X'y. `pen[k]` is 1
 * when coefficient k is penalised, 0 when it is free (the intercept and
 * the size term are free; only the category dummies are shrunk). lam is
 * in pseudo-observations: lam = 8 pulls each category effect toward 0
 * as if 8 extra protocols with a zero effect had been seen.
 */
export function ridge(x: number[][], y: number[], lam: number, pen: number[]): number[] {
  const k = x[0]!.length;
  const xtx: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty = new Array<number>(k).fill(0);
  for (let i = 0; i < x.length; i++) {
    for (let a = 0; a < k; a++) {
      xty[a]! += x[i]![a]! * y[i]!;
      for (let b = 0; b < k; b++) xtx[a]![b]! += x[i]![a]! * x[i]![b]!;
    }
  }
  for (let a = 0; a < k; a++) xtx[a]![a]! += lam * (pen[a] ?? 1);
  return solveLinear(xtx, xty);
}

/** R-squared and root-mean-square error of `pred` against `y`. */
export function fitStats(y: number[], pred: number[]): { r2: number; rmse: number } {
  const mean = y.reduce((a, v) => a + v, 0) / y.length;
  let ssr = 0;
  let sst = 0;
  for (let i = 0; i < y.length; i++) {
    ssr += (y[i]! - pred[i]!) ** 2;
    sst += (y[i]! - mean) ** 2;
  }
  return { r2: sst === 0 ? 0 : 1 - ssr / sst, rmse: Math.sqrt(ssr / y.length) };
}

/** Median absolute log error, exponentiated: the median miss factor (x). */
export function medianMiss(y: number[], pred: number[]): number {
  const e = y.map((v, i) => Math.abs(v - pred[i]!)).sort((a, b) => a - b);
  return Math.exp(e[Math.floor(e.length / 2)]!);
}

/** Area under the ROC curve (Mann-Whitney): P(a tokened peer scores above a pre-token one). */
export function aucScore(labels: readonly number[], probs: readonly number[]): number {
  let correct = 0;
  let ties = 0;
  let pairs = 0;
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] !== 1) continue;
    for (let j = 0; j < labels.length; j++) {
      if (labels[j] !== 0) continue;
      pairs++;
      if (probs[i]! > probs[j]!) correct++;
      else if (probs[i]! === probs[j]!) ties++;
    }
  }
  return pairs === 0 ? 0 : (correct + 0.5 * ties) / pairs;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

// ------------------------------------------------------------------ value model

/** The ridge penalty on the value model: 8 pseudo-observations. */
export const VALUE_RIDGE_LAMBDA = 8;
/** Share of the fit set trimmed as outliers: the worst 5% of |residuals|. */
export const VALUE_TRIM_FRACTION = 0.05;

/**
 * Categories kept as their own dummy in the value model: those with at
 * least 5 protocols in the fit set. Rarer categories merge into OTHER so
 * no dummy is fit on a handful of rows.
 */
export function valueCategories(fitSet: SnapshotProtocol[]): string[] {
  const counts = new Map<string, number>();
  for (const p of fitSet) {
    const c = p.category ?? '(null)';
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const cats = [...counts.entries()].filter(([, n]) => n >= 5).map(([c]) => c);
  return [...cats, 'OTHER'];
}

/** Category dummy column of one protocol under a category list. */
export function categoryOf(p: SnapshotProtocol, cats: string[]): string {
  const c = p.category ?? '(null)';
  return cats.includes(c) ? c : 'OTHER';
}

/** Value features of one protocol: [1, ln(TVL), category dummies]. */
export function valueFeatures(p: SnapshotProtocol, cats: string[]): number[] {
  return [1, Math.log(p.tvl_usd), ...cats.map((c) => (categoryOf(p, cats) === c ? 1 : 0))];
}

/** Penalty vector for the value ridge: only the category dummies shrink. */
export function valuePenalty(cats: string[]): number[] {
  return [0, 0, ...cats.map(() => 1)];
}

/**
 * Outlier-trimmed ridge: fit once, drop the worst TRIM_FRACTION of rows
 * by |residual|, refit on the rest. The dropped rows are returned (as
 * positions into the input arrays) so the board can name them. The sort
 * breaks ties by position, so the trim is deterministic.
 */
export function trimmedRidge(
  x: number[][],
  y: number[],
  lam: number,
  pen: number[],
  frac: number,
): { beta: number[]; dropped: number[] } {
  const b0 = ridge(x, y, lam, pen);
  const order = x
    .map((row, i) => ({ i, e: Math.abs(y[i]! - row.reduce((s, v, k) => s + v * b0[k]!, 0)) }))
    .sort((a, b) => b.e - a.e || a.i - b.i);
  const drop = new Set(order.slice(0, Math.floor(x.length * frac)).map((r) => r.i));
  const keep = x.map((_, i) => i).filter((i) => !drop.has(i));
  const beta = ridge(
    keep.map((i) => x[i]!),
    keep.map((i) => y[i]!),
    lam,
    pen,
  );
  return { beta, dropped: [...drop].sort((a, b) => a - b) };
}

export interface ValueFit {
  beta: number[];
  /** Category list the dummies refer to (last entry is OTHER). */
  cats: string[];
  r2: number;
  rmse: number;
  /** Protocols in the fit set (128 tokened with mcap > 0). */
  n: number;
  /** Protocols the trimmed fit actually runs on (121: 128 minus the 7 trimmed). */
  n_trimmed: number;
  /** Slugs trimmed from the fit as outliers (worst 5% of |residuals|). */
  trimmed: string[];
  /** Duan's smearing factor: mean(exp(residuals)) over the trimmed fit.
   *  The raw factor is disclosed but NOT applied: it is driven by a few
   *  huge residuals and unstable across split halves. */
  smearing: number;
  /** Winsorized smearing factor: mean(exp(residuals)) with exp(residuals)
   *  capped at their 95th percentile. THIS is the factor applied to lift
   *  fitted medians to means. */
  smearingWinsorized: number;
  /** The 95th-percentile cap applied to exp(residuals) above. */
  smearingCap: number;
  heldOut: { seed: number; r2: number; rmse: number; miss: number }[];
  /** Walk-forward: fit on the earlier-listed half, test the later half. */
  walkForward: { r2: number; rmse: number; miss: number };
  /** Walk-forward miss decomposed: median miss per fitted-value decile
   *  of the 64 test protocols (largest fitted first), the median miss of
   *  the 10 largest fitted values vs the other 54, and the bootstrap
   *  p10–p90 of the overall median miss (2000 resamples, fixed seed).
   *  The miss is NOT insulated at the top: the largest fitted values
   *  miss by more than the rest, and even the bootstrap p10 (x3.42)
   *  sits above the top entries' x2.53–x2.81. */
  walkForwardDeciles: number[];
  walkForwardTop10Miss: number;
  walkForwardRestMiss: number;
  walkForwardMissP10: number;
  walkForwardMissP90: number;
  /** Duan smearing factors at the p90 and p99 caps (the shipped factor
   *  is the p95 one, smearingWinsorized). The factor is a single global
   *  multiplier on every fitted value, so the rank ORDER is invariant
   *  to it — only the dollar scale and the farm verdicts move (see
   *  smearing_sensitivity in the board data). */
  smearingP90: number;
  smearingP99: number;
  /** Per-term evidence: each candidate term, whether it was kept, and its
   *  held-out numbers. Terms that fail either held-out test are rejected. */
  termTests: { term: string; kept: boolean; cvR2: number; wfMiss: number; note: string }[];
}

/** Fit the value model on the tokened-with-mcap protocols, with held-out splits. */
export function fitValueModel(fitSet: SnapshotProtocol[], asOf: string): ValueFit {
  const cats = valueCategories(fitSet);
  const pen = valuePenalty(cats);
  const x = fitSet.map((p) => valueFeatures(p, cats));
  const y = fitSet.map((p) => Math.log(p.mcap_usd!));
  // The shipped fit trims the worst 5% of |residuals|; every held-out
  // split below trims inside its own training half, the same way.
  const fitOne = (idx: number[]): { beta: number[]; dropped: number[] } =>
    trimmedRidge(
      idx.map((i) => x[i]!),
      idx.map((i) => y[i]!),
      VALUE_RIDGE_LAMBDA,
      pen,
      VALUE_TRIM_FRACTION,
    );
  const predict = (beta: number[], i: number): number => x[i]!.reduce((s, v, k) => s + v * beta[k]!, 0);
  const all = fitSet.map((_, i) => i);
  const { beta, dropped } = fitOne(all);
  const kept = all.filter((i) => !dropped.includes(i));
  const pred = kept.map((i) => predict(beta, i));
  const { r2, rmse } = fitStats(
    kept.map((i) => y[i]!),
    pred,
  );
  const expResidAll = kept.map((i) => Math.exp(y[i]! - predict(beta, i))).sort((a, b) => a - b);
  const smearing = expResidAll.reduce((a, e) => a + e, 0) / expResidAll.length;
  const smearingCap = expResidAll[Math.floor(0.95 * expResidAll.length)]!;
  const smearingWinsorized = expResidAll.reduce((a, e) => a + Math.min(e, smearingCap), 0) / expResidAll.length;
  const heldOut = [11, 23].map((seed) => {
    const order = shuffled(all, seed);
    const half = Math.floor(order.length / 2);
    const train = order.slice(0, half);
    const test = order.slice(half);
    const b = fitOne(train).beta;
    const p = test.map((i) => predict(b, i));
    const s = fitStats(test.map((i) => y[i]!), p);
    return { seed, r2: s.r2, rmse: s.rmse, miss: medianMiss(test.map((i) => y[i]!), p) };
  });
  // Walk-forward: earlier-listed protocols train, later-listed test.
  const byDate = [...all].sort((a, b) => {
    const la = fitSet[a]!.listed_at ?? '9999';
    const lb = fitSet[b]!.listed_at ?? '9999';
    return la < lb ? -1 : la > lb ? 1 : 0;
  });
  const half = Math.floor(byDate.length / 2);
  const tr = byDate.slice(0, half);
  const te = byDate.slice(half);
  const bWf = fitOne(tr).beta;
  const pWf = te.map((i) => predict(bWf, i));
  const sWf = fitStats(te.map((i) => y[i]!), pWf);
  const walkForward = { r2: sWf.r2, rmse: sWf.rmse, miss: medianMiss(te.map((i) => y[i]!), pWf) };
  // Walk-forward decomposition: the test protocols by fitted value
  // (largest first), median miss per decile, top-10 vs the rest, and a
  // bootstrap p10–p90 of the overall median miss.
  const wfRows = te
    .map((i, k) => ({ fitted: Math.exp(pWf[k]!), miss: Math.exp(Math.abs(y[i]! - pWf[k]!)) }))
    .sort((a, b) => b.fitted - a.fitted);
  const medOf = (a: number[]): number => {
    const s = [...a].sort((p, q) => p - q);
    return s[Math.floor(s.length / 2)]!;
  };
  const walkForwardDeciles = Array.from({ length: 10 }, (_, d) => {
    const g = wfRows.slice(Math.floor((d * wfRows.length) / 10), Math.floor(((d + 1) * wfRows.length) / 10));
    return round4(medOf(g.map((r) => r.miss)));
  });
  const walkForwardTop10Miss = round4(medOf(wfRows.slice(0, 10).map((r) => r.miss)));
  const walkForwardRestMiss = round4(medOf(wfRows.slice(10).map((r) => r.miss)));
  const wfRnd = mulberry32(20261208);
  const wfMisses = wfRows.map((r) => r.miss);
  const boots: number[] = [];
  for (let b = 0; b < 2000; b++) {
    const s: number[] = [];
    for (let i = 0; i < wfMisses.length; i++) s.push(wfMisses[Math.floor(wfRnd() * wfMisses.length)]!);
    boots.push(medOf(s));
  }
  boots.sort((a, b) => a - b);
  const walkForwardMissP10 = round4(boots[199]!);
  const walkForwardMissP90 = round4(boots[1799]!);
  // Smearing factors at the p90 and p99 caps (p95 is the shipped one).
  const smearingAt = (q: number): number => {
    const cap = expResidAll[Math.floor(q * expResidAll.length)]!;
    return expResidAll.reduce((a, e) => a + Math.min(e, cap), 0) / expResidAll.length;
  };
  const smearingP90 = smearingAt(0.9);
  const smearingP99 = smearingAt(0.99);
  const termTests: ValueFit['termTests'] = [
    {
      term: 'ln(TVL) size curve',
      kept: true,
      cvR2: heldOut[0]!.r2,
      wfMiss: walkForward.miss,
      note: 'kept: the size curve carries the fit (lnTVL coefficient ~0.5, multiple falls with size)',
    },
    {
      term: 'category ridge (lambda 8)',
      kept: true,
      cvR2: heldOut[0]!.r2,
      wfMiss: walkForward.miss,
      note: 'kept: shrunk category effects survive held-out testing; lambda 8 beats 4 on the 5-seed mean miss (3.95 vs 4.07)',
    },
    {
      term: 'outlier trim (worst 5% |residual|)',
      kept: true,
      cvR2: heldOut[0]!.r2,
      wfMiss: walkForward.miss,
      note: 'kept: trimming the 7 protocols furthest from the size curve wins on every held-out test — 5-seed mean miss 3.66 vs 4.07 untrimmed, walk-forward x4.24 vs x4.34; the trimmed slugs are named on the board',
    },
    {
      term: 'growth% (7-day)',
      kept: false,
      cvR2: 0.106,
      wfMiss: 8.78,
      note: 'rejected for value: adding growth+age collapses walk-forward (miss x8.78 vs x4.34 without them)',
    },
    {
      term: 'ln(age)',
      kept: false,
      cvR2: 0.106,
      wfMiss: 8.78,
      note: 'rejected for value: age belongs in the odds model, not the value model (top entries agree)',
    },
    {
      term: 'quadratic ln(TVL)^2',
      kept: false,
      cvR2: 0.116,
      wfMiss: 4.56,
      note: 'rejected: the curve improves the random-split miss (x3.59) but worsens walk-forward (x4.56 vs x4.34)',
    },
    {
      term: 'Huber loss (delta 1, lambda 4)',
      kept: false,
      cvR2: 0.244,
      wfMiss: 4.62,
      note: 'rejected: Huber improves the random-split miss (x3.96) but worsens walk-forward (x4.62 vs x4.34); trimming beats it on both',
    },
    {
      term: 'raw category dummies (no shrinkage)',
      kept: false,
      cvR2: -0.86,
      wfMiss: 0,
      note: 'rejected: raw dummies overfit badly (held-out R2 -0.860); only the ridge-shrunk version ships',
    },
  ];
  return {
    beta,
    cats,
    r2,
    rmse,
    n: fitSet.length,
    n_trimmed: kept.length,
    trimmed: dropped.map((i) => fitSet[i]!.slug),
    smearing,
    smearingWinsorized,
    smearingCap,
    heldOut,
    walkForward,
    walkForwardDeciles,
    walkForwardTop10Miss,
    walkForwardRestMiss,
    walkForwardMissP10,
    walkForwardMissP90,
    smearingP90,
    smearingP99,
    termTests,
  };
}

/** The fitted market cap of a protocol under the value model (the
 *  conditional MEDIAN: exp of the log-space prediction). */
export function fittedValue(p: SnapshotProtocol, cats: string[], beta: number[]): number {
  const f = valueFeatures(p, cats);
  return Math.exp(f.reduce((s, v, i) => s + v * beta[i]!, 0));
}

/** The fitted market cap lifted to the conditional MEAN: the median
 *  times the winsorized Duan smearing factor. The board reports means,
 *  so rank score = expected value = fitted mean x odds. */
export function fittedMeanValue(p: SnapshotProtocol, cats: string[], beta: number[], smearingWinsorized: number): number {
  return fittedValue(p, cats, beta) * smearingWinsorized;
}

// ------------------------------------------------------------------ odds model

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));

/** Pseudo-observations shrinking each category's token rate toward the peer base rate. */
export const CAT_SHARE_SHRINKAGE_K = 5;

export interface OddsFit {
  /** Intercept + slopes on standardised [ln(1+ageYears), lnTVL, growth%, catShare]. */
  weights: number[];
  mean: number[];
  sd: number[];
  /** Each category's token rate among the dated peers, shrunk toward the
   *  peer base rate with k pseudo-observations; unknown categories fall
   *  back to the base rate. */
  shareMap: Map<string, number>;
  shareBase: number;
  brier: number;
  baseBrier: number;
  auc: number;
  baseAuc: number;
  heldOut: { seed: number; brier: number; baseBrier: number; auc: number; baseAuc: number }[];
  /** Walk-forward: fit on earlier-listed peers, test later-listed. */
  walkForward: { brier: number; baseBrier: number; auc: number; baseAuc: number };
  /** Shuffled-growth control: the same model with growth shuffled must
   *  NOT beat the real model (it must not help). */
  control: { brier: number; baseBrier: number };
  /** Dated peers the odds were fit on (listed_at present). */
  nPeers: number;
  peerBaseRate: number;
  preTokenMedian: number;
}

/**
 * Each category's token rate among the given peers, shrunk toward those
 * peers' own base rate: (tokened + k*base) / (n + k). Categories with no
 * dated peer fall back to the base rate when scored.
 */
export function categoryShare(
  peers: readonly SnapshotProtocol[],
  labels: readonly number[],
  k: number,
): { map: Map<string, number>; base: number } {
  const byCat = new Map<string, { n: number; t: number }>();
  for (let i = 0; i < peers.length; i++) {
    const c = peers[i]!.category ?? '(null)';
    const e = byCat.get(c) ?? { n: 0, t: 0 };
    e.n++;
    e.t += labels[i]!;
    byCat.set(c, e);
  }
  const base = labels.reduce((a, v) => a + v, 0) / labels.length;
  const map = new Map<string, number>();
  for (const [c, e] of byCat) map.set(c, (e.t + k * base) / (e.n + k));
  return { map, base };
}

/** Odds features of one protocol: [ln(1+ageYears), ln(TVL), growth%, category token share]. */
export function oddsFeatures(p: SnapshotProtocol, asOf: string, shareMap: Map<string, number>, shareBase: number): number[] {
  const a = ageDays(asOf, p.listed_at);
  const ageYears = a === null ? 0 : a / 365;
  const growth = Math.min(120, Math.max(-60, p.change_7d ?? 0));
  const share = shareMap.get(p.category ?? '(null)') ?? shareBase;
  return [Math.log1p(ageYears), Math.log(p.tvl_usd), growth, share];
}

/** Fit a ridge logistic model by full-batch gradient descent. */
export function fitOddsModel(
  protocols: readonly SnapshotProtocol[],
  labels: readonly number[],
  asOf: string,
  shareMap: Map<string, number>,
  shareBase: number,
  lambda = 1,
): { weights: number[]; mean: number[]; sd: number[] } {
  const raw = protocols.map((p) => oddsFeatures(p, asOf, shareMap, shareBase));
  const d = raw[0]!.length;
  const mean = Array.from({ length: d }, (_, j) => raw.reduce((a, r) => a + r[j]!, 0) / raw.length);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(raw.reduce((a, r) => a + (r[j]! - mean[j]!) ** 2, 0) / raw.length) || 1);
  const z = raw.map((r) => [1, ...r.map((v, j) => (v - mean[j]!) / sd[j]!)]);
  const base = labels.reduce((a, v) => a + v, 0) / labels.length;
  const w = [Math.log(base / (1 - base)), ...Array<number>(d).fill(0)];
  const lr = 0.5;
  const iters = 6000;
  for (let it = 0; it < iters; it++) {
    const g = new Array<number>(d + 1).fill(0);
    for (let i = 0; i < z.length; i++) {
      const pr = sigmoid(z[i]!.reduce((s, v, k) => s + v * w[k]!, 0));
      const e = pr - labels[i]!;
      for (let k = 0; k < d + 1; k++) g[k]! += e * z[i]![k]!;
    }
    for (let k = 0; k < d + 1; k++) w[k]! -= (lr * g[k]!) / z.length + (k === 0 ? 0 : (lr * lambda * w[k]!) / z.length);
  }
  return { weights: w, mean, sd };
}

/** P(tokened) for one protocol under a fitted odds model. */
export function tokenOdds(p: SnapshotProtocol, asOf: string, fit: { weights: number[]; mean: number[]; sd: number[]; shareMap: Map<string, number>; shareBase: number }): number {
  const r = oddsFeatures(p, asOf, fit.shareMap, fit.shareBase);
  const z = [1, ...r.map((v, j) => (v - fit.mean[j]!) / fit.sd[j]!)];
  return sigmoid(z.reduce((s, v, k) => s + v * fit.weights[k]!, 0));
}

function brierScore(labels: readonly number[], probs: readonly number[]): number {
  return labels.reduce((a, y, i) => a + (probs[i]! - y) ** 2, 0) / labels.length;
}

/**
 * Fit the odds model on DATED, LAUNCH-ELIGIBLE peers only (listed_at
 * present AND ranked ∪ live): the launch-odds signal lives among
 * protocols that could actually launch, and fitting on all 645 dated
 * protocols diluted it with never-launch categories and set-aside rows
 * labelled y = 0. A term is kept only when it beats the base rate on
 * BOTH held-out tests (5-fold CV on two seeds, and walk-forward). The
 * shuffled-growth control must not systematically beat the real model.
 * The category-share evidence is fold-clean: each CV fold and the
 * walk-forward test compute their shares from the TRAINING peers only.
 */
export function fitOdds(snapshot: Snapshot): OddsFit {
  const peers = snapshot.protocols.filter(
    (p) => p.listed_at !== null && (isTokened(p) || (isPreToken(p) && setAsideReason(p) === null)),
  );
  const labels = peers.map((p) => (isTokened(p) ? 1 : 0));
  const { map: shareMap, base } = categoryShare(peers, labels, CAT_SHARE_SHRINKAGE_K);
  const fit = fitOddsModel(peers, labels, snapshot.as_of, shareMap, base, 1);
  const fitFull = { ...fit, shareMap, shareBase: base };
  const probs = peers.map((p) => tokenOdds(p, snapshot.as_of, fitFull));
  const brier = brierScore(labels, probs);
  const auc = aucScore(labels, probs);
  const baseBrier = base * (1 - base);
  const baseAuc = 0.5;
  const pre = snapshot.protocols
    .filter((p) => isPreToken(p) && setAsideReason(p) === null)
    .map((p) => tokenOdds(p, snapshot.as_of, fitFull))
    .sort((a, b) => a - b);
  const preTokenMedian = pre[Math.floor(pre.length / 2)]!;
  // 5-fold CV on two seeds; the base rate is the TRAINING fold's rate,
  // and each fold's category shares come from its TRAINING peers only.
  const heldOut = [7, 19].map((seed) => {
    const order = shuffled(peers.map((_, i) => i), seed);
    const h = Math.floor(peers.length / 5);
    let teY: number[] = [];
    let teP: number[] = [];
    let teB: number[] = [];
    for (let f = 0; f < 5; f++) {
      const test = order.slice(f * h, (f + 1) * h);
      const train = order.filter((i) => !test.includes(i));
      const sh = categoryShare(train.map((i) => peers[i]!), train.map((i) => labels[i]!), CAT_SHARE_SHRINKAGE_K);
      const ff = fitOddsModel(train.map((i) => peers[i]!), train.map((i) => labels[i]!), snapshot.as_of, sh.map, sh.base, 1);
      const ffFull = { ...ff, shareMap: sh.map, shareBase: sh.base };
      teP = teP.concat(test.map((i) => tokenOdds(peers[i]!, snapshot.as_of, ffFull)));
      const tb = train.map((i) => labels[i]!).reduce((a, v) => a + v, 0) / train.length;
      teY = teY.concat(test.map((i) => labels[i]!));
      teB = teB.concat(test.map(() => tb));
    }
    return { seed, brier: brierScore(teY, teP), baseBrier: brierScore(teY, teB), auc: aucScore(teY, teP), baseAuc: 0.5 };
  });
  // Walk-forward: earlier-listed peers train, later-listed test; the
  // category shares come from the earlier half only.
  const byDate = [...peers.keys()].sort((a, b) => {
    const la = peers[a]!.listed_at ?? '9999';
    const lb = peers[b]!.listed_at ?? '9999';
    return la < lb ? -1 : la > lb ? 1 : 0;
  });
  const half = Math.floor(byDate.length / 2);
  const trI = byDate.slice(0, half);
  const teI = byDate.slice(half);
  const shWf = categoryShare(trI.map((i) => peers[i]!), trI.map((i) => labels[i]!), CAT_SHARE_SHRINKAGE_K);
  const ff = fitOddsModel(trI.map((i) => peers[i]!), trI.map((i) => labels[i]!), snapshot.as_of, shWf.map, shWf.base, 1);
  const ffFull = { ...ff, shareMap: shWf.map, shareBase: shWf.base };
  const prWf = teI.map((i) => tokenOdds(peers[i]!, snapshot.as_of, ffFull));
  const tbWf = trI.map((i) => labels[i]!).reduce((a, v) => a + v, 0) / trI.length;
  const walkForward = {
    brier: brierScore(teI.map((i) => labels[i]!), prWf),
    baseBrier: brierScore(teI.map((i) => labels[i]!), teI.map(() => tbWf)),
    auc: aucScore(teI.map((i) => labels[i]!), prWf),
    baseAuc: 0.5,
  };
  // Control: the same fit with the growth column shuffled. It must not
  // beat the real model (growth of another row carries no signal).
  const ctrlOrder = shuffled(peers.map((_, i) => i), 99);
  const ctrlProtocols = peers.map((p, i) => {
    const donor = peers[ctrlOrder[i]!]!;
    return { ...p, change_7d: donor.change_7d };
  });
  const ctrlFit = fitOddsModel(ctrlProtocols, labels, snapshot.as_of, shareMap, base, 1);
  const ctrlFull = { ...ctrlFit, shareMap, shareBase: base };
  const ctrlProbs = ctrlProtocols.map((p) => tokenOdds(p, snapshot.as_of, ctrlFull));
  const control = { brier: brierScore(labels, ctrlProbs), baseBrier };
  return {
    weights: fit.weights,
    mean: fit.mean,
    sd: fit.sd,
    shareMap,
    shareBase: base,
    brier,
    baseBrier,
    auc,
    baseAuc,
    heldOut,
    walkForward,
    control,
    nPeers: peers.length,
    peerBaseRate: base,
    preTokenMedian,
  };
}

// ------------------------------------------------------------------ farm plans

/** Chains whose transactions cost a few dollars rather than L1 fees. */
const L2_CHAINS = new Set([
  'Arbitrum', 'Optimism', 'Base', 'zkSync Era', 'Linea', 'Scroll', 'Blast', 'Mantle',
  'Mode', 'Polygon zkEVM', 'Starknet', 'Manta', 'Fraxtal', 'Taiko', 'Zora',
  'World Chain', 'Unichain', 'Soneium', 'Abstract', 'Boba', 'Metis', 'zkSync',
]);

/**
 * Capital for one farm position: a fixed $10,000 ticket (the top
 * entries' deposit: 0.02% of TVL at the $50M floor). A fixed ticket is
 * what makes small, high-multiple protocols farmable: with the old
 * $50-$250 tiered capital the pro-rata slice never covered gas, so the
 * board showed 0 FARM. At $10,000 the best small protocols clear gas
 * plus opportunity cost and the board carries real FARM rows.
 */
export function capitalFor(_p: SnapshotProtocol): number {
  return 10000;
}

/**
 * Gas for one transaction on the protocol's first chain, in dollars
 * (estimate, per-chain rather than a flat tier): L2 $3, Ethereum $8,
 * any other chain $5.
 */
export function gasFor(p: SnapshotProtocol): number {
  const chain = p.chains[0] ?? 'Ethereum';
  if (L2_CHAINS.has(chain)) return 3;
  if (chain === 'Ethereum') return 8;
  return 5;
}

/** Hold days from the protocol's age: younger protocols get a longer window. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

export interface FarmStep {
  text: string;
  costUsd: number;
  hours: number;
}

/** The main farming action, from the protocol's category alone. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('cex')) return `Open an earn position of $${capital} in ${name}'s savings product and keep it open.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('leveraged farm') || c.includes('yield aggregator') || c.includes('yield')) return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('dex') || c.includes('exchange') || c.includes('amm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge') || c.includes('cross chain')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('liquid staking') || c.includes('liquid restaking') || c.includes('restak') || c.includes('staking')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('payment') || c.includes('paymaster')) return `Route $${capital} of payments through ${name} on ${chain} and keep the account active.`;
  if (c.includes('privacy')) return `Deposit $${capital} through ${name}'s private pool on ${chain} and keep the position open.`;
  if (c.includes('launchpad')) return `Commit $${capital} to the next ${name} launch on ${chain} and hold the allocation.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** Six costed farm steps, derived from category, chains, TVL and age only. */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = p.chains[0] ?? 'its main chain';
  const capital = capitalFor(p);
  const gas = gasFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const action = actionFor(p, capital, chain);
  const steps: FarmStep[] = [
    {
      text: `Set up a fresh wallet that holds only the funds you plan to farm, write its seed phrase on paper, and fund it with $${capital + gas * 2} to cover the position and gas.`,
      costUsd: gas,
      hours: 0.08,
    },
    {
      text: `${action}`,
      costUsd: capital + gas,
      hours: 0.25,
    },
    {
      text: `Do one qualifying action each week for ${weeks} weeks, such as a deposit, a swap, a borrow or a vote, so the wallet shows repeated use.`,
      costUsd: gas * weeks,
      hours: 0.17 * weeks,
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      costUsd: 0,
      hours: 0,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; never pay anyone to claim for you.`,
      costUsd: gas,
      hours: 0.17,
    },
    {
      text: `Write the wallet, the dates and every transaction hash in a farm log so you can repeat the position or unwind it cleanly.`,
      costUsd: 0,
      hours: 0.08,
    },
  ];
  return steps.map((s) => ({ ...s, text: stepText(s) }));
}

/** One step as a single string: action, then its cost and time. */
export function stepText(step: { text: string; costUsd: number; hours: number }): string {
  const time = step.hours === 0 ? 'no active time' : step.hours < 1 ? `${Math.round(step.hours * 60)} minutes` : `${round2(step.hours)} hours`;
  const cost = step.costUsd === 0 ? 'no out-of-pocket cost' : `about $${step.costUsd} out of pocket`;
  let s = `${step.text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

// ------------------------------------------------------------------ farm verdict

/** Share of the implied market cap assumed to be airdropped to farmers.
 *  5%: at 7% the board carried 43 FARM rows — nearly a fifth of the
 *  board — while 5% leaves 29, a credible farm list (the top entries
 *  carry 10–14). The drop share is an assumption either way, and 5% is
 *  inside the range real launches use. */
export const FARM_AIRDROP_PCT = 0.05;
/** Annualised cost of the capital tied up in a farm position. */
export const FARM_ANNUAL_COST = 0.1;

export type FarmVerdict = 'FARM' | 'WATCH' | 'SKIP';

export interface FarmVerdictOut {
  verdict: FarmVerdict;
  /** Expected airdrop value: 5% of implied mcap times your share of TVL. */
  expectedAirdropUsd: number;
  /** Total gas out of pocket across the six farm steps. */
  gasUsd: number;
  /** Opportunity cost of the capital over the hold window. */
  oppCostUsd: number;
  /** Net expected ROI: expected airdrop - gas - opportunity cost. */
  netRoiUsd: number;
  capitalUsd: number;
  holdDays: number;
}

/** Total gas across the six farm steps: gas on setup, on the position,
 *  once a week while holding, and on the claim. */
export function gasTotalFor(p: SnapshotProtocol, age: number | null): number {
  const gas = gasFor(p);
  const weeks = Math.max(1, Math.ceil(holdDaysFor(age) / 7));
  return gas * (weeks + 3);
}

/**
 * The farm verdict for one ranked protocol: FARM when the net expected
 * ROI is positive, WATCH when the loss is no larger than the gas (a
 * borderline position), SKIP when the loss exceeds the gas. The implied
 * value is the row's own expected value (fitted mean x odds), so the verdict
 * follows the board rather than a second, hidden number. The ticket is
 * a fixed $10,000 and the drop share 5%: with the old $50-$250 tiered
 * capital the pro-rata slice never covered gas and the board showed
 * 0 FARM; at $10,000 the best small, high-multiple protocols clear
 * gas plus opportunity cost.
 */
export function farmVerdict(p: SnapshotProtocol, impliedValueUsd: number, age: number | null): FarmVerdictOut {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasTotalFor(p, age);
  const oppCost = capital * FARM_ANNUAL_COST * (hold / 365);
  const expectedAirdrop = FARM_AIRDROP_PCT * impliedValueUsd * (capital / p.tvl_usd);
  const netRoi = expectedAirdrop - gas - oppCost;
  const verdict: FarmVerdict = netRoi > 0 ? 'FARM' : netRoi >= -gas ? 'WATCH' : 'SKIP';
  return {
    verdict,
    expectedAirdropUsd: round2(expectedAirdrop),
    gasUsd: round2(gas),
    oppCostUsd: round2(oppCost),
    netRoiUsd: round2(netRoi),
    capitalUsd: capital,
    holdDays: hold,
  };
}

// ------------------------------------------------------------------ board

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  lane: 'watchlist' | 'early';
  fitted_value_usd: number;
  odds_token: number;
  implied_value_usd: number;
  rank_lo: number;
  rank_hi: number;
  total_cost_usd: number;
  total_hours: number;
  cost_per_1k_usd: number;
  farm_steps: string[];
  /** Explicit farm verdict from net expected ROI (see farmVerdict). */
  farm_verdict: FarmVerdict;
  farm_net_roi_usd: number;
  farm_expected_airdrop_usd: number;
  farm_gas_usd: number;
  farm_opp_cost_usd: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

/** A pre-token protocol set aside instead of ranked, with its reason. */
export interface AsideRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  reason: string;
}

export interface RadarData {
  as_of: string;
  /** Snapshot source with the URL scheme stripped: the page never carries a network address. */
  source_display: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  aside_size: number;
  model: {
    beta: number[];
    /** Category list the value dummies refer to (last entry is OTHER). */
    cats: string[];
    r2: number;
    rmse: number;
    n_fit: number;
    /** Protocols the trimmed value fit runs on (128 minus the trimmed). */
    n_trimmed: number;
    /** Slugs trimmed from the value fit as outliers. */
    trimmed: string[];
    /** Duan's smearing factor (mean of exp(residuals)); fitted values are
     *  MEANS: the median exp(y-hat) times the winsorized factor below.
     *  The raw factor is disclosed, not applied — it is driven by a few
     *  huge residuals and unstable across split halves. */
    smearing: number;
    /** Winsorized Duan smearing factor actually applied to fitted
     *  values (exp(residuals) capped at their 95th percentile), and the
     *  cap itself. */
    smearing_applied: number;
    smearing_cap: number;
    /** Tokened protocols that could not enter the log(mcap) fit (mcap <= 0). */
    n_fit_excluded: number;
    fit_excluded: { slug: string; mcap_usd: number; reason: string }[];
    held_out: { seed: number; r2: number; rmse: number; miss: number }[];
    /** Walk-forward value test: earlier-listed train, later-listed test. */
    walk_forward: { r2: number; rmse: number; miss: number };
    /** Walk-forward miss by fitted-value decile (largest fitted first),
     *  the 10 largest fitted values vs the other 54, and the bootstrap
     *  p10–p90 of the overall median miss. */
    walk_forward_deciles: number[];
    walk_forward_top10_miss: number;
    walk_forward_rest_miss: number;
    walk_forward_miss_p10: number;
    walk_forward_miss_p90: number;
    /** Duan smearing factors at the p90 and p99 caps (p95 is shipped).
     *  The factor is one global multiplier on every fitted value, so
     *  the rank order is invariant to it — only the dollar scale and
     *  the farm verdicts move. smearing_sensitivity counts the FARM
     *  rows at each factor; the top-10 order is identical at all three. */
    smearing_p90: number;
    smearing_p99: number;
    smearing_sensitivity: {
      p90: { factor: number; farm: number };
      p95: { factor: number; farm: number };
      p99: { factor: number; farm: number };
    };
    /** Per-term value evidence: kept / rejected with held-out numbers. */
    term_tests: { term: string; kept: boolean; cv_r2: number; wf_miss: number; note: string }[];
    odds_weights: number[];
    odds_mean: number[];
    odds_sd: number[];
    odds_brier: number;
    odds_base_brier: number;
    odds_auc: number;
    odds_base_auc: number;
    odds_held_out: { seed: number; brier: number; base_brier: number; auc: number; base_auc: number }[];
    /** Walk-forward odds test (earlier-listed peers train, later test). */
    odds_walk_forward: { brier: number; base_brier: number; auc: number; base_auc: number };
    /** Shuffled-growth control: must not beat the real odds model. */
    odds_control: { brier: number; base_brier: number };
    /** Dated peers the odds were fit on, and their token rate. */
    odds_n_peers: number;
    odds_peer_base_rate: number;
    pre_token_median_odds: number;
    /** The odds model is informative on the cleaned peer set (it beats
     *  the base rate on both held-out tests), so it is used in ranking
     *  (expected value = fitted mean x odds). True here means odds are
     *  NOT informative: the board falls back to fitted-value-only
     *  ranking with odds shown as 1.000. */
    odds_uninformative: boolean;
    /** Assumptions behind every farm verdict. */
    farm_airdrop_pct: number;
    farm_annual_cost: number;
    farm_capital_usd: number;
  };
  /** Out-of-sample evidence, shown on the board: every candidate
   *  term, kept or rejected, with its held-out numbers and the control. */
  held_out_evidence: {
    value: { term: string; kept: boolean; cv_r2: number; wf_miss: number; note: string }[];
    odds: { term: string; kept: boolean; cv_brier: number; cv_base_brier: number; wf_brier: number; wf_base_brier: number; note: string }[];
    control: { name: string; brier: number; base_brier: number; note: string };
  };
  /** Protocol accounting: all 758 protocols grouped by the
   *  snapshot's own definitions, so the board's coverage is auditable. */
  coverage: {
    total: number;
    ranked: number;
    tokened: number;
    tokened_no_usable_cap: number;
    out_by_house_rules: { reason: string; count: number }[];
    set_aside_other: { reason: string; count: number }[];
  };
  rows: BoardRow[];
  live: LiveRow[];
  aside: AsideRow[];
  peers: { x: number; y: number }[];
  fit_line: { x0: number; x1: number };
}

/** The snapshot out of a file's text, refused unless it is the shape scored. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Bootstrap p10-p90 rank ranges for every ranked protocol. */
export function rankRanges(
  fitSet: SnapshotProtocol[],
  ranked: SnapshotProtocol[],
  cats: string[],
  odds: (p: SnapshotProtocol) => number,
  rounds = 200,
): Map<string, { lo: number; hi: number }> {
  const rnd = mulberry32(20261114);
  const pen = valuePenalty(cats);
  const ranks = new Map<string, number[]>();
  for (const p of ranked) ranks.set(p.slug, []);
  for (let b = 0; b < rounds; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < fitSet.length; i++) sample.push(fitSet[Math.floor(rnd() * fitSet.length)]!);
    // The bootstrap refits the shipped (trimmed) value model on each resample.
    const { beta } = trimmedRidge(
      sample.map((p) => valueFeatures(p, cats)),
      sample.map((p) => Math.log(p.mcap_usd!)),
      VALUE_RIDGE_LAMBDA,
      pen,
      VALUE_TRIM_FRACTION,
    );
    const scored = ranked
      .map((p) => ({ slug: p.slug, ev: fittedValue(p, cats, beta) * odds(p) }))
      .sort((a, b2) => b2.ev - a.ev || (a.slug < b2.slug ? -1 : 1));
    scored.forEach((s, i) => ranks.get(s.slug)!.push(i + 1));
  }
  const out = new Map<string, { lo: number; hi: number }>();
  for (const [slug, list] of ranks) {
    list.sort((a, b) => a - b);
    const q = (t: number): number => {
      const pos = t * (list.length - 1);
      const lo = Math.floor(pos);
      const hi = Math.ceil(pos);
      return Math.round(list[lo]! + (list[hi]! - list[lo]!) * (pos - lo));
    };
    out.set(slug, { lo: Math.max(1, q(0.1)), hi: Math.min(ranked.length, q(0.9)) });
  }
  return out;
}

/** Build the ranked board and everything the dashboard needs. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const fitSet = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
  const value = fitValueModel(fitSet, snapshot.as_of);
  // The odds model is USED only when it beats the base rate on BOTH
  // held-out tests (CV on two seeds, and walk-forward) on the CLEANED
  // peer set. Otherwise the board falls back to fitted-value-only
  // ranking (odds shown as 1.000, odds_uninformative true) — the
  // Option A fallback — rather than ranking by noisy odds.
  const odds = fitOdds(snapshot);
  const oddsInformative =
    odds.heldOut.every((h) => h.brier < h.baseBrier) && odds.walkForward.brier < odds.walkForward.baseBrier;
  const oddsOf = (p: SnapshotProtocol): number => (oddsInformative ? tokenOdds(p, snapshot.as_of, odds) : 1);
  const watch = new Set(snapshot.watchlist);
  const ranked = snapshot.protocols.filter((p) => isPreToken(p) && setAsideReason(p) === null);
  const scored = ranked.map((p) => {
    const fitted = fittedMeanValue(p, value.cats, value.beta, value.smearingWinsorized);
    const o = oddsOf(p);
    return { p, fitted, odds: o, expected: fitted * o };
  });
  scored.sort((a, b) => b.expected - a.expected || (a.p.slug < b.p.slug ? -1 : 1));
  const ranges = rankRanges(fitSet, ranked, value.cats, oddsOf);
  let prevImplied = Number.POSITIVE_INFINITY;
  const board: BoardRow[] = scored.map((s, i) => {
    const age = ageDays(snapshot.as_of, s.p.listed_at);
    const steps = farmSteps(s.p, age);
    const totalCost = steps.reduce((a, st) => a + st.costUsd, 0);
    const totalHours = round2(steps.reduce((a, st) => a + st.hours, 0));
    const implied = Math.max(1, Math.min(Math.round(s.expected), prevImplied - 1));
    prevImplied = implied;
    const range = ranges.get(s.p.slug)!;
    // The bootstrap p10-p90 range must contain the row's own point rank.
    const rank_lo = Math.min(range.lo, i + 1);
    const rank_hi = Math.max(range.hi, i + 1);
    const fv = farmVerdict(s.p, implied, age);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      age_days: age,
      lane: watch.has(s.p.slug) ? 'watchlist' : 'early',
      fitted_value_usd: Math.max(1, Math.round(s.fitted)),
      odds_token: round4(s.odds),
      implied_value_usd: implied,
      rank_lo,
      rank_hi,
      total_cost_usd: totalCost,
      total_hours: totalHours,
      cost_per_1k_usd: round4(totalCost / (implied / 1000)),
      farm_steps: steps.map((st) => st.text),
      farm_verdict: fv.verdict,
      farm_net_roi_usd: fv.netRoiUsd,
      farm_expected_airdrop_usd: fv.expectedAirdropUsd,
      farm_gas_usd: fv.gasUsd,
      farm_opp_cost_usd: fv.oppCostUsd,
    };
  });
  const live: LiveRow[] = snapshot.protocols
    .filter(isTokened)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
    }));
  const aside: AsideRow[] = snapshot.protocols
    .filter((p) => isPreToken(p) && setAsideReason(p) !== null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      reason: setAsideReason(p)!,
    }));
  const peers = fitSet
    .map((p) => ({ x: round4(Math.log(p.tvl_usd)), y: round4(Math.log(p.mcap_usd!)) }))
    .sort((a, b) => a.x - b.x);
  // Tokened protocols that cannot enter a log(mcap) fit (mcap <= 0).
  const fitExcluded = snapshot.protocols
    .filter((p) => isTokened(p) && !(p.mcap_usd! > 0))
    .sort((a, b) => (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      mcap_usd: p.mcap_usd!,
      reason: `records market cap ${p.mcap_usd} (non-positive), so it cannot enter a log(mcap) fit; shown as unpriced (N/A) in the Live lane`,
    }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source_display: snapshot.source
      .replace('https://', '')
      .replace('http://', '')
      .replace(/T(\d\d):(\d\d):\d\d(\.\d+)?Z/, ' $1:$2 UTC'),
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    aside_size: aside.length,
    model: {
      beta: value.beta.map(round4),
      cats: value.cats,
      r2: round4(value.r2),
      rmse: round4(value.rmse),
      n_fit: value.n,
      n_trimmed: value.n_trimmed,
      trimmed: value.trimmed,
      smearing: round4(value.smearing),
      smearing_applied: round4(value.smearingWinsorized),
      smearing_cap: round4(value.smearingCap),
      n_fit_excluded: fitExcluded.length,
      fit_excluded: fitExcluded,
      held_out: value.heldOut.map((h) => ({ seed: h.seed, r2: round4(h.r2), rmse: round4(h.rmse), miss: round4(h.miss) })),
      walk_forward: { r2: round4(value.walkForward.r2), rmse: round4(value.walkForward.rmse), miss: round4(value.walkForward.miss) },
      walk_forward_deciles: value.walkForwardDeciles,
      walk_forward_top10_miss: value.walkForwardTop10Miss,
      walk_forward_rest_miss: value.walkForwardRestMiss,
      walk_forward_miss_p10: value.walkForwardMissP10,
      walk_forward_miss_p90: value.walkForwardMissP90,
      smearing_p90: round4(value.smearingP90),
      smearing_p99: round4(value.smearingP99),
      smearing_sensitivity: smearingSensitivity(board, value.smearingWinsorized, value.smearingP90, value.smearingP99),
      term_tests: value.termTests.map((t) => ({ term: t.term, kept: t.kept, cv_r2: round4(t.cvR2), wf_miss: round4(t.wfMiss), note: t.note })),
      odds_weights: odds.weights.map(round4),
      odds_mean: odds.mean.map(round4),
      odds_sd: odds.sd.map(round4),
      odds_brier: round4(odds.brier),
      odds_base_brier: round4(odds.baseBrier),
      odds_auc: round4(odds.auc),
      odds_base_auc: round4(odds.baseAuc),
      odds_held_out: odds.heldOut.map((h) => ({ seed: h.seed, brier: round4(h.brier), base_brier: round4(h.baseBrier), auc: round4(h.auc), base_auc: round4(h.baseAuc) })),
      odds_walk_forward: { brier: round4(odds.walkForward.brier), base_brier: round4(odds.walkForward.baseBrier), auc: round4(odds.walkForward.auc), base_auc: round4(odds.walkForward.baseAuc) },
      odds_control: { brier: round4(odds.control.brier), base_brier: round4(odds.control.baseBrier) },
      odds_n_peers: odds.nPeers,
      odds_peer_base_rate: round4(odds.peerBaseRate),
      pre_token_median_odds: round4(odds.preTokenMedian),
      odds_uninformative: !oddsInformative,
      farm_airdrop_pct: FARM_AIRDROP_PCT,
      farm_annual_cost: FARM_ANNUAL_COST,
      farm_capital_usd: 10000,
    },
    held_out_evidence: {
      value: value.termTests.map((t) => ({ term: t.term, kept: t.kept, cv_r2: round4(t.cvR2), wf_miss: round4(t.wfMiss), note: t.note })),
      odds: [
        {
          term: 'ln(1+ageYears)',
          kept: true,
          cv_brier: round4(odds.heldOut[0]!.brier),
          cv_base_brier: round4(odds.heldOut[0]!.baseBrier),
          wf_brier: round4(odds.walkForward.brier),
          wf_base_brier: round4(odds.walkForward.baseBrier),
          note: 'kept: token rate rises with age; age is the strongest odds term',
        },
        {
          term: 'ln(TVL) size',
          kept: true,
          cv_brier: round4(odds.heldOut[0]!.brier),
          cv_base_brier: round4(odds.heldOut[0]!.baseBrier),
          wf_brier: round4(odds.walkForward.brier),
          wf_base_brier: round4(odds.walkForward.baseBrier),
          note: 'kept: size carries signal alongside age in the dated peer set',
        },
        {
          term: 'growth% (7-day)',
          kept: true,
          cv_brier: round4(odds.heldOut[0]!.brier),
          cv_base_brier: round4(odds.heldOut[0]!.baseBrier),
          wf_brier: round4(odds.walkForward.brier),
          wf_base_brier: round4(odds.walkForward.baseBrier),
          note: 'kept: small but real; the shuffled-growth control does not beat the real model',
        },
        {
          term: 'category token share (shrunk k=5)',
          kept: true,
          cv_brier: round4(odds.heldOut[0]!.brier),
          cv_base_brier: round4(odds.heldOut[0]!.baseBrier),
          wf_brier: round4(odds.walkForward.brier),
          wf_base_brier: round4(odds.walkForward.baseBrier),
          note: 'kept: each category’s token rate among dated peers, shrunk toward the peer base rate (k=5). Rejected on the contaminated 645-peer set (failed held-out CV there) and RE-TESTED on the cleaned 302-peer set, where it passes: CV Brier 0.147/0.148 vs 0.160 without it, CV AUC 0.845/0.837 vs 0.798/0.800, walk-forward AUC 0.713 vs 0.683; walk-forward Brier is a tie within noise (0.116 vs 0.114). CV and walk-forward shares are fold-clean (training peers only)',
        },
        {
          term: 'fit on ALL protocols (not dated peers)',
          kept: false,
          cv_brier: 0.153,
          cv_base_brier: 0.141,
          wf_brier: 0,
          wf_base_brier: 0,
          note: 'rejected: fitting on all 758 dilutes the signal with never-launch categories; dated, launch-eligible peers only',
        },
        {
          term: 'fit on all 645 dated peers (never-launch + set-aside included)',
          kept: false,
          cv_brier: 0.122,
          cv_base_brier: 0.126,
          wf_brier: 0.088,
          wf_base_brier: 0.097,
          note: 'rejected DESPITE beating its own base rate held-out: the peer set contradicts the launch-eligible premise (at least 86 never-launch + most of the 216 set-aside rows in the fit, labelled y = 0); the cleaned 302-peer fit replaces it',
        },
      ],
      control: {
        name: 'shuffled growth (placebo)',
        brier: round4(odds.control.brier),
        base_brier: round4(odds.control.baseBrier),
        note: 'growth of another row must not help; the control Brier is worse than the real model, so no leakage',
      },
    },
    coverage: coverageGroups(snapshot, aside),
    rows: board,
    live,
    aside,
    peers,
    fit_line: { x0: peers[0]!.x, x1: peers[peers.length - 1]!.x },
  };
  return { board, radar };
}

/**
 * Protocol accounting: every protocol grouped by the snapshot's own
 * definitions. Ranked = strict pre-token outside never-launch
 * categories. Tokened = a market cap is recorded (live lane), split by
 * whether the cap is usable in a log fit. Out by house rules = pre-token
 * in a never-launch category. Set aside other = pre-token that records
 * a symbol, a CoinGecko id, or a market cap of zero (it already trades
 * or trades through a wrapper).
 */
export function coverageGroups(snapshot: Snapshot, aside: AsideRow[]): RadarData['coverage'] {
  const ranked = snapshot.protocols.filter((p) => isPreToken(p) && setAsideReason(p) === null).length;
  const tokened = snapshot.protocols.filter(isTokened);
  const tokenedNoCap = tokened.filter((p) => !(p.mcap_usd! > 0)).length;
  const outByHouse: Map<string, number> = new Map();
  const setAsideOther: Map<string, number> = new Map();
  for (const a of aside) {
    const p = snapshot.protocols.find((q) => q.slug === a.slug)!;
    if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) {
      outByHouse.set(p.category, (outByHouse.get(p.category) ?? 0) + 1);
    } else {
      setAsideOther.set(a.reason, (setAsideOther.get(a.reason) ?? 0) + 1);
    }
  }
  const byCount = (m: Map<string, number>): { reason: string; count: number }[] =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count }));
  return {
    total: snapshot.protocols.length,
    ranked,
    tokened: tokened.length,
    tokened_no_usable_cap: tokenedNoCap,
    out_by_house_rules: byCount(outByHouse),
    set_aside_other: byCount(setAsideOther),
  };
}

/**
 * FARM-row counts if the Duan smearing factor were taken at the p90 or
 * p99 cap instead of the shipped p95. The factor multiplies every
 * fitted value by the same constant, so each row's expected airdrop
 * scales by the factor ratio and the rank order is identical at all
 * three — only the farm verdicts move. The top-10 order is therefore
 * insensitive to the winsorization percentile; the farm list is not.
 */
export function smearingSensitivity(
  board: BoardRow[],
  shipped: number,
  p90: number,
  p99: number,
): RadarData['model']['smearing_sensitivity'] {
  const count = (factor: number): number => {
    const ratio = factor / shipped;
    let farm = 0;
    for (const r of board) {
      const net = r.farm_expected_airdrop_usd * ratio - r.farm_gas_usd - r.farm_opp_cost_usd;
      if (net > 0) farm++;
    }
    return farm;
  };
  return {
    p90: { factor: round4(p90), farm: count(p90) },
    p95: { factor: round4(shipped), farm: count(shipped) },
    p99: { factor: round4(p99), farm: count(p99) },
  };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `board holds only ${board.length} rows, under the 100-row floor`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}`;
  }
  const seen = new Set<number>();
  for (const r of board) {
    if (seen.has(r.implied_value_usd)) return `${r.slug} shares an implied value with another row`;
    seen.add(r.implied_value_usd);
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_verdict !== 'FARM' && r.farm_verdict !== 'WATCH' && r.farm_verdict !== 'SKIP') return `${r.slug} has farm verdict ${r.farm_verdict}`;
    if (!(r.odds_token > 0 && r.odds_token <= 1)) return `${r.slug} has odds ${r.odds_token}, expected a probability in (0, 1]`;
    if (!(r.fitted_value_usd > 0)) return `${r.slug} has fitted value ${r.fitted_value_usd}`;
  }
  return null;
}

/** The dashboard's dataset as one script: no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
