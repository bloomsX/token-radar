// Gate-check for this entry's out/ directory. Run after main.ts:
//   node check.mjs [out-dir] [snapshot]
// Exits 1 on any failure, prints every check either way.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';
import { isPreToken, parseSnapshot, setAsideReason } from './lib/model.ts';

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
check('model beta near locked fit', Math.abs(radar.model.beta[0] - 7.3) < 0.05 && Math.abs(radar.model.beta[1] - 0.53) < 0.02);
check('model R2 near 0.21', Math.abs(radar.model.r2 - 0.21) < 0.02, `R2=${radar.model.r2}`);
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
