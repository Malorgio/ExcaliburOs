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
