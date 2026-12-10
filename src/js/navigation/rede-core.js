// Rede — regras puras (sem DOM), testadas em tests/js/rede-core.test.mjs.

/** "2 h 15 min", "45 min", "menos de 1 min". */
export function duracao(seg) {
  const s = Math.max(0, Math.floor(Number(seg) || 0));
  if (s < 60) return 'menos de 1 min';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d} d${h ? ` ${h} h` : ''}`;
  if (h) return `${h} h${m ? ` ${m} min` : ''}`;
  return `${m} min`;
}

/** Há quanto tempo: "agora", "há 5 min", "há 3 h", "há 2 dias". */
export function haQuanto(ts, agora) {
  const s = Math.max(0, agora - ts);
  if (s < 90) return 'agora';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return `há ${d} dia${d > 1 ? 's' : ''}`;
}

const TIPOS = [
  ['celular', /\b(iphone|android|galaxy|pixel|redmi|moto|xiaomi|celular|phone)\b/],
  ['tablet', /\b(ipad|tab|tablet|kindle)\b/],
  ['tv', /\b(tv|chromecast|roku|fire ?stick|apple ?tv|bravia|webos|tizen|fire tv)\b/],
  ['computador', /\b(macbook|imac|mac ?mini|mac|pc|desktop|laptop|notebook|thinkpad|windows)\b/],
  ['impressora', /\b(printer|impressora|epson|canon|brother|laserjet|deskjet|officejet)\b/],
  ['console', /\b(playstation|ps4|ps5|xbox|nintendo|switch)\b/],
  ['casa', /\b(echo|alexa|nest|google home|homepod|lampada|tomada|camera|cam|espressif|tuya|sonoff|shelly|ring)\b/],
];
const FAB = { Espressif: 'casa', Tuya: 'casa', Sonoff: 'casa', Shelly: 'casa', 'Raspberry Pi': 'computador', Roku: 'tv', Sonos: 'casa', Nintendo: 'console', Sony: 'tv', Epson: 'impressora', Canon: 'impressora', Brother: 'impressora', HP: 'impressora' };
const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Palpite do tipo do aparelho (só para o ícone; nunca mostrado como certeza). */
export function tipo(d) {
  if (d.papel === 'roteador') return 'roteador';
  if (d.papel === 'este-mac') return 'computador';
  if (d.celular) return 'celular';
  const t = sem(`${d.apelido} ${d.nome}`);
  for (const [k, re] of TIPOS) if (re.test(t)) return k;
  if (FAB[d.fabricante]) return FAB[d.fabricante];
  if (d.privado) return 'celular'; // MAC aleatório: quase sempre celular ou tablet
  return 'desconhecido';
}

/** Nome para mostrar: apelido > nome da rede > papel > fabricante > "Aparelho desconhecido". */
export function nomeDe(d) {
  if (d.apelido) return d.apelido;
  if (d.nome) return d.nome;
  if (d.papel === 'roteador') return 'Roteador';
  if (d.papel === 'este-mac') return 'Este Mac';
  if (d.fabricante) return `Aparelho ${d.fabricante}`;
  return d.privado ? 'Aparelho com endereço privado' : 'Aparelho desconhecido';
}

/**
 * Taxa a partir de duas leituras dos contadores da interface (bytes/s).
 * Os contadores do macOS são de 32 bits: se o novo for menor, deu a volta.
 */
export function taxa(a, b) {
  if (!a || !b || b.ms <= a.ms || a.iface !== b.iface) return null;
  const dif = (x, y) => (y >= x ? y - x : y + 2 ** 32 - x);
  const s = (b.ms - a.ms) / 1000;
  return { rx: dif(a.rx, b.rx) / s, tx: dif(a.tx, b.tx) / s };
}

/** "1,2 Mb/s" a partir de bytes/s (redes falam em bits). */
export function fmtTaxa(bps) {
  const b = Math.max(0, Number(bps) || 0) * 8;
  const u = [['Gb/s', 1e9], ['Mb/s', 1e6], ['kb/s', 1e3]].find(([, v]) => b >= v);
  if (!u) return `${Math.round(b)} b/s`;
  return `${(b / u[1]).toLocaleString('pt-BR', { maximumFractionDigits: b / u[1] < 10 ? 1 : 0 })} ${u[0]}`;
}

/** Filtro da lista: texto (nome, IP, MAC, fabricante) e "só online". */
export function filtrar(lista, { q = '', online = false } = {}) {
  const t = sem(q).trim();
  return lista.filter((d) => (!online || d.online)
    && (!t || [nomeDe(d), d.ip, d.mac, d.fabricante, d.nome].some((v) => sem(v).includes(t))));
}

const NIVEL = { alta: 0, media: 1, baixa: 2 };
const desconhecido = (d) => !d.confiavel && !d.papel;

/**
 * Pontos de atenção na rede, só com o que o Mac já sabe (tabela ARP + histórico). Palpites, nunca acusação:
 * o texto diz o que foi visto e o que pode ser. `gateway` é o IP do roteador (rede_estado.interface.gateway).
 * Devolve [{ nivel: 'alta'|'media'|'baixa', tipo, titulo, detalhe, macs }], do mais grave ao mais leve.
 */
export function anomalias(lista, agora, { gateway = '' } = {}) {
  const on = (lista || []).filter((d) => d.online);
  const out = [];
  // mesmo IP em dois MACs ao mesmo tempo: conflito de endereço ou alguém respondendo no lugar de outro (ARP spoofing)
  const porIp = new Map();
  for (const d of on) if (d.ip) porIp.set(d.ip, [...(porIp.get(d.ip) || []), d]);
  for (const [ip, ds] of porIp) if (ds.length > 1) {
    const doRoteador = ip === gateway || ds.some((d) => d.papel === 'roteador');
    out.push({ nivel: 'alta', tipo: doRoteador ? 'roteador-duplicado' : 'ip-duplicado', macs: ds.map((d) => d.mac),
      titulo: doRoteador ? 'Mais de um aparelho responde como o roteador' : `Dois aparelhos com o mesmo IP (${ip})`,
      detalhe: `${ds.map(nomeDe).join(' e ')} usam ${ip}. Pode ser um conflito de endereço ou alguém se passando por ${doRoteador ? 'o roteador para ver o tráfego' : 'outro aparelho'}. Confira se você reconhece os dois.` });
  }
  // roteador trocado: um aparelho que não é o roteador conhecido está no IP do gateway
  if (gateway) for (const d of on) if (d.ip === gateway && d.papel !== 'roteador' && !(porIp.get(gateway)?.length > 1))
    out.push({ nivel: 'alta', tipo: 'roteador-novo', macs: [d.mac], titulo: 'O roteador mudou',
      detalhe: `${nomeDe(d)} (MAC ${d.mac}) agora responde no endereço do roteador (${gateway}). É normal se você trocou de roteador; se não, confira.` });
  // muitos aparelhos novos de uma vez (alguém entrou com a senha do Wi‑Fi? rede de convidados aberta?)
  const novosHora = (lista || []).filter((d) => desconhecido(d) && agora - d.primeiro < 3600);
  if (novosHora.length >= 5) out.push({ nivel: 'media', tipo: 'muitos-novos', macs: novosHora.map((d) => d.mac),
    titulo: `${novosHora.length} aparelhos novos na última hora`,
    detalhe: 'Mais aparelhos do que o normal entraram de uma vez. Se não foi uma visita, pode valer trocar a senha do Wi‑Fi.' });
  for (const d of on) {
    if (!desconhecido(d) || novosHora.length >= 5 && novosHora.includes(d)) continue;
    if (agora - d.primeiro < 86400) out.push({ nivel: 'media', tipo: 'novo', macs: [d.mac], titulo: `Aparelho novo: ${nomeDe(d)}`,
      detalhe: `Apareceu ${haQuanto(d.primeiro, agora)} e ainda não foi confirmado. Se for seu, marque “Conheço este aparelho”.` });
    else if (d.desde && agora - d.desde > 12 * 3600) out.push({ nivel: 'baixa', tipo: 'desconhecido-longo', macs: [d.mac], titulo: `Não confirmado e online há ${duracao(agora - d.desde)}: ${nomeDe(d)}`,
      detalhe: 'Um aparelho que você ainda não confirmou está ligado há bastante tempo.' });
  }
  return out.sort((a, b) => NIVEL[a.nivel] - NIVEL[b.nivel]);
}

/** Ações que exigem um roteador com API: aparecem, mas desligadas e explicadas. */
export const SEM_API = [
  ['Banda deste aparelho', 'Quanto cada aparelho usa só o roteador sabe.'],
  ['Desconectar', 'Tirar um aparelho da rede é coisa do roteador.'],
  ['Bloquear', 'O bloqueio precisa ser feito no roteador.'],
  ['Limitar velocidade (QoS)', 'Limites por aparelho são aplicados pelo roteador.'],
  ['Horários e regras', 'Regras de acesso ficam no roteador.'],
];
