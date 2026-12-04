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
