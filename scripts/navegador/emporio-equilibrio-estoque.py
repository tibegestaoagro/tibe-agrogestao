# Validacao viva da Entrega 7c do Meu Emporio (a aba Equilibrio das Estatisticas e a nota do cartao da aba Resultado; C140
# de .superpowers/sdd/2026-12-03-emporio-mestre-entrega-7c-equilibrio-e-estoque) pela tela:
#
#   1. Dono abre Estatisticas > Equilibrio: a aba esta depois da DRE; a receita de equilibrio (R$ 2.000,00) e o que falta
#      (R$ 1.000,00) sao os do cenario; o aviso do mes em curso; "Precisa vender por dia" bate com o que falta dividido
#      pelos dias comerciais restantes lidos da propria tela
#   2. Complemento de R$ 300,00 e objetivo de R$ 600,00 digitados: a meta muda (R$ 2.500,00 e R$ 3.500,00), o endereco
#      guarda os valores e a pagina recarregada mostra os mesmos numeros
#   3. Objetivo em % da receita liquida acima da margem (70% contra 60%): a frase de "nao comporta", sem valor no lugar
#   4. Mes passado: o equilibrio do mes (R$ 1.000,00, falta R$ 500,00) e a frase de mes encerrado no lugar da diaria
#   5. A DRE do mesmo mes continua com os mesmos numeros, antes e depois das leituras com complemento e objetivo
#   6. A nota do cartao "Ponto de equilibrio" da aba Resultado e o link abrem a aba Equilibrio no mes e na loja do quadro
#   7. Celular (390 px): a pagina nao rola de lado
#   8 a 13. (Task 4) A aba Estoque: totais e valor de um produto, selo do negativo e do sem custo (fora do total), cobertura
#      em dias, "Sem vendas" com ultima venda e capital parado, "Produtos parados" dos relatorios, da folha impressa e da
#      Visao geral com as mesmas linhas, e o celular
#   C42 (passos 1 e 4): o aviso das receitas sem classificacao com o valor; C43 (passos 11, 12 e 12b): a unidade no
#   estoque dos parados, na tela e na folha A4, numa linha so
#
# Valores do cenario: ver o cabecalho de scripts/_cenario-emporio-7c.ts.
#
# cenario: scripts/_cenario-emporio-7c.ts
# sessao: dono e7-dono@teste.local
import datetime
import re

NBSP = chr(160)
EQ = "/emporio/estatisticas?aba=equilibrio"
RESULTADO = "/emporio/estatisticas?aba=resultado"
DRE = "/emporio/estatisticas?aba=dre"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


hoje = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).date()
MES_DE_HOJE = hoje.strftime("%Y-%m")
MES_ANTERIOR = (hoje.replace(day=1) - datetime.timedelta(days=1)).strftime("%Y-%m")
NAO_COMPORTA = "A margem de contribuição de 60,00% não comporta um lucro de 70,00% da receita líquida."
# Para provar o roteiro nos dois sentidos: trocar a frase acima por um valor e ver o passo 3 reprovar.


def reais(x):
    return "R$ " + format(x, ",.2f").replace(",", "X").replace(".", ",").replace("X", ".")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def valor(chave):
    r = js("(() => { const l = document.querySelector('main [data-eq=\"" + chave + "\"] [data-eq-valor]'); return l ? l.innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").replace("\n", " ").strip()


def rotulo(chave):
    r = js("(() => { const l = document.querySelector('main [data-eq=\"" + chave + "\"] dt'); return l ? l.innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").replace("\n", " ").strip()


def esperar_o_equilibrio(segundos=150):
    return bool(esperar(lambda: valor("equilibrio") is not None or js("!!document.querySelector('main [data-eq-sem-margem]')") is True, segundos))


def esperar_a_dre(segundos=150):
    return bool(esperar(lambda: js("!!document.querySelector('main tr[data-linha=\"receita_liquida\"] [data-valor]')") is True, segundos))


def celula_da_dre(chave):
    r = js("(() => { const c = document.querySelector('main tr[data-linha=\"" + chave + "\"] [data-valor]'); return c ? c.innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").strip()


def linhas_da_dre():
    return {k: celula_da_dre(k) for k in ("receita_liquida", "contribuicao", "despesas_fixas")}


def dias_restantes():
    """(restantes, total) lidos da propria tela: 'Dias comerciais restantes: N de M'."""
    m = re.search(r"restantes: (\d+) de (\d+)", rotulo("dias") or "")
    return (int(m.group(1)), int(m.group(2))) if m else (None, None)


def diaria_esperada(falta):
    restantes, _ = dias_restantes()
    if restantes is None:
        return None
    if restantes == 0:
        return "Não restam dias comerciais no mês."
    return reais(round(falta / restantes + 1e-9, 2))


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 0. A DRE do mes, antes de qualquer leitura do equilibrio ------------------------------------------------------------------
passo("0. A DRE do mes de hoje, antes das leituras do equilibrio")
entrar("dono")
ir(DRE)
confere("a DRE carregou", esperar_a_dre(), texto_do_main()[:300])
dre_antes = linhas_da_dre()
confere("a DRE tem a receita liquida, a contribuicao e as despesas fixas do cenario", dre_antes["receita_liquida"] == "R$ 1.000,00" and dre_antes["contribuicao"] == "R$ 600,00" and "1.200,00" in (dre_antes["despesas_fixas"] or ""), dre_antes)

# --- 1. A aba e os numeros do cenario -------------------------------------------------------------------------------------------
passo("1. Estatisticas > Equilibrio: os numeros do cenario")
ir(EQ)
confere("a aba carregou", esperar_o_equilibrio(), texto_do_main()[:300])
abas = js("Array.from(document.querySelectorAll('nav[aria-label=\"Abas das Estatísticas\"] a')).map(a => a.innerText.trim())") or []
confere("a aba Equilibrio vem logo depois da DRE", "Equilíbrio" in abas and abas.index("Equilíbrio") == abas.index("DRE") + 1, abas)
confere("o titulo diz o mes e o escopo", ("Equilíbrio consolidada, " + hoje.strftime("%m/%Y")) in (js("(document.querySelector('main [data-eq-titulo]') || { innerText: '' }).innerText") or ""), texto_do_main()[:200])
confere("despesas fixas R$ 1.200,00", valor("fixas") == "R$ 1.200,00", valor("fixas"))
confere("complemento R$ 0,00 (nada digitado)", valor("complemento") == "R$ 0,00", valor("complemento"))
confere("receita liquida R$ 1.000,00 com a marca 'sem a dedução'", "R$ 1.000,00" in (valor("receita") or "") and "sem a dedução" in (valor("receita") or ""), valor("receita"))
confere("margem de contribuicao R$ 600,00 (60%)", valor("margem") == "R$ 600,00 (60%)", valor("margem"))
confere("receita liquida de equilibrio R$ 2.000,00", valor("equilibrio") == "R$ 2.000,00", valor("equilibrio"))
confere("falta vender R$ 1.000,00", valor("falta") == "R$ 1.000,00", valor("falta"))
confere("o aviso do mes em curso aparece", js("!!document.querySelector('main [data-eq-avisos] [data-aviso=mes_em_curso]')") is True, texto_do_main()[:400])
aviso_receita = (js("(document.querySelector('main [data-eq-avisos] [data-aviso=receitas_sem_classificacao]') || { innerText: '' }).innerText") or "").replace(NBSP, " ").strip()
confere("C42: o aviso das receitas sem classificacao aparece com o valor", aviso_receita == "R$ 70,00 em receitas sem classificação ficaram fora da receita e da margem deste cálculo.", aviso_receita or texto_do_main()[:400])
restantes, total = dias_restantes()
confere("os dias comerciais restantes vem lidos da tela (N de M, N <= M)", restantes is not None and 0 <= restantes <= total and total > 0, rotulo("dias"))
esperado = diaria_esperada(1000)
confere("'Precisa vender por dia' e a falta dividida pelos dias restantes (ou a frase de sem dias)", valor("diaria") == esperado, [valor("diaria"), esperado])
confere("nenhum valor 'R$ 0,00' no lugar de um que nao existe (a diaria e sempre valor ou frase)", valor("diaria") != "R$ 0,00", valor("diaria"))

# --- 2. Complemento e objetivo digitados -----------------------------------------------------------------------------------------
passo("2. Complemento R$ 300,00 e objetivo R$ 600,00: a meta muda e o endereco guarda")
confere("preenche o complemento", preencher("Complemento", "300") not in ("SEM ROTULO", "SEM CAMPO"))
confere("preenche o objetivo em R$", preencher("Objetivo em R$", "600") not in ("SEM ROTULO", "SEM CAMPO"))
confere("clica em Calcular", clicar("Calcular"))
confere("a URL passa a ter o complemento e o objetivo", bool(esperar(lambda: "complemento=300" in js("location.search") and "objetivo=600" in js("location.search"), 60)), js("location.search"))
confere("a pagina recalcula: equilibrio R$ 2.500,00", bool(esperar(lambda: valor("equilibrio") == "R$ 2.500,00", 90)), valor("equilibrio"))
confere("falta vender R$ 1.500,00", valor("falta") == "R$ 1.500,00", valor("falta"))
confere("complemento R$ 300,00 na tela", valor("complemento") == "R$ 300,00", valor("complemento"))
confere("receita para o objetivo (antes dos tributos) R$ 3.500,00", valor("objetivo") == "R$ 3.500,00" and "antes dos tributos" in (rotulo("objetivo") or ""), [rotulo("objetivo"), valor("objetivo")])
confere("falta para o objetivo R$ 2.500,00", valor("falta-objetivo") == "R$ 2.500,00", valor("falta-objetivo"))
esperado = diaria_esperada(2500)
confere("a diaria passa a ser a do objetivo (2.500 dividido pelos dias restantes)", valor("diaria") == esperado, [valor("diaria"), esperado])
url_com_valores = js("location.search")
ir("/emporio/estatisticas" + url_com_valores)
confere("recarregada, a pagina mostra os mesmos numeros", esperar_o_equilibrio() and valor("equilibrio") == "R$ 2.500,00" and valor("falta") == "R$ 1.500,00" and valor("objetivo") == "R$ 3.500,00" and valor("falta-objetivo") == "R$ 2.500,00", [valor("equilibrio"), valor("falta"), valor("objetivo")])
campos = js("[document.getElementById('eq-complemento').value, document.getElementById('eq-objetivo').value]")
confere("os campos voltam preenchidos com o que estava no endereco", campos == ["300", "600"], campos)

# --- 3. Objetivo em % acima da margem ---------------------------------------------------------------------------------------------
passo("3. Objetivo em % da receita liquida acima da margem: 'nao comporta'")
ir(EQ)
esperar_o_equilibrio()
confere("preenche o objetivo em % (70)", preencher("Objetivo em % da receita líquida", "70") not in ("SEM ROTULO", "SEM CAMPO"))
confere("clica em Calcular", clicar("Calcular"))
confere("a URL leva o percentual", bool(esperar(lambda: "objetivo_pct=70" in js("location.search"), 60)), js("location.search"))
frase = esperar(lambda: (js("(document.querySelector('main [data-eq-nao-comporta]') || { innerText: '' }).innerText") or "").replace(NBSP, " ").strip(), 90)
confere("a frase de 'nao comporta' aparece (60,00% contra 70,00%)", frase == NAO_COMPORTA, frase)
confere("o equilibrio continua calculado (R$ 2.000,00)", valor("equilibrio") == "R$ 2.000,00", valor("equilibrio"))
confere("sem valor de objetivo no lugar da frase", valor("objetivo") is None, valor("objetivo"))
confere("a diaria e a do equilibrio (R$ 1.000,00 dividido pelos dias restantes)", valor("diaria") == diaria_esperada(1000), [valor("diaria"), diaria_esperada(1000)])

# --- 4. Mes passado ---------------------------------------------------------------------------------------------------------------
passo("4. Mes passado: o equilibrio do mes e a frase de mes encerrado")
ir(EQ + "&mes=" + MES_ANTERIOR)
confere("a aba do mes passado carregou", esperar_o_equilibrio(), texto_do_main()[:300])
confere("o titulo diz o mes passado", (MES_ANTERIOR[5:] + "/" + MES_ANTERIOR[:4]) in (js("(document.querySelector('main [data-eq-titulo]') || { innerText: '' }).innerText") or ""), texto_do_main()[:200])
confere("despesas fixas R$ 600,00", valor("fixas") == "R$ 600,00", valor("fixas"))
confere("receita liquida de equilibrio R$ 1.000,00 e falta R$ 500,00", valor("equilibrio") == "R$ 1.000,00" and valor("falta") == "R$ 500,00", [valor("equilibrio"), valor("falta")])
restantes, total = dias_restantes()
confere("zero dias comerciais restantes no mes passado", restantes == 0 and total > 0, rotulo("dias"))
confere("a diaria e a frase de mes encerrado, nao um valor", valor("diaria") == "O mês já terminou: não há dias restantes.", valor("diaria"))
confere("sem aviso de mes em curso no mes passado", js("!!document.querySelector('main [data-eq-avisos] [data-aviso=mes_em_curso]')") is False)
confere("C42: no mes passado, sem receita sem classificacao, o aviso dela nao aparece", js("!!document.querySelector('main [data-eq-avisos] [data-aviso=receitas_sem_classificacao]')") is False)

# --- 5. A DRE nao mudou ------------------------------------------------------------------------------------------------------------
passo("5. A DRE do mes de hoje tem os mesmos numeros depois das leituras")
ir(DRE)
esperar_a_dre()
confere("a DRE tem os mesmos numeros de antes", linhas_da_dre() == dre_antes, [linhas_da_dre(), dre_antes])

# --- 6. A nota e o link do cartao --------------------------------------------------------------------------------------------------
passo("6. A nota do cartao 'Ponto de equilibrio' da aba Resultado abre a aba Equilibrio")
ir(RESULTADO)
esperar(lambda: js("!!document.querySelector('main [data-nota-do-equilibrio]')") is True, 150)
nota = (js("(document.querySelector('main [data-nota-do-equilibrio]') || { innerText: '' }).innerText") or "").replace(NBSP, " ")
confere("a nota do cartao tem o texto da C140", "Conta rápida: só as despesas fixas do quadro e a margem das vendas. A aba Equilíbrio usa a DRE do mês e aceita complemento e objetivo." in nota, nota)
cartao = (js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Ponto de equilíbrio'); return h ? h.parentElement.innerText : ''; })()") or "").replace(NBSP, " ")
# O cartao segue na conta rapida dele (despesas fixas do quadro, margem das vendas): ele NAO mostra a conta da aba.
confere("o cartao segue com a conta rapida dele (margem usada 60%), sem os numeros da aba", "Quanto precisa vender no mês para cobrir as despesas fixas." in cartao and "Margem usada: 60%" in cartao and "R$ 2.000,00" not in cartao, cartao[:300])
href = js("(document.querySelector('main a[data-ver-equilibrio]') || { getAttribute: () => '' }).getAttribute('href')") or ""
confere("o link leva a aba, o mes e a loja do quadro", "aba=equilibrio" in href and ("mes=" + MES_DE_HOJE) in href and "escopo=loja" in href and "dre_loja=" in href, href)
js("document.querySelector('main a[data-ver-equilibrio]').click()")
confere("a aba Equilibrio abre", esperar_o_equilibrio(), texto_do_main()[:200])
confere("a URL esta na aba Equilibrio", "aba=equilibrio" in js("location.search"), js("location.search"))
confere("o titulo diz 'da loja E7 Loja' e o mes", "Equilíbrio da loja E7 Loja, " + hoje.strftime("%m/%Y") in (js("(document.querySelector('main [data-eq-titulo]') || { innerText: '' }).innerText") or ""), js("(document.querySelector('main [data-eq-titulo]') || { innerText: '' }).innerText"))
confere("os numeros da loja sao os mesmos: R$ 2.000,00 e falta R$ 1.000,00", valor("equilibrio") == "R$ 2.000,00" and valor("falta") == "R$ 1.000,00", [valor("equilibrio"), valor("falta")])

# --- 7. Celular --------------------------------------------------------------------------------------------------------------------
passo("7. Celular (390 px): a pagina nao rola de lado")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
ir(EQ + "&complemento=300&objetivo=600&objetivo_pct=70")
esperar_o_equilibrio()
confere("a aba Equilibrio nao rola de lado", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# ===================================================================================================================================
# A aba Estoque (Task 4). Valores do cenario: Racao 99.850 kg a R$ 4,00 (R$ 399.400,00, 100 kg vendidos no mes), Milho 200 kg a
# R$ 3,00 (R$ 600,00, ultima venda ha dois meses), Aveia 20 kg a R$ 5,00 (R$ 100,00, nunca vendeu), Sal em menos 3 kg e Farelo
# com 30 kg sem custo (os dois fora do total). Total do estoque R$ 400.100,00.
# ===================================================================================================================================
ESTOQUE = "/emporio/estatisticas?aba=estoque"
_m = hoje.replace(day=1)
_m = (_m - datetime.timedelta(days=1)).replace(day=1)
_m = (_m - datetime.timedelta(days=1)).replace(day=15)
ULTIMA_VENDA_DO_MILHO = _m.strftime("%d/%m/%Y")


def esperar_o_estoque(segundos=150):
    return bool(esperar(lambda: js("!!document.querySelector('main [data-estoque-totais] tr[data-total=total]')") is True, segundos))


def celula_do_estoque(produto, coluna):
    r = js("(() => { const c = document.querySelector('main tr[data-estoque-linha=" + '"' + produto + '"' + "] [data-col=" + coluna + "]'); return c ? c.innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").replace("\n", " ").strip()


def celula_dos_totais(chave, coluna):
    r = js("(() => { const c = document.querySelector('main [data-estoque-totais] tr[data-total" + chave + "] [data-col=" + coluna + "]'); return c ? c.innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").replace("\n", " ").strip()


def parado(produto, coluna, raiz="main"):
    r = js("(() => { const c = document.querySelector('" + raiz + " tr[data-parado=" + '"' + produto + '"' + "] [data-col=" + coluna + "]'); return c ? c.innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").replace("\n", " ").strip()


def milhar_br(x, casas=1):
    s = format(x, ",." + str(casas) + "f").replace(",", "X").replace(".", ",").replace("X", ".")
    return s[:-2] if s.endswith(",0") else s


passo("8. Estatisticas > Estoque: a aba, os totais e o valor de um produto")
ir(ESTOQUE)
confere("a aba Estoque carregou", esperar_o_estoque(), texto_do_main()[:300])
abas = js("Array.from(document.querySelectorAll('nav[aria-label=\"Abas das Estatísticas\"] a')).map(a => a.innerText.trim())") or []
confere("a aba Estoque vem logo depois de Itens", "Estoque" in abas and abas.index("Estoque") == abas.index("Itens") + 1, abas)
confere("o titulo diz o periodo do mes", "Estoque a custo, 01/" + hoje.strftime("%m/%Y") in (js("(document.querySelector('main [data-estoque-titulo]') || { innerText: '' }).innerText") or ""), texto_do_main()[:200])
confere("total da loja: valor R$ 400.100,00 (negativo e sem custo ficam fora)", celula_dos_totais("^=loja-", "valor") == "R$ 400.100,00", celula_dos_totais("^=loja-", "valor"))
confere("total geral: valor R$ 400.100,00 e CMV R$ 400,00 do periodo", celula_dos_totais("=total", "valor") == "R$ 400.100,00" and celula_dos_totais("=total", "cmv") == "R$ 400,00", [celula_dos_totais("=total", "valor"), celula_dos_totais("=total", "cmv")])
confere("o total conta 1 negativo e 1 sem custo fora do valor", celula_dos_totais("=total", "fora") == "1 negativo, 1 sem custo", celula_dos_totais("=total", "fora"))
confere("o valor do Milho e R$ 600,00 (200 kg a R$ 3,00)", celula_do_estoque("E7 Milho", "valor") == "R$ 600,00", celula_do_estoque("E7 Milho", "valor"))
confere("o estoque e o custo do Milho: 200 kg e R$ 3,00", celula_do_estoque("E7 Milho", "estoque") == "200 kg" and celula_do_estoque("E7 Milho", "custo") == "R$ 3,00", [celula_do_estoque("E7 Milho", "estoque"), celula_do_estoque("E7 Milho", "custo")])
confere("o valor da Racao e R$ 399.400,00", celula_do_estoque("E7 Racao", "valor") == "R$ 399.400,00", celula_do_estoque("E7 Racao", "valor"))
confere("as lacunas dizem o que ficou fora e que o estoque e o de hoje", "saldo negativo" in (js("(document.querySelector('main [data-estoque-lacunas]') || { innerText: '' }).innerText") or "") and "O estoque é o de hoje" in (js("(document.querySelector('main [data-estoque-lacunas]') || { innerText: '' }).innerText") or ""), js("(document.querySelector('main [data-estoque-lacunas]') || { innerText: '' }).innerText"))

passo("9. O produto com estoque negativo aparece com o selo e fora do total; o sem custo, com o selo dele")
confere("o Sal tem o selo 'saldo negativo' no lugar do valor", celula_do_estoque("E7 Sal", "valor") == "saldo negativo" and js("!!document.querySelector('main tr[data-estoque-linha=\"E7 Sal\"] [data-selo=negativo]')") is True, celula_do_estoque("E7 Sal", "valor"))
confere("o saldo do Sal e -3 kg", celula_do_estoque("E7 Sal", "estoque") == "-3 kg", celula_do_estoque("E7 Sal", "estoque"))
confere("o Farelo tem o selo 'sem custo' no lugar do valor, nunca R$ 0,00", celula_do_estoque("E7 Farelo", "valor") == "sem custo" and js("!!document.querySelector('main tr[data-estoque-linha=\"E7 Farelo\"] [data-selo=custo_ausente]')") is True, celula_do_estoque("E7 Farelo", "valor"))
confere("nenhuma linha de estoque mostra 'R$ 0,00' no valor", js("Array.from(document.querySelectorAll('main tr[data-estoque-linha] [data-col=valor]')).every(c => !/R\\$\\s*0,00/.test(c.innerText))") is True)

passo("10. A cobertura em dias de um produto")
esperada = hoje.day * 998.5
confere("a Racao cobre " + milhar_br(esperada) + " dias (99.850 kg, 100 kg em " + str(hoje.day) + " dias corridos)", celula_do_estoque("E7 Racao", "cobertura") == milhar_br(esperada) + " dias", [celula_do_estoque("E7 Racao", "cobertura"), milhar_br(esperada) + " dias"])
confere("o Milho nao vendeu no periodo: a frase 'sem venda no período', nunca 0 dia", celula_do_estoque("E7 Milho", "cobertura") == "sem venda no período", celula_do_estoque("E7 Milho", "cobertura"))

passo("11. 'Sem vendas' com a ultima venda e o capital parado")
secao = "main [data-estoque-sem-vendas]"
confere("Sem vendas lista o Milho e a Aveia, e so eles", js("Array.from(document.querySelectorAll('" + secao + " tr[data-parado]')).map(t => t.getAttribute('data-parado')).sort()") == ["E7 Aveia", "E7 Milho"], js("Array.from(document.querySelectorAll('" + secao + " tr[data-parado]')).map(t => t.getAttribute('data-parado'))"))
confere("C43: na aba Estoque o estoque parado termina com a unidade (200 kg e 20 kg)", parado("E7 Milho", "estoque", secao) == "200 kg" and parado("E7 Aveia", "estoque", secao) == "20 kg", [parado("E7 Milho", "estoque", secao), parado("E7 Aveia", "estoque", secao)])
confere("Milho: estoque 200 kg, ultima venda " + ULTIMA_VENDA_DO_MILHO + ", capital R$ 600,00", parado("E7 Milho", "estoque", secao) == "200 kg" and parado("E7 Milho", "ultima_venda", secao) == ULTIMA_VENDA_DO_MILHO and parado("E7 Milho", "capital", secao) == "R$ 600,00", [parado("E7 Milho", c, secao) for c in ("estoque", "ultima_venda", "dias_sem_vender", "ultima_compra", "custo_unitario", "capital")])
confere("Milho: os dias sem vender sao os de calendario ate hoje", parado("E7 Milho", "dias_sem_vender", secao) == str((hoje - _m).days), [parado("E7 Milho", "dias_sem_vender", secao), (hoje - _m).days])
confere("Aveia: 'Nunca vendeu', custo R$ 5,00 e capital R$ 100,00", parado("E7 Aveia", "ultima_venda", secao) == "Nunca vendeu" and parado("E7 Aveia", "custo_unitario", secao) == "R$ 5,00" and parado("E7 Aveia", "capital", secao) == "R$ 100,00", [parado("E7 Aveia", c, secao) for c in ("ultima_venda", "custo_unitario", "capital")])

passo("12. 'Produtos parados' dos relatorios tem as mesmas linhas")
ir("/emporio/estatisticas?aba=vendas")
esperar(lambda: js("!!document.querySelector('main tr[data-parado]')") is True, 150)
confere("o bloco 'Produtos parados' lista o Milho e a Aveia, e so eles", js("Array.from(document.querySelectorAll('main tr[data-parado]')).map(t => t.getAttribute('data-parado')).sort()") == ["E7 Aveia", "E7 Milho"], js("Array.from(document.querySelectorAll('main tr[data-parado]')).map(t => t.getAttribute('data-parado'))"))
confere("a regra do bloco cita o estoque positivo", "estoque positivo" in texto_do_main(), texto_do_main()[:200])
confere("Milho: ultima venda, dias e capital iguais aos da aba Estoque", parado("E7 Milho", "ultima_venda") == ULTIMA_VENDA_DO_MILHO and parado("E7 Milho", "dias_sem_vender") == str((hoje - _m).days) and parado("E7 Milho", "capital") == "R$ 600,00", [parado("E7 Milho", c) for c in ("ultima_venda", "dias_sem_vender", "capital")])
confere("Aveia: 'Nunca vendeu' e capital R$ 100,00", parado("E7 Aveia", "ultima_venda") == "Nunca vendeu" and parado("E7 Aveia", "capital") == "R$ 100,00", [parado("E7 Aveia", c) for c in ("ultima_venda", "capital")])
confere("C43: em 'Produtos parados' dos relatorios o estoque tem a unidade", parado("E7 Milho", "estoque") == "200 kg" and parado("E7 Aveia", "estoque") == "20 kg", [parado("E7 Milho", "estoque"), parado("E7 Aveia", "estoque")])
ini = hoje.replace(day=1).isoformat()
fim_mes = ((hoje.replace(day=28) + datetime.timedelta(days=4)).replace(day=1) - datetime.timedelta(days=1)).isoformat()
folha = js("fetch('/emporio/imprimir/relatorio/parados?de=" + ini + "&ate=" + fim_mes + "').then(async r => ({ s: r.status, t: await r.text() }))")
texto_folha = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", re.sub(r"<style.*?</style>", " ", folha["t"] or "", flags=re.S))).replace("&nbsp;", " ")
confere("a folha impressa 'Produtos parados' traz as colunas novas, o Milho com o capital e a Aveia 'Nunca vendeu'", folha["s"] == 200 and "Capital parado" in texto_folha and "E7 Milho" in texto_folha and "R$ 600,00" in texto_folha and "E7 Aveia" in texto_folha and "Nunca vendeu" in texto_folha and "E7 Racao" not in texto_folha, [folha["s"], texto_folha[:300]])

# C43: a folha aberta no navegador, na largura do A4 (794 px) e em modo de impressao: cada celula de estoque numa linha so.
cdp("Emulation.setDeviceMetricsOverride", width=794, height=1123, deviceScaleFactor=1, mobile=False)
cdp("Emulation.setEmulatedMedia", media="print")
js("window.__tibe_ir = 1; setTimeout(() => { location.href = " + repr(BASE + "/emporio/imprimir/relatorio/parados?de=" + ini + "&ate=" + fim_mes) + " }, 50)")
esperar(lambda: js("!window.__tibe_ir && document.readyState === 'complete' && !!document.querySelector('td.num')"), 150)
time.sleep(2)
na_folha = js("Array.from(document.querySelectorAll('tbody tr')).map(tr => { const td = tr.children[2]; if (!td) return null; const r = document.createRange(); r.selectNodeContents(td); const linhas = new Set(Array.from(r.getClientRects()).map(x => Math.round(x.top))); return [tr.children[0].innerText.trim(), td.innerText.replace(/\\u00a0/g, ' ').trim(), linhas.size]; }).filter(Boolean)") or []
print("   C43, folha A4 [produto, estoque, linhas de texto na celula]:", na_folha)
celulas = {n: (t, l) for n, t, l in na_folha}
confere("C43: na folha impressa o estoque parado tem a unidade (Milho 200 kg, Aveia 20 kg)", celulas.get("E7 Milho", ("",))[0] == "200 kg" and celulas.get("E7 Aveia", ("",))[0] == "20 kg", na_folha)
confere("C43: na folha A4 a celula de estoque nao quebra em duas linhas", len(na_folha) == 2 and all(l == 1 for _, _, l in na_folha), na_folha)
capture_screenshot("D:/ClaudeTemp/claude/s/495041603646/scratchpad/t16-c43-folha.png")
cdp("Emulation.setEmulatedMedia", media="")
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
ir("/emporio/estatisticas")
esperar(lambda: "Produtos parados no período" in texto_do_main(), 150)
confere("a Visao geral conta 2 produtos parados", "Produtos parados no período 2" in re.sub(r"\s+", " ", texto_do_main()), re.sub(r"\s+", " ", texto_do_main())[:300])

passo("13. Celular (390 px): a aba Estoque nao rola de lado")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
ir(ESTOQUE)
esperar_o_estoque()
confere("a pagina da aba Estoque nao rola de lado (as tabelas rolam por dentro)", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

passo("14. Objetivo ilegivel no endereco: a pagina avisa e o campo fica fora da conta")
ir(EQ + "&objetivo=abc")
confere("a aba carregou com objetivo=abc", esperar_o_equilibrio(), texto_do_main()[:300])
aviso_ilegivel = js("(document.querySelector('main [data-eq-ilegiveis]') || { innerText: '' }).innerText") or ""
confere("o aviso diz que nao leu o objetivo e que ele ficou de fora", "Não consegui ler o objetivo no endereço; ele ficou de fora da conta." in aviso_ilegivel, aviso_ilegivel)
confere("sem objetivo na conta: nenhum valor de objetivo, e o equilibrio segue calculado", valor("objetivo") is None and valor("equilibrio") == "R$ 2.000,00", [valor("objetivo"), valor("equilibrio")])
ir(EQ)
confere("sem texto ilegivel, nenhum aviso de leitura", esperar_o_equilibrio() and js("!!document.querySelector('main [data-eq-ilegiveis]')") is False)
