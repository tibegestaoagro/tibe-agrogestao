# Validacao viva da tesouraria do Meu Emporio (Documento Mestre, Entrega 4a;
# docs/superpowers/plans/2026-12-01-emporio-mestre-entrega-4a-tesouraria.md, Task 6b). Review Focus pela tela:
#
#   R3. O seletor Empresa (Hoje e Caixa): a soma dos numeros de cada empresa e o numero sem empresa; no Caixa inteiro
#       (saldos, contas, cheques, movimentos) uma empresa nao mostra o que e da outra; o link do cartao do Hoje leva a empresa
#   R1. O extrato de varios lugares (duas contas): a transferencia entre elas aparece nas duas pontas como "Interna" e
#       fica fora das entradas e saidas externas; o saldo final e a soma dos saldos das contas
#   R2. Transferencia com tarifa e comprovante: a tarifa vira conta paga no extrato da conta de origem; "Estornar" com
#       motivo devolve o saldo das duas contas e a tarifa e estornada UMA vez
#   R5. Estorno com destino sem dinheiro: a gerencia recusa (nada gravado); a conta pede confirmacao e, confirmada, segue
#   R4. Limite: a conta com limite fica negativa (usando o limite) e depois excedida, sem bloquear a transferencia
#   CSV baixa de verdade, o A4 abre com o extrato, e o celular (390 px) no extrato junto e nas disponibilidades
#
# Os valores estao no cabecalho do cenario (Tes Alfa: contas 690, 810 e 0 depois das transferencias; Tes Beta: 800 com limite de 2.000).
#
# cenario: scripts/_cenario-emporio-tesouraria.ts
# sessao: dono owner@example.com
import re
import datetime as _dt

NBSP = chr(160)
ALFA = "Tes Alfa"
BETA = "Tes Beta"
CAIXA = "/emporio/caixa"
# Onda 6: o Caixa em abas. Saldos, disponibilidades, contas e o "Juntar vários lugares" ficam em Contas;
# "Transferir dinheiro" e "Transferências do período", em Transferências; cartão e cheques, em A receber;
# caixas das lojas, em Gavetas; "Movimentos", em Movimentos.
CAIXA_CONTAS = CAIXA + "?aba=contas"
CAIXA_TRANSF = CAIXA + "?aba=transferencias"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def tem(texto):
    return texto.lower() in texto_do_main().lower()


def moeda(texto):
    """'R$ 1.234,56', '-R$ 725,00' ou 'R$ -725,00' viram float; None se nao achar valor."""
    m = re.search(r"(-?)\s*R\$\s*(-?)\s*([\d.]+,\d{2})", (texto or "").replace(NBSP, " "))
    if not m:
        return None
    n = float(m.group(3).replace(".", "").replace(",", "."))
    return -n if (m.group(1) or m.group(2)) else n


def secao(titulo_h2):
    """O texto da <section> do main cujo <h2> e `titulo_h2`."""
    return (js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === " + repr(titulo_h2) + "); const s = h && h.closest('section'); return s ? s.innerText : ''; })()") or "").replace(NBSP, " ")


def linha_na_secao(titulo_h2, trecho):
    """O texto (em uma linha) da primeira linha de tabela da secao que contem `trecho`."""
    return js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === " + repr(titulo_h2) + "); const s = h && h.closest('section'); if (!s) return null; const tr = Array.from(s.querySelectorAll('tbody tr')).find(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').includes(" + repr(trecho) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim() : null; })()")


def total_da_secao(titulo_h2, rotulo="Total"):
    """O valor da linha 'Total' (ou do rotulo) de uma secao de cartoes ou de tabela."""
    t = secao(titulo_h2)
    m = re.search(rotulo + r"\s+(-?R\$\s*-?[\d.]+,\d{2})", t)
    return moeda(m.group(1)) if m else None


def aguardar_empresa_na_url(esperada=None):
    def ok():
        q = js("location.search") or ""
        return ("empresa=" in q) if esperada is None else (("empresa=" + esperada) in q if esperada else "empresa=" not in q)
    return bool(esperar(ok, 40))


def id_da_empresa_na_url():
    m = re.search(r"empresa=([^&]+)", js("location.search") or "")
    return m.group(1) if m else ""


def escolher_empresa(nome):
    """Escolhe a empresa pelo seletor da tela (o clique de verdade) e espera a URL carregar `?empresa=`."""
    r = escolher("Empresa", nome)
    if r is not True:
        return r
    if not aguardar_empresa_na_url():
        return "URL NAO MUDOU"
    time.sleep(3)
    return True


def opcoes_de_empresa():
    """Os nomes que o seletor Empresa oferece (sem 'Todas as empresas')."""
    gatilho = "document.getElementById('filtro-empresa')"
    if _abrir_select(gatilho) != "ABERTO":
        return None
    nomes = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())") or []
    cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    time.sleep(0.8)
    return [n for n in nomes if n != "Todas as empresas"]


def selecionado_no_seletor():
    return (js("(document.getElementById('filtro-empresa') || { innerText: '' }).innerText") or "").strip()


def escolher_por_prefixo(rotulo, prefixo):
    """Como `escolher`, mas casa o comeco da opcao (o rotulo da conta traz o saldo, que muda)."""
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr(prefixo) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def rotulo_do_botao_de_enviar():
    return js("(() => { const b = document.querySelector('[role=dialog] button[type=submit]'); return b ? b.innerText.trim() : ''; })()")


def enviar_e_esperar_fechar():
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), 60))


def esperar_a_pagina(trecho, segundos=60):
    return bool(esperar(lambda: trecho.lower() in texto_do_main().lower(), segundos))


def saldo_da_conta(nome):
    """O saldo da linha da conta em 'Saldo de cada lugar' do Caixa."""
    return moeda(linha_na_secao("Saldo de cada lugar", nome))


def totais_do_extrato():
    """Os cinco totais do extrato de varios lugares, em reais."""
    t = texto_do_main()
    def pega(rotulo):
        m = re.search(rotulo + r":\s*(-?R\$\s*-?[\d.]+,\d{2})", t)
        return moeda(m.group(1)) if m else None
    return {
        "abertura": pega("Saldo de abertura"),
        "entradas": pega("Entradas externas"),
        "saidas": pega("Saídas externas"),
        "internas": pega("Transferências internas"),
        "fechamento": pega("Saldo de fechamento"),
    }


def linhas_do_extrato():
    """As linhas da tabela do extrato (a que tem a coluna 'Contraparte'), cada uma como texto numa linha so."""
    return js("(() => { const t = Array.from(document.querySelectorAll('main table')).find(x => x.innerText.toLowerCase().includes('contraparte')); if (!t) return []; return Array.from(t.querySelectorAll('tbody tr')).map(tr => tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim()); })()") or []


def marcar_lugar(trecho_do_rotulo):
    """Marca a caixa do 'Juntar vários lugares' cujo rotulo contem o trecho (o input e irmao do <label>, nao filho)."""
    return js("(() => { const l = Array.from(document.querySelectorAll('label')).find(x => x.innerText.includes(" + repr(trecho_do_rotulo) + ") && x.htmlFor.startsWith('juntar-')); if (!l) return 'SEM ROTULO'; const i = document.getElementById(l.htmlFor); if (!i) return 'SEM CAIXA'; if (!i.checked) i.click(); return i.checked; })()")


def ids_das_contas():
    """{nome: id} das contas que o formulario 'Juntar vários lugares' oferece."""
    pares = js("Array.from(document.querySelectorAll('input[name=lugares]')).filter(i => i.value.startsWith('conta:')).map(i => i.value + '|' + i.closest('div').textContent)") or []
    saida = {}
    for p in pares:
        valor, rotulo = p.split("|", 1)
        saida[rotulo.replace(" (Conta)", "").strip()] = valor.split(":", 1)[1]
    return saida


def clicar_na_linha_da_lista(nota, rotulo="Estornar"):
    """Clica no botao `rotulo` da linha de 'Transferencias do periodo' cuja observacao e exatamente `nota`."""
    return bool(js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Transferências do período'); const s = h && h.closest('section'); if (!s) return false; const tr = Array.from(s.querySelectorAll('tbody tr')).find(r => Array.from(r.querySelectorAll('span')).some(sp => sp.innerText.trim() === " + repr(nota) + ")); if (!tr) return false; const b = Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def linha_da_lista(nota):
    """A linha de 'Transferencias do periodo' cuja observacao e exatamente `nota`, como texto numa linha so."""
    return js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Transferências do período'); const s = h && h.closest('section'); if (!s) return null; const tr = Array.from(s.querySelectorAll('tbody tr')).find(r => Array.from(r.querySelectorAll('span')).some(sp => sp.innerText.trim() === " + repr(nota) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim() : null; })()")


def abrir_painel_de_estorno(nota):
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        clicar_na_linha_da_lista(nota)
        time.sleep(2)
    return painel_aberto()


def abrir_transferir():
    ok = bool(esperar(lambda: clicar("Transferir dinheiro"), 40))
    esperar(painel_aberto, 20)
    time.sleep(1)
    return ok and painel_aberto()


def baixar(caminho):
    """Baixa pelo fetch da pagina (a sessao vale). Devolve status, tipo, disposicao, BOM e texto."""
    expr = "fetch(" + repr(caminho) + ").then(async r => { const b = new Uint8Array(await r.arrayBuffer()); return { status: r.status, ct: r.headers.get('content-type'), cd: r.headers.get('content-disposition'), bom: Array.from(b.slice(0, 3)), texto: new TextDecoder('utf-8', { ignoreBOM: true }).decode(b) }; })"
    return js(expr)


def href_da_acao(rotulo, indice):
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).filter(x => x.innerText.trim() === " + repr(rotulo) + "); return a[" + str(indice) + "] ? a[" + str(indice) + "].getAttribute('href') : null; })()")


def aguardar_extrato_junto():
    return bool(esperar(lambda: "Extrato de 2 lugares" in texto_do_main() and totais_do_extrato()["fechamento"] is not None, 90))


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("dono")

# --- R3. Seletor Empresa no Hoje -----------------------------------------------------------------------------
passo("R3a. Hoje: o seletor Empresa, e a soma das empresas e o numero sem empresa")
ir("/emporio/financeiro")
esperar(lambda: "Posição de caixa" in texto_do_main(), 90)
confere("com mais de uma empresa o seletor Empresa aparece no Hoje", bool(js("!!document.getElementById('filtro-empresa')")), texto_principal(120))
empresas = opcoes_de_empresa() or []
print("   empresas do seletor:", empresas)
confere("o seletor oferece as duas empresas do cenario", ALFA in empresas and BETA in empresas, empresas)
hoje_total_sem = total_da_secao("Posição de caixa")
hoje_pagar_sem = total_da_secao("Vence hoje a pagar", r"contas? \(hoje ou atrasadas\)")
print("   sem empresa: posicao", hoje_total_sem, "a pagar hoje", hoje_pagar_sem)
confere("sem empresa o Hoje mostra a posicao e as contas de hoje", hoje_total_sem is not None and hoje_pagar_sem is not None, [hoje_total_sem, hoje_pagar_sem])
confere("sem empresa o link 'Ver as posições e o extrato' leva ao Caixa SEM empresa", "empresa=" not in (js("Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim() === 'Ver as posições e o extrato').getAttribute('href')") or ""))

soma_posicao = 0.0
soma_pagar = 0.0
por_empresa = {}
ids_empresa = {}
for nome in empresas:
    ir("/emporio/financeiro")
    esperar(lambda: "Posição de caixa" in texto_do_main(), 90)
    confere("escolhe a empresa " + nome + " pelo seletor", escolher_empresa(nome) is True, js("location.search"))
    esperar(lambda: total_da_secao("Posição de caixa") is not None or "Nenhum lugar com dinheiro" in texto_do_main(), 40)
    time.sleep(2)
    pos = total_da_secao("Posição de caixa") or 0.0
    pagar = total_da_secao("Vence hoje a pagar", r"contas? \(hoje ou atrasadas\)") or 0.0
    ids_empresa[nome] = id_da_empresa_na_url()
    por_empresa[nome] = (pos, pagar)
    soma_posicao += pos
    soma_pagar += pagar
    print("   ", nome, ": posicao", pos, "a pagar hoje", pagar)
    href = js("Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim() === 'Ver as posições e o extrato').getAttribute('href')") or ""
    confere("com " + nome + ", o link do cartao 'Posição de caixa' leva a empresa (" + ids_empresa[nome][:8] + ")", ("empresa=" + ids_empresa[nome]) in href, href)
    if nome in (ALFA, BETA):
        outra = BETA if nome == ALFA else ALFA
        confere("com " + nome + ", o Hoje nao mostra nada da " + outra + " nem das lojas do seed", outra not in texto_do_main() and "Loja Centro" not in texto_do_main(), texto_principal(200))
confere("a posicao: " + ", ".join(str(por_empresa[n][0]) for n in empresas) + " somam o total sem empresa (" + str(hoje_total_sem) + ")", abs(soma_posicao - (hoje_total_sem or 0)) < 0.005, [soma_posicao, hoje_total_sem])
confere("as contas de hoje a pagar das empresas somam o total sem empresa", abs(soma_pagar - (hoje_pagar_sem or 0)) < 0.005, [soma_pagar, hoje_pagar_sem])
confere("Tes Alfa tem R$ 1.500,00 de posicao e R$ 70,00 a pagar hoje", por_empresa.get(ALFA) == (1500.0, 70.0), por_empresa.get(ALFA))
confere("Tes Beta tem R$ 800,00 de posicao e R$ 30,00 a pagar hoje", por_empresa.get(BETA) == (800.0, 30.0), por_empresa.get(BETA))

passo("R3b. O link do cartao do Hoje abre o Caixa ja na empresa")
ir("/emporio/financeiro?empresa=" + ids_empresa[ALFA])
esperar(lambda: "Posição de caixa" in texto_do_main(), 90)
js("Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim() === 'Ver as posições e o extrato').click()")
esperar(lambda: js("location.pathname") == CAIXA, 60)
esperar(lambda: "Saldo de cada lugar" in texto_do_main(), 90)
time.sleep(2)
confere("o clique chega ao Caixa com a empresa na URL", js("location.pathname") == CAIXA and ("empresa=" + ids_empresa[ALFA]) in (js("location.search") or ""), js("location.href"))
confere("e o seletor do Caixa mostra Tes Alfa", selecionado_no_seletor() == ALFA, selecionado_no_seletor())

# --- R3c. O Caixa inteiro segue a empresa ------------------------------------------------------------------
passo("R3c. Caixa: uma empresa nao mostra o que e da outra (gavetas, contas, cheques, movimentos), e as somas fecham")
def texto_de_todas_as_abas(empresa_id):
    """O texto das cinco abas do Caixa da empresa, juntas (a tela inteira de antes das abas)."""
    partes = []
    for aba in ("gavetas", "contas", "receber", "transferencias", "movimentos"):
        ir(CAIXA + "?aba=" + aba + "&empresa=" + empresa_id)
        esperar(lambda: "Caixa" in texto_do_main(), 90)
        time.sleep(2.5)
        partes.append(texto_do_main())
    return "\n".join(partes)


ir(CAIXA_CONTAS)
esperar(lambda: "Saldo de cada lugar" in texto_do_main(), 90)
caixa_sem = total_da_secao("Saldo de cada lugar")
confere("sem empresa o Caixa tem a linha Total de 'Saldo de cada lugar'", caixa_sem is not None, caixa_sem)
confere("sem empresa o Caixa mostra as duas empresas do cenario (contas, aba Contas)", tem("Tes Alfa Banco 1") and tem("Tes Beta Banco"), texto_principal(100))
ir(CAIXA + "?aba=receber")
esperar(lambda: "Cheques" in texto_do_main(), 90)
time.sleep(2)
confere("sem empresa o Caixa mostra as duas empresas do cenario (cheques, aba A receber)", tem("Tes Alfa Cliente") and tem("Tes Beta Cliente"), texto_principal(100))
soma_caixa = 0.0
for nome in empresas:
    ir(CAIXA_CONTAS)
    esperar(lambda: "Saldo de cada lugar" in texto_do_main(), 90)
    confere("Caixa: escolhe " + nome, escolher_empresa(nome) is True, js("location.search"))
    esperar(lambda: "Saldo de cada lugar" in texto_do_main(), 60)
    time.sleep(3)
    soma_caixa += total_da_secao("Saldo de cada lugar") or 0.0
    if nome not in (ALFA, BETA):
        continue
    outra = BETA if nome == ALFA else ALFA
    t = texto_de_todas_as_abas(id_da_empresa_na_url())
    confere("Caixa de " + nome + ": nada da " + outra + " em tela nenhuma (saldos, contas, cheques, movimentos, transferencias)", outra not in t, [m for m in re.findall(outra + r"[\w ]*", t)][:3])
    confere("Caixa de " + nome + ": nada das lojas e contas do seed", "Loja Centro" not in t and "Conta da loja" not in t and "Depósito Central" not in t, texto_principal(150))
    confere("Caixa de " + nome + ": a gaveta, a conta, o cheque e o movimento dela estao la", (nome + " Loja") in t and (nome + " Banco") in t and (nome + " Cliente") in t and "Saldo inicial" in t, texto_principal(150))
confere("o Total de 'Saldo de cada lugar' de cada empresa soma o total sem empresa (" + str(caixa_sem) + ")", abs(soma_caixa - (caixa_sem or 0)) < 0.005, [soma_caixa, caixa_sem])

# --- C30 (controle). O deposito de cheque continua listando as contas de antes ------------------------------------
passo("R3d. Com a empresa escolhida, o deposito de cheque segue listando as contas de todas as empresas (C30)")
ir(CAIXA + "?aba=receber&empresa=" + ids_empresa[ALFA])
esperar(lambda: "Tes Alfa Cliente" in texto_do_main(), 90)


def abrir_deposito():
    fim_em = time.time() + 60
    while time.time() < fim_em:
        js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('Tes Alfa Cliente')); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === 'Depositar'); if (b && !document.querySelector('[role=dialog]')) b.click(); })()")
        if esperar(painel_aberto, 5):
            time.sleep(1)
            return True
    return False


confere("abre o painel Depositar do cheque da Tes Alfa", abrir_deposito(), texto_principal(200))
CONTA_DEP = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = raiz && Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Conta do depósito'); return l && document.getElementById(l.htmlFor); })()"
confere("abre a lista 'Conta do depósito'", _abrir_select(CONTA_DEP) == "ABERTO")
do_deposito = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.replace(/\\u00a0/g, ' ').trim())") or []
confere("o deposito lista as contas das duas empresas", "Tes Alfa Banco 1" in do_deposito and "Tes Beta Banco" in do_deposito, do_deposito)
press_key("Escape")
time.sleep(0.8)
# --- R1. O extrato de varios lugares -----------------------------------------------------------------------------
passo("R1. Extrato junto de duas contas: a transferencia interna aparece nas duas pontas e fica fora dos totais externos")
ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "Saldo de cada lugar" in texto_do_main(), 90)
time.sleep(2)
contas = ids_das_contas()
print("   contas do formulario Juntar:", contas)
confere("o formulario 'Juntar vários lugares' oferece as tres contas da Alfa e nenhuma da Beta", all(n in contas for n in ("Tes Alfa Banco 1", "Tes Alfa Banco 2", "Tes Alfa Banco 3")) and "Tes Beta Banco" not in contas, list(contas))
saldo_a1_0 = saldo_da_conta("Tes Alfa Banco 1")
saldo_a2_0 = saldo_da_conta("Tes Alfa Banco 2")
saldo_a3_0 = saldo_da_conta("Tes Alfa Banco 3")
print("   saldos: A1", saldo_a1_0, "A2", saldo_a2_0, "A3", saldo_a3_0)
confere("saldos de partida da Alfa: 690, 810 e 0", (saldo_a1_0, saldo_a2_0, saldo_a3_0) == (690.0, 810.0, 0.0), [saldo_a1_0, saldo_a2_0, saldo_a3_0])
js("(() => { const d = Array.from(document.querySelectorAll('details')).find(x => x.innerText.includes('Juntar vários lugares')); if (d && !d.open) d.querySelector('summary').click(); })()")
time.sleep(1)
confere("marca Tes Alfa Banco 1", marcar_lugar("Tes Alfa Banco 1") is True)
confere("marca Tes Alfa Banco 2", marcar_lugar("Tes Alfa Banco 2") is True)
confere("o botao 'Ver o extrato junto' abre o extrato de 2 lugares", clicar("Ver o extrato junto"))
confere("o extrato junto carrega", aguardar_extrato_junto(), texto_principal(200))
url_junto = js("location.pathname + location.search")
print("   url do extrato junto:", url_junto)
confere("a URL leva os dois lugares e a empresa", url_junto.count("conta%3A") + url_junto.count("conta:") >= 2 and ("empresa=" + ids_empresa[ALFA]) in url_junto, url_junto)
t0 = totais_do_extrato()
linhas0 = linhas_do_extrato()
print("   totais:", t0)
confere("abertura 0, entradas externas 1.760, saidas externas 260, internas 200, fechamento 1.500", t0 == {"abertura": 0.0, "entradas": 1760.0, "saidas": 260.0, "internas": 200.0, "fechamento": 1500.0}, t0)
internas0 = [l for l in linhas0 if "Interna" in l]
print("   linhas internas:", internas0)
confere("a transferencia entre as duas contas aparece em DUAS linhas marcadas 'Interna' (a saida da A1 e a entrada da A2)", len(internas0) == 2 and any("Tes Alfa Banco 1" in l and "- R$ 200,00" in l for l in internas0) and any("Tes Alfa Banco 2" in l and "+ R$ 200,00" in l for l in internas0), internas0)
confere("as transferencias para fora do extrato (gerencia e conta 3) NAO sao internas", all("Interna" not in l for l in linhas0 if "R5" in l), [l for l in linhas0 if "R5" in l])
confere("o saldo de fechamento (1.500) e a soma dos saldos das duas contas na tabela (690 + 810)", t0["fechamento"] == (saldo_a1_0 or 0) + (saldo_a2_0 or 0), [t0["fechamento"], saldo_a1_0, saldo_a2_0])
confere("entradas menos saidas externas fecham a variacao do saldo (a interna nao entra)", abs(t0["abertura"] + t0["entradas"] - t0["saidas"] - t0["fechamento"]) < 0.005, t0)
a1_id = contas["Tes Alfa Banco 1"]
a2_id = contas["Tes Alfa Banco 2"]
a3_id = contas["Tes Alfa Banco 3"]

# --- R2. Transferencia com tarifa e comprovante, e o estorno ----------------------------------------------------
passo("R2a. Transferir R$ 50,00 da Alfa Banco 2 para a Alfa Banco 1 com tarifa de R$ 5,00 e comprovante")
ir(CAIXA_TRANSF + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "Transferir dinheiro" in texto_do_main(), 90)
time.sleep(2)
confere("abre o painel 'Transferir dinheiro'", abrir_transferir(), painel()[:150])
confere("sem origem escolhida o painel NAO oferece tarifa", "Tarifa do banco" not in painel(), painel()[:300])
confere("escolhe a origem Tes Alfa Banco 2", escolher_por_prefixo("De", "Conta: Tes Alfa Banco 2") is True)
# C30: com empresa escolhida, o "Para" so oferece as contas dela (o banco exige empresa em toda conta).
PARA = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Para'); return l && document.getElementById(l.htmlFor); })()"
confere("abre a lista 'Para'", _abrir_select(PARA) == "ABERTO")
destinos = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.replace(/\\u00a0/g, ' ').trim())") or []
press_key("Escape")
time.sleep(0.8)
confere("'Para' oferece as contas da Tes Alfa", any(d.startswith("Conta: Tes Alfa Banco 1") for d in destinos), destinos)
confere("'Para' nao oferece a conta da Tes Beta", bool(destinos) and not any("Tes Beta Banco" in d for d in destinos), destinos)
confere("com origem em conta o painel oferece a tarifa e o comprovante", "Tarifa do banco" in painel() and "Comprovante" in painel(), painel()[:400])
confere("escolhe o destino Tes Alfa Banco 1", escolher_por_prefixo("Para", "Conta: Tes Alfa Banco 1") is True)
preencher("Valor (R$)", "50,00")
preencher("Tarifa do banco (R$)", "5,00")
preencher("Comprovante", "COMP-4A")
confere("a transferencia com tarifa fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: "COMP-4A" in texto_do_main(), 60)
lista = secao("Transferências do período")
ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: saldo_da_conta("Tes Alfa Banco 2") == 755.0, 60)
saldo_a1_1 = saldo_da_conta("Tes Alfa Banco 1")
saldo_a2_1 = saldo_da_conta("Tes Alfa Banco 2")
print("   saldos depois: A1", saldo_a1_1, "A2", saldo_a2_1)
confere("A1 sobe R$ 50,00 (740) e A2 cai R$ 55,00 (755): o valor mais a tarifa", (saldo_a1_1, saldo_a2_1) == (740.0, 755.0), [saldo_a1_1, saldo_a2_1])
confere("a lista mostra a transferencia com tarifa R$ 5,00 e o comprovante COMP-4A", "COMP-4A" in lista and "R$ 5,00" in lista and "R$ 50,00" in lista, lista[:500])
ir(url_junto)
confere("o extrato junto carrega de novo", aguardar_extrato_junto(), texto_principal(200))
t1 = totais_do_extrato()
linhas1 = linhas_do_extrato()
print("   totais depois:", t1)
tarifa = [l for l in linhas1 if "Tes Alfa Banco 2" in l and "- R$ 5,00" in l]
print("   linha da tarifa:", tarifa)
confere("a tarifa aparece como conta paga no extrato da conta de origem (Tes Alfa Banco 2, descricao Conta paga, saida de R$ 5,00)", len(tarifa) == 1 and "Conta paga" in tarifa[0], tarifa)
confere("R1: as entradas externas NAO mudam com a transferencia entre as duas contas (1.760)", t1["entradas"] == t0["entradas"], [t0["entradas"], t1["entradas"]])
confere("R1: so a tarifa entra nas saidas externas (260 + 5 = 265)", t1["saidas"] == t0["saidas"] + 5, [t0["saidas"], t1["saidas"]])
confere("R1: a transferencia nova entra nas internas (200 + 50 = 250)", t1["internas"] == t0["internas"] + 50, [t0["internas"], t1["internas"]])
confere("R1: o saldo final consolidado cai so a tarifa (1.500 para 1.495)", t1["fechamento"] == t0["fechamento"] - 5, [t0["fechamento"], t1["fechamento"]])
confere("R1: quatro linhas internas agora (duas transferencias, duas pontas)", len([l for l in linhas1 if "Interna" in l]) == 4, [l for l in linhas1 if "Interna" in l])

passo("R2b. Estornar a transferencia com motivo: os saldos voltam e a tarifa e estornada uma vez")
ir(CAIXA_TRANSF + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "COMP-4A" in texto_do_main(), 90)
time.sleep(2)
linha_t = secao("Transferências do período")
confere("a transferencia com tarifa tem o botao Estornar", bool(js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Transferências do período'); const s = h.closest('section'); const tr = Array.from(s.querySelectorAll('tbody tr')).find(r => r.innerText.includes('COMP-4A')); return !!tr && Array.from(tr.querySelectorAll('button')).some(b => b.innerText.trim() === 'Estornar'); })()")), linha_t[:200])
# A linha dela nao tem observacao: o clique e pela linha do comprovante.
def clicar_estornar_do_comprovante():
    return bool(js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Transferências do período'); const s = h.closest('section'); const tr = Array.from(s.querySelectorAll('tbody tr')).find(r => r.innerText.includes('COMP-4A')); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === 'Estornar'); if (!b) return false; b.click(); return true; })()"))
fim_em = time.time() + 60
while time.time() < fim_em and not painel_aberto():
    clicar_estornar_do_comprovante()
    time.sleep(2)
time.sleep(1)
confere("abre o painel 'Estornar a transferência'", painel_aberto() and "Estornar a transferência" in painel(), painel()[:200])
enviar_painel()
time.sleep(1.5)
print("   recusa do motivo:", erro_do_campo("Motivo"))
confere("sem motivo o painel recusa embaixo do campo 'Motivo'", "motivo" in erro_do_campo("Motivo").lower() and painel_aberto(), erro_do_campo("Motivo"))
preencher("Motivo", "Valor digitado errado")
confere("o estorno com motivo fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: "Estornada" in secao("Transferências do período"), 60)
lista2 = secao("Transferências do período")
ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: saldo_da_conta("Tes Alfa Banco 2") == 810.0, 60)
saldo_a1_2 = saldo_da_conta("Tes Alfa Banco 1")
saldo_a2_2 = saldo_da_conta("Tes Alfa Banco 2")
print("   saldos depois do estorno: A1", saldo_a1_2, "A2", saldo_a2_2)
confere("os saldos das duas contas voltam ao de antes (690 e 810), com a tarifa devolvida", (saldo_a1_2, saldo_a2_2) == (690.0, 810.0), [saldo_a1_2, saldo_a2_2])
confere("a lista mostra 'Estornada' com o motivo", "Estornada" in lista2 and "Motivo: Valor digitado errado" in lista2, lista2[:600])
ir(url_junto)
aguardar_extrato_junto()
t2 = totais_do_extrato()
linhas2 = linhas_do_extrato()
print("   totais depois do estorno:", t2)
estornos_da_tarifa = [l for l in linhas2 if "Estorno de baixa" in l]
print("   linhas de estorno de baixa:", estornos_da_tarifa)
confere("a tarifa e estornada UMA vez: uma so linha 'Estorno de baixa' de R$ 5,00 na Tes Alfa Banco 2", len(estornos_da_tarifa) == 1 and "Tes Alfa Banco 2" in estornos_da_tarifa[0] and "+ R$ 5,00" in estornos_da_tarifa[0], estornos_da_tarifa)
confere("o saldo final consolidado volta a 1.500", t2["fechamento"] == 1500.0, t2)
confere("as linhas de estorno da transferencia tambem sao internas (seis linhas internas: 3 transferencias, 2 pontas)", len([l for l in linhas2 if "Interna" in l]) == 6, len([l for l in linhas2 if "Interna" in l]))
ir(CAIXA_TRANSF + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "Estornada" in texto_do_main(), 90)
confere("a transferencia estornada nao oferece mais 'Estornar' (sem segunda vez)", not bool(js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Transferências do período'); const s = h.closest('section'); const tr = Array.from(s.querySelectorAll('tbody tr')).find(r => r.innerText.includes('COMP-4A')); return !!tr && Array.from(tr.querySelectorAll('button')).some(b => b.innerText.trim() === 'Estornar'); })()")), secao("Transferências do período")[:200])
# A segunda vez, direto na API (a tela ja barra): 409 TRANSFER_ALREADY_REVERSED.
_hoje = _dt.date.today()
resp = api("GET", "/api/v1/emporio/cash/transfers?de=" + (_hoje - _dt.timedelta(days=30)).isoformat() + "&ate=" + _hoje.isoformat() + "&company_id=" + ids_empresa[ALFA])
itens = (resp.get("body") or {}).get("data") or []
if isinstance(itens, dict):
    itens = itens.get("items") or itens.get("linhas") or []
alvo = next((x for x in itens if x.get("receipt_ref") == "COMP-4A"), None)
print("   transferencia achada pela API:", alvo and alvo.get("id"), resp.get("status"))
confere("achou a transferencia estornada pela API", bool(alvo), resp.get("status"))
r2 = api("POST", "/api/v1/emporio/cash/transfers/" + str((alvo or {}).get("id")) + "/reverse", {"operation_key": "roteiro-tesouraria-2a-vez", "reason": "Segunda vez"})
erro2 = ((r2.get("body") or {}).get("error") or {})
confere("o servidor recusa a segunda vez: 409 TRANSFER_ALREADY_REVERSED", r2["status"] == 409 and erro2.get("code") == "TRANSFER_ALREADY_REVERSED", r2)

# --- R5. Estorno com destino sem dinheiro ---------------------------------------------------------------------------
passo("R5a. Estorno cujo destino e a gerencia sem dinheiro: a recusa aparece e nada e gravado")
ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "Saldo de cada lugar" in texto_do_main(), 90)
time.sleep(2)
gerencia_0 = moeda(linha_na_secao("Saldo de cada lugar", "Tes Alfa Loja Com a gerência"))
print("   gerencia da Tes Alfa Loja antes:", gerencia_0)
confere("a gerencia da Alfa esta zerada e A1 tem R$ 690,00", gerencia_0 == 0.0 and saldo_da_conta("Tes Alfa Banco 1") == 690.0, [gerencia_0, saldo_da_conta("Tes Alfa Banco 1")])
ir(CAIXA_TRANSF + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "R5 gerencia" in texto_do_main(), 90)
time.sleep(2)
confere("abre o painel de estorno da transferencia A1 para a gerencia", abrir_painel_de_estorno("R5 gerencia"), painel()[:150])
preencher("Motivo", "Teste de gerencia sem dinheiro")
enviar_painel()
esperar(lambda: "gerência" in painel().lower() and ("insuficiente" in painel().lower() or "não tem" in painel().lower() or "dinheiro" in painel().lower() or "saldo" in painel().lower()) and rotulo_do_botao_de_enviar() == "Estornar", 40)
time.sleep(1.5)
recusa = painel()
print("   painel apos o envio:", recusa.replace("\n", " | ")[:400])
confere("o painel fica aberto e mostra a recusa de dinheiro insuficiente", painel_aberto() and re.search(r"n[ãa]o tem|insuficiente|sem dinheiro|saldo", recusa, re.I) is not None, recusa[:300])
confere("a recusa NAO e o aviso de saldo negativo (gerencia nunca fica negativa): o botao segue 'Estornar'", rotulo_do_botao_de_enviar() == "Estornar", rotulo_do_botao_de_enviar())
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
esperar(lambda: not painel_aberto(), 10)
ir(CAIXA_TRANSF + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "R5 gerencia" in texto_do_main(), 90)
time.sleep(2)
linha_g = linha_da_lista("R5 gerencia")
ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "Saldo de cada lugar" in texto_do_main(), 90)
time.sleep(2)
confere("nada foi gravado: a transferencia segue 'Estornar' (nao 'Estornada'), A1 segue 690 e a gerencia 0", bool(linha_g) and "Estornada" not in linha_g and saldo_da_conta("Tes Alfa Banco 1") == 690.0 and moeda(linha_na_secao("Saldo de cada lugar", "Tes Alfa Loja Com a gerência")) == 0.0, linha_g)

passo("R5b. Estorno cujo destino e uma conta sem saldo: o aviso de saldo negativo aparece e, confirmado, segue")
ir(CAIXA_TRANSF + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "R5 conta" in texto_do_main(), 90)
time.sleep(2)
confere("abre o painel de estorno da transferencia A1 para a Alfa Banco 3", abrir_painel_de_estorno("R5 conta"), painel()[:150])
preencher("Motivo", "Teste de conta sem saldo")
enviar_painel()
esperar(lambda: rotulo_do_botao_de_enviar() == "Confirmar mesmo assim", 40)
aviso = painel()
print("   painel:", aviso.replace("\n", " | ")[:400])
confere("o aviso traz 'Saldo atual R$ 0,00' e 'Depois deste estorno: -R$ 150,00'", "Saldo atual R$ 0,00" in aviso and "Depois deste estorno" in aviso and "150,00" in aviso, aviso[:300])
confere("o botao vira 'Confirmar mesmo assim'", rotulo_do_botao_de_enviar() == "Confirmar mesmo assim", rotulo_do_botao_de_enviar())
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
esperar(lambda: not painel_aberto(), 10)
ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "Saldo de cada lugar" in texto_do_main(), 90)
time.sleep(2)
confere("antes de confirmar nada mudou: A1 690 e A3 0", saldo_da_conta("Tes Alfa Banco 1") == 690.0 and saldo_da_conta("Tes Alfa Banco 3") == 0.0, [saldo_da_conta("Tes Alfa Banco 1"), saldo_da_conta("Tes Alfa Banco 3")])
ir(CAIXA_TRANSF + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: "R5 conta" in texto_do_main(), 90)
time.sleep(2)
abrir_painel_de_estorno("R5 conta")
preencher("Motivo", "Teste de conta sem saldo")
enviar_painel()
esperar(lambda: rotulo_do_botao_de_enviar() == "Confirmar mesmo assim", 40)
confere("a confirmacao estorna e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
esperar(lambda: "Estornada" in (linha_da_lista("R5 conta") or ""), 60)
linha_r5 = linha_da_lista("R5 conta")
ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[ALFA])
esperar(lambda: saldo_da_conta("Tes Alfa Banco 3") == -150.0, 60)
saldo_a1_5 = saldo_da_conta("Tes Alfa Banco 1")
saldo_a3_5 = saldo_da_conta("Tes Alfa Banco 3")
print("   saldos depois da confirmacao: A1", saldo_a1_5, "A3", saldo_a3_5)
confere("A1 volta a ter R$ 150,00 a mais (840) e a A3 fica em -R$ 150,00", (saldo_a1_5, saldo_a3_5) == (840.0, -150.0), [saldo_a1_5, saldo_a3_5])
confere("a lista mostra a de 'R5 conta' como Estornada", "Estornada" in (linha_r5 or ""), linha_r5)

# --- R4. Limite: nunca bloqueia ---------------------------------------------------------------------------------------
passo("R4. Beta Banco (R$ 800,00, limite de R$ 2.000,00): duas transferencias a deixam negativa e depois excedida, sem bloqueio")
ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[BETA])
esperar(lambda: "Disponibilidades" in texto_do_main() and "Tes Beta Banco" in texto_do_main(), 90)
time.sleep(2)
linha_d = linha_na_secao("Disponibilidades", "Tes Beta Banco")
print("   disponibilidades da Beta Banco antes:", linha_d)
confere("antes: proprio R$ 800,00, limite R$ 2.000,00, usado R$ 0,00, disponivel R$ 2.800,00, Em dia", bool(linha_d) and all(x in linha_d for x in ("R$ 800,00", "R$ 2.000,00", "R$ 0,00", "R$ 2.800,00", "Em dia")), linha_d)
for valor, esperado_proprio, usado, disponivel, situacao in (("1.000,00", -200.0, "R$ 200,00", "R$ 1.800,00", "Usando o limite"), ("1.900,00", -2100.0, "R$ 2.100,00", "-R$ 100,00", "Excedido")):
    ir(CAIXA_TRANSF + "&empresa=" + ids_empresa[BETA])
    esperar(lambda: "Transferir dinheiro" in texto_do_main(), 90)
    time.sleep(2)
    confere("abre o painel 'Transferir dinheiro'", abrir_transferir(), painel()[:150])
    confere("escolhe a origem Tes Beta Banco", escolher_por_prefixo("De", "Conta: Tes Beta Banco") is True)
    confere("escolhe o destino, a gerencia da Tes Beta Loja", escolher_por_prefixo("Para", "Com a gerência: Tes Beta Loja") is True)
    preencher("Valor (R$)", valor)
    enviar_painel()
    esperar(lambda: rotulo_do_botao_de_enviar() == "Confirmar mesmo assim", 40)
    aviso = painel()
    confere("o limite NAO bloqueia: sai o aviso de saldo negativo (Q402) e nao uma recusa", "Saldo atual" in aviso and rotulo_do_botao_de_enviar() == "Confirmar mesmo assim", aviso[:300])
    confere("a confirmacao transfere R$ " + valor + " e fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
    ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[BETA])
    esperar(lambda: saldo_da_conta("Tes Beta Banco") == esperado_proprio, 60)
    time.sleep(2)
    linha_d = linha_na_secao("Disponibilidades", "Tes Beta Banco")
    print("   disponibilidades da Beta Banco:", linha_d)
    confere("a conta fica em " + str(esperado_proprio) + " no Saldo de cada lugar", saldo_da_conta("Tes Beta Banco") == esperado_proprio, saldo_da_conta("Tes Beta Banco"))
    esperar(lambda: situacao in (linha_na_secao("Disponibilidades", "Tes Beta Banco") or ""), 40)
    linha_d = linha_na_secao("Disponibilidades", "Tes Beta Banco") or ""
    confere("disponibilidades: usado " + usado + ", disponivel " + disponivel + " e situacao '" + situacao + "'", usado in linha_d and disponivel in linha_d and situacao in linha_d and "R$ 2.000,00" in linha_d, linha_d)
tb = secao("Disponibilidades")
confere("o subtotal da Beta separa os negativos (R$ -2.100,00 / -R$ 2.100,00) dos positivos", re.search(r"Negativos\s+-R\$\s*2\.100,00", tb) is not None, tb[tb.find("Subtotal"):tb.find("Subtotal") + 200])
ir(CAIXA_CONTAS)
esperar(lambda: "Disponibilidades" in texto_do_main() and "Soma de empresas diferentes" in texto_do_main(), 90)
confere("sem empresa, o consolidado leva a frase 'Soma de empresas diferentes'", tem("Soma de empresas diferentes: o dinheiro de uma não está livre para a outra."), "")
linha_a3 = linha_na_secao("Disponibilidades", "Tes Alfa Banco 3") or ""
print("   disponibilidades da Alfa Banco 3 (negativa, sem limite):", linha_a3)
confere("conta negativa SEM limite aparece 'Excedido' (A3: -R$ 150,00)", "-R$ 150,00" in linha_a3 and "Excedido" in linha_a3, linha_a3)

# --- CSV e A4 ------------------------------------------------------------------------------------------------------------
passo("CSV e A4: o extrato junto baixa a planilha e abre a folha com o extrato")
ir(url_junto)
aguardar_extrato_junto()
csv_href = href_da_acao("Baixar planilha", 0)
imp_href = href_da_acao("Imprimir ou salvar em PDF", 0)
print("   hrefs:", csv_href, imp_href)
confere("o botao 'Baixar planilha' tem o atributo download e o 'Imprimir' abre em outra aba", bool(js("Array.from(document.querySelectorAll('main a')).filter(a => a.innerText.trim() === 'Baixar planilha')[0].hasAttribute('download')")) and js("Array.from(document.querySelectorAll('main a')).filter(a => a.innerText.trim() === 'Imprimir ou salvar em PDF')[0].target") == "_blank")
arq = baixar(csv_href)
linhas_csv = [l for l in arq["texto"].replace("﻿", "").split("\r\n") if l != ""]
print("   csv (cabecalho e 3 linhas):", linhas_csv[:4])
confere("o CSV baixa: 200, text/csv utf-8, BOM, 'attachment'", arq["status"] == 200 and (arq["ct"] or "").startswith("text/csv") and arq["bom"] == [239, 187, 191] and "attachment" in (arq["cd"] or ""), [arq["status"], arq["ct"], arq["cd"], arq["bom"]])
confere("o CSV traz as duas contas, a observacao da interna e as virgulas decimais", "Tes Alfa Banco 1" in arq["texto"] and "Tes Alfa Banco 2" in arq["texto"] and "interna A1 A2" in arq["texto"] and re.search(r"\d+,\d{2}", arq["texto"]) is not None, linhas_csv[:5])
confere("o CSV nao traz lugar de fora do extrato (Tes Beta)", "Tes Beta" not in arq["texto"], "")
ir(imp_href)
esperar(lambda: "Imprimir" in (js("Array.from(document.querySelectorAll('button')).map(b => b.innerText.trim()).join('|')") or ""), 60)
folha = texto_do_main()
print("   folha A4:", folha[:2200].replace("\n", " | "))
confere("a folha A4 do extrato traz as duas contas, 'Emitido em' e o botao Imprimir", "Tes Alfa Banco 1" in folha and "Tes Alfa Banco 2" in folha and "Emitido em" in folha and bool(js("Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim() === 'Imprimir')")), folha[:300])
confere("a folha traz os totais externos e internos e marca as linhas internas (selo 'Interna' em ao menos duas linhas)", "entradas externas" in folha.lower() and "transferências internas" in folha.lower() and folha.lower().count("interna") >= 3, folha[:600])
ir(CAIXA_CONTAS + "&empresa=" + ids_empresa[BETA])
esperar(lambda: "Disponibilidades" in texto_do_main(), 90)
csv_disp = href_da_acao("Baixar planilha", 0)
imp_disp = href_da_acao("Imprimir ou salvar em PDF", 0)
print("   hrefs das disponibilidades:", csv_disp, imp_disp)
confere("os botoes das disponibilidades levam a empresa escolhida", ids_empresa[BETA] in (csv_disp or "") and ids_empresa[BETA] in (imp_disp or ""), [csv_disp, imp_disp])
arq2 = baixar(csv_disp)
confere("o CSV das disponibilidades baixa com a Beta e sem a Alfa", arq2["status"] == 200 and "Tes Beta Banco" in arq2["texto"] and "Tes Alfa" not in arq2["texto"], [arq2["status"], arq2["texto"][:200]])
ir(imp_disp)
esperar(lambda: "Imprimir" in (js("Array.from(document.querySelectorAll('button')).map(b => b.innerText.trim()).join('|')") or ""), 60)
folha2 = texto_do_main()
confere("a folha A4 das disponibilidades traz a Beta, a situacao 'Excedido' e o botao Imprimir", "Tes Beta Banco" in folha2 and "Excedido" in folha2 and "Tes Alfa" not in folha2, folha2[:400])

# --- Celular -----------------------------------------------------------------------------------------------------------------
passo("Celular (390 px): extrato de varios lugares e disponibilidades")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=900, deviceScaleFactor=2, mobile=True)
ir(url_junto)
aguardar_extrato_junto()
time.sleep(2)
largura = js("document.documentElement.scrollWidth")
confere("a 390 px a pagina do extrato junto nao rola de lado", largura is not None and largura <= 390, largura)
confere("a 390 px os totais e a tabela do extrato estao na tela", tem("Entradas externas") and tem("Saldo") and bool(js("(() => { const t = Array.from(document.querySelectorAll('main table')).find(x => x.innerText.toLowerCase().includes('contraparte')); return !!t && t.getBoundingClientRect().width > 0; })()")), texto_principal(150))
tabela_cabe = js("(() => { const t = Array.from(document.querySelectorAll('main table')).find(x => x.innerText.toLowerCase().includes('contraparte')); const w = t && t.parentElement; return w ? [w.scrollWidth, w.clientWidth, getComputedStyle(w).overflowX] : null; })()")
confere("a tabela larga rola DENTRO do proprio quadro (overflow-x), nao a pagina", bool(tabela_cabe) and tabela_cabe[2] in ("auto", "scroll"), tabela_cabe)
ir(CAIXA_CONTAS)
esperar(lambda: "Disponibilidades" in texto_do_main(), 90)
time.sleep(2)
largura = js("document.documentElement.scrollWidth")
confere("a 390 px a pagina das disponibilidades nao rola de lado", largura is not None and largura <= 390, largura)
confere("a 390 px a situacao e o consolidado aparecem", tem("Excedido") and tem("Soma de empresas diferentes"), "")
js("(() => { const d = Array.from(document.querySelectorAll('details')).find(x => x.innerText.includes('Juntar vários lugares')); if (d && !d.open) d.querySelector('summary').click(); })()")
time.sleep(1)
alvo_toque = js("(() => { const i = document.querySelector('input[name=lugares]'); if (!i) return null; const d = i.closest('div'); return d.getBoundingClientRect().height; })()")
confere("a 390 px a linha de cada caixa do 'Juntar vários lugares' tem altura de toque (>= 44 px)", alvo_toque is not None and alvo_toque >= 43.5, alvo_toque)
cdp("Emulation.clearDeviceMetricsOverride")
