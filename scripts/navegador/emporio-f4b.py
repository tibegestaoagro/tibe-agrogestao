# Validacao viva da F4b do Meu Empório (Modulo 39): visao somada, produtos,
# margem negativa e a area no Financeiro.
# docs/specs/module-39-meu-emporio.md, "F4b: contrato (Q103 a Q107)".
#
# Os numeros do cenario, conferidos na tela:
#   Loja 1: resultado -710 (perda de R$ 10 da transferencia, so na origem)
#   Loja 2: resultado -719,31 (comissao 10,51 e diferenca de entrega 4), a venda
#     de 1 kg a R$ 5 e a de 1 kg de milho a R$ 10,20 (so pela comissao) negativas
#   Loja 3: arquivada, +10, marcada "(arquivada)" em "Loja por loja"
#   o quadro e a DRE do mesmo mes dao o mesmo resultado (por loja)
#   o somado e a soma das lojas (a conta do seed tem as lojas das outras fases)
#   o aluguel de R$ 2.000 dividido 50/50 entra uma vez
#   no Financeiro, a area e ignorada (so fazenda, Q222)
#
# cenario: scripts/_cenario-emporio-f4b.ts
# sessao: owner owner@example.com


def tem(texto, n=80000):
    # O dinheiro sai com espaco nao separavel entre "R$" e o valor.
    return texto in (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ").replace(/\\u00a0/g, ' ')") or "")


def escolher_por_aria(aria, opcao):
    xy = _centro("Array.from(document.querySelectorAll('button, [role=combobox]')).find(b => b.getAttribute('aria-label') === " + repr(aria) + ")")
    if not xy:
        return "SEM CAMPO"
    click_at_xy(xy[0], xy[1])
    time.sleep(1)
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === " + repr(opcao) + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(1.5)
    return True


def resultado(loja, mes):
    return api("GET", "/api/v1/emporio/result?establishment_id=" + loja + "&month=" + mes)["body"]["data"]


def dre(area):
    return api("GET", "/api/v1/financial/dre?area=" + area)["body"]["data"]["total_result"]


def limpo(texto):
    # O dinheiro sai com espaco nao separavel entre "R$" e o valor.
    return " ".join((texto or "").replace(chr(160), " ").split())


def valor_do_quadro(rotulo):
    """O valor da linha do quadro cujo rotulo comeca por `rotulo`, como a tela mostra."""
    return limpo(js("(() => { const l = Array.from(document.querySelectorAll('main span')).find(s => s.children.length === 2 && s.children[0].innerText.trim().startsWith(" + repr(rotulo) + ")); return l ? l.children[1].innerText : null; })()"))


def abrir_perdas():
    """Toca em "Ver detalhe" das perdas e devolve o texto do bloco (rotulo, nota e detalhe)."""
    d = "Array.from(document.querySelectorAll('main details')).find(x => x.querySelector('summary').innerText.includes('Perdas e quebras'))"
    js("(() => { const d = " + d + "; if (d && !d.open) d.querySelector('summary').click(); })()")
    time.sleep(0.8)
    return limpo(js("(() => { const d = " + d + "; return d ? d.innerText : ''; })()"))


def linha_da_dre(chave):
    return limpo(js("(() => { const c = document.querySelector('main tr[data-linha=" + chave + "] [data-valor]'); return c ? c.innerText : null; })()"))


def abrir_dre(filtro):
    ir("/emporio/estatisticas?aba=dre&" + filtro + "&mes_de=" + mes + "&mes_ate=" + mes + "&regime=competencia")
    esperar(lambda: linha_da_dre("antes_dos_tributos"), 90)


def linhas_da_tabela(titulo):
    """As linhas (celulas) da tabela do bloco cujo h2 ou h3 e `titulo`."""
    linhas = js("(() => { const h = Array.from(document.querySelectorAll('main h2, main h3')).find(x => x.innerText.trim() === " + repr(titulo) + "); if (!h) return []; const t = h.closest('section').querySelector('table'); if (!t) return []; return Array.from(t.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.innerText)); })()") or []
    return [[limpo(c) for c in l] for l in linhas]


passo("0. Achar as lojas do cenário")
entrar("owner")
ir("/emporio")
lojas = {l["name"]: l for l in api("GET", "/api/v1/emporio/establishments")["body"]["data"]}
l1, l2 = lojas["F4b Loja 1"], lojas["F4b Loja 2"]
mes = time.strftime("%Y-%m")

passo("1. Cada loja: a diferença da transferência é perda só da origem")
r1, r2 = resultado(l1["id"], mes), resultado(l2["id"], mes)
confere("Loja 1: vendas 600, custo 300, perdas 10, fixas 1.000, resultado -710", (r1["sales"], r1["cost"], r1["losses"], r1["fixed_expenses"], r1["result"]) == (600, 300, 10, 1000, -710), r1["result"])
v2 = (r2["sales"], r2["cost"], r2["variable_expenses"], r2["losses"], r2["fixed_expenses"], r2["result"])
confere("Loja 2: vendas 615,20, custo 320, comissão 10,51, perdas 4, fixas 1.000, resultado -719,31", v2 == (615.2, 320, 10.51, 4, 1000, -719.31), v2)

passo("2. Todas as lojas: o somado é a soma, sem duplicar")
ir("/emporio/resultado?loja=all&mes=" + mes)
todas = resultado("all", mes)
lojas_do_somado = todas.get("stores") or []
soma = round(sum(s["result"] for s in lojas_do_somado), 2)
confere("o resultado somado é a soma das lojas", abs(soma - todas["result"]) < 0.01, (soma, todas["result"]))
confere("as fixas somadas são a soma das partes (o aluguel dividido uma vez)", abs(sum(s["fixed_expenses"] for s in lojas_do_somado) - todas["fixed_expenses"]) < 0.01)
confere("a tela mostra Todas as lojas e a tabela Loja por loja", tem("Todas as lojas") and tem("Loja por loja"))
confere("as duas lojas da F4b aparecem com -710 e -719,31", tem("F4b Loja 1") and tem("F4b Loja 2") and tem("710,00") and tem("719,31"))
lista = {l[0]: l for l in linhas_da_tabela("Loja por loja") if l}
da_f4b = [n for n in lista if n.startswith("F4b")]
arquivada = lista.get("F4b Loja 3 (arquivada)")
confere("a loja arquivada com movimento aparece como 'F4b Loja 3 (arquivada)', com resultado R$ 10,00", bool(arquivada) and arquivada[-1] == "R$ 10,00", arquivada or da_f4b)
confere("as lojas ativas não levam '(arquivada)'", "F4b Loja 1" in lista and "F4b Loja 2" in lista, da_f4b)
quadro_somado = valor_do_quadro("= Resultado")

passo("2b. A diferença de entrega no detalhe das perdas, e o quadro igual à DRE")
ir("/emporio/resultado?loja=" + l1["id"] + "&mes=" + mes)
perdas = abrir_perdas()
confere("Loja 1 (sem diferença de entrega): o detalhe das perdas não traz a linha", "Diferença de transferência" in perdas and "Diferença de entrega" not in perdas, perdas)
quadro_1 = valor_do_quadro("= Resultado")
ir("/emporio/resultado?loja=" + l2["id"] + "&mes=" + mes)
perdas = abrir_perdas()
confere("Loja 2: a linha 'Diferença de entrega' com R$ 4,00", "Diferença de entrega R$ 4,00" in perdas, perdas)
confere("a nota das perdas cita transferência, caixa e entrega", "diferença de transferência, de caixa e de entrega" in perdas, perdas)
quadro_2 = valor_do_quadro("= Resultado")
confere("Loja 2: o quadro da tela mostra -R$ 719,31", quadro_2 == "-R$ 719,31", quadro_2)
abrir_dre("escopo=loja&dre_loja=" + l2["id"])
dre_2, dre_perdas = linha_da_dre("antes_dos_tributos"), linha_da_dre("perdas")
confere("Loja 2: a DRE do mês dá o mesmo resultado do quadro (antes dos tributos)", bool(dre_2) and dre_2 == quadro_2, ("quadro", quadro_2, "DRE", dre_2))
confere("a DRE conta a diferença de entrega uma vez: perdas R$ 4,00", dre_perdas == "R$ 4,00", dre_perdas)
abrir_dre("escopo=loja&dre_loja=" + l1["id"])
dre_1 = linha_da_dre("antes_dos_tributos")
confere("Loja 1: a DRE também bate com o quadro", bool(dre_1) and dre_1 == quadro_1, ("quadro", quadro_1, "DRE", dre_1))
abrir_dre("escopo=consolidada")
print("   (informativo, conta inteira) quadro somado " + quadro_somado + " | DRE consolidada " + linha_da_dre("antes_dos_tributos"))

passo("3. Produtos e margem negativa na Loja 2")
ir("/emporio/resultado?loja=" + l2["id"] + "&mes=" + mes)
confere("as duas listas de produtos com a ração", tem("Mais vendem") and tem("Mais dão margem") and tem("F4b Ração"))
for titulo in ("Mais vendem", "Mais dão margem"):
    milho = [l for l in linhas_da_tabela(titulo) if l and l[0] == "F4b Milho"]
    confere(titulo + ": o milho com a margem já sem a comissão (vendas 210,20, custo 110, margem 89,69)", len(milho) == 1 and milho[0][2:5] == ["R$ 210,20", "R$ 110,00", "R$ 89,69"], milho)
negativas = linhas_da_tabela("Vendas com margem negativa")
so_comissao = [l for l in negativas if "R$ 10,20" in l]
confere("a venda de R$ 10,20, negativa só pela comissão, aparece com -R$ 0,31 e 'Despesas da venda'", len(so_comissao) == 1 and "-R$ 0,31" in so_comissao[0] and "Despesas da venda" in so_comissao[0], negativas)
confere("a venda de 1 kg a R$ 5 aparece com a causa em português", tem("Preço abaixo do custo") and tem("Venda nº"))
# O link da linha virou "Venda nº N" (f4475b86); a linha certa é a da causa "Preço abaixo do custo".
link = js("(() => { const tr = Array.from(document.querySelectorAll('tr')).find(r => r.innerText.includes('Preço abaixo do custo')); const a = tr ? Array.from(tr.querySelectorAll('a')).find(x => x.innerText.trim().startsWith('Venda')) : null; return a ? a.getAttribute('href') : null; })()")
confere("o link leva à venda", bool(link) and link.startswith("/emporio/vendas/"), link)

# Q222 (07/11/2026): o Financeiro do Tibé é só da fazenda. O parâmetro `area` segue
# aceito, mas é ignorado, e o seletor de área saiu da tela. O Empório tem o seu em
# /emporio/financeiro. Este passo prova o novo contrato, no lugar de "Fazenda + Empório = Tudo".
passo("4. O Financeiro é só da fazenda: area ignorada, sem seletor (Q222)")
tudo, fazenda, emporio = dre("tudo"), dre("fazenda"), dre("emporio")
confere("pedir Tudo ou Empório devolve o resultado da Fazenda", abs(tudo - fazenda) < 0.01 and abs(emporio - fazenda) < 0.01, (fazenda, emporio, tudo))
ir("/financeiro?area=tudo")
confere("o Financeiro não tem o seletor de área", not js("!!Array.from(document.querySelectorAll('button, [role=combobox]')).find(b => b.getAttribute('aria-label') === 'Área')"))
confere("nem o aviso do Empório", not tem("O seletor de fazenda não se aplica ao Empório."))

passo("5. O Resultado somado no celular (390 px)")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=3, mobile=True)
ir("/emporio/resultado?loja=all&mes=" + mes)
largura = js("document.documentElement.scrollWidth")
confere("sem rolagem horizontal", largura is not None and largura <= 390, largura)
cdp("Emulation.clearDeviceMetricsOverride")
