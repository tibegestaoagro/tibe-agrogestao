# Validacao viva da escolha com busca (Q615 a Q620, spec 2026-12-29 secoes 5 e 11): o componente
# do kit na Compra sem nota, na categoria do Novo produto e no filtro de subcentro do A pagar.
# Nao grava nada: toda tentativa de salvar termina em recusa.
#
# cenario: scripts/_cenario-escolha-com-busca.ts
# sessao: dono busca-dono@teste.local

OLEO = "ÓLEO MOTOR 15W40"
RACAO = "RAÇÃO CÃO 15 KG"
ZINCO = "ZINCO EM PÓ 1 KG"
AVISO = "Mostrando 50 de 60. Digite para achar."
ITEM = "Produto do item 1"
FILTRO = "Filtrar por subcentro"
BOTAO = _gatilho_do_campo(ITEM)
RECUSA = "Cada item precisa de produto"


def tecla(key, code, vk, mods=0, texto=None):
    """Tecla de verdade pelo CDP (mods: 8 Shift)."""
    base = dict(key=key, code=code, windowsVirtualKeyCode=vk, nativeVirtualKeyCode=vk, modifiers=mods)
    if texto is not None:
        cdp("Input.dispatchKeyEvent", type="keyDown", text=texto, unmodifiedText=texto, **base)
    else:
        cdp("Input.dispatchKeyEvent", type="rawKeyDown", **base)
    cdp("Input.dispatchKeyEvent", type="keyUp", **base)
    time.sleep(0.3)


def enter():
    tecla("Enter", "Enter", 13, 0, "\r")


def escape():
    tecla("Escape", "Escape", 27)


def seta_baixo():
    tecla("ArrowDown", "ArrowDown", 40)


def tela(largura, altura, movel):
    cdp("Emulation.setDeviceMetricsOverride", width=largura, height=altura, deviceScaleFactor=2 if movel else 1, mobile=movel)


def tocar(expr):
    """Clique de mouse por coordenada. Devolve False se o ponto nao cai no alvo (coberto ou ausente)."""
    if not js("!!(" + expr + ")"):
        return False
    js("(" + expr + ").scrollIntoView({ block: 'center' })")
    time.sleep(0.6)
    p = js("(() => { const el = " + expr + "; const b = el.getBoundingClientRect(); const x = b.left + b.width / 2, y = b.top + b.height / 2; const alvo = document.elementFromPoint(x, y); return alvo && (el === alvo || el.contains(alvo)) ? [x, y] : null; })()")
    if not p:
        return False
    click_at_xy(p[0], p[1])
    time.sleep(0.4)
    return True


def botao_por_texto(texto):
    return "Array.from(document.querySelectorAll('[role=dialog] button')).find(b => b.innerText.trim() === " + repr(texto) + ")"


def valor(gatilho):
    return js("(() => { const t = " + gatilho + "; return t ? t.querySelector('span').textContent : 'SEM CAMPO'; })()")


def foco_em(gatilho):
    return bool(js("(() => { const t = " + gatilho + "; return !!t && document.activeElement === t; })()"))


def texto_da_lista(gatilho):
    return js("(() => { const t = " + gatilho + "; const u = t && t.parentElement.querySelector('[role=listbox]'); return u ? u.textContent : ''; })()") or ""


def apresentacao():
    return js("(() => { const t = document.querySelector('[aria-label=\"Apresentação do item 1\"]'); return t ? t.innerText.trim() : 'SEM CAMPO'; })()")


def recusa_dos_itens():
    return erro_do_campo("Itens")


def abrir_compra():
    ir("/emporio/compras?nova=1")
    return _logo(lambda: js("!!document.querySelector('[role=dialog] [aria-label=\"" + ITEM + "\"]')"), 60)


def na_compra():
    passo("Compra sem nota: clique real com a lista aberta")
    abrir_compra()
    tem_busca = js("(() => { const t = document.querySelector('[role=dialog] [aria-label=\"" + ITEM + "\"]'); return !!t && t.hasAttribute('data-escolha-com-busca'); })()")
    confere("o produto do item é uma escolha com busca", bool(tem_busca))
    if not tem_busca:
        return

    confere("a lista do produto abre", _abrir_busca(BOTAO) == "ABERTO")
    clicou = tocar(botao_por_texto("Registrar compra"))
    confere("com a lista aberta, o clique no botão de enviar vale: a recusa aparece", clicou and bool(_logo(lambda: RECUSA in recusa_dos_itens(), 5)), recusa_dos_itens())
    # O campo recusado é o quadro dos Itens (id compra-items), não o botão do produto.
    confere("salvar sem produto: o foco cai no quadro dos Itens, que tem o botão do produto", bool(_logo(lambda: js("(() => { const a = document.activeElement; return !!a && a.id === 'compra-items' && a.contains(" + BOTAO + "); })()"), 3)), js("document.activeElement.id || document.activeElement.tagName"))

    _abrir_busca(BOTAO)
    clicou = tocar(botao_por_texto("Adicionar item"))
    itens = js("document.querySelectorAll('[role=dialog] [data-escolha-com-busca][aria-label^=\"Produto do item\"]').length")
    confere("com a lista aberta, o clique em Adicionar item (abaixo dela) vale", clicou and itens == 2, itens)

    passo("Busca, teto, teclado")
    r = buscar_na_escolha(ITEM, "oleo")
    confere("'oleo' acha ÓLEO MOTOR 15W40", OLEO in r, r)
    r = buscar_na_escolha(ITEM, "15w40 oleo")
    confere("'15w40 oleo' acha também", r == [OLEO], r)
    r = buscar_na_escolha(ITEM, "")
    confere("sem termo, 50 opções e a linha do aviso", len(r) == 50 and AVISO in texto_da_lista(BOTAO), (len(r), texto_da_lista(BOTAO)[-60:]))

    antes = recusa_dos_itens()
    # Sem limpar a recusa velha, um envio pelo Enter não se distinguiria dela.
    buscar_na_escolha(ITEM, "zinco")
    enter()
    time.sleep(0.6)
    confere("um resultado só e Enter: o produto é escolhido", valor(BOTAO) == ZINCO, valor(BOTAO))
    confere("o Enter não envia o formulário e o painel continua aberto", painel_aberto() and recusa_dos_itens() == "" and not _busca_aberta(BOTAO), (antes, recusa_dos_itens()))

    r = buscar_na_escolha(ITEM, "")
    seta_baixo()
    seta_baixo()
    enter()
    confere("seta para baixo duas vezes e Enter escolhem a segunda opção", len(r) > 1 and valor(BOTAO) == r[1], (valor(BOTAO), r[:3]))

    passo("Escape")
    _abrir_busca(BOTAO)
    escape()
    confere("Escape fecha a lista, o painel continua e o foco volta ao botão", not _busca_aberta(BOTAO) and painel_aberto() and foco_em(BOTAO))

    _abrir_busca(BOTAO)
    linha_do_aviso = "Array.from(" + BOTAO + ".parentElement.querySelectorAll('li')).find(l => l.textContent.startsWith('Mostrando'))"
    clicou = tocar(linha_do_aviso)
    confere("o clique num texto do painel deixa a lista aberta", clicou and _busca_aberta(BOTAO) and not js("['INPUT','BUTTON'].includes(document.activeElement.tagName)"), js("document.activeElement.tagName"))
    escape()
    confere("e o Escape fecha só a lista", not _busca_aberta(BOTAO) and painel_aberto())

    _abrir_busca(BOTAO)
    tecla("Tab", "Tab", 9, 8)
    tecla("Tab", "Tab", 9, 8)
    fora = js("(() => { const t = " + BOTAO + "; const a = document.activeElement; return !!t && !t.parentElement.contains(a) && !!a.closest('[role=dialog]') && ['INPUT','BUTTON','SELECT'].includes(a.tagName); })()")
    confere("depois do Tab, o foco está em outro campo e a lista continua aberta", bool(fora) and _busca_aberta(BOTAO))
    escape()
    confere("Escape dali fecha a lista e o painel continua", not _busca_aberta(BOTAO) and painel_aberto())

    passo("escolher() e a apresentação")
    r = escolher(ITEM, ZINCO)
    confere("escolher() acha a opção fora das 50, digitando", r is True and valor(BOTAO) == ZINCO, (r, valor(BOTAO)))
    r = buscar_na_escolha(ITEM, "")
    confere("sem termo, a escolhida entra nas 50 mesmo estando fora delas", len(r) == 50 and ZINCO in r, (len(r), r[-2:]))
    escape()
    seta_baixo()
    confere("com o foco no botão, a seta abre a lista fechada e o foco vai para a busca", _busca_aberta(BOTAO) and bool(_logo(lambda: js("document.activeElement.type === 'search'"), 3)))
    escape()
    r = escolher(ITEM, OLEO)
    confere("escolher() acha o produto pelo aria-label", r is True and valor(BOTAO) == OLEO, (r, valor(BOTAO)))
    _abrir_select("document.querySelector('[aria-label=\"Apresentação do item 1\"]')")
    tocar("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === 'Galão 5 L')")
    marcada = apresentacao()
    r = escolher(ITEM, OLEO)
    confere("escolher de novo o mesmo produto não apaga a apresentação", marcada == "Galão 5 L" and apresentacao() == "Galão 5 L", (marcada, apresentacao()))


def na_categoria():
    passo("Novo produto: recusa no botão e toque no rótulo")
    ir("/emporio/produtos")
    botao = "document.getElementById('produto-novo-category_id')"
    abriu = _logo(lambda: clicar("Novo produto") and _logo(lambda: js("!!" + botao), 2), 30)
    confere("o painel Novo produto abre", bool(abriu))
    if not abriu:
        return
    preencher("Nome", "Produto que não se grava")
    enviar_painel()
    recusa = _logo(lambda: erro_do_campo("Categoria"), 5)
    confere("sem categoria: a recusa aparece e o foco cai no botão do campo", bool(recusa) and bool(_logo(lambda: foco_em(botao), 3)), recusa)
    _abrir_busca(botao)
    clicou = tocar("document.querySelector('label[for=produto-novo-category_id]')")
    time.sleep(0.6)
    confere("tocar no rótulo com a lista aberta fecha e não reabre", clicou and not _busca_aberta(botao) and painel_aberto())


def no_filtro():
    passo("Filtro de subcentro no A pagar")
    ir("/emporio/financeiro/pagar")
    gatilho = _gatilho_do_campo(FILTRO)
    r = buscar_na_escolha(FILTRO, "")
    tem_opcoes = isinstance(r, list) and len(r) > 1 and r[0] == "Todos os subcentros"
    confere("o filtro lista 'Todos os subcentros' e os subcentros", tem_opcoes, r[:3] if isinstance(r, list) else r)
    if not tem_opcoes:
        return
    escolher(FILTRO, r[1])
    confere("escolher um subcentro grava ?centro= na URL", bool(_logo(lambda: "centro=" in js("location.search"), 60)), js("location.search"))
    _logo(lambda: valor(gatilho) == r[1], 30)
    escolher(FILTRO, "Todos os subcentros")
    confere("'Todos os subcentros' limpa o ?centro=", bool(_logo(lambda: "centro=" not in js("location.search"), 60)), js("location.search"))


def leitura_que_falha():
    passo("Subcentro com a leitura caida")
    ir("/emporio/financeiro/receber?modo=cliente")
    cdp("Network.enable")
    cdp("Network.setBlockedURLs", urls=["*/api/v1/emporio/cost-centers*"])
    campo = "Subcentro de receita"
    gatilho = _gatilho_do_campo(campo)
    abriu = _logo(lambda: clicar("Nova conta a receber") and _logo(lambda: js("!!" + gatilho), 2), 40)
    confere("o painel Nova conta a receber abre", bool(abriu))
    if not abriu:
        cdp("Network.setBlockedURLs", urls=[])
        return
    caiu = _logo(lambda: valor(gatilho) == "Não foi possível ler os subcentros", 20)
    confere("o botão diz que não leu e continua ligado", bool(caiu) and js(gatilho + ".disabled") is False, valor(gatilho))
    # O painel ainda desliza: um clique antes disso cai fora e fecha tudo.
    time.sleep(1)
    confere("escolhe Outro em Quem vai pagar", escolher("Quem vai pagar", "Outro (nome livre)") is True)
    preencher("Nome de quem deve", "Nome que não se grava")
    preencher("Descrição", "Descrição que não se grava")
    enviar_painel()
    confere("sem subcentro, a recusa põe o foco nele mesmo com a leitura caída", bool(_logo(lambda: foco_em(gatilho), 5)), js("document.activeElement.id || document.activeElement.tagName"))
    _abrir_busca(gatilho)
    confere("a lista aberta diz que não leu, e não que falta subcentro", "não foram lidos" in texto_da_lista(gatilho), texto_da_lista(gatilho))
    cdp("Network.setBlockedURLs", urls=[])
    clicou = tocar(botao_por_texto("Tentar de novo"))
    voltou = _logo(lambda: valor(gatilho) == "Escolha o subcentro", 20)
    confere("Tentar de novo lê os subcentros e a lista não reabre sozinha", clicou and bool(voltou) and not _busca_aberta(gatilho), valor(gatilho))
    r = buscar_na_escolha(campo, "")
    confere("e a lista tem os subcentros", isinstance(r, list) and len(r) > 0, r)


def lista_cabe(gatilho):
    """Borda direita da lista e da busca, contra os 390 px pedidos (e sem rolagem horizontal)."""
    return js("(() => { const t = " + gatilho + "; const u = t.parentElement.querySelector('[role=listbox]'); const i = t.parentElement.querySelector('input'); const d = Math.max(u.getBoundingClientRect().right, i.getBoundingClientRect().right); return [Math.round(d), document.documentElement.scrollWidth]; })()")


def no_celular():
    passo("390 px")
    tela(390, 844, True)
    abrir_compra()
    if _abrir_busca(BOTAO) != "ABERTO":
        confere("a 390 px, a lista do produto abre", False)
        return
    d = lista_cabe(BOTAO)
    confere("a 390 px, a lista aberta no painel não passa da borda direita", d[0] <= 390 and d[1] <= 390, d)
    ir("/emporio/financeiro/pagar")
    gatilho = _gatilho_do_campo(FILTRO)
    if _abrir_busca(gatilho) != "ABERTO":
        confere("a 390 px, o filtro abre", False)
        return
    d = lista_cabe(gatilho)
    confere("a 390 px, a lista do filtro não passa da borda direita", d[0] <= 390, d)


entrar("dono")
tela(1280, 900, False)
na_compra()
na_categoria()
no_filtro()
leitura_que_falha()
no_celular()
cdp("Emulation.clearDeviceMetricsOverride")
