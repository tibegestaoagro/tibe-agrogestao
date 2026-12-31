# Validacao viva do "Recebido com taxa" (Meu Empório, Modulo 39, Onda 5b): a venda no cartao
# recebida de uma vez, com a taxa da antecipacao que a maquininha descontou.
#
# O cenario vende 3x de R$ 100,00 no cartao a 3% (liquido R$ 97,00 por parcela, R$ 291,00 no total),
# com prazo de 30 dias: as tres parcelas caem depois de hoje, todas abertas. Os numeros, pela tela e pela API:
#   1. a venda no balcao (3x pela forma "Rec Cartao") e as tres parcelas abertas
#   2. com o filtro "Vence hoje" a venda some da lista (parcela aberta e sempre futura); com "A vencer" as
#      tres aparecem, e o painel do "Recebido com taxa" mostra a venda inteira: as 3 parcelas e R$ 291,00
#   3. a taxa vazia e recusada no campo; a taxa de R$ 300,00 (maior que o liquido) e recusada no
#      campo pelo servidor, com o painel aberto e nada gravado
#   4. a previa "Fica recebido: R$ 281,00" para a taxa de R$ 10,00; ao gravar: as tres parcelas
#      conferidas pela antecipacao, a despesa de R$ 10,00 no financeiro, o saldo da conta em R$ 281,00
#   5. Desfazer: as parcelas voltam abertas, a despesa some e o saldo volta ao de antes
#   6. a 390 px: o painel cabe na tela, sem rolagem horizontal
#   7. a venda cuja 1ª parcela cai HOJE e espera conferencia (prazo de 0 dia, forma "Rec Hoje"): com o filtro
#      "Vence hoje" a lista mostra só essa parcela, com o botão, e o painel traz as 3 parcelas e R$ 291,00;
#      a prévia (R$ 281,00 com taxa de R$ 10,00) bate com o que o servidor grava, e as 3 ficam conferidas
#
# cenario: scripts/_cenario-emporio-recebido-com-taxa.ts
# sessao: owner owner@example.com
import datetime
import re


def texto_da_pagina():
    return js("(document.body.innerText || '').replace(/\\u00a0/g, ' ')") or ""


def texto_do_main(n=40000):
    return js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ").replace(/\\u00a0/g, ' ')") or ""


def tem(texto, n=40000):
    return texto in texto_do_main(n)


def por_aria(aria, valor):
    return js("(() => { const el = Array.from(document.querySelectorAll('input')).find(x => x.getAttribute('aria-label') === " + repr(aria) + "); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def escolher_por_id(prefixo_id, opcao):
    xy = _centro("document.querySelector(" + repr('[id^="' + prefixo_id + '"]') + ")")
    if not xy:
        return "SEM CAMPO"
    click_at_xy(xy[0], xy[1])
    time.sleep(1)
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === " + repr(opcao) + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def buscar_e_adicionar(nome):
    js("(() => { const el = document.querySelector('input[aria-label=\"Buscar produto\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(nome) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)
    ok = js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.includes(" + repr(nome) + ") && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()")
    time.sleep(0.8)
    return bool(ok)


def fechar_venda():
    js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.trim() === 'Fechar a venda'); if (b) b.click(); })()")


def resumo():
    return (js("(() => { const s = document.querySelector('[role=status]'); return s ? s.innerText.replace(/\\s+/g, ' ').replace(/\\u00a0/g, ' ') : ''; })()") or "")


def clicar_no_bloco(texto_do_bloco, rotulo):
    """Clica no botao `rotulo` dentro do menor bloco que contem `texto_do_bloco`."""
    return bool(js("(() => { const cands = Array.from(document.querySelectorAll('main *')).filter(el => el.innerText && el.innerText.includes(" + repr(texto_do_bloco) + ") && Array.from(el.querySelectorAll('button')).some(b => b.innerText.trim() === " + repr(rotulo) + ")); cands.sort((a, b) => a.innerText.length - b.innerText.length); const c = cands[0]; if (!c) return false; Array.from(c.querySelectorAll('button')).find(b => b.innerText.trim() === " + repr(rotulo) + ").click(); return true; })()"))


def vendas_da_loja(loja_id):
    return api("GET", "/api/v1/emporio/sales?establishment_id=" + loja_id)["body"]["data"]


def saldo_da_conta():
    contas = api("GET", "/api/v1/emporio/bank-accounts")["body"]["data"]
    return [c["balance"] for c in contas if c["name"] == "Rec Banco"][0]


def pontuais(loja_id):
    ops = api("GET", "/api/v1/emporio/card-anticipations?establishment_id=" + loja_id)["body"]["data"]
    return [o for o in ops if o["kind"] == "pontual"]


def custo_do_mes(loja_id):
    hoje = (datetime.datetime.utcnow() - datetime.timedelta(hours=3)).date()
    return api("GET", "/api/v1/emporio/result?establishment_id=" + loja_id + "&month=" + hoje.strftime("%Y-%m"))["body"]["data"].get("anticipation_costs")


def linhas_da_venda(adquirente="Maq Rec"):
    """As <tr> da tabela Cartoes a receber (cabecalho com Adquirente) da `adquirente`: o texto e os botoes."""
    return js("(() => { const t = Array.from(document.querySelectorAll('main table')).find(t => t.querySelector('thead').innerText.toLowerCase().includes('adquirente')); if (!t) return null; return Array.from(t.querySelectorAll('tbody tr')).filter(tr => tr.innerText.includes(" + repr(adquirente) + ")).map(tr => ({ txt: tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\n/g, ' | '), botoes: Array.from(tr.querySelectorAll('button')).map(b => b.innerText.trim()) })); })()") or []


def abrir_recebido_com_taxa():
    ok = js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === 'Recebido com taxa'); if (!b) return false; b.click(); return true; })()")
    time.sleep(1.5)
    return bool(ok) and painel_aberto()


def fechar_painel():
    js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    esperar(lambda: not painel_aberto(), 10)


AVISO_ANTECIPADA = "Conferida pela antecipação: para desfazer, desfaça a antecipação."

passo("0. O cenário: a loja Rec Loja, a maquininha Maq Rec e a forma Rec Cartao, sem nenhuma venda")
entrar("owner")
ir("/emporio")
loja = [l for l in api("GET", "/api/v1/emporio/establishments")["body"]["data"] if l["name"] == "Rec Loja"][0]
saldo_antes = saldo_da_conta()
confere("o saldo da conta Rec Banco começa em R$ 0,00", saldo_antes == 0, saldo_antes)
aquecer(["/emporio/vender", "/emporio/financeiro/receber", "/emporio/resultado", "/emporio/vendas/x"])
for rota in ["/api/v1/emporio/card-anticipations", "/api/v1/emporio/result?establishment_id=" + loja["id"] + "&month=2026-01"]:
    api("GET", rota)
time.sleep(2)

passo("1. Balcão: uma venda de R$ 300,00 em 3x pela forma Rec Cartao")
ir("/emporio/vender")
ok = escolher("Loja", "Rec Loja") is True and buscar_e_adicionar("Rec Ração")
por_aria("Quantidade do item 1", "15")
time.sleep(0.5)
confere("loja e produto no balcão", ok)
clicar("+ Rec Cartao")
time.sleep(0.8)
escolher_por_id("parcelas-", "3x")
time.sleep(1)
confere("a prévia: taxa de 3% e líquido de R$ 291,00", re.search(r"líquido R\$ 291,00", texto_do_main()) is not None, texto_principal(1500))
antes = {v["id"] for v in vendas_da_loja(loja["id"])}
escolher_cliente("Consumidor final")
fechar_venda()
esperar(lambda: "Parcelado" in resumo(), 90)
novas = [v["id"] for v in vendas_da_loja(loja["id"]) if v["id"] not in antes]
confere("venda registrada", len(novas) == 1, novas)
saldo_da_venda = saldo_da_conta()
confere("nenhuma parcela caiu: o saldo segue em R$ 0,00", saldo_da_venda == 0, saldo_da_venda)

passo("2. Os filtros do A receber e o painel mostram a venda inteira")
ir("/emporio/financeiro/receber?aba=cartoes&ver=hoje&loja=" + loja["id"])
confere("com Vence hoje a venda não aparece (parcela aberta é sempre futura)", len(linhas_da_venda()) == 0, len(linhas_da_venda()))
ir("/emporio/financeiro/receber?aba=cartoes&ver=a_vencer&loja=" + loja["id"])
filtrada = linhas_da_venda()
confere("com A vencer as 3 parcelas aparecem, cada uma com 'Recebido com taxa'", len(filtrada) == 3 and all("Recebido com taxa" in p["botoes"] for p in filtrada), [p["botoes"] for p in filtrada])
confere("abre o painel do Recebido com taxa", abrir_recebido_com_taxa())
painel = texto_da_pagina()
confere("o painel mostra 'Venda nº' e as 3 parcelas de R$ 97,00", re.search(r"Venda nº \d+", painel) is not None and all(("Parcela " + str(i) + "/3: R$ 97,00") in painel for i in (1, 2, 3)), painel[-700:])
confere("o painel mostra 'Total líquido: R$ 291,00' (a venda inteira)", "Total líquido: R$ 291,00" in painel, painel[-700:])

passo("3. As recusas aparecem nos campos")
ir("/emporio/financeiro/receber?aba=cartoes&loja=" + loja["id"])
confere("sem filtro, as 3 parcelas da venda aparecem", len(linhas_da_venda()) == 3, len(linhas_da_venda()))
confere("abre o painel", abrir_recebido_com_taxa())
# C22: o campo de data não deixa escolher dia depois de hoje (Brasília).
HOJE_BR = (datetime.datetime.utcnow() - datetime.timedelta(hours=3)).date().isoformat()
MAXIMO_DA_DATA = js("(() => { const i = document.querySelector('[role=dialog] input[type=date]'); return i ? i.max : 'SEM CAMPO'; })()")
confere("o campo de data do painel tem max igual a hoje (" + HOJE_BR + ")", MAXIMO_DA_DATA == HOJE_BR, MAXIMO_DA_DATA)
enviar_painel()
confere("taxa vazia: a recusa fica no campo da taxa", bool(esperar(lambda: erro_do_campo("Taxa da antecipação (R$)"), 15)), erro_do_campo("Taxa da antecipação (R$)"))
confere("a recusa diz 'Informe a taxa da antecipação, zero ou mais.'", "Informe a taxa da antecipação, zero ou mais." in erro_do_campo("Taxa da antecipação (R$)"), erro_do_campo("Taxa da antecipação (R$)"))
preencher("Taxa da antecipação (R$)", "300,00")
time.sleep(0.8)
enviar_painel()
confere("taxa maior que o líquido: o servidor recusa no campo da taxa", bool(esperar(lambda: "R$ 291,00" in erro_do_campo("Taxa da antecipação (R$)"), 30)), erro_do_campo("Taxa da antecipação (R$)"))
confere("a recusa é 'A taxa não pode ser igual ou maior que o líquido das parcelas (R$ 291,00).'", "A taxa não pode ser igual ou maior que o líquido das parcelas (R$ 291,00)." in erro_do_campo("Taxa da antecipação (R$)"), erro_do_campo("Taxa da antecipação (R$)"))
confere("o painel segue aberto e nada foi gravado", painel_aberto() and len(pontuais(loja["id"])) == 0 and saldo_da_conta() == saldo_da_venda)

passo("4. Taxa de R$ 10,00: a prévia, as parcelas conferidas, a despesa e o saldo")
preencher("Taxa da antecipação (R$)", "10,00")
time.sleep(0.8)
confere("a prévia: 'Fica recebido: R$ 281,00'", "Fica recebido: R$ 281,00" in texto_da_pagina(), texto_da_pagina()[-300:])
confere("a recusa do campo sumiu ao digitar", erro_do_campo("Taxa da antecipação (R$)") == "", erro_do_campo("Taxa da antecipação (R$)"))
enviar_painel()
confere("painel fechou", esperar(lambda: not painel_aberto(), 60), erro_do_campo("Taxa da antecipação (R$)"))
ops = lambda: pontuais(loja["id"])
confere("uma operação pontual gravada", bool(esperar(lambda: len(ops()) == 1, 30)), len(ops()))
op = ops()[0] if len(ops()) == 1 else {}
confere("previsto R$ 291,00, recebido R$ 281,00, custo R$ 10,00, 3 parcelas, pode desfazer", op.get("expected_net") == 291 and op.get("received_net") == 281 and op.get("fee_amount") == 10 and op.get("receivables_count") == 3 and op.get("can_undo") is True, op)
ir("/emporio/financeiro/receber?aba=cartoes&loja=" + loja["id"])
conferidas = linhas_da_venda()
confere("as 3 parcelas aparecem conferidas pela antecipação", len(conferidas) == 3 and all(AVISO_ANTECIPADA in p["txt"] for p in conferidas), [p["txt"][-140:] for p in conferidas])
confere("nenhuma parcela oferece mais o 'Recebido com taxa'", len(conferidas) == 3 and all("Recebido com taxa" not in p["botoes"] for p in conferidas), [p["botoes"] for p in conferidas])
confere("a seção Antecipações lista a operação: Pontual, R$ 281,00, R$ 10,00", all(t in texto_do_main() for t in ["Pontual", "R$ 281,00", "R$ 10,00"]), texto_do_main()[-700:])
confere("a API: saldo da Rec Banco R$ 281,00 (291 menos a taxa)", saldo_da_conta() == 281, saldo_da_conta())
ir("/emporio/resultado?loja=" + loja["id"])
confere("o Resultado mostra a linha 'Antecipação de recebíveis' com R$ 10,00", bool(js("Array.from(document.querySelectorAll('main *')).some(el => el.innerText && el.innerText.length < 400 && el.innerText.includes('Antecipação de recebíveis') && el.innerText.replace(/\\u00a0/g, ' ').includes('R$ 10,00'))")), texto_principal(2500))
confere("a API: anticipation_costs 10", custo_do_mes(loja["id"]) == 10, custo_do_mes(loja["id"]))

passo("5. Desfazer: as parcelas voltam abertas, a despesa some e o saldo volta")
ir("/emporio/financeiro/receber?aba=cartoes&loja=" + loja["id"])
confere("abre Desfazer da operação pontual", clicar_no_bloco("Pontual", "Desfazer"))
time.sleep(1.5)
confere("o diálogo explica o que volta", "voltam à data prevista" in texto_da_pagina(), texto_da_pagina()[-400:])
confere("confirma 'Desfazer antecipação'", clicar("Desfazer antecipação"))
confere("a operação fica desfeita", bool(esperar(lambda: ops()[0]["undone_at"] is not None, 40)), ops())
confere("a API: saldo volta ao de antes (R$ 0,00)", saldo_da_conta() == saldo_da_venda, saldo_da_conta())
confere("a API: anticipation_costs volta a 0", not custo_do_mes(loja["id"]), custo_do_mes(loja["id"]))
ir("/emporio/financeiro/receber?aba=cartoes&loja=" + loja["id"])
abertas = linhas_da_venda()
confere("as 3 parcelas voltam abertas, com 'Recebido com taxa' e sem o aviso", len(abertas) == 3 and all("Recebido com taxa" in p["botoes"] and AVISO_ANTECIPADA not in p["txt"] for p in abertas), [p["botoes"] for p in abertas])
confere("a tela mostra 'Desfeita'", tem("Desfeita"), texto_do_main()[-500:])

passo("6. A 390 px: o painel do Recebido com taxa cabe na tela")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=3, mobile=True)
ir("/emporio/financeiro/receber?aba=cartoes&loja=" + loja["id"])
confere("abre o painel a 390 px", abrir_recebido_com_taxa())
time.sleep(1)
medida = js("(() => { const d = document.querySelector('[role=dialog]'); const r = d.getBoundingClientRect(); const b = d.querySelector('button[type=submit]'); const rb = b.getBoundingClientRect(); const campos = Array.from(d.querySelectorAll('input')).map(i => { const q = i.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.right)]; }); return { esq: Math.round(r.left), dir: Math.round(r.right), larg: window.innerWidth, rolagem: document.documentElement.scrollWidth, submit_dir: Math.round(rb.right), campos: campos }; })()")
confere("o painel ocupa a largura e não passa de 390 px", medida["larg"] == 390 and medida["esq"] >= 0 and medida["dir"] <= 390, medida)
confere("os campos e o botão de gravar ficam dentro da tela", all(c[0] >= 0 and c[1] <= 390 for c in medida["campos"]) and medida["submit_dir"] <= 390, medida)
confere("a página não ganhou rolagem horizontal", medida["rolagem"] <= 390, medida)
painel = texto_da_pagina()
confere("o painel traz a venda, a data, a taxa e a prévia", all(t in painel for t in ["Venda nº", "Data do recebimento", "Taxa da antecipação (R$)", "Fica recebido: R$ 291,00"]), painel[-500:])
cdp("Emulation.clearDeviceMetricsOverride")

passo("7. A venda cuja 1ª parcela cai hoje: o filtro, o painel e a prévia que bate com o servidor")
ir("/emporio/vender")
ok = escolher("Loja", "Rec Loja") is True and buscar_e_adicionar("Rec Ração")
por_aria("Quantidade do item 1", "15")
time.sleep(0.5)
confere("loja e produto no balcão", ok)
clicar("+ Rec Hoje")
time.sleep(0.8)
escolher_por_id("parcelas-", "3x")
time.sleep(1)
antes = {v["id"] for v in vendas_da_loja(loja["id"])}
escolher_cliente("Consumidor final")
fechar_venda()
esperar(lambda: "Parcelado" in resumo(), 90)
novas = [v["id"] for v in vendas_da_loja(loja["id"]) if v["id"] not in antes]
confere("segunda venda registrada", len(novas) == 1, novas)
confere("a parcela de hoje (R$ 97,00) já conta no saldo", saldo_da_conta() == 97, saldo_da_conta())
ir("/emporio/financeiro/receber?aba=cartoes&ver=hoje&loja=" + loja["id"])
hoje_rows = linhas_da_venda("Hoje Rec")
confere("com Vence hoje a lista mostra só a parcela caída da venda (1 de 3)", len(hoje_rows) == 1 and "1/3" in hoje_rows[0]["txt"], [p["txt"][:140] for p in hoje_rows])
confere("a parcela caída e não conferida tem o botão 'Recebido com taxa'", len(hoje_rows) == 1 and "Recebido com taxa" in hoje_rows[0]["botoes"], [p["botoes"] for p in hoje_rows])
confere("abre o painel dela", abrir_recebido_com_taxa())
painel = texto_da_pagina()
confere("o painel mostra as 3 parcelas da venda inteira", all(("Parcela " + str(i) + "/3: R$ 97,00") in painel for i in (1, 2, 3)), painel[-600:])
confere("o painel mostra 'Total líquido: R$ 291,00'", "Total líquido: R$ 291,00" in painel, painel[-600:])
preencher("Taxa da antecipação (R$)", "10,00")
time.sleep(0.8)
confere("a prévia: 'Fica recebido: R$ 281,00'", "Fica recebido: R$ 281,00" in texto_da_pagina(), texto_da_pagina()[-300:])
enviar_painel()
confere("painel fechou", esperar(lambda: not painel_aberto(), 60), erro_do_campo("Taxa da antecipação (R$)"))
vivas = lambda: [o for o in pontuais(loja["id"]) if o["undone_at"] is None]
confere("uma operação viva gravada", bool(esperar(lambda: len(vivas()) == 1, 30)), len(vivas()))
op = vivas()[0] if len(vivas()) == 1 else {}
confere("o servidor gravou o que a prévia disse: previsto R$ 291,00, recebido R$ 281,00, custo R$ 10,00, 3 parcelas", op.get("expected_net") == 291 and op.get("received_net") == 281 and op.get("fee_amount") == 10 and op.get("receivables_count") == 3, op)
confere("a API: saldo da Rec Banco R$ 281,00", saldo_da_conta() == 281, saldo_da_conta())
ir("/emporio/financeiro/receber?aba=cartoes&loja=" + loja["id"])
conf = linhas_da_venda("Hoje Rec")
confere("as 3 parcelas ficam conferidas pela antecipação", len(conf) == 3 and all(AVISO_ANTECIPADA in p["txt"] for p in conf), [p["txt"][-120:] for p in conf])

fim()
