# Validacao viva da entrega 1 das taxas de cartao do Meu Empório (Modulo 39):
# adquirente e bandeira. `2026-11-09-emporio-taxas-de-cartao-design.md` (no histórico do git)
# (Q250 a Q258). Desde a Onda 5a o balcao vende pela FORMA de pagamento ("Crt Elo" e "Crt Visa"):
# bandeira e adquirente saíram da tela do Vender, e a tabela de taxas virou "Taxas antigas (só consulta)".
# Os numeros abaixo valem, a venda guarda a adquirente da forma (Stone Crt).
#
# Os numeros, conferidos na tela e pela API:
#   o Caixa nao tem mais o bloco de taxas: so a linha com o link para Configurações
#   balcao com uma adquirente (Stone Crt): sem bandeira o "Fechar a venda" fica
#     desabilitado; 3x no Elo de R$ 100,00 com 4,5%: líquido R$ 95,50
#   3x no Visa/Master de R$ 300,00 com 3,5%: taxa de R$ 10,50
#   o detalhe, o recibo e o "Cartões a receber" mostram bandeira e adquirente
#   Configurações: criar adquirente, criar taxa (Cielo Crt, Hipercard, débito),
#     a sobreposicao e recusada no campo "Vale a partir de", nova vigência encerra
#     a antiga na véspera, "em uso" nas linhas da Stone Crt, arquivar a Rede Crt
#   balcao com duas adquirentes: aparece o seletor; sem taxa para Amex no parcelado
#
# cenario: scripts/_cenario-emporio-cartoes.ts
# sessao: owner owner@example.com


def tem(texto, n=40000):
    # O dinheiro sai com espaco nao separavel entre "R$" e o valor.
    return texto in (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ").replace(/\\u00a0/g, ' ')") or "")


def texto_da_pagina():
    return js("(document.body.innerText || '').replace(/\\u00a0/g, ' ')") or ""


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


def fechar_desabilitado():
    return js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.trim() === 'Fechar a venda'); return b ? b.disabled : null; })()")


def resumo():
    return (js("(() => { const s = document.querySelector('[role=status]'); return s ? s.innerText.replace(/\\s+/g, ' ').replace(/\\u00a0/g, ' ') : ''; })()") or "")


def clicar_no_bloco(texto_do_bloco, rotulo):
    """Clica no botao `rotulo` dentro do menor bloco que contem `texto_do_bloco`."""
    return bool(js("(() => { const cands = Array.from(document.querySelectorAll('main *')).filter(el => el.innerText && el.innerText.includes(" + repr(texto_do_bloco) + ") && Array.from(el.querySelectorAll('button')).some(b => b.innerText.trim() === " + repr(rotulo) + ")); cands.sort((a, b) => a.innerText.length - b.innerText.length); const c = cands[0]; if (!c) return false; Array.from(c.querySelectorAll('button')).find(b => b.innerText.trim() === " + repr(rotulo) + ").click(); return true; })()"))


def vendas_da_loja(loja_id):
    return api("GET", "/api/v1/emporio/sales?establishment_id=" + loja_id)["body"]["data"]


def taxas(loja_id):
    return api("GET", "/api/v1/emporio/card-fee-rates?establishment_id=" + loja_id + "&incluir_encerradas=1")["body"]["data"]


def abrir_balcao_com_racao(qtd):
    ir("/emporio/vender")
    ok = escolher("Loja", "Crt Loja") is True and buscar_e_adicionar("Crt Ração")
    por_aria("Quantidade do item 1", str(qtd))
    time.sleep(0.5)
    return ok


def vender_parcelado(qtd, forma, parcelas):
    """Venda de `qtd` kg (R$ 20,00 o kg) no parcelado pela forma `forma`, ate fechar. Devolve o id da venda nova."""
    antes = {v["id"] for v in vendas_da_loja(loja["id"])}
    abrir_balcao_com_racao(qtd)
    clicar("+ " + forma)
    time.sleep(0.8)
    escolher_por_id("parcelas-", str(parcelas) + "x")
    time.sleep(0.8)
    escolher_cliente("Consumidor final")
    fechar_venda()
    esperar(lambda: "Parcelado" in resumo(), 90)
    novas = [v["id"] for v in vendas_da_loja(loja["id"]) if v["id"] not in antes]
    return novas[0] if len(novas) == 1 else None


passo("0. O cenário: a Stone Crt com quatro taxas, a Rede Crt sem nenhuma")
entrar("owner")
ir("/emporio")
loja = [l for l in api("GET", "/api/v1/emporio/establishments")["body"]["data"] if l["name"] == "Crt Loja"][0]
confere("quatro taxas da loja", len(taxas(loja["id"])) == 4, len(taxas(loja["id"])))
# A primeira visita a uma rota compila no next dev e pode recarregar a pagina no meio do
# passo (a venda sumia da tela). Compila as rotas do roteiro antes, por fetch.
for rota in ["/emporio/vender", "/emporio/caixa", "/emporio/configuracoes", "/emporio/financeiro/receber", "/emporio/vendas/x", "/emporio/imprimir/venda/x"]:
    js("fetch(" + repr(rota) + ").then(r => r.status)")
time.sleep(2)

passo("1. O Caixa não tem mais o bloco de taxas")
ir("/emporio/caixa?aba=receber")
confere("o Caixa abre", tem("A receber do cartão"))
confere("sem a seção 'Taxas de cartão'", not tem("Taxas de cartão"))
confere("sem o botão 'Nova taxa'", not clicar("Nova taxa"))
confere("o aviso das taxas em Configurações não aparece mais no Caixa (a Onda 6 o tirou)", not tem("As taxas de cartão agora ficam em Configurações"))
confere("e nenhum link do Caixa leva a #cartoes", js("Array.from(document.querySelectorAll('main a')).some(a => (a.getAttribute('href') || '').includes('/emporio/configuracoes#cartoes'))") is False)

passo("1b. Balcão sem loja escolhida: o aviso no lugar das formas de cartão (16/12, Agromax)")
# O owner do seed tem várias lojas, então o Vender abre com a Loja em branco e a tela não busca as formas.
ir("/emporio/vender")
esperar(lambda: tem("Pagamento"), 30)
botoes_sem_loja = js("Array.from(document.querySelectorAll('main button')).map(b => b.innerText.trim()).filter(t => t.startsWith('+ '))") or []
confere("sem loja: só os botões fixos", botoes_sem_loja == ["+ Dinheiro", "+ PIX", "+ Cheque", "+ Boleto", "+ Fiado"], botoes_sem_loja)
confere("sem loja: o aviso de escolher a loja", tem("Escolha a loja para ver as formas de cartão."), texto_principal(900))
confere("escolhe a Crt Loja", escolher("Loja", "Crt Loja") is True)
confere("com a loja: as formas de cartão aparecem", esperar(lambda: tem("+ Crt Elo") and tem("+ Crt Visa"), 20), texto_principal(900))
confere("com a loja: o aviso some", not tem("Escolha a loja para ver as formas de cartão."))
# A falha da busca, forçada na página: antes desta correção os botões sumiam sem aviso nenhum.
ir("/emporio/vender")
esperar(lambda: tem("Pagamento"), 30)
js("window.__fetchOriginal = window.fetch; window.fetch = (u, o) => String(u).includes('/payment-methods') ? Promise.resolve(new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'x' } }), { status: 500, headers: { 'Content-Type': 'application/json' } })) : window.__fetchOriginal(u, o)")
confere("escolhe a Crt Loja com a busca das formas falhando", escolher("Loja", "Crt Loja") is True)
confere("a falha aparece na tela", esperar(lambda: tem("Não foi possível carregar as formas de cartão desta loja."), 20), texto_principal(900))
confere("e não o aviso de cadastrar formas", not tem("Cadastre as formas de pagamento em Configurações."))
js("window.fetch = window.__fetchOriginal")

passo("2. Balcão: as formas da loja, sem bandeira nem adquirente, e só as parcelas que têm taxa")
abrir_balcao_com_racao(5)
botoes = js("Array.from(document.querySelectorAll('main button')).map(b => b.innerText.trim()).filter(t => t.startsWith('+ '))") or []
# A conta de dev tem formas de outros cenários que valem em todas as lojas: a ordem confere as fixas e as do cenário.
fixos_e_do_cenario = [b for b in botoes if b in ("+ Dinheiro", "+ PIX", "+ Cheque", "+ Boleto", "+ Fiado") or b.startswith("+ Crt ")]
confere("os botões: Dinheiro, PIX, Crt Elo, Crt Visa, Cheque, Boleto, Fiado", fixos_e_do_cenario == ["+ Dinheiro", "+ PIX", "+ Crt Elo", "+ Crt Visa", "+ Cheque", "+ Boleto", "+ Fiado"], botoes)
confere("sem os botões antigos de Débito, Crédito nem Parcelado", not any(b in ("+ Débito", "+ Crédito", "+ Parcelado") for b in botoes), botoes)
clicar("+ Crt Elo")
time.sleep(1)
confere("sem seletor de adquirente nem bandeiras na tela", not tem("Adquirente") and not tem("Visa/Master") and not tem("Escolha a bandeira"), texto_principal(900))
xy = _centro("document.querySelector('[id^=\"parcelas-\"]')")
click_at_xy(xy[0], xy[1])
time.sleep(1)
opcoes = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())")
confere("o seletor de parcelas traz só 1x e 3x", opcoes == ["1x", "3x"], opcoes)
js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
time.sleep(0.8)
escolher_cliente("Consumidor final")
escolher_por_id("parcelas-", "3x")
time.sleep(1)
confere("prévia: taxa 4,5%, líquido R$ 95,50", tem("Taxa 4,5") and tem("R$ 95,50"), texto_principal(900))
confere("com a forma escolhida, Fechar a venda habilita", fechar_desabilitado() is False, fechar_desabilitado())

passo("3. Duas vendas no cartão: Crt Elo 3x de R$ 100,00 e Crt Visa 3x de R$ 300,00")
venda_elo = vender_parcelado(5, "Crt Elo", 3)
confere("venda pela forma Crt Elo registrada", venda_elo is not None)
venda_visa = vender_parcelado(15, "Crt Visa", 3)
confere("venda pela forma Crt Visa registrada", venda_visa is not None)
if venda_elo and venda_visa:
    elo = api("GET", "/api/v1/emporio/sales/" + venda_elo)["body"]["data"]["payments"][0]
    visa = api("GET", "/api/v1/emporio/sales/" + venda_visa)["body"]["data"]["payments"][0]
    confere("Crt Elo: taxa 4,5% e R$ 4,50, Stone Crt", elo.get("fee_pct") == 4.5 and elo.get("fee_amount") == 4.5 and elo.get("acquirer_name") == "Stone Crt", elo)
    confere("Crt Visa: taxa 3,5% e R$ 10,50, Stone Crt", visa.get("fee_pct") == 3.5 and visa.get("fee_amount") == 10.5 and visa.get("acquirer_name") == "Stone Crt", visa)

passo("4. Detalhe, recibo e Cartões a receber")
if venda_visa and venda_elo:
    ir("/emporio/vendas/" + venda_visa)
    confere("detalhe: a forma Crt Visa em 3x, e Stone Crt, 3x, taxa 3,5% (R$ 10,50)", tem("Crt Visa em 3x") and tem("Stone Crt, 3x, taxa 3,5% (R$ 10,50)"), texto_principal(1500))
    ir("/emporio/imprimir/venda/" + venda_elo)
    p = texto_da_pagina()
    confere("recibo: a linha do cartão traz a Stone Crt", "Stone Crt" in p, p[:600])
    ir("/emporio/financeiro/receber?aba=cartoes&loja=" + loja["id"])
    # O innerText devolve o cabeçalho já com o uppercase (atrito 7 do cofre): compara sem caixa.
    cabecalhos = [x.lower() for x in (js("Array.from(document.querySelectorAll('main th')).map(th => th.innerText.trim())") or [])]
    confere("Cartões a receber: colunas Bandeira e Adquirente", "bandeira" in cabecalhos and "adquirente" in cabecalhos, cabecalhos)
    confere("as parcelas das duas vendas com a Stone Crt", tem("Stone Crt") and tem("1/3") and tem("3/3"), texto_principal(1500))

passo("5. Configurações: a seção, as taxas antigas só para consulta e arquivar a Rede Crt")
ir("/emporio/configuracoes")
confere("a seção Cartões: adquirentes e taxas", tem("Cartões: adquirentes e taxas"))
confere("as duas adquirentes do cenário", tem("Stone Crt") and tem("Rede Crt"))
confere("as Taxas antigas (só consulta) listam as quatro taxas da Stone Crt", tem("Taxas antigas (só consulta)") and tem("Stone Crt: "), texto_principal(400))
sem_botao = js("(() => { const h = Array.from(document.querySelectorAll('main h3')).find(x => x.innerText.includes('Taxas antigas')); const sec = h && h.parentElement; return sec ? Array.from(sec.querySelectorAll('button')).map(b => b.innerText.trim()).filter(t => ['Nova taxa', 'Editar', 'Nova vigência', 'Remover', 'Encerrar'].includes(t)) : 'SEM SECAO'; })()")
confere("a tabela antiga não oferece Nova taxa, Editar, Nova vigência, Remover nem Encerrar", sem_botao == [], sem_botao)
confere("arquiva a Rede Crt", clicar_no_bloco("Rede Crt", "Arquivar"))
confere("a Rede Crt fica Arquivada", bool(esperar(lambda: js("Array.from(document.querySelectorAll('main li')).some(li => li.innerText.includes('Rede Crt') && li.innerText.includes('Arquivada'))"), 30)))

passo("6. Configurações: criar adquirente (a taxa agora mora na forma de pagamento)")
confere("abre Nova adquirente", clicar("Nova adquirente"))
time.sleep(1.5)
preencher("Nome", "Cielo Crt")
enviar_painel()
confere("painel fechou", esperar(lambda: not painel_aberto(), 60))
confere("a Cielo Crt aparece", bool(esperar(lambda: tem("Cielo Crt"), 30)))
confere("não existe mais o botão Nova taxa", not clicar("Nova taxa"))

