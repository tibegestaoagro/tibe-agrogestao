# Validacao viva do Meu Emporio, Onda 7 dos ajustes do financeiro (Q478, a adquirente com taxa antiga, a ajuda do subcentro, o
# CPF do cheque barrado na tela e a Q479), pela tela, como Dono:
#
#   1. A pagar: agendar para amanha a conta de R$ 400,00 de uma conta com R$ 1.000,00 e R$ 700,00 ja agendados deixa o
#      "Com agendados" em -R$ 100,00: o aviso diz "Saldo com agendados ... O saldo com agendados vai ficar negativo." e o botao
#      vira "Confirmar mesmo assim", que grava (a conta vai para Pago com o selo Agendado)
#   2. Configuracoes, Cartoes: a adquirente "Maquininha" (taxa antiga vigente, nenhuma forma ligada) arquiva (selo
#      "Arquivada", botao "Reativar"); a "O7 Maq ligada" (com a forma "O7 Debito") segue Ativa e o aviso nomeia a forma
#   3. Lancamento direto e Nova conta a receber: o campo do subcentro mostra a ajuda da A9
#   4. A receber por titulo, Receber com cheque de CPF invalido (Q677): a tela barra o envio, a frase aparece uma vez so
#      embaixo do CPF, com o foco nele, nada embaixo de "Cheque" e nenhum POST
#   4b. Fiado (A receber, ?modo=cliente, Receber): o mesmo com o cheque na Linha 2 (principal PIX), nada embaixo de "Outros
#       meios"; 4c, o mesmo com o meio principal Cheque
#   5. Editar a venda de R$ 300,00 feita no credito em 3x: "Venda original: credito em 3x." acima do pagamento; escolher a forma
#      que perdeu o parcelado e salvar mostra a recusa da Q479 embaixo do pagamento
#
# cenario: scripts/_cenario-emporio-onda7.ts
# sessao: dono o7-dono@teste.local
import datetime
import re

NBSP = chr(160)
PAGAR = "/emporio/financeiro/pagar"
RECEBER = "/emporio/financeiro/receber"
HOJE = "/emporio/financeiro"
CONFIG = "/emporio/configuracoes"
CPF_RUIM = "52998224726"
FRASE_CPF = "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para o emitente do cheque."
AJUDA_A9 = "Diz em que linha do resultado (DRE) este valor cai. Os subcentros ficam em Centros de custo."
TEXTO_Q479 = "Esta venda foi feita no crédito em 3x. Escolha uma forma que parcele em 3x, ou ligue o parcelado da forma em Configurações."

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:400].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def linhas_da_tabela():
    return js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []


def linhas_com(trecho):
    return [l for l in linhas_da_tabela() if trecho in l]


def abrir_botao(prefixo, segundos=60):
    """Abre o painel pelo botao do main cujo texto COMECA com `prefixo`, repetindo ate abrir (antes de hidratar o clique nao faz nada)."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => !x.disabled && x.innerText.trim().startsWith(" + repr(prefixo) + ")); if (b) b.click(); })()")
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


def marcar_titulo(documento, cliente):
    return js("(() => { const i = Array.from(document.querySelectorAll('main input[type=checkbox]')).find(x => { const a = x.getAttribute('aria-label') || ''; return a.startsWith('Marcar ') && a.includes(" + repr(documento) + ") && a.endsWith(' de ' + " + repr(cliente) + "); }); if (!i) return 'SEM CAIXA'; if (!i.checked) i.click(); return i.checked; })()")


def abrir_select_do_painel(rotulo):
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    return _abrir_select(gatilho)


def escolher_por_prefixo(rotulo, prefixo):
    """Escolhe no Select (Radix) do campo `rotulo` a opcao cujo texto COMECA com `prefixo` (o rotulo traz o saldo, que muda)."""
    if abrir_select_do_painel(rotulo) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr(prefixo) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def escolher_pelo_aria(aria, opcao):
    """Escolhe no Select cujo gatilho tem aria-label `aria` (sem <label>) a opcao de texto exato `opcao`."""
    gatilho = "document.querySelector('[role=dialog] [aria-label=" + '"' + aria + '"' + "]')"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim() === " + repr(opcao) + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def preencher_pelo_aria(aria, valor):
    return js("(() => { const el = document.querySelector('[role=dialog] [aria-label=" + '"' + aria + '"' + "]'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def preencher_pelo_final_do_id(final, valor):
    """O campo do painel cujo id TERMINA em `final` (os do cheque do fiado trazem o id do contato no meio)."""
    return js("(() => { const el = Array.from(document.querySelectorAll('[role=dialog] input')).find(x => x.id.endsWith(" + repr(final) + ")); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def alertas_do_painel():
    return js("Array.from(document.querySelectorAll('[role=dialog] [role=alert]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim())") or []


def enviar_e_esperar_fechar(segundos=60):
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), segundos))


def ajuda_do_campo(rotulo):
    """O texto da ajuda (aria-describedby) do campo cujo <label> e `rotulo`, no painel aberto; '' sem ajuda."""
    return (js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); if (!el) return ''; return (el.getAttribute('aria-describedby') || '').split(' ').map(i => (document.getElementById(i) || {}).innerText || '').join(' ').trim(); })()") or "").replace(NBSP, " ")


def hoje_em_brasilia():
    return js("new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())")


def dia_mais(n):
    return (datetime.date.fromisoformat(hoje_em_brasilia()) + datetime.timedelta(days=n)).isoformat()


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("dono")

# --- 1. Q478: o Com agendados negativo pede confirmacao -----------------------------------------------------------------
passo("1. A pagar: agendar O7 Aluguel (R$ 400,00) com o Com agendados da O7 Banco em R$ 300,00")
ir(PAGAR)
esperar(lambda: len(linhas_com("O7 Aluguel")) > 0, 120)
confere("a lista tem O7 Aluguel", len(linhas_com("O7 Aluguel")) == 1, linhas_da_tabela())
confere("marca O7 Aluguel", js("(() => { const i = document.querySelector('main input[type=checkbox][aria-label=\"Marcar O7 Aluguel\"]'); if (!i) return 'SEM'; if (!i.checked) i.click(); return i.checked; })()") is True)
confere("abre Pagar selecionadas", abrir_botao("Pagar selecionadas"), texto_do_main()[:200])
confere("escolhe a conta O7 Banco como origem", escolher_por_prefixo("De onde sai o dinheiro", "Conta: O7 Banco (") is True, painel()[:300])
preencher("Data do pagamento", dia_mais(1))
time.sleep(1)
enviar_painel()
esperar(lambda: any("Saldo com agendados" in a for a in alertas_do_painel()), 60)
avisos = alertas_do_painel()
print("   alertas do painel:", avisos)
aviso = " ".join(avisos)
confere("o aviso diz 'Saldo com agendados R$ 300,00' (e nao 'Saldo atual')", "Saldo com agendados R$ 300,00" in aviso and "Saldo atual" not in aviso, avisos)
confere("o aviso diz 'Depois deste pagamento: -R$ 100,00' e 'O saldo com agendados vai ficar negativo.'", re.search(r"Depois deste pagamento: -\s?R\$ 100,00", aviso) is not None and "O saldo com agendados vai ficar negativo." in aviso, avisos)
confere("o painel NAO fechou (nada foi pago ainda)", painel_aberto())
confere("o botao de enviar virou 'Confirmar mesmo assim'", bool(js("Array.from(document.querySelectorAll('[role=dialog] button[type=submit]')).some(b => b.innerText.trim() === 'Confirmar mesmo assim')")), painel()[-200:])
confere("Confirmar mesmo assim grava (o painel fecha)", enviar_e_esperar_fechar(), alertas_do_painel())
ir(PAGAR + "?ver=pago&de=" + dia_mais(-1) + "&ate=" + dia_mais(3))
esperar(lambda: len(linhas_com("O7 Aluguel")) > 0, 90)
pagas = linhas_com("O7 Aluguel")
print("   pagas:", pagas)
confere("O7 Aluguel esta em Pago com R$ 400,00 e o selo Agendado", len(pagas) == 1 and "400,00" in pagas[0] and "Agendado" in pagas[0], pagas)

# --- 2. A adquirente com taxa antiga ------------------------------------------------------------------------------------
passo("2. Configuracoes: arquivar a adquirente com taxa antiga vigente e sem forma ligada")


def item_da_adquirente(nome):
    """O texto do <li> da adquirente `nome` na secao Cartoes."""
    return (js("(() => { const li = Array.from(document.querySelectorAll('#cartoes li')).find(x => x.innerText.includes(" + repr(nome) + ")); return li ? li.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim() : ''; })()") or "")


def botao_da_adquirente(nome, rotulo):
    return bool(js("(() => { const li = Array.from(document.querySelectorAll('#cartoes li')).find(x => x.innerText.includes(" + repr(nome) + ")); if (!li) return false; const b = Array.from(li.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + " && !x.disabled); if (!b) return false; b.click(); return true; })()"))


ir(CONFIG)
esperar(lambda: "Maquininha" in item_da_adquirente("Maquininha"), 120)
antes = item_da_adquirente("Maquininha")
print("   antes:", antes)
confere("a Maquininha esta Ativa, com 1 taxa", "Ativa" in antes and "1 taxa" in antes, antes)
confere("clica em Arquivar na Maquininha", bool(esperar(lambda: botao_da_adquirente("Maquininha", "Arquivar"), 40)), antes)
esperar(lambda: "Arquivada" in item_da_adquirente("Maquininha"), 40)
depois = item_da_adquirente("Maquininha")
print("   depois:", depois)
confere("a Maquininha passou a Arquivada e o botao virou Reativar", "Arquivada" in depois and "Ativa" not in depois and "Reativar" in depois, depois)
recusas = js("Array.from(document.querySelectorAll('[role=alert], [role=status]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim()).filter(t => t)") or []
confere("nenhuma recusa apareceu no arquivamento", not any("antes de arquivar" in a or "Encerre" in a for a in recusas), recusas)
ir(CONFIG)
esperar(lambda: "Maquininha" in item_da_adquirente("Maquininha"), 120)
confere("recarregando, a Maquininha segue Arquivada (gravou)", "Arquivada" in item_da_adquirente("Maquininha"), item_da_adquirente("Maquininha"))
ligada = item_da_adquirente("O7 Maq ligada")
confere("contraprova: a O7 Maq ligada esta Ativa", "Ativa" in ligada, ligada)
botao_da_adquirente("O7 Maq ligada", "Arquivar")
esperar(lambda: any("O7 Debito" in a for a in (js("Array.from(document.querySelectorAll('[role=alert], [role=status]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim()).filter(t => t)") or [])), 30)
avisos2 = js("Array.from(document.querySelectorAll('[role=alert], [role=status]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim()).filter(t => t)") or []
print("   avisos:", avisos2)
confere("contraprova: com forma ligada a recusa nomeia a forma O7 Debito", any("Desligue ou troque a maquininha das formas O7 Debito antes de arquivar." in a for a in avisos2), avisos2)
confere("contraprova: a O7 Maq ligada segue Ativa", "Ativa" in item_da_adquirente("O7 Maq ligada"), item_da_adquirente("O7 Maq ligada"))

# --- 3. A ajuda do subcentro --------------------------------------------------------------------------------------------
passo("3. A ajuda do subcentro (A9): Lancamento direto e Nova conta a receber")
ir(HOJE)
confere("abre o painel Lancamento direto", bool(esperar(lambda: abrir_botao("Lançamento direto", 20), 90)), texto_do_main()[:200])
confere("a saida: o campo 'Subcentro de despesa' mostra a ajuda da A9", ajuda_do_campo("Subcentro de despesa") == AJUDA_A9, ajuda_do_campo("Subcentro de despesa"))
confere("a entrada: trocando o Tipo, 'Subcentro de receita' mostra a mesma ajuda", escolher("Tipo", "Entrada") is True and ajuda_do_campo("Subcentro de receita") == AJUDA_A9, [painel()[:200], ajuda_do_campo("Subcentro de receita")])
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
esperar(lambda: not painel_aberto(), 10)
ir(RECEBER)
esperar(lambda: any("O7-A1" in l for l in linhas_da_tabela()), 90)
confere("abre o painel Nova conta a receber", abrir_botao("Nova conta a receber"), texto_do_main()[:200])
confere("'Subcentro de receita' mostra a ajuda da A9 na conta a receber", ajuda_do_campo("Subcentro de receita") == AJUDA_A9, ajuda_do_campo("Subcentro de receita"))
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
esperar(lambda: not painel_aberto(), 10)

# --- o CPF do emitente barrado na tela (Q677) ----------------------------------------------------------------------------
CAMPO_DO_CPF = "Array.from(document.querySelectorAll('[role=dialog] input')).find(x => x.id.endsWith('-holder_document'))"


def quantas_frases():
    return js("document.body.innerText.split(" + repr(FRASE_CPF) + ").length - 1")


def espiar_envios():
    """Anota todo POST no momento da chamada: e o que prova que o envio barrado na tela nao saiu."""
    js("(() => { window.__envios = []; const f = window.fetch; window.fetch = (...a) => { if (a[1] && a[1].method === 'POST') window.__envios.push(String(a[0])); return f(...a); }; })()")


def envios():
    return [u for u in (js("window.__envios || []") or []) if "loja-do-topo" not in u]


def enviar_e_conferir_o_cpf(onde):
    """Envia e confere: a frase uma vez, embaixo do CPF, com o foco nele, o painel aberto e nenhum POST."""
    confere(onde + ": antes de enviar, sem a frase e com o foco fora do CPF", quantas_frases() == 0 and not js("document.activeElement === " + CAMPO_DO_CPF), quantas_frases())
    espiar_envios()
    enviar_painel()
    embaixo = lambda: js("(() => { const el = " + CAMPO_DO_CPF + "; return el ? el.parentElement.innerText : 'SEM CAMPO'; })()") or ""
    confere_quando(onde + ": a frase aparece embaixo do campo do CPF", lambda: FRASE_CPF in embaixo(), 10, embaixo)
    time.sleep(3)
    confere(onde + ": a frase aparece uma vez so na tela", quantas_frases() == 1, quantas_frases())
    confere(onde + ": o foco esta no campo do CPF", bool(js("document.activeElement === " + CAMPO_DO_CPF)), js("document.activeElement ? document.activeElement.tagName + ' ' + document.activeElement.id : null"))
    confere(onde + ": o painel segue aberto", painel_aberto())
    confere(onde + ": nada saiu para o servidor", envios() == [], envios())


def existe_o_rotulo(rotulo):
    """Sem isto, 'nada embaixo do campo' passaria tambem com o campo ausente."""
    return bool(js("Array.from(document.querySelectorAll('[role=dialog] label')).some(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + ")"))


def nada_embaixo(onde, rotulo):
    confere(onde + ": nada embaixo de '" + rotulo + "'", existe_o_rotulo(rotulo) and erro_do_campo(rotulo) == "", [existe_o_rotulo(rotulo), erro_do_campo(rotulo)])


# --- 4. Cheque por titulo -----------------------------------------------------------------------------------------------
passo("4. A receber por titulo: cheque com o CPF do emitente invalido")
ir(RECEBER)
esperar(lambda: any("O7-A1" in l for l in linhas_da_tabela()), 90)
confere("marca O7-A1 (O7 Ana)", marcar_titulo("O7-A1", "O7 Ana") is True)
confere("abre o painel Receber os marcados", abrir_botao("Receber os marcados"), texto_do_main()[:200])
confere("escolhe Cheque", escolher("Como pagaram", "Cheque (fica na carteira até compensar)") is True, painel()[:300])
preencher("Número do cheque", "7001")
confere("preenche o CPF invalido (a mascara entra sozinha)", preencher("CPF ou CNPJ do emitente", CPF_RUIM) not in ("SEM ROTULO", "SEM CAMPO"))
js("(() => { const d = document.querySelector('[role=dialog]'); const el = document.activeElement; if (el && el.blur) el.blur(); })()")
enviar_e_conferir_o_cpf("por titulo")
nada_embaixo("por titulo", "Cheque")
confere("o campo 'Valor a receber por título' NAO ficou com a recusa", erro_do_campo("Valor a receber por título") == "", erro_do_campo("Valor a receber por título"))
primeiro = js("(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Cheque'); const el = l && document.getElementById(l.htmlFor); return el ? (el.closest('label') ? '' : (Array.from(raiz.querySelectorAll('label')).filter(x => x.htmlFor === el.id).map(x => x.innerText.trim()))) : null; })()")
confere("o id do bloco e o do campo 'Número do cheque'", primeiro is not None and "Número do cheque" in primeiro, primeiro)
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
esperar(lambda: not painel_aberto(), 10)

# --- 4b. Cheque no fiado ------------------------------------------------------------------------------------------------
passo("4b. Fiado (por cliente): PIX no principal e cheque de CPF invalido numa linha extra")
ir(RECEBER + "?modo=cliente")
esperar(lambda: any("O7 Ana" in l for l in linhas_da_tabela()), 90)
confere("abre o painel Receber fiado de O7 Ana", abrir_pela_linha("O7 Ana", "Receber"), texto_do_main()[:200])
confere("o titulo do painel e Receber fiado", "Receber fiado" in painel(), painel()[:200])
preencher("Valor recebido (R$)", "60,00")
confere("escolhe a forma PIX", escolher("Como o cliente pagou", "PIX (entra na conta PIX da loja)") is True, painel()[:300])
if "Loja que recebe" in painel() and not js("(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Loja que recebe'); const el = document.getElementById(l.htmlFor); return /O7 Loja/.test(el.innerText || ''); })()"):
    confere("escolhe a loja O7 Loja", escolher("Loja que recebe", "O7 Loja") is True, painel()[:300])
confere("escolhe a Conta do PIX (O7 Pix)", bool(esperar(lambda: "Conta do PIX" in painel(), 20)) and escolher_por_prefixo("Conta do PIX", "O7 Pix") is True, painel()[:400])
confere("acrescenta outro meio (a Linha 2)", clicar("Acrescentar outro meio") and bool(esperar(lambda: "Linha 2" in painel(), 10)), painel()[-300:])
confere("a Linha 2 vira Cheque", escolher_pelo_aria("Meio da linha 2", "Cheque") is True, painel()[-300:])
preencher_pelo_aria("Valor da linha 2", "40,00")
confere("preenche o CPF invalido no cheque da Linha 2", preencher_pelo_final_do_id("-holder_document", CPF_RUIM) not in ("SEM CAMPO",))
confere("com o principal em PIX, o bloco 'Cheque' do principal NAO esta na tela", not js("Array.from(document.querySelectorAll('[role=dialog] label')).some(x => x.innerText.replace('*','').trim() === 'Cheque')"))
enviar_e_conferir_o_cpf("linha 2")
nada_embaixo("linha 2", "Outros meios")

passo("4c. Contraprova: o meio principal em Cheque, mesmo CPF invalido, barra igual e nao marca 'Cheque'")
js("(() => { const d = document.querySelector('[role=dialog]'); const b = Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === 'Remover'); if (b) b.click(); })()")
time.sleep(1)
confere("remove a Linha 2", "Linha 2" not in painel(), painel()[-300:])
confere("troca o meio principal para Cheque", escolher("Como o cliente pagou", "Cheque (fica na carteira até compensar)") is True, painel()[:300])
confere("agora o bloco 'Cheque' existe", bool(esperar(lambda: js("Array.from(document.querySelectorAll('[role=dialog] label')).some(x => x.innerText.replace('*','').trim() === 'Cheque')"), 10)))
preencher("Número do cheque", "7002")
preencher("CPF ou CNPJ do emitente", CPF_RUIM)
enviar_e_conferir_o_cpf("principal")
nada_embaixo("principal", "Cheque")
confere("e 'Outros meios' ficou sem recusa", erro_do_campo("Outros meios") == "", erro_do_campo("Outros meios"))
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
esperar(lambda: not painel_aberto(), 10)

# --- 5. Q479 -------------------------------------------------------------------------------------------------------------
passo("5. Editar a venda de R$ 300,00 feita no credito em 3x")
loja = [l for l in api("GET", "/api/v1/emporio/establishments")["body"]["data"] if l["name"] == "O7 Loja"][0]


def venda_3x():
    for v in api("GET", "/api/v1/emporio/sales?establishment_id=" + loja["id"])["body"]["data"]:
        d = api("GET", "/api/v1/emporio/sales/" + v["id"])["body"]["data"]
        if d["status"] == "concluida" and any(p.get("kind") == "credito_parcelado" for p in d["payments"]):
            return d
    return None


antiga = venda_3x()
confere("a venda em 3x existe", antiga is not None)
ir("/emporio/vender?editar=" + antiga["id"])
confere("o balcao abriu em modo edicao (Salvar a venda nova)", bool(esperar(lambda: "Salvar a venda nova" in texto_do_main(), 90)), texto_do_main()[:400])
principal = texto_do_main()
confere("aparece 'Venda original: crédito em 3x.'", "Venda original: crédito em 3x." in principal, principal[:600])
pos_original = principal.find("Venda original: crédito em 3x.")
confere("o aviso fica acima do campo de pagamento (antes do botao '+ O7 Rede antiga')", pos_original >= 0 and principal.find("+ O7 Rede antiga") > pos_original, principal[:600])
antes_do_clique = texto_do_main()
trecho_pg = antes_do_clique[antes_do_clique.find("Pagamento*"):][:500].replace("\n", " | ")
print("   pagamento ao abrir a edicao:", trecho_pg)
ja_tem_a_linha = js("Array.from(document.querySelectorAll('[aria-label^=\"Remover pagamento em\"]')).map(b => b.getAttribute('aria-label'))") or []
print("   linhas de pagamento ao abrir:", ja_tem_a_linha)
if not ja_tem_a_linha:
    confere("o balcao oferece a forma O7 Rede antiga (sem parcelado)", bool(esperar(lambda: clicar("+ O7 Rede antiga"), 40)))
else:
    confere("a edicao chega com a linha da forma O7 Rede antiga", ja_tem_a_linha == ["Remover pagamento em O7 Rede antiga"], ja_tem_a_linha)
time.sleep(1.5)
js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.trim() === 'Salvar a venda nova'); if (b) b.click(); })()")
esperar(lambda: TEXTO_Q479 in texto_do_main(), 60)
principal = texto_do_main()
print("   fim da tela:", principal[-700:].replace("\n", " | "))
print("   alertas:", js("Array.from(document.querySelectorAll('[role=alert]')).map(e => e.innerText.trim())"))
confere("a recusa da Q479 aparece com o texto exato", TEXTO_Q479 in principal, principal[-500:])
contexto = js("(() => { const els = Array.from(document.querySelectorAll('main *')).filter(e => e.children.length === 0 && (e.innerText || '').replace(/\\u00a0/g, ' ').includes('Esta venda foi feita no crédito em 3x')); const e = els[0]; if (!e) return null; const bloco = e.closest('[id]'); return [e.getAttribute('role'), bloco ? bloco.id : null, e.parentElement ? e.parentElement.innerText.replace(/\\u00a0/g, ' ').slice(0, 200) : null]; })()")
print("   contexto da recusa:", contexto)
confere("a recusa e um alerta ligado ao campo de pagamento (nao o rodape generico)", contexto is not None and (contexto[0] == "alert" or (contexto[1] or "") != ""), contexto)
confere("a venda original segue concluida (nada foi gravado)", api("GET", "/api/v1/emporio/sales/" + antiga["id"])["body"]["data"]["status"] == "concluida" and not api("GET", "/api/v1/emporio/sales/" + antiga["id"])["body"]["data"].get("replaced_by"))
