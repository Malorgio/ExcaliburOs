# Site de distribuição do Excalibur OS

Página estática (sem build) com visão geral, grade de apps, uma página por app, atualizações e download.

```bash
node tools/apps-catalogo.mjs catalogo   # site/catalogo.json: versões, Starter e notas de cada app
node tools/site-prototipo.mjs           # site/proto/: protótipo navegável (interface real + dados de exemplo)
python3 -m http.server -d site 8080     # abrir em http://localhost:8080
```

- `index.html` lê `catalogo.json` para mostrar a versão, o Starter e as notas reais de cada app; sem o arquivo, usa os textos embutidos.
- `proto-base/proto.js` substitui o núcleo em Rust por dados de exemplo em memória (nada é salvo); `praia.jpg` é a foto gerada para a demonstração do Estúdio.
- `shots/` e `media/` são capturas e gravações da interface real (tema híbrido, papel de parede Marés), feitas com esse protótipo.
- Os botões Instalar e Atualizar ainda são demonstração: o sistema não lê o catálogo nem baixa apps (ver `docs/ATUALIZACOES-POR-APP.md`).
- Fontes da página vêm do Google Fonts. Isso vale só para o site, não para o produto (regra de privacidade do `CLAUDE.md`).

## Publicar

O fluxo `.github/workflows/site.yml` publica `site/` no GitHub Pages a cada push na `main` que mexa no site, em `src/`, `apps/` ou `shell/` (ou à mão, em Actions → Site → Run workflow). Para ligar uma vez: **Settings → Pages → Source: GitHub Actions**. Endereço: `https://malorgio.github.io/ExcaliburOs/`.

## Downloads

A página de download consulta a Release mais recente do repositório (`api.github.com/.../releases/latest`) e acende cada plataforma quando a Release tem o arquivo dela: `.dmg` (macOS), `.exe`/`.msi` (Windows), `.AppImage`/`.deb` (Linux). Sem Release, mostra "Em breve"; se a consulta for bloqueada (como dentro do claude.ai), leva à página de Releases.

Para publicar o instalador do Mac: `tools/empacotar.sh`, depois crie a Release `v0.1.0` no GitHub e anexe o `.dmg` que o script indicar.
