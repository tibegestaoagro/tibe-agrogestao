# Validacao viva da Entrega 7b do Meu Emporio (a aba Itens das Estatisticas, o resultado por item; C134 de
# .superpowers/sdd/2026-12-03-emporio-mestre-entrega-7b-itens-abc-comparacoes) pela tela:
#
#   1. Dono abre Estatisticas > Itens: a aba vem depois de Resultado (e antes de Estoque e DRE); a tabela traz os tres produtos do cenario com
#      os numeros esperados e a linha de total; a deducao diz "nao informado" (nunca R$ 0,00), a receita liquida leva a
#      marca "sem a deducao", e as lacunas estao no topo
#   2. "Agrupar por Categoria" soma os produtos da mesma categoria (IT Graos = IT Racao + IT Milho)
#   3. O filtro de fornecedor tira os produtos que o fornecedor nao vendeu
#   4. A reposicao mostra a data da ultima compra, o custo e o fornecedor, ao lado do custo congelado; o produto sem
#      compra diz "Sem compra registrada"
#   5. "Exportar planilha" baixa o CSV (separador ;, decimal com virgula, "nao informado" na deducao)
#   6. O link "Ver todos os itens" do top 10 da aba Resultado abre a aba Itens no mes do quadro
#   6b. Curva ABC por contribuicao (aba Vendas, no periodo que cobre o mes anterior): o IT Brinde, vendido abaixo do custo,
#      fica no bloco "Zero ou negativo" (classe N) e fora da tabela de A, B e C; os limites aparecem lidos; o aviso "sem a
#      dedução sobre a venda (não informada)"; no faturamento o IT Brinde NAO e N; o CSV e o impresso trazem a classe N
#   6c. DRE comparada com o periodo anterior: a variacao esperada do valor vendido (R$ 1.800,00 contra R$ 30,00),
#      variacao nula escrita "não informado" ou "sem base" (nunca 0), avisos no topo, CSV com as colunas novas
#   6d. O atalho "Safra" preenche os meses; "Comparar com" escolhe pela tela
#   7. Celular (390 px): a pagina nao rola de lado (aba Itens, curva com o bloco N e DRE comparada)
#
# Valores do cenario: ver o cabecalho de scripts/_cenario-emporio-itens.ts.
#
# cenario: scripts/_cenario-emporio-itens.ts
# sessao: dono it-dono@teste.local
import datetime

NBSP = chr(160)
ITENS = "/emporio/estatisticas?aba=itens"
RESULTADO = "/emporio/estatisticas?aba=resultado"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


hoje = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).date()
DIA_DA_COMPRA_DA_RACAO = (hoje - datetime.timedelta(days=2)).strftime("%d/%m/%Y")
DIA_DA_COMPRA_DO_SAL = (hoje - datetime.timedelta(days=1)).strftime("%d/%m/%Y")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def tem_item(nome):
    return bool(js("Array.from(document.querySelectorAll('main section[aria-label=\"Itens do período\"] tbody tr [data-nome]')).some(td => td.childNodes[0].textContent.trim() === " + repr(nome) + ")"))


def esperar_a_tabela(nome="IT Racao", segundos=120):
    return bool(esperar(lambda: tem_item(nome), segundos))


def linhas():
    """Cada linha da tabela: {nome: {coluna: texto}}; o total entra como 'Total'."""
    r = js("(() => { const o = {}; document.querySelectorAll('main section[aria-label=\"Itens do período\"] tbody tr').forEach(tr => { const n = tr.querySelector('[data-nome]'); const cols = {}; tr.querySelectorAll('[data-col]').forEach(td => { cols[td.dataset.col] = td.innerText; }); o[n.childNodes[0].textContent.trim()] = cols; }); return o; })()") or {}
    return {nome: {c: (t or "").replace(NBSP, " ").replace("\n", " ").strip() for c, t in cols.items()} for nome, cols in r.items()}


def esperar_linhas(condicao, segundos=90):
    return esperar(lambda: condicao(linhas()), segundos)


def colunas(nome, **esperado):
    """Confere varias colunas de uma linha; devolve (tudo_certo, o_que_veio)."""
    l = linhas().get(nome, {})
    vieram = {c: l.get(c) for c in esperado}
    return vieram == esperado, vieram


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. A aba e a tabela --------------------------------------------------------------------------------------------------
passo("1. Dono abre Estatisticas > Itens: os numeros do cenario e o que falta escrito")
entrar("dono")
ir(ITENS)
confere("a tabela carregou", esperar_a_tabela(), texto_do_main()[:300])
abas = js("Array.from(document.querySelectorAll('nav[aria-label=\"Abas das Estatísticas\"] a')).map(a => a.innerText.trim())") or []
confere("as abas vao Resultado, Itens, Estoque, DRE", "Itens" in abas and abas[abas.index("Resultado"):abas.index("Resultado") + 4] == ["Resultado", "Itens", "Estoque", "DRE"], abas)
confere("o titulo diz Resultado por produto", "Resultado por produto" in texto_do_main(), texto_do_main()[:300])
l = linhas()
confere("tem os tres produtos e o total", set(l.keys()) == {"IT Racao", "IT Milho", "IT Sal", "Total"}, list(l.keys()))
ok, veio = colunas("IT Racao", quantidade="100 kg", preco_medio="R$ 10,00", desconto="R$ 0,00", vendido="R$ 1.000,00", cmv="R$ 400,00", variavel="R$ 0,00", markup="150%", lucro_bruto="R$ 600,00", contribuicao="R$ 600,00", margem_bruta="60%", margem_contribuicao="60%", part_vendido="55,56%", part_lucro_bruto="58,25%", part_contribuicao="59,06%")
confere("IT Racao: os numeros esperados", ok, veio)
ok, veio = colunas("IT Milho", quantidade="50 kg", preco_medio="R$ 8,00", vendido="R$ 400,00", cmv="R$ 250,00", variavel="R$ 0,00", markup="60%", lucro_bruto="R$ 150,00", contribuicao="R$ 150,00", margem_bruta="37,5%")
confere("IT Milho: os numeros esperados", ok, veio)
ok, veio = colunas("IT Sal", quantidade="20 kg", preco_medio="R$ 20,00", vendido="R$ 400,00", cmv="R$ 120,00", variavel="R$ 14,00", markup="233,33%", lucro_bruto="R$ 280,00", contribuicao="R$ 266,00", margem_bruta="70%", margem_contribuicao="66,5%", part_contribuicao="26,18%")
confere("IT Sal: o numero esperado, com a taxa do cartao como despesa variavel", ok, veio)
ok, veio = colunas("Total", vendido="R$ 1.800,00", cmv="R$ 770,00", variavel="R$ 14,00", lucro_bruto="R$ 1.030,00", contribuicao="R$ 1.016,00", markup="133,77%", margem_bruta="57,22%", margem_contribuicao="56,44%")
confere("o total recalcula dos somados (indice depois da soma)", ok, veio)
ordem = js("Array.from(document.querySelectorAll('main section[aria-label=\"Itens do período\"] tbody tr [data-nome]')).map(td => td.childNodes[0].textContent.trim())") or []
confere("a lista vem do que mais vendeu e o total fecha a tabela", ordem[0] == "IT Racao" and ordem[-1] == "Total", ordem)
confere("a deducao diz 'não informado' escrito, nunca R$ 0,00", linhas().get("IT Racao", {}).get("deducoes") == "não informado" and linhas().get("Total", {}).get("deducoes") == "não informado", [linhas().get("IT Racao", {}).get("deducoes"), linhas().get("Total", {}).get("deducoes")])
confere("a receita liquida leva a marca 'sem a dedução'", "sem a dedução" in linhas().get("IT Racao", {}).get("receita_liquida", "") and "R$ 1.000,00" in linhas().get("IT Racao", {}).get("receita_liquida", ""), linhas().get("IT Racao", {}).get("receita_liquida"))
lacunas = (js("(() => { const l = document.querySelector('main [data-itens-lacunas]'); return l ? l.innerText : ''; })()") or "").replace(NBSP, " ")
confere("o bloco de lacunas cita a deducao nao informada", "Dedução sobre a venda não informada" in lacunas, lacunas[:300])
confere("o bloco de lacunas vem antes da tabela", js("(() => { const l = document.querySelector('main [data-itens-lacunas]'); const t = document.querySelector('main table'); return !!l && !!t && !!(l.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING); })()") is True)
confere("a legenda da marca esta na tela", "foram calculadas sem a dedução" in texto_do_main(), texto_do_main()[-500:])
confere("os botoes Imprimir e Exportar planilha existem", js("Array.from(document.querySelectorAll('main button')).filter(b => ['Imprimir', 'Exportar planilha'].includes(b.innerText.trim())).length") == 2)

# --- 2. Agrupar por categoria ---------------------------------------------------------------------------------------------
passo("2. Agrupar por Categoria soma os produtos da mesma categoria")
confere("escolhe Agrupar por Categoria", escolher("Agrupar por", "Categoria") is True)
confere("a tabela passa a listar categorias", esperar_a_tabela("IT Graos", 120), texto_do_main()[:300])
confere("o titulo diz Resultado por categoria", "Resultado por categoria" in texto_do_main(), texto_do_main()[:200])
l = linhas()
confere("tem as duas categorias e o total", set(l.keys()) == {"IT Graos", "IT Minerais", "Total"}, list(l.keys()))
ok, veio = colunas("IT Graos", quantidade="150", vendido="R$ 1.400,00", cmv="R$ 650,00", lucro_bruto="R$ 750,00", contribuicao="R$ 750,00")
confere("IT Graos soma IT Racao e IT Milho", ok, veio)
ok, veio = colunas("Total", vendido="R$ 1.800,00", lucro_bruto="R$ 1.030,00")
confere("o total da categoria e o mesmo do produto", ok, veio)
confere("a coluna da reposicao some (e por produto)", "Custo congelado e reposição" not in texto_do_main(), texto_do_main()[:300])

# --- 3. Filtro de fornecedor -----------------------------------------------------------------------------------------------
passo("3. O filtro de fornecedor tira os produtos que ele nao vendeu")
ir(ITENS)
esperar_a_tabela()
confere("escolhe o fornecedor IT Fornecedor Um", escolher("Fornecedor", "IT Fornecedor Um") is True)
esperar_linhas(lambda l: set(l.keys()) == {"IT Racao", "Total"})
l = linhas()
confere("so IT Racao e o total ficam", set(l.keys()) == {"IT Racao", "Total"}, list(l.keys()))
ok, veio = colunas("Total", vendido="R$ 1.000,00")
confere("o total acompanha o filtro", ok, veio)
confere("o fornecedor vai na URL", "fornecedor=" in js("location.search"), js("location.search"))

# --- 3b. Busca por nome de produto ----------------------------------------------------------------------------------------
passo("3b. A busca por nome mostra so os produtos achados e o total e a soma deles (nos dois agrupamentos)")
ir(ITENS)
esperar_a_tabela()
confere("digita a busca 'a' (acha IT Racao e IT Sal, nao IT Milho)", preencher("Buscar produto", "a") not in ("SEM ROTULO", "SEM CAMPO"))
confere("clica em Buscar", clicar("Buscar"))
esperar_linhas(lambda l: set(l.keys()) == {"IT Racao", "IT Sal", "Total"})
l = linhas()
confere("so os dois produtos achados ficam, com o total", set(l.keys()) == {"IT Racao", "IT Sal", "Total"}, list(l.keys()))
ok, veio = colunas("Total", vendido="R$ 1.400,00", cmv="R$ 520,00", lucro_bruto="R$ 880,00", part_vendido="100%")
confere("o total e a soma dos dois (R$ 1.000,00 + R$ 400,00), participacoes sobre os achados", ok, veio)
ok, veio = colunas("IT Racao", part_vendido="71,43%")
confere("a participacao do IT Racao e sobre os achados (71,43%, nao 55,56%)", ok, veio)
confere("a busca vai na URL", "busca=a" in js("location.search"), js("location.search"))
js("(() => { window.__csv = null; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__csv = b; return o(b); }; return 1; })()")
clicar("Exportar planilha")
csv_busca = esperar(lambda: js("window.__csv ? window.__csv.text() : null"), 15) or ""
linhas_busca = csv_busca.lstrip(chr(0xFEFF)).splitlines()
confere("o CSV da busca tem so os achados e o total deles", not any(x.startswith("IT Milho;") for x in linhas_busca) and any(x.startswith("Total;") and ";1400,00;" in x for x in linhas_busca), linhas_busca[-3:])
ir(ITENS + "&busca=a&agrupar=categoria")
confere("agrupado por categoria, a busca continua valendo", esperar_a_tabela("IT Graos", 120), texto_do_main()[:200])
l = linhas()
ok, veio = colunas("IT Graos", quantidade="100", vendido="R$ 1.000,00")
confere("IT Graos so tem o IT Racao (o IT Milho saiu pela busca)", ok, veio)
ok, veio = colunas("Total", vendido="R$ 1.400,00", part_vendido="100%")
confere("o total por categoria e o dos achados", ok, veio)
ir(ITENS + "&busca=zzzz")
confere("busca sem achado mostra o aviso e nao a tabela", bool(esperar(lambda: "Nenhuma venda nos itens escolhidos" in texto_do_main(), 90)) and not tem_item("Total"), texto_do_main()[:200])

# --- 4. Reposicao ----------------------------------------------------------------------------------------------------------
passo("4. A reposicao mostra a ultima compra ao lado do custo congelado")
ir(ITENS)
esperar_a_tabela()


def reposicao(nome):
    return (js("(() => { const tr = Array.from(document.querySelectorAll('main section[aria-label=\"Itens do período\"] tbody tr')).find(r => r.querySelector('[data-nome]').childNodes[0].textContent.trim() === " + repr(nome) + "); const c = tr && tr.querySelector('[data-col=reposicao]'); return c ? c.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


confere("IT Racao: Ultima compra com a data, o custo e o fornecedor", ("Última compra em " + DIA_DA_COMPRA_DA_RACAO + ", R$ 5,00, IT Fornecedor Um") in reposicao("IT Racao"), reposicao("IT Racao"))
confere("IT Racao: o custo congelado da venda vem ao lado (R$ 4,00)", "Custo congelado: R$ 4,00" in reposicao("IT Racao"), reposicao("IT Racao"))
confere("IT Sal: a compra de ontem, com outro fornecedor", ("Última compra em " + DIA_DA_COMPRA_DO_SAL + ", R$ 8,00, IT Fornecedor Dois") in reposicao("IT Sal"), reposicao("IT Sal"))
confere("IT Milho, sem compra, diz 'Sem compra registrada'", "Sem compra registrada" in reposicao("IT Milho"), reposicao("IT Milho"))

# --- 5. Exportar planilha ---------------------------------------------------------------------------------------------------
passo("5. Exportar planilha baixa o CSV")
js("(() => { window.__csv = null; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__csv = b; return o(b); }; return 1; })()")
confere("clicou em Exportar planilha", clicar("Exportar planilha"))
csv = esperar(lambda: js("window.__csv ? window.__csv.text() : null"), 15) or ""
linhas_csv = csv.lstrip(chr(0xFEFF)).splitlines()
confere("o CSV comeca pelo cabecalho Produto;Quantidade;...", (linhas_csv[0] if linhas_csv else "").startswith("Produto;Quantidade;Preço médio;Desconto;Vendido;Deduções;"), csv[:120])
racao = [x for x in linhas_csv if x.startswith("IT Racao;")]
confere("a linha do IT Racao tem decimal com virgula, sem milhar e a deducao 'não informado'", bool(racao) and racao[0].startswith("IT Racao;100,000;10,00;0,00;1000,00;não informado;1000,00 (sem a dedução);400,00;0,00;150,00;600,00;600,00;"), racao)
confere("a linha do IT Racao leva a reposicao com a data da ultima compra", bool(racao) and (";5,0000;" + DIA_DA_COMPRA_DA_RACAO + ";IT Fornecedor Um") in racao[0], racao)
confere("o CSV tem a linha de total", any(x.startswith("Total;") for x in linhas_csv), linhas_csv[-2:])

# --- 6. O link do top 10 -------------------------------------------------------------------------------------------------------
passo("6. 'Ver todos os itens' do top 10 abre a aba Itens no mes do quadro")
ir(RESULTADO)
esperar(lambda: "Produtos do mês" in texto_do_main(), 120)
confere("o link existe na aba Resultado", js("!!document.querySelector('main a[data-ver-todos-os-itens]')") is True and "Ver todos os itens" in texto_do_main(), texto_do_main()[:200])
primeiro = hoje.replace(day=1).isoformat()
href = js("(document.querySelector('main a[data-ver-todos-os-itens]') || { getAttribute: () => '' }).getAttribute('href')") or ""
confere("o link leva o mes inteiro (de e ate)", "aba=itens" in href and ("de=" + primeiro) in href and "ate=" in href, href)
js("document.querySelector('main a[data-ver-todos-os-itens]').click()")
confere("a aba Itens abre", esperar_a_tabela(), texto_do_main()[:200])
confere("a URL esta na aba Itens", "aba=itens" in js("location.search"), js("location.search"))
confere("a aba Itens segue com os tres produtos", {"IT Racao", "IT Milho", "IT Sal"} <= set(linhas().keys()), list(linhas().keys()))

# --- 6b. Curva ABC por contribuicao ------------------------------------------------------------------------------------------
primeiro_do_mes_anterior = (hoje.replace(day=1) - datetime.timedelta(days=1)).replace(day=1)
PERIODO_DA_CURVA = "&de=" + primeiro_do_mes_anterior.isoformat() + "&ate=" + hoje.isoformat()
CURVA = "/emporio/estatisticas?aba=vendas" + PERIODO_DA_CURVA


def esperar_a_curva(segundos=120):
    return bool(esperar(lambda: js("!!document.querySelector('main [data-curva-limites]')") is True and "Curva ABC" in texto_do_main(), segundos))


def classes_das_linhas():
    """Cada linha da curva: (nome, classe)."""
    return js("Array.from(document.querySelectorAll('main tr[data-curva-linha]')).map(tr => [tr.cells[1].childNodes[0].textContent.trim(), tr.dataset.curvaLinha])") or []


passo("6b. A curva por contribuicao poe o produto abaixo do custo no bloco 'Zero ou negativo'")
ir(CURVA + "&medida=contribuicao")
confere("a curva carregou", esperar_a_curva(), texto_do_main()[:300])
confere("o seletor de medida tem a Contribuicao", "Contribuição (lucro menos a despesa da venda)" in texto_do_main(), texto_do_main()[:400])
limites = js("(document.querySelector('main [data-curva-limites]') || { innerText: '' }).innerText") or ""
confere("a medida de lucro tem o rotulo 'Lucro bruto (venda menos dedução e custo)'", "Lucro bruto (venda menos dedução e custo)" in texto_do_main() and "Lucro (venda menos custo)" not in texto_do_main(), texto_do_main()[:400])
confere("os limites aparecem lidos: A ate 80%, B ate 95%", "A até 80%, B até 95%" in limites, limites)
bloco_n = (js("(() => { const b = document.querySelector('main [data-curva-bloco-n]'); return b ? b.innerText : ''; })()") or "").replace(NBSP, " ")
confere("o bloco 'Zero ou negativo' existe e traz o IT Brinde", "Zero ou negativo" in bloco_n and "IT Brinde" in bloco_n, bloco_n[:300])
cl = dict(classes_das_linhas())
confere("o IT Brinde e a unica linha N; os outros tres ficam em A, B ou C", cl.get("IT Brinde") == "N" and {cl.get("IT Racao"), cl.get("IT Milho"), cl.get("IT Sal")} <= {"A", "B", "C"}, cl)
confere("o IT Brinde nao esta na tabela das classes A, B e C", js("Array.from(document.querySelectorAll('main tr[data-curva-linha=\"N\"]')).every(tr => !!tr.closest('[data-curva-bloco-n]'))") is True)
aviso = (js("(document.querySelector('main [data-curva-sem-deducao]') || { innerText: '' }).innerText") or "")
confere("o aviso 'sem a dedução sobre a venda (não informada)' aparece", "sem a dedução sobre a venda (não informada)" in aviso, aviso)
ir(CURVA + "&medida=faturamento")
esperar_a_curva()
confere("no faturamento o IT Brinde vende acima de zero e NAO esta no bloco N", js("!!document.querySelector('main [data-curva-bloco-n]')") is False and dict(classes_das_linhas()).get("IT Brinde") in ("A", "B", "C"), classes_das_linhas())
confere("no faturamento nao ha aviso da deducao", js("!!document.querySelector('main [data-curva-sem-deducao]')") is False)
js("(() => { window.__abc = null; fetch('/api/v1/emporio/reports/abc?from=" + primeiro_do_mes_anterior.isoformat() + "&to=" + hoje.isoformat() + "&kind=products&measure=contribution&format=csv').then(r => r.text()).then(t => { window.__abc = t; }); return 1; })()")
csv_abc = esperar(lambda: js("window.__abc"), 30) or ""
confere("o CSV da curva por contribuicao leva o IT Brinde na classe N", any(x.startswith("N;IT Brinde;-20,00;") for x in csv_abc.lstrip(chr(0xFEFF)).splitlines()), csv_abc[:400])
ir("/emporio/imprimir/relatorio/curva-abc?de=" + primeiro_do_mes_anterior.isoformat() + "&ate=" + hoje.isoformat() + "&medida=contribuicao")
esperar(lambda: "Zero ou negativo" in texto_do_main() or "Zero ou negativo" in (js("document.body.innerText") or ""), 90)
corpo_impresso = (js("document.body.innerText") or "").replace(NBSP, " ")
confere("o impresso diz a medida, os limites e o bloco 'Zero ou negativo'", "contribuição" in corpo_impresso and "A até 80%, B até 95%" in corpo_impresso and "Zero ou negativo" in corpo_impresso and "IT Brinde" in corpo_impresso, corpo_impresso[:400])

# --- 6c. DRE comparada ------------------------------------------------------------------------------------------------------
DRE = "/emporio/estatisticas?aba=dre"


def celula(chave, col):
    r = js("(() => { const tr = document.querySelector('main tr[data-linha=" + '"' + chave + '"' + "]'); const c = tr && tr.querySelector('[" + col + "]'); return c ? c.innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").strip()


def esperar_a_dre(segundos=120):
    return bool(esperar(lambda: celula("valor_bruto", "data-valor") is not None, segundos))


def esperar_a_dre_comparada(segundos=120):
    return bool(esperar(lambda: celula("valor_vendido", "data-comparado") is not None, segundos))


passo("6c. A DRE comparada com o periodo anterior mostra a variacao esperada")
ir(DRE + "&comparar=periodo_anterior")
confere("a DRE comparada carregou", esperar_a_dre_comparada(), texto_do_main()[:300])
rotulo_comparado = (js("(document.querySelector('main [data-dre-comparado-rotulo]') || { innerText: '' }).innerText") or "")
confere("diz com o que comparou (periodo anterior)", "Período anterior" in rotulo_comparado, rotulo_comparado)
confere("a linha do valor vendido: base R$ 1.800,00, comparado R$ 30,00, variacao R$ 1.770,00 e 5.900%", [celula("valor_vendido", "data-valor"), celula("valor_vendido", "data-comparado"), celula("valor_vendido", "data-var-valor"), celula("valor_vendido", "data-var-pct")] == ["R$ 1.800,00", "R$ 30,00", "R$ 1.770,00", "5.900%"], [celula("valor_vendido", "data-valor"), celula("valor_vendido", "data-comparado"), celula("valor_vendido", "data-var-valor"), celula("valor_vendido", "data-var-pct")])
confere("as colunas Comparado, Variacao R$, Variacao % e p.p. estao no cabecalho", all(t in (js("Array.from(document.querySelectorAll('main thead th')).map(th => th.innerText.trim().toLowerCase()).join('|')") or "") for t in ["comparado", "variação r$", "variação %", "p.p."]))
confere("o aviso do periodo em curso (base) esta no topo", js("!!document.querySelector('main [data-dre-avisos] [data-aviso=periodo_incompleto_base]')") is True, texto_do_main()[:300])
confere("variacao nula nunca vira 0: a deducao (nao informada) diz 'não informado'", "não informado" in (celula("deducoes", "data-var-valor") or ""), [celula("deducoes", "data-comparado"), celula("deducoes", "data-var-valor")])
confere("comparado zero com base cheia diz 'sem base' (despesas variaveis R$ 14,00 contra zero)", celula("despesas_variaveis", "data-var-pct") == "sem base", [celula("despesas_variaveis", "data-valor"), celula("despesas_variaveis", "data-comparado"), celula("despesas_variaveis", "data-var-pct")])
confere("o aviso 'base zero' esta no topo", js("!!document.querySelector('main [data-dre-avisos] [data-aviso=base_zero]')") is True)
js("(() => { window.__csv = null; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__csv = b; return o(b); }; return 1; })()")
clicar("Exportar planilha")
csv_dre = esperar(lambda: js("window.__csv ? window.__csv.text() : null"), 15) or ""
linhas_dre = csv_dre.lstrip(chr(0xFEFF)).splitlines()
confere("o CSV da DRE comparada tem as colunas novas e o valor vendido com a variacao", any(x.startswith("Linha;Base;Comparado;Variação R$;Variação %;Variação p.p.") for x in linhas_dre) and any(x.startswith("Valor vendido") and ";1800,00;30,00;1770,00;5900,00;" in x for x in linhas_dre), linhas_dre[:6])
ir(DRE + "&comparar=ano_anterior")
confere("com o ano anterior a base e o comparado sem venda: variacao 'não informado' ou 'sem base', nunca 0", esperar_a_dre_comparada() and (celula("valor_vendido", "data-var-pct") or "") in ("sem base", "não informado") and "Mesmo período do ano anterior" in (js("(document.querySelector('main [data-dre-comparado-rotulo]') || { innerText: '' }).innerText") or ""), [celula("valor_vendido", "data-comparado"), celula("valor_vendido", "data-var-pct")])

passo("6d. O atalho 'Safra' preenche os meses, e 'Comparar com' escolhe pela tela")
ir(DRE)
esperar_a_dre()
confere("escolhe o atalho Safra IT Safra", escolher("Atalho: meses de uma safra", "IT Safra") is True)
mes_de_safra = primeiro_do_mes_anterior.strftime("%Y-%m")
mes_ate_safra = hoje.strftime("%Y-%m")
confere("a URL passa a ter os dois meses da safra", bool(esperar(lambda: ("mes_de=" + mes_de_safra) in js("location.search") and ("mes_ate=" + mes_ate_safra) in js("location.search"), 60)), js("location.search"))
esperar_a_dre()
confere("o titulo da DRE cobre os dois meses", " a " in (js("(document.querySelector('main [data-dre-titulo]') || { innerText: '' }).innerText") or ""), js("(document.querySelector('main [data-dre-titulo]') || { innerText: '' }).innerText"))


def mes_com_deslocamento(n):
    total = hoje.year * 12 + (hoje.month - 1) + n
    return "%04d-%02d" % (total // 12, total % 12 + 1)


ir(DRE)
esperar_a_dre()
confere("sem safra cortada, nao ha o aviso das 12 meses", js("!!document.querySelector('main [data-dre-safra-cortada]')") is False)
confere("escolhe o atalho Safra IT Futura (tres meses, 14 meses a frente)", escolher("Atalho: meses de uma safra", "IT Futura") is True)
futura_de, futura_ate = mes_com_deslocamento(14), mes_com_deslocamento(16)
confere("a URL leva os tres meses da safra futura, e nao o primeiro mes da lista", bool(esperar(lambda: ("mes_de=" + futura_de) in js("location.search") and ("mes_ate=" + futura_ate) in js("location.search"), 60)), js("location.search"))
esperar_a_dre()
NOMES_DOS_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
texto_de = (js("(document.getElementById('dre-mes-de') || { innerText: '' }).innerText") or "").lower()
confere("o seletor De mostra o mes da safra futura (a opcao existe no Select)", NOMES_DOS_MESES[int(futura_de[5:]) - 1] in texto_de and futura_de[:4] in texto_de, texto_de)
confere("a safra futura nao mostra o aviso das 12 meses", js("!!document.querySelector('main [data-dre-safra-cortada]')") is False)
ir(DRE)
esperar_a_dre()
confere("escolhe o atalho Safra IT Longa (14 meses)", escolher("Atalho: meses de uma safra", "IT Longa") is True)
longa_de, longa_ate = mes_com_deslocamento(-13), mes_com_deslocamento(-2)
confere("a URL leva 12 meses: do primeiro mes da safra ate o decimo segundo", bool(esperar(lambda: ("mes_de=" + longa_de) in js("location.search") and ("mes_ate=" + longa_ate) in js("location.search"), 60)), js("location.search"))
esperar_a_dre()
confere("a safra longa mostra o aviso 'mais de 12 meses'", "A safra tem mais de 12 meses: a DRE mostra os 12 primeiros." in (js("(document.querySelector('main [data-dre-safra-cortada]') || { innerText: '' }).innerText") or ""), texto_do_main()[:300])
ir(DRE)
esperar_a_dre()
confere("escolhe Comparar com Periodo anterior", escolher("Comparar com", "Período anterior") is True)
confere("a DRE passa a comparar", bool(esperar(lambda: "comparar=periodo_anterior" in js("location.search"), 60)) and esperar_a_dre_comparada(), js("location.search"))

# --- 7. Celular ---------------------------------------------------------------------------------------------------------------
passo("7. Celular (390 px): a pagina nao rola de lado")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
ir(ITENS)
esperar_a_tabela()
confere("a aba Itens nao rola de lado", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
ir(CURVA + "&medida=contribuicao")
esperar_a_curva()
confere("a curva (com o bloco N) nao rola de lado", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
ir(DRE + "&comparar=periodo_anterior")
esperar_a_dre_comparada()
confere("a DRE comparada nao rola de lado (a tabela larga rola dentro dela)", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
