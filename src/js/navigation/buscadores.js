// Buscadores da Avalon (decisão #234). Os endereços ficam no Rust (busca.rs); aqui, só os nomes, na mesma ordem.
export const BUSCADORES = [['duckduckgo', 'DuckDuckGo'], ['google', 'Google'], ['bing', 'Bing'], ['brave', 'Brave Search'], ['ecosia', 'Ecosia'], ['startpage', 'Startpage'], ['qwant', 'Qwant'], ['yahoo', 'Yahoo']];
/** Nome do buscador escolhido nos Ajustes (`search_engine`); desconhecido vira o padrão. */
export const nomeBuscador = (s) => (BUSCADORES.find(([id]) => id === s?.search_engine) || BUSCADORES[0])[1];

let atual = BUSCADORES[0][1];
/** Chamado quando os Ajustes são aplicados (app.js); as telas leem com `buscador()` e ouvem `exc-settings`. */
export const usarBuscador = (s) => { atual = nomeBuscador(s); };
export const buscador = () => atual;
