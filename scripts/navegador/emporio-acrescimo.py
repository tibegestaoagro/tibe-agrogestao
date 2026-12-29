# Validacao viva do acrescimo no preco do Vender (Q520 a Q524):
# `docs/superpowers/specs/2026-12-21-emporio-acrescimo-e-contas-por-loja-design.md`
#
# Como VENDEDOR da "Ac Loja" (limite de desconto de 10%), sem PIN em nenhum passo; a troca e do GESTOR:
#   1. Aruana a R$ 230,00 sobe para R$ 235,00: total da linha e da venda mudam, a linha diz "Tabela R$ 230,00,
#      vendido por R$ 235,00", o Desconto (%) fica desligado; a venda gravada tem unit_price 235 e suggested_price 230
#   2. Com desconto preenchido, o campo de preco fica travado ("Com desconto, o preco fica na tabela.")
#   3. Preco abaixo da tabela: "Para vender por menos, use o Desconto (%)." na linha, o envio e recusado com a frase
#      embaixo de Produtos, e nenhuma venda e gravada
#   4. Orcamento com acrescimo, salvo; "Faturar agora": o campo nasce com o preco orcado e a venda sai por ele
#   5. A troca (Gestor): o campo de preco aparece na venda nova, e a troca com acrescimo grava a venda nova pelo preco digitado
#   5b. Troca que devolve dinheiro com a gaveta quase vazia (Q623): passa, e a tela avisa sem sumir sozinha
#   6. Celular (390 px): a linha do item sem rolagem horizontal, com o campo de preco e o de desconto visiveis
#
# cenario: scripts/_cenario-emporio-acrescimo.ts
# sessao: vendedor ac-vendedor@teste.local
# sessao: gestor ac-gestor@teste.local
import re

ARUANA = "Ac Aruana"
CAMPO_PRECO = "Preço do item 1 (R$)"
CAMPO_DESC = "Desconto do item 1 (%)"
FRASE_ABAIXO = "Para vender por menos, use o Desconto (%)."


def caminho():
    return js("location.pathname") or ""


def tem(texto, n=80000):
    pagina = js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ").replace(/\\u00a0/g, ' ')") or ""
    return texto.lower() in pagina.lower()


def texto_do_main():
    return js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.replace(/\\u00a0/g, ' ')") or ""


def preencher_aria(aria, valor):
    return js("(() => { const el = document.querySelector('input[aria-label=' + " + repr("'" + aria + "'") + " + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def valor_aria(aria):
    return js("(() => { const el = document.querySelector('input[aria-label=' + " + repr("'" + aria + "'") + " + ']'); return el ? el.value : 'SEM CAMPO'; })()") or ""


def desligado(aria):
    return js("(() => { const el = document.querySelector('input[aria-label=' + " + repr("'" + aria + "'") + " + ']'); return el ? el.disabled : 'SEM CAMPO'; })()")


def existe_aria(aria):
    return bool(js("!!document.querySelector('input[aria-label=' + " + repr("'" + aria + "'") + " + ']')"))


def clicar_resultado(nome):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.includes(" + repr(nome) + ") && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()"))


def enviar_botao(texto):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.includes(" + repr(texto) + ")); if (!b) return false; b.click(); return true; })()"))


def href_do_link(rotulo):
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); return a ? a.getAttribute('href') : ''; })()") or ""


def id_da_venda():
    href = href_do_link("Ver a venda")
    return href.split("/emporio/vendas/")[1] if "/emporio/vendas/" in href else ""


def linha_do_item(n):
    """O texto do cartao do item `n` (o bloco que tem o campo Quantidade do item n)."""
    return js("(() => { const el = document.querySelector('input[aria-label=' + " + repr("'Quantidade do item " + str(n) + "'") + " + ']'); const c = el && el.closest('div.space-y-2'); return c ? c.innerText.replace(/\\u00a0/g, ' ') : 'SEM LINHA'; })()") or ""


def sem_rolagem_horizontal():
    return js("document.documentElement.scrollWidth <= document.documentElement.clientWidth")


def medida():
    return js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth")


def abrir_balcao(modo_orcamento=False):
    ir("/emporio/vender")
    confere("o balcao abre", caminho() == "/emporio/vender" and tem("Total da venda"), caminho() + " " + texto_principal(200))
    if modo_orcamento:
        confere("troca para o modo Orcamento", clicar("Orçamento"))
        time.sleep(1)
        confere("o balcao mostra Salvar orcamento", bool(esperar(lambda: tem("Total do orçamento"), 10)))


def adicionar(qtd="1"):
    confere("busca " + ARUANA, preencher_aria("Buscar produto", "Ac Aru") != "SEM CAMPO")
    confere("adiciona " + ARUANA, bool(esperar(lambda: clicar_resultado(ARUANA), 15)))
    confere("quantidade do item 1 = " + qtd, esperar(lambda: preencher_aria("Quantidade do item 1", qtd) != "SEM CAMPO", 10) is True)


def pagar_dinheiro(valor):
    confere("adiciona o pagamento em dinheiro", clicar("+ Dinheiro"))
    time.sleep(1)
    confere("valor em dinheiro " + valor, preencher_aria("Valor em Dinheiro (R$)", valor) != "SEM CAMPO")


def venda_pela_api(venda_id):
    return (api("GET", "/api/v1/emporio/sales/" + venda_id) or {}).get("body", {}).get("data", {}) or {}


def itens_da_venda(venda_id):
    return venda_pela_api(venda_id).get("items", []) or []


def numero_de_vendas():
    r = (api("GET", "/api/v1/emporio/sales?limit=500") or {}).get("body", {}).get("data", []) or []
    return len(r)


entrar("vendedor")

# --- 1. Acrescimo: sobe de 230 para 235 -------------------------------------------------------------------------
passo("1. Aruana de R$ 230,00 sobe para R$ 235,00: totais, frase da linha, desconto desligado, venda gravada")
abrir_balcao()
adicionar("1")
linha = linha_do_item(1)
print("   linha 1 antes: " + linha.replace("\n", " | "))
confere("a linha tem o campo de preco (Preco do item 1) com 230,00", existe_aria(CAMPO_PRECO) and "230,00" in valor_aria(CAMPO_PRECO), valor_aria(CAMPO_PRECO))
confere("a linha tem o campo Desconto (%) ligado", existe_aria(CAMPO_DESC) and desligado(CAMPO_DESC) is False, desligado(CAMPO_DESC))
confere("antes de mexer: Preco R$ 230,00", bool(re.search(r"Preço R\$\s*230,00", linha)), linha)
confere("sobe o preco para 235", preencher_aria(CAMPO_PRECO, "235") != "SEM CAMPO")
time.sleep(1)
linha = linha_do_item(1)
print("   linha 1 depois: " + linha.replace("\n", " | "))
confere("a linha diz 'Tabela R$ 230,00, vendido por R$ 235,00'", bool(re.search(r"Tabela R\$\s*230,00, vendido por R\$\s*235,00", linha)), linha)
confere("o total da linha e R$ 235,00", bool(re.search(r"R\$\s*235,00\s*$", linha.strip())) or linha.count("235,00") >= 2, linha)
confere("o Desconto (%) fica desligado", desligado(CAMPO_DESC) is True, desligado(CAMPO_DESC))
confere("a linha explica: Com o preco acima da tabela, este item nao tem desconto.", "Com o preço acima da tabela, este item não tem desconto." in linha, linha)
confere("o total da venda mudou para R$ 235,00", bool(re.search(r"Total da venda\s*R?\$?\s*235,00", texto_do_main().replace("\n", " "))) or "R$ 235,00" in texto_do_main(), texto_do_main()[-500:])
confere("sem pedido de autorizacao (acrescimo nao e desconto)", "Pedir autorização do gestor" not in texto_do_main(), texto_principal(300))
confere("escolhe Consumidor final", escolher_cliente("Consumidor final") is True)
pagar_dinheiro("235,00")
confere("fecha a venda", enviar_botao("Fechar a venda"))
confere("a venda sai", bool(esperar(lambda: tem("Venda registrada"), 60)), texto_principal(400))
VENDA1 = id_da_venda()
confere("o resumo tem o link da venda", VENDA1 != "", VENDA1)
confere("o resumo diz Venda registrada: R$ 235,00", "Venda registrada: R$ 235,00" in texto_do_main(), texto_principal(300))
it = itens_da_venda(VENDA1)
print("   itens da venda 1 pela API: " + str(it))
confere("a venda gravada tem unit_price 235 e suggested_price 230", len(it) == 1 and it[0].get("unit_price") == 235 and it[0].get("suggested_price") == 230, it)

# --- 2. Desconto preenchido: o preco trava ---------------------------------------------------------------------
passo("2. Com desconto digitado, o campo de preco fica travado")
abrir_balcao()
adicionar("1")
confere("digita 5 em Desconto (%)", preencher_aria(CAMPO_DESC, "5") != "SEM CAMPO")
time.sleep(1)
linha = linha_do_item(1)
print("   linha 1: " + linha.replace("\n", " | "))
confere("o campo de preco fica desligado", desligado(CAMPO_PRECO) is True, desligado(CAMPO_PRECO))
confere("a linha diz 'Com desconto, o preco fica na tabela.'", "Com desconto, o preço fica na tabela." in linha, linha)
confere("o desconto vale: R$ 218,50", "218,50" in linha, linha)
confere("limpar o desconto solta o preco", preencher_aria(CAMPO_DESC, "") != "SEM CAMPO" and bool(esperar(lambda: desligado(CAMPO_PRECO) is False, 8)), desligado(CAMPO_PRECO))

# --- 3. Abaixo da tabela ----------------------------------------------------------------------------------------
passo("3. Preco abaixo da tabela: a linha manda usar o Desconto, e o envio e recusado sem gravar nada")
abrir_balcao()
adicionar("1")
antes = numero_de_vendas()
confere("baixa o preco para 200", preencher_aria(CAMPO_PRECO, "200") != "SEM CAMPO")
time.sleep(1)
linha = linha_do_item(1)
print("   linha 1: " + linha.replace("\n", " | "))
confere("a linha mostra: " + FRASE_ABAIXO, FRASE_ABAIXO in linha, linha)
confere("o campo de preco esta marcado invalido (aria-invalid)", js("(() => { const el = document.querySelector('input[aria-label=\"" + CAMPO_PRECO + "\"]'); return el && el.getAttribute('aria-invalid') === 'true'; })()") is True)
confere("escolhe Consumidor final", escolher_cliente("Consumidor final") is True)
pagar_dinheiro("200,00")
confere("fecha a venda", enviar_botao("Fechar a venda"))
recusa = esperar(lambda: erro_do_campo("Produtos"), 20)
print("   recusa embaixo de Produtos: " + str(recusa))
confere("a recusa fica embaixo de Produtos e diz '" + FRASE_ABAIXO + "'", bool(recusa) and FRASE_ABAIXO in recusa, recusa)
confere("a recusa cita o piso R$ 230,00", bool(recusa) and "R$ 230,00" in recusa.replace("\u00a0", " "), recusa)
confere("a venda nao saiu", not tem("Venda registrada"), texto_principal(200))
confere("nenhuma venda nova foi gravada", numero_de_vendas() == antes, [antes, numero_de_vendas()])

# --- 4. Orcamento com acrescimo e Faturar ----------------------------------------------------------------------
passo("4. Orcamento a R$ 237,00 (acima da tabela): salva e, ao Faturar, o campo nasce com o preco orcado")
abrir_balcao(modo_orcamento=True)
adicionar("1")
confere("sobe o preco do orcamento para 237", preencher_aria(CAMPO_PRECO, "237") != "SEM CAMPO")
time.sleep(1)
confere("a linha do orcamento diz Tabela R$ 230,00, vendido por R$ 237,00", bool(re.search(r"Tabela R\$\s*230,00, vendido por R\$\s*237,00", linha_do_item(1))), linha_do_item(1))
confere("clica em Salvar orcamento", enviar_botao("Salvar orçamento"))
confere("o orcamento e salvo", bool(esperar(lambda: tem("salvo, válido até"), 60)), texto_principal(300))
achou = re.search(r"Orçamento nº (\d+) salvo", texto_do_main())
NUMERO = achou.group(1) if achou else ""
confere("o resumo traz o numero e o total R$ 237,00", NUMERO != "" and "R$ 237,00" in texto_do_main(), texto_principal(300))
confere("Faturar agora", clicar("Faturar agora"))
confere("o balcao de venda abre com o orcamento", bool(esperar(lambda: existe_aria(CAMPO_PRECO) and tem("Total da venda"), 30)), texto_principal(400))
time.sleep(1)
linha = linha_do_item(1)
print("   linha 1 (faturar): " + linha.replace("\n", " | "))
print("   campo de preco: " + valor_aria(CAMPO_PRECO))
confere("o campo de preco nasce com 237,00 (o orcado)", "237,00" in valor_aria(CAMPO_PRECO), valor_aria(CAMPO_PRECO))
confere("a linha mostra o 237,00 do orcamento", "237,00" in linha, linha)
confere("o total da venda e R$ 237,00", "R$ 237,00" in texto_do_main(), texto_do_main()[-400:])
pagar_dinheiro("237,00")
confere("fecha a venda", enviar_botao("Fechar a venda"))
confere("a venda sai", bool(esperar(lambda: tem("Venda registrada"), 60)), texto_principal(400))
VENDA4 = id_da_venda()
it = itens_da_venda(VENDA4)
print("   itens da venda 4 pela API: " + str(it))
confere("a venda do orcamento tem unit_price 237 (o orcado) e suggested_price 230", len(it) == 1 and it[0].get("unit_price") == 237 and it[0].get("suggested_price") == 230, it)

# --- 5. A troca (Gestor) ---------------------------------------------------------------------------------------
entrar("gestor")
passo("5. Troca pelo Gestor: o campo de preco aparece na venda nova e a troca com acrescimo grava pelo preco digitado")
ir("/emporio/vendas/" + VENDA1)
confere("a ficha da venda abre", tem("Venda") and caminho() == "/emporio/vendas/" + VENDA1, texto_principal(200))
confere("clica em Trocar", clicar("Trocar"))
confere("abre Trocar mercadoria", bool(esperar(painel_aberto, 15)) and "Trocar mercadoria" in (js("document.querySelector('[role=dialog]').innerText") or ""))
confere("devolve 1 kg", preencher_aria("Quantidade devolvida de " + ARUANA, "1") != "SEM CAMPO")
confere("a venda nova: busca e adiciona", preencher_aria("Buscar produto", "Ac Aru") != "SEM CAMPO" and bool(esperar(lambda: clicar_resultado(ARUANA), 15)))
confere("a quantidade do item 1 = 1", preencher_aria("Quantidade do item 1", "1") != "SEM CAMPO")
confere("a troca tem o campo de preco do item", bool(esperar(lambda: existe_aria(CAMPO_PRECO), 10)), valor_aria(CAMPO_PRECO))
confere("sobe o preco da venda nova para 240", preencher_aria(CAMPO_PRECO, "240") != "SEM CAMPO")
time.sleep(1)
painel = (js("document.querySelector('[role=dialog]').innerText") or "").replace("\u00a0", " ")
print("   painel da troca: " + painel.replace("\n", " | ")[:900])
confere("a linha da troca diz Tabela R$ 230,00, vendido por R$ 240,00", bool(re.search(r"Tabela R\$\s*230,00, vendido por R\$\s*240,00", painel)), painel[:800])
confere("o Desconto (%) da linha fica desligado na troca", desligado(CAMPO_DESC) is True, desligado(CAMPO_DESC))
antes = numero_de_vendas()
# devolve 235 (a venda original) e leva 240: a diferenca a pagar e R$ 5,00
confere("paga a diferenca de R$ 5,00 em dinheiro", clicar("+ Dinheiro") and (time.sleep(1) or True) and preencher_aria("Valor em Dinheiro (R$)", "5") != "SEM CAMPO")
confere("motivo da troca", preencher("Motivo da troca", "Prova viva do acrescimo") not in ("SEM ROTULO", "SEM CAMPO"))
enviar_painel()
fechou = esperar(lambda: not painel_aberto(), 60)
print("   texto depois de registrar: " + (js("(document.querySelector('[role=dialog]') || { innerText: '(painel fechou)' }).innerText") or "")[:500].replace("\n", " | "))
confere("o painel fecha depois de registrar a troca", bool(fechou), texto_principal(300))
todas = (api("GET", "/api/v1/emporio/sales?limit=500") or {}).get("body", {}).get("data", []) or []
novas = [x for x in todas if x.get("net_amount") == 240 and x.get("status") != "cancelada"]
print("   vendas de R$ 240,00: " + str([(x.get("id"), x.get("status")) for x in novas]))
confere("a troca gravou uma venda nova de R$ 240,00", len(novas) == 1, len(novas))
if novas:
    it = itens_da_venda(novas[0]["id"])
    confere("a venda nova da troca tem unit_price 240 e suggested_price 230", len(it) == 1 and it[0].get("unit_price") == 240 and it[0].get("suggested_price") == 230, it)

# --- 5b. Troca sem dinheiro na gaveta (Q623) ---------------------------------------------------------------------
passo("5b. Troca que devolve dinheiro com a gaveta quase vazia: passa e avisa")
gaveta = next((g for g in (api("GET", "/api/v1/emporio/cash") or {}).get("body", {}).get("data", {}).get("drawers", []) if any(r.get("turno_aberto") for r in g.get("registers", []))), {})
aberto = next((r["turno_aberto"] for r in gaveta.get("registers", []) if r.get("turno_aberto")), {})
retirada = api("POST", "/api/v1/emporio/cash/sessions/" + str(aberto.get("id")) + "/withdrawals", {"operation_key": "ac-esvazia-" + str(VENDA4), "amount": round((gaveta.get("balance") or 0) - 2, 2)})
confere("a sangria deixa R$ 2,00 na gaveta", retirada.get("status") == 201, [gaveta, retirada])
ir("/emporio/vendas/" + VENDA4)
confere("clica em Trocar na venda de R$ 237,00", clicar("Trocar") and bool(esperar(painel_aberto, 15)))
confere("devolve 1 kg da venda de R$ 237,00", preencher_aria("Quantidade devolvida de " + ARUANA, "1") != "SEM CAMPO")
confere("leva 1 kg pela tabela, R$ 230,00: volta R$ 7,00", preencher_aria("Buscar produto", "Ac Aru") != "SEM CAMPO" and bool(esperar(lambda: clicar_resultado(ARUANA), 15)))
confere("motivo da troca", preencher("Motivo da troca", "Prova viva da gaveta vazia") not in ("SEM ROTULO", "SEM CAMPO"))
enviar_painel()
AVISO_DA_GAVETA = "A gaveta não tem esse valor. A troca foi registrada: confira o caixa."
visto = esperar(lambda: AVISO_DA_GAVETA in (js("document.body.innerText") or ""), 60)
confere("a troca passa e a tela avisa que a gaveta nao tem o valor", bool(visto), (js("(document.querySelector('[role=dialog]') || { innerText: '(painel fechou)' }).innerText") or "")[:500])
confere("o painel fecha", bool(esperar(lambda: not painel_aberto(), 20)))
time.sleep(8)
confere("o aviso nao some sozinho", AVISO_DA_GAVETA in (js("document.body.innerText") or ""))

# --- 6. Celular ------------------------------------------------------------------------------------------------
passo("6. Celular (390 px): a linha do item com os dois campos, sem rolagem horizontal")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
entrar("vendedor")
abrir_balcao()
adicionar("1")
confere("390 px: sobe o preco para 235", preencher_aria(CAMPO_PRECO, "235") != "SEM CAMPO")
time.sleep(1)
confere("390 px: sem rolagem horizontal", sem_rolagem_horizontal(), medida())
caixa_preco = js("(() => { const el = document.querySelector('input[aria-label=\"" + CAMPO_PRECO + "\"]'); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width)]; })()")
caixa_desc = js("(() => { const el = document.querySelector('input[aria-label=\"" + CAMPO_DESC + "\"]'); const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width)]; })()")
print("   preco (esq, dir, larg): " + str(caixa_preco) + " | desconto: " + str(caixa_desc))
confere("390 px: os dois campos cabem na largura da janela (>= 80 px cada)", bool(caixa_preco) and bool(caixa_desc) and caixa_preco[0] >= 0 and caixa_preco[1] <= 390 and caixa_desc[0] >= 0 and caixa_desc[1] <= 390 and caixa_preco[2] >= 80 and caixa_desc[2] >= 80, [caixa_preco, caixa_desc])
linha = linha_do_item(1)
print("   linha 1 (celular): " + linha.replace("\n", " | "))
confere("390 px: a frase 'Tabela..., vendido por...' esta na linha", "vendido por R$ 235,00" in linha, linha)
cdp("Emulation.clearDeviceMetricsOverride")

fim()
