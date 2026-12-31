# Validacao viva dos cartoes do A pagar (Q592 a Q596) e do que o Dono ve de novo (Q604, Q605). Os numeros esperados
# saem da lista que o cenario criou, nunca do que o app mostra.
#
#   1. sem filtro e "Mes passado": os cartoes mudam e batem com a lista
#   2. busca por fornecedor, subcentro, e o clique em "Vencida" guarda o subcentro
#   3. cada cartao: a lista que abre tem o valor e a contagem do cartao
#   4. marcar uma loja: "N marcadas, R$ X"
#   5. Pagas sem datas, buscar, Limpar, voltar a Contas: sem `de` nem `ate`, e a vencida antiga continua
#   6. Editar muda a descricao na linha; a folha impressa segue a tela
#   7. menu (grupo Compras), aviso do Adicionar conta, 390 px
#   8. mais de 200 vencidas: "A vencer" lista o que o cartao soma, e "Vencida" mostra 200 com o aviso de corte
#   9. 505 comissoes do mesmo grupo valem uma linha: a avulsa que vence depois continua na lista e na folha; acima
#      de 500 marcadas a lista explica em vez de oferecer a folha (Q652), tambem a 390 px
#
# cenario: scripts/_cenario-emporio-a-pagar-cartoes.ts
# sessao: dono ct-dono@teste.local
# sessao: muitas ct-muitas@teste.local
# sessao: linhas ct-linhas@teste.local
import base64
import datetime
import json
import os
import tempfile

NBSP = chr(160)
FOTOS = os.environ.get("TIBE_FOTOS", "")
with open(os.path.join(tempfile.gettempdir(), "tibe-ct", "contas.json"), encoding="utf-8") as f:
    D = json.load(f)
HOJE = D["hoje"]
CONTAS = D["contas"]
CAMINHO = "/emporio/financeiro/pagar"
_PAINEL = "document.querySelector('[role=dialog]')"

_h = datetime.date.fromisoformat(HOJE)
ESTE_DE = _h.replace(day=1).isoformat()
ESTE_ATE = ((_h.replace(day=28) + datetime.timedelta(days=4)).replace(day=1) - datetime.timedelta(days=1)).isoformat()
_ult = _h.replace(day=1) - datetime.timedelta(days=1)
PASSADO_DE, PASSADO_ATE = _ult.replace(day=1).isoformat(), _ult.isoformat()


def reais(v):
    return "R$ " + ("{:,.2f}".format(v)).replace(",", "X").replace(".", ",").replace("X", ".")


def esperado(de="", ate="", centro="", quem=""):
    """Os quatro cartoes e os nomes de cada recorte, pela regra da spec."""
    base = [c for c in CONTAS if (not centro or c["centro"] == centro) and (not quem or quem.lower() in c["fornecedor"].lower())]
    pend = [c for c in base if not c["paga_em"] and (not de or (c["vence"] is not None and de <= c["vence"] <= ate))]
    pde, pate = (de, ate) if de else (ESTE_DE, ESTE_ATE)
    grupos = {
        "Vencida": [c for c in pend if c["vence"] is not None and c["vence"] < HOJE],
        "Vence hoje": [c for c in pend if c["vence"] == HOJE],
        "A vencer": [c for c in pend if c["vence"] is None or c["vence"] > HOJE],
        "Pago no período": [c for c in base if c["paga_em"] and pde <= c["paga_em"] <= pate],
    }
    return grupos, pend


def resumo(grupo):
    return (round(sum(c["valor"] for c in grupo), 2), len(grupo))


def cartoes():
    """{rotulo: (texto do valor, contagem, texto inteiro)}"""
    ler = "Array.from(document.querySelectorAll('main section[aria-label=Resumo] > div > a')).map(a => a.innerText)"
    # A URL muda antes de a tela nova chegar (no meio fica o esqueleto): espera os quatro inteiros.
    esperar(lambda: len([t for t in (js(ler) or []) if t.count("\n") >= 2]) == 4, 90)
    brutos = js(ler) or []
    saida = {}
    for t in brutos:
        partes = [p.strip() for p in t.replace(NBSP, " ").split("\n") if p.strip()]
        saida[partes[0]] = (partes[1], int(partes[2].split()[0]), " | ".join(partes))
    return saida


def confere_cartoes(momento, **filtro):
    grupos, _ = esperado(**filtro)
    vistos = cartoes()
    for rotulo, grupo in grupos.items():
        total, n = resumo(grupo)
        v = vistos.get(rotulo)
        confere(momento + ": cartao " + rotulo + " = " + reais(total) + ", " + str(n), v is not None and v[0] == reais(total) and v[1] == n, v[2] if v else vistos)


def linhas_pendentes():
    """[(nome, saldo)] da tabela de contas pendentes."""
    r = js("Array.from(document.querySelectorAll('main tbody tr')).map(tr => { const i = tr.querySelector('input[type=checkbox]'); const l = i && i.getAttribute('aria-label') || ''; if (!i || l.startsWith('Marcar todas')) return null; return [l.slice('Marcar '.length), tr.cells[4].innerText.split('\\n')[0]]; }).filter(Boolean)") or []
    return sorted((n, s.replace(NBSP, " ").replace("Aberta", "").replace("Parcial", "").strip()) for n, s in r)


def linhas_pagas():
    r = js("Array.from(document.querySelectorAll('main tbody tr')).filter(tr => tr.cells.length >= 7 && tr.cells[0].colSpan === 1).map(tr => [tr.cells[1].innerText.split('\\n')[0].trim(), tr.cells[6].innerText.trim()])") or []
    return sorted((n, s.replace(NBSP, " ")) for n, s in r)


def confere_lista(momento, grupo, pagas=False):
    quer = sorted((c["nome"], reais(c["valor"])) for c in grupo)
    viu = linhas_pagas() if pagas else linhas_pendentes()
    confere(momento + ": a lista tem " + str(len(quer)) + " linha(s), " + reais(resumo(grupo)[0]), viu == quer, {"viu": viu, "esperava": quer})


def url():
    return js("location.pathname + location.search") or ""


def clicar_link(expr, momento):
    """Clica no link `expr` e espera a URL virar a dele. Devolve o href."""
    href = js("(() => { const a = " + expr + "; return a ? a.getAttribute('href') : ''; })()") or ""
    if not href:
        confere(momento + ": o link existe", False, expr)
        return ""
    fim_em = time.time() + 120
    while time.time() < fim_em:
        js("(() => { const a = " + expr + "; if (a && location.pathname + location.search !== a.getAttribute('href')) a.click(); })()")
        if esperar(lambda: url() == href, 20):
            break
    time.sleep(2.5)
    confere(momento + ": a URL e a do link", url() == href, [url(), href])
    return href


def cartao(rotulo):
    return "Array.from(document.querySelectorAll('main section[aria-label=Resumo] a')).find(a => a.innerText.startsWith(" + repr(rotulo) + "))"


def chip(rotulo):
    return "Array.from(document.querySelectorAll('main [aria-label=\\'Período\\'] a')).find(a => a.innerText.trim() === " + repr(rotulo) + ")"


def ver_tudo():
    return "Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim() === 'Ver tudo')"


def pagina():
    return (js("(document.querySelector('main') || document.body).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = " + _PAINEL + "; return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def foto(nome):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        dados = cdp("Page.captureScreenshot", format="png")["data"]
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(dados))


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.2)


def abrir_painel(clicou, texto):
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if not painel_aberto():
            clicou()
        if esperar(lambda: texto in painel(), 6):
            time.sleep(1.0)
            return True
    return False


def fechar():
    press_key("Escape")
    time.sleep(0.5)
    js("(() => { const d = " + _PAINEL + "; const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    return bool(esperar(lambda: not painel_aberto(), 15))


def editar(nome):
    return js("(() => { const i = document.querySelector('main tbody input[aria-label=\\'Marcar " + nome + "\\']'); const b = i && Array.from(i.closest('tr').querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); if (!b) return false; b.click(); return true; })()")


def buscar(campo_id, texto):
    js("(() => { const el = document.getElementById(" + repr(campo_id) + "); el.value = " + repr(texto) + "; el.form.requestSubmit(); })()")
    esperar(lambda: ("quem=" in url()), 90)
    esperar(lambda: js("document.readyState === 'complete' && !!document.getElementById(" + repr(campo_id) + ")"), 90)
    time.sleep(2.5)


def painel_no_celular(nome):
    pagina_sobra = js("document.documentElement.scrollWidth - window.innerWidth")
    sobra = js("(() => { const d = " + _PAINEL + "; return Math.max(0, ...[d, ...d.querySelectorAll('div,form')].filter(e => getComputedStyle(e).overflowX !== 'visible').map(e => e.scrollWidth - e.clientWidth)); })()")
    confere(nome + " a 390 px: nem a pagina nem o painel rolam de lado", (pagina_sobra or 0) <= 0 and (sobra or 0) <= 1, [pagina_sobra, sobra])
    foto(nome + "-390-topo")
    caixa = js("(() => { const b = " + _PAINEL + ".querySelector('button[type=submit]'); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); const alvo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), window.innerWidth, window.innerHeight, !!alvo && (alvo === b || b.contains(alvo))]; })()")
    ok = bool(caixa) and caixa[0] >= 0 and caixa[1] <= caixa[4] and caixa[2] >= 0 and caixa[3] <= caixa[5] and caixa[6]
    confere(nome + " a 390 px: o botao de salvar e alcancavel", ok, caixa)
    foto(nome + "-390-botao")


entrar("dono")
largura(1280)

# --- 1 ---------------------------------------------------------------------------------
passo("1. Sem filtro, e Mes passado (Q592, Q594)")
ir(CAMINHO)
confere_cartoes("sem filtro")
confere_lista("sem filtro", esperado()[1])
confere("sem periodo o A vencer avisa a conta sem vencimento", "1 sem vencimento" in cartoes().get("A vencer", ("", 0, ""))[2], cartoes().get("A vencer"))
antes = {k: v[:2] for k, v in cartoes().items()}
clicar_link(chip("Mês passado"), "Mes passado")
depois = {k: v[:2] for k, v in cartoes().items()}
confere("os tres cartoes de pendentes mudaram", all(antes[k] != depois[k] for k in ("Vencida", "Vence hoje", "A vencer")), [antes, depois])
confere_cartoes("Mes passado", de=PASSADO_DE, ate=PASSADO_ATE)
confere_lista("Mes passado", esperado(de=PASSADO_DE, ate=PASSADO_ATE)[1])
confere("com periodo a nota de sem vencimento some do A vencer e o aviso aparece", "sem vencimento" not in cartoes()["A vencer"][2] and "1 conta sem vencimento ficou fora deste período." in pagina(), [cartoes()["A vencer"][2]])
foto("cartoes-mes-passado")

# --- 2 ---------------------------------------------------------------------------------
passo("2. Busca por fornecedor e subcentro (Q593, Q595)")
buscar("busca-quem-a-pagar", "CT Alfa")
confere("a busca mantem o periodo", "de=" + PASSADO_DE in url() and "ate=" + PASSADO_ATE in url(), url())
confere_cartoes("Mes passado + CT Alfa", de=PASSADO_DE, ate=PASSADO_ATE, quem="CT Alfa")
confere_lista("Mes passado + CT Alfa", esperado(de=PASSADO_DE, ate=PASSADO_ATE, quem="CT Alfa")[1])
clicar_link(chip("Todas"), "Todas")
confere_cartoes("Todas + CT Alfa", quem="CT Alfa")
confere_lista("Todas + CT Alfa", esperado(quem="CT Alfa")[1])
ir(CAMINHO)
r = _abrir_select("document.querySelector('main button[aria-label=\\'Filtrar por subcentro\\']')")
xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.includes('CT Aluguel'))")
confere("escolhe o subcentro CT Aluguel", r == "ABERTO" and bool(xy), r)
if xy:
    click_at_xy(xy[0], xy[1])
esperar(lambda: "centro=" in url(), 90)
time.sleep(3)
CENTRO_URL = "centro=" + D["centros"]["CT Aluguel"]
confere_cartoes("subcentro", centro="CT Aluguel")
confere_lista("subcentro", esperado(centro="CT Aluguel")[1])
clicar_link(cartao("Vencida"), "clicar em Vencida")
confere("o subcentro continua na URL", CENTRO_URL in url() and "ver=vencida" in url(), url())
confere_cartoes("recorte nao zera os outros", centro="CT Aluguel")
confere_lista("Vencida + subcentro", esperado(centro="CT Aluguel")[0]["Vencida"])
clicar_link(chip("Mês passado"), "periodo com recorte ativo")
confere("o recorte e o subcentro continuam ao escolher o periodo", "ver=vencida" in url() and CENTRO_URL in url(), url())
g = esperado(de=PASSADO_DE, ate=PASSADO_ATE, centro="CT Aluguel")[0]
confere_cartoes("subcentro + periodo + recorte", de=PASSADO_DE, ate=PASSADO_ATE, centro="CT Aluguel")
confere_lista("subcentro + periodo + recorte", g["Vencida"])
FOLHA = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => /^Imprimir( A4| lista)?$/.test(x.innerText.trim())); return a ? a.getAttribute('href') : ''; })()") or ""
ir(FOLHA or "/emporio")
texto = pagina()
confere("a folha segue a tela (recorte, periodo, subcentro)", bool(FOLHA) and all(c["nome"] in texto for c in g["Vencida"]) and not any(c["nome"] in texto for c in CONTAS if c not in g["Vencida"]) and "Subcentro" in texto, texto[:700])
foto("cartoes-folha")

# --- 3 ---------------------------------------------------------------------------------
passo("3. Cada cartao: lista = valor e contagem (extra B)")
for rotulo in ("Vencida", "Vence hoje", "A vencer", "Pago no período"):
    ir(CAMINHO)
    antes_do_clique = cartoes()[rotulo][:2]
    clicar_link(cartao(rotulo), rotulo)
    grupo = esperado()[0][rotulo]
    confere(rotulo + ": o cartao nao muda depois do clique", cartoes()[rotulo][:2] == antes_do_clique, [antes_do_clique, cartoes()[rotulo][:2]])
    confere_lista(rotulo, grupo, pagas=(rotulo == "Pago no período"))
for rotulo in ("Vencida", "Pago no período"):
    ir(CAMINHO + "?de=" + PASSADO_DE + "&ate=" + PASSADO_ATE)
    clicar_link(cartao(rotulo), rotulo + " em Mes passado")
    confere_cartoes("depois do clique em " + rotulo, de=PASSADO_DE, ate=PASSADO_ATE)
    confere_lista(rotulo + " em Mes passado", esperado(de=PASSADO_DE, ate=PASSADO_ATE)[0][rotulo], pagas=(rotulo == "Pago no período"))
ir(CAMINHO + "?aba=pagas&de=" + PASSADO_DE + "&ate=" + PASSADO_ATE)
confere_cartoes("aba Pagas com periodo", de=PASSADO_DE, ate=PASSADO_ATE)
frase = '1 conta sem vencimento ficou fora do "A vencer" deste período.'
confere_quando("aba Pagas com periodo e uma conta sem vencimento: " + frase, lambda: frase in pagina(), 20, lambda: [l for l in pagina().split(chr(10)) if "sem vencimento" in l])

# --- 4 ---------------------------------------------------------------------------------
passo("4. Marcar uma loja (Q596)")
ir(CAMINHO)
antes = {k: v[:2] for k, v in cartoes().items()}
js("document.querySelector('main input[aria-label=\\'Marcar todas as contas de CT Matriz\\']').click()")
da_matriz = [c for c in esperado()[1] if c["loja"] == "CT Matriz"]
total, n = resumo(da_matriz)
frase = str(n) + " marcadas, " + reais(total)
confere("aparece '" + frase + "'", bool(esperar(lambda: frase in pagina(), 10)), (js("(document.querySelector('[data-soma-marcadas]') || {}).innerText") or ""))
confere("marcar nao mexe nos cartoes", {k: v[:2] for k, v in cartoes().items()} == antes, "")
foto("cartoes-marcadas")

# --- 5 ---------------------------------------------------------------------------------
passo("5. Pagas sem datas, buscar, Limpar, voltar (extra B)")
ir(CAMINHO + "?aba=pagas")
buscar("busca-quem-pago", "CT Alfa")
confere("a busca das Pagas nao grava de nem ate", "de=" not in url() and "ate=" not in url(), url())
clicar_link("Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim() === 'Limpar')", "Limpar")
confere("o Limpar tambem nao", "de=" not in url() and "ate=" not in url() and "quem=" not in url(), url())
clicar_link("Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim() === 'Contas')", "aba Contas")
confere("em Contas sem de nem ate", "de=" not in url() and "ate=" not in url(), url())
confere("a vencida antiga continua na lista", any(n == "CT Antiga" for n, _ in linhas_pendentes()), linhas_pendentes())

# --- 6 ---------------------------------------------------------------------------------
passo("6. Editar uma conta avulsa")
confere("abre o Editar", abrir_painel(lambda: editar("CT Futura"), "Editar a conta"), painel()[:200])
preencher("Descrição", "CT Futura renomeada")
enviar_painel()
confere("o painel fecha", bool(esperar(lambda: not painel_aberto(), 90)), painel()[-300:])
confere("a linha mostra a descricao nova", bool(esperar(lambda: any(n == "CT Futura renomeada" for n, _ in linhas_pendentes()), 40)), linhas_pendentes())

# --- 7 ---------------------------------------------------------------------------------
passo("7a. Menu do Dono e aviso de Compras (extra E)")
# O menu guarda no localStorage os subgrupos abertos, e o perfil do Chrome de testes os carrega de rodadas passadas.
js("localStorage.clear()")
ir(CAMINHO)
GRUPO = "Array.from(document.querySelectorAll('nav button[aria-expanded]')).find(b => b.innerText.trim() === 'Compras')"
confere("ha o grupo Compras, fechado fora dele", js("(() => { const b = " + GRUPO + "; return b ? b.getAttribute('aria-expanded') : null; })()") == "false" and "/emporio/compras" not in menu(), menu())
js(GRUPO + ".click()")
time.sleep(1)
confere("abre: Compras, Notas recebidas e Fornecedores", all(h in menu() for h in ("/emporio/compras", "/emporio/compras/notas", "/emporio/fornecedores")), menu())
js(GRUPO + ".click()")
time.sleep(1)
confere("fecha", js(GRUPO + ".getAttribute('aria-expanded')") == "false" and "/emporio/compras/notas" not in menu(), menu())
ir("/emporio/compras/notas")
confere("em Notas recebidas o grupo vem aberto", js(GRUPO + ".getAttribute('aria-expanded')") == "true", "")
estilo = js("Array.from(document.querySelectorAll('nav a[href^=\"/emporio/\"]')).filter(a => ['/emporio/compras', '/emporio/compras/notas', '/emporio/fornecedores'].includes(a.getAttribute('href'))).map(a => [a.getAttribute('href'), a.getAttribute('aria-current'), getComputedStyle(a).backgroundColor, getComputedStyle(a).color, getComputedStyle(a).fontWeight])") or []
ativos = [e for e in estilo if e[0] == "/emporio/compras/notas"]
outros = [e for e in estilo if e[0] != "/emporio/compras/notas"]
confere("so Notas recebidas vem realcado", bool(ativos) and bool(outros) and all(o[1:] != ativos[0][1:] for o in outros), estilo)
foto("dono-menu-compras")
ir(CAMINHO)
confere("abre Adicionar conta", abrir_painel(lambda: clicar("Adicionar conta"), "Descrição"), painel()[:200])
confere("o aviso de Compras com o link", "Comprou um produto que entra no estoque, mesmo sem nota? Lance em Compras: lá a compra gera o estoque e a conta a pagar." in painel() and bool(js("!!" + _PAINEL + ".querySelector('a[href=\"/emporio/compras\"]')")), painel()[:500])
confere("o Dono continua com o Status", "Status" in painel(), "")
fechar()

passo("7b. 390 px, Dono (extra F)")
largura(390, 844)
ir(CAMINHO)
abrir_painel(lambda: editar("CT Antiga"), "Editar a conta")
painel_no_celular("dono-editar-conta")
fechar()
ir(CAMINHO)
abrir_painel(lambda: clicar("Adicionar conta"), "Descrição")
painel_no_celular("dono-adicionar-conta")
fechar()
largura(1280)

# --- 8 ---------------------------------------------------------------------------------
passo("8. Mais contas vencidas que o limite da lista (Q592)")
entrar("muitas")
MUITAS = D["muitas"]
vencidas = [c for c in MUITAS if c["grupo"] == "Vencida"]
futuras = [c for c in MUITAS if c["grupo"] == "Futura"]
ir(CAMINHO)
v = cartoes()
confere("cartao Vencida soma as " + str(len(vencidas)), v["Vencida"][:2] == (reais(resumo(vencidas)[0]), len(vencidas)), v["Vencida"])
confere("cartao A vencer soma as " + str(len(futuras)), v["A vencer"][:2] == (reais(resumo(futuras)[0]), len(futuras)), v["A vencer"])
clicar_link(cartao("A vencer"), "A vencer com muitas vencidas")
confere_lista("A vencer com muitas vencidas", futuras)
confere("sem aviso de lista cortada no A vencer", not js("!!document.querySelector('[data-lista-cortada]')"), "")
foto("muitas-a-vencer")
ir(CAMINHO)
clicar_link(cartao("Vencida"), "Vencida com mais de 200")
linhas = linhas_pendentes()
aviso = (js("(document.querySelector('[data-lista-cortada]') || {}).innerText") or "")
confere("Vencida mostra 200 linhas", len(linhas) == 200, len(linhas))
confere("e avisa que a lista foi cortada em 200", "a lista foi cortada no limite de 200 linhas" in aviso, aviso)
confere("o cartao continua somando todas", cartoes()["Vencida"][:2] == (reais(resumo(vencidas)[0]), len(vencidas)), cartoes()["Vencida"])
foto("muitas-vencida")

# --- 9 ---------------------------------------------------------------------------------
passo("9. Mais de 200 comissoes do Vendeu, Pagou contam como uma linha (Q649, Q650)")
entrar("linhas")
L = D["linhas"]
NOME_DA_AVULSA = L["avulsa"]
TOTAL_DE_CONTAS = L["comissoes"] + 1
total_das_comissoes = reais(L["comissoes"] * L["valor_da_comissao"])
total_geral = reais(L["comissoes"] * L["valor_da_comissao"] + L["valor_da_avulsa"])
GRUPO_DA_LISTA = "Array.from(document.querySelectorAll('main tbody button[aria-expanded]')).find(b => b.innerText.includes('CL Comissão'))"
AVULSA = "document.querySelector('main tbody input[aria-label=\\'Marcar " + NOME_DA_AVULSA + "\\']')"
COMISSOES = "document.querySelectorAll('main tbody input[aria-label=\\'Marcar CL Comissão\\']').length"
MARCADAS = "Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim().startsWith('Imprimir marcadas'))"


def href_de(expr):
    return js("(() => { const a = " + expr + "; return a ? a.getAttribute('href') : ''; })()") or ""


def linhas_da_folha(nome):
    return js("Array.from(document.querySelectorAll('tbody tr')).filter(tr => tr.cells.length >= 4 && tr.cells[0].innerText.split('\\n')[0].trim() === " + repr(nome) + ").length")


ir(CAMINHO)
confere_quando("a conta " + NOME_DA_AVULSA + " aparece na lista sem filtro", lambda: js("!!" + AVULSA), 20)
confere("sem aviso de lista cortada", not js("!!document.querySelector('[data-lista-cortada]')"), js("(document.querySelector('[data-lista-cortada]') || {}).innerText"))
frase = "CL Comissão · " + str(L["comissoes"]) + " contas · " + total_das_comissoes
confere_quando("o grupo mostra " + frase, lambda: frase in pagina(), 20, lambda: (js("(" + GRUPO_DA_LISTA + " || {}).innerText") or ""))
js("(() => { const t = document.querySelector('main table'); if (t) t.scrollIntoView({ block: 'center' }); })()")
time.sleep(0.8)
foto("linhas-lista")
# Antes da hidratacao o clique se perde: repete enquanto o grupo estiver fechado.
esperar(lambda: js("(() => { const b = " + GRUPO_DA_LISTA + "; if (!b) return false; if (b.getAttribute('aria-expanded') === 'true') return true; b.click(); return false; })()"), 20)
confere_quando("aberto, o grupo lista as " + str(L["comissoes"]) + " comissoes", lambda: js(COMISSOES) == L["comissoes"], 20, lambda: js(COMISSOES))
frase = "Total geral · " + str(TOTAL_DE_CONTAS) + " contas"
confere_quando("o total geral soma as " + str(TOTAL_DE_CONTAS) + " contas: " + total_geral, lambda: frase in pagina() and total_geral in pagina().split(frase)[1][:40], 20, lambda: pagina()[-300:])
folha = href_de("Array.from(document.querySelectorAll('main a')).find(x => /^Imprimir( A4| lista)?$/.test(x.innerText.trim()))")
ir(folha or "/emporio")
texto = pagina()
confere("a folha sem filtro traz a " + NOME_DA_AVULSA + " e nao avisa corte", bool(folha) and linhas_da_folha(NOME_DA_AVULSA) == 1 and linhas_da_folha("CL Comissão") == L["comissoes"] and "cortada" not in texto, [linhas_da_folha(NOME_DA_AVULSA), linhas_da_folha("CL Comissão"), texto[:300]])
js("window.scrollTo(0, document.body.scrollHeight)")
time.sleep(0.8)
foto("linhas-folha")

ir(CAMINHO)
marcou = esperar(lambda: js("(() => { const i = " + AVULSA + "; if (!i) return false; if (!i.checked) i.click(); return !!(" + MARCADAS + "); })()"), 20)
so_uma = href_de(MARCADAS) if marcou else ""
if so_uma:
    ir(so_uma)
texto = pagina()
confere("a folha so das marcadas traz a " + NOME_DA_AVULSA, bool(so_uma) and linhas_da_folha(NOME_DA_AVULSA) == 1 and linhas_da_folha("CL Comissão") == 0 and "Só a 1 conta marcada" in texto, [so_uma[-60:], texto[:300]])

ir(CAMINHO)
TODAS = "Array.from(document.querySelectorAll('main label')).find(x => x.innerText.trim() === 'Marcar todas')"
frase = str(TOTAL_DE_CONTAS) + " marcadas, " + total_geral
# Antes da hidratacao o clique se perde: repete enquanto a contagem nao aparecer.
esperar(lambda: js("(() => { const l = " + TODAS + "; if (!l) return false; const i = l.querySelector('input'); if (!document.querySelector('[data-soma-marcadas]')) { if (i.checked) i.click(); i.click(); return false; } return true; })()"), 40)
MAXIMO = 500  # Q652
DEMAIS = "Só dá para imprimir até " + str(MAXIMO) + " marcadas. Para a lista toda, use Imprimir."
AVISO = "document.querySelector('[data-marcadas-demais]')"
confere_quando("marcadas acima de " + str(MAXIMO) + ", a lista explica e nao oferece a folha", lambda: frase in pagina() and (js("(" + AVISO + " || {}).innerText") or "").strip() == DEMAIS and not js("!!(" + MARCADAS + ")"), 20, lambda: [js("(" + AVISO + " || {}).innerText"), href_de(MARCADAS)[:80], pagina()[-200:]])

largura(390, 844)
# O convite de instalar o app, do perfil de testes, taparia a foto.
js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim() === 'Agora não'); if (b) b.click(); })()")
PAGAR = "Array.from(document.querySelectorAll('main button')).find(b => b.innerText.trim().startsWith('Pagar selecionadas'))"
MEDIDA = "(() => { const a = " + AVISO + ", b = " + PAGAR + "; if (!a || !b) return null; b.scrollIntoView({ block: 'center' }); const p = a.getBoundingClientRect(), r = b.getBoundingClientRect(); const alvo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { janela: window.innerWidth, pagina: document.documentElement.scrollWidth, aviso: [Math.round(p.left), Math.round(p.right), Math.round(p.height)], cortado: a.scrollWidth - a.clientWidth, pagar: [Math.round(r.left), Math.round(r.right)], tocavel: !!alvo && (alvo === b || b.contains(alvo)) }; })()"
time.sleep(0.8)
m = js(MEDIDA)
confere("a 390 px o aviso e legivel, o Pagar cabe na tela e a pagina nao rola de lado", bool(m) and m["janela"] == 390 and m["pagina"] <= 390 and m["aviso"][0] >= 0 and m["aviso"][1] <= 390 and m["aviso"][2] > 0 and m["cortado"] <= 1 and m["pagar"][0] >= 0 and m["pagar"][1] <= 390 and m["tocavel"], m)
foto("linhas-marcadas-390")
largura(1280)

esperar(lambda: js("(() => { const b = " + GRUPO_DA_LISTA + "; if (!b) return false; if (b.getAttribute('aria-expanded') === 'true') return true; b.click(); return false; })()"), 30)
esperar(lambda: js(COMISSOES) == L["comissoes"], 40)
a_tirar = TOTAL_DE_CONTAS - MAXIMO
js("Array.from(document.querySelectorAll('main tbody input[aria-label=\\'Marcar CL Comissão\\']')).slice(0, " + str(a_tirar) + ").forEach(i => { if (i.checked) i.click() })")
rotulo = "Imprimir marcadas (" + str(MAXIMO) + ")"
confere_quando("com " + str(MAXIMO) + " marcadas o link volta", lambda: (js("(" + MARCADAS + " || {}).innerText") or "").strip() == rotulo and not js("!!" + AVISO), 30, lambda: [js("(" + MARCADAS + " || {}).innerText"), js("(document.querySelector('[data-soma-marcadas]') || {}).innerText")])
das_500 = href_de(MARCADAS)
if das_500:
    ir(das_500, 120)
texto = pagina()
confere("a folha das " + str(MAXIMO) + " marcadas abre", bool(das_500) and linhas_da_folha(NOME_DA_AVULSA) == 1 and linhas_da_folha("CL Comissão") == MAXIMO - 1 and "Só as " + str(MAXIMO) + " contas marcadas" in texto, [len(das_500), linhas_da_folha("CL Comissão"), texto[:300]])
print("   URL da folha das marcadas: " + str(len(das_500)) + " caracteres")
