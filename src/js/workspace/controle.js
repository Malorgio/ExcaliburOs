// Controle: finanças pessoais (receitas e despesas). Tudo local (SQLite; ver src-tauri/src/controle.rs).
// Layout do design system: métricas do mês, formulário, busca/mês, lista, gastos por categoria e 50/30/20.
import { invoke, pickFile } from '../api.js';
import { el, clear, toast, errMsg, confirmBox } from '../util.js';
import { parseMoney, fmtMoney, monthLabel, thisMonth, today } from './controle-core.js';

const CATS = ['Moradia', 'Alimentação', 'Transporte', 'Saúde', 'Lazer', 'Assinaturas', 'Compras', 'Outros'];
const PLAN_HINT = { Necessidades: 'Moradia, Alimentação, Transporte, Saúde', Planos: 'Lazer, Assinaturas, Compras, Outros', Futuro: 'o que sobra das receitas' };

export async function mount(root, ctx) {
  const S = { month: thisMonth(), query: '', rows: [], sum: null, editing: null };
  const box = el('div', { class: 'controle' });
  root.append(box);
  const call = (c, a) => invoke(c, a).catch((e) => { toast(errMsg(e), true); throw e; });

  async function load() {
    [S.rows, S.sum] = await Promise.all([call('controle_list', { month: S.month, query: S.query }), call('controle_summary', { month: S.month })]);
    paint();
  }

  function form() {
    const ed = S.editing;
    const descr = el('input', { required: true, maxlength: '90', placeholder: 'Ex.: Conta de luz', value: ed?.descr || '', 'aria-label': 'Descrição' });
    const value = el('input', { inputmode: 'decimal', placeholder: '0,00', value: ed ? (ed.cents / 100).toFixed(2).replace('.', ',') : '', 'aria-label': 'Valor em reais' });
    const kind = el('select', { 'aria-label': 'Tipo' }, el('option', { value: 'out', text: 'Despesa', selected: ed?.kind !== 'in' }), el('option', { value: 'in', text: 'Receita', selected: ed?.kind === 'in' }));
    const cat = el('select', { 'aria-label': 'Categoria' }, ...CATS.map((c) => el('option', { value: c, text: c, selected: (ed?.cat || 'Outros') === c })));
    const date = el('input', { type: 'date', value: ed?.date || (S.month === thisMonth() ? today() : S.month + '-01'), 'aria-label': 'Data' });
    const submit = async (e) => {
      e.preventDefault();
      const cents = parseMoney(value.value);
      if (!cents) return toast('Informe um valor maior que zero.', true);
      await call('controle_save', { tx: { id: ed?.id || 0, descr: descr.value, cents, kind: kind.value, cat: cat.value, date: date.value } });
      toast(ed ? 'Movimentação atualizada.' : 'Movimentação adicionada.');
      S.editing = null;
      if (date.value.slice(0, 7) !== S.month) S.month = date.value.slice(0, 7); // mostra o mês do que acabou de entrar
      load();
    };
    return el('form', { class: 'ctl-form', onsubmit: submit },
      el('label', { class: 'wide' }, el('span', { text: 'Descrição' }), descr),
      el('label', {}, el('span', { text: 'Valor (R$)' }), value),
      el('label', {}, el('span', { text: 'Tipo' }), kind),
      el('label', {}, el('span', { text: 'Categoria' }), cat),
      el('label', {}, el('span', { text: 'Data' }), date),
      el('div', { class: 'ctl-form-actions' },
        ed ? el('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: () => { S.editing = null; paint(); } }) : null,
        el('button', { type: 'submit', class: 'btn primary', text: ed ? 'Salvar' : 'Adicionar' })));
  }

  function bars(title, hint, rows) {
    return el('section', { class: 'card col ctl-panel' }, el('h3', { text: title }), hint ? el('div', { class: 'muted', style: 'font-size:11px', text: hint }) : null, ...rows);
  }

  function paint() {
    const s = S.sum;
    const search = el('input', { type: 'search', placeholder: 'Buscar movimentações…', value: S.query, 'aria-label': 'Buscar movimentações' });
    let t = 0;
    search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.query = search.value; load().then(() => { const i = box.querySelector('input[type=search]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 200); });
    const month = el('input', { type: 'month', value: S.month, 'aria-label': 'Mês', onchange: (e) => { if (e.target.value) { S.month = e.target.value; load(); } } });
    const max = Math.max(1, ...(s?.by_cat || []).map((c) => c.cents));

    clear(box).append(
      el('div', { class: 'ctl-head' },
        el('div', {}, el('h2', { text: 'Controle' }), el('div', { class: 'muted', text: `Seu dinheiro, em perspectiva · ${monthLabel(S.month)}` })),
        el('div', { class: 'row' },
          el('button', { class: 'btn', text: 'Importar CSV', onclick: async () => {
            const p = await pickFile([{ name: 'CSV', extensions: ['csv'] }]).catch(() => null);
            if (!p) return;
            const r = await call('controle_import', { path: p });
            toast(`${r.imported} movimentação(ões) importada(s)${r.skipped.length ? `; ${r.skipped.length} linha(s) ignorada(s): ${r.skipped.slice(0, 3).join('; ')}` : ''}.`, r.skipped.length > 0);
            load();
          } }),
          el('button', { class: 'btn', text: 'Exportar CSV', onclick: async () => { const p = await call('controle_export'); toast('Exportado para Downloads/Excalibur.'); ctx.openFile?.(p); } }))),
      el('div', { class: 'ctl-metrics' },
        el('div', { class: 'card' }, el('small', { class: 'muted', text: 'Despesas do mês' }), el('strong', { text: fmtMoney(s.expense) })),
        el('div', { class: 'card' }, el('small', { class: 'muted', text: 'Receitas do mês' }), el('strong', { text: fmtMoney(s.income) })),
        el('div', { class: 'card' }, el('small', { class: 'muted', text: 'Saldo do mês' }), el('strong', { class: s.balance < 0 ? 'neg' : 'pos', text: fmtMoney(s.balance) }))),
      form(),
      el('div', { class: 'row ctl-filters' }, search, month),
      S.rows.length
        ? el('table', { class: 'tbl ctl-list' },
          el('thead', {}, el('tr', {}, ...['Movimentação', 'Categoria', 'Data', 'Valor', ''].map((h, i) => el('th', { text: h, style: i === 3 ? 'text-align:right' : '' })))),
          el('tbody', {}, ...S.rows.map((r) => el('tr', { class: S.editing?.id === r.id ? 'row-sel' : '' },
            el('td', {}, el('div', { style: 'font-weight:600', text: r.descr }), el('div', { class: 'muted', style: 'font-size:11px', text: r.kind === 'in' ? 'Receita' : 'Despesa' })),
            el('td', { class: 'muted', text: r.cat }),
            el('td', { class: 'muted', text: new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(r.date + 'T12:00:00')) }),
            el('td', { class: 'amount ' + (r.kind === 'in' ? 'pos' : ''), text: fmtMoney(r.kind === 'in' ? r.cents : -r.cents, '+') }),
            el('td', { class: 'ctl-actions' },
              el('button', { class: 'ib', text: '✎', title: 'Editar', 'aria-label': `Editar ${r.descr}`, onclick: () => { S.editing = r; paint(); } }),
              el('button', { class: 'ib', text: '×', title: 'Excluir', 'aria-label': `Excluir ${r.descr}`, onclick: async () => {
                if (!(await confirmBox(`Excluir “${r.descr}” (${fmtMoney(r.cents)})?`, { ok: 'Excluir' }))) return;
                await call('controle_delete', { id: r.id }); toast('Movimentação excluída.'); if (S.editing?.id === r.id) S.editing = null; load();
              } }))))))
        : el('div', { class: 'empty', style: 'padding:20px;text-align:center', text: S.query ? 'Nada encontrado neste mês.' : 'Nenhuma movimentação neste mês. Adicione a primeira acima.' }),
      el('div', { class: 'ctl-lower' },
        bars('Gastos por categoria', null, s.by_cat.length
          ? s.by_cat.map((c) => el('div', { class: 'ctl-row' }, el('span', { text: c.cat }), el('div', { class: 'track' }, el('i', { style: `width:${(c.cents / max) * 100}%` })), el('span', { text: fmtMoney(c.cents) })))
          : [el('div', { class: 'muted', text: 'Adicione despesas para ver a distribuição.' })]),
        bars('Planejamento 50 / 30 / 20', 'Referência calculada sobre as receitas deste mês; a barra mostra o realizado.', s.income
          ? s.plan.map((p) => el('div', { class: 'ctl-row', title: PLAN_HINT[p.name] },
            el('span', { text: p.name }),
            el('div', { class: 'track' + (p.name !== 'Futuro' && p.actual > p.target ? ' over' : '') }, el('i', { style: `width:${Math.min(100, p.target ? (p.actual / p.target) * 100 : 0)}%` })),
            el('span', { text: `${fmtMoney(p.actual || 0)} de ${fmtMoney(p.target || 0)}` })))
          : [el('div', { class: 'muted', text: 'Registre as receitas do mês para calcular a referência.' })])));
  }

  await load();
}
export function unmount() {}
