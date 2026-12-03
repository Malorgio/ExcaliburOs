# Prompt para o Claude Code (cole no terminal, dentro do repositório do Excalibur)

---

Quero aplicar um pacote de refinamentos visuais que está em `design-updates/2026-12/` (ajuste o caminho se eu tiver copiado para outro lugar). Ele foi feito sobre um **preview** do app (um build minificado), então o meu código-fonte pode ter avançado desde então. Prioridade absoluta: **não perder nada do que já existe no projeto**.

Regras:

1. **Antes de tudo:** rode `git status`. Se houver alteração pendente, pare e me pergunte. Depois crie o ramo `design/refinamentos-dez26` e trabalhe só nele. Não faça merge nem push.
2. **CSS:** copie `css/excalibur-refinamentos.css` para a pasta de estilos do projeto e importe-o **depois** de todos os outros estilos, no mesmo ponto em que os demais são carregados. Não edite nem apague regras existentes para "abrir espaço": o arquivo foi feito para sobrepor. Se algum seletor dele não existir mais no projeto, deixe a regra como está (é inofensiva) e anote no relatório.
3. **JavaScript:** siga `MUDANCAS-JS.md`, item por item, **só os de tipo `app`**. Os de tipo `preview` (P01 a P04) existem apenas no simulador do HTML: ignore.
   - Os trechos "no bundle" são minificados. Localize o ponto equivalente no código-fonte buscando pelas **strings visíveis** (por exemplo "Princípios", "Este Mac", "Senha de app", "rastreadores bloqueados") e pela descrição em "Onde".
   - Se o código-fonte já estiver diferente do "antes" (texto mudou, função reescrita), **não force**: adapte a intenção descrita em "O quê" ao código atual. Se não der para adaptar com segurança, pule e registre o motivo.
   - J01 (cores por categoria): crie as constantes `CATEGORIAS` e `APP_CATEGORIA` num módulo próprio (por exemplo `dock-colors.js`) e use-as onde o Dock e o Merlim definem `--tile`. Se o projeto tiver apps que não estão em `APP_CATEGORIA`, me liste quais e sugira a categoria de cada um.
   - J09, J11 e J26 são o mesmo bug (`Element.append(null)` escreve "null" na tela). Corrija esses três e **procure o mesmo padrão no resto do projeto** (`.append(` recebendo `cond ? x : null`). Corrija os que encontrar e liste-os.
4. **Faça commits pequenos e temáticos**: um para o CSS, um para as cores do Dock e do Merlim, um para a barra superior, um para os valores vazios, um para os textos, um para as simplificações (Escritório, Estúdio, Notas, Dock padrão).
5. **Verifique:** rode o build e os testes do projeto; abra o app e confira, nos temas escuro e claro: o Dock com "Caixas coloridas" ligado (Ajustes › Mesa e Dock › Ícones), o Merlim, o sino com e sem notificações, Ajustes › Sobre, Segurança, Morse, Controle e Escritório. Compare com as imagens em `antes-depois/`.
6. **No fim**, me mostre uma tabela com cada ID (J01…J27, mais o CSS) e o status: aplicado, adaptado (com o que mudou), já estava, ou pulado (com o motivo). Inclua também o resultado do build e dos testes. Não faça merge: eu decido depois de ver.

---
