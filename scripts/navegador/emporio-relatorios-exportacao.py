# Validacao viva da rodada "relatorios, exportacao e limpeza" do Meu Emporio
# (Modulo 39, Q268 a Q273): faturamento por origem, planilha e PDF dos relatorios
# do dinheiro, grafico do fluxo projetado, custo do cartao no Resultado e contas
# sem vencimento.
# `2026-11-09-emporio-relatorios-e-limpeza-design.md` (no histórico do git)
#
# Os numeros do cenario (a "Rel Loja"), conferidos na tela, na API e no arquivo:
#   balcao: 3 vendas, R$ 500,00 de faturamento, sem frete, 62,5%
#   e-commerce: 1 venda, R$ 300,00 de faturamento (o frete NAO entra), R$ 30,00
#     de frete, 37,5%
#   planilhas: text/csv com BOM, separador ";", virgula decimal, data DD/MM/AAAA
#   a pagar: R$ 9.000,00 daqui a 8 dias (a semana do saldo negativo) e R$ 80,00
#     "Sem vencimento", que nao entra nas semanas
#   a receber: "Rel Ze do Brejo" sem cadastro (R$ 30,00 e R$ 15,00 vencidas,
#     R$ 7,00 a vencer) e o cliente cadastrado de mesmo nome (R$ 20,00 vencidas)
#   Resultado: R$ 300,00 no cartao, taxa R$ 10,50, antecipacao R$ 9,00: 6,5%
#
# cenario: scripts/_cenario-emporio-relatorios.ts
# sessao: owner owner@example.com
# sessao: gerente rel-gerente@teste.local
# sessao: financeiro rel-financeiro@teste.local
# sessao: vendedor rel-vendedor@teste.local
import datetime
import re

# O dia de hoje em Brasilia (UTC-3), como o app conta.
HOJE = (datetime.datetime.utcnow() - datetime.timedelta(hours=3)).date()


def texto_do_main(n=60000):
    # O dinheiro sai com espaco nao separavel entre "R$" e o valor.
    return js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ").replace(/\\u00a0/g, ' ')") or ""


def tem(texto, n=60000):
    return texto.lower() in texto_do_main(n).lower()


def com_retentativa(f):
    """A primeira chamada de uma rota compila no next dev, e o HMR pode trocar o
    documento no meio do fetch: espera a pagina assentar e repete."""
    for tentativa in range(5):
        try:
            return f()
        except RuntimeError as e:
            if ("navigated" not in str(e) and "timed out" not in str(e)) or tentativa == 4:
                raise
            time.sleep(10)


def api_estavel(metodo, caminho):
    return com_retentativa(lambda: api(metodo, caminho))


def baixar(caminho):
    """Baixa o arquivo pelo fetch da pagina. Devolve status, tipo, nome, os tres
    primeiros bytes (o BOM) e o texto SEM descartar o BOM."""
    expr = "fetch(" + repr(caminho) + ").then(async r => { const b = new Uint8Array(await r.arrayBuffer()); return { status: r.status, ct: r.headers.get('content-type'), cd: r.headers.get('content-disposition'), bom: Array.from(b.slice(0, 3)), texto: new TextDecoder('utf-8', { ignoreBOM: true }).decode(b) }; })"
    return com_retentativa(lambda: js(expr))


def linhas_do_csv(arq):
    return [l for l in arq["texto"].replace("﻿", "").split("\r\n") if l != ""]


def href_da_acao(rotulo, indice):
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).filter(x => x.innerText.trim() === " + repr(rotulo) + "); return a[" + str(indice) + "] ? a[" + str(indice) + "].getAttribute('href') : null; })()")


def linhas_da_tabela_por_origem():
    """As linhas (celulas) da primeira tabela do bloco 'Por origem'."""
    return js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Por origem'); if (!h) return null; const t = h.closest('section').querySelector('table'); if (!t) return null; return Array.from(t.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.innerText.replace(/\\u00a0/g, ' ').trim())); })()")


def dmy(d):
    return d.strftime("%d/%m/%Y")


def eh_csv_brasileiro(arq):
    return arq["status"] == 200 and (arq["ct"] or "").startswith("text/csv") and "charset=utf-8" in (arq["ct"] or "").lower() and arq["bom"] == [239, 187, 191]


def nome_do_arquivo(arq, base):
    return re.search(r'attachment; filename="' + base + r'-\d{4}-\d{2}-\d{2}\.csv"', arq["cd"] or "") is not None


passo("0. O cenário: a Rel Loja com 4 vendas, a antecipação e as duas contas a pagar")
entrar("owner")
ir("/emporio")
loja = [l for l in api_estavel("GET", "/api/v1/emporio/establishments")["body"]["data"] if l["name"] == "Rel Loja"][0]
LOJA = loja["id"]
vendas = api_estavel("GET", "/api/v1/emporio/sales?establishment_id=" + LOJA)["body"]["data"]
confere("a Rel Loja tem 4 vendas", len(vendas) == 4, len(vendas))
# A primeira visita a uma rota compila no next dev e pode recarregar a pagina no meio do passo.
aquecer(["/emporio/estatisticas?aba=vendas", "/emporio/estatisticas?aba=dinheiro", "/emporio/estatisticas?aba=resultado", "/emporio/imprimir/relatorio/a-pagar"])
for rota in [
    "/api/v1/emporio/reports/sales?from=" + HOJE.strftime("%Y-%m-01") + "&to=" + HOJE.isoformat(),
    "/api/v1/emporio/finance/reports/payables-by-due",
    "/api/v1/emporio/finance/reports/receivables-aging",
    "/api/v1/emporio/finance/reports/cash-by-place",
    "/api/v1/emporio/finance/projection",
    "/api/v1/emporio/result?establishment_id=" + LOJA + "&month=" + HOJE.strftime("%Y-%m"),
]:
    api_estavel("GET", rota)
time.sleep(2)

passo("1. Relatório de vendas: o bloco 'Por origem' (a tela e a API)")
ir("/emporio/estatisticas?aba=vendas&loja=" + LOJA)
confere("o bloco 'Por origem' existe", tem("Por origem"), texto_do_main(1500))
tabela = linhas_da_tabela_por_origem() or []
confere("a tabela tem as duas linhas, Balcão e E-commerce", len(tabela) == 2 and tabela[0][0] == "Balcão" and tabela[1][0] == "E-commerce", tabela)
if len(tabela) == 2:
    confere("Balcão: 3 vendas, R$ 500,00, frete R$ 0,00, 62,5%", tabela[0][1:] == ["3", "R$ 500,00", "R$ 0,00", "62,5%"], tabela[0])
    confere("E-commerce: 1 venda, R$ 300,00 (sem o frete), frete R$ 30,00, 37,5%", tabela[1][1:] == ["1", "R$ 300,00", "R$ 30,00", "37,5%"], tabela[1])
sales = api_estavel("GET", "/api/v1/emporio/reports/sales?establishment_id=" + LOJA + "&from=" + HOJE.strftime("%Y-%m-01") + "&to=" + HOJE.isoformat())
origem = {o["origin"]: o for o in (sales["body"]["data"].get("by_origin") or [])}
confere("a API: e-commerce net 300 (frete 30 fora), balcão net 500", origem.get("ecommerce", {}).get("net") == 300 and origem.get("ecommerce", {}).get("freight") == 30 and origem.get("balcao", {}).get("net") == 500, origem)
# Onda 6: o link com ?loja= acima virou a loja do topo; volta a "Todas" antes de conferir.
api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": None})
ir("/emporio/estatisticas?aba=vendas")
confere("todas as lojas: o bloco traz 'Em cada loja' com a Rel Loja", tem("Em cada loja") and tem("Rel Loja"), texto_do_main(2500))

passo("2. Estatísticas, aba Dinheiro: as quatro planilhas e as quatro folhas para imprimir (a, b, c e a projeção)")
ir("/emporio/estatisticas?aba=dinheiro&loja=" + LOJA)
confere("quatro botões 'Baixar planilha' e quatro 'Imprimir ou salvar em PDF' (a receber, a pagar, posição e projeção)", js("Array.from(document.querySelectorAll('main a')).filter(x => x.innerText.trim() === 'Baixar planilha').length") == 4 and js("Array.from(document.querySelectorAll('main a')).filter(x => x.innerText.trim() === 'Imprimir ou salvar em PDF').length") == 4)
confere("o botão de imprimir abre em outra aba", js("Array.from(document.querySelectorAll('main a')).filter(x => x.innerText.trim() === 'Imprimir ou salvar em PDF').every(a => a.target === '_blank')") is True)
csv_receber = href_da_acao("Baixar planilha", 0)
csv_pagar = href_da_acao("Baixar planilha", 1)
csv_posicao = href_da_acao("Baixar planilha", 2)
print_pagar = href_da_acao("Imprimir ou salvar em PDF", 1)
print_receber = href_da_acao("Imprimir ou salvar em PDF", 0)
print_posicao = href_da_acao("Imprimir ou salvar em PDF", 2)
confere("os hrefs trazem format=csv e a loja", all((h or "") and "format=csv" in h and LOJA in h for h in [csv_receber, csv_pagar, csv_posicao]), [csv_receber, csv_pagar, csv_posicao])

a_pagar = baixar(csv_pagar)
confere("a pagar: text/csv utf-8, BOM EF BB BF e nome a-pagar-por-vencimento-AAAA-MM-DD.csv", eh_csv_brasileiro(a_pagar) and nome_do_arquivo(a_pagar, "a-pagar-por-vencimento"), [a_pagar["status"], a_pagar["ct"], a_pagar["cd"], a_pagar["bom"]])
lp = linhas_do_csv(a_pagar)
confere("a pagar: cabeçalho 'Semana;Identificador da conta;Loja;Conta;Vencimento;Valor;Situa...'", len(lp) > 0 and lp[0].startswith("Semana;Identificador da conta;Loja;Conta;Vencimento;Valor;Situa"), lp[:1])
vence = HOJE + datetime.timedelta(days=8)
linha_9000 = [l for l in lp if re.search(r"(^|;)9000,00(;|$)", l)]
# O relatorio agrupa por semana: a coluna Semana traz "DD/MM/AAAA a DD/MM/AAAA" e a de vencimento, "Na semana".
faixa = re.match(r"(\d{2})/(\d{2})/(\d{4}) a (\d{2})/(\d{2})/(\d{4});", linha_9000[0]) if len(linha_9000) == 1 else None
na_semana = faixa is not None and datetime.date(int(faixa.group(3)), int(faixa.group(2)), int(faixa.group(1))) <= vence <= datetime.date(int(faixa.group(6)), int(faixa.group(5)), int(faixa.group(4)))
confere("a pagar: a conta de R$ 9.000,00 vem com vírgula decimal e na semana do vencimento (datas DD/MM/AAAA)", na_semana, linha_9000)
linha_80 = [l for l in lp if re.search(r"(^|;)80,00(;|$)", l)]
confere("a pagar: a conta sem vencimento vem na planilha (80,00) e sem data", len(linha_80) == 1 and not re.search(r"\d{2}/\d{2}/\d{4}", linha_80[0]), linha_80)
confere("a pagar: a sem vencimento vem depois da com vencimento", len(linha_80) == 1 and len(linha_9000) == 1 and lp.index(linha_80[0]) > lp.index(linha_9000[0]), lp)

a_receber = baixar(csv_receber)
confere("a receber por idade: text/csv, BOM e nome a-receber-por-idade-AAAA-MM-DD.csv", eh_csv_brasileiro(a_receber) and nome_do_arquivo(a_receber, "a-receber-por-idade"), [a_receber["status"], a_receber["ct"], a_receber["cd"], a_receber["bom"]])
confere("a receber por idade: cabeçalho 'Cliente;Loja;Faixa de idade;Valor;Vencimento mais antigo'", linhas_do_csv(a_receber)[:1] == ["Cliente;Loja;Faixa de idade;Valor;Vencimento mais antigo"], linhas_do_csv(a_receber)[:1])

# A conta bancaria e da rede inteira: so aparece em "Todas as lojas" (sem o filtro de loja).
csv_posicao_todas = re.sub(r"establishment_id=[^&]*&?", "", csv_posicao).replace("?&", "?")
print_posicao_todas = re.sub(r"loja=[^&]*&?", "", print_posicao).replace("?&", "?")
posicao = baixar(csv_posicao_todas)
confere("posição de caixa: text/csv e BOM, com o nome do arquivo", eh_csv_brasileiro(posicao) and (posicao["cd"] or "").startswith('attachment; filename="'), [posicao["status"], posicao["ct"], posicao["cd"], posicao["bom"]])
lc = linhas_do_csv(posicao)
confere("posição de caixa: cabeçalho 'Lugar;Tipo;Saldo...'", len(lc) > 0 and lc[0].startswith("Lugar;Tipo;Saldo"), lc[:1])
linha_banco = [l for l in lc if l.startswith("Rel Banco;")]
confere("posição de caixa: a Rel Banco com saldo de vírgula decimal", len(linha_banco) == 1 and re.search(r";\d+,\d{2}(;|$)", linha_banco[0]) is not None, linha_banco)

for rotulo, href in [("a pagar", print_pagar), ("a receber", print_receber), ("posição", print_posicao)]:
    confere("o href de imprimir de " + rotulo + " aponta para /emporio/imprimir/relatorio/ com a loja", (href or "").startswith("/emporio/imprimir/relatorio/") and LOJA in (href or ""), href)

passo("3. A folha para imprimir: cabeçalho da loja, data de emissão e o botão (nada imprime sozinho)")
ir(print_pagar)
folha = texto_do_main()
confere("a pagar: o título, a Rel Loja e 'Emitido em' com a data de hoje", "A pagar por vencimento" in folha and "Rel Loja" in folha and "Emitido em" in folha and dmy(HOJE) in folha, folha[:600])
confere("a pagar: traz a conta sem vencimento e as duas contas", "Sem vencimento" in folha and "R$ 80,00" in folha and "R$ 9.000,00" in folha, folha[:1800])
confere("a folha tem o botão 'Imprimir' (a página não imprime sozinha)", bool(js("Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim() === 'Imprimir')")))
ir(print_receber)
confere("a receber: título e Rel Loja", tem("A receber por idade") and tem("Rel Loja"), texto_do_main(500))
ir(print_posicao)
confere("posição de uma loja: título e Rel Loja", tem("Posição de caixa por lugar") and tem("Rel Loja"), texto_do_main(600))
ir(print_posicao_todas)
confere("posição de todas as lojas: título, 'Todas as lojas' e a Rel Banco", tem("Posição de caixa por lugar") and tem("Todas as lojas") and tem("Rel Banco"), texto_do_main(1500))
ir("/emporio/imprimir/relatorio/inexistente")
confere("tipo desconhecido é 404", eh_404(), texto_principal(200))

passo("4. Fluxo de caixa (a antiga Projeção): a planilha, a folha, a lista 'Sem vencimento' e as saídas antigas da projeção")
# Entrega 4b: a projeção por semana (gráfico, tabela Semana) virou o "Fluxo de caixa" por dia da aba Dinheiro. O gráfico
# saiu de propósito. A aba conta TODAS as lojas da empresa (o filtro de loja não vale para ele), então o que é só da
# "Rel Loja" (a semana negativa, o CSV por semana) passa a ser conferido pela rota e pela folha antigas da projeção, que
# seguem vivas (a Hoje e os Relatórios para imprimir as usam).
ir("/emporio/estatisticas?aba=dinheiro&loja=" + LOJA)
confere("o Fluxo de caixa monta na aba Dinheiro (o gráfico antigo saiu)", bool(esperar(lambda: tem("Fluxo de caixa") and tem("Saldo inicial (antes de"), 60)) and not js("!!document.querySelector('main .recharts-wrapper')"), texto_do_main(600))
confere("a tabela do fluxo traz as colunas Entradas, Saídas, Saldo inicial, Saldo final, Menor saldo e Maior saldo", all(t.lower() in texto_do_main().lower() for t in ["Entradas", "Saídas", "Saldo inicial", "Saldo final", "Menor saldo", "Maior saldo"]))  # o innerText devolve o cabeçalho com o uppercase do CSS: compara sem caixa
confere("os botões de agrupamento Dia, Semana, Mês, Trimestre, Semestre e Ano existem", bool(js("(() => { const n = document.querySelector('nav[aria-label=\"Agrupamento do fluxo de caixa\"]'); return !!n && Array.from(n.querySelectorAll('a')).map(a => a.innerText.trim()).join('|') === 'Dia|Semana|Mês|Trimestre|Semestre|Ano'; })()")))
confere("o bloco 'Sem vencimento': 1 conta, R$ 80,00 no total", tem("Sem vencimento") and tem("1 conta, R$ 80,00 no total"), texto_do_main(6000))
csv_fluxo = href_da_acao("Baixar planilha", 3)
fluxo_csv = baixar(csv_fluxo)
confere("fluxo: text/csv, BOM e nome fluxo-de-caixa-AAAA-MM-DD.csv", eh_csv_brasileiro(fluxo_csv) and nome_do_arquivo(fluxo_csv, "fluxo-de-caixa"), [fluxo_csv["status"], fluxo_csv["ct"], fluxo_csv["cd"], fluxo_csv["bom"]])
lf = linhas_do_csv(fluxo_csv)
confere("fluxo: cabeçalho 'Período;De;Até;Saldo inicial;Entradas;Saídas;Saldo final;Menor saldo...' e uma linha por grupo", len(lf) >= 2 and lf[0].startswith("Período;De;Até;Saldo inicial;Entradas;Sa") and "Maior saldo" in lf[0], lf[:2])
confere("fluxo: o dinheiro sai com vírgula decimal e a data em DD/MM/AAAA", len(lf) >= 2 and re.search(r";-?\d+,\d{2};", lf[1]) is not None and re.search(r"\d{2}/\d{2}/\d{4}", lf[1]) is not None, lf[1:2])
print_fluxo = href_da_acao("Imprimir ou salvar em PDF", 3)
ir(print_fluxo)
confere("a folha do fluxo: título 'Fluxo de caixa', o período, a data de emissão e o botão Imprimir", tem("Fluxo de caixa") and tem("Fluxo de ") and tem("Emitido em") and bool(js("Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim() === 'Imprimir')")), texto_do_main(600))
# As saídas antigas da projeção por semana, que seguem no ar: a rota (CSV) e a folha (A4), com a loja do cenário.
proj = baixar("/api/v1/emporio/finance/projection?establishment_id=" + LOJA + "&days=30&format=csv")
confere("projeção (rota antiga): text/csv, BOM e nome projecao-de-caixa-AAAA-MM-DD.csv", eh_csv_brasileiro(proj) and nome_do_arquivo(proj, "projecao-de-caixa"), [proj["status"], proj["ct"], proj["cd"], proj["bom"]])
lj = linhas_do_csv(proj)
confere("projeção (rota antiga): cabeçalho 'Semana;Entradas;Sa...;Saldo projetado' e as linhas das semanas", len(lj) >= 5 and lj[0].startswith("Semana;Entradas;Sa") and lj[0].endswith(";Saldo projetado"), lj[:2])
confere("projeção (rota antiga): o saldo da semana negativa sai com sinal e vírgula decimal", any(re.search(r";-\d+,\d{2}$", l) for l in lj[1:]), lj)
ir("/emporio/imprimir/relatorio/projecao?loja=" + LOJA + "&dias=30")
confere("a folha antiga da projeção: título, 'Próximos 30 dias' e a Rel Loja", tem("Fluxo de caixa projetado") and tem("Próximos 30 dias") and tem("Rel Loja"), texto_do_main(600))

passo("5. Resultado: o 'Custo do cartão'")
ir("/emporio/estatisticas?aba=resultado&loja=" + LOJA)
r = texto_do_main(6000)
confere("'Custo do cartão: 6,5% das vendas no cartão'", "Custo do cartão: 6,5% das vendas no cartão" in r, r[-1500:])
confere("vendas no cartão R$ 300,00, taxa R$ 10,50 e antecipação R$ 9,00", all(t in r for t in ["Vendas no cartão", "R$ 300,00", "Taxa do cartão", "R$ 10,50", "Antecipação", "R$ 9,00"]), r[-1200:])
res = api_estavel("GET", "/api/v1/emporio/result?establishment_id=" + LOJA + "&month=" + HOJE.strftime("%Y-%m"))["body"]["data"]["card_cost"]
confere("a API: card_cost 300 / 10,50 / 9 / 6,5", res["card_sales"] == 300 and res["mdr"] == 10.5 and res["anticipation"] == 9 and res["pct"] == 6.5, res)

passo("6. A 390 px: a projeção com o gráfico e os relatórios sem rolagem horizontal")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=3, mobile=True)
for rota, nome in [("/emporio/estatisticas?aba=dinheiro&loja=" + LOJA, "A aba Dinheiro (relatórios e projeção)"), ("/emporio/estatisticas?aba=vendas&loja=" + LOJA, "A aba Vendas")]:
    ir(rota)
    largura = js("document.documentElement.scrollWidth")
    confere(nome + " sem rolagem horizontal", largura is not None and largura <= 390, largura)
cdp("Emulation.clearDeviceMetricsOverride")

DEVEDOR = "Rel Zé do Brejo"
ITEM_DO_DIA = "Receber de " + DEVEDOR + " (conta vencida)"


def titulos_listados():
    """O texto das linhas da tabela de titulos (fora dos totais das abas, que somam outras contas)."""
    t = js("Array.from(document.querySelectorAll('main tbody tr')).map(tr => tr.innerText).join(' ; ')") or ""
    return " ".join(t.replace(chr(160), " ").split())


def linhas_por_idade():
    """[tem link, celulas] das linhas do devedor em 'A receber por idade'."""
    linhas = js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'A receber por idade'); const t = h && h.closest('section').querySelector('table'); if (!t) return []; return Array.from(t.querySelectorAll('tbody tr')).map(tr => [!!tr.querySelector('td a'), Array.from(tr.querySelectorAll('td')).map(td => td.innerText)]); })()") or []
    return [[link, [c.replace(chr(160), " ").strip() for c in celulas]] for link, celulas in linhas if celulas and celulas[0].strip().lower() == DEVEDOR.lower()]


passo("7. O devedor sem cadastro: A receber, idade da dívida, planilha e folha (Q685)")
api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": LOJA})
ir("/emporio/financeiro/receber?ver=vencido")
confere_quando("o A receber (vencidos) lista os títulos do devedor sem cadastro, R$ 30,00 e R$ 15,00", lambda: tem(DEVEDOR) and tem("R$ 30,00") and tem("R$ 15,00"), detalhe=lambda: texto_do_main(2000))
confere("e a tabela não traz a parcela a vencer de R$ 7,00", "R$ 30,00" in titulos_listados() and "R$ 7,00" not in titulos_listados(), titulos_listados())
ir("/emporio/estatisticas?aba=dinheiro&loja=" + LOJA)
esperar(lambda: tem("A receber por idade"), 60)
linhas = linhas_por_idade()
sem_link = [c for link, c in linhas if not link]
com_link = [c for link, c in linhas if link]
confere("por idade: uma linha SEM link, com o nome digitado primeiro e R$ 45,00 (os dois nomes agrupados, sem a parcela a vencer)", len(sem_link) == 1 and sem_link[0][0] == DEVEDOR and sem_link[0][-1] == "R$ 45,00", linhas)
confere("por idade: o cliente cadastrado de mesmo nome fica à parte, COM link e R$ 20,00", len(com_link) == 1 and com_link[0][-1] == "R$ 20,00", linhas)
planilha = baixar(href_da_acao("Baixar planilha", 0))
do_devedor = [l for l in linhas_do_csv(planilha) if l.lower().startswith(DEVEDOR.lower() + ";")]
confere("por idade: a planilha traz o devedor sem cadastro", any("45,00" in l for l in do_devedor), do_devedor)
ir(href_da_acao("Imprimir ou salvar em PDF", 0) or "/emporio/imprimir/relatorio/a-receber?loja=" + LOJA)
confere_quando("por idade: a folha para imprimir traz o nome e os R$ 45,00", lambda: tem(DEVEDOR) and tem("R$ 45,00"), detalhe=lambda: texto_do_main(1500))

passo("8. O resumo do Financeiro e o aviso do Início contam o devedor")
entrar("financeiro")
ir("/emporio/financeiro")
api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": LOJA})
ir("/emporio/financeiro")


def cartao_vencido():
    t = js("(() => { const h = Array.from(document.querySelectorAll('main h2, main h3')).find(x => x.innerText.trim() === 'Fiado vencido'); const c = h && h.closest('section, .rounded-lg'); return c ? c.innerText : ''; })()") or ""
    return " ".join(t.replace(chr(160), " ").split())


confere_quando("cartão 'Fiado vencido' (Rel Loja): R$ 65,00 e 2 clientes atrasados", lambda: "R$ 65,00" in cartao_vencido() and "2 clientes atrasados" in cartao_vencido(), detalhe=cartao_vencido)
ir("/emporio")
esperar(lambda: tem("com fiado vencido"), 60)
itens_do_aviso = js("Array.from(document.querySelectorAll('main li')).filter(li => li.innerText.includes('com fiado vencido')).map(li => ({ texto: li.innerText, links: Array.from(li.querySelectorAll('a')).map(a => a.getAttribute('href')) }))") or []
aviso = itens_do_aviso[0] if len(itens_do_aviso) == 1 else {"texto": "", "links": []}
texto_do_aviso = " ".join(aviso["texto"].replace(chr(160), " ").split())
confere("Início: o item do aviso traz '2 clientes com fiado vencido' e R$ 65,00", "2 clientes com fiado vencido" in texto_do_aviso and "R$ 65,00" in texto_do_aviso, texto_do_aviso or itens_do_aviso or texto_do_main(1500))
confere("Início: o link desse mesmo item leva ao A receber vencido", aviso["links"] == ["/emporio/financeiro/receber?ver=vencido"], aviso["links"])
ir("/meu-dia")
confere("o papel Financeiro não tem a tela Meu Dia: cai no Financeiro (regra anterior a este plano)", js("location.pathname") == "/emporio/financeiro", js("location.pathname"))
# Sem tela para esse papel, o item dele se confere pela API que a serve.
resposta = api("GET", "/api/v1/meu-dia")
secoes = (resposta.get("body") or {}).get("data") or {}
do_financeiro = [i for secao in secoes.values() for i in secao if i["titulo"] == ITEM_DO_DIA]
confere("Financeiro, GET /api/v1/meu-dia: o item do devedor sem cadastro, R$ 45,00, para o A receber", resposta["status"] == 200 and len(do_financeiro) == 1 and do_financeiro[0]["valor"] == 45 and do_financeiro[0]["href"] == "/emporio/financeiro/receber", (resposta["status"], do_financeiro or [i["titulo"] for s in secoes.values() for i in s][:12]))

passo("9. O Meu Dia de quem tem o dinheiro (Gerente geral) e o do Vendedor")


def item_do_dia():
    return js("(() => { const li = Array.from(document.querySelectorAll('main li')).find(x => x.innerText.includes(" + repr(ITEM_DO_DIA) + ")); if (!li) return null; const a = li.querySelector('a[href]'); return { texto: li.innerText, href: a ? a.getAttribute('href') : null }; })()")


entrar("gerente")
ir("/meu-dia")
confere_quando("Gerente geral: o item 'Receber de Rel Zé do Brejo (conta vencida)' está no Meu Dia", lambda: item_do_dia() is not None, detalhe=lambda: texto_do_main(2500))
item = item_do_dia() or {"texto": "", "href": ""}
confere("o item traz R$ 45,00 e leva ao A receber", "R$ 45,00" in item["texto"].replace(chr(160), " ") and item["href"] == "/emporio/financeiro/receber", item)
js("(() => { const li = Array.from(document.querySelectorAll('main li')).find(x => x.innerText.includes(" + repr(ITEM_DO_DIA) + ")); const a = li && li.querySelector('a[href]'); if (a) a.click(); })()")
confere_quando("o clique abre o A receber, com o devedor", lambda: js("location.pathname") == "/emporio/financeiro/receber" and tem(DEVEDOR), detalhe=lambda: (js("location.pathname"), texto_do_main(800)))

entrar("vendedor")
ir("/meu-dia")
confere_quando("controle: o Vendedor vê no Meu Dia o fiado do cliente CADASTRADO", lambda: tem("Receber de " + DEVEDOR + " (fiado, Rel Loja)"), detalhe=lambda: texto_do_main(2500))
confere("o Vendedor NÃO vê o item do devedor sem cadastro (conta vencida)", not tem("(conta vencida)"), texto_do_main(2500))
entrar("owner")
ir("/emporio")
api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": None})

fim()
