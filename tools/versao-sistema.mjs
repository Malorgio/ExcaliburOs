#!/usr/bin/env node
// Versão do sistema inteiro (decisão #208): o número do instalador, do shell e dos pacotes Rust andam juntos.
//
//   node tools/versao-sistema.mjs <patch|minor|major|X.Y.Z> "nota"   sobe a versão em todos os lugares, escreve
//                                                                     docs/VERSOES.md, faz o commit e cria a tag vX.Y.Z
//   node tools/versao-sistema.mjs verificar vX.Y.Z                    falha se algum lugar não estiver nessa versão
//   node tools/versao-sistema.mjs notas vX.Y.Z                        imprime a nota dessa versão (para a Release)
//
// Os apps têm versões próprias (tools/apps-catalogo.mjs versao); esta é a do instalador. Sem dependências: só node.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { subir } from './apps-catalogo.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^\d+\.\d+\.\d+$/;

/* ---------- funções puras ---------- */

/** "v0.1.2" ou "0.1.2" → "0.1.2"; null se não for uma versão. */
export function daTag(tag) {
  const v = String(tag || '').trim().replace(/^v/, '');
  return SEMVER.test(v) ? v : null;
}

/** Próxima versão: nível (patch/minor/major) ou um número explícito, que precisa ser maior que o atual. */
export function proxima(atual, pedido) {
  if (SEMVER.test(pedido)) {
    const [a, b] = [atual, pedido].map((v) => v.split('.').map(Number));
    const maior = a[0] !== b[0] ? b[0] > a[0] : a[1] !== b[1] ? b[1] > a[1] : b[2] > a[2];
    if (!maior) throw new Error(`${pedido} não é maior que a versão atual ${atual}`);
    return pedido;
  }
  return subir(atual, pedido);
}

/** Troca a versão do pacote no Cargo.toml (a primeira linha `version = "..."` da seção [package]). */
export function cargoToml(texto, v) {
  const i = texto.indexOf('[package]');
  if (i < 0) throw new Error('Cargo.toml sem [package]');
  const fim = texto.indexOf('\n[', i + 1);
  const sec = texto.slice(i, fim < 0 ? undefined : fim);
  if (!/^version\s*=\s*"[^"]*"/m.test(sec)) throw new Error('Cargo.toml sem version em [package]');
  return texto.slice(0, i) + sec.replace(/^version\s*=\s*"[^"]*"/m, `version = "${v}"`) + (fim < 0 ? '' : texto.slice(fim));
}

/** Troca a versão dos pacotes `nomes` num Cargo.lock, sem tocar nas dependências. */
export function cargoLock(texto, nomes, v) {
  return texto.replace(/^name = "([^"]+)"\nversion = "[^"]*"/gm, (m, nome) => (nomes.includes(nome) ? `name = "${nome}"\nversion = "${v}"` : m));
}

/** Versão do tauri.conf.json e troca preservando a formatação do arquivo. */
export const lerTauri = (texto) => JSON.parse(texto).version;
export const tauriConf = (texto, v) => texto.replace(/("version"\s*:\s*)"[^"]*"/, `$1"${v}"`);

/** Insere a entrada da versão no topo de docs/VERSOES.md (logo depois do título). */
export function versoesMd(texto, v, data, nota) {
  const entrada = `## ${v} · ${data}\n\n- ${nota}\n\n`;
  if (!texto) return `# Versões do Excalibur OS\n\nUma entrada por instalador publicado, a mais nova no topo. Gerado por \`tools/versao-sistema.mjs\`.\n\n${entrada}`;
  const i = texto.indexOf('\n## ');
  return i < 0 ? texto.trimEnd() + '\n\n' + entrada : texto.slice(0, i + 1) + entrada + texto.slice(i + 1);
}

/** Texto da entrada de uma versão em docs/VERSOES.md, ou null. */
export function notaDe(texto, v) {
  const m = new RegExp(`^## ${v.replace(/\./g, '\\.')} · [^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(texto || '');
  return m ? m[1].trim() : null;
}

/* ---------- disco ---------- */

const ARQ = {
  tauri: 'src-tauri/tauri.conf.json',
  cargos: ['src-tauri/Cargo.toml', 'motor-escritorio/Cargo.toml'],
  locks: ['src-tauri/Cargo.lock', 'motor-escritorio/Cargo.lock'],
  shell: 'shell/shell.json',
  versoes: 'docs/VERSOES.md',
};
const PACOTES = ['excalibur', 'excalibur-escritorio'];
const ler = (p) => readFileSync(join(RAIZ, p), 'utf8');
const gravar = (p, t) => writeFileSync(join(RAIZ, p), t);
const git = (...a) => execFileSync('git', a, { cwd: RAIZ, encoding: 'utf8' }).trim();
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Versão encontrada em cada lugar: { arquivo: versão }. */
function versoesAtuais() {
  const out = { [ARQ.tauri]: lerTauri(ler(ARQ.tauri)) };
  for (const c of ARQ.cargos) if (existsSync(join(RAIZ, c))) out[c] = /^\[package\][\s\S]*?^version\s*=\s*"([^"]*)"/m.exec(ler(c))?.[1];
  for (const l of ARQ.locks) {
    if (!existsSync(join(RAIZ, l))) continue;
    for (const [, nome, v] of ler(l).matchAll(/^name = "([^"]+)"\nversion = "([^"]*)"/gm)) if (PACOTES.includes(nome)) out[`${l} (${nome})`] = v;
  }
  if (existsSync(join(RAIZ, ARQ.shell))) out[ARQ.shell] = JSON.parse(ler(ARQ.shell)).versao;
  return out;
}

function lancar(pedido, nota) {
  if (!pedido || !nota) throw new Error('uso: versao-sistema.mjs <patch|minor|major|X.Y.Z> "nota"');
  if (git('status', '--porcelain')) throw new Error('há mudanças sem commit: faça o commit (ou guarde) antes de lançar uma versão');
  const atual = lerTauri(ler(ARQ.tauri));
  const nova = proxima(atual, pedido);
  const tag = `v${nova}`;
  if (git('tag', '-l', tag)) throw new Error(`a tag ${tag} já existe`);
  gravar(ARQ.tauri, tauriConf(ler(ARQ.tauri), nova));
  for (const c of ARQ.cargos) if (existsSync(join(RAIZ, c))) gravar(c, cargoToml(ler(c), nova));
  for (const l of ARQ.locks) if (existsSync(join(RAIZ, l))) gravar(l, cargoLock(ler(l), PACOTES, nova));
  if (existsSync(join(RAIZ, ARQ.shell))) { const s = JSON.parse(ler(ARQ.shell)); s.versao = nova; gravar(ARQ.shell, JSON.stringify(s, null, 2) + '\n'); }
  gravar(ARQ.versoes, versoesMd(existsSync(join(RAIZ, ARQ.versoes)) ? ler(ARQ.versoes) : '', nova, hoje(), nota));
  const divergentes = Object.entries(versoesAtuais()).filter(([, v]) => v !== nova);
  if (divergentes.length) throw new Error(`não consegui atualizar: ${divergentes.map(([a, v]) => `${a}=${v}`).join(', ')}`);
  git('add', ARQ.tauri, ARQ.versoes, ...[...ARQ.cargos, ...ARQ.locks, ARQ.shell].filter((p) => existsSync(join(RAIZ, p))));
  git('commit', '-m', `Excalibur OS ${nova}: ${nota}`);
  git('tag', '-a', tag, '-m', `Excalibur OS ${nova}: ${nota}`);
  console.log(`${atual} → ${nova}. Para gerar os instaladores: git push origin HEAD ${tag}`);
}

function verificar(tag) {
  const v = daTag(tag);
  if (!v) throw new Error(`tag inválida: "${tag}" (use vX.Y.Z)`);
  const erradas = Object.entries(versoesAtuais()).filter(([, x]) => x !== v);
  if (erradas.length) throw new Error(`a tag ${tag} não bate com: ${erradas.map(([a, x]) => `${a} está em ${x}`).join('; ')}. Use tools/versao-sistema.mjs para lançar.`);
  console.log(`ok: tudo em ${v}.`);
}

function notas(tag) {
  const v = daTag(tag);
  const n = v && existsSync(join(RAIZ, ARQ.versoes)) ? notaDe(ler(ARQ.versoes), v) : null;
  if (n) console.log(n);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === 'verificar') verificar(args[0]);
    else if (cmd === 'notas') notas(args[0]);
    else if (cmd) lancar(cmd, args.join(' '));
    else { console.log('uso: node tools/versao-sistema.mjs <patch|minor|major|X.Y.Z> "nota" | verificar vX.Y.Z | notas vX.Y.Z'); }
  } catch (e) { console.error(e.message); process.exit(1); }
}
