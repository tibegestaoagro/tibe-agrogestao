# Validacao viva da conta a receber manual, do lancamento direto, da previsao e do pedido de pagamento por conta do
# Meu Emporio (Documento Mestre, Entrega 2b-2; Task 12b do plano de 2026-12-01):
#
#   1. Dono cria uma conta a receber de "outro" (Tp Fulano, R$ 3.000,00) em 3 parcelas: "Dividir em N parcelas" gera as
#      linhas e o total e conferido (parcela alterada recusa embaixo de Parcelas); a lista de avulsas mostra "Parcela
#      2/3" com o devedor; a parcela 2 e recebida por PIX dali (a Tp Banco ganha R$ 1.000,00); "Arquivar" com
#      motivo e o grupo todo e arquivado, as duas parcelas que seguiam abertas
#   2. Dono cria uma conta a receber para o cliente Tp Cliente (R$ 500,00): aparece UMA vez (na linha do cliente, nao
#      duplicada na lista de avulsas) e na ficha do cliente
#   3. Dono lanca uma SAIDA direta de R$ 1.500,00 da Tp Banco (saldo R$ 1.000,00): o aviso de saldo negativo
#      aparece, "Confirmar mesmo assim" lanca, o selo "Lancamento direto" aparece em "Pago no periodo", o estorno com
#      motivo devolve o saldo e nada sobra em A pagar; uma ENTRADA direta de R$ 250,00 na gaveta aparece em "Recebido
#      no periodo" com o selo e a gaveta ganha R$ 250,00
#   4. Previsao: o fiado vencido do Tp Devedor (R$ 80,00) esta na faixa "Atrasados sem previsao" da projecao; "Prever"
#      para daqui a 10 dias com motivo tira o titulo da faixa e o poe na semana certa
#   5. Aprovacoes: os dois pedidos pendentes do Gestor mostram os valores guardados (dinheiro R$ 400,00 com desconto de
#      R$ 600,00 e o motivo; pagamento parcial de R$ 700,00 de R$ 1.000,00)
#   6. O Gestor da loja (sem o papel "dinheiro") nao ve "Lancamento direto"; o Financeiro ve nas mesmas telas
#
# Valores no cabecalho do cenario (todos na "Tp Loja 1"): Tp Banco sem saldo inicial, Tp Banco 2 com R$ 5.000,00.
#
# cenario: scripts/_cenario-emporio-titulos-e-previsao.ts
# sessao: dono owner@example.com
# sessao: financeiro tp-financeiro@teste.local
# sessao: gestor tp-gestor@teste.local
import datetime
import re

NBSP = chr(160)
LOJA = "Tp Loja 1"


def id_da_loja():
    resp = api("GET", "/api/v1/emporio/establishments")
    dados = (resp.get("body") or {}).get("data") if isinstance(resp, dict) else None
    dados = dados.get("items") if isinstance(dados, dict) else dados
    return next((x["id"] for x in (dados or []) if x.get("name") == LOJA), None)


CONTA = "Tp Banco"
RECEBER = "/emporio/financeiro/receber"
PAGAR = "/emporio/financeiro/pagar"
HOJE = "/emporio/financeiro"
CAIXA = "/emporio/caixa?aba=contas"  # Onda 6: "Saldo de cada lugar" (contas e gavetas) fica na aba Contas

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def moeda(texto):
    m = re.search(r"(-?)\s*R\$\s*(-?)\s*([\d.]+,\d{2})", (texto or "").replace(NBSP, " "))
    if not m:
        return None
    n = float(m.group(3).replace(".", "").replace(",", "."))
    return -n if (m.group(1) or m.group(2)) else n


def linhas_da_tabela():
    """O texto (em uma linha) de cada <tr> de corpo do main."""
    return js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []


def linhas_com(trecho):
    return [l for l in linhas_da_tabela() if trecho in l]


def linha_da_tabela(texto):
    achadas = linhas_com(texto)
    return achadas[0] if achadas else None


def clicar_no_painel(rotulo):
    return bool(js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def preencher_por_aria(rotulo, valor):
    return js("(() => { const el = document.querySelector('[role=dialog] [aria-label=' + JSON.stringify(" + repr(rotulo) + ") + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def valor_por_aria(rotulo):
    return js("(() => { const el = document.querySelector('[role=dialog] [aria-label=' + JSON.stringify(" + repr(rotulo) + ") + ']'); return el ? el.value : null; })()")


def valor_do_campo(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? (el.value !== undefined && el.tagName !== 'BUTTON' ? el.value : el.innerText) : null; })()")


def abrir_pela_linha(trecho, rotulo, segundos=60):
    """Clica no botao `rotulo` da <tr> que tem `trecho`, repetindo ate o painel abrir (antes de hidratar o clique nao faz nada)."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho) + ") && Array.from(tr.querySelectorAll('button')).some(b => b.innerText.trim() === " + repr(rotulo) + ")); if (r) Array.from(r.querySelectorAll('button')).find(b => b.innerText.trim() === " + repr(rotulo) + ").click(); })()")
        time.sleep(2)
    return painel_aberto()


def abrir_botao(rotulo, segundos=60):
    """Abre o painel pelo botao `rotulo` do corpo da pagina (fora de tabela), repetindo ate abrir."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


def tem_botao_no_main(rotulo):
    return bool(js("Array.from(document.querySelectorAll('main button')).some(x => x.innerText.trim() === " + repr(rotulo) + ")"))


def enviar_e_esperar_fechar():
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), 60))


def escolher_subcentro(rotulo, nome):
    """Abre o seletor de subcentro do campo `rotulo`, pesquisa pelo nome e toca na opcao (a arvore e lida da API ao montar)."""
    abrir = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = raiz && Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const b = l && document.getElementById(l.htmlFor); if (!b || b.disabled) return false; if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()"
    if not esperar(lambda: bool(js(abrir)), 40):
        return "SEM SELETOR"
    if not esperar(lambda: js("!!document.querySelector('[role=dialog] input[type=search]')"), 10):
        return "LISTA NAO ABRIU"
    js("(() => { const el = document.querySelector('[role=dialog] input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(nome) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)
    linha = "Array.from(document.querySelectorAll('[role=dialog] [role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().includes(" + repr(nome) + "))"
    if not esperar(lambda: js("!!(" + linha + ")"), 10):
        return "SEM OPCAO"
    js("(" + linha + ").click()")
    time.sleep(0.8)
    return True


def escolher_por_prefixo(rotulo, prefixo):
    """Escolhe no Select (Radix) do campo `rotulo` a opcao cujo texto COMECA com `prefixo` (o rotulo traz o saldo, que muda)."""
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr(prefixo) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def alertas_do_painel():
    return js("Array.from(document.querySelectorAll('[role=dialog] [role=alert]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim())") or []


def texto_do_botao_de_enviar():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && d.querySelector('button[type=submit]'); return b ? b.innerText.trim() : ''; })()") or "")


def saldo_da_conta():
    ir(CAIXA)
    esperar(lambda: linha_da_tabela(CONTA) is not None, 60)
    return moeda((linha_da_tabela(CONTA) or "").replace(CONTA, ""))


def gaveta_da_loja():
    ir(CAIXA)
    esperar(lambda: linha_da_tabela(LOJA + " Gaveta") is not None, 60)
    return moeda((linha_da_tabela(LOJA + " Gaveta") or "").replace(LOJA, ""))


def avulsas():
    """As linhas da lista 'Contas a receber avulsas' (a marca data-titulo-avulso)."""
    return js("Array.from(document.querySelectorAll('tr[data-titulo-avulso]')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []


def esperar_receber(trecho_ou_none):
    """A tela A receber terminou de carregar (o resumo ou uma lista existe)."""
    esperar(lambda: "A receber" in titulo_da_tela(), 90)
    time.sleep(1)


def faixa_dos_atrasados():
    return (js("(() => { const f = document.querySelector('[data-testid=atrasados-sem-previsao]'); return f ? f.innerText : null; })()") or "")


def linha_da_semana(numero):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.children[0] && x.children[0].innerText.replace(/\\u00a0/g, ' ').trim().startsWith('Semana " + str(numero) + "')); return tr ? tr.innerText.replace(/\\u00a0/g, ' ') : ''; })()") or ""


def alguma_semana_com(trecho):
    return js("Array.from(document.querySelectorAll('main tbody tr')).some(x => x.children[0] && x.children[0].innerText.startsWith('Semana') && x.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho) + "))")


def hoje_em_brasilia():
    return js("new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())")


def esperar_projecao():
    """Entrega 4b: a projecao virou o 'Fluxo de caixa' da aba Dinheiro das Estatisticas (a tela espera o saldo inicial)."""
    return esperar(lambda: "Saldo inicial (antes de" in texto_do_main(), 120)


def faixa_em_numeros():
    """(contas, a receber, a pagar) em centavos da faixa Atrasados sem previsao, ou None sem faixa."""
    t = faixa_dos_atrasados().replace(NBSP, " ").replace("\n", " ")
    m = re.search(r"(\d+) contas? com a data já passada: a receber R\$ ([\d.]+,\d{2}), a pagar R\$ ([\d.]+,\d{2})", t)
    if not m:
        return None
    cent = lambda s: int(s.replace(".", "").replace(",", ""))
    return (int(m.group(1)), cent(m.group(2)), cent(m.group(3)))


def dia_do_fluxo(dia_iso):
    """O dia no fluxo de caixa de todas as empresas (API), para conferir o que entra em hoje+10."""
    r = api("GET", "/api/v1/emporio/finance/cash-flow?de=" + dia_iso + "&ate=" + dia_iso + "&agrupar=dia")
    dias = ((r.get("body") or {}).get("data") or {}).get("days") or []
    return dias[0] if dias else {}


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. Conta a receber de "outro" em 3 parcelas -------------------------------------------------------
passo("1. Dono cria a conta a receber de Tp Fulano (R$ 3.000,00) em 3 parcelas")
entrar("dono")
ir(RECEBER + "?modo=cliente")
confere("a tela A receber abre", not eh_404() and "A receber" in titulo_da_tela(), texto_principal(120))
confere("o Dono ve o botao Nova conta a receber", bool(esperar(lambda: tem_botao_no_main("Nova conta a receber"), 60)), texto_principal(200))
confere("abre o painel Nova conta a receber", abrir_botao("Nova conta a receber"), painel()[:200])
escolher("Loja", LOJA)
confere("escolhe quem vai pagar: Outro", escolher("Quem vai pagar", "Outro (nome livre)") is True, painel()[:200])
preencher("Nome de quem deve", "Tp Fulano")
preencher("Descrição", "Tp Venda de cavalo")
confere("escolhe o subcentro de receita", escolher_subcentro("Subcentro de receita", "Receitas a classificar") is True, painel()[:300])
preencher("Valor total (R$)", "3.000,00")
preencher("Documento", "NF 123")
time.sleep(1)
preencher("Dividir em", "3")
confere("clica Dividir em N parcelas", clicar_no_painel("Dividir em N parcelas"), painel()[-300:])
time.sleep(1)
texto = painel()
confere("o painel gerou as parcelas 1/3, 2/3 e 3/3", "Parcela 1/3" in texto and "Parcela 2/3" in texto and "Parcela 3/3" in texto, texto[-500:])
confere("cada parcela vale 1000,00 e a soma fecha", valor_por_aria("Valor da parcela 1") == "1000,00" and valor_por_aria("Valor da parcela 3") == "1000,00" and "Soma das parcelas: R$ 3.000,00 de R$ 3.000,00. Fecha." in texto, [valor_por_aria("Valor da parcela 1"), valor_por_aria("Valor da parcela 3"), texto[-200:]])
# Total que nao fecha: a parcela 3 vai a 1.500,00, e o painel recusa embaixo de Parcelas.
preencher_por_aria("Valor da parcela 3", "1.500,00")
time.sleep(1)
confere("a linha de status diz Nao fecha ainda", "Não fecha ainda" in painel(), painel()[-250:])
enviar_painel()
time.sleep(2)
confere("o total que nao fecha recusa com o painel aberto (As parcelas somam R$ 3.500,00)", painel_aberto() and "As parcelas somam" in painel() and "3.500,00" in painel(), painel()[-400:])
preencher_por_aria("Valor da parcela 3", "1.000,00")
time.sleep(1)
confere("o painel envia e fecha", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: len(linhas_com("Tp Fulano")) == 3, 60)
fulano = [l for l in avulsas() if "Tp Fulano" in l]
print("   avulsas de Tp Fulano:", fulano)
confere("a lista de avulsas tem as 3 parcelas de Tp Fulano", len(fulano) == 3, fulano)
confere("a parcela 2 mostra o selo Parcela 2/3 e o documento NF 123", any("Parcela 2/3" in l and "NF 123" in l for l in fulano), fulano)
confere("o devedor aparece na linha (Tp Fulano) e na descricao (Tp Venda de cavalo)", all("Tp Fulano" in l and "Tp Venda de cavalo" in l for l in fulano), fulano)

passo("1b. Recebe a parcela 2 por PIX, dali mesmo")
confere("abre o painel Receber da parcela 2", abrir_pela_linha("Parcela 2/3", "Receber"), texto_principal(200))
confere("o painel e o de receber conta e diz quem deve", "Receber conta" in painel() and "Tp Fulano" in painel(), painel()[:300])
confere("escolhe PIX como forma", escolher("Como pagou", "PIX (entra na conta PIX da loja)") is True, painel()[:300])
time.sleep(2)
confere("a conta do PIX (Tp Banco) vem escolhida", "Tp Banco" in painel(), painel()[:400])
confere("o recebimento fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: not any("Parcela 2/3" in l for l in avulsas()), 40)
depois = [l for l in avulsas() if "Tp Fulano" in l]
confere("a parcela 2 saiu da lista (quitada); ficam as parcelas 1/3 e 3/3", len(depois) == 2 and not any("Parcela 2/3" in l for l in depois), depois)
saldo1 = saldo_da_conta()
confere("a Tp Banco tem R$ 1.000,00 (o PIX da parcela)", saldo1 == 1000.0, saldo1)

passo("1c. Cancela as parcelas abertas do grupo com motivo")
ir(RECEBER + "?modo=cliente")
esperar(lambda: len([l for l in avulsas() if "Tp Fulano" in l]) == 2, 60)
confere("abre Arquivar na parcela 1/3", abrir_pela_linha("Parcela 1/3", "Arquivar"), texto_principal(200))
enviar_painel()
time.sleep(2)
confere("sem motivo o painel recusa embaixo de Motivo", painel_aberto() and bool(erro_do_campo("Motivo")), erro_do_campo("Motivo"))
preencher("Motivo", "Contrato desfeito")
confere("o painel oferece arquivar tambem as outras parcelas do grupo", marcar("Arquivar também as outras parcelas") is True, painel()[-300:])
confere("o arquivamento fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: len([l for l in avulsas() if "Tp Fulano" in l]) == 0, 60)
confere("as duas parcelas abertas sairam da lista", len([l for l in avulsas() if "Tp Fulano" in l]) == 0, avulsas())
saldo1b = saldo_da_conta()
confere("a Tp Banco segue com R$ 1.000,00 (a parcela recebida nao foi tocada)", saldo1b == 1000.0, saldo1b)

# --- 2. Conta a receber de cliente: aparece uma vez ------------------------------------------------------
passo("2. Dono cria a conta a receber do cliente Tp Cliente (R$ 500,00): aparece uma vez, e na ficha")
ir(RECEBER + "?modo=cliente")
esperar(lambda: tem_botao_no_main("Nova conta a receber"), 60)
confere("abre o painel Nova conta a receber", abrir_botao("Nova conta a receber"), painel()[:200])
escolher("Loja", LOJA)
confere("escolhe o cliente Tp Cliente na janela de busca", escolher_cliente("Tp Cliente") is True, painel()[:300])
preencher("Descrição", "Tp Mensalidade")
confere("escolhe o subcentro de receita", escolher_subcentro("Subcentro de receita", "Receitas a classificar") is True, painel()[:300])
preencher("Valor total (R$)", "500,00")
preencher("Documento", "REC 77")
time.sleep(1)
confere("a conta de uma parcela fecha: Soma das parcelas R$ 500,00 de R$ 500,00", "Soma das parcelas: R$ 500,00 de R$ 500,00. Fecha." in painel(), painel()[-250:])
confere("o painel envia e fecha", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: len(linhas_com("Tp Cliente")) >= 1, 60)
time.sleep(2)
na_linha = linhas_com("Tp Cliente")
print("   linhas com Tp Cliente:", na_linha)
confere("Tp Cliente aparece em UMA linha da tela A receber", len(na_linha) == 1, na_linha)
confere("a linha do cliente traz a parcela manual (REC 77) e o valor R$ 500,00", len(na_linha) == 1 and "REC 77" in na_linha[0] and "R$ 500,00" in na_linha[0], na_linha)
duplicada = [l for l in avulsas() if "Tp Mensalidade" in l or "Tp Cliente" in l]
confere("a lista de avulsas NAO repete a conta do cliente", len(duplicada) == 0, duplicada)

href = None
ir("/emporio/clientes?q=Tp%20Cliente")
href = esperar(lambda: js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Tp Cliente'); return a ? a.getAttribute('href') : null; })()"), 40)
confere("achou a ficha de Tp Cliente", bool(href), href)
ir(str(href))
esperar(lambda: "Em aberto" in texto_do_main(), 40)
ficha = texto_do_main().replace("\n", " ")
trecho = ficha[ficha.find("Em aberto"):][:80] if "Em aberto" in ficha else ""
confere("a ficha mostra R$ 500,00 em aberto", "R$ 500,00" in trecho, trecho)
confere("a ficha tem o botao Prever (conta aberta do cliente)", tem_botao_no_main("Prever"), ficha[:200])

# --- 3. Lancamento direto -------------------------------------------------------------------------------
passo("3. Dono lanca a saida direta de R$ 1.500,00 da Tp Banco (saldo R$ 1.000,00)")
# O Dono, e nao o Financeiro: o teto de aprovacao (R$ 500,00 no cenario) vale para o Financeiro, que tambem lanca
# so pela conta bancaria (o dinheiro da gaveta e com a loja).
entrar("dono")
ir(HOJE)
confere("a tela Hoje abre para o Dono", not eh_404(), texto_principal(120))
confere("o Dono ve o botao Lancamento direto", bool(esperar(lambda: tem_botao_no_main("Lançamento direto"), 60)), texto_principal(200))
confere("abre o painel Lancamento direto", abrir_botao("Lançamento direto"), painel()[:200])
escolher("Loja", LOJA)
confere("o tipo nasce em Saida", "Saída" in (valor_do_campo("Tipo") or ""), valor_do_campo("Tipo"))
preencher("Valor (R$)", "1.500,00")
preencher("Descrição", "Tp Compra de lenha")
confere("escolhe o subcentro de despesa", escolher_subcentro("Subcentro de despesa", "A classificar") is True, painel()[:300])
# Onda 2 (C160): a saida direta exige para quem e (o painel abre em Fornecedor): aqui, um nome livre.
confere("escolhe 'Para quem' Outro (nome livre)", escolher("Para quem", "Outro (nome livre)") is True, painel()[:300])
preencher("Nome", "Tp Lenhador")
confere("escolhe a conta Tp Banco como origem", escolher_por_prefixo("De onde sai o dinheiro", "Conta: Tp Banco (") is True, painel()[:300])
enviar_painel()
time.sleep(3)
avisos = alertas_do_painel()
print("   alertas do painel:", avisos)
confere("o aviso de saldo negativo aparece com o painel aberto (Saldo atual R$ 1.000,00 ... negativa)", painel_aberto() and any("Saldo atual" in a and "1.000,00" in a and "negativa" in a for a in avisos), avisos)
confere("o botao de enviar virou Confirmar mesmo assim", texto_do_botao_de_enviar() == "Confirmar mesmo assim", texto_do_botao_de_enviar())
confere("o lancamento confirmado fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
saldo2 = saldo_da_conta()
confere("a Tp Banco ficou negativa em R$ -500,00 (1.000,00 - 1.500,00)", saldo2 == -500.0, saldo2)

passo("3b. A saida direta aparece em Pago no periodo com o selo; o estorno com motivo devolve o saldo")
ir(PAGAR + "?ver=pago")
esperar(lambda: len(linhas_com("Lançamento direto")) >= 1, 60)
pagas = linhas_com("Lançamento direto")
print("   pagas com selo:", pagas)
confere("Pago no periodo tem uma linha com o selo Lancamento direto e R$ 1.500,00", len(pagas) == 1 and "1.500,00" in pagas[0], pagas)
confere("abre o painel Estornar pela linha", abrir_pela_linha("Lançamento direto", "Estornar"), texto_principal(200))
enviar_painel()
time.sleep(2)
confere("sem motivo o estorno recusa embaixo de Motivo", painel_aberto() and bool(erro_do_campo("Motivo")), erro_do_campo("Motivo"))
preencher("Motivo", "Lancado errado")
confere("o estorno fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
saldo3 = saldo_da_conta()
confere("a Tp Banco volta a R$ 1.000,00", saldo3 == 1000.0, saldo3)
# Pela loja: sem filtro a lista para nas 200 primeiras por vencimento, e a Tp Conta A vence em 15 dias.
# A presença vem antes da ausência: a lista chega depois do título, e vazia ela aprovaria "nada sobrou".
loja_id = id_da_loja()
confere("achei o id da Tp Loja 1", loja_id is not None, loja_id)
ir(PAGAR + "?loja=" + str(loja_id))
confere_quando("os pedidos de pagamento seguem la (Tp Conta A, para o sinal de que a lista carregou)", lambda: "Tp Conta A" in texto_do_main(), 60, lambda: texto_principal(300))
confere("nada sobrou em A pagar da saida estornada", len(linhas_com("Tp Compra de lenha")) == 0 and "Tp Compra de lenha" not in texto_do_main(), linhas_com("Tp Compra de lenha"))

passo("3c. Entrada direta de R$ 250,00 na gaveta da Tp Loja 1")
entrar("dono")
gaveta0 = gaveta_da_loja()
ir(HOJE)
esperar(lambda: tem_botao_no_main("Lançamento direto"), 60)
confere("abre o painel Lancamento direto", abrir_botao("Lançamento direto"), painel()[:200])
escolher("Loja", LOJA)
confere("escolhe Entrada", escolher("Tipo", "Entrada") is True, painel()[:300])
preencher("Valor (R$)", "250,00")
preencher("Descrição", "Tp Venda de sucata")
confere("escolhe o subcentro de receita", escolher_subcentro("Subcentro de receita", "Receitas a classificar") is True, painel()[:300])
confere("escolhe a gaveta da Tp Loja 1 como destino", escolher_por_prefixo("Onde o dinheiro entra", "Gaveta: Tp Loja 1") is True, painel()[:300])
confere("o lancamento da entrada fecha o painel", enviar_e_esperar_fechar(), alertas_do_painel())
gaveta1 = gaveta_da_loja()
confere("a gaveta ganhou R$ 250,00", gaveta0 is not None and gaveta1 is not None and round(gaveta1 - gaveta0, 2) == 250.0, [gaveta0, gaveta1])
ir(RECEBER + "?ver=recebido")
esperar(lambda: len(linhas_com("Lançamento direto")) >= 1, 60)
recebidas = linhas_com("Lançamento direto")
print("   recebidas com selo:", recebidas)
confere("Recebido no periodo tem a entrada com o selo Lancamento direto, R$ 250,00 e a loja", len(recebidas) == 1 and "250,00" in recebidas[0] and LOJA in recebidas[0], recebidas)

# --- 4. Previsao e a faixa dos atrasados --------------------------------------------------------------
passo("4. O fiado vencido do Tp Devedor (R$ 80,00) sai da faixa Atrasados sem previsao quando ganha previsao")
entrar("financeiro")
api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": loja_id})
# Entrega 4b: o endereco antigo redireciona para o Fluxo de caixa. O fluxo conta TODAS as lojas da conta (nao so a
# Tp Loja 1), entao o banco de dev traz titulos atrasados de outros cenarios: o roteiro mede a DIFERENCA que a previsao
# faz (um titulo a menos na faixa, R$ 80,00 a menos a receber, e R$ 80,00 a mais no dia da previsao), nao o total.
em_10_iso = (datetime.date.fromisoformat(hoje_em_brasilia()) + datetime.timedelta(days=10)).isoformat()
dia10_antes = dia_do_fluxo(em_10_iso)
ir("/emporio/financeiro/projecao?dias=30")
confere("a projecao abre (o endereco antigo redireciona para o Fluxo de caixa)", bool(esperar_projecao()) and "/emporio/estatisticas" in js("location.pathname"), [js("location.pathname"), texto_principal(300)])
faixa = faixa_dos_atrasados()
print("   faixa antes:", faixa.replace("\n", " "))
antes = faixa_em_numeros()
confere("ANTES: a faixa Atrasados sem previsao existe e inclui o fiado de R$ 80,00 do Tp Devedor", bool(faixa) and "Atrasados sem previsão" in faixa and antes is not None and antes[0] >= 1 and antes[1] >= 8000, [faixa, antes])

ir(RECEBER + "?modo=cliente")
esperar(lambda: linha_da_tabela("Tp Devedor") is not None, 90)
confere("abre o painel Prever na linha do Tp Devedor", abrir_pela_linha("Tp Devedor", "Prever"), texto_principal(200))
confere("o painel e o de prever e diz a conta (R$ 80,00)", "Prever a liquidação" in painel() and "80,00" in painel(), painel()[:300])
preencher("Data prevista", (datetime.date.fromisoformat(hoje_em_brasilia()) - datetime.timedelta(days=1)).isoformat())
preencher("Motivo", "Cliente combinou")
enviar_painel()
time.sleep(2)
confere("data no passado recusa embaixo de Data prevista", painel_aberto() and bool(erro_do_campo("Data prevista")), erro_do_campo("Data prevista"))
em_10 = (datetime.date.fromisoformat(hoje_em_brasilia()) + datetime.timedelta(days=10))
preencher("Data prevista", em_10.isoformat())
confere("a previsao salva e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: "Previsto" in (linha_da_tabela("Tp Devedor") or ""), 60)
linha = linha_da_tabela("Tp Devedor") or ""
ddmm = em_10.strftime("%d/%m")
confere("a linha do Tp Devedor mostra Previsto " + ddmm + " ao lado do vencimento", ("Previsto " + ddmm) in linha, linha)

ir("/emporio/financeiro/projecao?dias=30")
confere("a projecao abre de novo", bool(esperar_projecao()), texto_principal(300))
faixa2 = faixa_dos_atrasados()
print("   faixa depois:", faixa2.replace("\n", " ") if faixa2 else "(sem faixa)")
depois = faixa_em_numeros()
dia10_depois = dia_do_fluxo(em_10_iso)
# Sem outro atrasado no banco a faixa some; com outros, ela perde exatamente um titulo e R$ 80,00 a receber.
if antes is not None and antes[0] == 1:
    confere("DEPOIS: a faixa Atrasados sem previsao sumiu (era o unico atrasado)", faixa2 == "", faixa2)
else:
    confere("DEPOIS: a faixa perdeu 1 titulo e R$ 80,00 a receber e nada a pagar", antes is not None and depois is not None and depois[0] == antes[0] - 1 and depois[1] == antes[1] - 8000 and depois[2] == antes[2], [antes, depois])
confere("DEPOIS: o fiado de R$ 80,00 entrou no dia da previsao (hoje+10): R$ 80,00 a mais de entrada", round(dia10_depois.get("inflow", 0) - dia10_antes.get("inflow", 0), 2) == 80, [dia10_antes, dia10_depois])
api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": None})

# --- 5. Aprovacoes ---------------------------------------------------------------------------------------
passo("5. Os pedidos pendentes do Gestor mostram os valores guardados")
entrar("dono")
ir("/emporio/financeiro/aprovacoes?status=pendente&por_pagina=100")
esperar(lambda: js("document.querySelectorAll('[data-valor-guardado]').length") >= 2, 90)
guardados = js("Array.from(document.querySelectorAll('[data-valor-guardado]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []
print("   valores guardados:", guardados)
confere("ha dois valores guardados na tela (um por pedido)", len(guardados) == 2, guardados)
confere("o pedido da Conta A mostra Dinheiro a pagar R$ 400,00, Desconto R$ 600,00 (Acordo)", any("Dinheiro a pagar: R$ 400,00" in g and "Desconto R$ 600,00 (Acordo)" in g for g in guardados), guardados)
confere("o pedido da Conta B mostra Pagamento parcial: R$ 700,00 de R$ 1.000,00", any("Pagamento parcial: R$ 700,00 de R$ 1.000,00" in g for g in guardados), guardados)

# --- 6. Quem nao tem o papel dinheiro -------------------------------------------------------------------
passo("6. O Gestor da loja nao ve o Lancamento direto; o Financeiro ve")
entrar("financeiro")
ir(HOJE)
com_financeiro = bool(esperar(lambda: tem_botao_no_main("Lançamento direto"), 60))
confere("o Financeiro ve o botao na tela Hoje", com_financeiro, texto_principal(200))
entrar("gestor")
vistos = []
for caminho in (HOJE, PAGAR, RECEBER):
    ir(caminho)
    time.sleep(3)
    carregou = (not eh_404()) and bool(titulo_da_tela())
    vistos.append((caminho, carregou, tem_botao_no_main("Lançamento direto"), titulo_da_tela()))
print("   gestor:", vistos)
confere("ao menos uma das telas de dinheiro abre para o Gestor (o botao ausente nao e tela vazia)", any(v[1] for v in vistos), vistos)
confere("em nenhuma tela que abre o Gestor ve Lancamento direto", not any(v[1] and v[2] for v in vistos), vistos)

fim()
