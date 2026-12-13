// Renderizador Markdown mínimo e seguro (escapa HTML antes de transformar).
// Suporta: títulos, negrito/itálico, riscado, sublinhado, marca-texto, código, listas, tarefas, tabelas, citações, links, [[wikilinks]] e #tags.

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

let IMG = null;

function inline(text, names) {
  let s = esc(text);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
    const u = IMG ? IMG(src.replace(/&amp;/g, '&')) : null;
    return u ? `<img src="${esc(u)}" alt="${alt}" style="max-width:100%">` : `[imagem: ${alt || src}]`;
  });
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g, (_, target, alias) => {
    const t = target.trim();
    const ghost = names && !names.has(t.toLowerCase()) ? ' ghost' : '';
    return `<a class="wikilink${ghost}" data-note="${t}">${alias || t}</a>`;
  });
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" data-ext="1">$1</a>');
  s = s.replace(/(^|\s)#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu, '$1<span class="tag">#$2</span>');
  s = s.replace(/~~([^~\n]+)~~(?![^<>]*>|[^<]*<\/code>)/g, '<s>$1</s>').replace(/&lt;u&gt;(.+?)&lt;\/u&gt;/g, '<u>$1</u>'); // só a tag nua, sem atributos
  // fora de atributos e de <code>: todo `>` cru aqui é de tag, porque o texto já foi escapado
  s = s.replace(/==(🟢|🔴|🔵|🟣)?([^=\n]+)==(?![^<>]*>|[^<]*<\/code>)/gu, (_, e, x) => `<mark class="mk ${{ '🟢': 'verde', '🔴': 'vermelho', '🔵': 'azul', '🟣': 'roxo' }[e] || 'amarelo'}">${x}</mark>`);
  return s;
}

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const isSep = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line || '');

/** `opts.img(src)` devolve a URL exibível de uma imagem local/remota ou null para bloqueá-la. */
export function renderMarkdown(src, names, opts = {}) {
  IMG = opts.img || null;
  const lines = src.split('\n');
  const out = [];
  let inCode = false, code = [], list = false;
  const closeList = () => { if (list) { out.push(`</${list}>`); list = false; } }; // list = false | 'ul' | 'ol'
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('```')) {
      if (inCode) { out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); code = []; inCode = false; }
      else { closeList(); inCode = true; }
      continue;
    }
    if (inCode) { code.push(line); continue; }
    let m;
    if (line.includes('|') && isSep(lines[i + 1])) {
      closeList();
      const head = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      i--;
      out.push('<table><thead><tr>' + head.map((h) => `<th>${inline(h, names)}</th>`).join('') + '</tr></thead><tbody>'
        + rows.map((r) => '<tr>' + r.map((c) => `<td>${inline(c, names)}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
    } else if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { closeList(); out.push(`<h${m[1].length}>${inline(m[2], names)}</h${m[1].length}>`); }
    else if ((m = /^\s*([-*]|\d+\.)\s+(.*)$/.exec(line))) {
      const tag = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (list !== tag) { closeList(); out.push(`<${tag}>`); list = tag; }
      const tf = /^\[([ xX])\]\s+(.*)$/.exec(m[2]); // tarefa: só quem pede `opts.tarefas` ganha caixinha clicável
      out.push(tf ? `<li class="tarefa"><input type="checkbox"${tf[1] === ' ' ? '' : ' checked'}${opts.tarefas ? ` data-linha="${i}"` : ' disabled'} aria-label="Tarefa"> ${inline(tf[2], names)}</li>` : `<li>${inline(m[2], names)}</li>`);
    }
    else if ((m = /^>\s?(.*)$/.exec(line))) { closeList(); out.push(`<blockquote>${inline(m[1], names)}</blockquote>`); }
    else if (/^---+$/.test(line.trim())) { closeList(); out.push('<hr>'); }
    else if (!line.trim()) { closeList(); }
    else { closeList(); out.push(`<p>${inline(line, names)}</p>`); }
  }
  if (inCode) out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
  closeList();
  return out.join('\n');
}
