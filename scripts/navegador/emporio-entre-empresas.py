# Validacao viva da tela "Entre empresas" do Meu Emporio (Entrega 4c-1, Task 5b; Review Focus 1, 3 e 5 do plano
# docs/superpowers/plans/2026-12-02-emporio-mestre-entrega-4c1-entre-empresas.md) pela tela, como Dono:
#
#   R0. conta com UMA empresa: o link "Entre empresas" nao aparece no Caixa e a tela explica que so ha uma empresa
#   R1. conta com DUAS empresas: o link aparece no Caixa e leva a tela; a conta de entrada so lista contas da outra empresa
#   R2. transferir SEM obrigacao, com tarifa e empresa de uma loja so, sem escolher loja: grava (a action infere a loja)
#   R3. transferir COM obrigacao: parcelas que nao somam recusam embaixo das parcelas; somando, grava e nascem os dois titulos
#   R4. (Review Focus 1) transferir, devolver em parte, estornar a devolucao e devolver de novo: o aberto do a receber de uma
#       empresa e SEMPRE igual ao aberto do a pagar da outra
#   R5. (Review Focus 5) devolver acima do aberto recusa embaixo do campo valor; data futura recusa embaixo da data
#   R6. (Review Focus 3) o titulo entre empresas nao aparece no A receber, no A pagar nem no Financeiro da fazenda (e os
#       lancamentos de controle, comuns, aparecem: sem eles a prova seria uma tela vazia)
#   R7. extrato da conta, Movimentos do Caixa e lista de transferencias do Caixa dizem "entre empresas"; o CSV da posicao baixa
#   R8. estornar a transferencia com devolucao recusa (TEM_DEVOLUCAO); a sem obrigacao estorna
#
# Os valores, unicos de proposito (777,77; 3.000,00; 1.000,00; 2.000,00; 400,00), estao no cabecalho do cenario.
#
# cenario: scripts/_cenario-emporio-entre-empresas.ts
# sessao: grupo ee-grupo@teste.local
# sessao: solo ee-solo@teste.local
import datetime
import re

NBSP = chr(160)
CAMINHO = "/emporio/caixa/entre-empresas"
_agora = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=3)
HOJE = _agora.date()


def dia(delta):
    return (HOJE + datetime.timedelta(days=delta)).isoformat()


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
    """A recusa do rodape do painel (a que nao pertence a campo)."""
    # O Field tambem desenha a recusa dele com role=alert: o do rodape e o alerta que NENHUM campo aponta por aria-describedby.
    return (js("(() => { const d = document.querySelector('[role=dialog]'); if (!d) return ''; const apontados = new Set(Array.from(d.querySelectorAll('[aria-describedby]')).flatMap(e => e.getAttribute('aria-describedby').split(' '))); const a = Array.from(d.querySelectorAll('[role=alert]')).find(x => !apontados.has(x.id)); return a ? a.innerText : ''; })()") or "").replace(NBSP, " ")


def secao(titulo_h2):
    return (js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim().startsWith(" + repr(titulo_h2) + ")); const s = h && h.closest('section'); return s ? s.innerText : ''; })()") or "").replace(NBSP, " ")


def _linha_js(trechos, titulo_h2=None):
    escopo = "document"
    if titulo_h2:
        escopo = "(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim().startsWith(" + repr(titulo_h2) + ")); return h ? h.closest('section') : null; })()"
    todos = "[" + ", ".join(repr(t) for t in trechos) + "]"
    return "(() => { const raiz = " + escopo + "; if (!raiz) return null; const ts = " + todos + "; return Array.from(raiz.querySelectorAll('main tbody tr, tbody tr')).filter(x => { const t = x.innerText.replace(/\\u00a0/g, ' '); return ts.every(s => t.includes(s)); }); })()"


def linhas(trechos, titulo_h2=None):
    """O texto (numa linha) de cada <tr> que contem TODOS os trechos."""
    return js("(() => { const trs = " + _linha_js(trechos, titulo_h2) + " || []; return trs.map(x => x.innerText.replace(/\\u00a0/g, ' ').replace(/\\n/g, ' | ')); })()") or []


def clicar_na_linha(trechos, rotulo, titulo_h2=None):
    """Clica no botao `rotulo` da primeira <tr> que contem todos os trechos E tem esse botao."""
    return bool(js("(() => { const trs = " + _linha_js(trechos, titulo_h2) + " || []; for (const tr of trs) { const b = Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) { b.click(); return true; } } return false; })()"))


def botoes_na_linha(trechos, rotulo, titulo_h2=None):
    return js("(() => { const trs = " + _linha_js(trechos, titulo_h2) + " || []; return trs.map(tr => Array.from(tr.querySelectorAll('button')).filter(x => x.innerText.trim() === " + repr(rotulo) + ").length); })()") or []


def links_para(trecho_do_href):
    return js("Array.from(document.querySelectorAll('main a')).filter(a => (a.getAttribute('href') || '').includes(" + repr(trecho_do_href) + ")).map(a => a.innerText.trim())") or []


def clicar_link(rotulo):
    return bool(js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!a) return false; a.click(); return true; })()"))


def preencher_aria(aria, valor):
    """Como `preencher`, para o campo que so tem aria-label (as parcelas)."""
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const el = raiz.querySelector('input[aria-label=' + JSON.stringify(" + repr(aria) + ") + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def campo_existe(rotulo):
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]') || document; return Array.from(raiz.querySelectorAll('label')).some(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); })()"))


def escolher_prefixo(rotulo, prefixo):
    """Como `escolher`, mas a opcao e achada pelo INICIO do texto (o saldo entre parenteses muda). Devolve (resultado, textos das opcoes)."""
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    aberto = _abrir_select(gatilho)
    if aberto != "ABERTO":
        return aberto, []
    textos = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.replace(/\\u00a0/g, ' ').trim())") or []
    alvo = "Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr(prefixo) + "))"
    xy = _centro(alvo)
    if not xy:
        return "SEM OPCAO", textos
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True, textos


def abrir_painel(rotulo_do_botao, trechos=None, titulo_h2=None):
    """Abre o painel: o botao do cabecalho (sem trechos) ou o da linha. Repete ate abrir (antes da hidratacao o clique nao faz nada)."""
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        if trechos:
            clicar_na_linha(trechos, rotulo_do_botao, titulo_h2)
        else:
            clicar(rotulo_do_botao)
        esperar(painel_aberto, 4)
    # O painel abre antes de o formulario montar (a animacao do painel): espera os campos.
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)
    return painel_aberto()


def enviar_e_esperar_fechar(segundos=40):
    enviar_painel()
    fechou = esperar(lambda: not painel_aberto(), segundos)
    time.sleep(1.5)
    return fechou and not painel_aberto()


# --- a API, so para LER os numeros (a tela e o que se testa) ------------------------------------------------------

def posicao(company=None):
    url = "/api/v1/emporio/finance/intercompany/position" + (("?company_id=" + company) if company else "")
    return ((api("GET", url)["body"] or {}).get("data") or {}).get("pairs") or []


def par(pares, empresa, contra):
    return next((p for p in pares if p["company"]["name"] == empresa and p["counterparty"]["name"] == contra), None)


def abertos():
    """(a receber em aberto da Origem frente a Destino, a pagar em aberto do Destino frente a Origem)."""
    pares = posicao()
    a = par(pares, "EE Origem", "EE Destino")
    b = par(pares, "EE Destino", "EE Origem")
    return (round(a["rights"]["open"], 2) if a else None, round(b["obligations"]["open"], 2) if b else None)


def contas():
    d = (api("GET", "/api/v1/emporio/bank-accounts")["body"] or {}).get("data") or []
    d = d.get("items") if isinstance(d, dict) else d
    return {c["name"]: c["id"] for c in d}


def extrato_api(conta):
    url = "/api/v1/emporio/finance/statement?kind=conta&id=" + conta + "&de=" + dia(-5) + "&ate=" + dia(0)
    return (api("GET", url)["body"] or {}).get("data") or {}


def reload():
    ir(CAMINHO)
    esperar(lambda: tem("Posição por par"), 90)


# --- 0 ---------------------------------------------------------------------------------
passo("0. Conta com UMA empresa: o link nao aparece e a tela explica")
entrar("solo")
ir("/emporio/caixa")
esperar(lambda: tem("Caixa"), 90)
confere("a tela do Caixa abriu", titulo_da_tela() == "Caixa", titulo_da_tela())
confere("SEM o link 'Entre empresas' no Caixa (uma empresa so)", links_para("entre-empresas") == [], links_para("entre-empresas"))
ir(CAMINHO)
esperar(lambda: tem("Só há uma empresa"), 90)
confere("a tela direta diz 'Só há uma empresa'", tem("Só há uma empresa"), texto_principal(200))
confere("titulo da tela e 'Entre empresas'", titulo_da_tela() == "Entre empresas", titulo_da_tela())
confere("sem botao de transferir", not clicar("Transferir entre empresas"))

# --- 1 ---------------------------------------------------------------------------------
passo("1. Conta com DUAS empresas: o link aparece e leva a tela")
entrar("grupo")
ir("/emporio/caixa")
esperar(lambda: tem("Caixa"), 90)
confere("COM o link 'Entre empresas' no Caixa", "Entre empresas" in links_para("entre-empresas"), links_para("entre-empresas"))
confere("clicar no link abre a tela", clicar_link("Entre empresas"))
esperar(lambda: titulo_da_tela() == "Entre empresas", 90)
confere("a tela abriu como Dono (titulo)", titulo_da_tela() == "Entre empresas", titulo_da_tela())
if titulo_da_tela() != "Entre empresas":
    # Sem o link, os passos seguintes seguem pelo endereco, para a falha do link nao arrastar todas as outras.
    ir(CAMINHO)
    esperar(lambda: titulo_da_tela() == "Entre empresas", 90)
esperar(lambda: tem("Posição por par"), 90)
confere("a posicao comeca vazia", tem("Nenhum título entre empresas"), texto_principal(300))
confere("ha o botao de transferir", tem("Transferir entre empresas"))

ids = contas()
origem = ids.get("EE Banco Origem")
destino = ids.get("EE Banco Destino")
confere("achei as duas contas do cenario", bool(origem) and bool(destino), str(list(ids)[:8]))

# --- 2 ---------------------------------------------------------------------------------
passo("2. Transferir SEM obrigacao, com tarifa, empresa de uma loja so, sem escolher loja")
confere("abriu o painel", abrir_painel("Transferir entre empresas"))
r, _ = escolher_prefixo("Conta de saída", "EE Origem: EE Banco Origem")
confere("escolheu a conta de saida", r is True, r)
r, opcoes = escolher_prefixo("Conta de entrada", "EE Destino: EE Banco Destino")
confere("a conta de entrada so lista contas de OUTRA empresa", r is True and opcoes != [] and all(not o.startswith("EE Origem") for o in opcoes), opcoes)
preencher("Valor (R$)", "777,77")
r, _ = escolher_prefixo("Tem obrigação de devolver?", "Não, o dinheiro não volta")
confere("escolheu 'Não' na obrigacao", r is True, r)
confere("SEM campo de parcelas (nao ha obrigacao)", not campo_existe("Parcelas da devolução"))
preencher("Tarifa do banco (R$)", "12,34")
time.sleep(0.5)
confere("SEM 'Loja da tarifa' (a empresa tem uma loja so)", not campo_existe("Loja da tarifa"))
fechou = enviar_e_esperar_fechar()
confere("a transferencia gravou (o painel fechou)", bool(fechou), (erro_global() or painel())[:240])
reload()
sec = secao("Transferências e devoluções")
confere("a lista mostra a transferencia de R$ 777,77", "777,77" in sec, sec[:300])
ex = extrato_api(origem) if origem else {}
valores = [round(float(l.get("amount") or 0), 2) for l in (ex.get("lines") or [])]
confere("a conta de saida perdeu R$ 777,77", 777.77 in valores, valores)
confere("a tarifa de R$ 12,34 saiu da conta de saida (loja inferida, sem escolher)", 12.34 in valores, valores)
confere("sem titulos: a posicao continua vazia", posicao() == [], posicao())

# --- 3 ---------------------------------------------------------------------------------
passo("3. Transferir COM obrigacao: parcelas que nao somam recusam; somando, gravam")
confere("abriu o painel", abrir_painel("Transferir entre empresas"))
escolher_prefixo("Conta de saída", "EE Origem: EE Banco Origem")
escolher_prefixo("Conta de entrada", "EE Destino: EE Banco Destino")
preencher("Valor (R$)", "3000,00")
r, _ = escolher_prefixo("Tem obrigação de devolver?", "Sim, é um empréstimo")
confere("escolheu 'Sim' na obrigacao", r is True, r)
confere("apareceu o campo de parcelas", esperar(lambda: campo_existe("Parcelas da devolução"), 10))
clicar("Adicionar parcela")
time.sleep(0.5)
preencher_aria("Vencimento da parcela 1", dia(3))
preencher_aria("Valor da parcela 1", "1000,00")
preencher_aria("Vencimento da parcela 2", dia(10))
preencher_aria("Valor da parcela 2", "1500,00")
enviar_painel()
esperar(lambda: erro_do_campo("Parcelas da devolução"), 15)
recusa = erro_do_campo("Parcelas da devolução")
confere("parcelas que nao somam recusam EMBAIXO das parcelas", "somam" in recusa and "2.500,00" in recusa, recusa)
confere("o painel continua aberto", painel_aberto())
confere("nada foi gravado ainda", posicao() == [], posicao())
preencher_aria("Valor da parcela 2", "2000,00")
fechou = enviar_e_esperar_fechar()
confere("somando, a transferencia gravou", bool(fechou), (erro_global() or painel())[:240])
reload()
pagar_pos = esperar(lambda: tem("EE Origem frente a EE Destino") and tem("EE Destino frente a EE Origem"), 30)
confere("a posicao mostra os dois lados do par, separados", bool(pagar_pos), texto_principal(300))
confere("aviso de que nada e somado entre pares", tem("nada é somado"))
a, b = abertos()
confere("os dois lados abrem em R$ 3.000,00", a == 3000.0 and b == 3000.0, (a, b))
confere("a tela mostra duas parcelas a pagar", len(linhas(["A pagar, parcela"])) == 2, linhas(["A pagar, parcela"]))
confere("e duas a receber", len(linhas(["A receber, parcela"])) == 2, linhas(["A receber, parcela"]))

# --- 4 ---------------------------------------------------------------------------------
passo("4. Review Focus 1: devolver em parte, estornar a devolucao e devolver de novo; os espelhos nunca descolam")
confere("abriu 'Devolver' da parcela 1", abrir_painel("Devolver", ["A pagar, parcela 1"]))
preencher("Valor (R$)", "400,00")
fechou = enviar_e_esperar_fechar()
confere("devolver R$ 400,00 em parte gravou", bool(fechou), (erro_global() or painel())[:240])
reload()
a, b = abertos()
confere("depois da devolucao parcial: a receber = a pagar = R$ 2.600,00", a == 2600.0 and b == 2600.0, (a, b))
lin = linhas(["A pagar, parcela 1"])
confere("a parcela 1 mostra R$ 600,00 em aberto", len(lin) == 1 and "600,00" in lin[0], lin)

confere("abriu 'Estornar' da devolucao", abrir_painel("Estornar", ["Devolução", "400,00"], "Transferências e devoluções"))
preencher("Motivo", "Devolvi na conta errada")
fechou = enviar_e_esperar_fechar()
confere("estornar a devolucao gravou", bool(fechou), (erro_global() or painel())[:240])
reload()
a, b = abertos()
confere("depois do estorno da devolucao: os dois lados voltam a R$ 3.000,00", a == 3000.0 and b == 3000.0, (a, b))
lin = linhas(["Devolução", "400,00"], "Transferências e devoluções")
confere("a devolucao aparece 'Estornada' com o motivo", len(lin) == 1 and "Estornada" in lin[0] and "Devolvi na conta errada" in lin[0], lin)

confere("abriu 'Devolver' de novo", abrir_painel("Devolver", ["A pagar, parcela 1"]))
confere("o valor ja vem com o que falta (R$ 1.000,00)", (js("(() => { const d = document.querySelector('[role=dialog]'); if (!d) return ''; const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Valor (R$)'); const el = l && document.getElementById(l.htmlFor); return el ? el.value : ''; })()") or "").replace(".", "") in ("1000", "1000,00"), painel()[:200])
fechou = enviar_e_esperar_fechar()
confere("devolver a parcela inteira gravou", bool(fechou), (erro_global() or painel())[:240])
reload()
a, b = abertos()
confere("depois de devolver de novo: a receber = a pagar = R$ 2.000,00", a == 2000.0 and b == 2000.0, (a, b))
lin = linhas(["A pagar, parcela 1"])
confere("a parcela 1 quita", len(lin) == 1 and "Quitado" in lin[0], lin)
confere("sem botao Devolver na parcela quitada", botoes_na_linha(["A pagar, parcela 1"], "Devolver") == [0], botoes_na_linha(["A pagar, parcela 1"], "Devolver"))

# --- 5 ---------------------------------------------------------------------------------
passo("5. Review Focus 5: acima do aberto recusa no valor; data futura recusa na data")
confere("abriu 'Devolver' da parcela 2", abrir_painel("Devolver", ["A pagar, parcela 2"]))
preencher("Valor (R$)", "2500,00")
enviar_painel()
esperar(lambda: erro_do_campo("Valor (R$)"), 20)
recusa = erro_do_campo("Valor (R$)")
confere("acima do aberto recusa EMBAIXO do campo valor, com a frase do servidor", "passa do que falta devolver" in recusa.replace(NBSP, " "), recusa)
confere("a recusa nao caiu no rodape", erro_global() == "", erro_global())
confere("o painel continua aberto", painel_aberto())
a, b = abertos()
confere("nada mudou: os dois lados seguem em R$ 2.000,00", a == 2000.0 and b == 2000.0, (a, b))
preencher("Valor (R$)", "100,00")
preencher("Data da devolução", dia(1))
enviar_painel()
esperar(lambda: erro_do_campo("Data da devolução"), 20)
recusa = erro_do_campo("Data da devolução")
confere("data futura recusa EMBAIXO do campo da data, com a frase do servidor", "não pode ter data futura" in recusa, recusa)
confere("a recusa da data nao caiu no rodape", erro_global() == "", erro_global())
a, b = abertos()
confere("nada mudou depois da data futura", a == 2000.0 and b == 2000.0, (a, b))

# --- 6 ---------------------------------------------------------------------------------
passo("6. Review Focus 3: o titulo entre empresas nao vaza (com lancamentos de controle visiveis)")
# Marcas que SO o titulo entre empresas tem: a categoria e a nota da parcela ("Entre empresas, parcela 1/2: ..."). Nome de
# empresa e valor ficam de fora: aparecem legitimamente em outras telas. Os vencimentos das parcelas (daqui a 3 e 10 dias)
# vencem ANTES do controle (daqui a 15): se a tela tivesse janela curta, o controle nao apareceria e a prova falharia alto.
VAZA = ["Entre empresas", "parcela 1/2", "parcela 2/2"]
FAIXA_PAGAR = re.compile(r"A vencer\s+R\$ 123,45\s+1 item")
FAIXA_RECEBER = re.compile(r"A vencer\s+R\$ 234,56\s+1 item")
ir("/emporio/financeiro/pagar")
esperar(lambda: titulo_da_tela() != "", 90)
pg = pagina()
confere("A pagar mostra a conta COMUM de controle (a tela nao esta vazia)", "Controle EE aluguel" in pg, pg[:300])
confere("A pagar: a faixa 'A vencer' soma SO o controle (R$ 123,45, 1 item): o titulo (a pagar R$ 2.000,00 em aberto) nao entra", bool(FAIXA_PAGAR.search(pg)), pg[:300])
confere("A pagar NAO mostra marca do titulo entre empresas", not any(v in pg for v in VAZA), [v for v in VAZA if v in pg])
ir("/emporio/financeiro/receber")
esperar(lambda: titulo_da_tela() != "", 90)
pg = pagina()
confere("A receber mostra a conta COMUM de controle", "Controle EE aluguel recebido" in pg, pg[:300])
confere("A receber: a faixa 'A vencer' soma SO o controle (R$ 234,56, 1 item): o titulo (a receber R$ 2.000,00 em aberto) nao entra", bool(FAIXA_RECEBER.search(pg)), pg[:300])
confere("A receber NAO mostra marca do titulo entre empresas (na mesma tela do controle)", not any(v in pg for v in VAZA), [v for v in VAZA if v in pg])
ir("/financeiro")
esperar(lambda: tem("Controle fazenda EE") or "/login" in (js("location.pathname") or ""), 90)
pg = pagina()
confere("Financeiro da fazenda mostra o lancamento COMUM de controle", "Controle fazenda EE" in pg, pg[:300])
confere("Financeiro da fazenda NAO mostra o titulo entre empresas", not any(v in pg for v in VAZA), [v for v in VAZA if v in pg])

# --- 7 ---------------------------------------------------------------------------------
passo("7. Rotulos no extrato, nos Movimentos e na lista do Caixa; CSV da posicao")
ir("/emporio/caixa?lugar=conta:" + origem + "&de=" + dia(-5) + "&ate=" + dia(0))
esperar(lambda: tem("Extrato:"), 90)
pg = pagina()
confere("extrato da Origem: 'Transferência entre empresas, com EE Destino'", "Transferência entre empresas, com EE Destino" in pg, pg[:400])
ir("/emporio/caixa?lugar=conta:" + destino + "&de=" + dia(-5) + "&ate=" + dia(0))
esperar(lambda: tem("Extrato:"), 90)
pg = pagina()
confere("extrato do Destino: 'Transferência entre empresas, com EE Origem'", "Transferência entre empresas, com EE Origem" in pg, pg[:400])
confere("o extrato da devolucao tambem diz entre empresas (nao 'entre caixas')", pg.count("Transferência entre empresas, com EE Origem") == 5, pg.count("Transferência entre empresas, com EE Origem"))
ir("/emporio/caixa?aba=movimentos&de=" + dia(-5) + "&ate=" + dia(0))
esperar(lambda: tem("Movimentos"), 90)
pg = pagina()
confere("Movimentos do Caixa: 'Transferência entre empresas'", "Transferência entre empresas" in pg, "")
ir("/emporio/caixa?aba=transferencias&de=" + dia(-5) + "&ate=" + dia(0))
esperar(lambda: tem("Transferências do período"), 90)
sec = secao("Transferências do período")
lin = linhas(["3.000,00"], "Transferências do período")
confere("lista do Caixa: a transferencia COM devolucao nao oferece Estornar", len(lin) >= 1 and botoes_na_linha(["3.000,00"], "Estornar", "Transferências do período")[0] == 0, lin)
confere("e diz o motivo no lugar do botao", len(lin) >= 1 and "entre empresas" in lin[0].lower() and "estorne" in lin[0].lower(), lin)
confere("com o link para a tela Entre empresas", len(lin) >= 1 and "Entre empresas" in lin[0], lin)

ir(CAMINHO)
esperar(lambda: tem("Baixar CSV"), 90)
resp = js("fetch('/api/v1/emporio/finance/intercompany/position?format=csv').then(async r => ({ status: r.status, tipo: r.headers.get('content-type'), texto: (await r.text()).slice(0, 400) }))") or {}
confere("o CSV da posicao responde 200 com text/csv", resp.get("status") == 200 and "text/csv" in (resp.get("tipo") or ""), resp)
href = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Baixar CSV'); return a ? a.getAttribute('href') : ''; })()") or ""
confere("o botao 'Baixar CSV' aponta para a rota com format=csv", "intercompany/position" in href and "format=csv" in href, href)
confere("o CSV traz as empresas do par", "EE Origem" in (resp.get("texto") or "") and "EE Destino" in (resp.get("texto") or ""), resp.get("texto"))

# --- 8 ---------------------------------------------------------------------------------
passo("8. Estornar a transferencia COM devolucao recusa; a SEM obrigacao estorna")
confere("abriu 'Estornar' da transferencia de R$ 3.000,00", abrir_painel("Estornar", ["Transferência", "3.000,00"], "Transferências e devoluções"))
preencher("Motivo", "Teste de recusa")
enviar_painel()
esperar(lambda: erro_global() != "" or erro_do_campo("Motivo"), 20)
rg = erro_global()
confere("recusa TEM_DEVOLUCAO aparece no rodape e manda estornar a devolucao antes", "Estorne as devoluções" in rg, rg or painel()[:200])
confere("o painel continua aberto", painel_aberto())
a, b = abertos()
confere("nada mudou: os dois lados seguem em R$ 2.000,00", a == 2000.0 and b == 2000.0, (a, b))
reload()
confere("abriu 'Estornar' da transferencia de R$ 777,77 (sem obrigacao)", abrir_painel("Estornar", ["Transferência", "777,77"], "Transferências e devoluções"))
preencher("Motivo", "Valor errado")
fechou = enviar_e_esperar_fechar()
confere("estornar a sem obrigacao gravou", bool(fechou), (erro_global() or painel())[:240])
reload()
lin = linhas(["777,77"], "Transferências e devoluções")
confere("a lista mostra 'Estornada' com o motivo", len(lin) == 1 and "Estornada" in lin[0] and "Valor errado" in lin[0], lin)
ex = extrato_api(origem)
valores = [round(float(l.get("amount") or 0), 2) for l in (ex.get("lines") or [])]
confere("o dinheiro (e a tarifa) voltou para a conta de saida", valores.count(777.77) >= 2 and valores.count(12.34) >= 2, valores)
