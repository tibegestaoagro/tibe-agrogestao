# Validacao viva do Meu Emporio, Onda 3 dos ajustes do financeiro (decisoes C169 a C175 do plano
# docs/superpowers/plans/2026-12-08-emporio-ajustes-financeiro-onda-3.md), pela tela, como Dono:
#
#   1. A pagar: o botao da conta diz "Arquivar"; o painel "Arquivar a conta" exige o Motivo; a conta sai da lista, aparece em
#      Arquivadas (Conta, Valor, Vencimento, Arquivada em, Motivo) e volta pelo "Voltar para a lista"
#   2. a conta de uma compra arquivada e depois cancelada NAO aparece em Arquivadas (decisao registrada, C175)
#   3. A receber: o mesmo (Arquivar, Arquivadas, Voltar para a lista), e a lista vazia diz "Nenhuma conta arquivada."
#   4. Caixa: a coluna "Com agendados" ao lado de Saldo (traco na gaveta e na gerencia, negrito quando difere do saldo)
#   5. extrato da conta: "Saldo hoje" so quando o periodo chega a hoje, "Com agendados", o (i), e a secao Agendados com
#      o pagamento agendado e a linha "Cartao: 1 parcela"
#   6. as duas telas (A pagar e Caixa) a 390px de largura: a pagina nao estoura
#   7. a busca do Manual acha "arquivar", "excluir" e "agendado"
#
# cenario: scripts/_cenario-emporio-arquivar-e-agendados.ts
# sessao: dono aa-dono@teste.local
import datetime
import re

NBSP = chr(160)
PAGAR = "/emporio/financeiro/pagar"
RECEBER = "/emporio/financeiro/receber"
CAIXA = "/emporio/caixa"
MANUAL = "/manual/emporio"
TEXTO_DO_PAINEL = "a conta sai da lista e fica em Arquivadas. Dá para trazer de volta."
TEXTO_DO_I = "Soma o que já está lançado com data futura e as parcelas do cartão que ainda vão cair."

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def linhas_da_tabela():
    return js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []


def linhas_com(trecho):
    return [l for l in linhas_da_tabela() if trecho in l]


def cabecalhos():
    return js("Array.from(document.querySelectorAll('main thead th')).map(h => h.innerText.replace(/\\u00a0/g, ' ').trim().toLowerCase())") or []


def tem_link_no_main(rotulo):
    return bool(js("Array.from(document.querySelectorAll('main a')).some(x => x.innerText.trim() === " + repr(rotulo) + ")"))


def clicar_link(rotulo):
    ok = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!a) return false; a.click(); return true; })()")
    time.sleep(3)
    return ok


def botoes_da_linha(trecho):
    return js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho) + ")); return r ? Array.from(r.querySelectorAll('button')).map(b => b.innerText.trim()) : null; })()")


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


def clicar_na_linha(trecho, rotulo):
    return js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho) + ")); if (!r) return false; const b = Array.from(r.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + " && !x.disabled); if (!b) return false; b.click(); return true; })()")


def recusas_do_painel():
    return js("Array.from(document.querySelectorAll('[role=dialog] [role=alert], [role=dialog] [id$=-erro], [role=dialog] [id$=-error]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim())") or []


def avisos():
    """Os avisos (toast) na tela: o `role=alert` e o `role=status` fora do painel."""
    return js("Array.from(document.querySelectorAll('[role=alert], [role=status]')).filter(e => !e.closest('[role=dialog]') && !e.closest('main')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim()).filter(t => t)") or []


def avisos_do_corpo():
    return js("Array.from(document.querySelectorAll('[role=alert], [role=status]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim()).filter(t => t)") or []


def fechar_painel():
    cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    esperar(lambda: not painel_aberto(), 10)


def sem_estouro():
    return js("document.documentElement.scrollWidth <= window.innerWidth + 1")


def tabela_rola():
    return js("(() => { const t = document.querySelector('main table'); let el = t; while (el && el !== document.body) { const o = getComputedStyle(el).overflowX; if ((o === 'auto' || o === 'scroll') && el.scrollWidth > el.clientWidth) return [el.scrollWidth, el.clientWidth]; el = el.parentElement; } return null; })()")


def dia(n):
    return (datetime.date.today() + datetime.timedelta(days=n)).isoformat()


def arquivar_pela_tela(trecho, motivo):
    """Abre o painel pelo botao Arquivar da linha, confere o painel, recusa sem motivo, e envia com motivo."""
    confere("a linha de " + trecho + " tem o botao 'Arquivar' (e nenhum 'Cancelar')", "Arquivar" in (botoes_da_linha(trecho) or []) and "Cancelar" not in " ".join(botoes_da_linha(trecho) or []), botoes_da_linha(trecho))
    confere("abre o painel pelo Arquivar de " + trecho, abrir_pela_linha(trecho, "Arquivar"), texto_do_main()[:200])
    p = painel()
    print("   painel:", p[:300])
    confere("o painel se chama 'Arquivar a conta' e traz o texto novo", "Arquivar a conta" in p and TEXTO_DO_PAINEL in p, p[:300])
    confere("o envio se chama 'Arquivar'", bool(js("Array.from(document.querySelectorAll('[role=dialog] button')).some(b => b.innerText.trim() === 'Arquivar')")), p[:300])
    enviar_painel()
    time.sleep(2)
    rec = recusas_do_painel()
    confere("sem motivo o painel NAO fecha e a recusa vem embaixo do campo", painel_aberto() and any("motivo" in r.lower() for r in rec), rec)
    preencher("Motivo", motivo)
    enviar_painel()
    fechou = esperar(lambda: not painel_aberto(), 60)
    confere("com motivo o painel fecha", bool(fechou), recusas_do_painel())
    time.sleep(3)


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("dono")

# --- 1. A pagar: arquivar e voltar ------------------------------------------------------------------------------
passo("1. A pagar: Arquivar a conta avulsa, achar em Arquivadas e voltar")
ir(PAGAR)
esperar(lambda: len(linhas_com("AA Aluguel")) > 0, 120)
confere("a lista mostra AA Aluguel e AA Energia", len(linhas_com("AA Aluguel")) == 1 and len(linhas_com("AA Energia")) == 1, linhas_da_tabela())
confere("a conta de compra arquivada NAO esta na lista", len(linhas_com("AA Compra de mercadoria")) == 0, linhas_da_tabela())
confere("o link 'Arquivadas' aparece acima da lista", tem_link_no_main("Arquivadas"))
arquivar_pela_tela("AA Aluguel", "Lancada por engano")
esperar(lambda: len(linhas_com("AA Aluguel")) == 0, 60)
confere("a conta saiu da lista e a outra ficou", len(linhas_com("AA Aluguel")) == 0 and len(linhas_com("AA Energia")) == 1, linhas_da_tabela())

clicar_link("Arquivadas")
esperar(lambda: "ver=arquivadas" in js("location.search"), 30)
esperar(lambda: len(linhas_com("AA Aluguel")) > 0, 60)
print("   cabecalhos:", cabecalhos(), "| linhas:", linhas_da_tabela())
confere("o link abre ?ver=arquivadas", "ver=arquivadas" in js("location.search"), js("location.search"))
cab = cabecalhos()
confere("as colunas sao Conta, Valor, Vencimento, Arquivada em, Motivo", all(c in cab for c in ("conta", "valor", "vencimento", "arquivada em", "motivo")), cab)
aluguel = linhas_com("AA Aluguel")
confere("AA Aluguel esta em Arquivadas com R$ 500,00 e o motivo", len(aluguel) == 1 and "R$ 500,00" in aluguel[0] and "Lancada por engano" in aluguel[0], aluguel)
confere("a data de Arquivada em e a de hoje", len(aluguel) == 1 and datetime.date.today().strftime("%d/%m/%Y") in aluguel[0], aluguel)
confere("a linha tem o botao 'Voltar para a lista'", "Voltar para a lista" in (botoes_da_linha("AA Aluguel") or []), botoes_da_linha("AA Aluguel"))

passo("1b. Voltar para a lista")
confere("clica em Voltar para a lista", bool(clicar_na_linha("AA Aluguel", "Voltar para a lista")))
esperar(lambda: len(linhas_com("AA Aluguel")) == 0, 60)
confere("a conta sai das Arquivadas", len(linhas_com("AA Aluguel")) == 0, linhas_da_tabela())
ir(PAGAR)
esperar(lambda: len(linhas_com("AA Aluguel")) > 0, 120)
confere("a conta voltou para a lista de A pagar", len(linhas_com("AA Aluguel")) == 1, linhas_da_tabela())

# A segunda conta fica arquivada ate o fim: as telas a 390px precisam de uma linha em Arquivadas.
passo("1c. Arquivar a segunda conta e deixa-la em Arquivadas")
arquivar_pela_tela("AA Energia", "Duplicada")
esperar(lambda: len(linhas_com("AA Energia")) == 0, 60)
confere("AA Energia saiu da lista", len(linhas_com("AA Energia")) == 0 and len(linhas_com("AA Aluguel")) == 1, linhas_da_tabela())

# --- 2. Item 3: a compra cancelada ------------------------------------------------------------------------------------
# Decisao registrada: a conta de uma compra arquivada e depois cancelada (cenario) NAO aparece em Arquivadas, porque
# `filtroDoEmporio` tira conta de compra cancelada de toda lista do Emporio (C175: o cancelado pelo sistema nao aparece).
# A recusa "A compra desta conta foi cancelada: a conta nao volta." fica so como guarda da API.
passo("2. A conta da compra cancelada (arquivada antes) nao aparece em Arquivadas")
ir(PAGAR + "?ver=arquivadas")
esperar(lambda: len(linhas_com("AA Energia")) > 0, 120)
print("   linhas em Arquivadas:", linhas_da_tabela())
confere("a outra conta arquivada (AA Energia) aparece na mesma pagina", len(linhas_com("AA Energia")) == 1, linhas_da_tabela())
confere("a conta da compra cancelada (descricao 'AA Compra de mercadoria', R$ 60,00) NAO aparece em Arquivadas", len(linhas_com("AA Compra de mercadoria")) == 0 and len(linhas_com("R$ 60,00")) == 0, linhas_da_tabela())
ir(PAGAR)
esperar(lambda: len(linhas_com("AA Aluguel")) > 0, 120)
confere("a conta da compra arquivada nao reaparece na lista de A pagar", len(linhas_com("AA Compra de mercadoria")) == 0, linhas_da_tabela())

# --- 3. A receber -------------------------------------------------------------------------------------------------------
passo("3. A receber: Arquivar, Arquivadas e Voltar para a lista")
ir(RECEBER + "?modo=cliente")
esperar(lambda: len(linhas_com("AA Titulo")) > 0, 120)
print("   linhas:", linhas_da_tabela()[:6])
confere("a conta avulsa AA Titulo aparece com o botao 'Arquivar'", "Arquivar" in (botoes_da_linha("AA Titulo") or []), botoes_da_linha("AA Titulo"))
confere("o link 'Arquivadas' aparece", tem_link_no_main("Arquivadas"))
arquivar_pela_tela("AA Titulo", "Titulo lancado errado")
esperar(lambda: len(linhas_com("AA Titulo")) == 0, 60)
confere("a conta saiu da lista do A receber", len(linhas_com("AA Titulo")) == 0, linhas_da_tabela())
clicar_link("Arquivadas")
esperar(lambda: "ver=arquivadas" in js("location.search"), 30)
esperar(lambda: len(linhas_com("AA Titulo")) > 0, 60)
cab = cabecalhos()
confere("as colunas sao Conta, Valor, Vencimento, Arquivada em, Motivo", all(c in cab for c in ("conta", "valor", "vencimento", "arquivada em", "motivo")), cab)
titulo = linhas_com("AA Titulo")
confere("AA Titulo esta em Arquivadas com R$ 400,00 e o motivo", len(titulo) == 1 and "R$ 400,00" in titulo[0] and "Titulo lancado errado" in titulo[0], titulo)
confere("clica em Voltar para a lista", bool(clicar_na_linha("AA Titulo", "Voltar para a lista")))
esperar(lambda: len(linhas_com("AA Titulo")) == 0, 60)
time.sleep(1)
confere("a lista de Arquivadas fica vazia e diz 'Nenhuma conta arquivada.'", "Nenhuma conta arquivada." in texto_do_main(), texto_do_main()[:300])
ir(RECEBER + "?modo=cliente")
esperar(lambda: len(linhas_com("AA Titulo")) > 0, 120)
confere("a conta voltou para a lista do A receber", len(linhas_com("AA Titulo")) == 1, linhas_da_tabela())

# --- 4. Caixa: Com agendados -----------------------------------------------------------------------------------------
passo("4. Caixa: a coluna Com agendados ao lado de Saldo")
ir(CAIXA)
esperar(lambda: len(linhas_com("AA Banco")) > 0, 120)
cab = cabecalhos()
print("   cabecalhos:", cab)
confere("a coluna 'Com agendados' fica logo depois de 'Saldo'", "saldo" in cab and "com agendados" in cab and cab.index("com agendados") == cab.index("saldo") + 1, cab)
banco = [l for l in linhas_da_tabela() if l.startswith("AA Banco Conta") and "Ver extrato" in l]
print("   banco:", banco)
confere("AA Banco: saldo R$ 10.000,00 e com agendados R$ 9.850,00 (menos 300 do pagamento, mais 150 da parcela)", len(banco) == 1 and "R$ 10.000,00" in banco[0] and "R$ 9.850,00" in banco[0], banco)
peso = js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.includes('AA Banco')); const td = r.querySelectorAll('td')[2]; return parseInt(getComputedStyle(td).fontWeight, 10); })()")
confere("o valor Com agendados vem em negrito quando difere do saldo", (peso or 0) >= 600, peso)
gaveta = [l for l in linhas_da_tabela() if "Gaveta" in l or "Com a gerência" in l]
print("   gaveta e gerencia:", gaveta)
celulas_agendados = js("Array.from(document.querySelectorAll('main tbody tr')).filter(tr => tr.innerText.includes('Gaveta') || tr.innerText.includes('Com a gerência')).map(tr => (tr.querySelectorAll('td')[2] || {innerText: ''}).innerText.trim())") or []
print("   celulas Com agendados (gaveta e gerencia):", celulas_agendados)
confere("gaveta e gerencia mostram o traco na coluna Com agendados", len(gaveta) >= 1 and len(celulas_agendados) == len(gaveta) and all(c == "-" for c in celulas_agendados), celulas_agendados)
confere("a coluna tem o (i) 'Sobre o saldo com agendados'", bool(js("!!document.querySelector('main thead [aria-label=\"Sobre o saldo com agendados\"]')")))
href_extrato = js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.includes('AA Banco')); const a = r && r.querySelector('a'); return a ? a.getAttribute('href') : null; })()")
m = re.search(r"lugar=conta(?::|%3A)([^&]+)", href_extrato or "")
conta_id = m.group(1) if m else None
print("   extrato:", href_extrato)
confere("achou o Ver extrato do AA Banco", bool(conta_id), href_extrato)

# --- 5. Extrato -------------------------------------------------------------------------------------------------------------
passo("5. Extrato da conta: Saldo hoje, Com agendados, o (i) e a secao Agendados")
ir("/emporio/caixa/extrato?lugar=conta:" + conta_id)
esperar(lambda: "Com agendados" in texto_do_main(), 120)
txt = texto_do_main()
confere("o periodo ate hoje mostra 'Saldo hoje: R$ 10.000,00 · Com agendados: R$ 9.850,00'", "Saldo hoje: R$ 10.000,00 · Com agendados: R$ 9.850,00" in re.sub(r"\s+", " ", txt), re.sub(r"\s+", " ", txt)[:500])
confere("o (i) do extrato existe", bool(js("!!document.querySelector('main [aria-label=\"Sobre o saldo com agendados\"]')")))
js("(() => { const b = document.querySelector('main [aria-label=\"Sobre o saldo com agendados\"]'); if (b) b.click(); })()")
time.sleep(1.5)
corpo = (js("document.body.innerText") or "").replace(NBSP, " ")
confere("o (i) abre o texto 'Soma o que já está lançado com data futura e as parcelas do cartão que ainda vão cair.'", TEXTO_DO_I in re.sub(r"\s+", " ", corpo), re.sub(r"\s+", " ", corpo)[-400:])
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)

ir("/emporio/caixa/extrato?lugar=conta:" + conta_id + "&de=" + dia(-3) + "&ate=" + dia(5))
esperar(lambda: "Agendados" in texto_do_main(), 120)
txt = re.sub(r"\s+", " ", texto_do_main())
print("   extrato ate hoje+5:", txt[:700])
confere("com o periodo ate o futuro, 'Saldo hoje' segue la com o saldo de hoje", "Saldo hoje: R$ 10.000,00" in txt and "Com agendados: R$ 9.850,00" in txt, txt[:500])
agendado = [l for l in linhas_da_tabela() if l.startswith(dia(2)[8:] + "/" + dia(2)[5:7] + "/" + dia(2)[:4]) and "Conta paga" in l and "R$ 300,00" in l]
print("   agendado:", agendado)
confere("a secao Agendados traz o pagamento agendado de R$ 300,00 (saida)", len(agendado) == 1 and "- R$ 300,00" in agendado[0], linhas_da_tabela())
confere("e a linha 'Cartão: 1 parcela' com + R$ 150,00", "Cartão: 1 parcela" in txt and "+ R$ 150,00" in txt, txt[:700])
linhas_ag = linhas_com("Cartão: 1 parcela")
confere("a linha do cartao cai na data de hoje + 3", len(linhas_ag) == 1 and datetime.date.today().__add__(datetime.timedelta(days=3)).strftime("%d/%m/%Y") in linhas_ag[0], linhas_ag)

ir("/emporio/caixa/extrato?lugar=conta:" + conta_id + "&de=" + dia(-10) + "&ate=" + dia(-1))
esperar(lambda: "Com agendados" in texto_do_main(), 120)
txt = re.sub(r"\s+", " ", texto_do_main())
print("   extrato ate ontem:", txt[:500])
confere("com o periodo que termina ANTES de hoje, 'Saldo hoje' nao aparece e 'Com agendados' sim", "Saldo hoje" not in txt and "Com agendados: R$ 9.850,00" in txt, txt[:500])

# --- 6. 390px ---------------------------------------------------------------------------------------------------------------
passo("6. As duas telas a 390px de largura")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
ir(PAGAR)
esperar(lambda: len(linhas_com("AA Aluguel")) > 0, 120)
time.sleep(2)
confere("A pagar a 390px: a pagina nao estoura", sem_estouro(), js("document.documentElement.scrollWidth"))
confere("A pagar a 390px: o botao Arquivar da linha existe e o link Arquivadas esta a vista", "Arquivar" in (botoes_da_linha("AA Aluguel") or []) and bool(js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Arquivadas'); if (!a) return false; const r = a.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; })()")), botoes_da_linha("AA Aluguel"))
ir(PAGAR + "?ver=arquivadas")
esperar(lambda: len(linhas_com("AA Energia")) > 0, 120)
time.sleep(2)
confere("A pagar, Arquivadas, a 390px: a pagina nao estoura e a tabela rola", sem_estouro() and bool(tabela_rola()), [js("document.documentElement.scrollWidth"), tabela_rola()])
ir(CAIXA)
esperar(lambda: len(linhas_com("AA Banco")) > 0, 120)
time.sleep(2)
confere("Caixa a 390px: a pagina nao estoura", sem_estouro(), js("document.documentElement.scrollWidth"))
rolagem = js("(() => { const t = document.querySelector('main table'); let el = t; while (el && el !== document.body) { const o = getComputedStyle(el).overflowX; if (o === 'auto' || o === 'scroll') { el.scrollLeft = el.scrollWidth; const ths = Array.from(t.querySelectorAll('th')); const th = ths.find(h => h.innerText.trim().toLowerCase().startsWith('com agendados')); if (!th) return null; const u = th.getBoundingClientRect(); const c = el.getBoundingClientRect(); return [u.left >= c.left - 1, u.right <= c.right + 1]; } el = el.parentElement; } return null; })()")
confere("Caixa a 390px: rolando, a coluna 'Com agendados' fica inteira a vista", rolagem == [True, True], rolagem)
ir("/emporio/caixa/extrato?lugar=conta:" + conta_id)
esperar(lambda: "Com agendados" in texto_do_main(), 120)
time.sleep(2)
confere("o extrato a 390px: a pagina nao estoura", sem_estouro(), js("document.documentElement.scrollWidth"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 7. Busca do Manual -------------------------------------------------------------------------------------------------
passo("7. A busca do Manual acha 'arquivar', 'excluir' e 'agendado'")
ir(MANUAL)


def links_do_manual():
    return js("Array.from(document.querySelectorAll('main section ul.grid li a')).map(a => a.getAttribute('href'))") or []


def buscar_no_manual(termo, total):
    fim_em = time.time() + 40
    achadas = links_do_manual()
    while time.time() < fim_em:
        js("(() => { const el = document.querySelector('input[aria-label=\"Buscar no capítulo pelo título\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(termo) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
        time.sleep(1.5)
        achadas = links_do_manual()
        if len(achadas) != total:
            break
    return achadas


esperar(lambda: js("!!document.querySelector('input[aria-label=\"Buscar no capítulo pelo título\"]')"), 60)
time.sleep(3)
TODAS = links_do_manual()
confere("sem busca, o Manual lista varias partes", len(TODAS) > 10, len(TODAS))
for termo in ("arquivar", "excluir"):
    achadas = buscar_no_manual(termo, len(TODAS))
    print("  ", termo, ":", achadas)
    confere("'" + termo + "' filtra a lista e acha o A pagar", 0 < len(achadas) < len(TODAS) and any(h.endswith("/a-pagar") for h in achadas), achadas)
achadas = buscar_no_manual("agendado", len(TODAS))
print("   agendado:", achadas)
confere("'agendado' filtra a lista e acha o Caixa", 0 < len(achadas) < len(TODAS) and any(h.endswith("/caixa") for h in achadas), achadas)
