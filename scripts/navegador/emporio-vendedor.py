# Validacao viva de "Empório, entrega 3: vendedor na venda e relatorios" (Modulo
# 39, spec docs/specs/module-39-meu-emporio.md, Q168 em diante): o Caixa
# escolhe o vendedor a cada venda, o Vendedor vende em nome proprio, a venda e
# a bobina mostram quem vendeu e quem registrou, e a tela de Relatorios (so do
# Gestor para cima) soma as vendas por vendedor, produto e loja.
#
# cenario: scripts/_cenario-emporio-vendedor.ts
# sessao: caixa vend-caixa@teste.local
# sessao: gestor1 vend-gestor1@teste.local
# sessao: vendedor1 vend-vendedor1@teste.local

LOJA1 = "Vend Loja 1"
LOJA2 = "Vend Loja 2"
PRODUTO = "Vend Ração"
PARADO = "Vend Parado"
VENDEDOR = "Vend Vendedor Lojas 1 e 2"
CAIXA = "Vend Caixa"
OUTRO = "Vend Vendedor Loja 2"
ROTULO = "Vendedor (opcional)"


def caminho():
    return js("location.pathname") or ""


def tem(texto, n=80000):
    pagina = js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ").replace(/\\u00a0/g, ' ')") or ""
    return texto.lower() in pagina.lower()


def texto_da_pagina():
    return js("(document.body.innerText || '').replace(/\\u00a0/g, ' ')") or ""


def preencher_aria(aria, valor):
    return js("(() => { const el = document.querySelector('input[aria-label=' + " + repr("'" + aria + "'") + " + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def clicar_resultado(nome):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.includes(" + repr(nome) + ") && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()"))


def enviar_venda():
    js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.includes('Fechar a venda')); if (b) b.click(); })()")


def sem_rolagem_horizontal():
    return js("document.documentElement.scrollWidth <= document.documentElement.clientWidth")


def medida():
    return js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth")


def texto_do_campo(rotulo):
    """O que o campo `rotulo` mostra (o Select do Radix mostra o valor escolhido
    ou o texto de orientacao)."""
    return js("(() => { const l = Array.from(document.querySelectorAll('main label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? el.innerText.replace(/\\u00a0/g, ' ') : 'SEM CAMPO'; })()") or ""


def vendedor_vazio():
    """O Caixa escolhe o vendedor em botoes (onda 3 da UX, 5.7): 'vazio' e nenhum botao marcado, com os botoes presentes."""
    r = js("(() => { const g = document.querySelector('[role=radiogroup][aria-label=\"Vendedor\"]'); if (!g) return null; const b = Array.from(g.querySelectorAll('[role=radio]')); return b.length > 0 && b.filter(x => x.getAttribute('aria-checked') === 'true').map(x => x.innerText.trim()).join() === 'Sem vendedor'; })()")
    return r is True


def marcado_do_caixa():
    """O texto do botao marcado no grupo Vendedor do Caixa."""
    return js("(() => { const g = document.querySelector('[role=radiogroup][aria-label=\"Vendedor\"]'); if (!g) return 'SEM GRUPO'; return Array.from(g.querySelectorAll('[role=radio]')).filter(x => x.getAttribute('aria-checked') === 'true').map(x => x.innerText.trim()).join() || 'NENHUM'; })()") or ""


def botoes_do_caixa():
    return js("(() => { const g = document.querySelector('[role=radiogroup][aria-label=\"Vendedor\"]'); return g ? Array.from(g.querySelectorAll('[role=radio]')).map(x => x.innerText.trim()) : []; })()") or []


def foco_no_vendedor():
    return js("(() => { const a = document.activeElement; return a ? (a.getAttribute('aria-label') || '') + '|' + a.id : ''; })()") or ""


def tecla(key, code, vk, texto=None):
    """Uma tecla de verdade (CDP): keyDown e keyUp."""
    base = dict(key=key, code=code, windowsVirtualKeyCode=vk, nativeVirtualKeyCode=vk, modifiers=0)
    if texto is not None:
        cdp("Input.dispatchKeyEvent", type="keyDown", text=texto, unmodifiedText=texto, **base)
    else:
        cdp("Input.dispatchKeyEvent", type="rawKeyDown", **base)
    cdp("Input.dispatchKeyEvent", type="keyUp", **base)
    time.sleep(0.5)


def href_do_link(rotulo):
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); return a ? a.getAttribute('href') : ''; })()") or ""


def bloco(titulo):
    """O texto do bloco do relatorio cujo <h2> e `titulo`."""
    return js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === " + repr(titulo) + "); return h ? h.parentElement.innerText.replace(/\\u00a0/g, ' ') : ''; })()") or ""


def linha(texto_do_bloco, trecho):
    for l in texto_do_bloco.split("\n"):
        if trecho in l:
            return l
    return ""


def preenchido(rotulo, valor):
    return preencher(rotulo, valor) not in ("SEM ROTULO", "SEM CAMPO")


def montar_venda(loja, quantidade, valor):
    """Escolhe a loja (quando ha seletor), o produto, o pagamento e o cliente."""
    ir("/emporio/vender")
    confere("o balcão abre", caminho() == "/emporio/vender" and tem("Fechar a venda"), caminho())
    confere("escolhe " + loja, escolher("Loja", loja) is True)
    confere("busca o produto", preencher_aria("Buscar produto", "Vend") != "SEM CAMPO")
    confere("adiciona o produto", esperar(lambda: clicar_resultado(PRODUTO), 15))
    confere("a quantidade é " + quantidade, preencher_aria("Quantidade do item 1", quantidade) != "SEM CAMPO")
    confere("adiciona o pagamento em dinheiro", clicar("+ Dinheiro"))
    time.sleep(1)
    confere("o valor em dinheiro é " + valor, preencher_aria("Valor em Dinheiro (R$)", valor) != "SEM CAMPO")
    confere("escolhe Consumidor final", escolher_cliente("Consumidor final") is True)


# --- 1. O Caixa no balcao --------------------------------------------------------
entrar("caixa")
passo("1. O Caixa no balcão: o vendedor é opcional (Onda C), a lista é a da conta, trocar de loja limpa a escolha, F8 e teclas 0 a 9")
ir("/emporio/vender")
confere("o balcão abre", caminho() == "/emporio/vender" and tem("Fechar a venda"), caminho())
confere("escolhe a Loja 1", escolher("Loja", LOJA1) is True)
confere("o campo é Vendedor (opcional) e vem em Sem vendedor", vendedor_vazio(), marcado_do_caixa())
botoes = botoes_do_caixa()
print("   botões: " + str(botoes))
confere("o primeiro botão é Sem vendedor", len(botoes) > 0 and botoes[0] == "Sem vendedor", botoes)
confere("a lista tem o vendedor cadastrado (com a tecla do número)", any(b.endswith(VENDEDOR) for b in botoes), botoes)
confere("a lista tem o outro vendedor cadastrado, de outra loja (a lista é da conta)", any(b.endswith(OUTRO) for b in botoes), botoes)
confere("a lista não tem o Caixa", not any(b.endswith(CAIXA) for b in botoes), botoes)
confere("escolhe o Vendedor", escolher(ROTULO, VENDEDOR) is True)
confere("o botão marcado é o Vendedor escolhido", marcado_do_caixa().endswith(VENDEDOR), marcado_do_caixa())
confere("troca para a Loja 2", escolher("Loja", LOJA2) is True)
confere("na Loja 2 o campo volta a Sem vendedor", vendedor_vazio(), marcado_do_caixa())
confere("escolhe de novo o Vendedor na Loja 2", escolher(ROTULO, VENDEDOR) is True)
confere("volta para a Loja 1", escolher("Loja", LOJA1) is True)
confere("loja 1, 2, 1: o campo do Caixa volta a Sem vendedor", vendedor_vazio(), marcado_do_caixa())

# F8 leva o foco ao grupo Vendedor; as teclas 1 a 9 escolhem pela posicao; a 0 volta a Sem vendedor.
botoes = botoes_do_caixa()
# A conta de dev tem outros vendedores: so os nove primeiros ganham tecla (o decimo nao tem), entao a tecla e
# provada no que estiver ate a nona posicao; o que passa de 9 e dito no relatorio, nao escondido.
posicao = [i for i, b in enumerate(botoes) if b.endswith(VENDEDOR) or b.endswith(OUTRO)]
posicao = [i for i in posicao if i <= 9]
confere("um dos dois vendedores do cenário está entre os nove primeiros (a tecla alcança)", bool(posicao), botoes)
n = posicao[0] if posicao else 1
ALVO = botoes[n].split(" ", 1)[1] if posicao else VENDEDOR
print("   a tecla " + str(n) + " deve escolher: " + ALVO)
js("document.activeElement && document.activeElement.blur()")
tecla("F8", "F8", 119)
confere("F8 leva o foco ao grupo Vendedor", foco_no_vendedor().startswith("Vendedor|"), foco_no_vendedor())
tecla(str(n), "Digit" + str(n), 48 + n, str(n))
confere("a tecla " + str(n) + " escolhe o " + ALVO, marcado_do_caixa().endswith(ALVO), marcado_do_caixa())
tecla("0", "Digit0", 48, "0")
confere("a tecla 0 volta a Sem vendedor", vendedor_vazio(), marcado_do_caixa())
tecla(str(n), "Digit" + str(n), 48 + n, str(n))
confere("a tecla " + str(n) + " escolhe de novo o " + ALVO, marcado_do_caixa().endswith(ALVO), marcado_do_caixa())
tecla("0", "Digit0", 48, "0")
confere("a tecla 0 volta a Sem vendedor de novo", vendedor_vazio(), marcado_do_caixa())

montar_venda(LOJA1, "1", "20")
confere("o campo Vendedor continua em Sem vendedor depois de montar a venda (a loja foi escolhida de novo)", vendedor_vazio(), marcado_do_caixa())
confere("com o caixa fechado, o balcão oferece abrir o caixa", esperar(lambda: tem("Abrir o caixa"), 20), texto_principal(300))
confere("escolhe o Vendedor", escolher(ROTULO, VENDEDOR) is True)
enviar_venda()
time.sleep(2)
confere("o caixa fechado ainda pede para abrir", not tem("Venda registrada"), texto_principal(200))
clicar("Abrir o caixa")
time.sleep(1.5)
confere("abre o painel do caixa", esperar(painel_aberto, 15))
confere("preenche o troco contado", preenchido("Troco contado (R$)", "100"))
enviar_painel()
confere("a venda sai sozinha depois de abrir o caixa", esperar(lambda: tem("Venda registrada"), 60), texto_principal(300))
confere("o resumo mostra o vendedor", tem("vendedor " + VENDEDOR), texto_principal(400))
confere("a segunda venda do Caixa começa em Sem vendedor", vendedor_vazio(), marcado_do_caixa())
href_venda1 = href_do_link("Ver a venda")
href_cupom1 = href_do_link("Imprimir cupom")
if not href_cupom1:
    href_cupom1 = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Imprimir cupom'); return a ? a.getAttribute('href') : ''; })()") or ""
confere("o resumo tem o link da venda", href_venda1.startswith("/emporio/vendas/"), href_venda1)

# --- 2. A venda registrada e a bobina -------------------------------------------------
passo("2. A venda registrada: Vendedor, Registrada por, e a bobina")
ir(href_venda1)
pagina = texto_da_pagina()
confere("a venda mostra o Vendedor", "Vendedor: " + VENDEDOR in pagina, pagina[:300])
confere("a venda mostra Registrada por o Caixa", "Registrada por " + CAIXA in pagina, pagina[:300])
venda1_id = href_venda1.split("/emporio/vendas/")[1] if "/emporio/vendas/" in href_venda1 else ""
ir("/emporio/imprimir/venda/" + venda1_id + "?formato=cupom")
pagina = texto_da_pagina()
confere("a bobina abre", caminho() == "/emporio/imprimir/venda/" + venda1_id, caminho())
confere("a bobina mostra Vendedor:", "Vendedor: " + VENDEDOR in pagina, pagina[:400])
confere("a bobina mostra Caixa: Caixa 1 (Vend Caixa)", "Caixa: Caixa 1 (" + CAIXA + ")" in pagina, pagina[:600])

# --- 3. O Vendedor no balcao -------------------------------------------------------------
entrar("vendedor1")
passo("3. O Vendedor no balcão: o campo vem com ele mesmo")
montar_venda(LOJA1, "2", "40")
confere("o campo Vendedor vem com o próprio Vendedor", VENDEDOR in texto_do_campo(ROTULO), texto_do_campo(ROTULO))
enviar_venda()
confere("a venda sai", esperar(lambda: tem("Venda registrada"), 60), texto_principal(300))
confere("o resumo mostra o próprio Vendedor", tem("vendedor " + VENDEDOR), texto_principal(400))
href_venda2 = href_do_link("Ver a venda")
ir(href_venda2)
pagina = texto_da_pagina()
confere("a venda dele mostra o Vendedor", "Vendedor: " + VENDEDOR in pagina, pagina[:300])
confere("sem Registrada por quando é a mesma pessoa", "Registrada por" not in pagina, pagina[:300])

# --- 4. O Gestor em Relatorios -----------------------------------------------------------------
entrar("gestor1")
passo("4. O Gestor em Relatórios: as duas vendas nas linhas certas, o produto parado")
ir("/emporio")
abrir_subgrupos()
vistos = [h for h in menu() if h.startswith("/emporio")]
confere("o menu do Gestor tem o item Estatísticas (onda 5: Relatórios e Resultado viraram abas dele)", "/emporio/estatisticas" in vistos and "/emporio/relatorios" not in vistos and "/emporio/resultado" not in vistos, vistos)
ir("/emporio/estatisticas?aba=vendas")
confere("a página abre", caminho() == "/emporio/estatisticas" and tem("Vendas por vendedor"), caminho())
por_vendedor = bloco("Vendas por vendedor")
linha_v = linha(por_vendedor, VENDEDOR)
confere("o Vendedor tem 2 vendas e R$ 60,00", "2" in linha_v and "60,00" in linha_v, por_vendedor)
por_produto = bloco("Vendas por produto")
confere("a comissão do vendedor (2% de R$ 60,00) é R$ 1,20", "1,20" in linha_v, por_vendedor)
confere("o produto vendido soma R$ 60,00", PRODUTO in por_produto and "60,00" in linha(por_produto, PRODUTO), por_produto)
por_loja = bloco("Vendas por loja")
confere("a Loja 1 tem 2 vendas e R$ 60,00", "60,00" in linha(por_loja, LOJA1) and "2" in linha(por_loja, LOJA1), por_loja)
parados = bloco("Produtos parados")
confere("o produto sem venda aparece em Produtos parados", PARADO in parados, parados)
confere("o produto vendido não aparece em Produtos parados", PRODUTO not in parados, parados)

# --- 5. O Vendedor nao ve Relatorios --------------------------------------------------------------
entrar("vendedor1")
passo("5. O Vendedor abre a URL de Relatórios: volta ao início, e o menu não oferece")
ir("/emporio/estatisticas?aba=vendas")
confere("volta ao /emporio", caminho() == "/emporio", caminho())
abrir_subgrupos()
confere("o menu do Vendedor não tem Estatísticas", "/emporio/estatisticas" not in menu(), menu())

# --- 6. Celular -----------------------------------------------------------------------------------------
passo("6. Celular (390 px): Relatórios e o balcão do Caixa sem rolagem horizontal")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
entrar("gestor1")
ir("/emporio/estatisticas?aba=vendas")
confere("Relatórios abre no celular", caminho() == "/emporio/estatisticas" and tem("Vendas por vendedor"), caminho())
confere("Relatórios sem rolagem horizontal", sem_rolagem_horizontal(), medida())
entrar("caixa")
ir("/emporio/vender")
confere("o balcão do Caixa abre no celular", caminho() == "/emporio/vender" and tem("Fechar a venda"), caminho())
confere("escolhe a Loja 1", escolher("Loja", LOJA1) is True)
confere("o balcão do Caixa sem rolagem horizontal", sem_rolagem_horizontal(), medida())
cdp("Emulation.clearDeviceMetricsOverride")

fim()
