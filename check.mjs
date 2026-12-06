// Gate-check for this entry's out/ directory. Run after main.ts:
//   node check.mjs [out-dir] [snapshot]
// Exits 1 on any failure, prints every check either way.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';
import { farmVerdict, isPreToken, parseSnapshot, setAsideReason } from './lib/model.ts';

const outDir = process.argv[2] ?? 'out';
const snapPath = process.argv[3] ?? '/home/hatch/workspace/makefun/token-radar-01-kit/input/snapshot.json';
const fails = [];
const oks = [];
const check = (name, ok, detail = '') => {
  (ok ? oks : fails).push(`${ok ? 'ok' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const snap = parseSnapshot(readFileSync(snapPath, 'utf8'));
const board = JSON.parse(readFileSync(join(outDir, 'board.json'), 'utf8'));
const rows = board.rows;
// The ranked board is the strict pre-token set outside the never-launch
// categories; the aside lane is the rest of the pre-token set. Both counts
// are recomputed here from the snapshot, not copied from the entry.
const expectedRows = snap.protocols.filter((p) => isPreToken(p) && setAsideReason(p) === null).length;
const expectedAside = snap.protocols.filter((p) => isPreToken(p) && setAsideReason(p) !== null).length;
check(`board.json has ${expectedRows} rows`, rows.length === expectedRows && rows.length >= 100, `${rows.length} rows`);
const watch = new Set(snap.watchlist);
check('watchlist 40/40 covered', snap.watchlist.every((s) => rows.some((r) => r.slug === s)));
check(`ranks exactly 1..${expectedRows}`, rows.map((r) => r.rank).sort((a, b) => a - b).every((r, i) => r === i + 1));
const byRank = [...rows].sort((a, b) => a.rank - b.rank);
check('implied non-increasing by rank', byRank.every((r, i) => i === 0 || r.implied_value_usd <= byRank[i - 1].implied_value_usd));
check('no two rows share one implied value', new Set(rows.map((r) => r.implied_value_usd)).size === rows.length);
check('all implied values positive integers', rows.every((r) => Number.isSafeInteger(r.implied_value_usd) && r.implied_value_usd > 0));
check('every row has 6 farm steps', rows.every((r) => r.farm_steps.length === 6));
check(
  'every farm step 20..600 chars',
  rows.every((r) => r.farm_steps.every((s) => s.trim().length >= 20 && s.trim().length <= 600)),
);
check('board slugs all in snapshot', rows.every((r) => snap.protocols.some((p) => p.slug === r.slug)));
check(`lanes split 40 watchlist + ${expectedRows - 40} early`, rows.filter((r) => r.lane === 'watchlist').length === 40 && rows.filter((r) => r.lane === 'early').length === expectedRows - 40);
check('rank ranges sane', rows.every((r) => r.rank_lo >= 1 && r.rank_hi >= r.rank_lo && r.rank_hi <= expectedRows && r.rank >= r.rank_lo && r.rank <= r.rank_hi));

// data.js cross-check
const dataText = readFileSync(join(outDir, 'data.js'), 'utf8');
const sandbox = { window: {} };
const vm = await import('node:vm');
vm.runInNewContext(dataText, sandbox);
const radar = sandbox.window.RADAR;
check('data.js parses and matches board', radar.rows.length === expectedRows && radar.rows.every((r, i) => r.slug === byRank[i].slug && r.implied_value_usd === byRank[i].implied_value_usd));
check('data.js live lane has 129', radar.live.length === 129, `${radar.live.length} live`);
check(`data.js aside lane has ${expectedAside}`, radar.aside.length === expectedAside, `${radar.aside.length} aside`);
check(
  'aside + live + board cover all 758',
  radar.aside.length + radar.live.length + radar.rows.length === snap.protocols.length,
  `${radar.aside.length} + ${radar.live.length} + ${radar.rows.length}`,
);
check(
  'every aside row carries its recomputed reason',
  radar.aside.every((a) => {
    const p = snap.protocols.find((q) => q.slug === a.slug);
    return p !== undefined && typeof a.reason === 'string' && a.reason.length > 0 && setAsideReason(p) === a.reason;
  }),
);
check('data.js peers are the 128 fit protocols', radar.peers.length === 128, `${radar.peers.length} peers`);
check('model beta near locked fit', Math.abs(radar.model.beta[0] - 7.71) < 0.05 && Math.abs(radar.model.beta[1] - 0.48) < 0.02, `beta0=${radar.model.beta[0]} beta1=${radar.model.beta[1]}`);
check('model R2 near 0.24', Math.abs(radar.model.r2 - 0.24) < 0.02, `R2=${radar.model.r2}`);
// Gap A + B invariants: odds informative and used in ranking (fitted mean
// x odds), value model is the ridge (no growth/age), walk-forward miss.
// The informative flag must MATCH the held-out evidence: informative
// exactly when the odds beat the base rate on both CV splits AND on
// walk-forward; otherwise the board falls back to fitted-value-only
// ranking with odds 1.000 (the Option A fallback).
const oddsInformativeEvidence =
  radar.model.odds_held_out.every((h) => h.brier < h.base_brier) &&
  radar.model.odds_walk_forward.brier < radar.model.odds_walk_forward.base_brier;
check(
  'odds_uninformative flag matches held-out evidence',
  radar.model.odds_uninformative === !oddsInformativeEvidence,
  `flag=${radar.model.odds_uninformative} evidence-informative=${oddsInformativeEvidence}`,
);
check(
  'odds informative: beats base rate on both CV held-out splits (or falls back to odds 1.000)',
  radar.model.odds_uninformative
    ? rows.every((r) => r.odds_token === 1)
    : radar.model.odds_held_out.every((h) => h.brier < h.base_brier),
  JSON.stringify(radar.model.odds_held_out),
);
check(
  'odds informative: beats base rate on walk-forward (or falls back to odds 1.000)',
  radar.model.odds_uninformative
    ? rows.every((r) => r.odds_token === 1)
    : radar.model.odds_walk_forward.brier < radar.model.odds_walk_forward.base_brier,
  `${radar.model.odds_walk_forward.brier} vs base ${radar.model.odds_walk_forward.base_brier}`,
);
check(
  'shuffled-growth control does not systematically beat the real odds model (within 0.005)',
  radar.model.odds_control.brier >= radar.model.odds_brier - 0.005,
  `control ${radar.model.odds_control.brier} vs real ${radar.model.odds_brier}`,
);
// Gemini FIX-FIRST fix 1: the odds peer set is dated, launch-eligible
// peers ONLY (ranked ∪ live with listed_at) — never-launch and set-aside
// rows must not be in the fit. Recomputed from the snapshot here.
const expectedOddsPeers = snap.protocols.filter(
  (p) => p.listed_at !== null && ((p.mcap_usd !== null && p.mcap_usd !== 0) || (isPreToken(p) && setAsideReason(p) === null)),
).length;
check(
  'odds peer count is the dated launch-eligible set only (<= ranked + live)',
  radar.model.odds_n_peers === expectedOddsPeers && radar.model.odds_n_peers <= expectedRows + 129,
  `${radar.model.odds_n_peers} peers (expected ${expectedOddsPeers}, cap ${expectedRows + 129})`,
);
check(
  'value walk-forward miss under x5 (was x9.46 with growth+age)',
  radar.model.walk_forward.miss < 5,
  `WF miss x${radar.model.walk_forward.miss}`,
);
check(
  'value term tests: growth and age rejected, size+ridge kept',
  radar.model.term_tests.some((t) => t.term.includes('growth') && t.kept === false) &&
    radar.model.term_tests.some((t) => t.term.includes('ln(age)') && t.kept === false) &&
    radar.model.term_tests.some((t) => t.term.includes('size curve') && t.kept === true),
  JSON.stringify(radar.model.term_tests.map((t) => `${t.term}:${t.kept}`)),
);
check('smearing factor present and > 1 (mean labelling)', typeof radar.model.smearing === 'number' && radar.model.smearing > 1, `smearing=${radar.model.smearing}`);
// Gemini FIX-FIRST fix 2: the board reports MEANS — fitted medians lifted
// by the WINSORIZED smearing factor (exp(residuals) capped at p95), not
// the raw outlier-driven factor. The applied factor must sit strictly
// between 1 and the raw factor, and every row's fitted value must match
// a recomputation from the locked beta + category effect + applied factor.
check(
  'winsorized smearing applied: 1 < applied < raw',
  typeof radar.model.smearing_applied === 'number' &&
    radar.model.smearing_applied > 1 &&
    radar.model.smearing_applied < radar.model.smearing,
  `applied=${radar.model.smearing_applied} raw=${radar.model.smearing} cap=${radar.model.smearing_cap}`,
);
const meanBad = [];
{
  const cats = radar.model.cats;
  const beta = radar.model.beta;
  const applied = radar.model.smearing_applied;
  for (const r of rows.slice(0, 5)) {
    const catIdx = cats.includes(r.category) ? cats.indexOf(r.category) : cats.length - 1;
    const pred = beta[0] + beta[1] * Math.log(r.tvl_usd) + beta[2 + catIdx];
    const recomputed = Math.exp(pred) * applied;
    if (Math.abs(recomputed - r.fitted_value_usd) / r.fitted_value_usd > 0.01) {
      meanBad.push(`${r.slug}: recomputed mean $${Math.round(recomputed)} vs row $${r.fitted_value_usd}`);
    }
  }
}
check('fitted values are means (median x winsorized smearing), first 5 rows', meanBad.length === 0, meanBad.join(' | '));
check(
  'n_fit + n_fit_excluded === live lane',
  radar.model.n_fit + radar.model.n_fit_excluded === radar.live.length,
  `${radar.model.n_fit} + ${radar.model.n_fit_excluded} = ${radar.model.n_fit + radar.model.n_fit_excluded} vs live ${radar.live.length}`,
);
check(
  'fit_excluded names autofinance (mcap -1) as unpriced, not at market value',
  Array.isArray(radar.model.fit_excluded) &&
    radar.model.fit_excluded.some((x) => x.slug === 'autofinance' && x.mcap_usd === -1 && /unpriced/.test(x.reason) && !/market value/.test(x.reason)),
  JSON.stringify(radar.model.fit_excluded),
);
const dashJs = readFileSync(join(outDir, 'dashboard', 'app.js'), 'utf8');
check(
  'dashboard renders non-positive mcap as unpriced (never as a market value)',
  dashJs.includes('unpriced') && !/shown at market value in the Live lane/.test(dashJs),
  'app.js carries unpriced, no "shown at market value"',
);
check('every row has odds in (0, 1] (fitted mean x odds)', rows.every((r) => r.odds_token > 0 && r.odds_token <= 1));
check('every row has a FARM / WATCH / SKIP verdict', rows.every((r) => r.farm_verdict === 'FARM' || r.farm_verdict === 'WATCH' || r.farm_verdict === 'SKIP'));
// Gap C invariant: the board carries real FARM rows (fixed $10,000 ticket,
// 7% drop share, per-chain gas).
const farmCounts = rows.reduce((acc, r) => { acc[r.farm_verdict] = (acc[r.farm_verdict] || 0) + 1; return acc; }, {});
check('board has at least 1 FARM row', (farmCounts.FARM || 0) >= 1, JSON.stringify(farmCounts));
check('farm capital is the fixed $10,000 ticket', radar.model.farm_capital_usd === 10000, `$${radar.model.farm_capital_usd}`);
check('farm drop share is 7%', radar.model.farm_airdrop_pct === 0.07, `${radar.model.farm_airdrop_pct}`);
// Gap D invariant: the held-out evidence table is present on the board.
check(
  'held-out evidence present (value + odds + control)',
  Array.isArray(radar.held_out_evidence?.value) && radar.held_out_evidence.value.length >= 3 &&
    Array.isArray(radar.held_out_evidence?.odds) && radar.held_out_evidence.odds.length >= 3 &&
    typeof radar.held_out_evidence?.control?.brier === 'number',
  `value ${radar.held_out_evidence?.value?.length} odds ${radar.held_out_evidence?.odds?.length}`,
);
// Gap E invariant: coverage groups sum to all 758 protocols.
const cov = radar.coverage;
const covSum =
  cov.ranked + cov.tokened +
  cov.out_by_house_rules.reduce((a, g) => a + g.count, 0) +
  cov.set_aside_other.reduce((a, g) => a + g.count, 0);
check('coverage groups sum to 758', cov.total === 758 && covSum === 758, `total ${cov.total} sum ${covSum}`);
check('coverage ranked + tokened + aside = 758', cov.ranked + cov.tokened + radar.aside.length === 758, `${cov.ranked} + ${cov.tokened} + ${radar.aside.length}`);
// Fix 2 invariant: recompute each row's farm verdict from the snapshot
// protocol, the row's own implied value and age, and compare every field.
const verdictBad = [];
for (const r of rows) {
  const p = snap.protocols.find((q) => q.slug === r.slug);
  if (!p) { verdictBad.push(`${r.slug}: no snapshot protocol`); continue; }
  const v = farmVerdict(p, r.implied_value_usd, r.age_days);
  if (v.verdict !== r.farm_verdict || v.expectedAirdropUsd !== r.farm_expected_airdrop_usd || v.gasUsd !== r.farm_gas_usd || v.oppCostUsd !== r.farm_opp_cost_usd || v.netRoiUsd !== r.farm_net_roi_usd) {
    verdictBad.push(`${r.slug}: recomputed ${v.verdict} net $${v.netRoiUsd} (exp $${v.expectedAirdropUsd}, gas $${v.gasUsd}, opp $${v.oppCostUsd}) vs row ${r.farm_verdict} net $${r.farm_net_roi_usd} (exp $${r.farm_expected_airdrop_usd}, gas $${r.farm_gas_usd}, opp $${r.farm_opp_cost_usd})`);
  }
}
check('farm verdict fields match recomputation on all rows', verdictBad.length === 0, verdictBad.slice(0, 3).join(' | '));
const verdictCounts = rows.reduce((acc, r) => { acc[r.farm_verdict] = (acc[r.farm_verdict] || 0) + 1; return acc; }, {});
check('farm verdicts counted', true, JSON.stringify(verdictCounts));
check('no network address in data.js', !/https?:\/\//.test(dataText));

// dashboard source
const dashFiles = readdirSync(join(outDir, 'dashboard')).filter((f) => !f.startsWith('.'));
let dashBytes = 0;
for (const f of dashFiles) dashBytes += statSync(join(outDir, 'dashboard', f)).size;
check('dashboard source under 65,536 bytes', dashBytes < 65536, `${dashBytes} bytes (${dashFiles.join(', ')})`);
check('dashboard has index.html + css + js', dashFiles.includes('index.html') && dashFiles.some((f) => f.endsWith('.css')) && dashFiles.some((f) => f.endsWith('.js')));
for (const f of dashFiles) {
  const t = readFileSync(join(outDir, 'dashboard', f), 'utf8');
  check(`no network address in dashboard/${f}`, !/https?:\/\//.test(t));
}

// screenshots
const shots = readdirSync(join(outDir, 'screenshots')).filter((f) => !f.startsWith('.')).sort();
check('exactly 3 screenshots', shots.length === 3, shots.join(', '));
for (const f of shots) {
  const buf = readFileSync(join(outDir, 'screenshots', f));
  const png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  check(`${f} is a whole PNG ${w}x${h}`, png && w > 0 && h > 0);
  check(`${f} long side <= 1440, short side >= 800`, long <= 1440 && short >= 800, `${w}x${h}`);
  check(`${f} within 512 KiB cap`, buf.length <= 524288, `${(buf.length / 1024).toFixed(1)} KiB`);
  // The kit's 300-350 KiB target keeps the dossier small; the gate only caps
  // at 512 KiB, and a readable detail view compresses smaller than a dense board.
  check(`${f} in a sensible size band`, buf.length >= 150 * 1024 && buf.length <= 400 * 1024, `${(buf.length / 1024).toFixed(1)} KiB`);
}

// dossier byte-identity
const written = readFileSync(join(outDir, 'dossier.json'));
const rebuilt = buildDossier(outDir, {
  text_max_bytes: 65536,
  screenshots: { max: 4, max_bytes: 524288 },
  dashboard: { max_files: 400, max_bytes: 4194304 },
});
check('dossier.json byte-identical to buildDossier output', Buffer.compare(written, Buffer.from(rebuilt)) === 0, `${written.length} bytes`);

console.log([...oks, ...fails].join('\n'));
console.log(`\n${oks.length} passed, ${fails.length} failed`);
if (fails.length > 0) process.exit(1);
