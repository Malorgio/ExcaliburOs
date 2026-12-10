// Gestor de USB — regras puras (sem DOM), testadas em tests/js/usb-core.test.mjs.

/** 31,9 GB (base 1000, como os fabricantes e o Finder). */
export function tamanho(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  const u = [['TB', 1e12], ['GB', 1e9], ['MB', 1e6], ['KB', 1e3]].find(([, v]) => b >= v);
  if (!u) return `${b} B`;
  const v = b / u[1];
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u[0]}`;
}

export const TIPOS = { armazenamento: 'Armazenamento', hub: 'Hub', entrada: 'Teclado, mouse ou controle', audio: 'Áudio', camera: 'Câmera', rede: 'Rede', outro: 'Outro' };

/** Nome para mostrar de um aparelho. */
export const nomeAparelho = (a) => a.nome || (a.fabricante ? `Aparelho ${a.fabricante}` : `Aparelho ${a.vid}:${a.pid}`);

/** Uso do disco em 0–1 a partir dos volumes (null se o sistema não informou o espaço livre). */
export function uso(d) {
  const vs = (d.volumes || []).filter((v) => v.livre != null && v.tamanho > 0);
  if (!vs.length) return null;
  const total = vs.reduce((s, v) => s + v.tamanho, 0), livre = vs.reduce((s, v) => s + v.livre, 0);
  return Math.min(1, Math.max(0, 1 - livre / total));
}

/** O que a pessoa precisa digitar para confirmar formatar ou apagar (o mesmo que o Rust confere). */
export const rotuloConfirmacao = (d) => (d.volumes || []).map((v) => (v.nome || '').trim()).find(Boolean) || d.id;

/** Limite e ajuste do nome novo, por sistema de arquivos (espelha usb::rotulo_novo para avisar antes). */
export function rotuloNovo(fs, rotulo) {
  let r = String(rotulo || '').trim().replace(/[\u0000-\u001f/\\:*?"<>|]/g, '');
  const max = { fat32: 11, exfat: 15, ntfs: 32, ext4: 16, apfs: 64, hfs: 64 }[fs];
  if (!max) return { erro: 'Sistema de arquivos desconhecido.' };
  if (fs === 'fat32') { r = r.toUpperCase(); if (!/^[A-Z0-9 _-]*$/.test(r)) return { erro: 'No FAT32 o nome só pode ter letras sem acento, números, espaço, - e _.' }; }
  if (!r) return { erro: 'Dê um nome à unidade.' };
  if ([...r].length > max) return { erro: `No máximo ${max} caracteres.` };
  return { rotulo: r };
}

/** Para que serve cada sistema de arquivos (ajuda na escolha). */
export const DICA_FS = {
  exfat: 'Funciona no Mac, no Windows, no Linux, em TVs e câmeras. Arquivos de qualquer tamanho.',
  fat32: 'O mais compatível (som de carro, aparelhos antigos), mas cada arquivo tem no máximo 4 GB.',
  ntfs: 'Padrão do Windows. O Mac só lê.',
  ext4: 'Padrão do Linux. Mac e Windows não leem sem programas extras.',
  apfs: 'Só para Mac (macOS 10.13 ou mais novo).',
  hfs: 'Mac OS Expandido: Macs antigos e Time Machine antigo.',
};

const ROT = { voce: 'Você', nova: 'Nova', sistema: 'Sistema' };
const csvCampo = (v) => { const s = String(v ?? ''); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const dataHora = (at) => new Date(at * 1000).toLocaleString('pt-BR');

/** Histórico → CSV (separador ;, que o Excel em português abre direto). Linhas: [at, ator, tipo, chave, nome, detalhe]. */
export function csv(linhas) {
  const cab = ['Quando', 'Quem', 'Evento', 'Aparelho (VID:PID:série)', 'Nome', 'Detalhe'];
  return '﻿' + [cab, ...linhas.map(([at, a, t, k, n, d]) => [dataHora(at), ROT[a] || a, t, k, n, d])].map((l) => l.map(csvCampo).join(';')).join('\r\n') + '\r\n';
}

const mdCampo = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

const naoHomologado = (l) => l[2] === 'conectado' && String(l[5]).includes('não homologado');

/** Contagens do período (mesmas do relatório e da Nova). Linhas: [at, ator, tipo, chave, nome, detalhe]. */
export function resumo(linhas) {
  const conta = (t) => linhas.filter((l) => l[2] === t).length;
  return { conexoes: conta('conectado'), naoHomologados: linhas.filter(naoHomologado).length, ejetadosAuto: conta('ejetado automaticamente'),
    formatacoes: conta('formatado'), apagamentos: conta('apagado'), falhas: linhas.filter((l) => /falha/.test(`${l[2]} ${l[5]}`)).length };
}

/** Aparelhos fora da lista que apareceram no período, agrupados: [{ chave, nome, vezes, ultima, ejetado }], o mais recente primeiro. */
export function alertas(linhas) {
  const m = new Map();
  for (const l of linhas) {
    const [at, , tipo, chave, nome] = l;
    if (!chave || !(naoHomologado(l) || tipo === 'ejetado automaticamente')) continue;
    const a = m.get(chave) || { chave, nome: nome || '', vezes: 0, ultima: 0, ejetado: false };
    if (naoHomologado(l)) a.vezes++;
    if (tipo === 'ejetado automaticamente') a.ejetado = true;
    if (at > a.ultima) a.ultima = at;
    if (!a.nome && nome) a.nome = nome;
    m.set(chave, a);
  }
  return [...m.values()].sort((a, b) => b.ultima - a.ultima);
}

/** Relatório em Markdown (vira PDF pelo exportMarkdown): resumo, homologados e histórico do período. */
export function relatorio({ linhas, homologados, inventario, titulo = 'Relatório de USB' }) {
  const r = resumo(linhas);
  const out = [`# ${titulo}`, '', `Gerado em ${new Date().toLocaleString('pt-BR')}.`, '', '## Resumo', '',
    `- Conexões: ${r.conexoes}`, `- Não homologados conectados: ${r.naoHomologados}`,
    `- Ejetados automaticamente: ${r.ejetadosAuto}`, `- Formatações: ${r.formatacoes}`, `- Apagamentos: ${r.apagamentos}`, ''];
  if (inventario) {
    out.push('## Conectado agora', '', '| Aparelho | VID:PID | Série | Homologado |', '|---|---|---|---|',
      ...(inventario.aparelhos.length ? inventario.aparelhos.map((a) => `| ${mdCampo(nomeAparelho(a))} | ${a.vid}:${a.pid} | ${mdCampo(a.serie || '—')} | ${a.homologado ? 'sim' : 'não'} |`) : ['| nenhum | | | |']), '');
  }
  out.push('## Homologados', '', '| Aparelho | Chave |', '|---|---|',
    ...(homologados.length ? homologados.map(([k, n]) => `| ${mdCampo(n || '—')} | ${mdCampo(k)} |`) : ['| nenhum | |']), '',
    '## Histórico', '', '| Quando | Quem | Evento | Aparelho | Detalhe |', '|---|---|---|---|---|',
    ...(linhas.length ? linhas.map(([at, a, t, k, n, d]) => `| ${dataHora(at)} | ${ROT[a] || a} | ${mdCampo(t)} | ${mdCampo(n || k || '—')} | ${mdCampo(d)} |`) : ['| — | | nada no período | | |']));
  return out.join('\n');
}

/** Início do período ('dia' | 'semana' | 'mes' | 'tudo') em segundos. */
export function inicioPeriodo(p, agora = Date.now() / 1000) {
  const s = { dia: 86400, semana: 7 * 86400, mes: 30 * 86400 }[p];
  return s ? Math.floor(agora - s) : 0;
}
