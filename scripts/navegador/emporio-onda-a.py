# Validacao viva do Meu Emporio, Onda A (o saldo projetado no extrato e o produto insumo / a embalagem so para compra), pela
# tela, como Dono (spec 2026-12-14-emporio-notas-e-saldo-projetado-design, 4.1 e 4.2):
#
#   1. extrato da conta com o periodo padrao: a faixa "Daqui para frente" e a linha "Mais 2 agendados depois de <hoje>", e o
#      saldo dela igual ao "Com agendados" do topo
#   2. periodo ate hoje + 10: as duas linhas com a etiqueta "Agendado", sem a linha de resumo e sem a secao "Agendados" separada
#   3. a coluna Saldo segue la com o filtro "Nao conferidas" ligado
#   4. extrato consolidado (a conta e a poupanca): a faixa, o resumo no fim da tabela e o "Com agendados" no topo
#   5. Vender: a busca pelo nome do insumo nao acha nada; bipar o codigo da "Caixa com 600" nao acha nada; a "Unidade" do mesmo
#      produto acha
#   6. ficha do produto: o interruptor de insumo e a etiqueta "Insumo"; a etiqueta "So para compra" so na Caixa com 600
#
# cenario: scripts/_cenario-emporio-onda-a.ts
# sessao: dono oa-dono@teste.local
import datetime
import re

NBSP = chr(160)
CAIXA = "/emporio/caixa"
EXTRATO = "/emporio/caixa/extrato"
CODIGO_UNIDADE = "7891000100103"
CODIGO_CAIXA_600 = "5901234123457"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:500].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def linhas_da_tabela():
    return js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []


def cabecalhos():
    # O innerText do cabecalho vem em maiusculas (text-transform): compara-se em minusculas.
    return [h.lower() for h in (js("Array.from(document.querySelectorAll('main thead th')).map(h => h.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or [])]


def linhas_com(trecho):
    return [l for l in linhas_da_tabela() if trecho in l]


def abrir_botao(rotulo, segundos=60):
    """Abre o painel pelo PRIMEIRO botao do main cujo texto e exatamente `rotulo` ("Editar" nao pode pegar "Editar nome")."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => !x.disabled && x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


def fechar_painel():
    cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    esperar(lambda: not painel_aberto(), 10)


def tecla(key, code, vk, texto=None):
    base = dict(key=key, code=code, windowsVirtualKeyCode=vk, nativeVirtualKeyCode=vk, modifiers=0)
    if texto is not None:
        cdp("Input.dispatchKeyEvent", type="keyDown", text=texto, unmodifiedText=texto, **base)
    else:
        cdp("Input.dispatchKeyEvent", type="rawKeyDown", **base)
    cdp("Input.dispatchKeyEvent", type="keyUp", **base)
    time.sleep(0.15)


def digitar(texto):
    for c in texto:
        tecla(c, "Digit" + c if c.isdigit() else "Key" + c.upper(), ord(c.upper()), c)


def focar_busca():
    js("document.querySelector('input[data-atalho=busca]').focus()")
    time.sleep(0.3)


def limpar_busca():
    js("(() => { const el = document.querySelector('input[data-atalho=busca]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.4)


def ler_codigo(codigo):
    """Simula o leitor: foca a busca, digita o codigo com teclas reais e manda Enter."""
    focar_busca()
    digitar(codigo)
    tecla("Enter", "Enter", 13, "\r")
    time.sleep(1)


def digitar_na_busca(texto):
    focar_busca()
    js("(() => { const el = document.querySelector('input[data-atalho=busca]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(texto) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)


def itens_do_balcao():
    return js("Array.from(document.querySelectorAll('input[aria-label^=\"Quantidade do item\"]')).map(el => { const card = el.closest('.space-y-2'); const nome = card.querySelector('p.font-medium'); const ap = card.querySelector('button[aria-label^=\"Apresentação do item\"]'); const p1 = card.querySelector('p.text-xs'); return [nome ? nome.innerText : '', ap ? ap.innerText.trim() : (p1 ? p1.innerText.trim() : ''), el.value]; })") or []


def hoje_em_brasilia():
    return js("new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())")


def dia_mais(n):
    return (datetime.date.fromisoformat(hoje_em_brasilia()) + datetime.timedelta(days=n)).isoformat()


def ddmm(iso):
    return iso[8:10] + "/" + iso[5:7]


def reais(texto):
    return re.findall(r"-?\s?R\$\s?[\d.]+,\d{2}", texto)


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("dono")

# --- ids pela tela do Caixa -----------------------------------------------------------------------------------------------
ir(CAIXA)
esperar(lambda: len(linhas_com("OA Banco")) > 0, 120)


def id_do_lugar(nome):
    href = js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.startsWith(" + repr(nome) + ") && tr.querySelector('a')); const a = r && r.querySelector('a'); return a ? a.getAttribute('href') : null; })()")
    m = re.search(r"lugar=conta(?::|%3A)([^&]+)", href or "")
    return m.group(1) if m else None


conta_id = id_do_lugar("OA Banco")
poup_id = id_do_lugar("OA Poupanca")
confere("achou o Ver extrato da OA Banco e da OA Poupanca", bool(conta_id) and bool(poup_id), [conta_id, poup_id])
HOJE = hoje_em_brasilia()
HOJE_DDMM = ddmm(HOJE)

# --- 1. extrato com o periodo padrao -----------------------------------------------------------------------------------------
passo("1. Extrato da conta, periodo padrao: a faixa, o resumo e o saldo igual ao Com agendados")
ir(EXTRATO + "?lugar=conta:" + conta_id)
esperar(lambda: "daqui para frente" in texto_do_main().lower(), 120)
txt = re.sub(r"\s+", " ", texto_do_main())
print("   topo:", txt[:500])
linhas = linhas_da_tabela()
print("   linhas:", linhas)
com_agendados = re.search(r"Com agendados:\s*(-?\s?R\$\s?[\d.]+,\d{2})", txt)
topo = com_agendados.group(1).replace(" ", "") if com_agendados else None
confere("o topo traz 'Com agendados: R$ 9.850,00'", topo == "R$9.850,00", topo)
idx_faixa = next((i for i, l in enumerate(linhas) if l == "Daqui para frente" or l.upper() == "DAQUI PARA FRENTE"), -1)
resumo_txt = "Mais 2 agendados depois de " + HOJE_DDMM
idx_resumo = next((i for i, l in enumerate(linhas) if resumo_txt in l), -1)
confere("a faixa 'Daqui para frente' existe", idx_faixa >= 0, linhas)
confere("a linha '" + resumo_txt + "' existe e vem DEPOIS da faixa", idx_resumo > idx_faixa >= 0, linhas)
if idx_resumo >= 0:
    saldo_resumo = reais(linhas[idx_resumo])
    print("   valores da linha de resumo:", saldo_resumo)
    confere("o saldo da linha de resumo e o 'Com agendados' do topo (R$ 9.850,00)", len(saldo_resumo) >= 2 and saldo_resumo[-1].replace(" ", "") == topo, [saldo_resumo, topo])
    confere("a linha de resumo soma -R$ 150,00 (300 saindo, 150 entrando)", any(v.replace(" ", "") == "-R$150,00" for v in saldo_resumo) or "- R$ 150,00" in linhas[idx_resumo], linhas[idx_resumo])
confere("o cabecalho tem a coluna Saldo", "saldo" in cabecalhos(), cabecalhos())
confere("nenhuma linha agendada ficou ANTES da faixa", not any("Agendado" in l for l in linhas[:max(idx_faixa, 0)]), linhas)

# --- 2. periodo ate hoje + 10 --------------------------------------------------------------------------------------------------
passo("2. Periodo ate hoje + 10: as duas linhas com a etiqueta Agendado, sem resumo e sem a secao Agendados")
ir(EXTRATO + "?lugar=conta:" + conta_id + "&de=" + dia_mais(-3) + "&ate=" + dia_mais(10))
esperar(lambda: "daqui para frente" in texto_do_main().lower() and "Cartão" in texto_do_main(), 120)
txt = re.sub(r"\s+", " ", texto_do_main())
linhas = linhas_da_tabela()
print("   linhas:", linhas)
baixa = [l for l in linhas if "Agendado" in l and "R$ 300,00" in l]
cartao = [l for l in linhas if "Cartão: 1 parcela" in l and "Agendado" in l and "R$ 150,00" in l]
confere("a baixa de R$ 300,00 (saida) aparece com a etiqueta Agendado", len(baixa) == 1 and "- R$ 300,00" in baixa[0], baixa)
confere("a parcela 'Cartão: 1 parcela' de R$ 150,00 aparece com a etiqueta Agendado", len(cartao) == 1 and "+ R$ 150,00" in cartao[0], cartao)
confere("as duas ficam na data de hoje + 3", len(baixa) == 1 and len(cartao) == 1 and baixa[0].startswith(dia_mais(3)[8:] + "/" + dia_mais(3)[5:7]) and cartao[0].startswith(dia_mais(3)[8:] + "/" + dia_mais(3)[5:7]), [baixa, cartao])
confere("nao ha a linha de resumo 'Mais ... agendados depois de' (tudo cabe no periodo)", "agendados depois de" not in txt and "agendado depois de" not in txt, txt[:600])
confere("a secao 'Agendados' separada nao existe (nem como titulo)", not js("Array.from(document.querySelectorAll('main h1, main h2, main h3, main h4, main p, main span, main div')).some(e => e.children.length === 0 && e.innerText.trim().replace(/\\u00a0/g, ' ') === 'Agendados')"), txt[:400])
saldos = [reais(l)[-1].replace(" ", "") for l in (baixa + cartao)]
confere("o saldo corrido da ultima linha agendada e o 'Com agendados' do topo", "R$9.850,00" in saldos, saldos)

# --- 3. filtro Nao conferidas --------------------------------------------------------------------------------------------------
passo("3. Filtro 'Não conferidas' ligado: a coluna Saldo segue la")
ir(EXTRATO + "?lugar=conta:" + conta_id + "&carimbo=sem")
esperar(lambda: "Filtro ligado" in texto_do_main(), 120)
txt = re.sub(r"\s+", " ", texto_do_main())
print("   cabecalhos:", cabecalhos())
confere("o aviso do filtro esta na tela (o filtro pegou)", "Filtro ligado (não conferidas)" in txt, txt[:500])
confere("a coluna Saldo esta no cabecalho com o filtro ligado", "saldo" in cabecalhos(), cabecalhos())
confere("e a faixa 'Daqui para frente' tambem", "daqui para frente" in txt.lower(), txt[-300:])
linhas = linhas_da_tabela()
com_data = [l for l in linhas if re.match(r"\d{2}/\d{2}", l)]
confere("as linhas de lancamento tem valor (R$) alem do Valor, na coluna Saldo (nao so traco)", len(com_data) > 0 and all(l.count("R$") >= 2 for l in com_data), com_data)

# --- 4. consolidado ------------------------------------------------------------------------------------------------------------
passo("4. Extrato consolidado (OA Banco + OA Poupanca): a faixa, o resumo e o Com agendados")
ir(EXTRATO + "?lugares=conta:" + conta_id + ",conta:" + poup_id)
esperar(lambda: "daqui para frente" in texto_do_main().lower(), 120)
txt = re.sub(r"\s+", " ", texto_do_main())
linhas = linhas_da_tabela()
print("   topo:", txt[:500])
print("   linhas:", linhas)
m = re.search(r"Com agendados:\s*(-?\s?R\$\s?[\d.]+,\d{2})", txt)
topo = m.group(1).replace(" ", "") if m else None
confere("o topo do consolidado traz 'Com agendados: R$ 10.350,00' (9.850 + 500)", topo == "R$10.350,00", topo)
idx_faixa = next((i for i, l in enumerate(linhas) if l.upper() == "DAQUI PARA FRENTE"), -1)
idx_resumo = next((i for i, l in enumerate(linhas) if resumo_txt in l), -1)
confere("a faixa 'Daqui para frente' esta na tabela do consolidado", idx_faixa >= 0, linhas)
confere("a linha '" + resumo_txt + "' vem depois da faixa, no fim da tabela", idx_resumo > idx_faixa >= 0 and idx_resumo == len(linhas) - 1, linhas)
if idx_resumo >= 0:
    v = reais(linhas[idx_resumo])
    confere("o saldo da linha de resumo e o 'Com agendados' do topo", len(v) >= 1 and v[-1].replace(" ", "") == topo, [v, topo])
confere("o cabecalho tem 'Saldo' (igual ao extrato da conta)", "saldo" in cabecalhos(), cabecalhos())

# --- 5. Vender -----------------------------------------------------------------------------------------------------------------
passo("5. Vender: o insumo e a embalagem so para compra nao aparecem; a Unidade aparece")
ir("/emporio/vender")
escolher("Loja", "OA Loja")
confere("a busca do balcao existe", bool(esperar(lambda: js("!!document.querySelector('input[data-atalho=busca]')"), 60)), texto_do_main()[:300])
digitar_na_busca("OA Milho")
txt = texto_do_main()
confere("buscar pelo nome do insumo: 'Nenhum produto com esse nome.'", "Nenhum produto com esse nome." in txt, txt[:500])
confere("e o botao 'Adicionar' do insumo nao existe", not js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.includes('OA Milho'))"))
digitar_na_busca("OA Ovo")
confere("a busca pelo produto 'OA Ovo' acha o produto (contraprova da busca)", bool(js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.includes('OA Ovo'))")), texto_do_main()[:500])
limpar_busca()
ler_codigo("9780201379624")
txt = texto_do_main()
confere("bipar o codigo do Saco do insumo: nao entra no balcao e avisa", itens_do_balcao() == [] and "Nenhum produto com o código 9780201379624." in txt, [itens_do_balcao(), txt[:400]])
limpar_busca()
ler_codigo(CODIGO_CAIXA_600)
txt = texto_do_main()
confere("bipar o codigo da 'Caixa com 600': nao entra no balcao e avisa 'Nenhum produto com o código'", itens_do_balcao() == [] and "Nenhum produto com o código " + CODIGO_CAIXA_600 in txt, [itens_do_balcao(), txt[:400]])
limpar_busca()
ler_codigo(CODIGO_UNIDADE)
it = itens_do_balcao()
print("   itens:", it)
confere("bipar o codigo da 'Unidade' do mesmo produto entra no balcao (OA Ovo, Unidade, 1)", it == [["OA Ovo", "Unidade", "1"]], it)

# --- 6. ficha do produto ---------------------------------------------------------------------------------------------------
passo("6. Ficha do produto: o interruptor de insumo e as etiquetas")
ir("/emporio/produtos")
esperar(lambda: len(linhas_com("OA Milho insumo")) > 0, 120)
lista = linhas_da_tabela()
print("   lista de produtos:", lista)
confere("na lista, o insumo leva a etiqueta 'Insumo' e o outro produto nao", any("OA Milho insumo" in l and "Insumo" in l.replace("OA Milho insumo", "") for l in lista) and not any("OA Ovo" in l and "Insumo" in l for l in lista), lista)


def href_do_produto(nome):
    return js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.includes(" + repr(nome) + ")); const a = r && r.querySelector('a[href*=\"/emporio/produtos/\"]'); return a ? a.getAttribute('href') : null; })()")


h_milho = href_do_produto("OA Milho insumo")
h_ovo = href_do_produto("OA Ovo")
confere("achou o link dos dois produtos", bool(h_milho) and bool(h_ovo), [h_milho, h_ovo])

ir(h_milho)
esperar(lambda: "OA Milho insumo" in texto_do_main(), 120)
cab_txt = js("(document.querySelector('main h1') ? document.querySelector('main h1').parentElement.innerText : '')") or ""
etiquetas = js("Array.from(document.querySelectorAll('main span, main div')).filter(e => e.children.length === 0 && !e.closest('table, label')).map(e => e.innerText.trim())") or []
confere("a ficha do insumo mostra a etiqueta 'Insumo' (a Badge, texto exato)", "Insumo" in etiquetas, etiquetas)
confere("abre o painel Dados comerciais (Editar)", abrir_botao("Editar"), texto_do_main()[:200])
marcado = js("(() => { const i = document.querySelector('[role=dialog] input[id$=\"is_supply\"]'); return i ? i.checked : 'SEM CAIXA'; })()")
confere("o interruptor 'Insumo: não se vende' esta ligado no insumo", marcado is True, marcado)
fechar_painel()

ir(h_ovo)
esperar(lambda: "OA Ovo" in texto_do_main(), 120)
principal = re.sub(r"\s+", " ", texto_do_main())
print("   ficha do OA Ovo:", principal[:700])
linhas = linhas_da_tabela()
caixa600 = [l for l in linhas if l.startswith("Caixa com 600")]
unidade = [l for l in linhas if l.startswith("Unidade")]
confere("a linha 'Caixa com 600' leva a etiqueta 'Só para compra'", len(caixa600) == 1 and "Só para compra" in caixa600[0], linhas)
confere("a linha 'Unidade' NAO leva a etiqueta", len(unidade) == 1 and "Só para compra" not in unidade[0], linhas)
confere("a ficha do produto que vende NAO leva a etiqueta 'Insumo' no cabecalho", "Insumo" not in principal[:300], principal[:300])
confere("abre o painel Dados comerciais do OA Ovo", abrir_botao("Editar"), texto_do_main()[:200])
marcado = js("(() => { const i = document.querySelector('[role=dialog] input[id$=\"is_supply\"]'); return i ? i.checked : 'SEM CAIXA'; })()")
confere("o interruptor 'Insumo: não se vende' esta desligado no OA Ovo", marcado is False, marcado)
fechar_painel()
