# Validacao viva da funcao Fiscal nas compras e nas notas (Q601, Q611, Q612):
#
#   1. Compras: Cancelar so na compra dele sem pagamento; Receber a pendente
#   2. Compra sem nota sem A vista e sem Entrada, lancada pela tela
#   3. Corrigir lancamento e Voltar para pendente, conforme quem lancou e se ha pagamento (tambem na sessao do Dono)
#   4. Prestacao de servico num item de NF-e, a troca para Uso e consumo sem classe, lancar em parcelas
#   5. 390 px: Compra sem nota e Lancar nota
#
# cenario: scripts/_cenario-emporio-fiscal.ts
# sessao: fiscal fc-fiscal@teste.local
# sessao: dono fc-dono@teste.local
import base64
import json
import os
import tempfile

NBSP = chr(160)
FOTOS = os.environ.get("TIBE_FOTOS", "")
with open(os.path.join(tempfile.gettempdir(), "tibe-fc", "dados.json"), encoding="utf-8") as f:
    D = json.load(f)

_PAINEL = "document.querySelector('[role=dialog]')"
SO_DESFAZ = "Você só desfaz o lançamento que fez e que ainda não tem pagamento."
SERVICO = "Prestação de serviço"


def pagina():
    return (js("(document.querySelector('main') || document.body).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = " + _PAINEL + "; return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def foto(nome):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        dados = cdp("Page.captureScreenshot", format="png")["data"]
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(dados))


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.2)


def botoes():
    return js("Array.from(document.querySelectorAll('main button')).map(e => e.innerText.trim()).filter(Boolean)") or []


def linha(texto):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(texto) + ")); return tr ? Array.from(tr.querySelectorAll('button')).map(e => e.innerText.trim()) : null; })()")


def abrir_painel(clicou, texto):
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if not painel_aberto():
            clicou()
        if esperar(lambda: texto in painel(), 6):
            time.sleep(1.0)
            return True
    return False


def fechar():
    press_key("Escape")
    time.sleep(0.5)
    js("(() => { const d = " + _PAINEL + "; const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    return bool(esperar(lambda: not painel_aberto(), 15))


def campo_do_painel(rotulo):
    return "(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"


def opcoes(gatilho):
    aberto = _abrir_select(gatilho)
    if aberto != "ABERTO":
        return aberto
    time.sleep(0.5)
    lidas = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())") or []
    press_key("Escape")
    time.sleep(0.6)
    return lidas


def escolher_em(gatilho, opcao):
    for _ in range(3):
        aberto = _abrir_select(gatilho)
        if aberto != "ABERTO":
            return aberto
        time.sleep(0.4)
        xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === " + repr(opcao) + ")")
        if not xy:
            return "SEM OPCAO"
        click_at_xy(xy[0], xy[1])
        time.sleep(0.8)
        # So a primeira linha: o gatilho da escolha com busca traz a seta numa segunda.
        if js("(" + gatilho + ").innerText.trim()").split("\n")[0].strip() == opcao:
            return True
    return js("(" + gatilho + ").innerText.trim()")


def por_rotulo_aria(rotulo):
    return "document.querySelector('[role=dialog] [aria-label=\\'" + rotulo + "\\']')"


def digitar_aria(rotulo, valor):
    return js("(() => { const el = " + por_rotulo_aria(rotulo) + "; if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def escolher_centro(trecho):
    r = js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === 'Centro de custo da despesa'); const b = l && document.getElementById(l.htmlFor); if (!b) return false; b.click(); return true; })()")
    if not r:
        return "SEM CAMPO"
    time.sleep(1.0)
    ok = js("(() => { const o = Array.from(document.querySelectorAll('[role=listbox] [role=option]')).find(x => x.innerText.includes(" + repr(trecho) + ")); if (!o) return false; o.click(); return true; })()")
    time.sleep(0.8)
    return True if ok else "SEM OPCAO"


def painel_no_celular(nome):
    pagina_sobra = js("document.documentElement.scrollWidth - window.innerWidth")
    sobra = js("(() => { const d = " + _PAINEL + "; return Math.max(0, ...[d, ...d.querySelectorAll('div,form')].filter(e => getComputedStyle(e).overflowX !== 'visible').map(e => e.scrollWidth - e.clientWidth)); })()")
    confere(nome + " a 390 px: nem a pagina nem o painel rolam de lado", (pagina_sobra or 0) <= 0 and (sobra or 0) <= 1, [pagina_sobra, sobra])
    foto(nome + "-390-topo")
    caixa = js("(() => { const b = " + _PAINEL + ".querySelector('button[type=submit]'); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); const alvo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), window.innerWidth, window.innerHeight, !!alvo && (alvo === b || b.contains(alvo))]; })()")
    ok = bool(caixa) and caixa[0] >= 0 and caixa[1] <= caixa[4] and caixa[2] >= 0 and caixa[3] <= caixa[5] and caixa[6]
    confere(nome + " a 390 px: o botao de salvar e alcancavel", ok, caixa)
    foto(nome + "-390-botao")


def nota(nid):
    return ((api("GET", "/api/v1/emporio/received-invoices/" + nid) or {}).get("body") or {}).get("data") or {}


entrar("fiscal")
largura(1280)

# --- 1 ---------------------------------------------------------------------------------
passo("1. Compras do Fiscal")
onde = ir("/emporio/compras")
confere("Compras abre com Compra sem nota e Bipar", onde == "/emporio/compras" and "Compra sem nota" in botoes() and "Bipar nota" in botoes(), botoes())
confere("a compra dele sem pagamento (R$ 51,00) tem Cancelar", linha("R$ 51,00") is not None and "Cancelar" in linha("R$ 51,00"), linha("R$ 51,00"))
confere("a compra dele com pagamento parcial (R$ 52,00) NAO tem Cancelar", linha("R$ 52,00") is not None and "Cancelar" not in linha("R$ 52,00"), linha("R$ 52,00"))
confere("a compra do Dono (R$ 53,00) tem Receber e NAO tem Cancelar", linha("R$ 53,00") is not None and "Receber" in linha("R$ 53,00") and "Cancelar" not in linha("R$ 53,00"), linha("R$ 53,00"))
foto("fiscal-compras")
js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.replace(/\\u00a0/g, ' ').includes('R$ 53,00')); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === 'Receber'); if (b) b.click(); })()")
confere("receber a compra pendente funciona", bool(esperar(lambda: linha("R$ 53,00") is not None and "Receber" not in linha("R$ 53,00"), 90)), linha("R$ 53,00"))

# --- 2 ---------------------------------------------------------------------------------
passo("2. Compra sem nota, so a prazo")
confere("abre Compra sem nota", abrir_painel(lambda: clicar("Compra sem nota"), "Forma de pagamento"), painel()[:200])
forma = campo_do_painel("Forma de pagamento")
confere("vem marcada A prazo", js("(" + forma + ").innerText.trim()") == "A prazo", js("(" + forma + ").innerText.trim()"))
lidas = opcoes(forma)
confere("sem a opcao À vista", lidas == ["A prazo", "Parcelada"], lidas)
confere("escolhe Parcelada", escolher_em(forma, "Parcelada") is True, "")
confere("Parcelada sem Entrada e sem origem do dinheiro", "Entrada (R$)" not in painel() and "De onde saiu o dinheiro" not in painel(), painel()[-600:])
confere("volta para A prazo", escolher_em(forma, "A prazo") is True, "")
r = escolher("Loja", "FC Matriz")
confere("escolhe a loja", r is True, r)
r = escolher_em(por_rotulo_aria("Produto do item 1"), "MAQ Filtro FC")
confere("escolhe o produto", r is True, r)
confere("quantidade e valor", digitar_aria("Quantidade do item 1", "1") is True and digitar_aria("Valor total do item 1", "54,00") is True, "")
preencher("Vencimento", "2027-03-15")
enviar_painel()
confere("a compra e registrada", bool(esperar(lambda: not painel_aberto(), 90)), painel()[-500:])
confere("a compra de R$ 54,00 aparece com Cancelar", bool(esperar(lambda: linha("R$ 54,00") is not None and "Cancelar" in linha("R$ 54,00"), 40)), linha("R$ 54,00"))

# --- 3 ---------------------------------------------------------------------------------
passo("3. Notas: Corrigir e Voltar para pendente (C2, C3)")
NOTAS = D["notas"]
ir("/emporio/compras/notas/" + NOTAS["8006"])
confere("8006, dele sem pagamento: tem Corrigir lancamento", "Corrigir lançamento" in botoes(), botoes())
ir("/emporio/compras/notas/" + NOTAS["8003"])
confere("8003, dele com pagamento parcial: sem Corrigir lancamento", "Corrigir lançamento" not in botoes(), botoes())
confere("8003: a frase de so desfazer o proprio sem pagamento", SO_DESFAZ in pagina(), pagina()[:1500])
foto("fiscal-nota-parcial")
ir("/emporio/compras/notas/" + NOTAS["8007"])
confere("8007, lancada por outra pessoa: sem Corrigir", "Corrigir lançamento" not in botoes(), botoes())
ir("/emporio/compras/notas/" + NOTAS["8002"])
confere("8002, de outra pessoa e reabrivel: sem Voltar para pendente", "Voltar para pendente" not in botoes(), botoes())
foto("fiscal-nota-alheia")
ir("/emporio/compras/notas/" + NOTAS["8005"])
confere("8005, descartada: ele ve Voltar para pendente", "Voltar para pendente" in botoes(), botoes())
entrar("dono")
ir("/emporio/compras/notas/" + NOTAS["8002"])
confere("Dono na 8002: tem Voltar para pendente", "Voltar para pendente" in botoes(), botoes())
ir("/emporio/compras/notas/" + NOTAS["8003"])
confere("Dono na 8003 (com pagamento): tem Corrigir", "Corrigir lançamento" in botoes(), botoes())
ir("/emporio/compras")
confere("Dono: a compra com pagamento parcial tem Cancelar", "Cancelar" in (linha("R$ 52,00") or []), linha("R$ 52,00"))
abrir_painel(lambda: clicar("Compra sem nota"), "Forma de pagamento")
lidas = opcoes(campo_do_painel("Forma de pagamento"))
confere("Dono: a Compra sem nota tem À vista", lidas == ["À vista", "A prazo", "Parcelada"], lidas)
fechar()

# --- 4 ---------------------------------------------------------------------------------
passo("4. Prestacao de servico num item de NF-e (D)")
entrar("fiscal")
ir("/emporio/compras/notas/" + NOTAS["8001"])
confere("abre o Lancar", abrir_painel(lambda: clicar("Lançar"), "Itens da nota"), painel()[:200])
fechado = js("(() => { const g = document.querySelector('[role=dialog] [data-item=\\'1\\'] button[aria-expanded]'); if (g && g.getAttribute('aria-expanded') === 'false') { g.click(); return true; } return false; })()")
time.sleep(0.8)
pag = campo_do_painel("Pagamento")
lidas = opcoes(pag)
confere("Pagamento do Fiscal: so Parcelas, sem À vista", lidas == ["Parcelas"] or (isinstance(lidas, list) and "À vista" not in lidas and "Parcelas" in lidas), lidas)
DESTINO = "document.querySelector('[role=dialog] button[aria-label=\\'Destino do item 1\\']')"
lidas = opcoes(DESTINO)
confere("os cinco destinos, com Prestacao de servico e sem Bonificacao", lidas == ["Uso e consumo", "Matéria-prima", "Mercadoria para revenda", SERVICO, "Outra despesa"], lidas)
confere("escolhe Prestacao de servico", escolher_em(DESTINO, SERVICO) is True, "")
radios = "document.querySelectorAll('[role=dialog] input[name=item-1-classe]')"
confere("servico: sem radios, sem produto, sem CFOP de entrada, com centro de custo", js(radios + ".length") == 0 and not js("!!document.querySelector('[role=dialog] [data-produto-do-item]')") and "CFOP de entrada sugerido" not in painel() and "Centro de custo da despesa" in painel(), painel()[-600:])
confere("troca para Uso e consumo", escolher_em(DESTINO, "Uso e consumo") is True, "")
marcados = js("Array.from(" + radios + ").map(r => [r.value, r.checked])")
confere("Uso e consumo so oferece Tributado e ST", [m[0] for m in marcados] == ["tributado", "st"], marcados)
print("  OBSERVADO na 8001 (CFOP 5102, sugestao Uso e consumo tributado): ao voltar de servico fica " + str([m[0] for m in marcados if m[1]]))
confere("volta para Prestacao de servico", escolher_em(DESTINO, SERVICO) is True, "")
foto("fiscal-lancar-servico")


def de_servico_para_uso(numero_da_nota, rotulo):
    fechar()
    ir("/emporio/compras/notas/" + NOTAS[numero_da_nota])
    confere(rotulo + ": abre o Lancar", abrir_painel(lambda: clicar("Lançar"), "Itens da nota"), painel()[:200])
    js("(() => { const g = document.querySelector('[role=dialog] [data-item=\\'1\\'] button[aria-expanded]'); if (g && g.getAttribute('aria-expanded') === 'false') g.click(); })()")
    time.sleep(0.8)
    r = escolher("Loja", "FC Matriz")
    confere(rotulo + ": escolhe a loja", r is True, r)
    atual = js("(() => { const b = " + DESTINO + "; return b ? b.innerText.trim() : ''; })()")
    print("  " + rotulo + ": o item abre em '" + str(atual) + "'")
    if atual != SERVICO:
        confere(rotulo + ": escolhe Prestacao de servico", escolher_em(DESTINO, SERVICO) is True, "")
    confere(rotulo + ": troca para Uso e consumo", escolher_em(DESTINO, "Uso e consumo") is True, "")
    marcados = js("Array.from(" + radios + ").map(r => [r.value, r.checked])")
    confere(rotulo + ": nenhum radio marcado", bool(marcados) and not any(m[1] for m in marcados), marcados)
    if "Centro de custo da despesa" in painel():
        confere(rotulo + ": escolhe o centro", escolher_centro("FC Limpeza") is True, "")
    enviar_painel()
    recusa = "Diga se o item 1 é Tributado ou ST."
    confere(rotulo + ": lancar recusa embaixo do item", bool(esperar(lambda: recusa in (js("(document.querySelector('[role=dialog] [data-item=\\'1\\']') || {}).innerText") or ""), 30)) and painel_aberto(), painel()[-600:])
    foto("fiscal-sem-classe-" + numero_da_nota)
    confere(rotulo + ": a nota continua pendente", nota(NOTAS[numero_da_nota]).get("status") == "pendente", nota(NOTAS[numero_da_nota]).get("status"))


de_servico_para_uso("8004", "8004 (sem sugestao)")

# --- 5 (nota) --------------------------------------------------------------------------
passo("5a. 390 px: Lancar nota")
fechar()
largura(390, 844)
ir("/emporio/compras/notas/" + NOTAS["8001"])
abrir_painel(lambda: clicar("Lançar"), "Itens da nota")
painel_no_celular("fiscal-lancar-nota")
fechar()
largura(1280)
entrar("dono")
largura(390, 844)
ir("/emporio/compras/notas/" + NOTAS["8001"])
abrir_painel(lambda: clicar("Lançar"), "Itens da nota")
painel_no_celular("dono-lancar-nota")
fechar()
ir("/emporio/compras")
abrir_painel(lambda: clicar("Compra sem nota"), "Forma de pagamento")
painel_no_celular("dono-nova-compra")
fechar()
largura(1280)
entrar("fiscal")

passo("4b. Lancar como servico, em parcelas")
ir("/emporio/compras/notas/" + NOTAS["8001"])
abrir_painel(lambda: clicar("Lançar"), "Itens da nota")
js("(() => { const g = document.querySelector('[role=dialog] [data-item=\\'1\\'] button[aria-expanded]'); if (g && g.getAttribute('aria-expanded') === 'false') g.click(); })()")
time.sleep(0.8)
r = escolher("Loja", "FC Matriz")
confere("escolhe a loja", r is True, r)
if (js("(" + DESTINO + ").innerText.trim()") != SERVICO):
    confere("escolhe Prestacao de servico", escolher_em(DESTINO, SERVICO) is True, "")
confere("escolhe o centro", escolher_centro("FC Limpeza") is True, "")
escolher("Pagamento", "Parcelas")
time.sleep(0.8)
enviar_painel()
confere("o painel fecha", bool(esperar(lambda: not painel_aberto(), 90)), painel()[-600:])
n = nota(NOTAS["8001"])
contas = (n.get("launch") or {}).get("entries") or []
confere("lancada como despesa, uma conta pendente de R$ 80,00, sem compra", n.get("status") == "lancada" and n.get("launched_as") == "despesa" and len(contas) == 1 and contas[0]["amount"] == 80 and contas[0]["status"] == "pending" and not (n.get("launch") or {}).get("purchase"), [n.get("status"), n.get("launched_as"), contas])
gravado = ((n.get("items") or [{}])[0].get("chosen")) or {}
confere("gravou despesa com a classe servico", gravado.get("destination") == "despesa" and gravado.get("consumption_class") == "servico", gravado)
ir("/emporio/compras/notas/" + NOTAS["8001"])
confere("a nota lancada mostra Prestacao de servico", SERVICO in pagina() and "PRESTAÇÃO DE SERVIÇO" in pagina(), pagina()[:1800])
confere("e tem Corrigir lancamento (e dele)", "Corrigir lançamento" in botoes(), botoes())
foto("fiscal-nota-servico-lancada")
ir("/emporio/financeiro/pagar")
texto = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('8001')); return tr ? tr.innerText : ''; })()") or ""
confere("a conta a pagar esta no centro escolhido, sem Editar", "FC Limpeza" in texto and "Editar" not in texto and "Arquivar" not in texto, texto)
estoque = ((api("GET", "/api/v1/emporio/purchases") or {}).get("body") or {}).get("data")
linhas = estoque.get("linhas") if isinstance(estoque, dict) else []
confere("nada no estoque: nenhuma compra nova pela nota", not any(c.get("total") == 80 for c in linhas or []), [c.get("total") for c in linhas or []])

passo("4c. O vinculo sugere servico (8008): de la para Uso e consumo tambem sem radio")
de_servico_para_uso("8008", "8008 (vinculo sugere servico)")
confere("8008: a frase do vinculo aparece ao voltar para servico", escolher_em(DESTINO, SERVICO) is True and "Ligado como na última nota" in painel(), painel()[:900])
fechar()

# --- 5 (compra) ------------------------------------------------------------------------
passo("5b. 390 px: Compra sem nota")
largura(390, 844)
ir("/emporio/compras")
abrir_painel(lambda: clicar("Compra sem nota"), "Forma de pagamento")
painel_no_celular("fiscal-nova-compra")
fechar()
largura(1280)
