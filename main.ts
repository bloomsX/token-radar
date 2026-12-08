// Token radar entrypoint: read the sealed snapshot, fit the models, rank
// every pre-token protocol, and write /output (board.json, data.js,
// dashboard/, screenshots/, dossier.json). Standard library only; runs
// twice with byte-identical output (fixed seeds, no clocks, no randomness).
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board refused: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dash = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length !== 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images: hand in exactly 3\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: bad image name\n`);
    process.exit(1);
  }
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

const m = radar.model;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlist, ${board.length} ranked rows, ${radar.live_size} live, ${radar.aside_size} set aside\n` +
    `token radar: value ln(mcap) = ${m.beta.map((b) => b.toFixed(3)).join(' ')}  R2=${m.r2} rmse=${m.rmse} (n=${m.n_trimmed} of ${m.n_fit} fit, trimmed: ${m.trimmed.join(', ')})\n` +
    `token radar: held-out value R2 ${m.held_out.map((h) => `${h.seed}:${h.r2}`).join(' ')} rmse ${m.held_out.map((h) => `${h.seed}:${h.rmse}`).join(' ')} miss ${m.held_out.map((h) => `${h.seed}:x${h.miss}`).join(' ')} walk-forward miss x${m.walk_forward.miss}\n` +
    `token radar: odds brier=${m.odds_brier} base=${m.odds_base_brier} auc=${m.odds_auc} held-out ${m.odds_held_out.map((h) => `${h.seed}:${h.brier} vs base ${h.base_brier} auc ${h.auc}`).join(' ')} walk-forward ${m.odds_walk_forward.brier} vs base ${m.odds_walk_forward.base_brier} auc ${m.odds_walk_forward.auc} control ${m.odds_control.brier} pre-median=${m.pre_token_median_odds} peers=${m.odds_n_peers}\n` +
    `token radar: farm ${board.filter((r) => r.farm_verdict === 'FARM').length} FARM / ${board.filter((r) => r.farm_verdict === 'WATCH').length} WATCH / ${board.filter((r) => r.farm_verdict === 'SKIP').length} SKIP ($10,000 ticket, ${m.farm_airdrop_pct * 100}% pool) · total implied $${(board.reduce((a, r) => a + r.implied_value_usd, 0) / 1e9).toFixed(2)}B\n` +
    `token radar: wrote board.json, data.js, dashboard (${dash.length} files), screenshots (${shots.length}), dossier.json\n`,
);
