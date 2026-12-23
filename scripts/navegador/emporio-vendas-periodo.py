# Validacao viva do periodo em Vendas (Q552):
# `docs/superpowers/specs/2026-12-23-emporio-ajustes-23-12-design.md`
#
# Sobre o cenario da paginacao: a loja "Pag Vendas" tem 45 vendas de R$ 10,00, uma por hora, e a "Pag Curva" tem uma
# venda de R$ 30,00 em 10/03/2026.
#   1. Sem periodo: "Todas", sem resumo
#   2. O dia 10/03/2026 na loja Curva: 1 venda, R$ 30,00
#   3. Os ultimos tres dias na loja Vendas: 45 vendas, R$ 450,00; a pagina 2 e a situacao mantem periodo e loja
#   4. So as canceladas: sem o resumo das concluidas; periodo sem venda diz como voltar; "Todas" tira o periodo
#   5. Periodo invertido na URL vale como sem periodo
#   6. Celular (390 px) sem rolagem horizontal
#
# cenario: scripts/_cenario-emporio-paginacao-listas.ts
# sessao: owner owner@example.com
import base64
import datetime
import os

DIA = "2026-03-10"


def tela(largura, altura, movel=False):
    cdp("Emulation.setDeviceMetricsOverride", width=largura, height=altura, deviceScaleFactor=1, mobile=movel)


def foto(nome):
    """So grava com TIBE_FOTOS apontando para uma pasta: serve para olhar a tela, nao e conferencia."""
    pasta = os.environ.get("TIBE_FOTOS")
    if pasta:
        dados = cdp("Page.captureScreenshot", format="png")
        with open(os.path.join(pasta, nome + ".png"), "wb") as f:
            f.write(base64.b64decode(dados["data"]))


def corpo():
    return js("((document.querySelector('main') || {}).innerText || '').replace(/\\u00a0/g, ' ')") or ""


def busca():
    return js("location.search") or ""


def mostrando():
    return js("(() => { const p = Array.from(document.querySelectorAll('main p')).find(x => x.innerText.trim().startsWith('Mostrando')); return p ? p.innerText.trim() : ''; })()") or ""


tela(1280, 900)
entrar("owner")
ir("/emporio")
lojas = ((api("GET", "/api/v1/emporio/establishments") or {}).get("body") or {}).get("data") or []
VENDAS = next((l["id"] for l in lojas if l["name"] == "Pag Vendas"), "")
CURVA = next((l["id"] for l in lojas if l["name"] == "Pag Curva"), "")
confere("o cenario tem as duas lojas", VENDAS != "" and CURVA != "", [l["name"] for l in lojas])

passo("1. Sem periodo")
ir("/emporio/vendas?loja=" + VENDAS)
confere("as 45 vendas, sem resumo", "de 45" in mostrando() and "no período, somando" not in corpo(), mostrando())
confere("Todas esta na tela", js("Array.from(document.querySelectorAll('main a, main button')).some(x => x.innerText.trim() === 'Todas')"), texto_principal())

passo("2. Um dia so")
ir("/emporio/vendas?loja=" + CURVA + "&de=" + DIA + "&ate=" + DIA)
confere("1 venda e R$ 30,00", "1 venda concluída no período, somando R$ 30,00" in corpo(), texto_principal(700))

passo("3. Tres dias, pagina e situacao")
hoje = datetime.date.today()
de = (hoje - datetime.timedelta(days=3)).isoformat()
PERIODO = "&de=" + de + "&ate=" + hoje.isoformat()
ir("/emporio/vendas?loja=" + VENDAS + PERIODO)
confere("45 vendas e R$ 450,00", "45 vendas concluídas no período, somando R$ 450,00" in corpo(), texto_principal(700))
foto("vendas-1280")
js("document.querySelector('nav[aria-label=\"Paginação\"] a[aria-label=\"Página 2\"]').click()")
esperar(lambda: mostrando().startswith("Mostrando 21"), 40)
# A loja da URL vai para o seletor do topo e some do endereco: quem prova que ela ficou e o total.
confere("a pagina 2 mantem o periodo e a loja", mostrando().startswith("Mostrando 21") and "de 45" in mostrando() and "de=" + de in busca(), [mostrando(), busca()])
confere("e o resumo segue sendo o do periodo inteiro", "45 vendas concluídas" in corpo(), texto_principal(700))

passo("4. Canceladas, vazio e Todas")
ir("/emporio/vendas?loja=" + VENDAS + PERIODO + "&situacao=cancelada")
confere("so canceladas: sem o resumo das concluidas", "concluídas no período" not in corpo(), texto_principal(700))
confere("e a lista vazia diz como voltar", "Nenhuma venda no período" in corpo(), texto_principal(700))
clicou = js("(() => { const x = Array.from(document.querySelectorAll('main a, main button')).find(x => x.innerText.trim() === 'Todas'); if (!x) return false; x.click(); return true; })()")
esperar(lambda: "de=" not in busca(), 40)
confere("Todas tira o periodo e mantem a situacao", clicou and "de=" not in busca() and "situacao=cancelada" in busca(), busca())

passo("5. Periodo invertido: as duas datas valem em ordem (Q568)")
ir("/emporio/vendas?loja=" + VENDAS + "&de=" + hoje.isoformat() + "&ate=" + de)
confere("mostra o mesmo periodo, em ordem", "45 vendas concluídas no período, somando R$ 450,00" in corpo(), texto_principal(700))
confere("os campos vem na ordem certa", js("Array.from(document.querySelectorAll('main input[type=date]')).map(x => x.value + (x.required ? '*' : '')).join()") == de + "*," + hoje.isoformat() + "*", js("Array.from(document.querySelectorAll('main input[type=date]')).map(x => x.value).join()"))

passo("6. Celular")
tela(390, 844, True)
ir("/emporio/vendas?loja=" + VENDAS + PERIODO)
confere("sem rolagem horizontal", js("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), js("document.documentElement.scrollWidth"))
foto("vendas-390")
cdp("Emulation.clearDeviceMetricsOverride")

fim()
