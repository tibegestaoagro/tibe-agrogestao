# Validacao viva da Onda C do Meu Emporio (vendedor com comissao, inscricao estadual no impresso):
# Q490 a Q494. O credito do franqueado voltou a ser cobrado do cliente na Onda D (Q504).
#
#   1. Vendedores: cadastro pela tela (cm-Joana, 2,5%), recusa de comissao acima de 100 embaixo do campo
#   2. Vender: R$ 200,00 com a Joana, a venda mostra a comissao de R$ 5,00
#   3. Extrato da Joana: comissao 5,00; pagar 5,00 pela gaveta (saldo 0,00); cancelar o pagamento (saldo 5,00)
#   4. Vender: escolher franqueado limpa o vendedor (e o inverso); credito 100,00 com itens 85,00 mostra
#      total a pagar 185,00 e fecha com 185,00 (o credito soma ao total do cliente)
#   5. Orcamento de cliente com inscricao estadual: o papel mostra "IE"
#   6. O Caixa fecha venda sem vendedor
#   7. Q670 e Q672: Caixa e Vendedor leem a venda sem a comissao; o Vendedor nao ve comissao nem saldo na tela
#      Vendedores; o Administrativo edita o telefone e o percentual fica; o dono continua vendo tudo
#
# cenario: scripts/_cenario-emporio-comissao.ts
# sessao: owner owner@example.com
# sessao: caixa cm-caixa@teste.local
# sessao: vendedor cm-vendedor@teste.local
# sessao: admin cm-admin@teste.local

import re

LOJA = "cm-Loja"
RACAO = "cm-Ração"
SAL = "cm-Sal"
VENDEDOR = "cm-Joana"
FRANQUEADO = "cm-Zeca"
IE = "123456789"


def caminho():
    return js("location.pathname") or ""


def tem(texto, n=80000):
    pagina = js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ").replace(/\\u00a0/g, ' ')") or ""
    return texto.lower() in pagina.lower()


def texto_da_pagina():
    return js("(document.body.innerText || '').replace(/\\u00a0/g, ' ')") or ""


def texto_do_main():
    return js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.replace(/\\u00a0/g, ' ')") or ""


def texto_do_painel():
    return js("((document.querySelector('[role=dialog]') || { innerText: '' }).innerText).replace(/\\s+/g, ' ').replace(/\\u00a0/g, ' ')") or ""


def preencher_aria(aria, valor):
    return js("(() => { const el = document.querySelector('input[aria-label=' + " + repr("'" + aria + "'") + " + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def clicar_resultado(nome):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.includes(" + repr(nome) + ") && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()"))


def enviar_botao(texto):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.includes(" + repr(texto) + ")); if (!b) return false; b.click(); return true; })()"))


def href_do_link(rotulo):
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); return a ? a.getAttribute('href') : ''; })()") or ""


def texto_do_campo(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document.querySelector('main'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? (el.value !== undefined && el.tagName === 'INPUT' ? el.value : el.innerText.replace(/\\u00a0/g, ' ')) : 'SEM CAMPO'; })()") or ""


def escolher_prefixo(rotulo, prefixo):
    """Como `escolher`, mas a opcao e achada pelo comeco do texto (a gaveta traz o saldo no fim)."""
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    aberto = _abrir_select(gatilho)
    if aberto != "ABERTO":
        return aberto
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim().startsWith(" + repr(prefixo) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def foco_no_campo(rotulo):
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return !!el && document.activeElement === el; })()"))


def linha_da_tabela(trecho):
    return js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.includes(" + repr(trecho) + ")); return r ? Array.from(r.children).map(c => c.innerText.replace(/\\u00a0/g, ' ').replace(/\\n/g, ' ').trim()).join(' | ') : ''; })()") or ""


def abrir_balcao(modo_orcamento=False):
    ir("/emporio/vender")
    confere("o balcão abre", caminho() == "/emporio/vender" and tem("Fechar a venda"), caminho())
    confere("escolhe " + LOJA, escolher("Loja", LOJA) is True)
    if modo_orcamento:
        confere("troca para o modo Orçamento", clicar("Orçamento"))
        time.sleep(1)
        confere("o balcão mostra Salvar orçamento", esperar(lambda: tem("Total do orçamento"), 10) and "Salvar orçamento" in texto_do_main())


def adicionar(produto, busca, quantidade, n):
    confere("busca " + produto, preencher_aria("Buscar produto", busca) != "SEM CAMPO")
    confere("adiciona " + produto, esperar(lambda: clicar_resultado(produto), 15))
    confere("a quantidade do item " + str(n) + " é " + quantidade, preencher_aria("Quantidade do item " + str(n), quantidade) != "SEM CAMPO")


def pagar_dinheiro(valor):
    confere("adiciona o pagamento em dinheiro", clicar("+ Dinheiro"))
    time.sleep(1)
    confere("o valor em dinheiro é " + valor, preencher_aria("Valor em Dinheiro (R$)", valor) != "SEM CAMPO")
    time.sleep(0.5)


def fechar_venda():
    confere("fecha a venda", enviar_botao("Fechar a venda"))
    ok = esperar(lambda: tem("Venda registrada"), 60)
    confere("a venda sai", bool(ok), texto_principal(400))
    return texto_do_main()


def id_da_venda():
    href = href_do_link("Ver a venda")
    return href.split("/emporio/vendas/")[1] if "/emporio/vendas/" in href else ""


def vendedor_pela_api():
    v = [x for x in api("GET", "/api/v1/emporio/sellers")["body"]["data"] if x.get("name") == VENDEDOR]
    return v[0] if v else {}


def saldo_do_vendedor():
    return api("GET", "/api/v1/emporio/sellers/" + vendedor_pela_api()["id"])["body"]["data"].get("balance")


def sem_vendedor_escolhido():
    """O campo Vendedor (opcional) esta em 'Sem vendedor' (Select do Dono)."""
    t = texto_do_campo("Vendedor (opcional)")
    return VENDEDOR not in t


entrar("owner")
ir("/emporio")
time.sleep(3)
esperar(lambda: api("GET", "/api/v1/emporio/products?q=cm-")["status"] == 200, 90)
confere("o cenário existe (cm-Ração e cm-Sal)", len([p for p in api("GET", "/api/v1/emporio/products?q=cm-")["body"]["data"] if p.get("name") in (RACAO, SAL)]) == 2)

# --- 1. Vendedores -------------------------------------------------------------------------
passo("1. Vendedores: menu, cadastro, recusa da comissão acima de 100")
abrir_subgrupos()
confere("o menu do Empório tem Vendedores", "/emporio/vendedores" in menu(), [h for h in menu() if h.startswith("/emporio")])
ir("/emporio/vendedores")
confere("a tela abre", caminho() == "/emporio/vendedores" and tem("Vendedores"), texto_principal(200))
hidratou = esperar(lambda: js("document.readyState === 'complete' && Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim() === 'Novo vendedor' && Object.keys(b).some(k => k.startsWith('__reactProps')))"), 90)
confere("a tela hidratou", bool(hidratou))
confere("abre Novo vendedor", bool(esperar(lambda: clicar("Novo vendedor"), 30)))
time.sleep(1.5)
confere("painel abriu", painel_aberto())
confere("preenche o nome", preencher("Nome", VENDEDOR) not in ("SEM ROTULO", "SEM CAMPO"))
confere("preenche a comissão 150 (acima do limite)", preencher("Comissão (%)", "150") not in ("SEM ROTULO", "SEM CAMPO"))
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Comissão (%)"), 20)
confere("a recusa aparece embaixo de Comissão (%)", recusa == "A comissão deve ficar entre 0 e 100.", recusa)
confere("o foco foi para a Comissão", foco_no_campo("Comissão (%)"))
confere("o painel continua aberto", painel_aberto())
confere("preenche a comissão 2,5", preencher("Comissão (%)", "2,5") not in ("SEM ROTULO", "SEM CAMPO"))
enviar_painel()
confere("o painel fechou", esperar(lambda: not painel_aberto(), 60))
linha = esperar(lambda: linha_da_tabela(VENDEDOR), 30)
print("   linha: " + str(linha))
confere("a lista tem o vendedor com 2,5%", bool(linha) and "2,5" in linha, linha)
V = vendedor_pela_api()
confere("o vendedor está na API com 2,5 e saldo 0", V.get("commission_pct") == 2.5 and V.get("balance") == 0, [V.get("commission_pct"), V.get("balance")])
VID = V.get("id", "")

# --- 2. Vender com o vendedor --------------------------------------------------------------
passo("2. Vender R$ 200,00 com a " + VENDEDOR)
abrir_balcao()
adicionar(RACAO, "cm-Ra", "1", 1)
confere("escolhe Consumidor final", escolher_cliente("Consumidor final") is True)
confere("escolhe o vendedor " + VENDEDOR, escolher("Vendedor (opcional)", VENDEDOR) is True)
confere("o campo mostra " + VENDEDOR, VENDEDOR in texto_do_campo("Vendedor (opcional)"), texto_do_campo("Vendedor (opcional)"))
pagar_dinheiro("200")
resumo = fechar_venda()
confere("o resumo mostra R$ 200,00 e o vendedor", "Venda registrada: R$ 200,00" in resumo and "vendedor " + VENDEDOR in resumo, resumo[:300])
VENDA1 = id_da_venda()
confere("o resumo tem o link da venda", VENDA1 != "", VENDA1)
ir("/emporio/vendas/" + VENDA1)
pagina = texto_do_main()
confere("a venda mostra o vendedor e a comissão de R$ 5,00", "Vendedor: " + VENDEDOR in pagina and "R$ 5,00" in pagina and "2,5" in pagina, pagina[:700])
vd = api("GET", "/api/v1/emporio/sales/" + VENDA1)["body"]["data"]
confere("a API: net 200, comissão 5", vd.get("net_amount") == 200 and vd.get("seller_commission") == 5, [vd.get("net_amount"), vd.get("seller_commission")])
ir("/emporio/imprimir/venda/" + VENDA1 + "?formato=a4")
papel = texto_da_pagina()
confere("o papel da venda do consumidor final NÃO tem IE", re.search(r"\bIE \d", papel) is None and "sem valor fiscal" in papel.lower(), papel[:400])

# --- 3. Extrato, pagar e cancelar ----------------------------------------------------------
passo("3. Extrato da " + VENDEDOR + ": comissão 5,00, pagar pela gaveta, cancelar")
ir("/emporio/vendedores/" + VID)
pagina = texto_do_main()
print("   ficha: " + pagina.replace("\n", " | ")[:700])
confere("a ficha mostra Comissão a pagar R$ 5,00", "Comissão a pagar ao vendedor" in pagina and "R$ 5,00" in pagina, pagina[:400])
confere("o extrato mostra a Comissão da venda", "Comissão" in pagina and bool(re.search(r"Venda \d+", pagina)), pagina[:900])
confere("a API: saldo 5", saldo_do_vendedor() == 5, saldo_do_vendedor())
confere("abre Pagar comissão", bool(esperar(lambda: clicar("Pagar comissão"), 30)))
time.sleep(1.5)
confere("painel abriu", painel_aberto())
confere("o painel diz a comissão a pagar agora: R$ 5,00", "Comissão a pagar agora: R$ 5,00" in texto_do_painel(), texto_do_painel()[:300])
confere("preenche o valor 5", preencher("Valor", "5") not in ("SEM ROTULO", "SEM CAMPO"))
confere("escolhe a gaveta da " + LOJA, escolher_prefixo("De onde sai o dinheiro", "Gaveta: " + LOJA) is True)
enviar_painel()
confere("o painel fechou", esperar(lambda: not painel_aberto(), 60), texto_do_painel()[:300] + " " + erro_do_campo("Valor"))
confere("o saldo na ficha passa a R$ 0,00", esperar(lambda: re.search(r"Comissão a pagar ao vendedor\s*\n?\s*R\$ 0,00", texto_do_main()) is not None, 30), texto_do_main()[:300])
pagina = texto_do_main()
print("   ficha: " + pagina.replace("\n", " | ")[:900])
confere("o extrato mostra o pagamento pela gaveta da loja de - R$ 5,00", "Pagamento" in pagina and ("Gaveta: " + LOJA) in pagina and "- R$ 5,00" in pagina, pagina[:900])
confere("a API: saldo 0", saldo_do_vendedor() == 0, saldo_do_vendedor())
confere("abre Cancelar no pagamento", bool(esperar(lambda: clicar("Cancelar"), 30)))
time.sleep(1.5)
confere("painel de cancelar abriu", painel_aberto() and "Cancelar pagamento" in texto_do_painel(), texto_do_painel()[:200])
confere("preenche o motivo", preencher("Motivo", "teste do roteiro da comissão") not in ("SEM ROTULO", "SEM CAMPO"))
enviar_painel()
confere("o painel fechou", esperar(lambda: not painel_aberto(), 60), texto_do_painel()[:300])
confere("o saldo na ficha volta a R$ 5,00", esperar(lambda: re.search(r"Comissão a pagar ao vendedor\s*\n?\s*R\$ 5,00", texto_do_main()) is not None, 30), texto_do_main()[:300])
pagina = texto_do_main()
confere("o extrato mostra Pagamento cancelado", "Pagamento cancelado" in pagina, pagina[:900])
confere("a API: saldo 5", saldo_do_vendedor() == 5, saldo_do_vendedor())

# --- 4. Franqueado: limpa o vendedor, credito somado ao total -----------------------------------
passo("4. Vender: franqueado limpa o vendedor (e o inverso), crédito somado ao total")
abrir_balcao()
adicionar(SAL, "cm-Sal", "1", 1)
confere("escolhe Consumidor final", escolher_cliente("Consumidor final") is True)
confere("escolhe o vendedor " + VENDEDOR, escolher("Vendedor (opcional)", VENDEDOR) is True)
confere("o vendedor está escolhido", VENDEDOR in texto_do_campo("Vendedor (opcional)"), texto_do_campo("Vendedor (opcional)"))
confere("escolhe o franqueado " + FRANQUEADO, escolher("Franqueado (opcional)", FRANQUEADO) is True)
time.sleep(0.5)
confere("escolher o franqueado LIMPOU o vendedor", sem_vendedor_escolhido(), texto_do_campo("Vendedor (opcional)"))
confere("o franqueado continua escolhido", FRANQUEADO in texto_do_campo("Franqueado (opcional)"), texto_do_campo("Franqueado (opcional)"))
confere("escolhe o vendedor de novo", escolher("Vendedor (opcional)", VENDEDOR) is True)
time.sleep(0.5)
confere("escolher o vendedor LIMPOU o franqueado", FRANQUEADO not in texto_do_campo("Franqueado (opcional)"), texto_do_campo("Franqueado (opcional)"))
confere("o vendedor está escolhido", VENDEDOR in texto_do_campo("Vendedor (opcional)"), texto_do_campo("Vendedor (opcional)"))
confere("escolhe o franqueado de novo", escolher("Franqueado (opcional)", FRANQUEADO) is True)
confere("digita o crédito 100", preencher("Crédito do franqueado (R$)", "100") not in ("SEM ROTULO", "SEM CAMPO"))
time.sleep(0.5)
principal = re.sub(r"\s+", " ", texto_do_main())
print("   rodapé: " + principal[-500:])
confere("o total a pagar é R$ 185,00 (o crédito soma, Q504)", "Total a pagar R$ 185,00" in principal, principal[-500:])
confere("a tela mostra o crédito de R$ 100,00 fora do faturamento", "Crédito do franqueado R$ 100,00 (fora do faturamento)" in principal, principal[-500:])
pagar_dinheiro("185")
principal = re.sub(r"\s+", " ", texto_do_main())
confere("com R$ 185,00 pagos, mostra Pagamento fechado.", "Pagamento fechado." in principal and "Falta R$" not in principal, principal[-500:])
resumo = fechar_venda()
confere("o resumo mostra a venda de R$ 85,00 e o crédito de R$ 100,00", "Venda registrada: R$ 85,00" in resumo and "crédito do franqueado R$ 100,00" in resumo, resumo[:300])
VENDA2 = id_da_venda()
v2 = api("GET", "/api/v1/emporio/sales/" + VENDA2)["body"]["data"] if VENDA2 else {}
confere("a API: net 85, total 185, crédito 100, cobrado do cliente, sem vendedor", v2.get("net_amount") == 85 and v2.get("total_amount") == 185 and v2.get("franchisee_credit") == 100 and v2.get("franchisee_credit_charged") is True and not v2.get("seller_id"), [v2.get("net_amount"), v2.get("total_amount"), v2.get("franchisee_credit"), v2.get("franchisee_credit_charged"), v2.get("seller_id")])
confere("o saldo da Joana continua 5 (a venda de franqueado não rende comissão)", saldo_do_vendedor() == 5, saldo_do_vendedor())

# --- 5. Inscricao estadual no impresso -------------------------------------------------------
passo("5. Orçamento de cliente com inscrição estadual: o papel mostra IE")
SUFIXO = str(int(time.time()))
CLIENTE = "cm-Cliente IE " + SUFIXO
r = api("POST", "/api/v1/emporio/customers", {"person_kind": "pf", "name": CLIENTE, "phone": "3833334444", "state_registration": IE})
CID = ((r["body"] or {}).get("data") or {}).get("id") or ""
confere("o cliente com IE foi criado pela API", CID != "", r)
abrir_balcao(modo_orcamento=True)
adicionar(SAL, "cm-Sal", "1", 1)
confere("escolhe o cliente " + CLIENTE, escolher_cliente(CLIENTE) is True)
confere("clica em Salvar orçamento", enviar_botao("Salvar orçamento"))
confere("o orçamento é salvo", esperar(lambda: tem("salvo, válido até"), 60), texto_principal(300))
href_a4 = href_do_link("Imprimir A4")
href_cupom = href_do_link("Imprimir cupom")
confere("o resumo tem os links de impressão", href_a4.startswith("/emporio/imprimir/orcamento/") and href_cupom.endswith("formato=cupom"), href_a4 + " " + href_cupom)
for href, nome in ((href_a4, "A4"), (href_cupom, "cupom")):
    ir(href)
    papel = texto_da_pagina()
    print("   orçamento " + nome + ": " + papel.replace("\n", " | ").replace("\t", " ")[:600])
    confere("orçamento " + nome + ": abre o papel", "ORÇAMENTO" in papel, caminho())
    confere("orçamento " + nome + ": mostra IE " + IE, ("IE " + IE) in papel, papel[:500])

# --- 6. O Caixa fecha venda sem vendedor ----------------------------------------------------
passo("6. O Caixa fecha venda sem vendedor")
entrar("caixa")
ir("/emporio/vender")
confere("o balcão abre para o Caixa", caminho() == "/emporio/vender" and tem("Fechar a venda"), caminho())
if js("!!Array.from(document.querySelectorAll('main label')).find(x => x.innerText.replace('*','').trim() === 'Loja')"):
    confere("escolhe " + LOJA, escolher("Loja", LOJA) is True)
confere("o campo Vendedor (opcional) existe para o Caixa", bool(js("!!document.querySelector('[role=radiogroup][aria-label=\"Vendedor\"]')")), texto_principal(300))
adicionar(SAL, "cm-Sal", "1", 1)
confere("escolhe Consumidor final", escolher_cliente("Consumidor final") is True)
pagar_dinheiro("85")
resumo = fechar_venda()
confere("a venda do Caixa sai sem vendedor", "Venda registrada: R$ 85,00" in resumo and "vendedor " not in resumo, resumo[:300])
VENDA3 = id_da_venda()
entrar("owner")
v3 = api("GET", "/api/v1/emporio/sales/" + VENDA3)["body"]["data"] if VENDA3 else {}
confere("a API: a venda do Caixa não tem vendedor", VENDA3 != "" and not v3.get("seller_id") and v3.get("seller_commission") in (0, None), [v3.get("seller_id"), v3.get("seller_commission")])
confere("o saldo da Joana continua 5", saldo_do_vendedor() == 5, saldo_do_vendedor())


# --- 7. Quem nao e da gerencia nao le comissao (Q670, Q672) ----------------------------------
def paragrafo_do_vendedor():
    return js("(() => { const p = Array.from(document.querySelectorAll('main p')).find(x => x.innerText.startsWith('Vendedor:')); return p ? p.innerText.replace(/\\u00a0/g, ' ') : ''; })()") or ""


def colunas():
    return js("Array.from(document.querySelectorAll('main thead th')).map(t => t.textContent.trim())") or []


def abrir_edicao():
    ok = bool(esperar(lambda: clicar("Editar") and painel_aberto(), 30))
    time.sleep(1)
    return ok


def rotulos_do_painel():
    return js("Array.from((document.querySelector('[role=dialog]') || document.createElement('div')).querySelectorAll('label')).map(l => l.innerText.replace('*','').trim())") or []


passo("7a. Caixa e Vendedor abrem a venda: o nome do vendedor, sem a comissão")
for quem in ("caixa", "vendedor"):
    entrar(quem)
    ir("/emporio/vendas/" + VENDA1)
    linha = esperar(paragrafo_do_vendedor, 30) or ""
    print("   " + quem + ": " + linha)
    confere(quem + ": a venda diz Vendedor: " + VENDEDOR, linha.startswith("Vendedor: " + VENDEDOR), [caminho(), linha or texto_principal(200)])
    confere(quem + ": a linha do vendedor não tem 'comissão de' nem R$ 5,00", bool(linha) and "comissão de" not in linha and "R$ 5,00" not in linha, linha)
    vq = api("GET", "/api/v1/emporio/sales/" + VENDA1)["body"]["data"]
    confere(quem + ": a API não entrega a comissão", vq.get("seller_name") == VENDEDOR and vq.get("seller_commission") is None and vq.get("seller_commission_pct") is None, [vq.get("seller_commission_pct"), vq.get("seller_commission")])

passo("7b. O Vendedor abre Vendedores: sem comissão, saldo nem extrato")
ir("/emporio/vendedores")
confere("vendedor: a tela Vendedores abre com a " + VENDEDOR, bool(esperar(lambda: linha_da_tabela(VENDEDOR), 30)), [caminho(), texto_principal(200)])
cols = colunas()
confere("vendedor: a lista não tem as colunas Comissão e Comissão a pagar", "Nome" in cols and not any("comissão" in c.lower() or "saldo" in c.lower() for c in cols), cols)
confere("vendedor: a linha não mostra 2,5%", "2,5%" not in linha_da_tabela(VENDEDOR), linha_da_tabela(VENDEDOR))
confere("vendedor: a ajuda é só 'Quem vende com a loja.'", tem_com_ajuda("Quem vende com a loja.") and not tem_com_ajuda("comissão sobre o que vendeu"))
ir("/emporio/vendedores/" + VID)
ficha = texto_do_main()
print("   ficha do vendedor: " + ficha.replace("\n", " | ")[:500])
confere("vendedor: a ficha abre", VENDEDOR in ficha and "CPF/CNPJ" in ficha, ficha[:300])
confere("vendedor: a ficha não tem saldo, extrato nem comissão", "Extrato" not in ficha and "Comissão" not in ficha and "R$" not in ficha, ficha[:600])
confere("vendedor: a ficha não oferece Pagar comissão", "Pagar comissão" not in ficha, ficha[:300])
confere("vendedor: abre Editar", abrir_edicao(), ficha[:300])
rotulos = rotulos_do_painel()
confere("vendedor: o formulário não tem o campo Comissão (%)", "Telefone" in rotulos and "Comissão (%)" not in rotulos, rotulos)

passo("7c. O Administrativo edita o telefone: o percentual fica como estava")
entrar("admin")
ir("/emporio/vendedores/" + VID)
confere("admin: a ficha não mostra comissão", "CPF/CNPJ" in texto_do_main() and "Comissão" not in texto_do_main(), texto_do_main()[:400])
confere("admin: abre Editar", abrir_edicao(), texto_do_main()[:300])
rotulos = rotulos_do_painel()
confere("admin: o formulário não tem o campo Comissão (%)", "Telefone" in rotulos and "Comissão (%)" not in rotulos, rotulos)
js("(() => { window.__pedidos = []; const original = window.fetch; window.fetch = (u, o) => { if (o && o.method === 'PATCH') window.__pedidos.push(String(o.body)); return original(u, o); }; })()")
confere("admin: preenche o telefone", preencher("Telefone", "38988887777") not in ("SEM ROTULO", "SEM CAMPO"))
enviar_painel()
confere("admin: salva sem recusa (o painel fecha)", esperar(lambda: not painel_aberto(), 60), texto_do_painel()[:300])
pedidos = js("window.__pedidos") or []
confere("admin: o pedido de salvar saiu sem commission_pct", len(pedidos) == 1 and '"phone"' in pedidos[0] and "commission_pct" not in pedidos[0], pedidos)

passo("7d. O dono continua vendo tudo, e o percentual não mudou")
entrar("owner")
ir("/emporio/vendedores")
esperar(lambda: linha_da_tabela(VENDEDOR), 30)
V = vendedor_pela_api()
confere("a API (dono): o telefone mudou e a comissão continua 2,5", V.get("commission_pct") == 2.5 and "88887777" in re.sub(r"\D", "", V.get("phone") or ""), [V.get("phone"), V.get("commission_pct")])
cols = colunas()
confere("dono: a lista tem as colunas Comissão e Comissão a pagar", "Comissão" in cols and "Comissão a pagar" in cols, cols)
ir("/emporio/vendedores/" + VID)
ficha = texto_do_main()
confere("dono: a ficha tem saldo e extrato", "Comissão a pagar ao vendedor" in ficha and "Extrato" in ficha, ficha[:400])
confere("dono: abre Editar", abrir_edicao(), ficha[:300])
confere("dono: o formulário tem Comissão (%) com 2,5", "Comissão (%)" in rotulos_do_painel() and texto_do_campo("Comissão (%)") in ("2,5", "2,50"), [rotulos_do_painel(), texto_do_campo("Comissão (%)")])

fim()
