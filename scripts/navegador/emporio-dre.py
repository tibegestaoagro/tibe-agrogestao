# Validacao viva da Entrega 7a do Meu Emporio (a DRE, o seletor Empresa da aba Resultado e Configuracoes > Resultados; C127 de
# .superpowers/sdd/2026-12-03-emporio-mestre-entrega-7a-dre-e-configuracoes) pela tela:
#
#   1. Dono abre Estatisticas > DRE (competencia, consolidada): valor bruto R$ 1.500,00, CMV R$ 600,00 e despesas fixas
#      R$ 400,00; a deducao diz "nao informado" (nunca R$ 0,00), as linhas seguintes levam a marca "sem a deducao", as
#      lacunas estao no topo e a nota da DRE esta na tela; Imprimir e Exportar planilha existem
#   2. Expandir as despesas fixas mostra os subcentros (Ocupacao > Aluguel R$ 300,00 e Energia R$ 100,00)
#   3. Clicar num valor abre a origem: R$ 400,00 lista os dois lancamentos, com o link para cada um; o valor de um
#      subcentro lista so o dele
#   4. Exportar planilha baixa o CSV com as linhas (separador ;, decimal com virgula, "nao informado" na deducao)
#   5. Trocar para Caixa muda as linhas: Resultado de caixa no lugar do lucro, Entradas de vendas R$ 1.500,00 e, depois do
#      resultado, "Entre empresas" separado ("Fora do resultado")
#   6. O escopo "Uma empresa" mostra so a empresa escolhida (R$ 500,00 na Dois)
#   7. Aba Resultado: a nota "Este quadro conta so as despesas fixas..." e o seletor Empresa mudam o quadro (a loja da
#      Dois sai da lista Loja por loja)
#   8. Configuracoes > Resultados: tudo "a definir com a Agromax"; o Dono grava a deducao de 5% (a recusa de 150% fica
#      embaixo do campo) e a vigencia aparece
#   9. A DRE da empresa Um passa a mostrar a receita liquida R$ 950,00 SEM a marca; a consolidada segue marcada (a Dois
#      nao tem regra)
#  10. Dias comerciais e limites da ABC: a recusa (B maior que 99) fica embaixo do campo; salvo, o "a definir" some
#  11. Feriado: cadastra, a data repetida e recusada pelo servidor embaixo do campo Data, remove; safra: cadastra, o
#      fim antes do inicio e recusado embaixo do campo, remove
#  12. Papeis: o Financeiro ve e muda a secao; o Gestor nao a ve, so ve a DRE de loja e nao tem o seletor Empresa
#  13. Celular (390 px): a DRE e a secao Resultados nao rolam de lado
#
# Valores do cenario: ver o cabecalho de scripts/_cenario-emporio-dre.ts.
#
# cenario: scripts/_cenario-emporio-dre.ts
# sessao: dono dr-dono@teste.local
# sessao: fin dr-fin@teste.local
# sessao: gestor dr-gestor@teste.local
import datetime

NBSP = chr(160)
DRE = "/emporio/estatisticas?aba=dre"
RESULTADO = "/emporio/estatisticas?aba=resultado"
CONFIG = "/emporio/configuracoes"
NOTA_DA_DRE = "A DRE conta todas as despesas pelo subcentro. O quadro da aba Resultado conta só as despesas fixas, por isso os resultados diferem."
NOTA_DO_RESULTADO = "Este quadro conta só as despesas fixas. A DRE, na aba ao lado, conta todas."
A_DEFINIR = "a definir com a Agromax"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


hoje = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).date()
DIA_DO_FERIADO = (hoje + datetime.timedelta(days=20)).isoformat()
INICIO_DA_SAFRA = (hoje + datetime.timedelta(days=30)).isoformat()
FIM_DA_SAFRA = (hoje + datetime.timedelta(days=200)).isoformat()
FIM_ANTES_DO_INICIO = (hoje + datetime.timedelta(days=10)).isoformat()


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def tem_linha(chave):
    return bool(js("!!document.querySelector('main tr[data-linha=" + '"' + chave + '"' + "]')"))


def valor(chave):
    """O texto da coluna Valor da linha da DRE, ou None se a linha nao existe."""
    r = js("(() => { const tr = document.querySelector('main tr[data-linha=" + '"' + chave + '"' + "]'); return tr ? tr.querySelector('[data-valor]').innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").strip()


def ordem_das_linhas():
    return js("Array.from(document.querySelectorAll('main tbody tr[data-linha]')).map(tr => tr.dataset.linha)") or []


def esperar_a_dre(chave="valor_bruto", segundos=120):
    return bool(esperar(lambda: tem_linha(chave), segundos))


def quantas_marcas():
    return js("document.querySelectorAll('main [data-sem-deducoes]').length")


def clicar_ate_abrir(js_do_clique, segundos=60):
    """Clica ate o painel abrir (antes de hidratar o clique nao faz nada)."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js(js_do_clique)
        time.sleep(2)
    return painel_aberto()


def abrir_no_cartao(aria, rotulo):
    return clicar_ate_abrir("(() => { const a = document.querySelector('main [aria-label=" + '"' + aria + '"' + "]'); const b = a && Array.from(a.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")


def abrir_pelo_botao(rotulo):
    return clicar_ate_abrir("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")


def enviar_e_esperar_fechar(segundos=60):
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), segundos))


def fechar_painel():
    js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|cancelar/i.test(x.innerText + ' ' + (x.getAttribute('aria-label') || ''))); if (b) b.click(); })()")
    esperar(lambda: not painel_aberto(), 8)


def secao_resultados():
    return (js("(() => { const s = document.getElementById('resultados'); return s ? s.innerText : ''; })()") or "").replace(NBSP, " ")


def empresas():
    return {c["name"]: c["id"] for c in ((api("GET", "/api/v1/emporio/companies").get("body") or {}).get("data") or [])}


def linhas_da_tabela_de_lojas():
    return js("Array.from(document.querySelectorAll('main section')).filter(s => (s.querySelector('h2') || { innerText: '' }).innerText.trim() === 'Loja por loja').flatMap(s => Array.from(s.querySelectorAll('tbody tr')).map(tr => tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\n/g, ' '))) ") or []


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. A DRE de competencia, consolidada ------------------------------------------------------------------------
passo("1. Dono abre Estatisticas > DRE: os numeros do cenario e o que falta escrito")
entrar("dono")
ir(DRE)
confere("a DRE carregou", esperar_a_dre(), texto_do_main()[:300])
abas = js("Array.from(document.querySelectorAll('nav[aria-label=\"Abas das Estatísticas\"] a')).map(a => a.innerText.trim())") or []
confere("a aba DRE vem depois de Resultado, Itens e Estoque", "Resultado" in abas and abas[abas.index("Resultado"):abas.index("Resultado") + 4] == ["Resultado", "Itens", "Estoque", "DRE"], abas)
confere("o titulo diz competencia e consolidada", "DRE de competência consolidada" in texto_do_main(), texto_do_main()[:300])
confere("a nota da DRE esta na tela", NOTA_DA_DRE in texto_do_main(), texto_do_main()[:400])
confere("valor bruto R$ 1.500,00", valor("valor_bruto") == "R$ 1.500,00", valor("valor_bruto"))
confere("CMV R$ 600,00", valor("cmv") == "R$ 600,00", valor("cmv"))
confere("despesas fixas R$ 400,00", valor("despesas_fixas") == "R$ 400,00", valor("despesas_fixas"))
confere("a deducao diz 'não informado' escrito, nunca R$ 0,00", valor("deducoes") == "não informado", valor("deducoes"))
confere("nenhuma linha mostra R$ 0,00 no lugar do que falta", "R$ 0,00" not in (valor("deducoes") or "") and "R$ 0,00" not in (valor("lucro_liquido") or ""), [valor("deducoes"), valor("lucro_liquido")])
confere("o lucro liquido tambem diz 'não informado' (regime nao informado)", valor("lucro_liquido") == "não informado", valor("lucro_liquido"))
confere("as linhas depois da deducao levam a marca 'sem a dedução'", quantas_marcas() >= 15, quantas_marcas())
confere("a legenda explica a marca e manda para Configuracoes", "foram calculadas sem a dedução" in texto_do_main() and "Configurações" in texto_do_main(), texto_do_main()[-500:])
lacunas = (js("(() => { const l = document.querySelector('main [data-dre-lacunas]'); return l ? l.innerText : ''; })()") or "").replace(NBSP, " ")
confere("o bloco de lacunas esta no topo e cita a deducao e o regime", "Dedução sobre a venda não informada" in lacunas and "Regime de impostos não informado" in lacunas, lacunas[:300])
confere("o bloco de lacunas vem antes da tabela", js("(() => { const l = document.querySelector('main [data-dre-lacunas]'); const t = document.querySelector('main table'); return !!l && !!t && !!(l.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING); })()") is True)
confere("os botoes Imprimir e Exportar planilha existem", js("Array.from(document.querySelectorAll('main button')).filter(b => ['Imprimir', 'Exportar planilha'].includes(b.innerText.trim())).length") == 2)

# --- 2. Subcentros ----------------------------------------------------------------------------------------------------
passo("2. Expandir as despesas fixas mostra os subcentros")
confere("antes de abrir, os subcentros nao estao a vista", js("(() => { const d = document.querySelector('main tr[data-linha=\"despesas_fixas\"] details'); return !!d && d.open === false; })()") is True)
js("document.querySelector('main tr[data-linha=\"despesas_fixas\"] summary').click()")
time.sleep(0.8)
sub = (js("(() => { const u = document.querySelector('main [data-subcentros=\"despesas_fixas\"]'); return u && u.getBoundingClientRect().height > 0 ? u.innerText : ''; })()") or "").replace(NBSP, " ")
confere("os subcentros aparecem com grupo e valor", "Ocupação › Aluguel" in sub and "R$ 300,00" in sub and "Ocupação › Energia" in sub and "R$ 100,00" in sub, sub)

# --- 3. A origem --------------------------------------------------------------------------------------------------------
passo("3. Clicar num valor abre a lista da origem")
js("document.querySelector('main tr[data-linha=\"despesas_fixas\"] [data-valor] a').click()")
confere("a origem abre embaixo do quadro", bool(esperar(lambda: js("!!document.querySelector('main [data-dre-origem=\"despesas_fixas\"]')"), 60)), texto_do_main()[-300:])
origem = (js("(() => { const o = document.querySelector('main [data-dre-origem]'); return o ? o.innerText : ''; })()") or "").replace(NBSP, " ")
confere("a origem de R$ 400,00 lista os dois lancamentos", "Aluguel do mês" in origem and "Conta de energia" in origem and "2 itens" in origem, origem[:400])
confere("cada lancamento tem o link Abrir para a tela dele", js("Array.from(document.querySelectorAll('main [data-dre-origem] a')).filter(a => (a.getAttribute('href') || '').startsWith('/emporio/financeiro/lancamentos/')).length") == 2)
confere("a origem tem o link para fechar", "Fechar a origem" in origem, origem[:200])
ir(DRE)
esperar_a_dre()
js("document.querySelector('main tr[data-linha=\"despesas_fixas\"] summary').click()")
time.sleep(0.5)
js("document.querySelector('main [data-subcentros=\"despesas_fixas\"] a').click()")
esperar(lambda: js("!!document.querySelector('main [data-dre-origem=\"despesas_fixas\"]')"), 60)
origem = (js("(() => { const o = document.querySelector('main [data-dre-origem]'); return o ? o.innerText : ''; })()") or "").replace(NBSP, " ")
confere("o valor de um subcentro lista so os lancamentos dele", "Aluguel" in origem and "Conta de energia" not in origem and "1 item" in origem, origem[:300])

# --- 4. Exportar planilha ---------------------------------------------------------------------------------------------
passo("4. Exportar planilha baixa o CSV com as linhas")
js("(() => { window.__csv = null; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__csv = b; return o(b); }; return 1; })()")
confere("clicou em Exportar planilha", clicar("Exportar planilha"))
csv = esperar(lambda: js("window.__csv ? window.__csv.text() : null"), 15) or ""
confere("o CSV comeca pelo cabecalho Linha;Valor;Percentual", csv.lstrip(chr(0xFEFF)).startswith("Linha;Valor;Percentual"), csv[:80])
confere("o CSV traz o valor bruto com virgula e sem milhar", "Valor bruto;1500,00;" in csv, csv[:300])
linhas_csv = csv.splitlines()
confere("o CSV traz a deducao como 'não informado', sem a marca (a linha da deducao nao leva)", "(-) Deduções sobre a venda: não informado;não informado;" in linhas_csv, [l for l in linhas_csv if "Deduções" in l])
confere("o CSV traz uma linha completa com valor e percentual", "Valor bruto;1500,00;100,00" in linhas_csv and "Lucro bruto (sem a dedução);900,00;60,00" in linhas_csv, linhas_csv[:12])
confere("o CSV traz o valor negativo com sinal e vírgula", "(+/-) Resultado financeiro (sem a dedução);-50,00;-3,33" in linhas_csv, [l for l in linhas_csv if "financeiro" in l])
confere("o CSV traz os subcentros recuados", "    Ocupação > Aluguel;300,00;" in csv, [l for l in csv.splitlines() if "Aluguel" in l])

# --- 5. Caixa ---------------------------------------------------------------------------------------------------------
passo("5. Trocar para Caixa muda as linhas")
ir(DRE)
esperar_a_dre()
js("Array.from(document.querySelectorAll('nav[aria-label=\"Regime da DRE\"] a')).find(a => a.innerText.trim() === 'Caixa').click()")
confere("as linhas de caixa aparecem", esperar_a_dre("resultado_caixa", 120), texto_do_main()[:300])
confere("o titulo diz DRE de caixa", "DRE de caixa consolidada" in texto_do_main(), texto_do_main()[:200])
confere("as linhas de competencia sairam", not tem_linha("valor_bruto") and not tem_linha("lucro_liquido"), ordem_das_linhas())
confere("entradas de vendas R$ 1.500,00", valor("entradas_vendas") == "R$ 1.500,00", valor("entradas_vendas"))
ordem = ordem_das_linhas()
confere("'Entre empresas' vem depois do resultado de caixa", "entre_empresas" in ordem and ordem.index("entre_empresas") == ordem.index("resultado_caixa") + 1, ordem)
confere("'Entre empresas' esta separado, sob 'Fora do resultado'", js("(() => { const s = document.querySelector('main tr[data-separador=\"fora-do-resultado\"]'); const e = document.querySelector('main tr[data-linha=\"entre_empresas\"]'); return !!s && !!e && s.nextElementSibling === e; })()") is True)
confere("a nota da DRE vale tambem em caixa", NOTA_DA_DRE in texto_do_main())
js("(() => { window.__csv = null; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__csv = b; return o(b); }; return 1; })()")
confere("clicou em Exportar planilha em caixa", clicar("Exportar planilha"))
csv_caixa = esperar(lambda: js("window.__csv ? window.__csv.text() : null"), 15) or ""
linhas_caixa = csv_caixa.splitlines()
confere("o CSV de caixa marca a linha Entre empresas como fora do resultado", any(l.startswith("Entre empresas (fora do resultado);") for l in linhas_caixa), [l for l in linhas_caixa if "Entre" in l])
confere("em caixa nao ha a marca nem a lacuna de deducao", quantas_marcas() == 0 and "Dedução sobre a venda" not in texto_do_main(), quantas_marcas())

# --- 6. Escopo: uma empresa ---------------------------------------------------------------------------------------------
passo("6. O escopo 'Uma empresa' mostra so a empresa escolhida")
ir(DRE)
esperar_a_dre()
confere("escolhe o escopo Uma empresa", escolher("Escopo", "Uma empresa") is True)
esperar(lambda: js("!!document.getElementById('dre-empresa')"), 60)
confere("escolhe a empresa DR Empresa Dois", escolher("Empresa", "DR Empresa Dois") is True)
esperar(lambda: valor("valor_bruto") == "R$ 500,00", 90)
confere("a DRE da Dois tem valor bruto R$ 500,00", valor("valor_bruto") == "R$ 500,00", valor("valor_bruto"))
confere("o titulo traz o nome da empresa", "DRE de competência da empresa DR Empresa Dois" in texto_do_main(), texto_do_main()[:200])

# --- 7. Aba Resultado: nota e seletor Empresa --------------------------------------------------------------------------
passo("7. Aba Resultado: a nota e o seletor Empresa mudam o quadro")
ir(RESULTADO)
esperar(lambda: "Loja por loja" in texto_do_main(), 120)
confere("a nota do quadro esta na aba Resultado", NOTA_DO_RESULTADO in texto_do_main(), texto_do_main()[:300])
lojas_antes = linhas_da_tabela_de_lojas()
confere("sem empresa, Loja por loja lista as duas lojas", any("DR Loja Um" in l for l in lojas_antes) and any("DR Loja Dois" in l for l in lojas_antes), lojas_antes)
confere("o seletor Empresa esta ao lado da Loja", js("!!document.getElementById('filtro-empresa')") is True)
confere("escolhe a empresa DR Empresa Um", escolher("Empresa", "DR Empresa Um") is True)
esperar(lambda: not any("DR Loja Dois" in l for l in linhas_da_tabela_de_lojas()) and any("DR Loja Um" in l for l in linhas_da_tabela_de_lojas()), 90)
lojas_depois = linhas_da_tabela_de_lojas()
confere("com a empresa Um, so a loja da Um fica no quadro", any("DR Loja Um" in l for l in lojas_depois) and not any("DR Loja Dois" in l for l in lojas_depois), lojas_depois)
confere("a loja da Um segue com R$ 1.000,00 de vendas", any("R$ 1.000,00" in l for l in lojas_depois), lojas_depois)
confere("a empresa vai na URL", "empresa=" in js("location.search"), js("location.search"))

# --- 8. Configuracoes > Resultados: a deducao de 5% ----------------------------------------------------------------
passo("8. Configuracoes > Resultados: o Dono grava a deducao de 5%")
ir(CONFIG)
esperar(lambda: "Resultados" in secao_resultados(), 120)
sr = secao_resultados()
confere("a secao Resultados esta na tela", "Regime de impostos e dedução" in sr and "Feriados" in sr and "Safras" in sr, sr[:300])
confere("sem nada gravado, tudo diz 'a definir com a Agromax'", sr.count(A_DEFINIR) >= 5, sr.count(A_DEFINIR))
confere("o regime da empresa Um esta a definir", "Regime e dedução: " + A_DEFINIR in sr, sr[:400])
confere("abre o painel Regime e dedução da Um", abrir_no_cartao("Regime de DR Empresa Um", "Definir"), painel()[:200])
confere("o painel diz que a regra vale a partir do dia 1 do mes", "primeiro dia do mês" in painel() and "Sempre o dia 1 do mês" in painel(), painel()[:400])
confere("escolhe o regime Simples Nacional", escolher("Regime de impostos", "Simples Nacional") is True)
preencher("Dedução sobre a venda (%)", "150")
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Dedução sobre a venda (%)"), 30)
confere("150% e recusado embaixo do campo da deducao", bool(recusa) and "0% e 100%" in recusa, recusa)
confere("o painel segue aberto", painel_aberto())
preencher("Dedução sobre a venda (%)", "5")
confere("com 5% grava e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
confere("o cartao da Um passa a mostrar a regra que vale hoje", bool(esperar(lambda: "Vale hoje: Simples Nacional, dedução de 5%." in secao_resultados(), 60)), secao_resultados()[:500])
confere("a vigencia aparece na lista, a partir do dia 1", js("!!document.querySelector('#resultados [data-vigencia=\"" + hoje.replace(day=1).isoformat() + "\"]')") is True, secao_resultados()[:600])
sr = secao_resultados()
confere("a Dois segue a definir", sr.count("Regime e dedução: " + A_DEFINIR) == 1, sr.count("Regime e dedução: " + A_DEFINIR))
# Uma vigencia gravada como "nao informado" e sem deducao e o neutro da C127: nao e regra vigente.
neutra = api("PUT", "/api/v1/emporio/settings/tax-regimes", {"company_id": empresas().get("DR Empresa Dois", ""), "valid_from": hoje.replace(day=1).isoformat(), "regime": "nao_informado", "sales_deduction_pct": None})
confere("grava para a Dois uma vigencia 'nao informado' sem deducao", neutra["status"] == 200, str(neutra)[:200])
ir(CONFIG)
esperar(lambda: "Resultados" in secao_resultados(), 120)
sr = secao_resultados()
confere("a vigencia neutra da Dois continua mostrando 'a definir', nao 'Vale hoje'", sr.count("Regime e dedução: " + A_DEFINIR) == 1 and sr.count("Vale hoje:") == 1, sr[:700])

# --- 9. A DRE sem a marca -----------------------------------------------------------------------------------------------
passo("9. A DRE da empresa Um mostra a receita liquida sem a marca")
ids = empresas()
confere("achou as duas empresas pela API", "DR Empresa Um" in ids and "DR Empresa Dois" in ids, ids)
ir(DRE + "&escopo=empresa&empresa=" + ids.get("DR Empresa Um", ""))
esperar_a_dre()
confere("a deducao agora e R$ 50,00 (5% de R$ 1.000,00)", valor("deducoes") == "R$ 50,00", valor("deducoes"))
confere("a receita liquida e R$ 950,00", valor("receita_liquida") == "R$ 950,00", valor("receita_liquida"))
confere("nenhuma linha leva a marca 'sem a dedução'", quantas_marcas() == 0, quantas_marcas())
confere("a legenda da marca sumiu", "foram calculadas sem a dedução" not in texto_do_main())
confere("as lacunas da deducao e do regime sumiram", "Dedução sobre a venda não informada" not in texto_do_main() and "Regime de impostos não informado" not in texto_do_main(), texto_do_main()[:400])
confere("o lucro liquido agora tem valor (regime informado)", valor("lucro_liquido") not in (None, "não informado"), valor("lucro_liquido"))
ir(DRE)
esperar_a_dre()
confere("a consolidada segue com a deducao 'não informado' (a Dois nao tem regra)", valor("deducoes") == "não informado" and quantas_marcas() >= 15, [valor("deducoes"), quantas_marcas()])

# --- 10. Dias comerciais e curva ABC -------------------------------------------------------------------------------------
passo("10. Dias comerciais e limites da curva ABC")
ir(CONFIG)
esperar(lambda: "Dias comerciais" in secao_resultados(), 120)
cal = (js("(() => { const c = document.querySelector('#resultados [data-calendario]'); return c ? c.innerText : ''; })()") or "").replace(NBSP, " ")
confere("o calendario neutro mostra segunda a sexta, A 80% e B 95%, a definir", "segunda a sexta" in cal and "Classe A até 80%, classe B até 95%" in cal and cal.count(A_DEFINIR) == 2, cal)
confere("abre o painel dos dias comerciais", clicar_ate_abrir("(() => { const h = Array.from(document.querySelectorAll('#resultados h3')).find(x => x.innerText.trim() === 'Dias comerciais e curva ABC'); const b = h && Array.from(h.parentElement.querySelectorAll('button')).find(x => x.innerText.trim() === 'Mudar'); if (b) b.click(); })()"), painel()[:200])
preencher("Limite da classe B (%)", "120")
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Limite da classe B (%)"), 30)
confere("120% e recusado embaixo do campo do limite B", bool(recusa) and "1 a 99" in recusa, recusa)
confere("o painel segue aberto", painel_aberto())
preencher("Limite da classe A (%)", "70")
preencher("Limite da classe B (%)", "90")
confere("com 70 e 90 grava e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
cal = ""
esperar(lambda: "Classe A até 70%, classe B até 90%" in (js("(() => { const c = document.querySelector('#resultados [data-calendario]'); return c ? c.innerText : ''; })()") or ""), 60)
cal = (js("(() => { const c = document.querySelector('#resultados [data-calendario]'); return c ? c.innerText : ''; })()") or "").replace(NBSP, " ")
confere("os limites novos aparecem e o limite deixa de ser 'a definir'", "Classe A até 70%, classe B até 90%" in cal and cal.count(A_DEFINIR) == 1, cal)

# --- 11. Feriado e safra ---------------------------------------------------------------------------------------------------
passo("11. Feriado e safra: cadastrar, a recusa embaixo do campo, remover")
confere("sem feriado, a tela diz 'a definir'", js("!!document.querySelector('#resultados [data-feriados-vazio]')") is True)
confere("abre o painel Novo feriado", abrir_pelo_botao("Novo feriado"), painel()[:200])
preencher("Data", DIA_DO_FERIADO)
preencher("Nome", "Feriado de teste")
confere("cadastra o feriado e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
confere("o feriado aparece, para todas as lojas", bool(esperar(lambda: js("!!document.querySelector('#resultados [data-feriado=\"Feriado de teste\"]')"), 60)), secao_resultados()[-400:])
confere("abre o painel Novo feriado de novo", abrir_pelo_botao("Novo feriado"), painel()[:200])
preencher("Data", DIA_DO_FERIADO)
preencher("Nome", "Outro nome no mesmo dia")
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Data"), 40)
confere("a data repetida e recusada pelo servidor, embaixo do campo Data", bool(recusa) and "Já existe um feriado" in recusa, recusa)
confere("o painel segue aberto", painel_aberto())
fechar_painel()
if painel_aberto():
    ir(CONFIG)
    esperar(lambda: "Feriados" in secao_resultados(), 120)
confere("remove o feriado pela confirmacao", clicar_ate_abrir("(() => { const b = Array.from(document.querySelectorAll('#resultados [data-feriado=\"Feriado de teste\"] button')).find(x => x.innerText.trim() === 'Remover'); if (b) b.click(); })()"), painel()[:200])
clicar("Remover feriado")
confere("o feriado sai da lista", bool(esperar(lambda: js("!document.querySelector('#resultados [data-feriado=\"Feriado de teste\"]')"), 60)), secao_resultados()[-300:])
confere("abre o painel Nova safra", abrir_pelo_botao("Nova safra"), painel()[:200])
preencher("Nome", "Safra DR")
preencher("Começa em", INICIO_DA_SAFRA)
preencher("Termina em", FIM_ANTES_DO_INICIO)
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Termina em"), 30)
confere("o fim antes do inicio e recusado embaixo do campo Termina em", bool(recusa) and "antes do início" in recusa, recusa)
preencher("Termina em", FIM_DA_SAFRA)
confere("com as datas certas cadastra e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
confere("a safra aparece na lista", bool(esperar(lambda: js("!!document.querySelector('#resultados [data-safra=\"Safra DR\"]')"), 60)), secao_resultados()[-300:])
confere("remove a safra pela confirmacao", clicar_ate_abrir("(() => { const b = Array.from(document.querySelectorAll('#resultados [data-safra=\"Safra DR\"] button')).find(x => x.innerText.trim() === 'Remover'); if (b) b.click(); })()"), painel()[:200])
clicar("Remover safra")
confere("a safra sai da lista", bool(esperar(lambda: js("!document.querySelector('#resultados [data-safra=\"Safra DR\"]')"), 60)), secao_resultados()[-300:])

# --- 12. Papeis -------------------------------------------------------------------------------------------------------------
passo("12. Papeis: o Financeiro ve e muda; o Gestor nao ve a secao")
entrar("fin")
ir(CONFIG)
esperar(lambda: js("!!document.getElementById('resultados')"), 120)
confere("o Financeiro ve a secao Resultados com os botoes Definir", js("!!document.getElementById('resultados')") is True and js("Array.from(document.querySelectorAll('#resultados button')).filter(b => b.innerText.trim() === 'Definir').length") == 2)
entrar("gestor")
ir(CONFIG)
esperar(lambda: js("!!document.querySelector('main h1')"), 60)
confere("o Gestor nao ve a secao Resultados", js("!document.getElementById('resultados')") is True, js("location.pathname"))
ir(RESULTADO)
esperar(lambda: js("!!document.querySelector('main h1')"), 60)
time.sleep(2)
confere("o Gestor, na aba Resultado, nao tem o seletor Empresa", js("!document.getElementById('filtro-empresa')") is True)
ir(DRE)
esperar_a_dre()
confere("o Gestor so escolhe o escopo 'Uma loja'", (js("(document.getElementById('dre-escopo') || { innerText: '' }).innerText") or "").strip() == "Uma loja", js("(document.getElementById('dre-escopo') || { innerText: '' }).innerText"))
confere("o Gestor ve a DRE da loja dele (R$ 1.000,00 de valor bruto)", valor("valor_bruto") == "R$ 1.000,00", valor("valor_bruto"))
confere("o titulo traz a loja", "DRE de competência da loja DR Loja Um" in texto_do_main(), texto_do_main()[:200])

# --- 13. Celular -------------------------------------------------------------------------------------------------------------
passo("13. Celular (390 px): a DRE e a secao Resultados nao rolam de lado")
entrar("dono")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
ir(DRE)
esperar_a_dre()
confere("a DRE nao rola de lado", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
ir(CONFIG)
esperar(lambda: js("!!document.getElementById('resultados')"), 120)
confere("a secao Resultados nao rola de lado", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
