# Validacao viva da Entrega 6a do Meu Emporio (fechamento financeiro do mes por empresa; C105, C111 e C113 de
# .superpowers/sdd/2026-12-03-emporio-mestre-entrega-6a-fechamento-financeiro/decisoes-e-restricoes.md) pela tela:
#
#   1. Dono abre Dinheiro > Fechamentos: o mes passado esta "Aberto" e tem o botao "Fechar o financeiro"
#   2. Dono fecha o mes passado pela previa: o painel mostra o resumo (FE Banco, saldo no fim R$ 1.000,00) e as
#      pendencias (movimento sem conciliar); confirmando, a linha passa a "Fechado ... por FE Dono" e o botao vira Reabrir
#   3. Recebimento de fiado com "Data em que caiu" no mes fechado: a recusa aparece EMBAIXO do campo da data, com o
#      painel aberto; com a data de hoje o mesmo recebimento passa
#   4. Reabrir pede o motivo (sem motivo, a recusa fica embaixo do campo Motivo); com motivo o mes volta a "Aberto" e o
#      historico do mes guarda o fechamento, a reabertura e o motivo
#   5. Dono, Equipe: as quatro caixas do Financeiro vem marcadas; desmarcar "Fechar o financeiro" grava (a API confere)
#   6. As duas permissoes sao independentes (Fechar e Reabrir, cada uma pela sua): so Fechar negado ve Reabrir e nao ve Fechar;
#      so Reabrir negado ve Fechar e nao ve Reabrir; com as duas, ve os dois
#   7. Celular (390 px): a tela Fechamentos nao rola de lado
#   Entrega 6b (fechamento economico, C120):
#   8. Dono fecha o resultado do mes passado pela previa (resumo por loja e pendencias a vista)
#   9. A aba Resultado do mes fechado mostra o aviso do retrato e a nota das listas; a do mes corrente nao
#  10. Cancelar uma venda do mes fechado mostra a recusa (PERIODO_FECHADO) no painel
#  11. Reabrir o resultado pede o motivo; o aviso some e o financeiro segue fechado
#  12. O Financeiro com "Fechar o resultado" desmarcado nao ve o botao
#  13. C39: o Gestor de parte das lojas ve o aviso do retrato em Estatisticas (todas as lojas dele fechadas, e "X de Y")
#  (C40, nos passos 2 e 7: pendencia no singular; a coluna Resultado visivel em 390 px)
#
# Valores no cabecalho do cenario: FE Banco recebe R$ 1.000,00 no dia 10 do mes passado (sem conferir); a gerencia da
# FE Loja recebe R$ 300,00 no dia 12 (a previa mostra o cartao dela, Q587); FE Maria tem um fiado de R$ 200,00.
# O "mes passado" vem do relogio.
#
# cenario: scripts/_cenario-emporio-fechamento.ts
# sessao: dono fe-dono@teste.local
# sessao: fin fe-fin@teste.local
# sessao: gestor fe-gestor@teste.local
# sessao: gestor2 fe-gestor2@teste.local
import datetime

NBSP = chr(160)
FECHAMENTOS = "/emporio/financeiro/fechamentos"
RECEBER = "/emporio/fiado"
EQUIPE = "/emporio/equipe"
CAMPO_DATA = "Data em que caiu"
CAIXA_FECHAR = "Fechar o financeiro: FE Financeiro"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
hoje = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).date()
primeiro_deste_mes = hoje.replace(day=1)
ultimo_do_passado = primeiro_deste_mes - datetime.timedelta(days=1)
MES = ultimo_do_passado.strftime("%Y-%m")
MES_TEXTO = MESES[ultimo_do_passado.month - 1] + " de " + str(ultimo_do_passado.year)
# O ultimo dia do mes passado: a data da baixa so vai 31 dias para tras, e um dia fixo (o 20) cai fora no fim do mes.
DIA_NO_MES_FECHADO = ultimo_do_passado.isoformat()
HOJE = hoje.isoformat()


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def linha_do_mes():
    return (js("(() => { const tr = document.querySelector('main tr[data-mes=" + '"' + MES + '"' + "]'); return tr ? tr.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def conteudo_da_linha_do_mes():
    """textContent: inclui o historico dentro do <details> fechado."""
    return (js("(() => { const tr = document.querySelector('main tr[data-mes=" + '"' + MES + '"' + "]'); return tr ? tr.textContent : ''; })()") or "").replace(NBSP, " ")


def botoes_da_linha_do_mes():
    return js("(() => { const tr = document.querySelector('main tr[data-mes=" + '"' + MES + '"' + "]'); return tr ? Array.from(tr.querySelectorAll('button')).map(b => b.innerText.trim()) : null; })()") or []


def clicar_na_linha_do_mes(rotulo, segundos=60):
    """Clica no botao `rotulo` da linha do mes passado, repetindo ate o painel abrir (antes de hidratar o clique nao faz nada)."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const tr = document.querySelector('main tr[data-mes=" + '"' + MES + '"' + "]'); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


def abrir_pela_linha(trecho, rotulo, segundos=60):
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho) + ") && Array.from(tr.querySelectorAll('button')).some(b => b.innerText.trim() === " + repr(rotulo) + ")); if (r) Array.from(r.querySelectorAll('button')).find(b => b.innerText.trim() === " + repr(rotulo) + ").click(); })()")
        time.sleep(2)
    return painel_aberto()


def enviar_e_esperar_fechar(segundos=60):
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), segundos))


def caixa(aria):
    return js("(() => { const i = document.querySelector('main input[type=checkbox][aria-label=" + '"' + aria + '"' + "]'); return i ? i.checked : null; })()")


def clicar_caixa(aria):
    js("(() => { const i = document.querySelector('main input[type=checkbox][aria-label=" + '"' + aria + '"' + "]'); if (i) i.click(); })()")


def negadas_do_financeiro():
    r = api("GET", "/api/v1/emporio/team")
    usuarios = ((r.get("body") or {}).get("data") or {}).get("users") or []
    return next((u.get("emporio_close_denied") for u in usuarios if u.get("email") == "fe-fin@teste.local"), None)


def espera_a_linha_do_mes(trecho, segundos=60):
    return bool(esperar(lambda: trecho in linha_do_mes(), segundos))


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. A tela e o menu ------------------------------------------------------------------------------------
passo("1. Dono abre Dinheiro > Fechamentos: o mes passado esta Aberto, com o botao Fechar o financeiro")
entrar("dono")
ir("/emporio")
abrir_subgrupos()
confere("o menu do Dono tem Fechamentos", FECHAMENTOS in menu(), menu())
ir(FECHAMENTOS)
esperar(lambda: MES_TEXTO in texto_do_main(), 60)
confere("a tela abre com o titulo Fechamentos", titulo_da_tela() == "Fechamentos", titulo_da_tela())
confere("o mes passado esta na lista, Aberto", MES_TEXTO in linha_do_mes() and "Aberto" in linha_do_mes(), linha_do_mes())
confere("a linha tem o botao Fechar o financeiro", "Fechar o financeiro" in botoes_da_linha_do_mes(), botoes_da_linha_do_mes())

# --- 2. Fechar pela previa ---------------------------------------------------------------------------------
passo("2. Dono fecha o mes passado pela previa: resumo e pendencias a vista")
confere("abre o painel Fechar o financeiro", clicar_na_linha_do_mes("Fechar o financeiro"), texto_do_main()[:200])
esperar(lambda: "Resumo do mês" in painel(), 90)
confere("o painel traz o titulo com o mes", ("Fechar o financeiro de " + MES_TEXTO) in painel(), painel()[:200])
confere("o resumo mostra a conta FE Banco com o saldo no fim R$ 1.000,00", "FE Banco" in painel() and "Saldo no fim R$ 1.000,00" in painel(), painel()[:500])
cartoes = [c.replace(NBSP, " ") for c in (js("Array.from(document.querySelectorAll('[role=dialog] section[aria-label=\"Resumo do mês\"] li')).map(li => li.innerText.replace(/\\s+/g, ' ').trim())") or [])]
da_gerencia = [c for c in cartoes if c.startswith("Com a gerência: FE Loja")]
confere("o resumo tem o cartao Com a gerência: FE Loja (Q587)", len(da_gerencia) == 1, cartoes)
confere("nesse cartao, Saldo no fim R$ 300,00", len(da_gerencia) == 1 and "Saldo no fim R$ 300,00" in da_gerencia[0], da_gerencia or cartoes)
confere("as pendencias mostram o movimento sem conciliar","Pendências" in painel() and "sem conciliar" in painel(), painel()[:700])
pendencias = js("Array.from(document.querySelectorAll('[role=dialog] ul li')).map(li => li.innerText.replace(/\\s+/g, ' ').trim()).filter(t => t.includes('sem conciliar'))") or []
confere("C40: com uma pendencia o painel diz '1 movimento sem conciliar', no singular", len(pendencias) == 1 and pendencias[0].startswith("1 movimento sem conciliar, somando"), pendencias)
confere("o painel avisa que a pendencia nao impede", "não impedem" in painel(), painel()[-200:])
confere("o fechamento confirma e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
espera_a_linha_do_mes("Fechado")
confere("a linha passa a Fechado, por FE Dono", "Fechado" in linha_do_mes() and "por FE Dono" in linha_do_mes(), linha_do_mes())
confere("o botao vira Reabrir", "Reabrir" in botoes_da_linha_do_mes() and "Fechar o financeiro" not in botoes_da_linha_do_mes(), botoes_da_linha_do_mes())

# --- 3. A recusa embaixo do campo da data -------------------------------------------------------------------
passo("3. Recebimento com data no mes fechado: a recusa fica embaixo do campo da data")
ir(RECEBER)
esperar(lambda: "FE Maria" in texto_do_main(), 60)
confere("abre o painel Receber do fiado de FE Maria", abrir_pela_linha("FE Maria", "Receber"), texto_do_main()[:200])
preencher("Valor recebido (R$)", "50,00")
escolher("Loja que recebe", "FE Loja")
escolher("Como o cliente pagou", "PIX (entra na conta PIX da loja)")
time.sleep(2)
confere("o painel tem o campo da data", erro_do_campo(CAMPO_DATA) == "" and ("Data em que caiu" in painel()), painel()[:300])
preencher(CAMPO_DATA, DIA_NO_MES_FECHADO)
enviar_painel()
recusa = esperar(lambda: erro_do_campo(CAMPO_DATA), 40)
confere("a recusa fica embaixo do campo da data, com o mes e a frase", bool(recusa) and MES_TEXTO in recusa and "está fechado" in recusa, recusa)
confere("o painel segue aberto", painel_aberto())
preencher(CAMPO_DATA, HOJE)
confere("com a data de hoje o mesmo recebimento passa", enviar_e_esperar_fechar(), painel()[:300])

# --- 4. Reabrir pede o motivo --------------------------------------------------------------------------------
passo("4. Reabrir pede o motivo")
ir(FECHAMENTOS)
esperar(lambda: "Reabrir" in botoes_da_linha_do_mes(), 60)
confere("abre o painel Reabrir", clicar_na_linha_do_mes("Reabrir"), texto_do_main()[:200])
enviar_painel()
sem_motivo = esperar(lambda: erro_do_campo("Motivo"), 40)
confere("sem motivo, a recusa fica embaixo do campo Motivo", bool(sem_motivo) and "motivo" in sem_motivo.lower(), sem_motivo)
confere("o painel segue aberto", painel_aberto())
preencher("Motivo", "Faltou lancar uma conta do mes")
confere("com motivo, reabre e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
espera_a_linha_do_mes("Aberto")
confere("o mes volta a Aberto, com o botao Fechar", "Aberto" in linha_do_mes() and "Fechar o financeiro" in botoes_da_linha_do_mes(), [linha_do_mes(), botoes_da_linha_do_mes()])
historico = conteudo_da_linha_do_mes()
confere("o historico do mes guarda o fechamento, a reabertura e o motivo", "Histórico (1)" in historico and "Reaberto em" in historico and "Faltou lancar uma conta do mes" in historico, historico[:400])

# --- 5. Equipe: as caixas ------------------------------------------------------------------------------------
passo("5. Dono, Equipe: as quatro caixas do Financeiro, marcadas de inicio; desmarcar grava")
ir(EQUIPE)
esperar(lambda: "FE Financeiro" in texto_do_main(), 60)
confere("a coluna Fechar o mes aparece", "fechar o mês" in texto_do_main().lower(), texto_do_main()[:300])
confere("as quatro caixas vem marcadas",
        all(caixa(r + ": FE Financeiro") is True for r in ("Fechar o financeiro", "Reabrir o financeiro", "Fechar o resultado", "Reabrir o resultado")),
        [caixa(r + ": FE Financeiro") for r in ("Fechar o financeiro", "Reabrir o financeiro", "Fechar o resultado", "Reabrir o resultado")])
clicar_caixa(CAIXA_FECHAR)
confere("a API guarda a negada fechar_financeiro", bool(esperar(lambda: negadas_do_financeiro() == ["fechar_financeiro"], 40)), negadas_do_financeiro())
ir(EQUIPE)
esperar(lambda: caixa(CAIXA_FECHAR) is not None, 60)
confere("depois de recarregar, a caixa segue desmarcada e as outras marcadas", caixa(CAIXA_FECHAR) is False and caixa("Reabrir o financeiro: FE Financeiro") is True, [caixa(CAIXA_FECHAR), caixa("Reabrir o financeiro: FE Financeiro")])

# --- 6. O Financeiro sem a permissao -------------------------------------------------------------------------
passo("6. As duas permissoes sao independentes: Fechar e Reabrir aparecem cada uma pela sua")
# O Dono fecha o mes passado de novo (pela API, com a sessao dele): a linha do mes passado passa a ter Reabrir, e o
# mes de antes (aberto) segue com Fechar. Assim as duas permissoes aparecem em linhas diferentes.
anterior = ultimo_do_passado.replace(day=1) - datetime.timedelta(days=1)
MES_ANTERIOR = anterior.strftime("%Y-%m")
empresas = {c["name"]: c["id"] for c in ((api("GET", "/api/v1/emporio/companies").get("body") or {}).get("data") or [])}
fechou = api("POST", "/api/v1/emporio/finance/period-closes", {"company_id": empresas.get("FE Empresa", ""), "month": MES})
confere("o Dono fecha o mes passado de novo, pela API", fechou["status"] == 201, str(fechou)[:200])


def botoes_do_mes(mes):
    return js("(() => { const tr = document.querySelector('main tr[data-mes=" + '"' + mes + '"' + "]'); return tr ? Array.from(tr.querySelectorAll('button')).map(b => b.innerText.trim()) : null; })()") or []


def ver_como_financeiro():
    entrar("fin")
    ir(FECHAMENTOS)
    esperar(lambda: MES_TEXTO in texto_do_main() and "Fechado" in linha_do_mes(), 60)


# A: so "fechar o financeiro" negado (o estado em que a Equipe da secao 5 deixou o Financeiro)
ver_como_financeiro()
confere("o Financeiro abre a tela", titulo_da_tela() == "Fechamentos" and "Fechado" in linha_do_mes(), [titulo_da_tela(), linha_do_mes()])
confere("A. so com 'fechar' negado: NAO ve Fechar em nenhum mes", js("Array.from(document.querySelectorAll('main button')).filter(b => b.innerText.trim() === 'Fechar o financeiro').length") == 0)
confere("A. so com 'fechar' negado: o mes aberto de antes nao tem botao", "Fechar o financeiro" not in botoes_do_mes(MES_ANTERIOR), botoes_do_mes(MES_ANTERIOR))
confere("A. so com 'fechar' negado: VE Reabrir no mes fechado", "Reabrir" in botoes_do_mes(MES), botoes_do_mes(MES))

# B: so "reabrir o financeiro" negado (pela API do Dono: a caixa da Equipe ja foi provada na secao 5)
entrar("dono")
ir(EQUIPE)
esperar(lambda: caixa(CAIXA_FECHAR) is not None, 60)
clicar_caixa(CAIXA_FECHAR)
confere("o Dono marca Fechar de novo: a API volta ao padrao (nenhuma negada)", bool(esperar(lambda: negadas_do_financeiro() == [], 40)), negadas_do_financeiro())
usuarios = ((api("GET", "/api/v1/emporio/team").get("body") or {}).get("data") or {}).get("users") or []
id_do_fin = next((u["id"] for u in usuarios if u.get("email") == "fe-fin@teste.local"), "")
negou = api("PATCH", "/api/v1/emporio/team/" + id_do_fin + "/close-permissions", {"denied": ["reabrir_financeiro"]})
confere("o Dono nega so 'reabrir o financeiro'", negou["status"] == 200 and negadas_do_financeiro() == ["reabrir_financeiro"], str(negou)[:200])
ver_como_financeiro()
confere("B. so com 'reabrir' negado: VE Fechar no mes aberto", "Fechar o financeiro" in botoes_do_mes(MES_ANTERIOR), botoes_do_mes(MES_ANTERIOR))
confere("B. so com 'reabrir' negado: NAO ve Reabrir no mes fechado", "Reabrir" not in botoes_do_mes(MES), botoes_do_mes(MES))

# C: as duas permissoes
entrar("dono")
volta = api("PATCH", "/api/v1/emporio/team/" + id_do_fin + "/close-permissions", {"denied": []})
confere("o Dono devolve as duas permissoes", volta["status"] == 200 and negadas_do_financeiro() == [], str(volta)[:200])
ver_como_financeiro()
confere("C. com as duas: VE Fechar no mes aberto e Reabrir no mes fechado", "Fechar o financeiro" in botoes_do_mes(MES_ANTERIOR) and "Reabrir" in botoes_do_mes(MES), [botoes_do_mes(MES_ANTERIOR), botoes_do_mes(MES)])

# --- 7. Celular ----------------------------------------------------------------------------------------------
passo("7. Celular (390 px): a tela nao rola de lado")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
ir(FECHAMENTOS)
esperar(lambda: MES_TEXTO in texto_do_main(), 60)
confere("sem rolagem horizontal na pagina", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
# C40: a tabela rola de lado dentro da caixa dela; a celula Resultado existe na tela e cabe nos 390 px depois de rolar.
celula = "document.querySelector('main tr[data-mes=" + '"' + MES + '"' + "]').children[2]"
cabecalho = js("(() => { const th = Array.from(document.querySelectorAll('main thead th')).find(x => x.textContent.trim() === 'Resultado'); return th ? th.getBoundingClientRect().width : -1; })()")
confere("C40: em 390 px o cabecalho 'Resultado' esta visivel", cabecalho > 0, cabecalho)
medida = js("(() => { const td = " + celula + "; td.scrollIntoView({ inline: 'nearest', block: 'center' }); const r = td.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width), td.innerText.replace(/\\s+/g, ' ').trim(), document.documentElement.scrollWidth]; })()")
print("   C40, celula Resultado do mes em 390 px [esquerda, direita, largura, texto, largura da pagina]:", medida)
confere("C40: em 390 px a celula 'Resultado' do mes esta visivel, com o estado do resultado", bool(medida) and medida[2] > 0 and medida[0] >= 0 and medida[1] <= 390 and "Aberto" in medida[3], medida)
confere("C40: depois de rolar a tabela a pagina segue sem rolar de lado", bool(medida) and medida[4] <= 390, medida)
capture_screenshot("D:/ClaudeTemp/claude/s/495041603646/scratchpad/t16-c40-390.png")
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 8. Fechar o resultado pela previa (Entrega 6b, C120) ------------------------------------------------------------
passo("8. Dono fecha o resultado do mes passado pela previa: resumo por loja e pendencias a vista")
entrar("dono")
ir(FECHAMENTOS)
esperar(lambda: "Fechar o resultado" in botoes_da_linha_do_mes(), 60)
confere("a linha do mes tem Fechar o resultado, e a frase de que nao estava disponivel sumiu", "Fechar o resultado" in botoes_da_linha_do_mes() and "ainda não está disponível" not in texto_do_main(), [botoes_da_linha_do_mes(), texto_do_main()[-200:]])
confere("abre o painel Fechar o resultado", clicar_na_linha_do_mes("Fechar o resultado"), texto_do_main()[:200])
esperar(lambda: "Resumo do mês" in painel(), 90)
confere("o painel traz o titulo com o mes", ("Fechar o resultado de " + MES_TEXTO) in painel(), painel()[:200])
confere("o resumo mostra a loja FE Loja com as vendas do mes (R$ 300,00)", "Loja: FE Loja" in painel() and "Vendas R$ 300,00" in painel(), painel()[:600])
confere("o resumo traz margem, despesas fixas, perdas e resultado", all(x in painel() for x in ("Margem", "Despesas fixas", "Perdas", "Resultado R$")), painel()[:600])
confere("as pendencias estao a vista e o painel avisa que nao impedem", "Pendências" in painel() and "não impedem" in painel(), painel()[-300:])
confere("o fechamento do resultado confirma e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
espera_a_linha_do_mes("Reabrir o resultado")
confere("a linha passa a ter Reabrir o resultado e perde o Fechar o resultado", "Reabrir o resultado" in botoes_da_linha_do_mes() and "Fechar o resultado" not in botoes_da_linha_do_mes(), botoes_da_linha_do_mes())
confere("a coluna Resultado diz Fechado por FE Dono", linha_do_mes().count("Fechado") >= 2 and linha_do_mes().count("por FE Dono") >= 2, linha_do_mes())

# --- 9. A aba Resultado: o aviso do retrato ----------------------------------------------------------------------
passo("9. A aba Resultado do mes fechado mostra o aviso do retrato; a do mes corrente nao")
RESULTADO_DO_MES = "/emporio/estatisticas?aba=resultado&de=" + MES + "-01&ate=" + ultimo_do_passado.isoformat()
RESULTADO_DE_HOJE = "/emporio/estatisticas?aba=resultado&de=" + primeiro_deste_mes.isoformat() + "&ate=" + HOJE
AVISO = "está fechado (retrato de"
NOTA_DAS_LISTAS = "Estas listas são calculadas agora; o quadro acima é o retrato do fechamento."
ir(RESULTADO_DO_MES)
esperar(lambda: "Resultado de FE Loja" in texto_do_main() or "Resultado das suas lojas" in texto_do_main(), 90)
confere("o mes fechado mostra o aviso com o mes e quem fechou", ("O resultado de " + MES_TEXTO + " está fechado (retrato de") in texto_do_main() and "por FE Dono" in texto_do_main(), texto_do_main()[:400])
confere("o aviso diz que os numeros nao mudam ate reabrir", "Estes números não mudam até alguém reabrir o mês." in texto_do_main(), texto_do_main()[:400])
confere("embaixo das listas, a nota de que elas sao calculadas agora", NOTA_DAS_LISTAS in texto_do_main(), texto_do_main()[-300:])
ir(RESULTADO_DE_HOJE)
esperar(lambda: "Resultado de FE Loja" in texto_do_main() or "Resultado das suas lojas" in texto_do_main(), 90)
confere("o mes corrente nao tem aviso nem a nota das listas", AVISO not in texto_do_main() and NOTA_DAS_LISTAS not in texto_do_main(), texto_do_main()[:300])

# --- 10. Cancelar uma venda do mes fechado -----------------------------------------------------------------------
passo("10. Cancelar uma venda do mes com o resultado fechado: a recusa aparece no painel")
vendas_lista = (api("GET", "/api/v1/emporio/sales?per_page=100").get("body") or {}).get("data") or []
id_da_venda = next((v["id"] for v in vendas_lista if v.get("customer_name") == "FE Joao"), "")
confere("achou a venda do FE Joao (mes passado)", bool(id_da_venda), str(vendas_lista)[:200])
ir("/emporio/vendas/" + id_da_venda)
esperar(lambda: "Cancelar venda" in texto_do_main(), 60)


def abrir_cancelar_venda(segundos=60):
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === 'Cancelar venda'); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


confere("abre o painel Cancelar venda", abrir_cancelar_venda(), texto_do_main()[:200])
preencher("Motivo", "Teste do fechamento do resultado")
enviar_painel()
recusa_da_venda = esperar(lambda: ("está fechado" in painel()) and painel(), 40)
confere("a recusa diz que o resultado do mes esta fechado", bool(recusa_da_venda) and ("O resultado de " + MES_TEXTO) in painel(), painel()[:400])
confere("o painel segue aberto", painel_aberto())

# --- 11. Reabrir o resultado --------------------------------------------------------------------------------------
passo("11. Reabrir o resultado pede o motivo, e o aviso some")
ir(FECHAMENTOS)
esperar(lambda: "Reabrir o resultado" in botoes_da_linha_do_mes(), 60)
confere("abre o painel Reabrir o resultado", clicar_na_linha_do_mes("Reabrir o resultado"), texto_do_main()[:200])
confere("o painel e o do resultado", ("Reabrir o resultado de " + MES_TEXTO) in painel(), painel()[:200])
enviar_painel()
sem_motivo_eco = esperar(lambda: erro_do_campo("Motivo"), 40)
confere("sem motivo, a recusa fica embaixo do campo Motivo", bool(sem_motivo_eco) and "motivo" in sem_motivo_eco.lower(), sem_motivo_eco)
preencher("Motivo", "Faltou lancar uma despesa fixa")
confere("com motivo, reabre o resultado e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
espera_a_linha_do_mes("Fechar o resultado")
confere("o botao volta a Fechar o resultado, sem Reabrir o resultado", "Fechar o resultado" in botoes_da_linha_do_mes() and "Reabrir o resultado" not in botoes_da_linha_do_mes(), botoes_da_linha_do_mes())
confere("o financeiro segue fechado (os dois tipos sao independentes)", "Reabrir" in botoes_da_linha_do_mes(), botoes_da_linha_do_mes())
ir(RESULTADO_DO_MES)
esperar(lambda: "Resultado de FE Loja" in texto_do_main() or "Resultado das suas lojas" in texto_do_main(), 90)
confere("o aviso do retrato sumiu da aba Resultado", AVISO not in texto_do_main() and NOTA_DAS_LISTAS not in texto_do_main(), texto_do_main()[:300])

# --- 11b. Previa que falha: o botao de confirmar fica desabilitado -------------------------------------------------
passo("11b. Se a previa falha, o painel avisa e o botao de confirmar fica desabilitado")
ir(FECHAMENTOS)
esperar(lambda: "Fechar o resultado" in botoes_da_linha_do_mes(), 60)
js("(() => { const f = window.fetch; window.fetch = (u, ...r) => String(u).includes('period-closes/preview') ? Promise.resolve(new Response(JSON.stringify({ error: { message: 'falha forcada pelo roteiro' } }), { status: 500, headers: { 'Content-Type': 'application/json' } })) : f(u, ...r); })()")
confere("abre o painel Fechar o resultado com a previa forcada a falhar", clicar_na_linha_do_mes("Fechar o resultado"), texto_do_main()[:200])
esperar(lambda: "Não consegui montar a prévia" in painel(), 60)
confere("o painel avisa que nao montou a previa e diz como tentar de novo", "Não consegui montar a prévia" in painel() and "Feche e abra o painel de novo" in painel(), painel()[:400])
confere("o botao de confirmar esta desabilitado", js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && d.querySelector('button[type=submit]'); return !!b && b.disabled; })()") is True, painel()[-200:])
ir(FECHAMENTOS)

# --- 12. O Financeiro sem a permissao de fechar o resultado -------------------------------------------------------
passo("12. Financeiro com 'Fechar o resultado' desmarcado nao ve o botao")
ver_como_financeiro()
confere("controle: com a permissao, o Financeiro ve Fechar o resultado", "Fechar o resultado" in botoes_do_mes(MES), botoes_do_mes(MES))
entrar("dono")
negou_eco = api("PATCH", "/api/v1/emporio/team/" + id_do_fin + "/close-permissions", {"denied": ["fechar_economico"]})
confere("o Dono nega so 'fechar o resultado'", negou_eco["status"] == 200 and negadas_do_financeiro() == ["fechar_economico"], str(negou_eco)[:200])
ver_como_financeiro()
confere("sem a permissao, o Financeiro NAO ve Fechar o resultado em mes nenhum", js("Array.from(document.querySelectorAll('main button')).filter(b => b.innerText.trim() === 'Fechar o resultado').length") == 0, [botoes_do_mes(MES), botoes_do_mes(MES_ANTERIOR)])
confere("e segue vendo Fechar o financeiro no mes aberto", "Fechar o financeiro" in botoes_do_mes(MES_ANTERIOR), botoes_do_mes(MES_ANTERIOR))
entrar("dono")
api("PATCH", "/api/v1/emporio/team/" + id_do_fin + "/close-permissions", {"denied": []})

# --- 13. C39: o Gestor de parte das lojas ---------------------------------------------------------------------------
passo("13. C39: Gestor de parte das lojas ve o aviso do retrato na aba Resultado das Estatisticas")


def dado(resposta):
    return ((resposta.get("body") or {}).get("data")) or {}


def lojas_por_nome():
    return {l["name"]: l["id"] for l in ((api("GET", "/api/v1/emporio/establishments").get("body") or {}).get("data") or [])}


# Uma segunda loja da FE Empresa (fecha junto) e uma loja de outra empresa (fica aberta).
api("POST", "/api/v1/emporio/establishments", {"name": "FE Filial", "company_id": empresas.get("FE Empresa", "")})
api("POST", "/api/v1/emporio/companies", {"name": "FE Outra"})
outra = {c["name"]: c["id"] for c in ((api("GET", "/api/v1/emporio/companies").get("body") or {}).get("data") or [])}.get("FE Outra", "")
api("POST", "/api/v1/emporio/establishments", {"name": "FE Outra Loja", "company_id": outra})
lojas = lojas_por_nome()
usuarios = dado(api("GET", "/api/v1/emporio/team")).get("users") or []
g1 = next((u["id"] for u in usuarios if u.get("email") == "fe-gestor@teste.local"), "")
g2 = next((u["id"] for u in usuarios if u.get("email") == "fe-gestor2@teste.local"), "")
vinculos = [
    api("PUT", "/api/v1/emporio/establishments/" + lojas.get("FE Loja", "") + "/users", {"user_ids": [g1, g2]}),
    api("PUT", "/api/v1/emporio/establishments/" + lojas.get("FE Filial", "") + "/users", {"user_ids": [g1]}),
    api("PUT", "/api/v1/emporio/establishments/" + lojas.get("FE Outra Loja", "") + "/users", {"user_ids": [g2]}),
]
confere("criou as lojas extras e ligou os dois Gestores (um sem FE Outra Loja, outro sem FE Filial)", bool(g1) and bool(g2) and all(v["status"] == 200 for v in vinculos), [lojas, [v["status"] for v in vinculos]])


def aba_resultado_do_gestor(sessao):
    entrar(sessao)
    ir(RESULTADO_DO_MES)
    esperar(lambda: "Resultado das suas lojas" in texto_do_main(), 90)
    return texto_do_main()


antes = aba_resultado_do_gestor("gestor")
confere("controle: antes de fechar, o Gestor ve 'Resultado das suas lojas' sem aviso de fechado", "Resultado das suas lojas" in antes and "fechado" not in antes, antes[:400])
entrar("dono")
ir(FECHAMENTOS)
fechou = api("POST", "/api/v1/emporio/finance/period-closes", {"company_id": empresas.get("FE Empresa", ""), "month": MES, "kind": "economico"})
confere("o Dono fecha o resultado do mes passado da FE Empresa, pela API", fechou["status"] == 201, str(fechou)[:200])
todas_fechadas = aba_resultado_do_gestor("gestor")
confere("C39: com todas as lojas dele fechadas, o Gestor de parte das lojas ve o aviso do retrato, com quem fechou", ("O resultado de " + MES_TEXTO + " está fechado (retrato de") in todas_fechadas and "por FE Dono" in todas_fechadas, todas_fechadas[:500])
parte = aba_resultado_do_gestor("gestor2")
confere("C39: com so parte das lojas dele fechada, o aviso diz '1 de 2 lojas com o resultado fechado.'", "1 de 2 lojas com o resultado fechado." in parte and "está fechado (retrato de" not in parte, parte[:500])

fim()
