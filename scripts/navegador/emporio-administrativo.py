# Validacao viva da funcao Administrativo (Q624 a Q631):
#
#   1. menu, Inicio e o A pagar do Administrativo e do Fiscal (Q629)
#   2. enderecos que voltam ao Inicio
#   3. Caixa antes de abrir: nenhum saldo na tela, no HTML nem na API (Q628)
#   4. abertura as cegas, sangria, movimentos so dele, relatorio alheio nao abre
#   5. venda em dinheiro e em cartao, fiado recebido, encerrar o proprio turno
#   6. A pagar, Compras e Gestao de Maquinas sem pagar no ato (Q627)
#   7. Dono na Equipe: cadastrar com chaves e reabrir a edicao sem recarregar
#   8. 390 px: o Caixa, o painel de abrir o turno e o A pagar
#
# cenario: scripts/_cenario-emporio-fiscal.ts
# sessao: adm fc-adm@teste.local
# sessao: dono fc-dono@teste.local
# sessao: fiscal fc-fiscal@teste.local
import base64
import json
import os
import re
import tempfile

NBSP = chr(160)
FOTOS = os.environ.get("TIBE_FOTOS", "")
with open(os.path.join(tempfile.gettempdir(), "tibe-fc", "dados.json"), encoding="utf-8") as f:
    D = json.load(f)

_PAINEL = "document.querySelector('[role=dialog]')"
FRASE_ALHEIO = "Só quem abriu confere, sangra e encerra este caixa."
# Os saldos que o Administrativo nao pode receber: os cinco do cenario (o do Vendedor ja com a venda de 40) e a soma
# das gavetas da Matriz. Em reais como a tela escreve, e em numero/centavos como viriam no HTML ou na API.
S = D["saldos"]
_DO_VENDEDOR = round(S["gavetaDoVendedor"] + 40, 2)
_SOMA_MATRIZ = round(40 + _DO_VENDEDOR + S["gavetaLivre"], 2)
VALORES = [_DO_VENDEDOR, S["gavetaDoVendedor"], S["gavetaLivre"], S["gavetaLoja2"], S["gerencia"], S["conta"], _SOMA_MATRIZ]


def br(v):
    return "{:,.2f}".format(v).replace(",", "#").replace(".", ",").replace("#", ".")


def pagina():
    return (js("(document.querySelector('main') || document.body).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = " + _PAINEL + "; return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def vazou(menos=()):
    """Os saldos proibidos achados no texto da tela ou no HTML inteiro (com o payload do servidor)."""
    texto = (js("document.body.innerText") or "").replace(NBSP, " ")
    html = js("document.documentElement.outerHTML") or ""
    achados = []
    for v in VALORES:
        if v in menos:
            continue
        if br(v) in texto:
            achados.append("tela " + br(v))
        for forma in ("%.2f" % v, str(int(round(v * 100)))):
            m = re.search(r"(?<![A-Za-z0-9_.\-])" + re.escape(forma) + r"(?![A-Za-z0-9_\-])", html)
            if m:
                achados.append("html " + forma + " em ..." + html[max(0, m.start() - 60):m.end() + 20] + "...")
    return achados


def foto(nome):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        dados = cdp("Page.captureScreenshot", format="png")["data"]
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(dados))


def ir_solto(caminho):
    """Como o ir(), sem exigir <main>: o "nao encontrado" da folha impressa nao tem."""
    js("window.__tibe_ir = 1; setTimeout(() => { location.href = " + repr(BASE + caminho) + " }, 50)")
    time.sleep(1.5)
    esperar(lambda: js("!window.__tibe_ir && document.readyState === 'complete' && !!(document.querySelector('main') || /could not be found/.test(document.body.innerText))"), 180)
    time.sleep(2.5)
    print("  abriu " + caminho)


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.2)


def controles(seletor="main"):
    return js("Array.from(document.querySelectorAll(" + repr(seletor + " button, " + seletor + " a") + ")).map(e => e.innerText.trim()).filter(Boolean)") or []


def linha(texto):
    """Os controles da linha da tabela que tem `texto` (None sem a linha)."""
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(texto) + ")); return tr ? Array.from(tr.querySelectorAll('button,a')).map(e => e.innerText.trim()).filter(Boolean) : null; })()")


def texto_da_linha(texto):
    return (js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(texto) + ")); return tr ? tr.innerText : ''; })()") or "").replace(NBSP, " ")


def clicar_na_linha(texto, rotulo):
    return bool(js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(texto) + ")); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def abrir_painel(clicou, texto):
    """Repete o clique ate o painel aparecer (antes da hidratacao o clique se perde)."""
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


def fechou():
    return bool(esperar(lambda: not painel_aberto(), 90))


def opcoes_do_select(rotulo):
    _abrir_select("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()")
    opcoes = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())") or []
    press_key("Escape")
    time.sleep(0.6)
    return opcoes


def caixa_js(loja, caixa):
    """Expressao do item (li) do caixa `caixa` dentro do cartao da loja."""
    return "(() => { const h = Array.from(document.querySelectorAll('main h3')).find(x => x.innerText.trim() === " + repr(loja) + "); const c = h && h.parentElement.parentElement; return c && Array.from(c.querySelectorAll('li')).find(li => li.querySelector('p').innerText.startsWith(" + repr(caixa) + ")); })()"


def caixa_texto(loja, caixa):
    return (js("(() => { const li = " + caixa_js(loja, caixa) + "; return li ? li.innerText : ''; })()") or "").replace(NBSP, " ")


def caixa_botoes(loja, caixa):
    return js("(() => { const li = " + caixa_js(loja, caixa) + "; return li ? Array.from(li.querySelectorAll('button')).map(b => b.innerText.trim()) : null; })()")


def caixa_clicar(loja, caixa, rotulo):
    return bool(js("(() => { const li = " + caixa_js(loja, caixa) + "; const b = li && Array.from(li.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def abas_da_tela():
    return js("Array.from(document.querySelectorAll('main a[href*=\"/emporio/caixa?\"], main a[href*=\"/emporio/financeiro/pagar\"]')).map(a => a.innerText.trim()).filter(Boolean)") or []


def preencher_aria(aria, valor):
    return js("(() => { const el = Array.from(document.querySelectorAll('input')).find(i => i.getAttribute('aria-label') === " + repr(aria) + "); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def adicionar_produto():
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.includes('MAQ Filtro FC') && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()"))


def vender(forma_botao, forma_campo):
    ir("/emporio/vender")
    if js("!!Array.from(document.querySelectorAll('main label')).find(l => l.innerText.replace('*','').trim() === 'Loja')"):
        confere("escolhe a FC Matriz no balcao", escolher("Loja", "FC Matriz") is True)
    confere("busca o produto", preencher_aria("Buscar produto", "MAQ Filtro") != "SEM CAMPO")
    confere("adiciona o produto", bool(esperar(adicionar_produto, 20)))
    confere("escolhe o cliente", escolher_cliente("FC Cliente") is True)
    confere("tem o botao " + forma_botao, bool(esperar(lambda: clicar(forma_botao), 20)), pagina()[-400:])
    time.sleep(1.5)
    r = preencher_aria(forma_campo, "40")
    confere("preenche o valor do pagamento", r != "SEM CAMPO", r)
    time.sleep(2)
    tela = pagina()
    confere("o balcao usa o Caixa 3 (o dele), aberto", "Caixa 3" in tela and "Abrir o caixa" not in controles(), tela[:500])
    js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.includes('Fechar a venda')); if (b) b.click(); })()")
    ok = bool(esperar(lambda: "Venda registrada" in pagina(), 90))
    confere("a venda com " + forma_botao + " e registrada", ok, pagina()[-700:])
    return tela


def painel_no_celular(nome):
    sobra_pagina = js("document.documentElement.scrollWidth - window.innerWidth")
    sobra = js("(() => { const d = " + _PAINEL + "; return Math.max(0, ...[d, ...d.querySelectorAll('div,form')].filter(e => getComputedStyle(e).overflowX !== 'visible').map(e => e.scrollWidth - e.clientWidth)); })()")
    confere(nome + " a 390 px: nem a pagina nem o painel rolam de lado", (sobra_pagina or 0) <= 0 and (sobra or 0) <= 1, [sobra_pagina, sobra])
    caixa = js("(() => { const b = " + _PAINEL + ".querySelector('button[type=submit]'); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), window.innerWidth, window.innerHeight]; })()")
    confere(nome + " a 390 px: o botao de salvar cabe na tela", bool(caixa) and caixa[0] >= 0 and caixa[1] <= caixa[4] and caixa[2] >= 0 and caixa[3] <= caixa[5], caixa)


# Toda resposta 4xx ou 5xx que a tela receber fica anotada (um formulario pode engolir um 403).
cdp("Page.enable")
cdp("Page.addScriptToEvaluateOnNewDocument", source="(() => { const f = window.fetch; window.fetch = async (...a) => { const r = await f(...a); if (r.status >= 400) { const u = typeof a[0] === 'string' ? a[0] : (a[0].url || String(a[0])); const l = JSON.parse(sessionStorage.getItem('recusas') || '[]'); l.push(r.status + ' ' + ((a[1] && a[1].method) || 'GET') + ' ' + u.replace(location.origin, '') + ' @ ' + location.pathname); sessionStorage.setItem('recusas', JSON.stringify(l)); } return r; }; })()")

MENU_DO_FISCAL = ["/emporio", "/emporio/vendas", "/emporio/orcamentos", "/emporio/franqueados", "/emporio/vendedores", "/emporio/produtos", "/emporio/estoque", "/emporio/transferencias", "/emporio/compras", "/emporio/compras/notas", "/emporio/fornecedores", "/emporio/maquinas-usadas", "/emporio/financeiro/pagar", "/emporio/estabelecimentos"]
MENU_DO_ADM = MENU_DO_FISCAL + ["/emporio/vender", "/emporio/clientes", "/emporio/fiado", "/emporio/caixa"]

# --- 1 ---------------------------------------------------------------------------------
passo("1. Menu e Inicio do Fiscal e do Administrativo (Q629)")
largura(1280)
for sessao, esperado in (("fiscal", MENU_DO_FISCAL), ("adm", MENU_DO_ADM)):
    entrar(sessao)
    onde = ir("/emporio")
    confere(sessao + ": o Inicio abre", onde == "/emporio", onde)
    abrir_subgrupos()
    hrefs = sorted(set(h for h in menu() if h.startswith("/emporio")))
    confere(sessao + ": o menu e exatamente o esperado", hrefs == sorted(esperado), {"sobra": sorted(set(hrefs) - set(esperado)), "falta": sorted(set(esperado) - set(hrefs))})
    confere(sessao + ": o menu tem 'A pagar'", bool(js("Array.from(document.querySelectorAll('nav a')).some(a => a.innerText.trim() === 'A pagar')")))
    cartoes = js("Array.from(document.querySelectorAll('main a[href=\"/emporio/financeiro/pagar\"]')).map(a => a.innerText.trim())") or []
    confere(sessao + ": o Inicio oferece A pagar", len(cartoes) >= 1, [cartoes, texto_principal(500)])
foto("adm-inicio")
confere("o Inicio do Administrativo nao mostra saldo", vazou() == [], vazou())
confere("o Inicio do Administrativo nao fala em saldo nem em gerencia", not any(t in pagina().lower() for t in ("saldo", "gerência")), pagina()[:900])
ir("/meu-dia")
confere("o Meu Dia do Administrativo nao mostra saldo nem 'Pagar fulano'", vazou() == [] and "Pagar " not in pagina(), [vazou(), pagina()[:500]])

# --- 2 ---------------------------------------------------------------------------------
passo("2. Enderecos fechados")
for caminho in ["/emporio/financeiro", "/emporio/financeiro/receber", "/emporio/financeiro/aprovacoes", "/emporio/financeiro/encontro-de-contas", "/emporio/financeiro/fechamentos", "/emporio/centros-de-custo", "/emporio/estatisticas", "/emporio/equipe", "/emporio/historico", "/emporio/configuracoes"]:
    onde = ir(caminho)
    confere(caminho + " volta ao Inicio", onde == "/emporio" and not eh_404(), onde)
# As telas de dentro do Caixa devolvem ao Caixa quem nao cuida do dinheiro (como ja faziam na main).
for caminho in ["/emporio/caixa/extrato", "/emporio/caixa/conciliacao", "/emporio/caixa/entre-empresas"]:
    onde = ir(caminho)
    confere(caminho + " volta ao Caixa, sem saldo", onde == "/emporio/caixa" and "Caixas de cada loja" in pagina() and vazou() == [], [onde, vazou()])

# --- 3 ---------------------------------------------------------------------------------
passo("3. Caixa antes de abrir")
onde = ir("/emporio/caixa")
confere("o Caixa abre", onde == "/emporio/caixa" and "Caixas de cada loja" in pagina(), onde)
confere("nenhum saldo do cenario na tela nem no HTML", vazou() == [], vazou())
confere("nada de 'na gaveta', 'Com a gerência' nem 'Vendas do turno'", not any(t in pagina() for t in ("na gaveta", "Com a gerência", "Vendas do turno")), pagina()[:900])
abas = abas_da_tela()
confere("as abas sao Gavetas, A receber e Movimentos", [a for a in abas if a in ("Gavetas", "Contas", "A receber", "Transferências", "Movimentos")] == ["Gavetas", "A receber", "Movimentos"], abas)
alheio = caixa_texto("FC Matriz", "Caixa 2")
confere("o turno do Vendedor mostra 'Aberto por FC Vendedor' e a frase", "Aberto por FC Vendedor" in alheio and FRASE_ALHEIO in alheio, alheio)
confere("no caixa do Vendedor nao ha botao nenhum de acao", caixa_botoes("FC Matriz", "Caixa 2") == [], caixa_botoes("FC Matriz", "Caixa 2"))
confere("no caixa do Dono, a mesma coisa", FRASE_ALHEIO in caixa_texto("FC Matriz", "Caixa 1") and caixa_botoes("FC Matriz", "Caixa 1") == [], [caixa_texto("FC Matriz", "Caixa 1"), caixa_botoes("FC Matriz", "Caixa 1")])
confere("os caixas fechados das duas lojas oferecem so Abrir", caixa_botoes("FC Matriz", "Caixa 3") == ["Abrir"] and caixa_botoes("FC Filial", "Caixa 1") == ["Abrir"], [caixa_botoes("FC Matriz", "Caixa 3"), caixa_botoes("FC Filial", "Caixa 1")])
foto("adm-caixa-antes")
corpo = json.dumps([api("GET", "/api/v1/emporio/cash"), api("GET", "/api/v1/emporio/cash/registers?establishment_id=" + D["loja"]), api("GET", "/api/v1/emporio/cash/sessions")])
na_api = [v for v in VALORES if re.search(r"(?<![A-Za-z0-9_.])" + re.escape(("%.2f" % v).rstrip("0").rstrip(".")) + r"(?![A-Za-z0-9_])", corpo)]
confere("a API do caixa nao entrega nenhum saldo", na_api == [] and '"status": 200' in corpo, [na_api, corpo[:300]])

# --- 4 ---------------------------------------------------------------------------------
passo("4. Abertura as cegas, sangria e movimentos")
confere("abre o painel do Caixa 3", abrir_painel(lambda: caixa_clicar("FC Matriz", "Caixa 3", "Abrir"), "Troco contado"), painel()[:200])
confere("o painel nao diz o que o sistema espera", "O sistema espera" not in painel() and br(S["gavetaLivre"]) not in painel(), painel())
preencher("Troco contado (R$)", "5,00")
enviar_painel()
rec = esperar(lambda: erro_do_campo("Motivo da diferença"), 90) or ""
confere("contagem errada: a recusa aparece embaixo do motivo", "não bate com o esperado" in rec and painel_aberto(), [rec, painel()[-400:]])
time.sleep(1)
foco = js("(() => { const a = document.activeElement; const l = a && a.id && document.querySelector('label[for=\"' + a.id + '\"]'); return l ? l.innerText.replace('*','').trim() : (a ? a.tagName : ''); })()")
confere("o foco esta no campo do motivo", foco == "Motivo da diferença", foco)
confere("a recusa nao diz o valor esperado nem a diferenca", br(S["gavetaLivre"]) not in painel() and br(round(S["gavetaLivre"] - 5, 2)) not in painel(), painel())
foto("adm-abertura-recusada")
preencher("Troco contado (R$)", "333,33")
enviar_painel()
confere("com a contagem certa o caixa abre", fechou(), painel()[-300:])
confere("o Caixa 3 mostra o saldo dele", bool(esperar(lambda: "na gaveta: R$ 333,33" in caixa_texto("FC Matriz", "Caixa 3"), 60)), caixa_texto("FC Matriz", "Caixa 3"))
confere("'na gaveta' so aparece no caixa dele", pagina().count("na gaveta:") == 1, pagina()[:900])
confere("o caixa dele tem Sangria, Conferir e Encerrar", all(b in (caixa_botoes("FC Matriz", "Caixa 3") or []) for b in ("Sangria", "Conferir", "Encerrar")), caixa_botoes("FC Matriz", "Caixa 3"))
ir("/emporio/caixa")
confere("aberto o dele, os outros saldos seguem fora", vazou(menos=(S["gavetaLivre"],)) == [], vazou(menos=(S["gavetaLivre"],)))
foto("adm-caixa-turno-aberto")
confere("abre a Sangria", abrir_painel(lambda: caixa_clicar("FC Matriz", "Caixa 3", "Sangria"), "Valor retirado"), painel()[:200])
time.sleep(5)
confere("a sangria le os destinos sem erro", "Não foi possível ler as contas" not in painel(), painel())
preencher("Valor retirado (R$)", "10,00")
enviar_painel()
confere("a sangria fecha o painel", fechou(), painel()[-300:])
confere("o saldo passa a R$ 323,33", bool(esperar(lambda: "323,33" in caixa_texto("FC Matriz", "Caixa 3"), 60)), caixa_texto("FC Matriz", "Caixa 3"))
ir("/emporio/caixa?aba=movimentos")
movs = js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText)") or []
confere("Movimentos traz so a sangria dele", len(movs) == 1 and "10,00" in movs[0].replace(NBSP, " ") and "Só os movimentos do seu turno." in pagina(), movs)
confere("nenhum saldo alheio nos Movimentos", vazou(menos=(S["gavetaLivre"],)) == [], vazou(menos=(S["gavetaLivre"],)))
ir("/emporio/caixa?aba=receber")
confere("a aba A receber nao traz saldo nem cartao a receber", vazou() == [] and "A receber do cartão" not in pagina(), [vazou(), pagina()[:300]])
ir_solto("/emporio/imprimir/turno/" + D["turnoVendedor"])
confere("o relatorio do turno do Vendedor nao e encontrado", eh_404() and "FECHAMENTO" not in pagina(), pagina()[:300])

# --- 5 ---------------------------------------------------------------------------------
passo("5. Vender em dinheiro e em cartao, receber fiado")
vender("+ Dinheiro", "Valor em Dinheiro (R$)")
foto("adm-venda-dinheiro")
confere("o balcao nao mostra saldo alheio", vazou(menos=(S["gavetaLivre"],)) == [], vazou(menos=(S["gavetaLivre"],)))
tela = vender("+ FC Cartao Credito", "Valor em FC Cartao Credito (R$)")
confere("o balcao nao reclama das formas de cartao", "Não foi possível carregar as formas" not in tela, tela[-500:])

ir("/emporio/vender")
if js("!!Array.from(document.querySelectorAll('main label')).find(l => l.innerText.replace('*','').trim() === 'Loja')"):
    lojas = opcoes_do_select("Loja")
    confere("o seletor de loja do balcao traz as duas", sorted(lojas) == ["FC Filial", "FC Matriz"], lojas)
else:
    confere("o balcao tem seletor de loja", False, pagina()[:300])

ir("/emporio/fiado")
confere("o Fiado lista o FC Cliente", linha("FC Cliente") is not None, pagina()[:400])
confere("abre o Receber", abrir_painel(lambda: clicar_na_linha("FC Cliente", "Receber"), "Receber fiado"), [linha("FC Cliente"), painel()[:200]])
preencher("Valor recebido (R$)", "20,00")
confere("como pagou: dinheiro", "Dinheiro" in painel(), painel()[:500])
confere("escolhe a loja que recebe", escolher("Loja que recebe", "FC Matriz") is True)
time.sleep(2)
enviar_painel()
confere("o fiado e recebido e o painel fecha", fechou(), painel()[-600:])
ir("/emporio/caixa")
confere("o saldo do caixa dele soma venda e fiado: R$ 383,33", "383,33" in caixa_texto("FC Matriz", "Caixa 3"), caixa_texto("FC Matriz", "Caixa 3"))
confere("abre o Encerrar", abrir_painel(lambda: caixa_clicar("FC Matriz", "Caixa 3", "Encerrar"), "Valor contado"), painel()[:200])
preencher("Valor contado (R$)", "383,33")
enviar_painel()
confere("o encerramento mostra o relatorio", bool(esperar(lambda: "Relatório A4" in painel(), 90)), painel()[-300:])
href = js("(() => { const a = Array.from(document.querySelectorAll('[role=dialog] a')).find(x => x.innerText.trim() === 'Relatório A4'); return a ? a.getAttribute('href') : ''; })()") or ""
clicar("Concluir")
fechou()
confere("encerrado, o caixa volta a Fechado sem saldo", bool(esperar(lambda: "Fechado" in caixa_texto("FC Matriz", "Caixa 3") and "na gaveta" not in caixa_texto("FC Matriz", "Caixa 3"), 60)), caixa_texto("FC Matriz", "Caixa 3"))
if href:
    ir(href)
    confere("o relatorio do proprio turno abre", not eh_404() and "FECHAMENTO DE CAIXA" in pagina(), pagina()[:300])

# --- 6 ---------------------------------------------------------------------------------
passo("6. A pagar, Compras e Gestao de Maquinas")
ir("/emporio/financeiro/pagar")
abas = [t for t in controles() if t in ("Contas", "Pagas", "Despesas fixas", "Vendeu, Pagou")]
confere("so as abas Contas e Pagas", abas == ["Contas", "Pagas"], abas)
confere("sem Pagar na tela", not any(t.startswith("Pagar") for t in controles()), controles())
confere("a conta do Dono mostra 'Lançada por FC Dono'", "Lançada por FC Dono" in texto_da_linha("FC Conta do Dono"), texto_da_linha("FC Conta do Dono"))
confere("a conta do Dono nao oferece editar nem arquivar", [t for t in (linha("FC Conta do Dono") or ["SEM LINHA"]) if t in ("Editar", "Arquivar", "Pagar", "SEM LINHA")] == [], linha("FC Conta do Dono"))
confere("abre Adicionar conta", abrir_painel(lambda: clicar("Adicionar conta"), "Descrição"), painel()[:200])
rotulos = js("Array.from(" + _PAINEL + ".querySelectorAll('label')).map(l => l.innerText.replace('*','').trim())") or []
confere("o painel nao tem Status", "Status" not in rotulos and "Vencimento" in rotulos, rotulos)
confere("escolhe a loja", escolher("Loja", "FC Matriz") is True)
preencher("Descrição", "FC Conta do Adm")
js("(() => { const d = " + _PAINEL + "; const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Subcentro'); const b = l && document.getElementById(l.htmlFor); if (b) b.click(); })()")
time.sleep(1)
js("(() => { const o = Array.from(document.querySelectorAll('[role=listbox] [role=option]')).find(x => x.innerText.includes('FC Limpeza')); if (o) o.click(); })()")
time.sleep(0.8)
preencher("Valor", "45,00")
confere("escolhe Outros", escolher("Destinatário", "Outros") is True)
preencher("Nome de Outros", "FC Diarista")
enviar_painel()
confere("a conta e criada", fechou(), painel()[-300:])
esperar(lambda: linha("FC Conta do Adm") is not None, 60)
confere("a linha dele mostra 'Lançada por FC Administrativo'", "Lançada por FC Administrativo" in texto_da_linha("FC Conta do Adm"), texto_da_linha("FC Conta do Adm"))
confere("a conta dele tem Editar e Arquivar, sem Pagar", [t for t in (linha("FC Conta do Adm") or []) if t in ("Editar", "Arquivar", "Pagar", "Prever", "Corrigir valor")] == ["Editar", "Arquivar"], linha("FC Conta do Adm"))
foto("adm-a-pagar")

passo("6b. Compra e nota de mercadoria dizem quem lancou")
hoje = time.strftime("%Y-%m-%d")
vence = time.strftime("%Y-%m-%d", time.localtime(time.time() + 30 * 86400))
ITEM = {"emporio_product_id": D["produto"], "presentation_id": D["apresentacao"]}
r = api("POST", "/api/v1/emporio/purchases", {"operation_key": "adm-compra-" + str(int(time.time())), "establishment_id": D["loja"], "supplier_id": D["fornecedor"], "purchased_at": hoje, "received": True, "items": [dict(ITEM, quantity=1, item_total=57)], "payment": {"kind": "a_prazo", "due_date": vence}})
confere("o Administrativo lanca uma compra a prazo", r["status"] in (200, 201), r)
r = api("POST", "/api/v1/emporio/received-invoices/" + D["notas"]["8001"] + "/launch", {"establishment_id": D["loja"], "purchased_at": hoje, "received": True, "items": [dict(ITEM, item_number=1, destination="mercadoria")], "payment": {"kind": "parcelas", "installments": [{"due_date": vence, "amount": 80}]}})
confere("o Administrativo lanca uma nota de mercadoria a prazo", r["status"] in (200, 201), r)
ir("/emporio/financeiro/pagar")
for valor, quem, oque in (("57,00", "FC Administrativo", "a compra dele"), ("80,00", "FC Administrativo", "a nota de mercadoria dele"), ("51,00", "FC Fiscal", "a compra do Fiscal"), ("53,00", "FC Dono", "a compra do Dono")):
    confere(oque + " mostra 'Lançada por " + quem + "'", "Lançada por " + quem in texto_da_linha(valor), texto_da_linha(valor) or pagina()[-600:])
foto("adm-a-pagar-lancada-por")

ir("/emporio/compras")
confere("abre Compra sem nota", abrir_painel(lambda: clicar("Compra sem nota"), "Forma de pagamento"), painel()[:200])
formas = opcoes_do_select("Forma de pagamento")
confere("a Compra sem nota nao oferece À vista", formas == ["A prazo", "Parcelada"], formas)
lojas = opcoes_do_select("Loja")
confere("a Compra sem nota oferece as duas lojas", sorted(lojas) == ["FC Filial", "FC Matriz"], lojas)
fechar()


def formas_da_maquina():
    ir("/emporio/maquinas-usadas")
    if not abrir_painel(lambda: clicar("Nova máquina"), "Como a máquina entrou"):
        return "SEM PAINEL", []
    js("(() => { const i = " + _PAINEL + ".querySelector('input[name=entry_mode][value=purchase]'); if (i) i.click(); })()")
    esperar(lambda: "Forma de pagamento" in painel(), 20)
    formas = opcoes_do_select("Forma de pagamento")
    lojas = opcoes_do_select("Loja")
    fechar()
    return formas, lojas


formas, lojas = formas_da_maquina()
confere("Administrativo: a maquina comprada nao oferece À vista", formas == ["A prazo", "Parcelada"], formas)
confere("Administrativo: a maquina pode ser de qualquer das duas lojas", sorted(lojas) == ["FC Filial", "FC Matriz"], lojas)
recusas = js("JSON.parse(sessionStorage.getItem('recusas') || '[]')") or []
print("  recusas HTTP vistas pelo Administrativo: " + json.dumps(recusas))
confere("o Administrativo nao levou 403 nem 500 em nenhuma tela", not any(r.startswith(("403", "500")) for r in recusas), recusas)

# --- 7 ---------------------------------------------------------------------------------
passo("7. Dono: Equipe, e a maquina continua com À vista")
entrar("dono")
formas, _ = formas_da_maquina()
confere("Dono: a maquina comprada continua com À vista", formas == ["À vista", "A prazo", "Parcelada"], formas)
# Controle: o mesmo detector de saldos tem de achar os valores na tela de quem pode ver.
ir("/emporio/caixa?aba=gavetas")
achados = vazou()
confere("controle: para o Dono o detector de saldos acha valores", len(achados) >= 4, achados[:6])
ir("/emporio/equipe")
confere("abre Cadastrar pessoa", abrir_painel(lambda: clicar("Cadastrar pessoa"), "Função"), painel()[:200])
EMAIL_NOVO = "fc-adm-novo-" + str(int(time.time())) + "@teste.local"
preencher("Nome", "FC Adm Novo")
preencher("Email", EMAIL_NOVO)
r = escolher("Função", "Administrativo")
confere("a funcao Administrativo existe", r is True, r)
time.sleep(1)
confere("a descricao da funcao aparece", "consulta o fiado e opera o caixa da loja. Não paga contas" in painel(), painel())
confere("a frase das chaves aparece", "Compra, nota e cadastro de produto já fazem parte da função." in painel(), painel())
confere("nao pede loja", "Lojas" not in (js("Array.from(" + _PAINEL + ".querySelectorAll('label')).map(l => l.innerText.replace('*','').trim())") or []), "")
confere("marca Lançar compra", marcar("Lançar compra") is True)
confere("marca Devolver", marcar("Devolver") is True)
foto("dono-equipe-chaves")
enviar_painel()
confere("a pessoa e cadastrada", bool(esperar(lambda: "Senha temporária" in painel(), 90)), painel()[-300:])
js("(() => { const b = " + _PAINEL + ".querySelector('button[type=submit]'); if (b) b.click(); })()")
fechou()
confere("a linha nova mostra Administrativo, Todas e as duas chaves", bool(esperar(lambda: all(t in texto_da_linha("FC Adm Novo") for t in ("Administrativo", "Todas", "Lançar compra", "Devolver")), 60)), texto_da_linha("FC Adm Novo"))


def caixa_marcada(trecho):
    return js("(() => { const l = Array.from(" + _PAINEL + ".querySelectorAll('label')).find(x => x.innerText.includes(" + repr(trecho) + ")); return l ? l.querySelector('input').checked : 'SEM ROTULO'; })()")


def chaves_no_servidor():
    r = api("GET", "/api/v1/emporio/team")
    dado = (r.get("body") or {}).get("data") or {}
    pessoa = next((u for u in dado.get("users", []) if u["name"] == "FC Adm Sem Chaves"), None)
    return None if pessoa is None else pessoa["emporio_keys"]


ir("/emporio/equipe")
confere("parte sem chave nenhuma", chaves_no_servidor() == [], chaves_no_servidor())
confere("abre o Editar", abrir_painel(lambda: clicar_na_linha("FC Adm Sem Chaves", "Editar"), "Editar função"), painel()[:200])
confere("marca Lançar compra", marcar("Lançar compra") is True)
enviar_painel()
confere("salva e fecha", fechou(), painel()[-300:])
confere("a linha passa a mostrar a chave", bool(esperar(lambda: "Lançar compra" in texto_da_linha("FC Adm Sem Chaves"), 60)), texto_da_linha("FC Adm Sem Chaves"))
# Sem recarregar a pagina: e aqui que o painel antigo voltava com a caixa desmarcada.
confere("reabre o Editar", abrir_painel(lambda: clicar_na_linha("FC Adm Sem Chaves", "Editar"), "Editar função"), painel()[:200])
marcada = caixa_marcada("Lançar compra")
confere("reaberto, Lançar compra aparece marcada", marcada is True, marcada)
foto("dono-equipe-reaberta")
enviar_painel()
confere("salva de novo e fecha", fechou(), painel()[-300:])
time.sleep(3)
chaves = chaves_no_servidor()
confere("a chave continua gravada depois do segundo Salvar", chaves == ["lancar_compra"], chaves)

# --- 8 ---------------------------------------------------------------------------------
passo("8. Celular (390 px), Administrativo")
entrar("adm")
largura(390, 844)
ir("/emporio/caixa")
sobra = js("document.documentElement.scrollWidth - window.innerWidth")
confere("o Caixa a 390 px nao rola de lado", (sobra or 0) <= 0, sobra)
foto("adm-caixa-390")
confere("abre o painel de abrir o turno", abrir_painel(lambda: caixa_clicar("FC Filial", "Caixa 1", "Abrir"), "Troco contado"), painel()[:200])
painel_no_celular("abrir o turno")
foto("adm-abrir-turno-390")
fechar()
# Com o turno aberto: o cartao com os botoes dele tambem tem de caber.
confere("abre de novo para abrir a Filial", abrir_painel(lambda: caixa_clicar("FC Filial", "Caixa 1", "Abrir"), "Troco contado"), painel()[:200])
preencher("Troco contado (R$)", "2468,13")
enviar_painel()
confere("abre o caixa da segunda loja sem vinculo", fechou(), painel()[-300:])
confere("o saldo dele aparece", bool(esperar(lambda: "na gaveta" in caixa_texto("FC Filial", "Caixa 1"), 60)), caixa_texto("FC Filial", "Caixa 1"))
sobra = js("document.documentElement.scrollWidth - window.innerWidth")
confere("o Caixa dele, aberto, a 390 px nao rola de lado", (sobra or 0) <= 0, sobra)
js("(() => { const li = " + caixa_js("FC Filial", "Caixa 1") + "; if (li) li.scrollIntoView({ block: 'center' }); })()")
time.sleep(1)
foto("adm-caixa-390-aberto")
ir("/emporio/financeiro/pagar")
sobra = js("document.documentElement.scrollWidth - window.innerWidth")
visivel = js("(() => { const s = Array.from(document.querySelectorAll('main span')).find(x => x.innerText.trim() === 'Lançada por FC Dono'); if (!s) return null; s.scrollIntoView({ block: 'center' }); const r = s.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width), window.innerWidth]; })()")
confere("o A pagar a 390 px mostra 'Lançada por' dentro da tela, sem rolar a pagina", (sobra or 0) <= 0 and bool(visivel) and visivel[2] > 0 and visivel[0] >= 0 and visivel[1] <= visivel[3], [sobra, visivel])
foto("adm-a-pagar-390")
largura(1280)
