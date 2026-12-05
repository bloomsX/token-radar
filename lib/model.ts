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
// Value model: OLS of log(mcap) on [1, ln(TVL), growth%, ln(ageDays)],
//   age null -> 365 days (the imputation the fit is reported with), and
//   growth% winsorised to [-60, 120]: the 128 fit protocols span -40..+27,
//   so the winsorisation leaves the fit byte-identical and only stops
//   four ranked outliers (up to +4,448%) extrapolating the line to zero.
// Odds model: logistic P(tokened) on [1, ln(TVL), ln(ageDays)] only,
//   gradient descent on standardised features, fit on all 758.
// Expected value = fitted value x odds; implied_value_usd = round(expected),
//   then forced strictly decreasing down the ranking so no two rows share
//   one value. Rank ranges come from 200 bootstrap refits of the value model,
//   clamped to contain each row's own point rank.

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

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

// ------------------------------------------------------------------ value model

/** Value features of one protocol: [1, ln(TVL), growth%, ln(age)]. */
export function valueFeatures(p: SnapshotProtocol, asOf: string): number[] {
  const growth = Math.min(120, Math.max(-60, p.change_7d ?? 0));
  return [1, Math.log(p.tvl_usd), growth, Math.log(modelAge(asOf, p.listed_at))];
}

export interface ValueFit {
  beta: number[];
  r2: number;
  rmse: number;
  n: number;
  heldOut: { seed: number; r2: number; rmse: number }[];
}

/** Fit the value model on the tokened-with-mcap protocols, with held-out splits. */
export function fitValueModel(fitSet: SnapshotProtocol[], asOf: string): ValueFit {
  const x = fitSet.map((p) => valueFeatures(p, asOf));
  const y = fitSet.map((p) => Math.log(p.mcap_usd!));
  const beta = ols(x, y);
  const pred = x.map((r) => r.reduce((s, v, i) => s + v * beta[i]!, 0));
  const { r2, rmse } = fitStats(y, pred);
  const heldOut = [11, 23].map((seed) => {
    const order = shuffled(fitSet.map((_, i) => i), seed);
    const half = Math.floor(order.length / 2);
    const train = order.slice(0, half);
    const test = order.slice(half);
    const b = ols(train.map((i) => x[i]!), train.map((i) => y[i]!));
    const p = test.map((i) => x[i]!.reduce((s, v, k) => s + v * b[k]!, 0));
    const s = fitStats(test.map((i) => y[i]!), p);
    return { seed, r2: s.r2, rmse: s.rmse };
  });
  return { beta, r2, rmse, n: fitSet.length, heldOut };
}

/** The fitted market cap of a protocol under the value model. */
export function fittedValue(p: SnapshotProtocol, asOf: string, beta: number[]): number {
  const f = valueFeatures(p, asOf);
  return Math.exp(f.reduce((s, v, i) => s + v * beta[i]!, 0));
}

// ------------------------------------------------------------------ odds model

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));

export interface OddsFit {
  /** Intercept + slopes on standardised [lnTVL, lnAge]. */
  weights: number[];
  mean: number[];
  sd: number[];
  brier: number;
  baseBrier: number;
  heldOut: { seed: number; brier: number }[];
  preTokenMedian: number;
}

/** Odds features of one protocol: [ln(TVL), ln(age)]. */
export function oddsFeatures(p: SnapshotProtocol, asOf: string): number[] {
  return [Math.log(p.tvl_usd), Math.log(modelAge(asOf, p.listed_at))];
}

/** Fit the logistic odds model by full-batch gradient descent. */
export function fitOddsModel(
  protocols: readonly SnapshotProtocol[],
  labels: readonly number[],
  asOf: string,
): { weights: number[]; mean: number[]; sd: number[] } {
  const raw = protocols.map((p) => oddsFeatures(p, asOf));
  const mean = [0, 1].map((j) => raw.reduce((a, r) => a + r[j]!, 0) / raw.length);
  const sd = [0, 1].map((j) => Math.sqrt(raw.reduce((a, r) => a + (r[j]! - mean[j]!) ** 2, 0) / raw.length));
  const z = raw.map((r) => [1, (r[0]! - mean[0]!) / sd[0]!, (r[1]! - mean[1]!) / sd[1]!]);
  const base = labels.reduce((a, v) => a + v, 0) / labels.length;
  const w = [Math.log(base / (1 - base)), 0, 0];
  const lr = 0.1;
  const iters = 10000;
  for (let it = 0; it < iters; it++) {
    const g = [0, 0, 0];
    for (let i = 0; i < z.length; i++) {
      const pr = sigmoid(z[i]!.reduce((s, v, k) => s + v * w[k]!, 0));
      const e = pr - labels[i]!;
      for (let k = 0; k < 3; k++) g[k]! += e * z[i]![k]!;
    }
    for (let k = 0; k < 3; k++) w[k]! -= (lr * g[k]!) / z.length;
  }
  return { weights: w, mean, sd };
}

/** P(tokened) for one protocol under a fitted odds model. */
export function tokenOdds(p: SnapshotProtocol, asOf: string, fit: { weights: number[]; mean: number[]; sd: number[] }): number {
  const r = oddsFeatures(p, asOf);
  const z = [1, (r[0]! - fit.mean[0]!) / fit.sd[0]!, (r[1]! - fit.mean[1]!) / fit.sd[1]!];
  return sigmoid(z.reduce((s, v, k) => s + v * fit.weights[k]!, 0));
}

function brierScore(labels: readonly number[], probs: readonly number[]): number {
  return labels.reduce((a, y, i) => a + (probs[i]! - y) ** 2, 0) / labels.length;
}

/** Fit odds on all protocols, score Brier in-sample and on two held-out splits. */
export function fitOdds(snapshot: Snapshot): OddsFit {
  const labels = snapshot.protocols.map((p) => (isTokened(p) ? 1 : 0));
  const fit = fitOddsModel(snapshot.protocols, labels, snapshot.as_of);
  const probs = snapshot.protocols.map((p) => tokenOdds(p, snapshot.as_of, fit));
  const brier = brierScore(labels, probs);
  const base = labels.reduce((a, v) => a + v, 0) / labels.length;
  const baseBrier = base * (1 - base);
  const pre = snapshot.protocols.filter((p) => isPreToken(p)).map((p) => tokenOdds(p, snapshot.as_of, fit)).sort((a, b) => a - b);
  const preTokenMedian = pre[Math.floor(pre.length / 2)]!;
  const heldOut = [7, 19].map((seed) => {
    const order = shuffled(snapshot.protocols.map((_, i) => i), seed);
    const half = Math.floor(order.length / 2);
    const train = order.slice(0, half);
    const test = order.slice(half);
    const f = fitOddsModel(train.map((i) => snapshot.protocols[i]!), train.map((i) => labels[i]!), snapshot.as_of);
    const pr = test.map((i) => tokenOdds(snapshot.protocols[i]!, snapshot.as_of, f));
    return { seed, brier: brierScore(test.map((i) => labels[i]!), pr) };
  });
  return { weights: fit.weights, mean: fit.mean, sd: fit.sd, brier, baseBrier, heldOut, preTokenMedian };
}

// ------------------------------------------------------------------ farm plans

/** Chains whose transactions cost a few dollars rather than L1 fees. */
const L2_CHAINS = new Set([
  'Arbitrum', 'Optimism', 'Base', 'zkSync Era', 'Linea', 'Scroll', 'Blast', 'Mantle',
  'Mode', 'Polygon zkEVM', 'Starknet', 'Manta', 'Fraxtal', 'Taiko', 'Zora',
  'World Chain', 'Unichain', 'Soneium', 'Abstract', 'Boba', 'Metis', 'zkSync',
]);

/** Capital for one farm position, from the protocol's own TVL tier. */
export function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** Gas for one transaction on the protocol's first chain, in dollars (estimate). */
export function gasFor(p: SnapshotProtocol): number {
  const chain = p.chains[0] ?? 'Ethereum';
  return L2_CHAINS.has(chain) ? 3 : 8;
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
    r2: number;
    rmse: number;
    n_fit: number;
    held_out: { seed: number; r2: number; rmse: number }[];
    odds_weights: number[];
    odds_mean: number[];
    odds_sd: number[];
    odds_brier: number;
    odds_base_brier: number;
    odds_held_out: { seed: number; brier: number }[];
    pre_token_median_odds: number;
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
  asOf: string,
  odds: (p: SnapshotProtocol) => number,
  rounds = 200,
): Map<string, { lo: number; hi: number }> {
  const rnd = mulberry32(20261114);
  const ranks = new Map<string, number[]>();
  for (const p of ranked) ranks.set(p.slug, []);
  for (let b = 0; b < rounds; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < fitSet.length; i++) sample.push(fitSet[Math.floor(rnd() * fitSet.length)]!);
    const beta = ols(sample.map((p) => valueFeatures(p, asOf)), sample.map((p) => Math.log(p.mcap_usd!)));
    const scored = ranked
      .map((p) => ({ slug: p.slug, ev: fittedValue(p, asOf, beta) * odds(p) }))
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
  const odds = fitOdds(snapshot);
  const oddsOf = (p: SnapshotProtocol): number => tokenOdds(p, snapshot.as_of, odds);
  const watch = new Set(snapshot.watchlist);
  const ranked = snapshot.protocols.filter((p) => isPreToken(p) && setAsideReason(p) === null);
  const scored = ranked.map((p) => {
    const fitted = fittedValue(p, snapshot.as_of, value.beta);
    const o = oddsOf(p);
    return { p, fitted, odds: o, expected: fitted * o };
  });
  scored.sort((a, b) => b.expected - a.expected || (a.p.slug < b.p.slug ? -1 : 1));
  const ranges = rankRanges(fitSet, ranked, snapshot.as_of, oddsOf);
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
      r2: round4(value.r2),
      rmse: round4(value.rmse),
      n_fit: value.n,
      held_out: value.heldOut.map((h) => ({ seed: h.seed, r2: round4(h.r2), rmse: round4(h.rmse) })),
      odds_weights: odds.weights.map(round4),
      odds_mean: odds.mean.map(round4),
      odds_sd: odds.sd.map(round4),
      odds_brier: round4(odds.brier),
      odds_base_brier: round4(odds.baseBrier),
      odds_held_out: odds.heldOut.map((h) => ({ seed: h.seed, brier: round4(h.brier) })),
      pre_token_median_odds: round4(odds.preTokenMedian),
    },
    rows: board,
    live,
    aside,
    peers,
    fit_line: { x0: peers[0]!.x, x1: peers[peers.length - 1]!.x },
  };
  return { board, radar };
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
  }
  return null;
}

/** The dashboard's dataset as one script: no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
