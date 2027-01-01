# Validacao viva da Entrega 4c-2 do Meu Emporio (o encontro de contas; Review Focus 1, 3 e 5 de
# .superpowers/sdd/2026-12-02-emporio-mestre-entrega-4c2-encontro-de-contas/contexto.md) pela tela, como Dono:
#
#   A. Cliente que tambem e fornecedor (/emporio/financeiro/encontro-de-contas)
#     A0. o menu do Financeiro traz "Encontro de contas"; com DUAS empresas a tela pede a escolha da empresa
#     A1. o par aparece (CPF com pontos no cliente, sem pontos no fornecedor): a receber R$ 210,00, a pagar R$ 150,00
#         (o frete ainda NAO tem transportadora)
#     A2. A pagar: "Informar transportadora" no frete; o a pagar do par sobe para R$ 170,00
#     A3. a divisao automatica: valor sugerido R$ 170,00, partes pelo vencimento mais antigo (100, 50, 20); as somas batem
#     A4. ajustar uma parte desfaz a soma: a tela mostra a diferenca e o botao de confirmar fica desligado
#     A5. (Review Focus 3) o titulo cancelado entre abrir e confirmar: o resumo recusa EMBAIXO do lado a pagar, citando o
#         titulo, o painel segue aberto e nada e gravado
#     A6. encontro com varios titulos e divisao ajustada (60 e 30 contra 90): confirma, ganha o numero 000001, a lista
#         mostra "Vigente", o par some (nao ha mais a pagar)
#     A7. A receber, Recebido: a baixa aparece com "Encontro de contas nº 000001" e NAO entra no recebido em dinheiro;
#         A pagar, Pagos: o rotulo tambem aparece
#     A8. (Review Focus 1) cancelar a venda de R$ 100,00, cujo fiado entrou no encontro, recusa citando o numero
#     A9. estornar: sem motivo recusa embaixo do campo; com motivo o encontro vira "Estornado" e os titulos reabrem
#     A10. depois do estorno, cancelar a venda passa
#
#   B. Entre empresas (/emporio/caixa/entre-empresas)
#     B1. a secao "Encontro de contas" traz os titulos da Matriz nos dois sentidos; compensar R$ 300,00 gera o numero 000002
#         e a baixa com o numero aparece no titulo
#     B2. (Review Focus 5) a posicao da Matriz espelha a da Filial depois de compensar, depois de estornar e depois de
#         compensar de novo (R$ 100,00): direitos de um lado = obrigacoes do outro
#
#   C. Celular (390 px): a tela cabe, o valor e o botao estao ao alcance e o resumo abre com o botao de confirmar visivel
#
# Os valores, unicos de proposito (100, 60, 50, 80, 70, 20, 400, 200, 300), estao no cabecalho do cenario.
#
# cenario: scripts/_cenario-emporio-encontro-de-contas.ts
# sessao: dono ec-dono@teste.local
import re

NBSP = chr(160)
ENC = "/emporio/financeiro/encontro-de-contas"
ENTRE = "/emporio/caixa/entre-empresas"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def pagina():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def tem(texto):
    return texto.lower() in pagina().lower()


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def erro_global():
    """A recusa do rodape do painel (a que nenhum campo aponta por aria-describedby)."""
    return (js("(() => { const d = document.querySelector('[role=dialog]'); if (!d) return ''; const apontados = new Set(Array.from(d.querySelectorAll('[aria-describedby]')).flatMap(e => e.getAttribute('aria-describedby').split(' '))); const a = Array.from(d.querySelectorAll('[role=alert]')).find(x => !apontados.has(x.id)); return a ? a.innerText : ''; })()") or "").replace(NBSP, " ")


def abrir_painel(rotulo_do_botao):
    """Abre o painel pelo botao. Repete ate abrir (antes da hidratacao o clique nao faz nada)."""
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        clicar(rotulo_do_botao)
        esperar(painel_aberto, 4)
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)
    return painel_aberto()


def fechar_painel():
    js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
    time.sleep(1.2)


def enviar_e_esperar_fechar(segundos=40):
    enviar_painel()
    fechou = esperar(lambda: not painel_aberto(), segundos)
    time.sleep(1.5)
    return bool(fechou) and not painel_aberto()


def preencher_aria(aria, valor):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const el = raiz.querySelector('input[aria-label=' + JSON.stringify(" + repr(aria) + ") + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def linhas_da_tabela():
    return js("Array.from(document.querySelectorAll('main tbody tr')).map(x => x.innerText.replace(/\\u00a0/g, ' ').replace(/\\n/g, ' | '))") or []


def linhas_com(*trechos):
    return [l for l in linhas_da_tabela() if all(t in l for t in trechos)]


def _linha_do_titulo(*trechos):
    """Expressao JS da linha COM caixa de marcar (as tabelas de posicao repetem os rotulos, sem caixa) que contem os trechos."""
    return "Array.from(document.querySelectorAll('main tbody tr')).find(x => { if (!x.querySelector('input[type=checkbox]')) return false; const t = x.innerText.replace(/\\u00a0/g, ' '); return " + repr(list(trechos)) + ".every(s => t.includes(s)); })"


def marcar_titulo(*trechos):
    return js("(() => { const tr = " + _linha_do_titulo(*trechos) + "; if (!tr) return 'SEM LINHA'; const i = tr.querySelector('input[type=checkbox]'); if (!i.checked) i.click(); return i.checked; })()")


def rotulo_do_titulo(*trechos):
    """O texto da primeira celula (o Documento) da linha do titulo."""
    return (js("(() => { const tr = " + _linha_do_titulo(*trechos) + "; return tr ? tr.querySelectorAll('td')[1].innerText.replace(/\\u00a0/g, ' ').trim() : ''; })()") or "")


def parte_de(rotulo):
    return js("(() => { const el = document.querySelector('input[aria-label=' + JSON.stringify(" + repr("Parte de " + rotulo + " no encontro") + ") + ']'); return el ? el.value : null; })()")


def mudar_parte(rotulo, valor):
    r = preencher_aria("Parte de " + rotulo + " no encontro", valor)
    time.sleep(0.6)
    return r


def botao_desligado(rotulo):
    return js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); return b ? b.disabled : null; })()")


def escolher_empresa(nome):
    r = escolher("Empresa", nome)
    esperar(lambda: "empresa=" in (js("location.search") or ""), 40)
    esperar(lambda: not tem("Escolha a empresa"), 40)
    time.sleep(2)
    return r


def escolher_par():
    """Toca no 'Fazer o encontro' do par e espera a tabela de titulos."""
    js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Fazer o encontro'); if (a) a.click(); })()")
    esperar(lambda: tem("Títulos a receber") and "cliente=" in (js("location.search") or ""), 60)
    time.sleep(2)


def titulos_da_api(empresa):
    par = ((api("GET", "/api/v1/emporio/finance/offsets/candidates?company_id=" + empresa)["body"] or {}).get("data") or {}).get("pairs") or []
    if not par:
        return None, None, None
    c, f = par[0]["customer"]["id"], par[0]["supplier"]["id"]
    d = (api("GET", "/api/v1/emporio/finance/offsets/titles?company_id=" + empresa + "&customer_id=" + c + "&supplier_id=" + f)["body"] or {}).get("data") or {}
    return c, f, d


def posicao(empresa):
    """(direitos em aberto, obrigacoes em aberto) da empresa frente a outra, pela API da posicao."""
    pares = ((api("GET", "/api/v1/emporio/finance/intercompany/position?company_id=" + empresa)["body"] or {}).get("data") or {}).get("pairs") or []
    p = [x for x in pares if x["company"]["id"] == empresa]
    return (round(p[0]["rights"]["open"], 2), round(p[0]["obligations"]["open"], 2)) if p else None


def aberto_do(tituloso, rotulo):
    for t in tituloso:
        if rotulo in t["label"]:
            return t["open"]
    return None


def estornar_na_secao(titulo_da_secao):
    """Clica no 'Estornar' da secao (h2) indicada: a tela de entre empresas tem outros 'Estornar' (transferencias)."""
    return js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === " + repr(titulo_da_secao) + "); const s = h && h.closest('section'); const b = s && Array.from(s.querySelectorAll('button')).find(x => x.innerText.trim() === 'Estornar'); if (!b) return false; b.click(); return true; })()")


def abrir_estorno_na_secao(titulo_da_secao):
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        estornar_na_secao(titulo_da_secao)
        esperar(painel_aberto, 4)
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)
    return painel_aberto()


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("dono")

# --- A0 --------------------------------------------------------------------------------
passo("A0. Menu e escolha da empresa")
ir("/emporio")
abrir_subgrupos()
confere("o menu do Financeiro tem 'Encontro de contas'", ENC in menu(), [m for m in menu() if "financeiro" in (m or "")])
ir(ENC)
esperar(lambda: titulo_da_tela() == "Encontro de contas", 90)
confere("a tela abre com o titulo padrao 'Encontro de contas'", titulo_da_tela() == "Encontro de contas", titulo_da_tela())
confere("com duas empresas pede para escolher a empresa", tem("Escolha a empresa"), pagina()[:300])
empresas = ((api("GET", "/api/v1/emporio/companies")["body"] or {}).get("data")) or []
matriz = next((e["id"] for e in empresas if e["name"] == "EC Matriz"), "")
filial = next((e["id"] for e in empresas if e["name"] == "EC Filial"), "")
confere("achei as duas empresas pela API", bool(matriz) and bool(filial), empresas)

# --- A1 --------------------------------------------------------------------------------
passo("A1. O par aparece, CPF escrito de dois jeitos")
r = escolher_empresa("EC Matriz")
confere("escolheu a empresa", r is True, r)
pg = pagina()
confere("o par EC Parceiro e EC Parceiro ME aparece", len(linhas_com("EC Parceiro", "EC Parceiro ME")) >= 1, linhas_da_tabela()[:3])
par = linhas_com("EC Parceiro ME")
confere("a receber R$ 210,00 e a pagar R$ 150,00 (o frete ainda sem transportadora)", len(par) == 1 and "210,00" in par[0] and "150,00" in par[0], par)

# --- A2 --------------------------------------------------------------------------------
passo("A2. A pagar: informar a transportadora do frete")
ir("/emporio/financeiro/pagar")
esperar(lambda: tem("Conta a pagar") or tem("EC Conserto do silo"), 90)
time.sleep(2)
confere("a conta de frete esta na lista, sem fornecedor", len(linhas_com("Frete")) >= 1, linhas_da_tabela()[:6])
confere("abriu 'Informar transportadora'", abrir_painel("Informar transportadora"))
r = escolher_fornecedor("EC Parceiro ME")
confere("escolheu o fornecedor na janela de busca", r is True, r)
fechou = enviar_e_esperar_fechar()
confere("informar a transportadora gravou (o painel fechou)", fechou, (erro_global() or painel())[:300])
esperar(lambda: len(linhas_com("Frete", "EC Parceiro ME")) >= 1, 40)
confere("a linha do frete agora mostra o fornecedor", len(linhas_com("Frete", "EC Parceiro ME")) >= 1, linhas_com("Frete"))

# --- A3 --------------------------------------------------------------------------------
passo("A3. A divisao automatica pelo vencimento mais antigo")
ir(ENC + "?empresa=" + matriz)
esperar(lambda: len(linhas_com("EC Parceiro ME")) >= 1, 90)
par = linhas_com("EC Parceiro ME")
confere("o par agora tem a pagar R$ 170,00", len(par) == 1 and "170,00" in par[0], par)
escolher_par()
confere("os dois quadros de titulos abriram", tem("Títulos a receber") and tem("Títulos a pagar"), pagina()[:300])
confere("a receber: a venda de R$ 100,00, a de R$ 60,00 e o aluguel estao nos titulos", len(linhas_com("Venda nº", "100,00")) >= 1 and len(linhas_com("Venda nº", "60,00")) >= 1 and len(linhas_com("EC Aluguel do silo")) >= 1, linhas_da_tabela())
lv100 = rotulo_do_titulo("Venda nº", "100,00")
lv60 = rotulo_do_titulo("Venda nº", "60,00")
lalug = rotulo_do_titulo("EC Aluguel do silo")
lcons = rotulo_do_titulo("EC Conserto do silo")
lcomp = rotulo_do_titulo("Compra de")
lfrete = rotulo_do_titulo("Frete")
print("    rotulos:", lv100, "|", lv60, "|", lalug, "|", lcons, "|", lcomp, "|", lfrete)
confere("achou o rotulo dos seis titulos", all([lv100, lv60, lalug, lcons, lcomp, lfrete]))
confere("o frete aparece com o rotulo 'Frete da venda nº ...' (transportadora informada)", lfrete.startswith("Frete da venda nº"), lfrete)
for trechos in (("Venda nº", "100,00"), ("Venda nº", "60,00"), ("EC Aluguel do silo"), ("EC Conserto do silo"), ("Compra de"), ("Frete")):
    marcar_titulo(*(trechos if isinstance(trechos, tuple) else (trechos,)))
time.sleep(1)
campo_valor = js("(() => { const el = document.getElementById('encontro-valor'); return el ? el.value : null; })()")
confere("o valor do encontro sugere o menor dos dois totais: 170,00", campo_valor == "170,00", campo_valor)
confere("a divisao: a venda de 100 recebe 100,00", parte_de(lv100) == "100,00", parte_de(lv100))
confere("a divisao: o aluguel (vence depois) recebe 50,00", parte_de(lalug) == "50,00", parte_de(lalug))
confere("a divisao: a venda de 60 (a mais nova no vencimento) recebe so 20,00", parte_de(lv60) == "20,00", parte_de(lv60))
pg = pagina()
confere("as duas somas batem em R$ 170,00 e a tela diz que somam o mesmo valor", "A receber: R$ 170,00. A pagar: R$ 170,00." in pg and "Os dois lados somam o mesmo valor" in pg, pg[-700:])
confere("o botao de confirmar esta ligado", botao_desligado("Conferir e confirmar o encontro") is False, botao_desligado("Conferir e confirmar o encontro"))

# --- A4 --------------------------------------------------------------------------------
passo("A4. Ajustar uma parte desfaz a soma: diferenca na tela, botao desligado")
mudar_parte(lv60, "10,00")
pg = pagina()
confere("a tela mostra a diferenca de R$ 10,00", "Diferença de R$ 10,00" in pg, pg[-700:])
confere("o botao de confirmar fica DESLIGADO", botao_desligado("Conferir e confirmar o encontro") is True, botao_desligado("Conferir e confirmar o encontro"))
mudar_parte(lv60, "20,00")
confere("voltando a 20,00 o botao liga de novo", botao_desligado("Conferir e confirmar o encontro") is False, botao_desligado("Conferir e confirmar o encontro"))

# --- A5 --------------------------------------------------------------------------------
passo("A5. (Review Focus 3) O titulo mudou entre abrir e confirmar")
confere("abriu o resumo ('Conferir e confirmar o encontro')", abrir_painel("Conferir e confirmar o encontro"))
p = painel()
confere("o resumo lista os titulos dos dois lados e o total R$ 170,00 em cada", p.count("170,00") >= 2 and "EC Conserto do silo" in p, p[:500])
cliente_id, fornecedor_id, tit = titulos_da_api(matriz)
conserto = next((t for t in (tit or {}).get("payables", []) if "Conserto" in t["label"]), None)
confere("achei o titulo 'EC Conserto do silo' pela API", conserto is not None, tit)
canc = api("POST", "/api/v1/emporio/payables/" + (conserto or {}).get("entry_id", "x") + "/cancel", {"reason": "Cancelada no meio do encontro"})
confere("cancelou a conta a pagar por fora, com o resumo aberto (200)", canc["status"] == 200, canc)
enviar_painel()
esperar(lambda: erro_do_campo("A pagar a fornecedor, compensado"), 30)
recusa = erro_do_campo("A pagar a fornecedor, compensado")
confere("a recusa cai EMBAIXO do lado a pagar e cita o titulo", "EC Conserto do silo" in recusa and "mudou" in recusa, recusa)
confere("a recusa nao caiu no rodape", erro_global() == "", erro_global())
confere("o painel segue aberto", painel_aberto())
fechar_painel()
lista = ((api("GET", "/api/v1/emporio/finance/offsets")["body"] or {}).get("data") or {}).get("offsets") or []
confere("nada foi gravado: nenhum encontro na lista", len(lista) == 0, lista)

# --- A6 --------------------------------------------------------------------------------
passo("A6. Encontro com varios titulos e divisao ajustada")
ir(ENC + "?empresa=" + matriz)
esperar(lambda: len(linhas_com("EC Parceiro ME")) >= 1, 90)
par = linhas_com("EC Parceiro ME")
confere("o par agora tem a pagar R$ 90,00 (a conta cancelada saiu)", len(par) == 1 and "210,00" in par[0] and "90,00" in par[0], par)
escolher_par()
for trechos in (("Venda nº", "100,00"), ("Venda nº", "60,00"), ("EC Aluguel do silo"), ("Compra de"), ("Frete")):
    marcar_titulo(*(trechos if isinstance(trechos, tuple) else (trechos,)))
time.sleep(1)
campo_valor = js("(() => { const el = document.getElementById('encontro-valor'); return el ? el.value : null; })()")
confere("o valor sugerido e R$ 90,00", campo_valor == "90,00", campo_valor)
confere("a divisao automatica poe os 90,00 na venda mais antiga", parte_de(lv100) == "90,00", parte_de(lv100))
mudar_parte(lv100, "60,00")
mudar_parte(lalug, "30,00")
pg = pagina()
confere("com 60,00 e 30,00 os dois lados somam R$ 90,00", "A receber: R$ 90,00. A pagar: R$ 90,00." in pg, pg[-700:])
confere("abriu o resumo", abrir_painel("Conferir e confirmar o encontro"))
fechou = enviar_e_esperar_fechar()
confere("confirmar gravou (o painel fechou)", fechou, (erro_global() or painel())[:300])
esperar(lambda: tem("Vigente"), 60)
time.sleep(1.5)
pg = pagina()
enc = linhas_com("000001")
confere("a lista de encontros mostra o numero 000001, R$ 90,00 e 'Vigente'", len(enc) == 1 and "90,00" in enc[0] and "Vigente" in enc[0], enc)
confere("o par saiu da lista (nao ha mais a pagar)", "Nenhum par com título em aberto" in pg, pg[:400])
d =(api("GET", "/api/v1/emporio/finance/offsets/titles?company_id=" + matriz + "&customer_id=" + cliente_id + "&supplier_id=" + fornecedor_id)["body"] or {}).get("data") or {}
confere("a venda de 100 ficou com R$ 40,00 em aberto", any(abs(t["open"] - 40) < 0.001 for t in d.get("receivables", [])), d.get("receivables"))
confere("o aluguel ficou com R$ 20,00 em aberto", any(abs(t["open"] - 20) < 0.001 for t in d.get("receivables", [])), d.get("receivables"))
confere("a venda de 60 segue com R$ 60,00 (nao entrou)", any(abs(t["open"] - 60) < 0.001 for t in d.get("receivables", [])), d.get("receivables"))
confere("nao sobrou titulo a pagar", len(d.get("payables", [])) == 0, d.get("payables"))

# --- A7 --------------------------------------------------------------------------------
passo("A7. A receber e A pagar dizem 'Encontro de contas nº 000001' e nao somam como dinheiro")
ir("/emporio/financeiro/receber?ver=recebido")
esperar(lambda: tem("Recebido no período"), 90)
time.sleep(2)
pg = pagina()
confere("a baixa de encontro aparece com 'Encontro de contas nº 000001'", "Encontro de contas nº 000001" in pg, pg[:600])
confere("as duas baixas (R$ 60,00 e R$ 30,00) estao na lista de encontro", len(linhas_com("Encontro de contas nº 000001")) == 2, linhas_com("Encontro"))
confere("o recebido em dinheiro segue VAZIO (a baixa de encontro nao e dinheiro)", "Nada recebido neste período" in pg, pg[:600])
ir("/emporio/financeiro/pagar?ver=pago")
esperar(lambda: tem("Encontro de contas nº 000001"), 90)
pg = pagina()
confere("o historico de pagamentos diz 'Encontro de contas nº 000001'", "Encontro de contas nº 000001" in pg, pg[:600])

# --- A8 --------------------------------------------------------------------------------
passo("A8. (Review Focus 1) Cancelar a venda cujo fiado entrou no encontro")
vendas = ((api("GET", "/api/v1/emporio/sales?status=concluida&per_page=100")["body"] or {}).get("data")) or []
v100 = next((v for v in vendas if v.get("customer_name") == "EC Parceiro" and abs(v.get("total_amount", 0) - 100) < 0.001), None)
confere("achei a venda de R$ 100,00 do cliente", v100 is not None, [(v.get("customer_name"), v.get("total_amount")) for v in vendas][:6])
ir("/emporio/vendas/" + (v100 or {}).get("id", "x"))
esperar(lambda: js("Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim() === 'Cancelar venda')"), 90)
time.sleep(1.5)
confere("abriu 'Cancelar venda'", abrir_painel("Cancelar venda"))
preencher("Motivo", "Cliente desistiu")
enviar_painel()
esperar(lambda: "encontro de contas" in (erro_global() + erro_do_campo("Motivo")).lower(), 30)
recusa = erro_global() or erro_do_campo("Motivo")
confere("a recusa cita o numero do encontro: nº 000001", "nº 000001" in recusa and "estorne o encontro" in recusa, recusa)
confere("o painel segue aberto", painel_aberto())
fechar_painel()

# --- A9 --------------------------------------------------------------------------------
passo("A9. Estornar o encontro inteiro")
ir(ENC + "?empresa=" + matriz)
esperar(lambda: tem("Vigente"), 90)
time.sleep(1.5)
confere("abriu 'Estornar' do encontro", abrir_painel("Estornar"))
enviar_painel()
esperar(lambda: erro_do_campo("Motivo"), 20)
confere("sem motivo recusa EMBAIXO do campo Motivo", erro_do_campo("Motivo") != "" and "invalido sem texto" not in erro_do_campo("Motivo"), erro_do_campo("Motivo"))
preencher("Motivo", "Valor errado")
fechou = enviar_e_esperar_fechar()
confere("estornar com motivo gravou (o painel fechou)", fechou, (erro_global() or painel())[:300])
esperar(lambda: tem("Estornado"), 60)
time.sleep(1.5)
enc = linhas_com("000001")
confere("a lista mostra 'Estornado' com o motivo", len(enc) == 1 and "Estornado" in enc[0] and "Valor errado" in enc[0], enc)
d = (api("GET", "/api/v1/emporio/finance/offsets/titles?company_id=" + matriz + "&customer_id=" + cliente_id + "&supplier_id=" + fornecedor_id)["body"] or {}).get("data") or {}
confere("os titulos reabriram: a venda de 100 volta a R$ 100,00 e o aluguel a R$ 50,00", any(abs(t["open"] - 100) < 0.001 for t in d.get("receivables", [])) and any(abs(t["open"] - 50) < 0.001 for t in d.get("receivables", [])), d.get("receivables"))
confere("a pagar reabriu: compra R$ 70,00 e frete R$ 20,00", sorted(round(t["open"], 2) for t in d.get("payables", [])) == [20.0, 70.0], d.get("payables"))

# --- A10 -------------------------------------------------------------------------------
passo("A10. Depois do estorno, cancelar a venda passa")
ir("/emporio/vendas/" + (v100 or {}).get("id", "x"))
esperar(lambda: js("Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim() === 'Cancelar venda')"), 90)
time.sleep(1.5)
confere("abriu 'Cancelar venda'", abrir_painel("Cancelar venda"))
preencher("Motivo", "Cliente desistiu")
fechou = enviar_e_esperar_fechar()
confere("o cancelamento passou (o painel fechou)", fechou, (erro_global() or painel())[:300])
vendas = ((api("GET", "/api/v1/emporio/sales?status=cancelada&per_page=100")["body"] or {}).get("data")) or []
confere("a venda de R$ 100,00 esta cancelada", any(v.get("id") == (v100 or {}).get("id") for v in vendas), [v.get("id") for v in vendas])

# --- B1 --------------------------------------------------------------------------------
passo("B1. Entre empresas: compensar os emprestimos da Matriz e da Filial")
ir(ENTRE + "?empresa=" + matriz)
esperar(lambda: tem("Encontro de contas"), 90)
time.sleep(2)
confere("a secao 'Encontro de contas' existe com os titulos nos dois sentidos", len(linhas_com("A receber, parcela 1")) >= 1 and len(linhas_com("A pagar, parcela 1")) >= 1, linhas_da_tabela()[:8])
posicao_inicial = posicao(matriz)
posicao_filial = posicao(filial)
confere("antes: direitos da Matriz R$ 600,00 e obrigacoes R$ 300,00", posicao_inicial == (600.0, 300.0), posicao_inicial)
confere("antes: a Filial espelha (direitos 300, obrigacoes 600)", posicao_filial == (300.0, 600.0), posicao_filial)
marcar_titulo("A receber, parcela 1", "400,00")
marcar_titulo("A pagar, parcela 1", "300,00")
time.sleep(1)
campo = js("(() => { const el = Array.from(document.querySelectorAll('main input')).find(i => i.id.endsWith('-valor')); return el ? el.value : null; })()")
confere("o valor sugerido e R$ 300,00 (o menor dos marcados)", campo == "300,00", campo)
confere("abriu o resumo", abrir_painel("Conferir e confirmar o encontro"))
p = painel()
confere("o resumo cita a dupla de empresas", "EC Matriz" in p and "EC Filial" in p, p[:300])
fechou = enviar_e_esperar_fechar()
confere("confirmar gravou", fechou, (erro_global() or painel())[:300])
esperar(lambda: tem("Encontro de contas nº 000002"), 60)
time.sleep(1.5)
pg = pagina()
confere("a baixa com o numero aparece no titulo: 'Encontro de contas nº 000002'", "Encontro de contas nº 000002" in pg, pg[:300])
enc = [l for l in linhas_da_tabela() if "000002" in l and "Vigente" in l]
confere("a lista de encontros entre empresas mostra 000002 Vigente R$ 300,00", len(enc) == 1 and "300,00" in enc[0], enc)

# --- B2 --------------------------------------------------------------------------------
passo("B2. (Review Focus 5) Os espelhos andam juntos: compensar, estornar, compensar de novo")
a, b = posicao(matriz), posicao(filial)
confere("depois de compensar: Matriz (300, 0) e Filial (0, 300)", a == (300.0, 0.0) and b == (0.0, 300.0), (a, b))
confere("direitos de um lado = obrigacoes do outro", a is not None and b is not None and a[0] == b[1] and a[1] == b[0], (a, b))
confere("abriu 'Estornar' do encontro entre empresas", abrir_estorno_na_secao("Encontro de contas"))
preencher("Motivo", "Compensado a mais")
fechou = enviar_e_esperar_fechar()
confere("estornar gravou", fechou, (erro_global() or painel())[:300])
esperar(lambda: posicao(matriz) == (600.0, 300.0), 40)
a, b = posicao(matriz), posicao(filial)
confere("depois de estornar: tudo volta (600, 300) e (300, 600)", a == (600.0, 300.0) and b == (300.0, 600.0), (a, b))
ir(ENTRE + "?empresa=" + matriz)
esperar(lambda: tem("Estornado"), 90)
time.sleep(2)
marcar_titulo("A receber, parcela 1", "400,00")
marcar_titulo("A pagar, parcela 1", "300,00")
time.sleep(1)
js("(() => { const el = Array.from(document.querySelectorAll('main input')).find(i => i.id.endsWith('-valor')); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '100,00'); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
time.sleep(1)
pg = pagina()
confere("com o valor 100,00 os dois lados somam R$ 100,00", "A receber: R$ 100,00. A pagar: R$ 100,00." in pg, pg[-600:])
confere("abriu o resumo", abrir_painel("Conferir e confirmar o encontro"))
fechou = enviar_e_esperar_fechar()
confere("a segunda compensacao (parcial) gravou", fechou, (erro_global() or painel())[:300])
esperar(lambda: posicao(matriz) == (500.0, 200.0), 40)
a, b = posicao(matriz), posicao(filial)
confere("depois de compensar R$ 100,00: Matriz (500, 200) e Filial (200, 500)", a == (500.0, 200.0) and b == (200.0, 500.0), (a, b))
confere("direitos de um lado = obrigacoes do outro", a is not None and b is not None and a[0] == b[1] and a[1] == b[0], (a, b))

# --- C ---------------------------------------------------------------------------------
passo("C. Celular (390 px)")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
ir(ENC + "?empresa=" + matriz)
esperar(lambda: len(linhas_com("EC Parceiro ME")) >= 1, 90)
escolher_par()
largura = js("[document.documentElement.scrollWidth, window.innerWidth]")
confere("a pagina nao estoura na horizontal", largura[0] <= largura[1] + 1, largura)
marcar_titulo("Venda nº")
marcar_titulo("Compra de")
time.sleep(1)
campo = js("(() => { const el = document.getElementById('encontro-valor'); if (!el) return null; const r = el.getBoundingClientRect(); return [el.value, Math.round(r.left), Math.round(r.right)]; })()")
confere("o campo Valor do encontro cabe na tela e traz a sugestao", campo is not None and campo[0] != "" and campo[2] <= 390, campo)
parte_visivel = js("(() => { const el = Array.from(document.querySelectorAll('main input[aria-label^=\"Parte de\"]'))[0]; if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; })()")
confere("a coluna Parte esta ao alcance (o campo existe e cabe depois de rolar)", parte_visivel is not None and parte_visivel[0] >= 0 and parte_visivel[1] <= 392, parte_visivel)
confere("o botao de confirmar esta ligado", botao_desligado("Conferir e confirmar o encontro") is False, botao_desligado("Conferir e confirmar o encontro"))
confere("abriu o resumo no celular", abrir_painel("Conferir e confirmar o encontro"))
botao = js("(() => { const b = document.querySelector('[role=dialog] button[type=submit]'); if (!b) return null; const r = b.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), window.innerHeight]; })()")
confere("o botao de confirmar do resumo esta visivel", botao is not None and botao[0] >= 0 and botao[1] <= botao[2] + 1, botao)
fechar_painel()
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

fim()
