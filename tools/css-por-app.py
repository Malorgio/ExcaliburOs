#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Divide styles/components.css por app (Marco 1: "CSS por app"; decisão #60).

Cada regra de primeiro nível (ou bloco @media/@container inteiro) vai para styles/apps/<app>.css quando todas as
classes "de app" do seletor pertencem a um único app; o resto fica em components.css (carregado no boot).
Uma classe pertence ao app X quando TODO uso dela no JS (fora do autoteste) está nos módulos de X.
A ordem relativa das regras é preservada dentro de cada arquivo, e o wm.js insere o CSS do app ANTES do
refinamentos.css, então a precedência continua a mesma de antes.

Uso: python3 tools/css-por-app.py [--aplicar]   (sem --aplicar, só mostra o que mudaria)
"""
import os, re, sys, json

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src")
JS = os.path.join(RAIZ, "js")

# módulo (caminho relativo a src/js) → app que carrega o CSS (id do registro). O que não está aqui é "base".
GRUPOS = {
    "fluxo": [r"^workspace/fluxo"],
    "agenda": [r"^workspace/agenda"],
    "meet": [r"^communication/meet"],
    "chat": [r"^communication/chat"],
    "office": [r"^office/(?!doc-model)"],  # doc-model é usado pelo export.js (base)
    "mosaic": [r"^workspace/mosaico"],
    "expenses": [r"^workspace/controle"],
    "apps": [r"^workspace/merlim"],
    "cloud": [r"^files/nuvem"],
    "reader": [r"^documents/reader"],
    "library": [r"^documents/livreiro"],
    "settings": [r"^settings/settings"],
    "git": [r"^workspace/repos"],
    "notes": [r"^notes/"],
    "mail": [r"^communication/mail"],
    "ai": [r"^ai/star", r"^ai/nova-ui", r"^ai/agent"],
    "files": [r"^files/explorer"],
}

def grupo(rel):
    for g, pads in GRUPOS.items():
        if any(re.search(p, rel) for p in pads):
            return g
    return "base"

fontes = {}
for d, _, fs in os.walk(JS):
    for f in fs:
        if f.endswith(".js"):
            rel = os.path.relpath(os.path.join(d, f), JS)
            if rel.startswith("dev/"):
                continue  # o autoteste não decide de quem é a classe
            fontes[rel] = open(os.path.join(d, f), encoding="utf-8").read()

_cache = {}
def dono(classe):
    """app dono da classe; 'base' se usada por base ou por mais de um app; None se não aparece no JS."""
    if classe in _cache:
        return _cache[classe]
    pad = re.compile(r"(?<![\w-])" + re.escape(classe) + r"(?![\w-])")
    gs = {grupo(rel) for rel, txt in fontes.items() if pad.search(txt)}
    r = None if not gs else (gs.pop() if len(gs) == 1 else "base")
    _cache[classe] = r
    return r

def blocos(css):
    """[(texto, seletor_para_classificar)] de primeiro nível, com comentários anteriores grudados."""
    out, i, n, pend = [], 0, len(css), ""
    while i < n:
        if css.startswith("/*", i):
            j = css.index("*/", i) + 2
            pend += css[i:j]
            i = j
            continue
        if css[i].isspace():
            pend += css[i]; i += 1; continue
        j = css.index("{", i)
        prof, k = 1, j + 1
        while prof:
            if css[k] == "{": prof += 1
            elif css[k] == "}": prof -= 1
            k += 1
        out.append((pend + css[i:k], css[i:k]))
        pend, i = "", k
    if pend.strip():
        out.append((pend, ""))
    return out

def classificar(texto):
    # classes só dos seletores (não de valores dentro das declarações)
    sels = re.findall(r"([^{}]+)\{", texto)
    classes = set()
    for s in sels:
        if s.strip().startswith("@"):
            continue
        classes |= set(re.findall(r"\.([a-zA-Z][\w-]*)", s))
    donos = {dono(c) for c in classes} - {None}
    apps = donos - {"base"}
    return apps.pop() if len(apps) == 1 else "base"

def main():
    aplicar = "--aplicar" in sys.argv
    caminho = os.path.join(RAIZ, "styles", "components.css")
    css = open(caminho, encoding="utf-8").read()
    por = {}
    for texto, alvo in blocos(css):
        a = classificar(alvo) if alvo else "base"
        por.setdefault(a, []).append(texto)
    tam = {a: sum(len(t.encode()) for t in ts) for a, ts in por.items()}
    print(json.dumps(dict(sorted(tam.items(), key=lambda x: -x[1])), indent=1))
    if not aplicar:
        return
    os.makedirs(os.path.join(RAIZ, "styles", "apps"), exist_ok=True)
    for a, ts in por.items():
        if a == "base":
            continue
        cab = f"/* {a}: regras saídas de components.css por tools/css-por-app.py (decisão #60); carregado pelo wm.js ao abrir o app */\n"
        open(os.path.join(RAIZ, "styles", "apps", f"{a}.css"), "w", encoding="utf-8").write(cab + "".join(ts).strip() + "\n")
    open(caminho, "w", encoding="utf-8").write("".join(por.get("base", [])).strip() + "\n")
    print("aplicado:", ", ".join(sorted(a for a in por if a != "base")))

main()
