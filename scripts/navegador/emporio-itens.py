# Validacao viva da Entrega 7b do Meu Emporio (a aba Itens das Estatisticas, o resultado por item; C134 de
# .superpowers/sdd/2026-12-03-emporio-mestre-entrega-7b-itens-abc-comparacoes) pela tela:
#
#   1. Dono abre Estatisticas > Itens: a aba esta entre Resultado e DRE; a tabela traz os tres produtos do cenario com
#      os numeros esperados e a linha de total; a deducao diz "nao informado" (nunca R$ 0,00), a receita liquida leva a
#      marca "sem a deducao", e as lacunas estao no topo
#   2. "Agrupar por Categoria" soma os produtos da mesma categoria (IT Graos = IT Racao + IT Milho)
#   3. O filtro de fornecedor tira os produtos que o fornecedor nao vendeu
#   4. A reposicao mostra a data da ultima compra, o custo e o fornecedor, ao lado do custo congelado; o produto sem
#      compra diz "Sem compra registrada"
#   5. "Exportar planilha" baixa o CSV (separador ;, decimal com virgula, "nao informado" na deducao)
#   6. O link "Ver todos os itens" do top 10 da aba Resultado abre a aba Itens no mes do quadro
#   7. Celular (390 px): a pagina nao rola de lado (a tabela larga rola dentro dela)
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
confere("a aba Itens esta entre Resultado e DRE", "Itens" in abas and abas.index("Itens") == abas.index("Resultado") + 1 and abas.index("DRE") == abas.index("Itens") + 1, abas)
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

# --- 7. Celular ---------------------------------------------------------------------------------------------------------------
passo("7. Celular (390 px): a pagina nao rola de lado")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
ir(ITENS)
esperar_a_tabela()
confere("a aba Itens nao rola de lado", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
