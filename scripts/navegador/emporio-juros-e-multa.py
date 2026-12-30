# Validacao viva da Entrega 4c-3 do Meu Emporio (juros e multa automaticos, desligados por padrao; C103 de
# .superpowers/sdd/2026-12-03-emporio-mestre-entrega-4c3-juros-e-multa/decisoes-e-restricoes.md) pela tela:
#
#   1. Dono, Configuracoes, secao "Juros e multa": as duas regras da empresa nascem "Desligado. A definir com a Agromax."
#      e, sem regra, o painel de receber do fiado fica como sempre (valor R$ 100,00, sem Juros, sem Calculado)
#   2. Dono liga a regra da empresa ao receber (multa 2%, juros 1% ao mes, carencia 0): a secao passa a dizer "Ligado..."
#      e a regra ao pagar continua desligada
#   3. Dono, A receber por titulo (JM Ana, R$ 100,00 vencido ha 40 dias): o painel traz Juros R$ 1,33 e Multa R$ 2,00,
#      "Calculado: R$ 3,33 (40 dias de atraso, regra da empresa)" e o valor R$ 103,33; baixar o Juros para R$ 0,50 faz
#      aparecer o "Motivo para cobrar menos", o valor vira R$ 102,50, sem motivo a recusa fica embaixo do campo, com
#      motivo recebe (R$ 102,50) e o Historico registra que cobrou menos; o painel cabe no celular (390 px)
#   4. Caixa (JM Beto): os campos Juros e Multa ficam TRAVADOS no calculado, o motivo nao existe, e o recebimento
#      entra com R$ 103,33
#   5. Excecao na ficha do cliente (JM Caio): com a regra ligada o painel traz R$ 103,33; "Isento" na ficha zera a
#      sugestao (R$ 100,00, sem Calculado)
#   6. Dono liga a regra ao pagar e paga a conta JM Conserto (R$ 100,00, 40 dias): Juros R$ 1,33, Multa R$ 2,00,
#      Calculado e valor R$ 103,33; a JM Banco cai R$ 103,33
#
# Valores no cabecalho do cenario: cada titulo de R$ 100,00 vence ha 40 dias, a JM Banco abre com R$ 50.000,00.
#
# cenario: scripts/_cenario-emporio-juros-e-multa.ts
# sessao: dono jm-dono@teste.local
# sessao: caixa jm-caixa@teste.local
import re

NBSP = chr(160)
CONFIG = "/emporio/configuracoes"
RECEBER = "/emporio/financeiro/receber"
FIADO = "/emporio/fiado"
PAGAR = "/emporio/financeiro/pagar"
CAIXA = "/emporio/caixa?aba=contas"  # Onda 6: as contas bancarias ficam na aba Contas
EMPRESA = "JM Empresa"
CONTA = "JM Banco"
CALCULADO = "Calculado: R$ 3,33 (40 dias de atraso, regra da empresa)"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def texto_da_secao():
    return (js("(() => { const s = document.getElementById('juros-e-multa'); return s ? s.innerText : ''; })()") or "").replace(NBSP, " ")


def texto_da_pagina():
    return (js("document.body.innerText") or "").replace(NBSP, " ")


def moeda(texto):
    m = re.search(r"(-?)\s*R\$\s*(-?)\s*([\d.]+,\d{2})", (texto or "").replace(NBSP, " "))
    if not m:
        return None
    n = float(m.group(3).replace(".", "").replace(",", "."))
    return -n if (m.group(1) or m.group(2)) else n


def linha_da_tabela(texto):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').includes(" + repr(texto) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim() : null; })()")


def valor_do_campo(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? el.value : null; })()")


def campo_travado(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? el.disabled : null; })()")


def aria_do_painel(inicio):
    """O input do painel cujo aria-label comeca com `inicio` (os campos por titulo)."""
    return "Array.from(document.querySelectorAll('[role=dialog] input[aria-label]')).find(e => e.getAttribute('aria-label').startsWith(" + repr(inicio) + "))"


def valor_aria(inicio):
    return js("(() => { const e = " + aria_do_painel(inicio) + "; return e ? e.value : null; })()")


def travado_aria(inicio):
    return js("(() => { const e = " + aria_do_painel(inicio) + "; return e ? e.disabled : null; })()")


def preencher_aria(inicio, valor):
    return js("(() => { const el = " + aria_do_painel(inicio) + "; if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def enviar_e_esperar_fechar(segundos=60):
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), segundos))


def fechar_painel():
    js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
    time.sleep(1.2)


def abrir_pela_linha(trecho, rotulo, segundos=60):
    """Clica no botao `rotulo` da <tr> que tem `trecho`, repetindo ate o painel abrir (antes de hidratar o clique nao faz nada)."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho) + ") && Array.from(tr.querySelectorAll('button')).some(b => b.innerText.trim() === " + repr(rotulo) + ")); if (r) Array.from(r.querySelectorAll('button')).find(b => b.innerText.trim() === " + repr(rotulo) + ").click(); })()")
        time.sleep(2)
    return painel_aberto()


def abrir_botao_do_main(rotulo, segundos=60):
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


def marcar_caixa_da_linha(trecho, rotulo_do_botao):
    """Marca a caixa cujo aria-label tem `trecho` e espera o botao `rotulo_do_botao` liberar."""
    def tentar():
        js("(() => { const i = Array.from(document.querySelectorAll('main input[type=checkbox][aria-label]')).find(x => x.getAttribute('aria-label').includes(" + repr(trecho) + ")); if (i && !i.checked) i.click(); })()")
        time.sleep(1)
        return bool(js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === " + repr(rotulo_do_botao) + "); return !!b && !b.disabled; })()"))
    return bool(esperar(tentar, 60))


def mudar_regra(lado, multa, juros, carencia):
    """Abre o painel Mudar da empresa (lado: 'ao receber' ou 'ao pagar'), liga e grava."""
    rotulo = "Mudar juros e multa de " + EMPRESA + ", " + lado
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        js("(() => { const b = document.querySelector('button[aria-label=' + JSON.stringify(" + repr(rotulo) + ") + ']'); if (b) b.click(); })()")
        esperar(painel_aberto, 4)
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)
    marcar("Cobrar juros e multa automaticamente", True)
    preencher("Multa (%)", multa)
    preencher("Juros (% ao mês)", juros)
    preencher("Carência (dias)", carencia)
    time.sleep(0.5)
    return enviar_e_esperar_fechar()


def conta_do_mes_desligado():
    return texto_da_secao().count("Desligado. A definir com a Agromax.")


def escolher_conta_de_origem():
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'De onde sai o dinheiro'); return l && document.getElementById(l.htmlFor); })()"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr("Conta: " + CONTA) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def saldo_da_conta():
    ir(CAIXA)
    esperar(lambda: linha_da_tabela(CONTA) is not None, 60)
    return moeda((linha_da_tabela(CONTA) or "").replace(CONTA, ""))


def sem_rolagem_de_lado(largura):
    return js("document.documentElement.scrollWidth <= " + str(largura) + " && (() => { const d = document.querySelector('[role=dialog]'); return !d || d.scrollWidth <= d.clientWidth + 1; })()")


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. Desligado por padrao ------------------------------------------------------------------------------
passo("1. A regra nasce desligada: a secao diz 'Desligado. A definir com a Agromax.' e o painel de receber fica como sempre")
entrar("dono")
ir(CONFIG)
esperar(lambda: "Juros e multa" in texto_da_secao(), 60)
confere("a secao Juros e multa aparece para o Dono, com a empresa", "Juros e multa" in texto_da_secao() and EMPRESA in texto_da_secao(), texto_da_secao()[:300])
confere("as duas regras (ao receber e ao pagar) nascem 'Desligado. A definir com a Agromax.'", conta_do_mes_desligado() == 2, texto_da_secao()[:400])
ir(RECEBER)
esperar(lambda: linha_da_tabela("JM Ana") is not None, 60)
confere("a marca JM Ana na lista", marcar_caixa_da_linha("JM Ana", "Receber os marcados (1)"), texto_do_main()[:200])
confere("abre o painel Receber os marcados", abrir_botao_do_main("Receber os marcados (1)"), texto_do_main()[:200])
time.sleep(4)
confere("sem regra, o painel nao tem a linha Calculado nem o bloco de Juros e Multa fora do desconto", "Calculado" not in painel() and "Abate R$" not in painel(), painel()[:300])
confere("sem regra, o valor e o que falta (100,00)", valor_aria("Valor a receber de") == "100,00", valor_aria("Valor a receber de"))
fechar_painel()

# --- 1b. Excecao do titulo com a empresa desligada (C94) -------------------------------------------------------
passo("1b. Com a empresa DESLIGADA, o lancamento ainda aceita a regra propria do titulo, e ela vale na baixa")
ir(PAGAR)
esperar(lambda: linha_da_tabela("JM Conserto") is not None, 60)
href_conserto = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('JM Conserto')); const a = tr && tr.querySelector('a[href*=\"/emporio/financeiro/lancamentos/\"]'); return a ? a.getAttribute('href') : null; })()")
confere("achei o lancamento de JM Conserto", bool(href_conserto), href_conserto)
ir(href_conserto)
esperar(lambda: "Valor" in texto_do_main(), 60)
time.sleep(2)
confere("com a empresa desligada, o lancamento pendente mostra a secao 'Juros e multa'", "Juros e multa" in texto_do_main() and "Mudar juros e multa" in texto_do_main(), texto_do_main()[:400])
confere("abre o painel da excecao do titulo", abrir_botao_do_main("Mudar juros e multa"), texto_do_main()[:200])
js("(() => { const i = Array.from(document.querySelectorAll('[role=dialog] input[type=radio]')).find(x => x.value === 'propria'); if (i) i.click(); })()")
time.sleep(1)
preencher("Multa (%)", "2")
preencher("Juros (% ao mês)", "1")
preencher("Carência (dias)", "0")
time.sleep(0.5)
confere("'Regra propria' grava no titulo", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: "Regra própria." in texto_do_main(), 40)
confere("a ficha do titulo passa a dizer 'Regra propria'", "Regra própria." in texto_do_main(), texto_do_main()[:400])
ir(PAGAR)
esperar(lambda: linha_da_tabela("JM Conserto") is not None, 60)
confere("marca JM Conserto", marcar_caixa_da_linha("JM Conserto", "Pagar selecionadas (1)"), texto_do_main()[:200])
confere("abre o painel Pagar contas", abrir_botao_do_main("Pagar selecionadas (1)"), texto_do_main()[:200])
confere("a previa sai ATIVA para o titulo com a empresa desligada: o campo Juros aparece", bool(esperar(lambda: valor_do_campo("Juros (R$)") is not None, 60)), painel()[:300])
time.sleep(1)
confere("Juros R$ 1,33 e Multa R$ 2,00 pela regra do titulo", valor_do_campo("Juros (R$)") == "1,33" and valor_do_campo("Multa (R$)") == "2,00", [valor_do_campo("Juros (R$)"), valor_do_campo("Multa (R$)")])
confere("a linha diz 'regra do titulo'", "Calculado: R$ 3,33 (40 dias de atraso, regra do título)" in painel(), painel()[:600])
fechar_painel()
ir(href_conserto)
esperar(lambda: "Regra própria." in texto_do_main(), 60)
confere("reabre o painel da excecao para desfazer", abrir_botao_do_main("Mudar juros e multa"), texto_do_main()[:200])
js("(() => { const i = Array.from(document.querySelectorAll('[role=dialog] input[type=radio]')).find(x => x.value === 'segue'); if (i) i.click(); })()")
time.sleep(1)
confere("'Segue a empresa' desfaz a regra do titulo", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: "Regra própria." not in texto_do_main(), 40)
confere("a ficha volta a seguir a empresa", "Regra própria." not in texto_do_main(), texto_do_main()[:400])

# --- 2. Ligar ao receber ----------------------------------------------------------------------------------
passo("2. O Dono liga a regra ao receber: multa 2%, juros 1% ao mes, carencia 0")
ir(CONFIG)
esperar(lambda: "Juros e multa" in texto_da_secao(), 60)
confere("a regra ao receber grava", mudar_regra("ao receber", "2", "1", "0"), painel())
esperar(lambda: "Ligado." in texto_da_secao(), 40)
secao = texto_da_secao().replace("\n", " ")
confere("a secao diz 'Ligado. Multa 2,00%, juros 1,00% ao mês, carência de 0 dias.'", "Ligado. Multa 2,00%, juros 1,00% ao mês, carência de 0 dias." in secao, secao)
confere("a regra ao pagar continua desligada", conta_do_mes_desligado() == 1, secao)

# --- 3. Receber por titulo --------------------------------------------------------------------------------
passo("3. A receber por titulo (JM Ana): Juros e Multa vem calculados, baixar o Juros pede o motivo")
ir(RECEBER)
esperar(lambda: linha_da_tabela("JM Ana") is not None, 60)
confere("marca JM Ana", marcar_caixa_da_linha("JM Ana", "Receber os marcados (1)"), texto_do_main()[:200])
confere("abre o painel Receber os marcados", abrir_botao_do_main("Receber os marcados (1)"), texto_do_main()[:200])
confere("o campo Juros aparece quando a previa chega", bool(esperar(lambda: valor_aria("Juros (R$) de") is not None, 60)), painel()[:300])
time.sleep(1)
confere("Juros R$ 1,33 (100 x 1% / 30 x 40 dias)", valor_aria("Juros (R$) de") == "1,33", valor_aria("Juros (R$) de"))
confere("Multa R$ 2,00", valor_aria("Multa (R$) de") == "2,00", valor_aria("Multa (R$) de"))
confere("a linha " + CALCULADO, CALCULADO in painel(), painel()[:500])
confere("o valor a receber ja vem com os encargos (103,33)", valor_aria("Valor a receber de") == "103,33", valor_aria("Valor a receber de"))
confere("o Dono edita Juros e Multa (campos livres)", travado_aria("Juros (R$) de") is False and travado_aria("Multa (R$) de") is False)
confere("sem baixar nada, nao ha pedido de motivo", "Motivo para cobrar menos" not in painel(), painel()[:300])
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
time.sleep(1.5)
confere("(celular) o painel com Juros, Multa e Calculado nao rola de lado", bool(sem_rolagem_de_lado(390)), js("document.documentElement.scrollWidth"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
time.sleep(1.5)
preencher_aria("Juros (R$) de", "0,50")
time.sleep(1.2)
confere("baixar o Juros faz aparecer o 'Motivo para cobrar menos'", "Motivo para cobrar menos" in painel(), painel()[:500])
confere("o valor acompanha (100 + 0,50 + 2,00 = 102,50)", valor_aria("Valor a receber de") == "102,50", valor_aria("Valor a receber de"))
enviar_painel()
time.sleep(2)
recusa = erro_do_campo("Motivo para cobrar menos")
print("   recusa do motivo:", recusa)
confere("sem motivo, a recusa fica embaixo do campo e o painel segue aberto", bool(recusa) and painel_aberto(), recusa)
preencher("Motivo para cobrar menos", "Cliente antigo, combinado com o gerente")
time.sleep(0.8)
fechou = enviar_e_esperar_fechar()
confere("com motivo, o recebimento fecha o painel", fechou, painel()[:300])
esperar(lambda: linha_da_tabela("JM Ana") is None, 40)
confere("JM Ana deixa de dever (sai da lista)", linha_da_tabela("JM Ana") is None, linha_da_tabela("JM Ana"))
ir("/emporio/historico")
esperar(lambda: "Cobrou menos juros ou multa que o calculado" in texto_do_main(), 40)
confere("o Historico registra 'Cobrou menos juros ou multa que o calculado'", "Cobrou menos juros ou multa que o calculado" in texto_do_main(), texto_do_main()[:300])

# --- 4. Caixa: campos travados ----------------------------------------------------------------------------
passo("4. Caixa (JM Beto): Juros e Multa ficam travados no calculado, sem pedido de motivo")
entrar("caixa")
ir(FIADO)
esperar(lambda: linha_da_tabela("JM Beto") is not None, 60)
confere("o Caixa abre o painel de receber de JM Beto", abrir_pela_linha("JM Beto", "Receber"), texto_do_main()[:200])
confere("o painel traz Juros R$ 1,33 (a previa chegou)", bool(esperar(lambda: valor_do_campo("Juros (R$)") == "1,33", 60)), painel()[:400])
time.sleep(1)
confere("Multa R$ 2,00", valor_do_campo("Multa (R$)") == "2,00", valor_do_campo("Multa (R$)"))
confere("Juros e Multa estao TRAVADOS para o Caixa", campo_travado("Juros (R$)") is True and campo_travado("Multa (R$)") is True, [campo_travado("Juros (R$)"), campo_travado("Multa (R$)")])
confere("a linha " + CALCULADO, CALCULADO in painel(), painel()[:600])
confere("o Caixa nao ve desconto nem motivo para cobrar menos", "Desconto (R$)" not in painel() and "Motivo para cobrar menos" not in painel(), painel()[:400])
confere("o valor recebido ja vem com os encargos (103,33)", valor_do_campo("Valor recebido (R$)") == "103,33", valor_do_campo("Valor recebido (R$)"))
fechou = enviar_e_esperar_fechar()
confere("o recebimento do Caixa fecha o painel", fechou, painel()[:300])
esperar(lambda: linha_da_tabela("JM Beto") is None, 40)
confere("JM Beto deixa de dever", linha_da_tabela("JM Beto") is None, linha_da_tabela("JM Beto"))
confere("o aviso diz o dinheiro e os encargos (R$ 103,33, encargos R$ 3,33)", "R$ 103,33" in texto_da_pagina() and "encargos R$ 3,33" in texto_da_pagina(), texto_da_pagina()[-300:])

# --- 5. Excecao na ficha do cliente -----------------------------------------------------------------------
passo("5. Excecao na ficha do cliente (JM Caio): 'Isento' zera a sugestao")
entrar("dono")
ir(FIADO)
esperar(lambda: linha_da_tabela("JM Caio") is not None, 60)
confere("com a regra da empresa, o painel de JM Caio sugere R$ 103,33", abrir_pela_linha("JM Caio", "Receber") and bool(esperar(lambda: valor_do_campo("Valor recebido (R$)") == "103,33", 60)), valor_do_campo("Valor recebido (R$)"))
fechar_painel()
ir("/emporio/clientes?q=JM%20Caio")
esperar(lambda: linha_da_tabela("JM Caio") is not None, 60)
href = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.includes('JM Caio')); return a ? a.getAttribute('href') : null; })()")
confere("achei a ficha de JM Caio", bool(href), href)
ir(href)
esperar(lambda: "Juros e multa" in texto_do_main(), 60)
confere("a ficha mostra 'Juros e multa' seguindo a empresa", "Segue a empresa." in texto_do_main(), texto_do_main()[:400])
confere("abre o painel da excecao", abrir_botao_do_main("Mudar juros e multa"), texto_do_main()[:200])
confere("as tres escolhas existem", all(t in painel() for t in ["Segue a empresa", "Isento", "Regra própria"]), painel()[:400])
js("(() => { const i = Array.from(document.querySelectorAll('[role=dialog] input[type=radio]')).find(x => x.value === 'isento'); if (i) i.click(); })()")
time.sleep(1)
confere("Isento grava", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: "Isento: nunca se cobra juros nem multa." in texto_do_main(), 40)
confere("a ficha diz 'Isento: nunca se cobra juros nem multa.'", "Isento: nunca se cobra juros nem multa." in texto_do_main(), texto_do_main()[:400])
ir(FIADO)
esperar(lambda: linha_da_tabela("JM Caio") is not None, 60)
confere("abre o painel de JM Caio de novo", abrir_pela_linha("JM Caio", "Receber"), texto_do_main()[:200])
time.sleep(6)
confere("Isento zera a sugestao: valor R$ 100,00, sem Juros e sem Calculado", valor_do_campo("Valor recebido (R$)") == "100,00" and "Calculado" not in painel() and "Juros (R$)" not in painel(), painel()[:500])
fechar_painel()

# --- 6. Pagar ---------------------------------------------------------------------------------------------
passo("6. Ao pagar: a mesma regra pelo lado pagar (JM Conserto, R$ 100,00 vencido ha 40 dias)")
ir(CONFIG)
esperar(lambda: "Juros e multa" in texto_da_secao(), 60)
confere("a regra ao pagar grava", mudar_regra("ao pagar", "2", "1", "0"), painel())
esperar(lambda: conta_do_mes_desligado() == 0, 40)
confere("as duas regras estao ligadas", conta_do_mes_desligado() == 0 and texto_da_secao().count("Ligado.") == 2, texto_da_secao()[:500])
saldo0 = saldo_da_conta()
confere("a JM Banco abre com R$ 50.000,00", saldo0 == 50000.0, saldo0)
ir(PAGAR)
esperar(lambda: linha_da_tabela("JM Conserto") is not None, 60)
confere("marca JM Conserto", marcar_caixa_da_linha("JM Conserto", "Pagar selecionadas (1)"), texto_do_main()[:200])
confere("abre o painel Pagar contas", abrir_botao_do_main("Pagar selecionadas (1)"), texto_do_main()[:200])
confere("o campo Juros aparece quando a previa chega", bool(esperar(lambda: valor_do_campo("Juros (R$)") is not None, 60)), painel()[:300])
time.sleep(1)
confere("Juros R$ 1,33 e Multa R$ 2,00", valor_do_campo("Juros (R$)") == "1,33" and valor_do_campo("Multa (R$)") == "2,00", [valor_do_campo("Juros (R$)"), valor_do_campo("Multa (R$)")])
confere("a linha " + CALCULADO, CALCULADO in painel(), painel()[:600])
confere("o valor a pagar ja vem com os encargos (103,33)", valor_aria("Valor a pagar de") == "103,33", valor_aria("Valor a pagar de"))
confere("escolhe a conta JM Banco", escolher_conta_de_origem() is True)
confere("o pagamento fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
saldo1 = saldo_da_conta()
confere("a JM Banco caiu R$ 103,33 (50.000,00 - 103,33 = 49.896,67)", saldo1 == 49896.67, saldo1)

fim()
