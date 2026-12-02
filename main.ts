// Token Launch Radar entrypoint (Node 22, standard library only, erasable TypeScript).
//
// Reads the sealed DefiLlama snapshot from /input/snapshot.json (or --input <file|dir>),
// runs the Empirical Bayes valuation & farm-plan engine in lib/model.ts, writes /output/board.json
// and /output/data.js, copies dashboard/ and screenshots/ into /output, and writes /output/dossier.json
// with the vendored buildDossier library.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

/** Deterministically copies regular files from `from` to `to` in sorted path order, skipping dotfiles. */
function copyDirFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((n) => !n.startsWith('.')).sort();
  const copied: string[] = [];
  for (const name of names) {
    const src = join(from, name);
    const dst = join(to, name);
    const st = statSync(src);
    if (st.isFile()) {
      copyFileSync(src, dst);
      copied.push(name);
    } else if (st.isDirectory()) {
      const sub = copyDirFiles(src, dst);
      for (const s of sub) copied.push(`${name}/${s}`);
    }
  }
  return copied;
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|dir> or mount /input\n`);
  process.exit(2);
}

const outDir = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);

const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board validation failed: ${issue}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

const dashFiles = copyDirFiles(join(here, 'dashboard'), join(outDir, 'dashboard'));
const shotFiles = copyDirFiles(join(here, 'screenshots'), join(outDir, 'screenshots'));

if (shotFiles.length < 3 || shotFiles.length > 4) {
  process.stderr.write(`token radar: screenshots/ has ${shotFiles.length} image(s); 3 to 4 required\n`);
  process.exit(1);
}
for (const name of shotFiles) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: invalid screenshot name screenshots/${name}\n`);
    process.exit(1);
  }
}

const dossier = buildDossier(outDir, {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: DASHBOARD_CAPS,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

process.stdout.write(
  `token radar (${radar.model_version}): ${snapshot.protocols.length} protocols scanned, ${radar.watchlist_size}/${radar.watchlist_size} watchlist covered, ` +
    `${board.length} pre-token rows (${radar.early_size} early discovery), ${radar.quarantined_count} quarantined noise, ${radar.benchmarks.live_comp_count} live DeFi comps\n` +
    `token radar: wrote board.json, data.js, dashboard/ (${dashFiles.length} files), screenshots/ (${shotFiles.length} images), dossier.json (${dossier.length} bytes)\n`,
);
