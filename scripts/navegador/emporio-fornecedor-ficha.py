# Validacao viva da ficha do fornecedor e do "Estornar" visivel (Q541, Q550 e Q553):
# `docs/superpowers/specs/2026-12-23-emporio-ajustes-23-12-design.md`
#
# Como DONO da conta "CL Grupo" (o mesmo cenario das contas por loja; todas as contas sao do "CL Fornecedor"):
#   1. A ficha mostra A pagar (4 contas, R$ 450,00), Contas pagas (R$ 100,00) e Ultimas compras e notas
#   2. Cada conta paga tem o link "Estornar", que leva ao lancamento onde o estorno existe
#   3. "Ver no A pagar" abre a lista ja com a busca pelo nome do fornecedor
#   4. Na aba Pagas do A pagar o link tambem aparece
#   5. Celular (390 px): sem rolagem horizontal da pagina, e o "Estornar" com 44 px de altura e dentro da tela
#
# cenario: scripts/_cenario-emporio-contas-por-loja.ts
# sessao: dono cl-dono@teste.local
import base64
import os


def tela(largura, altura, movel=False):
    cdp("Emulation.setDeviceMetricsOverride", width=largura, height=altura, deviceScaleFactor=1, mobile=movel)


def foto(nome):
    """So grava com TIBE_FOTOS apontando para uma pasta: serve para olhar a tela, nao e conferencia."""
    pasta = os.environ.get("TIBE_FOTOS")
    if pasta:
        dados = cdp("Page.captureScreenshot", format="png", captureBeyondViewport=True)
        with open(os.path.join(pasta, nome + ".png"), "wb") as f:
            f.write(base64.b64decode(dados["data"]))


def texto_de(seletor):
    return js("((document.querySelector(" + repr(seletor) + ") || {}).innerText || '').replace(/\\u00a0/g, ' ')") or ""


def links_de_estorno():
    return js("Array.from(document.querySelectorAll('main a')).filter(a => a.innerText.trim() === 'Estornar').map(a => { const b = a.getBoundingClientRect(); return { href: a.getAttribute('href'), rotulo: a.getAttribute('aria-label'), altura: b.height, esquerda: b.left, direita: b.right }; })") or []


tela(1280, 900)
entrar("dono")
ir("/emporio")
api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": None})
fornecedores = ((api("GET", "/api/v1/emporio/suppliers") or {}).get("body") or {}).get("data") or []
F = next((f["id"] for f in fornecedores if f["name"] == "CL Fornecedor"), "")
confere("o cenario tem o CL Fornecedor", F != "", [f.get("name") for f in fornecedores])

passo("1. As tres secoes da ficha")
ir("/emporio/fornecedores/" + F)
a_pagar = texto_de("section[aria-label='A pagar']")
pagas = texto_de("section[aria-label='Contas pagas']")
compras = texto_de("section[aria-label='Últimas compras e notas']")
confere("A pagar lista as quatro contas em aberto", all(x in a_pagar for x in ["CL Cimento", "CL Racao", "CL Frete", "CL Aluguel"]), a_pagar[:400])
confere("A pagar soma R$ 450,00", "450,00" in a_pagar, a_pagar[:400])
confere("A pagar nao mistura as pagas", "CL Pago" not in a_pagar, a_pagar[:400])
confere("Contas pagas traz as duas pagas e R$ 100,00", "CL Pago Alfa" in pagas and "CL Pago Beta" in pagas and "100,00" in pagas, pagas[:500])
confere("Ultimas compras e notas existe", compras != "", texto_principal())
foto("fornecedor-1280")

passo("2. Estornar leva ao lancamento")
links = links_de_estorno()
confere("as duas contas pagas tem Estornar", len(links) == 2, links)
confere("Estornar fica embaixo do nome, e nao colado nele", js("Array.from(document.querySelectorAll('main a')).filter(a => a.innerText.trim() === 'Estornar').every(a => { const nome = a.closest('td').querySelector('a').getBoundingClientRect(); return a.getBoundingClientRect().top >= nome.bottom - 1; })"), pagas[:300])
confere("o periodo das pagas fica abaixo do titulo delas", js("(() => { const s = document.querySelector(\"section[aria-label='Contas pagas']\"); const h = s.querySelector('h2').getBoundingClientRect(); const b = Array.from(s.querySelectorAll('a, button')).find(x => x.innerText.trim() === 'Hoje').getBoundingClientRect(); return b.top > h.top; })()"), pagas[:200])
confere("o rotulo diz qual conta", any("CL Pago Alfa" in (l["rotulo"] or "") for l in links), links)
if links:
    ir(links[0]["href"])
    botoes = js("Array.from(document.querySelectorAll('main button')).map(b => b.innerText.trim())") or []
    confere("o lancamento oferece o estorno", any("Estornar" in b for b in botoes), botoes)

passo("3. Ver no A pagar abre com a busca")
ir("/emporio/fornecedores/" + F)
js("Array.from(document.querySelectorAll(\"section[aria-label='A pagar'] a\")).find(a => a.innerText.trim() === 'Ver no A pagar').click()")
esperar(lambda: (js("location.pathname") or "") == "/emporio/financeiro/pagar" and js("!!document.querySelector('#busca-quem-a-pagar')"), 60)
time.sleep(1.5)
confere("a busca vem preenchida", js("(document.querySelector('#busca-quem-a-pagar') || {}).value") == "CL Fornecedor", js("location.href"))
confere("e a lista soma o que e dele", "Total em aberto no filtro: R$ 450,00" in texto_de("main"), texto_principal(600))

passo("4. Aba Pagas do A pagar")
ir("/emporio/financeiro/pagar?aba=pagas")
confere("as pagas tem Estornar tambem aqui", len(links_de_estorno()) == 2, links_de_estorno())
foto("pagas-1280")

passo("5. Celular")
tela(390, 844, True)
ir("/emporio/fornecedores/" + F)
confere("a ficha nao rola para o lado", js("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), js("document.documentElement.scrollWidth"))
links = links_de_estorno()
confere("Estornar com 44 px e dentro da tela", len(links) == 2 and all(l["altura"] >= 44 and l["esquerda"] >= 0 and l["direita"] <= 390 for l in links), links)
foto("fornecedor-390")
cdp("Emulation.clearDeviceMetricsOverride")

tela(1280, 900)
passo("6. A busca de Fornecedores acompanha o voltar; 'Mostrar arquivados' com 44 px (C14)")
ir("/emporio/fornecedores")
altura = js("(() => { const l = Array.from(document.querySelectorAll('main label')).find(x => x.innerText.trim() === 'Mostrar arquivados'); return l ? l.getBoundingClientRect().height : 0; })()")
confere("C14: 'Mostrar arquivados' tem area de toque de 44 px ou mais", altura >= 44, altura)
CAIXA_DE_BUSCA = "document.querySelector('input[aria-label=\"Buscar fornecedor\"]')"
js("(() => { const el = " + CAIXA_DE_BUSCA + "; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'CL Forn'); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
confere("C14: busca um nome", clicar("Buscar"))
confere("C14: a busca vai para a URL", bool(esperar(lambda: "q=" in (js("location.search") or ""), 20)), js("location.search"))
time.sleep(2)
js("history.back()")
confere("C14: voltar tira o q do endereco", bool(esperar(lambda: js("location.pathname") == "/emporio/fornecedores" and "q=" not in (js("location.search") or ""), 20)), js("location.pathname + location.search"))
confere_quando("C14: a caixa de busca fica vazia, como o endereco", lambda: js("(" + CAIXA_DE_BUSCA + " || { value: 'SEM CAMPO' }).value") == "", 20, lambda: js("(" + CAIXA_DE_BUSCA + " || { value: 'SEM CAMPO' }).value"))

passo("7. Com uma loja no topo, a ficha avisa que o total soma todas (C16)")
AVISO = "Este total soma todas as lojas."
lojas = ((api("GET", "/api/v1/emporio/establishments") or {}).get("body") or {}).get("data") or []
alfa = next((l["id"] for l in lojas if l["name"] == "CL Alfa"), "")
r = api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": alfa})
confere("C16: poe a CL Alfa no topo", alfa != "" and r["status"] == 200, r)
ir("/emporio/fornecedores/" + F)
a_pagar = texto_de("section[aria-label='A pagar']")
confere("C16: com conta de outra loja, a ficha avisa e diz a loja do topo", AVISO in a_pagar and "mostra só a loja escolhida no topo (CL Alfa)" in a_pagar, a_pagar[-400:])
confere("C16: o total continua o de todas as lojas", "450,00" in a_pagar and "CL Frete" in a_pagar, a_pagar[:400])
foto("fornecedor-loja-no-topo")
api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": None})
ir("/emporio/fornecedores/" + F)
a_pagar = texto_de("section[aria-label='A pagar']")
confere("C16: com todas as lojas no topo, sem o aviso", "450,00" in a_pagar and AVISO not in a_pagar, a_pagar[-400:])

fim()
