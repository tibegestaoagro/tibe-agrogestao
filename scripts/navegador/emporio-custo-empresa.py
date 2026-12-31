# Validacao viva da Entrega 7d do Meu Emporio (o custo medio por empresa; C145 de
# .superpowers/sdd/2026-12-04-emporio-mestre-entrega-7d-custo-por-empresa) pela tela:
#
#   1. Configuracoes > Resultados > Custo medio, com a chave em "loja": o modo, a frase de que o passado nao muda, a previa
#      com o custo das duas lojas da empresa (R$ 10,00 e R$ 20,00) e o da empresa (R$ 15,00); sem aviso de empresa unica
#   1b. O Gerente geral le a secao do custo medio, sem botao de troca e sem regime, calendario, feriados e safras (Q675)
#   2. A pagina Estoque de cada loja mostra o custo da loja, na coluna "Custo"
#   3. "Ligar custo por empresa", com a confirmacao, muda o modo; a pagina Estoque passa a mostrar "Custo medio da empresa"
#      com o MESMO custo (R$ 15,00) nas duas lojas
#   4. "Voltar para custo por loja", com a confirmacao, volta os custos (R$ 10,00 e R$ 20,00) e o rotulo "Custo"
#   5. O Historico mostra as duas trocas
#   6. Conta com uma empresa so: o aviso aparece, e a troca continua disponivel (o aviso nao bloqueia)
#   7. Celular (390 px): a seccao nao faz a pagina rolar de lado
#
# Valores do cenario: ver o cabecalho de scripts/_cenario-emporio-custo-empresa.ts.
#
# cenario: scripts/_cenario-emporio-custo-empresa.ts
# sessao: dono ce-dono@teste.local
# sessao: solo ce-solo@teste.local
# sessao: gerente ce-gerente@teste.local
import re

NBSP = chr(160)
CONFIG = "/emporio/configuracoes"
AVISO = "Todas as lojas estão na mesma empresa: cadastre as empresas antes de ligar."
# Para provar o roteiro nos dois sentidos: esconder o aviso na tela (custo-medio-secao.tsx) e ver o passo 1 e o 6 reprovarem.

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def esperar_a_secao(segundos=150):
    return bool(esperar(lambda: js("!!document.querySelector('main [data-custo-medio] [data-custo-modo]')") is True, segundos))


def modo():
    return js("(document.querySelector('main [data-custo-modo]') || { getAttribute: () => null }).getAttribute('data-custo-modo')")


def celula(seletor):
    r = js("(() => { const c = document.querySelector(" + repr(seletor) + "); return c ? c.innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").replace("\n", " ").strip()


def previa_loja(loja):
    return celula("main [data-custo-medio] tr[data-custo-loja=" + '"' + loja + '"' + "] [data-col=custo-loja]")


def previa_empresa():
    return celula("main [data-custo-medio] [data-custo-da-empresa] [data-col=custo-empresa]")


def rotulo_do_botao():
    return js("(() => { const b = Array.from(document.querySelectorAll('main [data-custo-medio] button')).find(x => /custo por (empresa|loja)/.test(x.innerText)); return b ? b.innerText.trim() : null; })()")


def abrir_e_confirmar(rotulo):
    """Abre o dialogo pelo gatilho e confirma pelo botao DENTRO do dialogo (o gatilho e o botao tem o mesmo texto)."""
    abriu = js("(() => { const b = Array.from(document.querySelectorAll('main [data-custo-medio] button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()")
    esperar(lambda: js("!!document.querySelector('[role=dialog]')") is True, 20)
    frase = (js("(document.querySelector('[role=dialog]') || { innerText: '' }).innerText") or "").replace(NBSP, " ")
    clicou = js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()")
    return bool(abriu), frase, bool(clicou)


def custo_do_estoque(loja_id, produto):
    """(rotulo da coluna de custo, texto da celula do produto) da pagina Estoque da loja."""
    ir("/emporio/estoque?aba=tudo&loja=" + loja_id)
    esperar(lambda: js("!!Array.from(document.querySelectorAll('main td')).find(c => c.innerText.includes(" + repr(produto) + "))") is True, 150)
    r = js(
        "(() => { const t = Array.from(document.querySelectorAll('main table')).find(x => Array.from(x.querySelectorAll('th')).some(h => /^custo/i.test(h.innerText.trim())));"
        " if (!t) return null; const ths = Array.from(t.querySelectorAll('th')); const i = ths.findIndex(h => /^custo/i.test(h.innerText.trim()));"
        " const tr = Array.from(t.querySelectorAll('tbody tr')).find(x => x.cells[0].innerText.includes(" + repr(produto) + "));"
        " return tr ? [ths[i].innerText.trim(), tr.cells[i].innerText] : [ths[i].innerText.trim(), null]; })()"
    )
    if not r:
        return None, None
    return r[0].capitalize() if r[0].isupper() else r[0], (None if r[1] is None else r[1].replace(NBSP, " ").replace("\n", " ").strip())


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. A secao com a chave em "loja" -------------------------------------------------------------------------------------------
passo("1. Configuracoes > Resultados > Custo medio: o modo, a frase e a previa")
entrar("dono")
ir(CONFIG)
confere("a secao Custo medio carregou", esperar_a_secao(), texto_do_main()[:300])
principal = texto_do_main()
confere("o modo atual e 'Por loja'", modo() == "loja" and "Modo atual: Por loja" in principal, [modo(), principal[:200]])
confere("a frase de que o passado nao muda", "O custo das vendas passadas não muda; a troca vale para o que acontecer depois." in principal)
confere("a previa mostra o custo da primeira loja (R$ 10,00)", (previa_loja("CE MOC") or "").startswith("R$ 10,00"), previa_loja("CE MOC"))
confere("a previa mostra o custo da segunda loja (R$ 20,00)", (previa_loja("CE BLOCO B") or "").startswith("R$ 20,00"), previa_loja("CE BLOCO B"))
confere("a previa mostra o custo da empresa (R$ 15,00)", (previa_empresa() or "").startswith("R$ 15,00"), previa_empresa())
confere("a previa mostra a diferenca em relacao a loja", "diferença de até" in (previa_empresa() or ""), previa_empresa())
confere("a empresa sem estoque diz que nao tem produto", "Nenhum produto com estoque nesta empresa." in principal)
confere("o botao oferece ligar o custo por empresa", rotulo_do_botao() == "Ligar custo por empresa", rotulo_do_botao())
confere("com duas empresas NAO aparece o aviso de empresa unica", js("!!document.querySelector('main [data-custo-uma-empresa]')") is False and AVISO not in principal)

# --- 1b. O Gerente geral (Q675) -------------------------------------------------------------------------------------------------
SECOES_DO_DONO = ["Regime de impostos e dedução", "Dias comerciais e curva ABC", "Feriados", "Safras"]


def subtitulos():
    return js("Array.from(document.querySelectorAll('main h3')).map(h => h.textContent.trim())") or []


passo("1b. O Gerente geral le o custo medio, sem trocar a chave nem ver o resto de Resultados")
confere("controle: o dono ve regime, calendario, feriados e safras", all(s in subtitulos() for s in SECOES_DO_DONO), subtitulos())
entrar("gerente")
ir(CONFIG)
confere("gerente: ve a secao [data-custo-medio] com o modo", esperar_a_secao(60), [js("location.pathname"), texto_do_main()[:200]])
confere("gerente: a previa mostra os custos (R$ 10,00, R$ 20,00 e R$ 15,00)", (previa_loja("CE MOC") or "").startswith("R$ 10,00") and (previa_loja("CE BLOCO B") or "").startswith("R$ 20,00") and (previa_empresa() or "").startswith("R$ 15,00"), [previa_loja("CE MOC"), previa_loja("CE BLOCO B"), previa_empresa()])
confere("gerente: sem botao de 'custo por empresa' nem 'custo por loja'", js("!!document.querySelector('main [data-custo-medio]')") is True and rotulo_do_botao() is None, rotulo_do_botao())
confere("gerente: diz que so o dono liga ou desliga", "Só o dono liga ou desliga o custo por empresa." in texto_do_main())
confere("gerente: sem as secoes de regime, calendario, feriados e safras", not any(s in subtitulos() for s in SECOES_DO_DONO), subtitulos())
entrar("dono")

# --- 2. A pagina Estoque, por loja ----------------------------------------------------------------------------------------------
passo("2. Pagina Estoque, custo por loja")
lojas = esperar(lambda: api("GET", "/api/v1/emporio/establishments")["body"]["data"], 90) or []
ids = {l["name"]: l["id"] for l in lojas}
confere("as tres lojas do cenario existem", all(n in ids for n in ("CE MOC", "CE BLOCO B", "CE DA MATTA")), list(ids))
rot, moc = custo_do_estoque(ids.get("CE MOC", ""), "CE Racao")
confere("MOC: coluna 'Custo' e R$ 10,00 por kg", rot == "Custo" and (moc or "").startswith("R$ 10,00 por kg"), [rot, moc])
rot, bloco = custo_do_estoque(ids.get("CE BLOCO B", ""), "CE Racao")
confere("BLOCO B: coluna 'Custo' e R$ 20,00 por kg", rot == "Custo" and (bloco or "").startswith("R$ 20,00 por kg"), [rot, bloco])

# --- 3. Ligar o custo por empresa -----------------------------------------------------------------------------------------------
passo("3. 'Ligar custo por empresa', com a confirmacao")
ir(CONFIG)
esperar_a_secao()
abriu, frase, clicou = abrir_e_confirmar("Ligar custo por empresa")
confere("o botao abriu o dialogo de confirmacao", abriu and "O custo das vendas passadas não muda; a troca vale para o que acontecer depois." in frase, frase)
confere("o dialogo foi confirmado", clicou)
confere("o modo passa a 'Por empresa'", bool(esperar(lambda: modo() == "empresa", 90)), modo())
confere("o botao agora oferece voltar para custo por loja", bool(esperar(lambda: rotulo_do_botao() == "Voltar para custo por loja", 30)), rotulo_do_botao())
confere("a previa continua mostrando os dois modos (R$ 10,00, R$ 20,00 e R$ 15,00)", (previa_loja("CE MOC") or "").startswith("R$ 10,00") and (previa_loja("CE BLOCO B") or "").startswith("R$ 20,00") and (previa_empresa() or "").startswith("R$ 15,00"), [previa_loja("CE MOC"), previa_loja("CE BLOCO B"), previa_empresa()])
rot, moc = custo_do_estoque(ids["CE MOC"], "CE Racao")
confere("MOC: a coluna passa a 'Custo médio da empresa' e o custo e R$ 15,00 por kg", rot == "Custo médio da empresa" and (moc or "").startswith("R$ 15,00 por kg"), [rot, moc])
rot, bloco = custo_do_estoque(ids["CE BLOCO B"], "CE Racao")
confere("BLOCO B: a mesma coluna e o MESMO custo, R$ 15,00 por kg", rot == "Custo médio da empresa" and (bloco or "").startswith("R$ 15,00 por kg"), [rot, bloco])

# --- 4. Voltar para custo por loja ----------------------------------------------------------------------------------------------
passo("4. 'Voltar para custo por loja', com a confirmacao")
ir(CONFIG)
esperar_a_secao()
abriu, frase, clicou = abrir_e_confirmar("Voltar para custo por loja")
confere("o botao abriu o dialogo e ele foi confirmado", abriu and clicou, frase)
confere("o modo volta a 'Por loja'", bool(esperar(lambda: modo() == "loja", 90)), modo())
rot, moc = custo_do_estoque(ids["CE MOC"], "CE Racao")
confere("MOC: a coluna volta a 'Custo' e o custo a R$ 10,00 por kg", rot == "Custo" and (moc or "").startswith("R$ 10,00 por kg"), [rot, moc])
rot, bloco = custo_do_estoque(ids["CE BLOCO B"], "CE Racao")
confere("BLOCO B: a coluna volta a 'Custo' e o custo a R$ 20,00 por kg", rot == "Custo" and (bloco or "").startswith("R$ 20,00 por kg"), [rot, bloco])

# --- 5. O Historico -------------------------------------------------------------------------------------------------------------
passo("5. O Historico mostra as duas trocas")
# As visitas ao Estoque deixaram uma loja no seletor do topo (cookie), e a troca da chave nao e de loja nenhuma: volta a "Todas as lojas".
cdp("Network.deleteCookies", name="tibe_emporio_loja", domain="localhost", path="/")
ir("/emporio/historico?action=configuracoes.editar")
esperar(lambda: "Voltou ao custo médio por loja" in texto_do_main(), 150)
historico = texto_do_main()
confere("o Historico tem 'Ligou o custo médio por empresa'", "Ligou o custo médio por empresa" in historico, historico[-300:])
confere("o Historico tem 'Voltou ao custo médio por loja'", "Voltou ao custo médio por loja" in historico, historico[-300:])

# --- 6. Uma empresa so ----------------------------------------------------------------------------------------------------------
passo("6. Conta com uma empresa so: o aviso aparece e nao bloqueia")
entrar("solo")
ir(CONFIG)
confere("a secao Custo medio carregou", esperar_a_secao(), texto_do_main()[:300])
confere("o aviso de empresa unica aparece", AVISO in texto_do_main() and js("!!document.querySelector('main [data-custo-uma-empresa]')") is True, texto_do_main()[:300])
confere("o aviso nao bloqueia: o botao de ligar continua la", rotulo_do_botao() == "Ligar custo por empresa", rotulo_do_botao())

# --- 7. Celular -----------------------------------------------------------------------------------------------------------------
passo("7. Celular (390 px): a pagina nao rola de lado")
entrar("dono")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
ir(CONFIG)
esperar_a_secao()
confere("a pagina de Configuracoes nao rola de lado", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
