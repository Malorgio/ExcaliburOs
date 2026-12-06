// Categorias do Merlim (como "Exibição: Categoria" do menu Iniciar do Windows 11). Funções puras, testadas em
// tests/js/merlim-categorias.test.mjs. App novo sem categoria cai em "Outros" (nunca some).

export const CATEGORIAS = [
  { id: 'produtividade', nome: 'Produtividade', apps: ['office', 'notes', 'agenda', 'fluxo', 'editor', 'reader', 'ai', 'ops', 'hub', 'expenses'] },
  { id: 'internet', nome: 'Internet e Comunicação', apps: ['browser', 'mail', 'chat', 'meet', 'elo', 'rede', 'cloud', 'torrents'] },
  { id: 'criatividade', nome: 'Criatividade', apps: ['studio', 'mosaic', 'typeface'] },
  { id: 'entretenimento', nome: 'Entretenimento', apps: ['player', 'library', 'chess'] },
  { id: 'desenvolvimento', nome: 'Desenvolvimento', apps: ['code', 'git'] },
  { id: 'utilitarios', nome: 'Utilitários e Ferramentas', apps: ['files', 'settings', 'trash', 'vault', 'privacy', 'usb', 'help'] },
];
export const EXIBICOES = [['categoria', 'Categoria'], ['grade', 'Grade'], ['lista', 'Lista']];

const semAcento = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Agrupa os apps por categoria. `apps`: { id: { title } } (o registro). `termo` filtra por nome (sem acento).
 * Devolve só categorias com apps, na ordem de CATEGORIAS, e "Outros" no fim para ids sem categoria.
 */
export function agrupar(apps, termo = '', excluir = ['apps']) {
  const t = semAcento(termo.trim());
  const ids = Object.keys(apps).filter((id) => !excluir.includes(id) && (!t || semAcento(apps[id].title).includes(t)));
  const usados = new Set();
  const grupos = CATEGORIAS.map((c) => {
    const v = c.apps.filter((id) => ids.includes(id));
    v.forEach((id) => usados.add(id));
    return { id: c.id, nome: c.nome, apps: v };
  });
  grupos.push({ id: 'outros', nome: 'Outros', apps: ids.filter((id) => !usados.has(id)) });
  return grupos.filter((g) => g.apps.length);
}

/** Lista alfabética com cabeçalhos de letra (ordem pt-BR; "Á" junto de "A"). */
export function porLetra(apps, termo = '', excluir = ['apps']) {
  const t = semAcento(termo.trim());
  const ids = Object.keys(apps).filter((id) => !excluir.includes(id) && (!t || semAcento(apps[id].title).includes(t)))
    .sort((a, b) => apps[a].title.localeCompare(apps[b].title, 'pt-BR', { sensitivity: 'base' }));
  const out = [];
  for (const id of ids) {
    const l = semAcento(apps[id].title)[0]?.toUpperCase() || '#';
    const letra = /[A-Z]/.test(l) ? l : '#';
    if (out.at(-1)?.letra !== letra) out.push({ letra, apps: [] });
    out.at(-1).apps.push(id);
  }
  return out;
}
