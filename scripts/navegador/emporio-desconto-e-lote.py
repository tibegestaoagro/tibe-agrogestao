# Validacao viva do desconto, dos encargos, dos varios meios e do lote do Meu Emporio (Documento Mestre, Entrega 2b-1;
# docs/superpowers/plans/2026-12-01-emporio-mestre-entrega-2b-encargos-meios-e-titulos.md, Task 5):
#
#   1. Caixa recebe o fiado de Dl Maria (R$ 100,00) com desconto: desconto maior que o aberto recusa embaixo do
#      campo "Desconto (R$)"; com R$ 10,00 o painel diz "Dinheiro: R$ 90,00" e "Abate R$ 100,00 da conta"; a gaveta
#      ganha R$ 90,00 (nao R$ 100,00) e Maria deixa de dever
#   2. Caixa recebe Dl Joao (R$ 60,00) em duas linhas, R$ 20,00 em dinheiro e R$ 40,00 em PIX: "Dinheiro: R$ 60,00
#      (soma de 2 linhas)"; a gaveta ganha 20 e a Dl Banco ganha 40
#   3. Financeiro paga Dl Multa (R$ 100,00) com multa de R$ 5,00: o painel diz "Dinheiro: R$ 105,00"; a Dl Banco cai
#      R$ 105,00; o detalhe do lancamento mostra a conta abatida (R$ 100,00), a multa e o dinheiro (R$ 105,00); a
#      baixa so se estorna inteira (valor travado); o Resultado mostra "Descontos dados" e "Juros e multas pagos"
#   4. Financeiro recebe em lote de Dl Ana e Dl Beto (R$ 120,00, PIX): "Receber dos marcados (2)", uma liquidacao
#   5. Dono estorna a liquidacao inteira pela ficha de Dl Ana: as duas voltam a dever e a Dl Banco volta ao que era
#   6. Celular (390 px): o painel de receber com desconto e o de pagar com multa nao rolam de lado, e os valores nao
#      quebram no meio
#
# Valores no cabecalho do cenario (todos na "Dl Loja 1"): saldo inicial da Dl Banco R$ 300,00.
#
# cenario: scripts/_cenario-emporio-desconto-e-lote.ts
# sessao: dono owner@example.com
# sessao: financeiro dl-financeiro@teste.local
# sessao: gestor dl-gestor@teste.local
# sessao: caixa dl-caixa@teste.local
import re

NBSP = chr(160)
LOJA = "Dl Loja 1"
CONTA = "Dl Banco"
FIADO_CAIXA = "/emporio/fiado"
# A vista padrao do Fiado passou a ser Por titulo (C73); o lote e os cartoes por cliente moram em `?modo=cliente`.
RECEBER = "/emporio/financeiro/receber?modo=cliente"
PAGAR = "/emporio/financeiro/pagar"
BUSCA = "?quem=Fornecedor%20de%20teste"
CAIXA = "/emporio/caixa"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def alertas_do_painel():
    return js("Array.from(document.querySelectorAll('[role=dialog] [role=alert]')).map(e => e.innerText.trim())")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def moeda(texto):
    m = re.search(r"(-?)\s*R\$\s*(-?)\s*([\d.]+,\d{2})", (texto or "").replace(NBSP, " "))
    if not m:
        return None
    n = float(m.group(3).replace(".", "").replace(",", "."))
    return -n if (m.group(1) or m.group(2)) else n


def linha_da_tabela(texto):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').includes(" + repr(texto) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim() : null; })()")


def preencher_por_aria(rotulo, valor):
    return js("(() => { const el = document.querySelector('[role=dialog] [aria-label=' + JSON.stringify(" + repr(rotulo) + ") + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def valor_do_campo(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? el.value : null; })()")


def clicar_no_painel(rotulo):
    return bool(js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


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


def abrir_botao_do_main(rotulo, segundos=60):
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


def enviar_e_esperar_fechar():
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), 60))


def marcar_na_lista(nome, rotulo_do_botao):
    """Marca a caixa `Marcar <nome>` e espera o botao `rotulo_do_botao` liberar (o clique antes de hidratar marca o input mas nao o estado)."""
    def tentar():
        js("(() => { const i = document.querySelector('input[aria-label=' + JSON.stringify(" + repr("Marcar " + nome) + ") + ']'); if (i && !i.checked) i.click(); })()")
        time.sleep(1)
        return bool(js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo_do_botao) + "); return !!b && !b.disabled; })()"))
    return bool(esperar(tentar, 60))


def linha_do_saldo_da_conta():
    ir(CAIXA)
    esperar(lambda: linha_da_tabela(CONTA) is not None, 60)
    return linha_da_tabela(CONTA)


def saldo_da_conta():
    return moeda((linha_do_saldo_da_conta() or "").replace(CONTA, ""))


def gaveta_da_loja():
    ir(CAIXA)
    esperar(lambda: linha_da_tabela(LOJA + " Gaveta") is not None, 60)
    return moeda((linha_da_tabela(LOJA + " Gaveta") or "").replace(LOJA, ""))


def id_do_lancamento(nome):
    href = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(nome) + ")); const a = tr && tr.querySelector('a[href*=\"/emporio/financeiro/lancamentos/\"]'); return a ? a.getAttribute('href') : null; })()")
    return href.split("?")[0].rsplit("/", 1)[1] if href else None


def escolher_conta_de_origem():
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'De onde sai o dinheiro'); return l && document.getElementById(l.htmlFor); })()"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr("Conta: " + CONTA) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def sem_rolagem_de_lado(largura):
    return js("document.documentElement.scrollWidth <= " + str(largura) + " && (() => { const d = document.querySelector('[role=dialog]'); return !d || d.scrollWidth <= d.clientWidth + 1; })()")


def valores_inteiros_no_painel():
    """Todo valor em R$ do painel (os spans que nao quebram) cabe numa linha so."""
    return js("(() => { const d = document.querySelector('[role=dialog]'); if (!d) return [0, 0]; const v = Array.from(d.querySelectorAll('span.whitespace-nowrap')); return [v.length, v.filter(s => s.getClientRects().length === 1).length]; })()")


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. Caixa recebe com desconto ---------------------------------------------------------------------
passo("1. Q412: o Vendedor nao ve desconto; o Gestor da loja recebe o fiado de Dl Maria (R$ 100,00) com desconto")
entrar("caixa")
ir(FIADO_CAIXA)
confere("a tela Fiado abre para o Vendedor", not eh_404(), texto_principal(120))
confere("o Vendedor abre o painel de receber de Dl Maria", abrir_pela_linha("Dl Maria", "Receber"), texto_principal(200))
confere("o Vendedor so ve a opcao de juros e multa, sem desconto", clicar_no_painel("Cobrar juros e multa"), painel()[:300])
time.sleep(1)
confere("o painel do Vendedor nao tem o campo de desconto", "Desconto (R$)" not in painel() and "Motivo do desconto" not in painel(), painel()[:400])
entrar("gestor")
ir(FIADO_CAIXA)
confere("a tela Fiado abre para o Gestor", not eh_404(), texto_principal(120))
confere("abre o painel de receber de Dl Maria", abrir_pela_linha("Dl Maria", "Receber"), texto_principal(200))
confere("o painel oferece desconto e juros", clicar_no_painel("Dar desconto ou cobrar juros e multa"), painel()[:300])
time.sleep(1)
confere("a conta do ajuste e a unica do cliente (vence em 5 dias)", "falta R$ 100,00" in painel() or "Vence" in painel(), painel()[:400])
preencher("Desconto (R$)", "150,00")
preencher("Motivo do desconto", "Teste")
escolher("Loja que recebe", LOJA)
enviar_painel()
time.sleep(2)
recusa = erro_do_campo("Desconto (R$)")
print("   recusa do desconto:", recusa)
confere("desconto maior que o aberto recusa embaixo do campo Desconto, com o painel aberto", bool(recusa) and painel_aberto(), recusa)
preencher("Desconto (R$)", "10,00")
time.sleep(1)
confere("o valor recebido acompanha o que quita a conta (90,00)", valor_do_campo("Valor recebido (R$)") == "90,00", valor_do_campo("Valor recebido (R$)"))
confere("o painel mostra Dinheiro R$ 90,00 e abate R$ 100,00", "Dinheiro: R$ 90,00" in painel() and "Abate R$ 100,00 da conta" in painel(), painel()[-300:])
confere("o recebimento fecha o painel", enviar_e_esperar_fechar(), painel()[:200])
esperar(lambda: linha_da_tabela("Dl Maria") is None, 40)
confere("Dl Maria deixa de dever (some da lista)", linha_da_tabela("Dl Maria") is None, linha_da_tabela("Dl Maria"))

# --- 2. Joao em duas linhas ------------------------------------------------------------------------------
passo("2. Caixa recebe Dl Joao (R$ 60,00) em dinheiro e PIX")
entrar("caixa")
ir(FIADO_CAIXA)
confere("abre o painel de receber de Dl Joao", abrir_pela_linha("Dl Joao", "Receber"), texto_principal(200))
preencher("Valor recebido (R$)", "20,00")
escolher("Loja que recebe", LOJA)
confere("acrescenta outro meio", clicar_no_painel("Acrescentar outro meio"), painel()[:300])
time.sleep(1)
confere("a linha 2 nasce como PIX", "Linha 2" in painel(), painel()[-400:])
preencher_por_aria("Valor da linha 2", "40,00")
time.sleep(2)
confere("o painel mostra Dinheiro R$ 60,00 (soma de 2 linhas)", "Dinheiro: R$ 60,00 (soma de 2 linhas)" in painel(), painel()[-300:])
fechou = enviar_e_esperar_fechar()
confere("o recebimento em duas linhas fecha o painel", fechou, alertas_do_painel())
esperar(lambda: linha_da_tabela("Dl Joao") is None, 40)
confere("Dl Joao deixa de dever", linha_da_tabela("Dl Joao") is None, linha_da_tabela("Dl Joao"))

passo("2b. Gaveta e conta: R$ 90,00 + R$ 20,00 na gaveta, R$ 40,00 na conta")
entrar("dono")
gaveta = gaveta_da_loja()
confere("a gaveta tem R$ 110,00 (90 do Maria com desconto + 20 do Joao), nao R$ 120,00", gaveta == 110.0, gaveta)
saldo1 = saldo_da_conta()
confere("a Dl Banco tem R$ 340,00 (300 + 40 do PIX)", saldo1 == 340.0, saldo1)

# --- 3. Financeiro paga com multa ------------------------------------------------------------------------
passo("3. Financeiro paga Dl Multa (R$ 100,00) com multa de R$ 5,00")
entrar("financeiro")
# Pela busca: sem filtro a lista para nas 200 primeiras por vencimento, e estas vencem em 15 dias.
ir(PAGAR + BUSCA)
esperar(lambda: linha_da_tabela("Dl Multa") is not None, 60)
entry_id = id_do_lancamento("Dl Multa")
confere("achou o lancamento de Dl Multa", bool(entry_id), entry_id)
confere("marca Dl Multa", marcar_na_lista("Dl Multa", "Pagar selecionadas (1)"), texto_principal(200))
clicar("Pagar selecionadas (1)")
esperar(painel_aberto, 20)
time.sleep(1)
confere("o painel de pagar abre", painel_aberto(), painel()[:200])
confere("oferece desconto e multa", clicar_no_painel("Dar desconto ou lançar juros e multa"), painel()[:300])
time.sleep(1)
preencher("Multa (R$)", "5,00")
time.sleep(1)
confere("o painel mostra Dinheiro R$ 105,00 e abate R$ 100,00", "Dinheiro: R$ 105,00" in painel() and "Abate R$ 100,00 da conta" in painel(), painel()[-400:])
confere("escolhe a conta Dl Banco", escolher_conta_de_origem() is True)
confere("o pagamento com multa fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
saldo2 = saldo_da_conta()
confere("a Dl Banco caiu R$ 105,00 (340 - 105 = 235)", saldo2 == 235.0, saldo2)

passo("3b. O detalhe do lancamento mostra principal, multa e dinheiro; o estorno e so inteiro")
ir("/emporio/financeiro/lancamentos/" + str(entry_id))
esperar(lambda: "Baixas" in texto_do_main(), 40)
detalhe = texto_do_main().replace("\n", " ")
print("   detalhe:", detalhe[:500])
confere("a linha da baixa mostra R$ 100,00 abatidos, multa R$ 5,00 e dinheiro R$ 105,00", "R$ 100,00" in detalhe and "multa R$ 5,00" in detalhe and "R$ 105,00" in detalhe, detalhe[:500])
confere("abre o painel Estornar", abrir_botao_do_main("Estornar"), painel()[:200])
confere("o valor a estornar vem travado em 100,00 com o aviso de so inteira", valor_do_campo("Valor a estornar") == "100,00" and "so se estorna inteira" in painel().replace("só", "so"), painel()[:300])
js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && d.querySelector('button[aria-label=Fechar], button[data-close]'); if (b) b.click(); })()")
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
time.sleep(1)

passo("3c. O Resultado da loja mostra os descontos dados e os juros e multas pagos")
entrar("dono")
resp = api("GET", "/api/v1/emporio/establishments")
dados = (resp.get("body") or {}).get("data") if isinstance(resp, dict) else None
dados = dados.get("items") if isinstance(dados, dict) else dados
loja_id = next((x["id"] for x in (dados or []) if x.get("name") == LOJA), None)
confere("achei o id da loja", loja_id is not None, resp)
ir("/emporio/resultado?loja=" + str(loja_id))
esperar(lambda: "Juros e multas pagos" in texto_do_main(), 40)
principal = texto_do_main().replace("\n", " ")
trecho = principal[principal.find("Descontos dados"):][:260] if "Descontos dados" in principal else ""
confere("o Resultado tem Descontos dados com R$ 10,00", "Descontos dados" in principal and "R$ 10,00" in trecho, trecho)
trecho = principal[principal.find("Juros e multas pagos"):][:260] if "Juros e multas pagos" in principal else ""
confere("o Resultado tem Juros e multas pagos com R$ 5,00", "R$ 5,00" in trecho, trecho)
confere("o Resultado avisa que lancamento sem loja fica fora de Todas", "sem loja ficam fora" in principal, principal[-300:])

# --- 4. Lote ---------------------------------------------------------------------------------------------
passo("4. Financeiro recebe em lote de Dl Ana (R$ 50,00) e Dl Beto (R$ 70,00)")
entrar("financeiro")
ir(RECEBER)
esperar(lambda: linha_da_tabela("Dl Ana") is not None, 60)
confere("marca Dl Ana", marcar_na_lista("Dl Ana", "Receber dos marcados (1)"), texto_principal(200))
confere("marca Dl Beto", marcar_na_lista("Dl Beto", "Receber dos marcados (2)"), texto_principal(200))
clicar("Receber dos marcados (2)")
esperar(painel_aberto, 20)
time.sleep(1)
confere("o painel do lote abre com o total R$ 120,00", painel_aberto() and "R$ 120,00" in painel(), painel()[:300])
escolher("Loja que recebe", LOJA)
time.sleep(2)
fechou = enviar_e_esperar_fechar()
confere("o lote recebe e fecha o painel", fechou, alertas_do_painel())
esperar(lambda: linha_da_tabela("Dl Ana") is None and linha_da_tabela("Dl Beto") is None, 40)
confere("os dois deixam de dever", linha_da_tabela("Dl Ana") is None and linha_da_tabela("Dl Beto") is None, texto_principal(200))
saldo3 = saldo_da_conta()
confere("a Dl Banco subiu R$ 120,00 (235 + 120 = 355)", saldo3 == 355.0, saldo3)

# --- 5. Estorna a liquidacao -----------------------------------------------------------------------------
passo("5. Dono estorna a liquidacao inteira pela ficha de Dl Ana")
entrar("dono")
ir("/emporio/clientes?q=Dl%20Ana")
href = esperar(lambda: js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Dl Ana'); return a ? a.getAttribute('href') : null; })()"), 40)
confere("achou a ficha de Dl Ana", bool(href), href)
ir(str(href))
esperar(lambda: "Estornar liquidação" in texto_do_main() or "Estornar" in texto_do_main(), 40)
confere("a ficha tem Estornar liquidacao (lote de 2 baixas)", abrir_botao_do_main("Estornar liquidação"), painel()[:200])
preencher("Motivo", "Lote errado")
confere("o estorno da liquidacao fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
saldo4 = saldo_da_conta()
confere("a Dl Banco volta a R$ 235,00", saldo4 == 235.0, saldo4)
ir(RECEBER)
esperar(lambda: linha_da_tabela("Dl Ana") is not None, 60)
confere("Dl Ana e Dl Beto voltam a dever", linha_da_tabela("Dl Ana") is not None and linha_da_tabela("Dl Beto") is not None, texto_principal(200))

# --- 6. Celular ------------------------------------------------------------------------------------------
passo("6. Celular (390 px): os paineis nao rolam de lado e os valores nao quebram")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
entrar("financeiro")
ir(RECEBER)
esperar(lambda: linha_da_tabela("Dl Ana") is not None, 60)
confere("abre o painel de receber de Dl Ana a 390 px", abrir_pela_linha("Dl Ana", "Receber"), texto_principal(200))
clicar_no_painel("Dar desconto ou cobrar juros e multa")
time.sleep(1)
preencher("Desconto (R$)", "5,00")
clicar_no_painel("Acrescentar outro meio")
time.sleep(1.5)
confere("a tela nao rola de lado", sem_rolagem_de_lado(390), js("document.documentElement.scrollWidth"))
v = valores_inteiros_no_painel()
confere("os valores do painel ficam inteiros numa linha", v[0] > 0 and v[0] == v[1], v)
confere("o painel mostra Dinheiro com o desconto", "Dinheiro:" in painel() and "desconto" in painel(), painel()[-300:])
js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
time.sleep(1)

entrar("gestor")
ir(PAGAR + BUSCA)
esperar(lambda: linha_da_tabela("Dl Gas") is not None, 60)
confere("marca Dl Gas", marcar_na_lista("Dl Gas", "Pagar selecionadas (1)"), texto_principal(200))
clicar("Pagar selecionadas (1)")
esperar(painel_aberto, 20)
time.sleep(1)
clicar_no_painel("Dar desconto ou lançar juros e multa")
time.sleep(1)
preencher("Multa (R$)", "2,50")
preencher("Juros (R$)", "1,25")
time.sleep(1)
confere("o Gestor ve Dinheiro R$ 53,75 no painel de pagar", "Dinheiro: R$ 53,75" in painel(), painel()[-400:])
confere("a tela nao rola de lado no painel de pagar", sem_rolagem_de_lado(390), js("document.documentElement.scrollWidth"))
v = valores_inteiros_no_painel()
confere("os valores do painel de pagar ficam inteiros numa linha", v[0] > 0 and v[0] == v[1], v)

cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
fim()
