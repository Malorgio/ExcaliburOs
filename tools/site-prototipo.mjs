#!/usr/bin/env node
// Monta site/proto/: a interface real (src/) com o núcleo simulado de site/proto-base/proto.js,
// para o protótipo navegável da página de distribuição (decisão #201). site/proto/ é gerado e não vai para o git.
//   node tools/site-prototipo.mjs
import { cpSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(RAIZ, 'site', 'proto');
rmSync(destino, { recursive: true, force: true });
cpSync(join(RAIZ, 'src'), destino, { recursive: true, filter: (f) => !f.endsWith(join('js', 'dev', 'selftest.js')) });
cpSync(join(RAIZ, 'site', 'proto-base'), destino, { recursive: true });
const html = join(destino, 'index.html');
const texto = readFileSync(html, 'utf8');
if (!texto.includes('src="proto.js"')) writeFileSync(html, texto.replace('<head>', '<head>\n<script src="proto.js"></script>'));
console.log(`protótipo montado em site/proto/${existsSync(join(destino, 'proto.js')) ? '' : ' (sem proto.js!)'}`);
