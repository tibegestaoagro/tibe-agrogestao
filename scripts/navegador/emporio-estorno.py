# Validacao viva da baixa parcial e do estorno do Meu Emporio (Documento Mestre, Entrega 2a;
# docs/superpowers/plans/2026-12-01-emporio-mestre-entrega-2a-baixa-e-estorno.md, Task 5):
#
#   1. Financeiro paga R$ 40,00 de uma conta de R$ 100,00 pela tela: a lista passa a mostrar Parcial, o que falta e
#      o "Pago X de Y"; valor acima do que falta recusa embaixo do campo
#   2. No detalhe do lancamento, o painel Estornar recusa sem motivo (embaixo do campo); estorna R$ 15,00 com motivo:
#      a linha "Estorno" com o motivo aparece e o pago liquido cai para R$ 25,00, ainda Parcial
#   3. O TETO do estorno no servidor: estornar R$ 30,00 de uma baixa que so tem R$ 25,00 a voltar e recusado com 422
#      e AMOUNT_EXCEEDS_REVERSIBLE no campo `amount` (a tela ja barra antes, por isso o teste e pela API)
#   4. O extrato da conta mostra "Estorno de baixa" e o saldo da conta bate (300 - 40 + 15 = R$ 275,00)
#   5. Aviso de saldo negativo: pagar R$ 1.000,00 de uma conta com R$ 275,00 mostra o saldo atual e o resultante,
#      o botao vira "Confirmar mesmo assim" e a confirmacao paga (a conta fica com -R$ 725,00)
#   6. Gestor da loja abre o lancamento e NAO ve "Estornar"; o Dono ve
#   7. Dono: estorna R$ 40,00 do recebimento de fiado em dinheiro na ficha do cliente, depois cancela a venda: a gaveta
#      volta uma vez so (R$ 100,00 do recebimento - 40,00 do estorno - 60,00 do cancelamento = R$ 0,00)
#
#   8. Dono transfere da conta sem saldo (Q402): aviso "Depois desta transferencia", mudar o valor desfaz o aviso, a
#      confirmacao transfere e a conta fica mais negativa; a 390 px os valores do aviso nao quebram
#
# Os valores estao descritos no cabecalho do cenario (todos na "Et Loja 1").
#
# cenario: scripts/_cenario-emporio-estorno.ts
# sessao: dono owner@example.com
# sessao: financeiro et-financeiro@teste.local
# sessao: gestor et-gestor@teste.local
import re

NBSP = chr(160)
LOJA = "Et Loja 1"
CONTA = "Et Banco"
PAGAR = "/emporio/financeiro/pagar"
CAIXA = "/emporio/caixa"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def tem(texto):
    return texto.lower() in texto_do_main().lower()


def moeda(texto):
    """'R$ 1.234,56', '-R$ 725,00' ou 'R$ -725,00' viram float; None se nao achar valor."""
    m = re.search(r"(-?)\s*R\$\s*(-?)\s*([\d.]+,\d{2})", (texto or "").replace(NBSP, " "))
    if not m:
        return None
    n = float(m.group(3).replace(".", "").replace(",", "."))
    return -n if (m.group(1) or m.group(2)) else n


def linha_da_tabela(texto):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').includes(" + repr(texto) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim() : null; })()")


def preencher_por_aria(rotulo, valor):
    return js("(() => { const el = document.querySelector('[role=dialog] [aria-label=' + JSON.stringify(" + repr(rotulo) + ") + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def valor_por_aria(rotulo):
    return js("(() => { const el = document.querySelector('[role=dialog] [aria-label=' + JSON.stringify(" + repr(rotulo) + ") + ']'); return el ? el.value : null; })()")


def marcar_conta(nome):
    """Marca a caixa da conta na lista A pagar e espera o botao de pagar liberar. Antes de hidratar, o clique marca o
    input mas nao o estado do React (a caixa fica marcada e o botao em 0): por isso o clique alterna ate o botao liberar."""
    def tentar():
        js("(() => { const i = document.querySelector('input[aria-label=' + JSON.stringify(" + repr("Marcar " + nome) + ") + ']'); if (i) i.click(); })()")
        time.sleep(1)
        return bool(js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim() === 'Pagar selecionadas (1)'); return !!b && !b.disabled; })()"))
    return bool(esperar(tentar, 60))


def abrir_painel_de_pagar():
    clicar("Pagar selecionadas (1)")
    esperar(painel_aberto, 20)
    time.sleep(1)
    return painel_aberto()


def escolher_conta_de_origem():
    """Escolhe 'Conta: Et Banco (...)' em 'De onde sai o dinheiro' (o rotulo traz o saldo, que muda: casa pelo comeco)."""
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'De onde sai o dinheiro'); return l && document.getElementById(l.htmlFor); })()"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr("Conta: " + CONTA) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def abrir_pagar_e_marcar(nome):
    # Pela busca: sem filtro a lista para nas 200 primeiras por vencimento, e esta vence em 15 dias.
    ir(PAGAR + "?quem=Fornecedor%20de%20teste")
    esperar(lambda: linha_da_tabela(nome) is not None, 60)
    return marcar_conta(nome)


def enviar_e_esperar_fechar():
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), 60))


def id_do_lancamento(nome):
    href = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(nome) + ")); const a = tr && tr.querySelector('a[href*=\"/emporio/financeiro/lancamentos/\"]'); return a ? a.getAttribute('href') : null; })()")
    return href.split("?")[0].rsplit("/", 1)[1] if href else None


def linha_do_saldo_da_conta():
    ir(CAIXA)
    esperar(lambda: linha_da_tabela(CONTA) is not None, 60)
    return linha_da_tabela(CONTA)


def gaveta_da_loja():
    """O saldo da linha 'Et Loja 1 | Gaveta' da tabela 'Saldo de cada lugar' do Caixa (so ha um caixa na Et Loja 1)."""
    ir(CAIXA)
    esperar(lambda: linha_da_tabela(LOJA + " Gaveta") is not None, 60)
    return moeda(linha_da_tabela(LOJA + " Gaveta"))


def botoes_do_main(rotulo):
    return js("Array.from(document.querySelectorAll('main button')).filter(b => b.innerText.trim() === " + repr(rotulo) + ").length")


def abrir_estornar_no_main():
    """Clica no primeiro 'Estornar' do main, repetindo ate o painel abrir (antes de hidratar o clique nao faz nada)."""
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === 'Estornar'); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. Pagar parcial -----------------------------------------------------------------------------
passo("1. Financeiro paga R$ 40,00 de uma conta de R$ 100,00")
entrar("financeiro")
confere("marca a conta Et Despesa na lista A pagar", abrir_pagar_e_marcar("Et Despesa"), texto_principal(200))
antes = linha_da_tabela("Et Despesa")
print("   linha antes:", antes)
confere("a conta nasce 'Aberta' com R$ 100,00", bool(antes) and "Aberta" in antes and "100,00" in antes, antes)
confere("abre o painel 'Pagar contas'", abrir_painel_de_pagar(), painel()[:200])
confere("o valor a pagar vem com o que falta (100,00)", valor_por_aria("Valor a pagar de Et Despesa") == "100,00", valor_por_aria("Valor a pagar de Et Despesa"))
preencher_por_aria("Valor a pagar de Et Despesa", "150,00")
confere("escolhe a conta de origem Et Banco", escolher_conta_de_origem() is True)
enviar_painel()
time.sleep(1.5)
recusa = erro_do_campo("Valor a pagar por conta")
print("   recusa do valor acima do que falta:", recusa)
confere("valor acima do que falta recusa embaixo do campo, sem pagar", "passa do que falta" in recusa and painel_aberto(), recusa)
preencher_por_aria("Valor a pagar de Et Despesa", "40,00")
confere("o painel paga e fecha com R$ 40,00", enviar_e_esperar_fechar(), painel()[:200])
esperar(lambda: "Parcial" in (linha_da_tabela("Et Despesa") or ""), 40)
depois = linha_da_tabela("Et Despesa")
print("   linha depois:", depois)
confere("a lista mostra Parcial, falta R$ 60,00 e 'Pago R$ 40,00 de R$ 100,00'", bool(depois) and "Parcial" in depois and "60,00" in depois and "Pago R$ 40,00 de R$ 100,00" in depois, depois)
entry_id = id_do_lancamento("Et Despesa")
confere("achou o lancamento da conta pela lista", bool(entry_id), entry_id)

# --- 2. Estornar: recusa sem motivo, depois estorno parcial ------------------------------------------
passo("2. Detalhe do lancamento: estorno recusa sem motivo, e estorna R$ 15,00 com motivo")
ir("/emporio/financeiro/lancamentos/" + str(entry_id))
confere("o detalhe tem a secao Baixas, Parcial e 'Pago R$ 40,00 de R$ 100,00'", tem("Baixas") and tem("Parcial") and tem("Pago R$ 40,00 de R$ 100,00"), texto_principal(400))
confere("o Financeiro ve o botao Estornar", botoes_do_main("Estornar") >= 1, botoes_do_main("Estornar"))
confere("abre o painel Estornar", abrir_estornar_no_main(), painel()[:200])
padrao = js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === 'Valor a estornar'); const el = l && document.getElementById(l.htmlFor); return el ? el.value : null; })()")
confere("o valor a estornar vem com o que ainda pode voltar (40,00)", padrao == "40,00", padrao)
enviar_painel()
time.sleep(1.5)
print("   recusa do motivo:", erro_do_campo("Motivo"))
confere("sem motivo o painel recusa embaixo do campo 'Motivo'", "motivo" in erro_do_campo("Motivo").lower() and painel_aberto(), erro_do_campo("Motivo"))
preencher("Valor a estornar", "15,00")
preencher("Motivo", "Pagou a mais")
confere("o estorno com motivo fecha o painel", enviar_e_esperar_fechar(), painel()[:200])
esperar(lambda: "Pago R$ 25,00 de R$ 100,00" in texto_do_main(), 40)
print("   detalhe depois do estorno:", texto_principal(700))
confere("a linha 'Estorno' aparece com 'Motivo: Pagou a mais'", tem("Estorno") and tem("Motivo: Pagou a mais"), texto_principal(700))
confere("o pago liquido cai para R$ 25,00 de R$ 100,00 e a conta segue Parcial", tem("Pago R$ 25,00 de R$ 100,00") and tem("Parcial"), texto_principal(700))

# --- 3. O teto do estorno, no servidor ---------------------------------------------------------------
passo("3. O servidor recusa estornar mais do que ainda pode voltar (restam R$ 25,00)")
resumo = api("GET", "/api/v1/emporio/payables/summary")
itens = ((resumo.get("body") or {}).get("data") or {}).get("paid_items") or []
baixa = next((p for p in itens if p.get("entry_id") == entry_id and not p.get("is_reversal") and p.get("amount") == 40), None)
print("   baixa de R$ 40,00 achada pela API:", baixa and baixa.get("id"))
confere("achou a baixa original pela API (Pagos)", bool(baixa), [p.get("amount") for p in itens if p.get("entry_id") == entry_id])
r = api("POST", "/api/v1/emporio/payments/" + str((baixa or {}).get("id")) + "/reverse", {"operation_key": "roteiro-estorno-teto-1", "reason": "Alem do teto", "amount": 30})
print("   POST reverse de R$ 30,00 (restam R$ 25,00):", r)
erro = ((r.get("body") or {}).get("error") or {})
confere("o servidor recusa com 422, AMOUNT_EXCEEDS_REVERSIBLE e o campo amount", r["status"] == 422 and erro.get("code") == "AMOUNT_EXCEEDS_REVERSIBLE" and erro.get("field") == "amount", r)
ir("/emporio/financeiro/lancamentos/" + str(entry_id))
confere("e o pago liquido segue R$ 25,00 de R$ 100,00", tem("Pago R$ 25,00 de R$ 100,00"), texto_principal(400))

# --- 4. Extrato e saldo da conta -----------------------------------------------------------------------
passo("4. Extrato da conta mostra 'Estorno de baixa' e o saldo bate (300 - 40 + 15 = 275)")
linha = linha_do_saldo_da_conta()
print("   linha da conta no Caixa:", linha)
confere("a conta Et Banco mostra R$ 275,00", bool(linha) and "275,00" in linha, linha)
href = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(t => t.innerText.includes(" + repr(CONTA) + ")); const a = tr && tr.querySelector('a'); return a ? a.getAttribute('href') : null; })()")
confere("achou o link do extrato da conta", bool(href), href)
ir(href)
esperar(lambda: "Estorno de baixa" in texto_do_main(), 40)
print("   extrato:", texto_principal(500))
confere("o extrato tem 'Estorno de baixa'", tem("Estorno de baixa"), texto_principal(500))
confere("e o motivo 'Pagou a mais' junto", tem("Pagou a mais"), texto_principal(500))

# --- 5. Saldo negativo ---------------------------------------------------------------------------------------
passo("5. Pagar R$ 1.000,00 de uma conta com R$ 275,00 avisa o saldo negativo")
confere("marca a conta Et Despesa Grande", abrir_pagar_e_marcar("Et Despesa Grande"), texto_principal(200))
confere("abre o painel 'Pagar contas'", abrir_painel_de_pagar(), painel()[:200])
confere("escolhe a conta de origem Et Banco", escolher_conta_de_origem() is True)
enviar_painel()
esperar(lambda: "confirmar mesmo assim" in js("(() => { const b = document.querySelector('[role=dialog] button[type=submit]'); return b ? b.innerText.toLowerCase() : ''; })()"), 40)
aviso = painel()
print("   painel:", aviso.replace("\n", " | ")[:400])
confere("o aviso traz o saldo atual R$ 275,00", "Saldo atual R$ 275,00" in aviso, aviso[:300])
confere("o aviso traz o saldo resultante (725,00 negativo)", "725,00" in aviso and "negativa" in aviso, aviso[:300])
botao = js("(() => { const b = document.querySelector('[role=dialog] button[type=submit]'); return b ? b.innerText.trim() : ''; })()")
confere("o botao vira 'Confirmar mesmo assim'", botao == "Confirmar mesmo assim", botao)
confere("a confirmacao paga e fecha o painel", enviar_e_esperar_fechar(), painel()[:200])
linha = linha_do_saldo_da_conta()
print("   linha da conta no Caixa:", linha)
confere("a conta Et Banco fica negativa em R$ 725,00", bool(linha) and "725,00" in linha and moeda(linha) is not None and moeda(linha) < 0, linha)

# --- 6. Gestor nao ve Estornar ---------------------------------------------------------------------------------
passo("6. Gestor da loja nao ve 'Estornar'; o Dono ve")
entrar("gestor")
ir("/emporio/financeiro/lancamentos/" + str(entry_id))
print("   o que o Gestor ve:", texto_principal(300))
confere("o Gestor abriu o lancamento (a secao Baixas esta na tela)", tem("Baixas") and not eh_404(), texto_principal(300))
confere("o Gestor NAO ve nenhum botao 'Estornar'", botoes_do_main("Estornar") == 0, botoes_do_main("Estornar"))
entrar("dono")
ir("/emporio/financeiro/lancamentos/" + str(entry_id))
confere("o Dono ve o botao 'Estornar' no mesmo lancamento", botoes_do_main("Estornar") >= 1, botoes_do_main("Estornar"))

# --- 7. Estornar recebimento e cancelar a venda: a gaveta volta uma vez so ---------------------------------------
passo("7. Dono: estorna R$ 40,00 do recebimento em dinheiro e cancela a venda; a gaveta volta uma vez so")
gaveta0 = gaveta_da_loja()
print("   gaveta da Et Loja 1 antes:", gaveta0)
confere("a gaveta parte de R$ 100,00 (o fiado recebido em dinheiro)", gaveta0 == 100.0, gaveta0)
lista = (lambda d: d.get("items") if isinstance(d, dict) else d)((api("GET", "/api/v1/emporio/customers?q=Et%20Maria")["body"] or {}).get("data")) or []
maria = next((x for x in lista if x.get("name") == "Et Maria"), None)
confere("achou a cliente Et Maria pela API", bool(maria), lista)
ir("/emporio/clientes/" + str((maria or {}).get("id")))
esperar(lambda: tem("Recebimentos"), 60)
confere("a ficha da cliente mostra o botao Estornar no recebimento", botoes_do_main("Estornar") >= 1, texto_principal(300))
confere("abre o painel Estornar", abrir_estornar_no_main(), painel()[:200])
# C32 (controle): a baixa simples (sem desconto nem encargos) abre com o valor editavel.
VALOR_DO_ESTORNO = "(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === 'Valor a estornar'); const el = l && document.getElementById(l.htmlFor); return el ? [el.readOnly, el.value] : null; })()"
FRASE_INTEIRA = "Esta baixa teve desconto ou encargos: só se estorna inteira."
v_simples = js(VALOR_DO_ESTORNO)
confere("baixa simples: o 'Valor a estornar' abre editavel e sem a frase", bool(v_simples) and v_simples[0] is False and FRASE_INTEIRA not in painel(), [v_simples, painel()[:200]])
confere("A7: baixa simples: a frase do painel continua 'Recebimento de R$ 100,00 em <data>'", bool(re.search(r"Recebimento de R\$ 100,00 em \d{2}/\d{2}/\d{4}", painel())), painel()[:300])
preencher("Valor a estornar", "40,00")
preencher("Motivo", "Troco errado")
confere("o estorno do recebimento fecha o painel", enviar_e_esperar_fechar(), painel()[:200])
esperar(lambda: tem("Estorno de recebimento"), 15)
confere("SEM recarregar, a lista da ficha ja mostra 'Estorno de recebimento' com 'Motivo: Troco errado'", tem("Estorno de recebimento") and tem("Motivo: Troco errado"), texto_principal(600))
# O botao que sobra e o da baixa de R$ 100,00 com R$ 60,00 ainda a voltar: a lista congelada ainda diria 100,00.
abrir_estornar_no_main()
padrao_depois = js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === 'Valor a estornar'); const el = l && document.getElementById(l.htmlFor); return el ? el.value : null; })()")
confere("SEM recarregar, o botao Estornar ja oferece so o que falta voltar (60,00, nao 100,00)", padrao_depois == "60,00", padrao_depois)
ir("/emporio/clientes/" + str((maria or {}).get("id")))
esperar(lambda: tem("Estorno de recebimento"), 40)
confere("recarregada, a ficha mostra 'Estorno de recebimento' com 'Motivo: Troco errado'", tem("Estorno de recebimento") and tem("Motivo: Troco errado"), texto_principal(600))
href_venda = js("(() => { const a = document.querySelector('main a[href^=\"/emporio/vendas/\"]'); return a ? a.getAttribute('href') : null; })()")
confere("achou o link da venda na ficha", bool(href_venda), href_venda)
gaveta1 = gaveta_da_loja()
print("   gaveta depois do estorno:", gaveta1)
confere("a gaveta caiu para R$ 60,00", gaveta1 == 60.0, gaveta1)
ir(href_venda)
confere("abre 'Cancelar venda'", bool(esperar(lambda: clicar("Cancelar venda"), 60)))
esperar(painel_aberto, 20)
time.sleep(1)
preencher("Motivo", "Cliente desistiu")
confere("o cancelamento fecha o painel", enviar_e_esperar_fechar(), painel()[:200])
esperar(lambda: tem("cancelada"), 40)
confere("a venda aparece como cancelada", tem("cancelada"), texto_principal(300))
gaveta2 = gaveta_da_loja()
print("   gaveta depois do cancelamento:", gaveta2)
confere("a gaveta volta a R$ 0,00: o dinheiro devolveu UMA vez so (dobro daria -R$ 40,00)", gaveta2 == 0.0, gaveta2)

# --- 8. Transferir de conta sem saldo: aviso, confirmacao e saldo negativo (Q402) ---------------------------------------
def escolher_por_prefixo(rotulo, prefixo):
    """Como `escolher`, mas casa o comeco da opcao (o rotulo da conta traz o saldo, que muda)."""
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr(prefixo) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def rotulo_do_botao_de_enviar():
    return js("(() => { const b = document.querySelector('[role=dialog] button[type=submit]'); return b ? b.innerText.trim() : ''; })()")


for largura_da_tela, esperado in ((1280, -736.0), (390, None)):
    passo("8. Dono transfere R$ 10,00 (muda para 11,00) da Et Banco (sem saldo) a " + str(largura_da_tela) + " px")
    cdp("Emulation.setDeviceMetricsOverride", width=largura_da_tela, height=900, deviceScaleFactor=1, mobile=largura_da_tela < 600)
    entrar("dono")
    ir(CAIXA + "?aba=contas")
    esperar(lambda: linha_da_tabela(CONTA) is not None, 60)
    ir(CAIXA + "?aba=transferencias")
    confere("abre o painel 'Transferir dinheiro'", bool(esperar(lambda: clicar("Transferir dinheiro"), 40)))
    esperar(painel_aberto, 20)
    time.sleep(1)
    confere("escolhe a origem Et Banco", escolher_por_prefixo("De", "Conta: " + CONTA) is True)
    confere("escolhe o destino, a gerencia da Et Loja 1", escolher_por_prefixo("Para", "Com a gerência: " + LOJA) is True)
    preencher("Valor (R$)", "10,00")
    enviar_painel()
    esperar(lambda: rotulo_do_botao_de_enviar() == "Confirmar mesmo assim", 40)
    aviso_t = painel()
    print("   painel:", aviso_t.replace("\n", " | ")[:400])
    confere("o aviso traz 'Saldo atual' e 'Depois desta transferência'", "Saldo atual" in aviso_t and "Depois desta transferência" in aviso_t, aviso_t[:300])
    confere("o botao vira 'Confirmar mesmo assim'", rotulo_do_botao_de_enviar() == "Confirmar mesmo assim", rotulo_do_botao_de_enviar())
    if largura_da_tela < 600:
        w = js("document.documentElement.scrollWidth")
        v = js("Array.from(document.querySelectorAll('[role=dialog] [role=alert] span')).map(s => s.getClientRects().length)")
        confere("a 390 px os valores do aviso ficam inteiros numa linha e a tela nao rola", v == [1, 1] and w is not None and w <= 390, [v, w])
    # Mudar o valor desfaz o aviso (o botao volta a 'Transferir'); depois a confirmacao e pedida de novo.
    preencher("Valor (R$)", "11,00")
    time.sleep(0.5)
    confere("mudar o valor desfaz o aviso", rotulo_do_botao_de_enviar() == "Transferir", rotulo_do_botao_de_enviar())
    enviar_painel()
    esperar(lambda: rotulo_do_botao_de_enviar() == "Confirmar mesmo assim", 40)
    confere("o aviso volta no reenvio", rotulo_do_botao_de_enviar() == "Confirmar mesmo assim", rotulo_do_botao_de_enviar())
    confere("a confirmacao transfere e fecha o painel", enviar_e_esperar_fechar(), painel()[:200])
    linha = linha_do_saldo_da_conta()
    print("   linha da conta no Caixa:", linha)
    if esperado is not None:
        confere("a conta Et Banco fica em -R$ 736,00", moeda(linha) == esperado, linha)
    else:
        confere("a conta Et Banco segue negativa (-R$ 747,00)", moeda(linha) == -747.0, linha)

cdp("Emulation.clearDeviceMetricsOverride")

# --- 9. Baixa com desconto (C32) e aviso de saldo negativo apagado ao mudar data ou motivo (C33) -----------------------
passo("9. Baixa com desconto abre com o valor travado; mudar a data ou o motivo apaga o aviso de saldo negativo")
entrar("dono")
lista = (lambda d: d.get("items") if isinstance(d, dict) else d)((api("GET", "/api/v1/emporio/customers?q=Et%20Joana")["body"] or {}).get("data")) or []
joana = next((x for x in lista if x.get("name") == "Et Joana"), None)
confere("achou a cliente Et Joana pela API", bool(joana), lista)
ir("/emporio/clientes/" + str((joana or {}).get("id")))
esperar(lambda: tem("Recebimentos"), 60)
confere("abre o painel Estornar da baixa com desconto", abrir_estornar_no_main(), texto_principal(300))
travado = js(VALOR_DO_ESTORNO)
confere("baixa com desconto: o 'Valor a estornar' e so para leitura, com 50,00 (45 em dinheiro e 5 de desconto)", bool(travado) and travado[0] is True and travado[1] == "50,00", travado)
confere("baixa com desconto: a frase '" + FRASE_INTEIRA + "' aparece", FRASE_INTEIRA in painel(), painel()[:400])
confere("A7: o painel diz 'Recebimento de R$ 45,00, mais R$ 5,00 de desconto'", bool(re.search(r"Recebimento de R\$ 45,00, mais R\$ 5,00 de desconto, em \d{2}/\d{2}/\d{4}", painel())), painel()[:400])


def celula_do_valor(trecho_da_linha):
    """As linhas visiveis da celula Valor (a quinta) da primeira linha da tabela que contem o trecho."""
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho_da_linha) + ")); return tr ? tr.children[4].innerText.replace(/\\u00a0/g, ' ').split('\\n').map(s => s.trim()).filter(Boolean) : null; })()")


confere("A7: na coluna Valor, 'mais R$ 5,00 de desconto' embaixo de 'R$ 45,00'", celula_do_valor("R$ 45,00") == ["R$ 45,00", "mais R$ 5,00 de desconto"], celula_do_valor("R$ 45,00"))

AVISO_NA_TELA = lambda: "Saldo atual" in painel()


def pedir_o_aviso(momento):
    enviar_painel()
    ok = bool(esperar(lambda: rotulo_do_botao_de_enviar() == "Confirmar mesmo assim" and AVISO_NA_TELA(), 40))
    confere(momento + ": o aviso de saldo negativo abre e o botao diz 'Confirmar mesmo assim'", ok, [rotulo_do_botao_de_enviar(), painel()[:300]])


preencher("Motivo", "Desconto errado")
pedir_o_aviso("antes de mudar a data")
ontem = js("new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() - 86400000))")
preencher("Data do estorno", ontem)
time.sleep(0.8)
confere("mudar a data apaga o aviso", not AVISO_NA_TELA(), painel()[:300])
confere("mudar a data: o botao volta a 'Estornar'", rotulo_do_botao_de_enviar() == "Estornar", rotulo_do_botao_de_enviar())
preencher("Data do estorno", js("new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())"))
time.sleep(0.5)
# Quando o aviso ficou na tela (o defeito), o botao ja diz "Confirmar mesmo assim" e reenviar gravaria o estorno:
# fecha e abre de novo antes de pedir o aviso para o motivo.
if rotulo_do_botao_de_enviar() != "Estornar":
    press_key("Escape")
    esperar(lambda: not painel_aberto(), 10)
    time.sleep(0.8)
    abrir_estornar_no_main()
    preencher("Motivo", "Desconto errado")
pedir_o_aviso("antes de mudar o motivo")
preencher("Motivo", "Desconto lancado a maior")
time.sleep(0.8)
confere("mudar o motivo apaga o aviso e o botao volta a 'Estornar'", not AVISO_NA_TELA() and rotulo_do_botao_de_enviar() == "Estornar", [rotulo_do_botao_de_enviar(), painel()[:300]])
press_key("Escape")
esperar(lambda: not painel_aberto(), 10)
ir("/emporio/clientes/" + str((joana or {}).get("id")))
esperar(lambda: tem("Recebimentos"), 60)
confere("sem confirmar, nada foi estornado", not tem("Estorno de recebimento"), texto_principal(400))

# --- 10. A7: a linha pequena a 390 px, e a baixa com juros e multa -----------------------------------------------------
passo("10. A linha pequena cabe a 390 px; baixa com juros e multa diz 'sendo ... de juros e multa'")
lista = (lambda d: d.get("items") if isinstance(d, dict) else d)((api("GET", "/api/v1/emporio/customers?q=Et%20Rita")["body"] or {}).get("data")) or []
rita = next((x for x in lista if x.get("name") == "Et Rita"), None)
confere("achou a cliente Et Rita pela API", bool(rita), lista)
for cliente_, valor_, linha_pequena in ((joana, "R$ 45,00", "mais R$ 5,00 de desconto"), (rita, "R$ 53,00", "sendo R$ 3,00 de juros e multa")):
    cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
    ir("/emporio/clientes/" + str((cliente_ or {}).get("id")))
    esperar(lambda: celula_do_valor(valor_) is not None, 60)
    confere("390 px: a celula Valor traz '" + linha_pequena + "'", linha_pequena in (celula_do_valor(valor_) or []), celula_do_valor(valor_))
    larg = js("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
    confere("390 px, " + linha_pequena + ": a pagina nao rola de lado", larg[1] <= 390 and larg[0] <= larg[1], larg)
    cdp("Emulation.clearDeviceMetricsOverride")

cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
ir("/emporio/clientes/" + str((rita or {}).get("id")))
esperar(lambda: celula_do_valor("R$ 53,00") is not None, 60)
confere("juros: na coluna Valor, 'sendo R$ 3,00 de juros e multa' embaixo de 'R$ 53,00'", celula_do_valor("R$ 53,00") == ["R$ 53,00", "sendo R$ 3,00 de juros e multa"], celula_do_valor("R$ 53,00"))
confere("juros: abre o painel Estornar", abrir_estornar_no_main(), texto_principal(300))
confere("juros: o painel diz 'Recebimento de R$ 53,00, sendo R$ 3,00 de juros e multa'", bool(re.search(r"Recebimento de R\$ 53,00, sendo R\$ 3,00 de juros e multa, em \d{2}/\d{2}/\d{4}", painel())), painel()[:400])
travado = js(VALOR_DO_ESTORNO)
confere("juros: o 'Valor a estornar' e so para leitura, com 50,00 (o principal)", bool(travado) and travado[0] is True and travado[1] == "50,00", travado)
press_key("Escape")
esperar(lambda: not painel_aberto(), 10)
cdp("Emulation.clearDeviceMetricsOverride")
