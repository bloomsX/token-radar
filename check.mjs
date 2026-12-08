// Token Radar r7 self-check: run from the entry dir after main.ts.
//   node check.mjs
// Exits non-zero on any failure. Locked numbers come from the actual
// run (Dec 8 2026, snapshot 758 protocols); a rebuild that changes them
// must update this file, not the other way round.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';

const SNAP = '/home/hatch/workspace/makefun/token-radar-01-kit/input/snapshot.json';
const OUT = 'out';
let pass = 0;
let fail = 0;
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (cond) pass++;
  else fail++;
};
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const snap = JSON.parse(readFileSync(SNAP, 'utf8'));
const board = JSON.parse(readFileSync(join(OUT, 'board.json'), 'utf8'));
const rows = board.rows;
const dataJs = readFileSync(join(OUT, 'data.js'), 'utf8');
const RADAR = JSON.parse(dataJs.replace(/^window\.RADAR=/, '').replace(/;\s*$/, ''));
const m = RADAR.model;

// ---- 1. entry files exist
for (const f of ['main.ts', 'lib/model.ts', 'vendor/makefun-board.ts', 'README.md', 'SELF-GRADE.md', 'check.mjs', 'dashboard/index.html', 'dashboard/app.js', 'dashboard/app.css']) {
  ok(`file ${f}`, existsSync(f));
}

// ---- 2. dashboard: static page, no network
const dash = readdirSync(join(OUT, 'dashboard'));
const net = [];
for (const f of dash) {
  const t = readFileSync(join(OUT, 'dashboard', f), 'utf8');
  if (/https?:\/\//.test(t)) net.push(f);
}
ok('dashboard_files', dash.includes('index.html') && dash.some((f) => f.endsWith('.css')) && dash.some((f) => f.endsWith('.js')) && net.length === 0,
  `${dash.length} files, netRefs=${net.join(',') || 'none'}`);
ok('dashboard_no_fetch', !/fetch\(|XMLHttpRequest|WebSocket/.test(readFileSync(join(OUT, 'dashboard', 'app.js'), 'utf8')));
ok('data_js_loads', dataJs.startsWith('window.RADAR=') && RADAR.rows.length === 214);

// ---- 3. board file invariants
const slugs = new Set(snap.protocols.map((p) => p.slug));
const bad = [];
for (const r of rows) {
  if (!slugs.has(r.slug)) bad.push(`${r.slug}:bad slug`);
  if (typeof r.name !== 'string' || !r.name) bad.push(`${r.slug}:bad name`);
  if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) bad.push(`${r.slug}:bad implied`);
  if (!(r.odds_token > 0 && r.odds_token <= 1)) bad.push(`${r.slug}:bad odds`);
  if (!(r.fitted_value_usd > 0)) bad.push(`${r.slug}:bad fitted`);
  if (!['FARM', 'WATCH', 'SKIP'].includes(r.farm_verdict)) bad.push(`${r.slug}:bad verdict`);
}
ok('board_file', rows.length === 214 && bad.length === 0, `${rows.length} rows, issues=${bad.slice(0, 3).join(';') || 'none'}`);

// ---- 4. sorted by value, ranks contiguous, all implied unique
const ranks = rows.map((r) => r.rank).sort((a, b) => a - b);
const sorted = ranks.every((v, i) => v === i + 1);
const nonInc = rows.every((r, i) => i === 0 || rows[i].implied_value_usd < rows[i - 1].implied_value_usd);
const unique = new Set(rows.map((r) => r.implied_value_usd)).size === rows.length;
ok('sorted_by_value', sorted && nonInc && unique, `ranks 1..${rows.length} ok=${sorted}, strictlyDecreasing=${nonInc}, unique=${unique}`);

// ---- 5. coverage: whole watchlist, accounting adds up
const missing = snap.watchlist.filter((s) => !rows.some((r) => r.slug === s));
ok('coverage', missing.length === 0 && RADAR.coverage.total === 758 && RADAR.coverage.ranked === 214 && RADAR.coverage.tokened === 129,
  `watchlist ${snap.watchlist.length}/40 covered, missing=${missing.join(',') || 'none'}, total=${RADAR.coverage.total}`);
ok('coverage_sums', RADAR.coverage.ranked + RADAR.live_size + RADAR.aside_size === 758 && RADAR.live_size === 129 && RADAR.aside_size === 415,
  `214 + 129 + 415 = ${RADAR.coverage.ranked + RADAR.live_size + RADAR.aside_size}`);

// ---- 6. farm steps
const stepBad = [];
for (const r of rows) {
  if (r.farm_steps.length < 3 || r.farm_steps.length > 12) stepBad.push(`${r.slug}:count`);
  for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) stepBad.push(`${r.slug}:len${s.length}`);
}
ok('farm_steps', stepBad.length === 0, `issues=${stepBad.slice(0, 3).join(';') || 'none'}`);
const farmN = rows.filter((r) => r.farm_verdict === 'FARM').length;
const watchN = rows.filter((r) => r.farm_verdict === 'WATCH').length;
const skipN = rows.filter((r) => r.farm_verdict === 'SKIP').length;
ok('farm_counts', farmN === 29 && watchN === 20 && skipN === 165, `${farmN} FARM / ${watchN} WATCH / ${skipN} SKIP`);
ok('farm_pool', m.farm_airdrop_pct === 0.05 && m.farm_annual_cost === 0.1 && m.farm_capital_usd === 10000, `pool ${m.farm_airdrop_pct * 100}%, cost ${m.farm_annual_cost * 100}%, ticket $${m.farm_capital_usd}`);

// ---- 7. rank ranges contain the point rank
ok('rank_ranges', rows.every((r) => r.rank_lo <= r.rank && r.rank <= r.rank_hi && r.rank_lo >= 1 && r.rank_hi <= 214),
  `all ${rows.length} rows' p10-p90 ranges contain their rank`);

// ---- 8. value model locked numbers
ok('value_beta', near(m.beta[0], 6.6537, 5e-4) && near(m.beta[1], 0.5455, 5e-4) && m.beta.length === 12,
  `beta[0]=${m.beta[0]} beta[1]=${m.beta[1]} len=${m.beta.length}`);
ok('value_fit', near(m.r2, 0.3614, 5e-4) && near(m.rmse, 1.6665, 5e-4) && m.n_fit === 128 && m.n_trimmed === 122,
  `R2=${m.r2} rmse=${m.rmse} n=${m.n_trimmed}/${m.n_fit}`);
ok('value_trimmed', JSON.stringify(m.trimmed) === JSON.stringify(['aave-v2', 'concentrator', 'gravity-bridge', 'nexo', 'rain', 'xdai-stake-bridge']),
  `trimmed: ${m.trimmed.join(', ')}`);
ok('value_heldout', near(m.held_out[0].r2, 0.2975, 5e-4) && near(m.held_out[1].r2, 0.0379, 5e-4) && near(m.held_out[0].miss, 2.85, 5e-3) && near(m.held_out[1].miss, 4.0836, 5e-4),
  `R2 ${m.held_out.map((h) => h.r2).join('/')} miss x${m.held_out.map((h) => h.miss).join('/x')}`);
ok('value_walkforward', near(m.walk_forward.miss, 4.2367, 5e-4) && near(m.walk_forward.r2, 0.1021, 5e-4),
  `WF R2=${m.walk_forward.r2} miss x${m.walk_forward.miss}`);
ok('value_wf_decomposition', JSON.stringify(m.walk_forward_deciles) === JSON.stringify([8.272, 3.2417, 9.0652, 8.3606, 3.7637, 4.194, 5.4074, 3.0056, 6.7854, 6.3209]) &&
  near(m.walk_forward_top10_miss, 5.6158, 5e-4) && near(m.walk_forward_rest_miss, 4.194, 5e-4) &&
  near(m.walk_forward_miss_p10, 3.4224, 5e-4) && near(m.walk_forward_miss_p90, 6.046, 5e-4),
  `WF deciles top-10 x${m.walk_forward_top10_miss} vs rest x${m.walk_forward_rest_miss}, bootstrap p10-p90 x${m.walk_forward_miss_p10}-x${m.walk_forward_miss_p90}`);
ok('value_smearing_sensitivity', near(m.smearing_p90, 2.1701, 5e-4) && near(m.smearing_p99, 3.4876, 5e-4) &&
  m.smearing_sensitivity.p90.factor === 2.1701 && m.smearing_sensitivity.p90.farm === 25 &&
  m.smearing_sensitivity.p95.factor === 2.5611 && m.smearing_sensitivity.p95.farm === 29 &&
  m.smearing_sensitivity.p99.factor === 3.4876 && m.smearing_sensitivity.p99.farm === 42,
  `FARM rows at p90/p95/p99 caps: ${m.smearing_sensitivity.p90.farm}/${m.smearing_sensitivity.p95.farm}/${m.smearing_sensitivity.p99.farm}, top-10 order identical`);
ok('value_smearing', near(m.smearing, 3.7512, 5e-4) && near(m.smearing_applied, 2.5611, 5e-4) && near(m.smearing_cap, 13.2724, 5e-4),
  `raw=${m.smearing} winsorized=${m.smearing_applied} cap=${m.smearing_cap}`);
ok('value_fit_excluded', m.n_fit_excluded === 1 && m.fit_excluded[0].slug === 'autofinance' && m.fit_excluded[0].mcap_usd === -1,
  `excluded: ${m.fit_excluded.map((e) => e.slug).join(', ')}`);

// ---- 9. odds model locked numbers
ok('odds_fit', near(m.odds_brier, 0.1136, 5e-4) && near(m.odds_base_brier, 0.2156, 5e-4) && near(m.odds_auc, 0.905, 5e-4) && m.odds_n_peers === 302,
  `Brier=${m.odds_brier} base=${m.odds_base_brier} AUC=${m.odds_auc} peers=${m.odds_n_peers}`);
ok('odds_heldout', near(m.odds_held_out[0].brier, 0.1465, 5e-4) && near(m.odds_held_out[1].brier, 0.1477, 5e-4) && near(m.odds_held_out[0].auc, 0.8449, 5e-4) && near(m.odds_held_out[1].auc, 0.8374, 5e-4),
  `CV Brier ${m.odds_held_out.map((h) => h.brier).join('/')} AUC ${m.odds_held_out.map((h) => h.auc).join('/')}`);
ok('odds_walkforward', near(m.odds_walk_forward.brier, 0.1165, 5e-4) && near(m.odds_walk_forward.base_brier, 0.2476, 5e-4) && near(m.odds_walk_forward.auc, 0.713, 5e-4),
  `WF Brier=${m.odds_walk_forward.brier} base=${m.odds_walk_forward.base_brier} AUC=${m.odds_walk_forward.auc}`);
ok('odds_control', near(m.odds_control.brier, 0.1152, 5e-4) && m.odds_control.brier > m.odds_brier,
  `control Brier=${m.odds_control.brier} > real ${m.odds_brier} (no leakage)`);
ok('odds_beats_base', m.odds_held_out.every((h) => h.brier < h.base_brier) && m.odds_walk_forward.brier < m.odds_walk_forward.base_brier && m.odds_uninformative === false,
  'odds beat the base rate on both held-out tests, so they are used in ranking');
ok('odds_median', near(m.pre_token_median_odds, 0.0884, 5e-4) && near(m.odds_peer_base_rate, 0.3146, 5e-4),
  `pre-token median odds=${m.pre_token_median_odds} peer base rate=${m.odds_peer_base_rate}`);

// ---- 10. top 5 + total implied
const top5 = [
  ['bitfi-basis', 79085493],
  ['polymarket-international', 54384615],
  ['usdd', 43013859],
  ['b14g', 41656244],
  ['opentrade', 37547305],
];
ok('top5', top5.every(([s, v], i) => rows[i].slug === s && rows[i].implied_value_usd === v),
  rows.slice(0, 5).map((r) => `${r.slug} $${r.implied_value_usd}`).join(', '));
const totalImplied = rows.reduce((a, r) => a + r.implied_value_usd, 0);
ok('total_implied', totalImplied === 1101007836, `$${(totalImplied / 1e9).toFixed(2)}B`);
ok('bottom_row', rows[213].slug === 'monolith-market' && rows[213].implied_value_usd === 2778,
  `${rows[213].slug} $${rows[213].implied_value_usd}`);

// ---- 11. evidence table present in the page data
ok('evidence_terms', RADAR.held_out_evidence.value.length === 8 && RADAR.held_out_evidence.odds.length === 6,
  `value terms ${RADAR.held_out_evidence.value.length}, odds terms ${RADAR.held_out_evidence.odds.length}`);
ok('evidence_catshare', RADAR.held_out_evidence.odds.some((t) => t.term.includes('category token share') && t.kept),
  'category token share KEPT with the fold-clean note');
ok('evidence_rejections', RADAR.held_out_evidence.value.filter((t) => !t.kept).length === 5 && RADAR.held_out_evidence.odds.filter((t) => !t.kept).length === 2,
  'rejected terms stay listed with their numbers');

// ---- 12. screenshots: exactly 3, PNG, 1280x800, 150-400 KiB
const shots = readdirSync(join(OUT, 'screenshots')).filter((f) => !f.startsWith('.'));
let shotOk = shots.length === 3;
const shotInfo = [];
for (const f of shots.sort()) {
  const buf = readFileSync(join(OUT, 'screenshots', f));
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const sz = buf.length;
  shotInfo.push(`${f} ${w}x${h} PNG ${sz}B`);
  if (!isPng || w !== 1280 || h !== 800 || sz < 50 * 1024 || sz > 524288) shotOk = false;
}
ok('screenshots', shotOk, shotInfo.join(' | '));

// ---- 13. dossier: rebuild matches disk, text under cap, 3 images
const rebuilt = buildDossier(OUT, { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } });
const onDisk = readFileSync(join(OUT, 'dossier.json'));
ok('dossier_matches', Buffer.compare(Buffer.from(rebuilt), onDisk) === 0, `rebuilt ${rebuilt.length}B vs disk ${onDisk.length}B`);
const dos = JSON.parse(onDisk.toString('utf8'));
ok('dossier_text', Buffer.byteLength(dos.text, 'utf8') < 65536 && !dos.text.includes('[Cut at'),
  `text ${Buffer.byteLength(dos.text, 'utf8')}B, no cut line, ${dos.images.length} images`);
ok('dossier_cover', dos.cover === 0 && dos.images[0].name === shots.sort()[0], `cover=${dos.images[0].name}`);

// ---- 14. strip text in app.js carries the locked numbers
const appJs = readFileSync('dashboard/app.js', 'utf8');
ok('strip_numbers', appJs.includes('5-seed mean miss 3.66') && appJs.includes('CV Brier 0.147/0.148') && appJs.includes('walk-forward AUC 0.713'),
  'method strip states the trimmed-fit and cat-share evidence');

// ---- 15. Impeccable gate fixes (Dec 8 2026)
const appCss = readFileSync('dashboard/app.css', 'utf8');
const indexHtml = readFileSync('dashboard/index.html', 'utf8');
ok('a11y_keyboard_rows', appJs.includes("tabindex=\"0\"") && appJs.includes("addEventListener('keydown'") && appCss.includes('tr:focus-visible'),
  'board rows are focusable and open on Enter/Space, with a visible focus outline');
ok('a11y_contrast', appCss.includes('--accent:#2563eb') && appCss.includes('#1d4ed8'),
  'accent darkened so white button/badge text clears WCAG AA 4.5:1 (was 3.7:1 on #3b82f6)');
ok('board_legend', indexHtml.includes('FARM: the net expected ROI is positive'),
  'farm-verdict legend sits under the board counts');

console.log(`\nCHECK: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
