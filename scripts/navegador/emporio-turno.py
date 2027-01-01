# Validacao viva de "Empório, entrega 2: caixa com turno" (Modulo 39, spec
# docs/specs/module-39-meu-emporio.md, Q150 em diante): o papel Caixa, o
# balcao que abre o caixa na hora da venda, sangria, conferencia e encerramento
# com malote, o relatorio do fechamento (A4 e bobina), a confirmacao do gerente
# (com diferenca), a loja sem Caixa e o celular.
#
# Q680 e D4: um pedido de pagamento pendente pela gaveta vence quando o turno
# encerra (aviso no painel, Aprovacoes "Vencido", Historico e a conta livre no
# A pagar). Q678: conta abaixo do teto que passa dele com a multa vira pedido.
# Q693: pedido que quita conta com juros do sistema, visto no dia seguinte,
# mostra em Aprovacoes o valor de hoje e a aprovacao quita a conta.
# O teto (R$ 30,00) vem do cenario e o roteiro o desliga ao sair, mesmo que
# morra no meio.
#
# cenario: scripts/_cenario-emporio-turno.ts
# sessao: owner owner@example.com
# sessao: caixa turno-caixa@teste.local
# sessao: gestor1 turno-gestor1@teste.local
# sessao: vendedor1 turno-vendedor1@teste.local
# sessao: vendedor2 turno-vendedor2@teste.local

import atexit
import base64
import re
import subprocess


def cenario(opcao):
    return subprocess.run("npx tsx scripts/_cenario-emporio-turno.ts " + opcao, shell=True, capture_output=True, text=True, timeout=180)


# O teto e da conta do seed inteira: desliga na saida, com o roteiro inteiro ou morto no meio.
atexit.register(cenario, "--restaurar-teto")

LOJA1 = "Turno Loja 1"
LOJA2 = "Turno Loja 2"
PRODUTO = "Turno Ração"
MENU_DO_CAIXA = ["/emporio/vender", "/emporio/vendas", "/emporio/clientes", "/emporio/fiado", "/emporio/caixa"]


def caminho():
    return js("location.pathname") or ""


def tem(texto, n=80000):
    pagina = js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ").replace(/\\u00a0/g, ' ')") or ""
    return texto.lower() in pagina.lower()


def texto_da_pagina():
    return js("(document.body.innerText || '').replace(/\\u00a0/g, ' ')") or ""


def preencher_aria(aria, valor):
    return js("(() => { const el = document.querySelector('input[aria-label=' + " + repr("'" + aria + "'") + " + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def clicar_resultado(nome):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.includes(" + repr(nome) + ") && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()"))


def enviar_venda():
    js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.includes('Fechar a venda')); if (b) b.click(); })()")


def sem_rolagem_horizontal():
    return js("document.documentElement.scrollWidth <= document.documentElement.clientWidth")


# O cartao de uma loja na tela do Caixa: o <div> que tem o <h3> com o nome dela.
CARTAO = "(() => { const h = Array.from(document.querySelectorAll('main h3')).find(x => x.innerText.trim() === %s); return h && h.parentElement.parentElement; })()"


def cartao_texto(loja):
    return (js("(() => { const c = " + (CARTAO % repr(loja)) + "; return c ? c.innerText.replace(/\\u00a0/g, ' ') : ''; })()") or "")


def clicar_no_cartao(loja, rotulo):
    return bool(js("(() => { const c = " + (CARTAO % repr(loja)) + "; const b = c && Array.from(c.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def botoes_do_cartao(loja):
    return js("(() => { const c = " + (CARTAO % repr(loja)) + "; return c ? Array.from(c.querySelectorAll('button')).map(b => b.innerText.trim()) : null; })()") or []


def clicar_na_linha(trecho, rotulo):
    """Clica no botao `rotulo` da linha da tabela que contem `trecho`."""
    return bool(js("(() => { const r = Array.from(document.querySelectorAll('main tr')).find(x => x.innerText.includes(" + repr(trecho) + ")); const b = r && Array.from(r.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def preenchido(rotulo, valor):
    return preencher(rotulo, valor) not in ("SEM ROTULO", "SEM CAMPO")


def abrir_painel(clique, nome):
    ok = clique()
    time.sleep(1.5)
    confere("abre o painel: " + nome, ok and esperar(painel_aberto, 15))


def hrefs_do_painel():
    return js("Array.from(document.querySelectorAll('[role=dialog] a')).map(a => [a.innerText.trim(), a.getAttribute('href'), a.getAttribute('target')])") or []


APROVACOES = "/emporio/financeiro/aprovacoes"
PAGAR = "/emporio/financeiro/pagar"
GERENCIA = "Com a gerência: " + LOJA1
FRASE_D4 = "Há 1 pedido de pagamento desta gaveta aguardando aprovação. Ao fechar, ele é cancelado e a conta volta ao A pagar."
AVISO_NO_PAINEL = "Array.from(document.querySelectorAll('[role=dialog] [role=status]')).find(x => x.innerText.includes('aguardando aprovação'))"


def texto_do_painel():
    return (js("(document.querySelector('[role=dialog]') || { innerText: '' }).innerText") or "").replace("\u00a0", " ")


def aviso_na_tela():
    return (js("(() => { const a = " + AVISO_NO_PAINEL + "; return a ? a.innerText : ''; })()") or "").replace("\u00a0", " ")


def ids_das_contas():
    linhas = ((api("GET", "/api/v1/emporio/payables?status=pending") or {}).get("body") or {}).get("data") or []
    return {c.get("name"): c.get("entry_id") for c in linhas}


def pedidos_da_api(status):
    return ((api("GET", "/api/v1/emporio/finance/payment-requests?status=" + status) or {}).get("body") or {}).get("data") or []


def pedidos_como(nome, status):
    """Troca a sessao e le os pedidos. Um pedido em voo da sessao anterior pode
    regravar o cookie dela, e a leitura sai recusada (403): repete a troca ate ler."""
    for _ in range(4):
        entrar(nome)
        r = api("GET", "/api/v1/emporio/finance/payment-requests?status=" + status) or {}
        if r.get("status") == 200:
            return (r.get("body") or {}).get("data") or []
        time.sleep(1)
    return []


def cartao_do_pedido(fornecedor):
    """O texto e os botoes do cartao de Aprovacoes do pedido daquele fornecedor, ou nulo."""
    return js("(() => { const li = Array.from(document.querySelectorAll('main li')).find(x => x.innerText.includes('pediu em') && x.innerText.includes(" + repr(fornecedor) + ")); return li ? { texto: li.innerText.replace(/\\u00a0/g, ' '), botoes: Array.from(li.querySelectorAll('button')).map(b => b.innerText.trim()).filter(t => t === 'Aprovar' || t === 'Recusar') } : null; })()")


def abrir_pagar(nome):
    """Na aba Contas do A pagar, marca a conta e abre o painel Pagar contas (repete ate a pagina hidratar)."""
    ir(PAGAR)
    esperar(lambda: tem(nome), 30)
    fim_em = time.time() + 60
    while time.time() < fim_em:
        js("(() => { const c = document.querySelector('input[aria-label=\"Marcar " + nome + "\"]'); if (c && !c.checked) c.click(); })()")
        time.sleep(0.5)
        if clicar("Pagar selecionadas (1)") and esperar(painel_aberto, 6):
            time.sleep(1.5)
            return True
        time.sleep(2)
    return False


def escolher_gerencia():
    gatilho = _gatilho_do_campo("De onde sai o dinheiro")
    if _abrir_select(gatilho) != "ABERTO":
        return False
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim().startsWith(" + repr(GERENCIA) + "))")
    if not xy:
        return False
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def aviso_passageiro(frase, segundos=15):
    """O toast some sozinho: olha de 0,1 em 0,1 s."""
    return bool(_logo(lambda: frase in (js("document.body.innerText") or "").replace("\u00a0", " "), segundos))


# --- 1. O Caixa entra --------------------------------------------------------
entrar("caixa")
ir("/emporio")
passo("1. O Caixa: menu enxuto, Estoque pela URL volta ao Meu Empório")
abrir_subgrupos()
vistos = [h for h in menu() if h.startswith("/emporio")]
confere("o menu do Caixa tem só Vender, Vendas, Clientes, Fiado e Caixa (sem Início, onda 2)", vistos == MENU_DO_CAIXA, vistos)
ir("/emporio/estoque")
confere("Estoque pela URL volta ao Início do Caixa, que é /emporio/vender", caminho() == "/emporio/vender", caminho())

# --- 2. Balcao com o caixa fechado --------------------------------------------
passo("2. Balcão com o caixa fechado: finalizar pede o troco, abre o caixa e vende")
ir("/emporio/vender")
confere("o balcão abre", caminho() == "/emporio/vender" and tem("Fechar a venda"), caminho())
if js("!!Array.from(document.querySelectorAll('main label')).find(l => l.innerText.replace('*','').trim() === 'Loja')"):
    confere("escolhe a Loja 1", escolher("Loja", LOJA1) is True)
confere("busca o produto", preencher_aria("Buscar produto", "Turno") != "SEM CAMPO")
confere("adiciona o produto", esperar(lambda: clicar_resultado(PRODUTO), 15))
confere("a quantidade é 1", preencher_aria("Quantidade do item 1", "1") != "SEM CAMPO")
confere("adiciona o pagamento em dinheiro", clicar("+ Dinheiro"))
time.sleep(1)
confere("o valor em dinheiro é 20", preencher_aria("Valor em Dinheiro (R$)", "20") != "SEM CAMPO")
confere("escolhe Consumidor final", escolher_cliente("Consumidor final") is True)
confere("o Caixa escolhe o vendedor que atendeu", escolher("Vendedor (opcional)", "Turno Vendedor Lojas 1 e 2") is True)
confere("com o caixa fechado, o balcão oferece abrir o caixa", esperar(lambda: tem("Abrir o caixa"), 20), texto_principal(300))
enviar_venda()
time.sleep(2)
confere("finalizar não registra a venda: o caixa está fechado", not tem("Venda registrada"), texto_principal(200))
abrir_painel(lambda: clicar("Abrir o caixa"), "abrir o turno do Caixa 1")
confere("o painel espera o troco esperado de R$ 100,00", "100,00" in (js("(document.querySelector('[role=dialog]') || { innerText: '' }).innerText.replace(/\\u00a0/g, ' ')") or ""))
confere("preenche o troco contado", preenchido("Troco contado (R$)", "100"))
enviar_painel()
confere("a venda continua sozinha depois de abrir o caixa", esperar(lambda: tem("Venda registrada"), 60), texto_principal(300))

# --- 3. Sangria, conferencia e encerramento ----------------------------------
passo("3. Tela do Caixa: sangria, conferência sem diferença e encerramento com malote")
ir("/emporio/caixa")
confere("a tela do Caixa abre", caminho() == "/emporio/caixa" and tem("Caixas de cada loja"), caminho())
confere("o caixa da Loja 1 mostra Aberto", "Aberto" in cartao_texto(LOJA1), cartao_texto(LOJA1)[:200])
confere("o saldo do caixa é R$ 120,00", "120,00" in cartao_texto(LOJA1), cartao_texto(LOJA1)[:200])
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria")
confere("preenche o valor da sangria", preenchido("Valor retirado (R$)", "30"))
confere("preenche a observação", preenchido("Observação", "notas de 10"))
enviar_painel()
confere("a sangria fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("o saldo do caixa passa a R$ 90,00", esperar(lambda: "90,00" in cartao_texto(LOJA1), 30), cartao_texto(LOJA1)[:200])
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Conferir"), "conferir")
confere("preenche o valor contado da conferência", preenchido("Valor contado (R$)", "90"))
enviar_painel()
confere("a conferência fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("a conferência sem diferença bate", esperar(lambda: "bateu" in cartao_texto(LOJA1), 30), cartao_texto(LOJA1)[-200:])

passo("3b. Um pedido pela gaveta, acima do teto de R$ 30,00 (Q680, D4)")
entrar("gestor1")
contas = ids_das_contas()
lojas = ((api("GET", "/api/v1/emporio/establishments") or {}).get("body") or {}).get("data") or []
loja1_id = next((l["id"] for l in lojas if l["name"] == LOJA1), "")
confere("as duas contas do cenario estao no A pagar", bool(contas.get("Turno Conta") and contas.get("Turno Atraso")), contas)
PAGAR_PELA_GAVETA = {"entry_ids": [contas.get("Turno Conta")], "from": {"establishment_id": loja1_id}}
resp = api("POST", "/api/v1/emporio/payables/pay", PAGAR_PELA_GAVETA)
dados = ((resp or {}).get("body") or {}).get("data") or {}
confere("pagar R$ 40,00 pela gaveta vira pedido de aprovacao", dados.get("waiting_approval") is True, [resp["status"], resp.get("body")])
resp = api("POST", "/api/v1/emporio/payables/pay", PAGAR_PELA_GAVETA)
erro = ((resp or {}).get("body") or {}).get("error") or {}
confere("com o pedido pendente, a conta nao se paga de novo (CONTA_EM_APROVACAO)", erro.get("code") == "CONTA_EM_APROVACAO", [resp["status"], resp.get("body")])
entrar("caixa")
ir("/emporio/caixa")
confere("o pedido nao tira dinheiro da gaveta: R$ 90,00", "90,00" in cartao_texto(LOJA1), cartao_texto(LOJA1)[:200])

# Aparelho baixo (390 x 560), ja ANTES de abrir: o aviso tem de estar a vista sem ninguem rolar.
cdp("Emulation.setDeviceMetricsOverride", width=390, height=560, deviceScaleFactor=2, mobile=True)
time.sleep(1.5)
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Encerrar"), "encerrar")
confere("o painel de encerrar avisa o pedido pendente, no singular (D4)", esperar(lambda: aviso_na_tela() == FRASE_D4, 30), aviso_na_tela() or texto_do_painel()[-300:])
time.sleep(1)
MEDIDA = "(() => { const a = " + AVISO_NO_PAINEL + "; const b = document.querySelector('[role=dialog] button[type=submit]'); if (!a || !b) return null; const r = a.getBoundingClientRect(); const s = b.getBoundingClientRect(); const v = (x, y) => a.contains(document.elementFromPoint(x, y)); return { topo: r.top, base: r.bottom, botao: s.top, esquerda: r.left, direita: r.right, tela: window.innerHeight, a_mostra: v(r.left + 4, r.top + 4) && v(r.right - 4, r.bottom - 4) }; })()"
medida = js(MEDIDA)
confere("celular (390 px): ao abrir, o aviso se ve inteiro, sem rolar e sem o botao por cima", bool(medida) and medida["a_mostra"] and medida["topo"] >= 0 and medida["base"] <= medida["botao"] + 1 and medida["esquerda"] >= 0 and medida["direita"] <= 390, medida)
cdp("Emulation.clearDeviceMetricsOverride")
time.sleep(1)
confere("preenche o valor contado do encerramento", preenchido("Valor contado (R$)", "90"))
confere("preenche o malote de R$ 60,00", preenchido("Malote (R$)", "60"))
confere("a tela diz que ficam R$ 30,00 de troco", esperar(lambda: "30,00" in (js("(document.querySelector('[role=dialog]') || { innerText: '' }).innerText.replace(/\\u00a0/g, ' ')") or ""), 10))
enviar_painel()
confere("o aviso de sucesso conta o pedido cancelado", aviso_passageiro("1 pedido de pagamento foi cancelado e a conta voltou ao A pagar.", 40), texto_do_painel()[-200:])
links = esperar(lambda: hrefs_do_painel() if len(hrefs_do_painel()) == 2 else None, 60) or []
confere("o encerramento mostra os links do relatório A4 e da bobina", [l[0] for l in links] == ["Relatório A4", "Relatório na bobina"] and all(l[2] == "_blank" for l in links), links)
href_a4 = links[0][1] if links else ""
href_cupom = links[1][1] if len(links) > 1 else ""
turno_id = href_a4.split("/turno/")[1].split("?")[0] if "/turno/" in href_a4 else ""
confere("o link do relatório traz o id do turno", bool(turno_id), href_a4)
clicar("Concluir")
confere("o painel fecha", esperar(lambda: not painel_aberto(), 60))
confere("o caixa volta a Fechado", esperar(lambda: "Fechado" in cartao_texto(LOJA1) and "Aberto" not in cartao_texto(LOJA1).replace("Aberto por", ""), 30), cartao_texto(LOJA1)[:200])
confere("fechado, o caixa oferece Abrir e não Encerrar", "Abrir" in botoes_do_cartao(LOJA1) and "Encerrar" not in botoes_do_cartao(LOJA1), botoes_do_cartao(LOJA1))

# --- 4. Relatorio do encerramento ---------------------------------------------
passo("4. Relatório do encerramento: A4 e bobina")
ir(href_a4)
pagina = texto_da_pagina()
confere("o relatório A4 abre", caminho() == "/emporio/imprimir/turno/" + turno_id, caminho())
confere("tem o título FECHAMENTO DE CAIXA", "FECHAMENTO DE CAIXA" in pagina, pagina[:200])
confere("tem o caixa e o operador", "Caixa 1" in pagina and "Turno Caixa Loja 1" in pagina, pagina[:300])
confere("tem a venda em dinheiro de R$ 20,00", "20,00" in pagina, pagina[:600])
confere("tem a sangria de R$ 30,00 e o malote de R$ 60,00", "30,00" in pagina and "60,00" in pagina, pagina[:900])
confere("não está marcado como turno aberto", "TURNO ABERTO" not in pagina)
cdp("Emulation.setEmulatedMedia", media="print")
sobra = js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim() === 'Imprimir'); return { botao_visivel: !!b && b.getBoundingClientRect().height > 0, topo_do_papel_px: Math.round(document.querySelector('.a4').getBoundingClientRect().top) }; })()") or {}
cdp("Emulation.setEmulatedMedia", media="")
confere("no A4, na impressão, o botão some e nada sobra acima do papel", sobra.get("botao_visivel") is False and sobra.get("topo_do_papel_px") == 0, sobra)

ir(href_cupom)
pagina = texto_da_pagina()
confere("o relatório da bobina abre", caminho() == "/emporio/imprimir/turno/" + turno_id and "FECHAMENTO DE CAIXA" in pagina, pagina[:200])
REGRAS_PAGE = "(() => { const out = []; for (const s of document.styleSheets) { let rs; try { rs = s.cssRules; } catch (e) { continue; } for (const r of rs) { if (r.cssText.includes('@page')) out.push(r.cssText); } } return out.join(' ; '); })()"
esperar(lambda: re.search(r"size:\s*\d+mm\s+\d+(\.\d+)?mm", js(REGRAS_PAGE) or ""), 10)
regra = js(REGRAS_PAGE) or ""
tamanho = re.search(r"size:\s*(\d+)mm\s+(\d+(?:\.\d+)?)mm", regra)
confere("a regra @page tem size com largura e altura em mm", bool(tamanho), regra)
largura_mm = float(tamanho.group(1)) if tamanho else 0
try:
    pdf = base64.b64decode(cdp("Page.printToPDF", preferCSSPageSize=True, printBackground=True)["data"])
    paginas = len(re.findall(rb"/Type\s*/Page(?![a-zA-Z])", pdf))
    caixa_pdf = re.search(rb"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)", pdf)
    largura_pt = float(caixa_pdf.group(1)) if caixa_pdf else 0
    cdp("Emulation.setEmulatedMedia", media="print")
    topo_mm = js("Math.round(document.querySelector('.cupom').getBoundingClientRect().top * 25.4 / 96 * 10) / 10")
    cdp("Emulation.setEmulatedMedia", media="")
    confere("o PDF da bobina sai numa página só", paginas == 1, [paginas, regra, "topo do cupom na impressão: " + str(topo_mm) + " mm"])
    confere("a página do PDF tem a largura configurada da bobina", largura_mm > 0 and abs(largura_pt - largura_mm * 72 / 25.4) < 3, [largura_mm, largura_pt])
    confere("na impressão, nada sobra acima do cupom", topo_mm == 0, topo_mm)
except Exception as e:
    confere("o PDF da bobina sai numa página só", False, repr(e))
confere("a bobina tem a largura configurada", largura_mm > 0 and js("(() => { const a = document.querySelector('.cupom'); return Math.abs(a.getBoundingClientRect().width - " + str(largura_mm) + " * 96 / 25.4) < 2; })()"))

# --- 5. O Gestor confirma ------------------------------------------------------
passo("5. O Gestor: Meu Dia avisa, confirma a sangria certa e o malote com diferença")
entrar("gestor1")
ir("/meu-dia")
confere("o Meu Dia mostra o dinheiro aguardando o gerente", esperar(lambda: tem("aguardando o gerente na " + LOJA1), 30), texto_principal(400))
confere("o aviso soma R$ 90,00", tem("90,00"), texto_principal(400))
ir("/emporio/caixa")
confere("a lista Aguardando o gerente mostra a sangria e o malote", tem("Sangria do Caixa 1, " + LOJA1) and tem("Malote do Caixa 1, " + LOJA1), texto_principal(300))
confere("Com a gerência está zerada antes de confirmar", "Com a gerência: R$ 0,00" in cartao_texto(LOJA1), cartao_texto(LOJA1)[:300])
abrir_painel(lambda: clicar_na_linha("Sangria do Caixa 1", "Confirmar"), "confirmar a sangria")
confere("preenche o valor recebido da sangria", preenchido("Valor recebido (R$)", "30"))
enviar_painel()
confere("a sangria confirmada fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("a sangria sai da lista", esperar(lambda: not tem("Sangria do Caixa 1, " + LOJA1), 30), texto_principal(300))
abrir_painel(lambda: clicar_na_linha("Malote do Caixa 1", "Confirmar"), "confirmar o malote")
confere("preenche o valor recebido do malote: 55", preenchido("Valor recebido (R$)", "55"))
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Observação"))
confere("a diferença sem observação é recusada no campo", "motivo" in (recusa or ""), recusa)
confere("o painel continua aberto", painel_aberto())
confere("preenche a observação", preenchido("Observação", "faltou uma nota de 5"))
enviar_painel()
confere("o malote confirmado fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("sem entrega aguardando a seção some", esperar(lambda: not tem("Aguardando o gerente") and tem("Caixas de cada loja"), 30), texto_principal(300))
confere("Com a gerência soma R$ 85,00 (30 da sangria e 55 do malote)", esperar(lambda: "Com a gerência: R$ 85,00" in cartao_texto(LOJA1), 30), cartao_texto(LOJA1)[:300])
ir("/meu-dia")
confere("o Meu Dia deixa de avisar", esperar(lambda: not tem("aguardando o gerente"), 30), texto_principal(300))

# --- 5b. O pedido vencido ----------------------------------------------------------
passo("5b. Dono: o pedido está Vencido, o Histórico registra e a conta volta a ser pagável")
entrar("owner")
ir(APROVACOES + "?status=decididos")
cartao = esperar(lambda: cartao_do_pedido("Turno Fornecedor"), 40) or {}
texto = cartao.get("texto", "")
confere("em Decididos o pedido tem o selo Vencido", "Vencido" in texto.split("\n"), texto or texto_principal(400))
confere("a linha do vencido traz o motivo", re.search(r"Vencido em \d{2}/\d{2}/\d{4}, \d{2}:\d{2}\. Motivo: O caixa do pedido foi fechado antes da aprovação\.", texto) is not None, texto)
confere("sem 'por <nome>', sem Recusado e sem Aprovado", bool(texto) and not re.search(r"(Aprovado|Recusado)", texto), texto)
confere("sem botoes de aprovar e recusar", bool(cartao) and cartao.get("botoes") == [], cartao.get("botoes"))
ir("/emporio/historico?action=pagamento.vencer&establishment_id=" + loja1_id)
# So os paragrafos das linhas: o rotulo da acao tambem esta no <select> do filtro. A loja e a desta rodada.
LINHAS_DO_HISTORICO = "Array.from(document.querySelectorAll('main ul li p')).map(p => p.innerText)"
linhas_h = esperar(lambda: js(LINHAS_DO_HISTORICO), 30) or []
linhas_h = [l.replace("\u00a0", " ") for l in linhas_h]
confere("o Histórico desta loja tem a linha do pedido vencido", len(linhas_h) == 1 and linhas_h[0].startswith("Cancelou o pedido de pagamento de 1 conta(s), R$ 40,00") and "foi fechado antes da aprovação" in linhas_h[0], linhas_h or texto_principal(400))
confere("abre o painel Pagar contas com a Turno Conta", abrir_pagar("Turno Conta"))
confere("escolhe o dinheiro com a gerencia da Loja 1", escolher_gerencia())
enviar_painel()
confere("a conta, livre do pedido, e paga: o painel fecha", esperar(lambda: not painel_aberto(), 60), texto_do_painel()[-300:])
ir(PAGAR)
esperar(lambda: tem("Turno Atraso"), 40)
confere("a Turno Conta saiu do A pagar", tem("Turno Atraso") and not js("!!document.querySelector('input[aria-label=\"Marcar Turno Conta\"]')"), texto_principal(600))

# --- 5c. O teto conta a multa -------------------------------------------------------
passo("5c. Q678: R$ 29,00 vencidos com R$ 5,00 de multa passam do teto de R$ 30,00")
entrar("gestor1")
confere("o Gestor abre o painel com a Turno Atraso", abrir_pagar("Turno Atraso"))
confere("abre o ajuste de juros e multa", esperar(lambda: clicar("Dar desconto ou lançar juros e multa"), 20))
confere("preenche a multa", esperar(lambda: preenchido("Multa (R$)", "5"), 20))
time.sleep(1)
confere("o botão diz Pagar R$ 34,00", esperar(lambda: "Pagar R$ 34,00" in texto_do_painel(), 20), texto_do_painel()[-300:])
confere("escolhe a gerencia", escolher_gerencia())
enviar_painel()
confere("não paga direto: ficou esperando aprovação", aviso_passageiro("Ficou esperando aprovação do Dono ou do Gerente geral."), texto_do_painel()[-300:])
pendentes = [p for p in pedidos_como("owner", "pendente") if "Turno Atrasado Ltda" in str(p)]
confere("o pedido pendente é de R$ 34,00", len(pendentes) == 1 and abs(float(pendentes[0]["total"]) - 34) < 0.005, pendentes)
for p in pendentes:
    api("POST", "/api/v1/emporio/finance/payment-requests/" + p["id"] + "/reject", {"reason": "prova viva"})

# --- 5d. Q693: o pedido visto no dia seguinte ----------------------------------------
passo("5d. Q693: o pedido que quita com juros do sistema, no dia seguinte, sai pelo valor de hoje")
FRASE_Q693 = "Hoje este pagamento sai por {}: os juros mudaram desde o pedido. Aprovar quita a conta com os juros de hoje."


def pedir_pela_conta(nome, valor):
    """O Gestor paga a conta vencida inteira, pela tela, do Turno Banco."""
    confere("o Gestor abre o painel com a " + nome, abrir_pagar(nome))
    confere("o botão diz Pagar " + valor + " (com multa e juros do sistema)", esperar(lambda: ("Pagar " + valor) in texto_do_painel(), 20), texto_do_painel()[-300:])
    gatilho = _gatilho_do_campo("De onde sai o dinheiro")
    escolheu = _abrir_select(gatilho) == "ABERTO"
    xy = escolheu and _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim().startsWith('Conta: Turno Banco'))")
    if xy:
        click_at_xy(xy[0], xy[1])
        time.sleep(0.8)
    confere("escolhe o Turno Banco", bool(xy))
    enviar_painel()
    confere(nome + ": ficou esperando aprovação", aviso_passageiro("Ficou esperando aprovação do Dono ou do Gerente geral."), texto_do_painel()[-300:])
    confere("o painel fecha", esperar(lambda: not painel_aberto(), 30))


def cartao_de(fornecedor):
    return (cartao_do_pedido(fornecedor) or {}).get("texto", "")


def aprovar(fornecedor):
    """Clica em Aprovar no cartao e devolve o texto da confirmacao."""
    fim_em = time.time() + 60
    while time.time() < fim_em:
        js("(() => { const li = Array.from(document.querySelectorAll('main li')).find(x => x.innerText.includes('pediu em') && x.innerText.includes(" + repr(fornecedor) + ")); const b = li && Array.from(li.querySelectorAll('button')).find(x => x.innerText.trim() === 'Aprovar'); if (b) b.click(); })()")
        if esperar(lambda: js("!!document.querySelector('[role=alertdialog], [role=dialog]')"), 5):
            break
    time.sleep(0.8)
    return (js("(document.querySelector('[role=alertdialog], [role=dialog]') || { innerText: '' }).innerText") or "").replace("\u00a0", " ")


entrar("gestor1")
pedir_pela_conta("Turno Controle", "R$ 67,20")
pedir_pela_conta("Turno Juros", "R$ 112,00")
entrar("owner")
ir(APROVACOES)
antes = esperar(lambda: cartao_de("Turno Juros Ltda"), 40) or ""
confere("no mesmo dia o cartão de R$ 112,00 não fala em valor de hoje", antes.startswith("R$ 112,00") and "Hoje este pagamento" not in antes, antes or texto_principal(400))
r = cenario("--recuar")
confere("o vencimento da Turno Juros recua um dia", r.returncode == 0, (r.stderr or "")[-300:])
ir(APROVACOES)
depois = esperar(lambda: cartao_de("Turno Juros Ltda"), 40) or ""
frase = FRASE_Q693.format("R$ 113,00")
confere("o valor antigo continua no título", depois.startswith("R$ 112,00"), depois)
confere("o cartão mostra a frase com o valor de hoje, R$ 113,00", frase in depois, depois or texto_principal(400))
# Logo abaixo do titulo: o elemento seguinte ao bloco do cabecalho do cartao, antes das contas.
logo_abaixo = js("(() => { const li = Array.from(document.querySelectorAll('main li')).find(x => x.innerText.includes('pediu em') && x.innerText.includes('Turno Juros Ltda')); const p = li && li.children[1]; return p ? p.innerText.replace(/\\u00a0/g, ' ') : ''; })()") or ""
confere("a frase fica logo abaixo do título", logo_abaixo == frase, logo_abaixo)
controle = cartao_de("Turno Controle Ltda")
confere("controle: o pedido sem atraso novo não mostra a frase", controle.startswith("R$ 67,20") and "Hoje este pagamento" not in controle, controle)
dialogo = aprovar("Turno Controle Ltda")
confere("controle: a confirmação mostra R$ 67,20", "R$ 67,20" in dialogo, dialogo)
confere("controle: aprova no mesmo dia", clicar("Aprovar e pagar") and aviso_passageiro("Pagamento aprovado e feito.", 40))
ir(APROVACOES)
esperar(lambda: cartao_de("Turno Juros Ltda"), 40)
dialogo = aprovar("Turno Juros Ltda")
confere("a confirmação 'Aprovar e pagar' mostra o valor de hoje", "R$ 113,00" in dialogo and "R$ 112,00" not in dialogo, dialogo)
confere("aprova o pedido do dia anterior", clicar("Aprovar e pagar"))
confere("o aviso diz que saíram R$ 113,00", aviso_passageiro("Saíram R$ 113,00", 40), texto_principal(300))
ir(APROVACOES + "?status=decididos")
decidido = esperar(lambda: cartao_de("Turno Juros Ltda"), 40) or ""
confere("o pedido está Aprovado, sem PEDIDO_DESATUALIZADO", "Aprovado por" in decidido, decidido)
abertas = ids_das_contas()
ir(PAGAR)
esperar(lambda: tem("Turno Atraso"), 40)
confere("a Turno Juros sai do A pagar sem resto", tem("Turno Atraso") and "Turno Juros" not in abertas and "Turno Controle" not in abertas and not js("!!document.querySelector('input[aria-label=\"Marcar Turno Juros\"]')"), [abertas, texto_principal(600)])

resp = api("PATCH", "/api/v1/emporio/settings/approval", {"payment_approval_limit": None})
confere("o teto volta a ficar desligado", resp["status"] == 200, [resp["status"], resp.get("body")])

# --- 6. Loja sem Caixa -----------------------------------------------------------
passo("6. Loja sem Caixa: um Vendedor abre e outro Vendedor encerra")
entrar("vendedor2")
ir("/emporio/caixa")
confere("o Vendedor da Loja 2 vê o cartão da loja", LOJA2 in texto_principal(2000) or bool(cartao_texto(LOJA2)), texto_principal(300))
abrir_painel(lambda: clicar_no_cartao(LOJA2, "Abrir"), "abrir o caixa da Loja 2")
confere("preenche o troco contado", preenchido("Troco contado (R$)", "100"))
enviar_painel()
confere("o painel fecha", esperar(lambda: not painel_aberto(), 60))
confere("o caixa da Loja 2 mostra Aberto por Turno Vendedor Loja 2", esperar(lambda: "Aberto por Turno Vendedor Loja 2" in cartao_texto(LOJA2), 30), cartao_texto(LOJA2)[:200])
entrar("vendedor1")
ir("/emporio/caixa")
confere("o outro Vendedor vê o caixa aberto por quem abriu", esperar(lambda: "Aberto por Turno Vendedor Loja 2" in cartao_texto(LOJA2), 30), cartao_texto(LOJA2)[:200])
abrir_painel(lambda: clicar_no_cartao(LOJA2, "Encerrar"), "encerrar o turno de outro Vendedor")
confere("preenche o valor contado", preenchido("Valor contado (R$)", "100"))
confere("preenche o malote de R$ 0", preenchido("Malote (R$)", "0"))
enviar_painel()
confere("a Loja 2 não tem Caixa: o encerramento é aceito", esperar(lambda: len(hrefs_do_painel()) == 2, 60), texto_principal(300))
clicar("Concluir")
confere("o painel fecha", esperar(lambda: not painel_aberto(), 60))
confere("o caixa da Loja 2 volta a Fechado", esperar(lambda: "Fechado" in cartao_texto(LOJA2), 30), cartao_texto(LOJA2)[:200])
ir("/emporio/caixa")
confere("na Loja 1 (com Caixa) o Vendedor abre o caixa, mas não vê a conta do gerente", "Aguardando o gerente" not in texto_principal(20000))

# --- 7. Celular ------------------------------------------------------------------
passo("7. Celular (390 px): a tela do Caixa sem rolagem horizontal")
entrar("caixa")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
ir("/emporio/caixa")
confere("a tela abre no celular", caminho() == "/emporio/caixa" and tem("Caixas de cada loja"), caminho())
confere("sem rolagem horizontal", sem_rolagem_horizontal(), js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth"))
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Abrir"), "abrir o caixa no celular")
confere("com o painel aberto, sem rolagem horizontal", sem_rolagem_horizontal(), js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth"))
cdp("Emulation.clearDeviceMetricsOverride")

fim()
