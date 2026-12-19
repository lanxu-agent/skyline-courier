// Skyline Courier — entry packager.
// Copies the static game and its screenshots into the output directory and
// writes dossier.json (the make.fun game dossier) beside them.
// Run:  node main.ts            (output defaults to /output)
//       MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// Caps for this competition's dossier, as published with the entry format.
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
};

function copyTree(name: string): void {
  const src = join(here, name);
  if (!existsSync(src)) throw new Error(`missing ${name}/ next to main.ts`);
  cpSync(src, join(outDir, name), { recursive: true });
  console.log(`copied ${name}/ -> ${join(outDir, name)}`);
}

mkdirSync(outDir, { recursive: true });
copyTree('game');
copyTree('screenshots');

const dossier = buildDossier(here, CAPS);
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log(`wrote dossier.json (${dossier.length} bytes)`);
console.log('Skyline Courier packaged. Open game/index.html to fly.');
