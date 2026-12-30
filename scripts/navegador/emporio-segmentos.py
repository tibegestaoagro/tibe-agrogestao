# Validacao viva do segmento do produto (Q632 a Q637), spec
# docs/superpowers/specs/2026-12-29-emporio-segmento-do-produto-design.md, secao 10.3.
# TIBE_FOTOS=<pasta> grava as fotos.
#
# cenario: scripts/_cenario-emporio-segmentos.ts
# sessao: dono seg-dono@teste.local
# sessao: vendedor seg-vend@teste.local
# sessao: gestor seg-gestor@teste.local
# sessao: outra seg-outra@teste.local
import base64
import json
import os
import tempfile

NBSP = chr(160)
FOTOS = os.environ.get("TIBE_FOTOS", "")
with open(os.path.join(tempfile.gettempdir(), "tibe-seg", "dados.json"), encoding="utf-8") as f:
    D = json.load(f)
M, F = D["matriz"], D["filial"]

PAINEL = "document.querySelector('[role=dialog]')"
JA_EXISTE = "Já existe um segmento com esse nome."
JA_ARQUIVADO = "Já existe um segmento arquivado com esse nome. Reative em vez de criar outro."
SEM_CUSTO_1 = "1 linha com saldo e sem custo médio: o valor fica fora do total."
NEGATIVO_1 = "1 linha com saldo negativo: o valor fica fora do total."
NOTA_NEG = "Fora do valor: 1 loja com saldo negativo"
NOTA_CUSTO = "Fora do valor: 1 loja sem custo médio"
NOTA_DUPLA = "Fora do valor: 1 loja com saldo negativo e 1 loja sem custo médio"
SEM_CUSTO_2 = "2 linhas com saldo e sem custo médio: o valor fica fora do total."
NEGATIVO_2 = "2 linhas com saldo negativo: o valor fica fora do total."


def t(expr):
    return (js(expr) or "").replace(NBSP, " ")


def pagina():
    return t("(document.querySelector('main') || document.body).innerText")


def corpo():
    return t("document.body.innerText")


def painel():
    return t("(() => { const d = " + PAINEL + "; return d ? d.innerText : ''; })()")


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.2)


def tirar_foto(nome, inteira=False):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        dados = cdp("Page.captureScreenshot", format="png", captureBeyondViewport=inteira)["data"]
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(dados))


def foto(nome, alvo=None, inteira=False):
    clicar("Agora não")
    if alvo:
        js("(() => { const e = " + alvo + "; if (e) e.scrollIntoView({ block: 'center' }); })()")
        time.sleep(0.6)
    tirar_foto(nome, inteira)


def sem_rolagem(nome, alvo=None, inteira=False):
    """A 390 px: a pagina nao rola de lado. Deixa a tela em 390 para a foto."""
    foto(nome, alvo, inteira)
    medidas = js("[document.documentElement.scrollWidth, document.body.scrollWidth, window.innerWidth]")
    confere(nome + ": a pagina nao rola de lado a 390 px", max(medidas) <= 390, medidas)


def abrir(clicou, texto):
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
    return bool(esperar(lambda: not painel_aberto(), 15))


def cabecalhos():
    return js("Array.from(document.querySelectorAll('main thead th')).map(th => th.textContent.trim())") or []


def linhas_da_tela():
    """Cada linha do corpo da tabela como {titulo da coluna: texto}."""
    cab = cabecalhos()
    crus = js("Array.from(document.querySelectorAll('main tbody tr')).map(r => Array.from(r.children).map(c => c.innerText.trim()))") or []
    return [dict(zip(cab, [c.replace(NBSP, " ") for c in r])) for r in crus]


def linha_de(nome, coluna="Produto"):
    return next((l for l in linhas_da_tela() if l.get(coluna, "").split("\n")[0].startswith(nome)), None)


def titulo_da_secao():
    return t("(document.querySelector('main h2') || { innerText: '' }).innerText").strip()


def tem_filtro():
    return bool(js("!!document.getElementById('filtro-segmento')"))


def texto_do_filtro():
    return t("(() => { const b = document.getElementById('filtro-segmento'); return b ? b.innerText.replace(/[▾▴]/g, '').trim() : 'SEM FILTRO'; })()")


def tem_imprimir():
    return bool(js("Array.from(document.querySelectorAll('main a, main button')).some(x => x.innerText.trim() === 'Imprimir')"))


def href_imprimir():
    return js("(Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Imprimir') || { getAttribute: () => null }).getAttribute('href')")


def tem_botao_segmentos():
    return bool(js("!!document.querySelector('main a[href=\"/emporio/produtos/segmentos\"]')"))


def tem_botao(rotulo):
    return bool(js("Array.from(document.querySelectorAll('main button')).some(x => x.innerText.trim() === " + repr(rotulo) + " && x.offsetParent)"))


def mostrando():
    return t("(() => { const p = Array.from(document.querySelectorAll('main p')).find(x => x.innerText.startsWith('Mostrando ')); return p ? p.innerText.trim() : ''; })()")


def pe():
    return t("(() => { const p = Array.from(document.querySelectorAll('main p')).find(x => x.innerText.startsWith('Valor em estoque')); return p ? p.innerText.trim() : ''; })()")


def reais(v):
    s = "{:,.2f}".format(v).replace(",", "#").replace(".", ",").replace("#", ".")
    return "R$ " + s


def item_da_ficha(rotulo):
    return t("(() => { const d = Array.from(document.querySelectorAll('main dt')).find(x => x.innerText.trim() === " + repr(rotulo) + "); return d ? d.parentElement.querySelector('dd').innerText.trim() : 'SEM ITEM'; })()")


def abrir_dados_comerciais():
    return abrir(lambda: js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Dados comerciais'); const b = h && Array.from(h.parentElement.querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); if (b) b.click(); })()"), "Fabricante")


GRUPO = "document.querySelector('[role=dialog] [role=group][aria-label=Segmentos]')"


def tem_campo_segmentos():
    return bool(js("!!" + GRUPO))


def caixas():
    """[[nome, marcada]] do campo Segmentos no painel aberto."""
    return js("(() => { const g = " + GRUPO + "; return g ? Array.from(g.querySelectorAll('label')).map(l => [l.innerText.trim(), l.querySelector('input').checked]) : null; })()")


def marcar_segmento(nome, marcado=True):
    return js("(() => { const g = " + GRUPO + "; const l = g && Array.from(g.querySelectorAll('label')).find(x => x.innerText.trim() === " + repr(nome) + "); if (!l) return 'SEM ROTULO'; const i = l.querySelector('input'); if (i.checked !== " + ("true" if marcado else "false") + ") i.click(); return i.checked; })()")


def no_lote(segmento, opcao):
    return js("(() => { const f = Array.from(document.querySelectorAll('[role=dialog] fieldset')).find(x => x.querySelector('legend').innerText.trim() === " + repr(segmento) + "); if (!f) return 'SEM SEGMENTO'; const l = Array.from(f.querySelectorAll('label')).find(x => x.innerText.trim() === " + repr(opcao) + "); if (!l) return 'SEM OPCAO'; l.querySelector('input').click(); return true; })()")


def abrir_lote():
    return abrir(lambda: clicar("Definir segmentos"), "Acrescentar")


def salvar_desligado():
    return js("(() => { const b = document.querySelector('[role=dialog] button[type=submit]'); return b ? b.disabled : null; })()")


def foco():
    return t("(document.activeElement && document.activeElement !== document.body) ? document.activeElement.innerText.trim() : document.activeElement.tagName")


def marcados():
    return t("(() => { const p = Array.from(document.querySelectorAll('main p[aria-live]')).find(x => /marcado/.test(x.textContent) && x.offsetParent); return p ? p.innerText.trim() : ''; })()")


def marcar_pagina():
    js("document.querySelector('main input[aria-label=\"Marcar os produtos desta página\"]').click()")
    time.sleep(0.8)


def buscar_na_lista(q, loja=""):
    """Usa o formulario de verdade: preenche, escolhe a loja e aperta Buscar."""
    js("(() => { const i = document.getElementById('busca-q'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, " + repr(q) + "); const s = document.getElementById('busca-loja'); s.value = " + repr(loja) + "; window.__tibe_ir = 1; setTimeout(() => i.form.requestSubmit(), 50); })()")
    esperar(lambda: js("!window.__tibe_ir && document.readyState === 'complete' && !!document.querySelector('main')"), 120)
    time.sleep(3)


def filtrar(opcao):
    """Escolhe no filtro e espera a URL mudar e a tela reler."""
    antes = js("location.search")
    r = escolher("Segmento", opcao)
    if r is True:
        esperar(lambda: js("location.search") != antes, 90)
        time.sleep(4)
    return r


def opcoes_do_filtro():
    nomes = buscar_na_escolha("Segmento", "")
    press_key("Escape")
    time.sleep(0.5)
    return nomes


def url():
    return js("location.pathname + location.search") or ""


def nomes_de_segmento():
    return [l.get("Segmento", "") for l in linhas_da_tela()]


def toast(frase, segundos=90):
    return bool(esperar(lambda: frase in corpo(), segundos))


def novo_segmento(nome):
    confere("abre Novo segmento (" + nome.strip() + ")", abrir(lambda: clicar("Novo segmento"), "Nome"), painel()[:120])
    preencher("Nome", nome)
    time.sleep(0.3)
    enviar_painel()


def criado(nome):
    ok = bool(esperar(lambda: not painel_aberto() and any(n.split("\n")[0] == nome for n in nomes_de_segmento()), 90))
    confere("cria '" + nome + "': o painel fecha e a linha aparece", ok, [nomes_de_segmento(), painel()[-200:]])


def recusa_no_nome(frase, o_que):
    esperar(lambda: erro_do_campo("Nome") != "", 60)
    erro = erro_do_campo("Nome").replace(NBSP, " ")
    confere(o_que + ": a frase embaixo do campo", frase in erro and painel_aberto(), erro or painel()[-200:] or "o painel fechou")
    if painel_aberto():
        fechar()


def botao_da_linha(rotulo):
    return js("(() => { const b = document.querySelector('main button[aria-label=\\'" + rotulo + "\\']'); if (!b) return false; b.click(); return true; })()")


def arquivar(nome):
    confere("abre a confirmacao de arquivar " + nome, abrir(lambda: botao_da_linha("Arquivar " + nome), "Arquivar o segmento?"), painel())
    confere("a confirmacao diz o que acontece", "Ele some das escolhas e continua nos produtos que já o têm. Dá para reativar depois." in painel(), painel())
    js("Array.from(" + PAINEL + ".querySelectorAll('button')).find(b => b.innerText.trim() === 'Arquivar').click()")
    confere("'Segmento arquivado.' e " + nome + " sai da lista", toast("Segmento arquivado.") and bool(esperar(lambda: not painel_aberto() and not botao_existe("Arquivar " + nome), 60)), nomes_de_segmento())


def botao_existe(rotulo):
    return bool(js("!!document.querySelector('main button[aria-label=\\'" + rotulo + "\\']')"))


def reativar(nome):
    botao_da_linha("Reativar " + nome)
    confere("reativa " + nome + " sem pedir confirmacao", toast("Segmento reativado.") and bool(esperar(lambda: botao_existe("Arquivar " + nome), 60)) and not painel_aberto(), nomes_de_segmento())


def estoque_url(loja=None, segmento=None, extra=""):
    q = "?aba=tudo"
    if loja:
        q += "&loja=" + loja
    if segmento:
        q += "&segmento=" + segmento
    return "/emporio/estoque" + q + extra


def soma_da_api(caminho):
    r = api("GET", caminho)
    dados = (r.get("body") or {}).get("data") or []
    cent = sum(round(l["stock_value"] * 100) for l in dados if l["stock_value"] is not None)
    return r["status"], len(dados), cent / 100


entrar("dono")
largura(1366)

# --- 1 ---------------------------------------------------------------------------------
passo("1. Antes de cadastrar: nada de segmento nas telas")
ir("/emporio/produtos")
confere("Produtos: a tabela carregou", len(linhas_da_tela()) == 20, len(linhas_da_tela()))
confere("Produtos: sem coluna Segmentos", "Segmentos" not in cabecalhos(), cabecalhos())
confere("Produtos: sem filtro de segmento", not tem_filtro())
confere("Produtos: o botao 'Segmentos' existe", tem_botao_segmentos())
marcar_pagina()
confere("com produtos marcados: 'Definir lojas' sim, 'Definir segmentos' nao", tem_botao("Definir lojas") and not tem_botao("Definir segmentos"))
confere("abre Novo produto", abrir(lambda: clicar("Novo produto"), "Unidade-base"), painel()[:120])
confere("produto novo: sem campo de segmento", not tem_campo_segmentos() and "Segmentos" not in painel())
fechar()
ir("/emporio/produtos/" + D["lote"][0])
confere("ficha: sem o item Segmentos", item_da_ficha("Segmentos") == "SEM ITEM" and item_da_ficha("Marca") != "SEM ITEM", item_da_ficha("Segmentos"))
confere("abre Dados comerciais", abrir_dados_comerciais(), painel()[:120])
confere("editar: sem campo de segmento", not tem_campo_segmentos() and "Segmentos" not in painel())
fechar()
ir(estoque_url(M))
confere("Estoque da Matriz: a tabela carregou", "Produto" in cabecalhos() and len(linhas_da_tela()) == 20, [cabecalhos(), len(linhas_da_tela())])
confere("Estoque: sem filtro, sem coluna Valor, sem pe e sem Imprimir", not tem_filtro() and "Valor" not in cabecalhos() and pe() == "" and not tem_imprimir(), cabecalhos())

# --- 2 ---------------------------------------------------------------------------------
passo("2. Pagina Segmentos")
ir("/emporio/produtos/segmentos")
confere("vazia: 'Nenhum segmento cadastrado ainda.'", "Nenhum segmento cadastrado ainda." in pagina(), pagina())
confere("a descricao diz que o segmento nao esconde produto", "O segmento agrupa produtos para filtrar a lista e o estoque. Ele não esconde produto de ninguém." in pagina(), pagina())
foto("01-segmentos-vazia")
novo_segmento("Grãos")
criado("Grãos")
novo_segmento("Ferramentas")
criado("Ferramentas")
novo_segmento("graos")
recusa_no_nome(JA_EXISTE, "criar 'graos'")
novo_segmento("  GRÃOS  ")
recusa_no_nome(JA_EXISTE, "criar '  GRÃOS  '")
ir("/emporio/produtos/segmentos")
confere("so ha dois segmentos", sorted(n.split("\n")[0] for n in nomes_de_segmento()) == ["Ferramentas", "Grãos"], nomes_de_segmento())

confere("abre Renomear Ferramentas", abrir(lambda: botao_da_linha("Renomear Ferramentas"), "Renomear segmento"), painel()[:120])
preencher("Nome", "graos")
enviar_painel()
recusa_no_nome(JA_EXISTE, "renomear para 'graos'")
ir("/emporio/produtos/segmentos")
confere("abre Renomear Ferramentas de novo", abrir(lambda: botao_da_linha("Renomear Ferramentas"), "Renomear segmento"), painel()[:120])
preencher("Nome", "Ferragens")
enviar_painel()
confere("'Segmento renomeado.' e a linha muda", toast("Segmento renomeado.") and bool(esperar(lambda: botao_existe("Renomear Ferragens"), 60)), nomes_de_segmento())
confere("abre Renomear Ferragens", abrir(lambda: botao_da_linha("Renomear Ferragens"), "Renomear segmento"), painel()[:120])
preencher("Nome", "Ferramentas")
enviar_painel()
confere("volta a 'Ferramentas'", bool(esperar(lambda: not painel_aberto() and botao_existe("Renomear Ferramentas"), 60)), nomes_de_segmento())

arquivar("Ferramentas")
novo_segmento("ferramentas")
recusa_no_nome(JA_ARQUIVADO, "criar o nome do arquivado")
ir("/emporio/produtos/segmentos?arquivados=1")
confere("com arquivados: Ferramentas com o selo 'Arquivado'", any("Ferramentas" in n and "Arquivado" in n for n in nomes_de_segmento()), nomes_de_segmento())
foto("02-segmentos-com-arquivado")
reativar("Ferramentas")

# --- 3 ---------------------------------------------------------------------------------
passo("3. Produto novo com segmento, e editar")
ir("/emporio/produtos")
confere("abre Novo produto", abrir(lambda: clicar("Novo produto"), "Unidade-base"), painel()[:120])
preencher("Nome", "SG Novo pela Tela")
r = escolher("Categoria", "SG Insumos")
confere("escolhe a categoria", r is True, r)
r = escolher("Unidade-base", "Unidade")
confere("escolhe a unidade", r is True, r)
confere("campo Segmentos com os dois, desmarcados", caixas() == [["Ferramentas", False], ["Grãos", False]], caixas())
confere("a dica do campo", "Opcional. Serve para filtrar a lista de Produtos e o Estoque." in painel())
marcar_segmento("Grãos")
foto("03-produto-novo-com-segmento", GRUPO)
enviar_painel()
confere("o produto e criado e a ficha abre", bool(esperar(lambda: not painel_aberto() and (js("location.pathname") or "").startswith("/emporio/produtos/") and titulo_da_tela() == "SG Novo pela Tela", 150)), [js("location.pathname"), painel()[-200:]])
NOVO = (js("location.pathname") or "").split("/")[-1]
ir("/emporio/produtos/" + NOVO)
confere("a ficha mostra 'Grãos'", item_da_ficha("Segmentos") == "Grãos", item_da_ficha("Segmentos"))
confere("abre Dados comerciais", abrir_dados_comerciais(), painel()[:120])
confere("o painel abre com Grãos marcado", caixas() == [["Ferramentas", False], ["Grãos", True]], caixas())
marcar_segmento("Ferramentas")
enviar_painel()
confere("a ficha mostra os dois", bool(esperar(lambda: not painel_aberto() and item_da_ficha("Segmentos") == "Ferramentas, Grãos", 90)), item_da_ficha("Segmentos"))

# --- 4 ---------------------------------------------------------------------------------
passo("4. Lista de Produtos: filtro, lote, busca e paginacao")
ir("/emporio/produtos")
confere("com segmento: coluna e filtro aparecem", "Segmentos" in cabecalhos() and tem_filtro(), cabecalhos())

POSICOES = "(() => { const e = [document.getElementById('busca-q'), document.getElementById('busca-species'), document.getElementById('busca-loja'), document.getElementById('filtro-segmento'), Array.from(document.querySelectorAll('main form button')).find(b => b.innerText.trim() === 'Buscar')]; return e.map(x => { const r = x.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top + window.scrollY), Math.round(r.width)]; }); })()"
antes = js(POSICOES)
js("document.getElementById('filtro-segmento').click()")
confere("o filtro abre", bool(esperar(lambda: js("!!document.querySelector('[role=listbox][aria-label=Segmentos]')"), 10)))
time.sleep(0.8)
durante = js(POSICOES)
confere("1366 px: abrir o filtro nao desloca busca, especie, loja, segmento nem Buscar", antes == durante, [antes, durante])
foto("04-produtos-filtro-aberto")
press_key("Escape")
confere_quando("fechado, tudo no mesmo lugar", lambda: js(POSICOES) == antes, 10, lambda: js(POSICOES))

r = filtrar("Sem segmento")
confere("filtra por 'Sem segmento'", r is True and "segmento=sem" in url(), [r, url()])
confere("os 30 sem segmento (25 do lote, 4 extras e o SG Fora)", mostrando() == "Mostrando 1 a 20 de 30", mostrando())
buscar_na_lista("SG Lote")
confere("'Buscar' com texto mantem o filtro de segmento", "segmento=sem" in url() and "q=SG+Lote" in url() and mostrando() == "Mostrando 1 a 20 de 25", [url(), mostrando()])
marcar_pagina()
confere("'Marcar os 25 do filtro'", clicar("Marcar os 25 do filtro"))
confere_quando("'25 marcados'", lambda: marcados() == "25 marcados", 15, marcados)

confere("abre Definir segmentos", abrir_lote(), painel()[:200])
confere("com nada marcado, Salvar desligado", salvar_desligado() is True, salvar_desligado())
fechar()
confere_quando("cancelar com Escape devolve o foco a 'Definir segmentos'", lambda: foco() == "Definir segmentos", 10, foco)
confere("abre de novo", abrir_lote(), painel()[:200])
js("Array.from(" + PAINEL + ".querySelectorAll('button')).find(b => b.getAttribute('aria-label') === 'Fechar' || b.innerText.trim() === 'Fechar' || b.innerText.trim() === 'Cancelar').click()")
esperar(lambda: not painel_aberto(), 15)
confere_quando("cancelar pelo botao devolve o foco a 'Definir segmentos'", lambda: foco() == "Definir segmentos", 10, foco)
confere("a selecao continua: '25 marcados'", marcados() == "25 marcados", marcados())
confere("abre para salvar", abrir_lote(), painel()[:200])
r = no_lote("Grãos", "Acrescentar")
confere("Acrescentar em Grãos", r is True and salvar_desligado() is False, [r, salvar_desligado()])
foto("05-painel-do-lote")
enviar_painel()
confere("'25 produtos atualizados.'", toast("25 produtos atualizados.", 180), painel()[-300:] or corpo()[-300:])
confere("o painel fecha, a selecao zera e a lista sem segmento fica vazia do lote", bool(esperar(lambda: not painel_aberto() and marcados() == "" and "Nenhum produto bate com a busca" in pagina(), 60)), [marcados(), pagina()[-200:]])

buscar_na_lista("SG Extra")
confere("os 4 extras ainda sem segmento", mostrando() == "Mostrando 1 a 4 de 4", mostrando())
marcar_pagina()
confere("abre o lote dos extras", abrir_lote(), painel()[:200])
no_lote("Grãos", "Acrescentar")
enviar_painel()
confere("'4 produtos atualizados.'", toast("4 produtos atualizados."), painel()[-300:])
esperar(lambda: not painel_aberto(), 30)

ir("/emporio/produtos")
r = filtrar("Grãos")
confere("filtra por 'Grãos'", r is True and "segmento=" in url(), [r, url()])
G = url().split("segmento=")[1].split("&")[0]
confere("30 produtos em Grãos (25, 4 extras e o novo)", mostrando() == "Mostrando 1 a 20 de 30", mostrando())
l = linhas_da_tela()
confere("a coluna Segmentos diz Grãos em todas as linhas", len(l) == 20 and all("Grãos" in x.get("Segmentos", "") for x in l), [x.get("Segmentos") for x in l][:5])
confere("e o botao do filtro diz Grãos", texto_do_filtro() == "Grãos", texto_do_filtro())
marcar_pagina()
confere("abre o lote do que ja tem", abrir_lote(), painel()[:200])
no_lote("Grãos", "Acrescentar")
enviar_painel()
confere("'Nada mudou: os produtos já estavam assim.'", toast("Nada mudou: os produtos já estavam assim."), painel()[-300:])
esperar(lambda: not painel_aberto(), 30)

# Escolher o segmento leva junto o que esta na tela nos outros filtros, sem apertar "Buscar".
ir("/emporio/produtos")
js("(() => { const i = document.getElementById('busca-q'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'SG Extra'); i.dispatchEvent(new Event('input', { bubbles: true })); for (const [id, v] of [['busca-species', 'bovino'], ['busca-loja', " + repr(M) + "]]) { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); } })()")
r = filtrar("Grãos")
u = url()
confere("sem 'Buscar', o segmento leva busca, especie e loja na URL", r is True and all(p in u for p in ("q=SG+Extra", "species=bovino", "loja=" + M, "segmento=" + G)), [r, u])
confere("e a lista e a dos 4 extras", mostrando() == "Mostrando 1 a 4 de 4" and all(l.get("Produto", "").startswith("SG Extra") for l in linhas_da_tela()), [mostrando(), [l.get("Produto") for l in linhas_da_tela()]])
confere("os campos continuam com o que foi escolhido", js("['busca-q', 'busca-species', 'busca-loja'].map(id => document.getElementById(id).value)") == ["SG Extra", "bovino", M], js("['busca-q', 'busca-species', 'busca-loja'].map(id => document.getElementById(id).value)"))

# Texto sem "Buscar", segmento, "Limpar busca", outro segmento: o texto nao volta.
CAMPO = "document.getElementById('busca-q').value"
ir("/emporio/produtos")
js("(() => { const i = document.getElementById('busca-q'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'SG Extra'); i.dispatchEvent(new Event('input', { bubbles: true })); })()")
r = filtrar("Grãos")
confere("texto sem 'Buscar' vale ao escolher o segmento", r is True and "q=SG+Extra" in url() and js(CAMPO) == "SG Extra" and mostrando() == "Mostrando 1 a 4 de 4", [url(), js(CAMPO), mostrando()])
js("Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim() === 'Limpar busca').click()")
esperar(lambda: "q=" not in url(), 90)
confere_quando("'Limpar busca': o campo fica vazio e a lista volta", lambda: "q=" not in url() and js(CAMPO) == "" and mostrando() == "Mostrando 1 a 20 de 31", 40, lambda: [url(), js(CAMPO), mostrando()])
r = filtrar("Ferramentas")
confere("outro segmento: o texto nao volta", r is True and "q=" not in url() and js(CAMPO) == "" and mostrando() == "Mostrando 1 a 1 de 1", [url(), js(CAMPO), mostrando()])

ir("/emporio/produtos?segmento=" + G + "&pagina=2")
confere("pagina 2 de Grãos", mostrando() == "Mostrando 21 a 30 de 30", mostrando())
confere("na pagina 2 o novo mostra os dois segmentos", (linha_de("SG Novo pela Tela") or {}).get("Segmentos") == "Ferramentas, Grãos", linha_de("SG Novo pela Tela"))
r = filtrar("Ferramentas")
confere("trocar o segmento na pagina 2 volta para a pagina 1", r is True and "pagina=" not in url() and mostrando() == "Mostrando 1 a 1 de 1", [r, url(), mostrando()])
ir("/emporio/produtos?segmento=" + G + "&pagina=2")
r = filtrar("Sem segmento")
confere("de Grãos pagina 2 para 'Sem segmento': pagina 1, so o SG Fora", "pagina=" not in url() and mostrando() == "Mostrando 1 a 1 de 1" and linha_de("SG Fora") is not None, [url(), mostrando()])

# vazios com loja e segmento
r = api("PUT", "/api/v1/emporio/products/stores", {"product_ids": [NOVO], "store_ids": [M]})
confere("o produto novo passa a valer so na Matriz (para os vazios)", r["status"] == 200, r)
ir("/emporio/produtos?loja=" + F + "&segmento=sem")
confere("vazio: 'Nenhum produto sem segmento na loja escolhida.'", "Nenhum produto sem segmento na loja escolhida." in pagina(), pagina()[-250:])
FER = api("GET", "/api/v1/emporio/segments")["body"]["data"]
FER = next(s["id"] for s in FER if s["name"] == "Ferramentas")
ir("/emporio/produtos?loja=" + F + "&segmento=" + FER)
confere("vazio: 'Nenhum produto com esse segmento na loja escolhida.'", "Nenhum produto com esse segmento na loja escolhida." in pagina(), pagina()[-250:])
ir("/emporio/produtos?segmento=id-inventado")
confere("id estranho: 'Segmento fora da lista' e lista vazia", texto_do_filtro() == "Segmento fora da lista" and linhas_da_tela() == [], [texto_do_filtro(), len(linhas_da_tela())])

# --- 5 ---------------------------------------------------------------------------------
passo("5. Estoque, aba Tudo: coluna Valor e o pe do filtro inteiro")
# 25 do lote (10 x NN) = 3250; duas lojas 20 na Matriz (30 na Filial); mista 40; negativo e sem custo fora; novo 0.
ir(estoque_url(M))
confere("com segmento na conta e sem filtro: Imprimir sim, coluna Valor e pe nao", tem_imprimir() and tem_filtro() and "Valor" not in cabecalhos() and pe() == "", [cabecalhos(), tem_imprimir()])
r = filtrar("Grãos")
confere("filtra o Estoque por Grãos", r is True and "segmento=" + G in url(), [r, url()])
confere("coluna Valor", "Valor" in cabecalhos(), cabecalhos())
status, n, soma = soma_da_api("/api/v1/emporio/stock?establishment_id=" + M + "&segment_id=" + G)
confere("API da Matriz: 30 linhas somando 3310", status == 200 and n == 30 and soma == 3310, [status, n, soma])
ESPERADO = "Valor em estoque do segmento, em 30 produtos: " + reais(soma)
confere("pagina 1: 20 de 30", mostrando() == "Mostrando 1 a 20 de 30", mostrando())
pe1 = pe()
confere("pe da pagina 1 = soma das linhas da API", pe1 == ESPERADO, [pe1, ESPERADO])
confere("frase do sem custo, com a contagem", SEM_CUSTO_1 in pagina(), pagina()[-500:])
confere("frase do negativo, com a contagem", NEGATIVO_1 in pagina(), pagina()[-500:])
foto("06-estoque-tudo-matriz-pagina-1", "Array.from(document.querySelectorAll('main p')).find(x => x.innerText.startsWith('Valor em estoque'))")
ir(estoque_url(M, G, "&pagina=2"))
confere("pagina 2: 21 a 30", mostrando() == "Mostrando 21 a 30 de 30", mostrando())
confere("o pe e o mesmo na pagina 2", pe() == pe1 == ESPERADO, [pe1, pe()])
confere("as frases tambem", SEM_CUSTO_1 in pagina() and NEGATIVO_1 in pagina(), pagina()[-500:])
foto("07-estoque-tudo-matriz-pagina-2")
ir(estoque_url(M, G, "&por_pagina=100"))
valores = {x["Produto"].split("\n")[0]: x.get("Valor") for x in linhas_da_tela()}
achados = {k: v for k, v in valores.items() if k.startswith("SG Extra") or k in ("SG Lote 25", "SG Novo pela Tela")}
esperados = {"SG Extra Duas Lojas": reais(20), "SG Extra Mista": reais(40), "SG Extra Negativo": "-", "SG Extra Sem Custo": "-", "SG Lote 25": reais(250), "SG Novo pela Tela": reais(0)}
achados = {k.split(" repor")[0]: v for k, v in achados.items()}
confere("celulas da coluna Valor", achados == esperados, achados)

entrar("dono")  # zera a loja do topo que o ?loja= gravou no cookie
ir(estoque_url(None, G, "&por_pagina=100"))
confere("com o valor ligado o titulo e 'Todas as minhas lojas'", titulo_da_secao() == "Todas as minhas lojas", titulo_da_secao())
celulas = {x["Produto"].split("\n")[0]: x.get("Valor") for x in linhas_da_tela()}
valores = {k: v.split("\n")[0] for k, v in celulas.items()}
notas = {k: v.split("\n", 1)[1].strip() for k, v in celulas.items() if "\n" in v}
confere("nota em cada linha que deixou loja fora do valor, e so nelas", notas == {"SG Extra Negativo": NOTA_NEG, "SG Extra Mista": NOTA_DUPLA, "SG Extra Sem Custo": NOTA_CUSTO}, notas)
confere("duas lojas com saldo: o valor e a soma delas (60)", valores.get("SG Extra Duas Lojas") == reais(60), valores.get("SG Extra Duas Lojas"))
confere("loja negativa nao abate a positiva (40)", valores.get("SG Extra Mista") == reais(40), valores.get("SG Extra Mista"))
status, n, soma_todas = soma_da_api("/api/v1/emporio/stock/consolidated?segment_id=" + G)
confere("API consolidada: 30 linhas somando 3350", status == 200 and n == 30 and soma_todas == 3350, [status, n, soma_todas])
confere("pe de todas as lojas", pe() == "Valor em estoque do segmento, em 30 produtos: " + reais(soma_todas), pe())
confere("2 linhas negativas e 2 sem custo", NEGATIVO_2 in pagina() and SEM_CUSTO_2 in pagina(), pagina()[-500:])
foto("08-estoque-tudo-todas", inteira=True)
ir(estoque_url(None, G))
confere("todas as lojas, pagina 1: o mesmo pe", pe() == "Valor em estoque do segmento, em 30 produtos: " + reais(soma_todas), pe())
entrar("dono")
ir(estoque_url(None))
confere("sem filtro: 'Todas as lojas', sem coluna Valor nem nota", titulo_da_secao() == "Todas as lojas" and "Valor" not in cabecalhos() and "Fora do valor" not in pagina(), [titulo_da_secao(), cabecalhos()])
ir(estoque_url(M, G, "&por_pagina=100"))
confere("numa loja so: sem nota", "SG Extra Mista" in pagina() and "Fora do valor" not in pagina())
ir(estoque_url(M, "sem"))
confere("'Sem segmento': o pe dos produtos sem segmento", pe() == "Valor em estoque dos produtos sem segmento, em 1 produto: " + reais(20), pe())
ir(estoque_url(F, "sem"))
confere("vazio 'Nenhum produto sem segmento.' sem pe", "Nenhum produto sem segmento." in pagina() and pe() == "", pagina()[-200:])
ir(estoque_url(F, FER))
confere("vazio 'Nenhum produto com esse segmento.' sem pe", "Nenhum produto com esse segmento." in pagina() and pe() == "", pagina()[-200:])
ir(estoque_url(M, G))
confere("'Precisa repor' tira o segmento do link", js("(Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim() === 'Precisa repor') || {href: 'SEM'}).href.includes('segmento')") is False)

# --- 6 ---------------------------------------------------------------------------------
passo("6. Arquivar: filtro pela URL, ficha e editar")
ir("/emporio/produtos/segmentos")
arquivar("Grãos")
ir("/emporio/produtos")
o = opcoes_do_filtro()
confere("a escolha do filtro nao oferece Grãos", o == ["Todos os segmentos", "Sem segmento", "Ferramentas"], o)
ir("/emporio/produtos?segmento=" + G)
confere("a URL com o id arquivado continua filtrando", mostrando() == "Mostrando 1 a 20 de 30", mostrando())
confere("e o botao mostra 'Grãos (arquivado)'", texto_do_filtro() == "Grãos (arquivado)", texto_do_filtro())
confere("a coluna marca o arquivado", all("Grãos (arquivado)" in x.get("Segmentos", "") for x in linhas_da_tela()), [x.get("Segmentos") for x in linhas_da_tela()][:3])
foto("09-produtos-filtro-arquivado")
ir(estoque_url(M, G))
confere("Estoque pela URL: filtra e mostra '(arquivado)'", mostrando() == "Mostrando 1 a 20 de 30" and texto_do_filtro() == "Grãos (arquivado)", [mostrando(), texto_do_filtro()])

ir("/emporio/produtos/" + NOVO)
confere("ficha: 'Ferramentas, Grãos (arquivado)'", item_da_ficha("Segmentos") == "Ferramentas, Grãos (arquivado)", item_da_ficha("Segmentos"))
confere("abre Dados comerciais", abrir_dados_comerciais(), painel()[:120])
confere("o arquivado sai das caixinhas e fica em 'Também em:'", caixas() == [["Ferramentas", True]] and "Também em: Grãos (arquivado)" in painel(), [caixas(), painel()])
preencher("Marca", "SG Marca")
enviar_painel()
confere("salvar outro campo grava a marca", bool(esperar(lambda: not painel_aberto() and item_da_ficha("Marca") == "SG Marca", 90)), item_da_ficha("Marca"))
confere("e nao tira o segmento arquivado", item_da_ficha("Segmentos") == "Ferramentas, Grãos (arquivado)", item_da_ficha("Segmentos"))
# Mexer num ativo manda `segment_ids`: e o caminho que poderia apagar o arquivado.
confere("abre de novo", abrir_dados_comerciais(), painel()[:120])
marcar_segmento("Ferramentas", False)
enviar_painel()
confere("desmarcar o ativo e salvar mantem 'Grãos (arquivado)'", bool(esperar(lambda: not painel_aberto() and item_da_ficha("Segmentos") != "Ferramentas, Grãos (arquivado)", 90)) and item_da_ficha("Segmentos") == "Grãos (arquivado)", item_da_ficha("Segmentos"))
foto("10-ficha-arquivado")
confere("abre para marcar de volta", abrir_dados_comerciais(), painel()[:120])
marcar_segmento("Ferramentas")
enviar_painel()
confere("Ferramentas volta", bool(esperar(lambda: not painel_aberto() and "Ferramentas" in item_da_ficha("Segmentos"), 90)), item_da_ficha("Segmentos"))

# A ficha manda o arquivado junto; quem nao manda (chamada direta) tambem nao pode tira-lo (D10).
r = api("PATCH", "/api/v1/emporio/products/" + NOVO, {"segment_ids": []})
ir("/emporio/produtos/" + NOVO)
confere("PATCH sem o arquivado na lista mantem 'Grãos (arquivado)'", r["status"] == 200 and item_da_ficha("Segmentos") == "Grãos (arquivado)", [r["status"], item_da_ficha("Segmentos")])
r = api("PATCH", "/api/v1/emporio/products/" + NOVO, {"segment_ids": [FER]})
ir("/emporio/produtos/" + NOVO)
confere("e Ferramentas volta", r["status"] == 200 and item_da_ficha("Segmentos") == "Ferramentas, Grãos (arquivado)", [r["status"], item_da_ficha("Segmentos")])

# Outra pessoa reativa 'Grãos' com a ficha aberta: salvar nao pode tira-lo do produto (C3).
confere("abre para desmarcar Ferramentas", abrir_dados_comerciais(), painel()[:120])
marcar_segmento("Ferramentas", False)
enviar_painel()
confere("fica so 'Grãos (arquivado)'", bool(esperar(lambda: not painel_aberto() and item_da_ficha("Segmentos") == "Grãos (arquivado)", 90)), item_da_ficha("Segmentos"))
confere("abre o painel com Grãos arquivado", abrir_dados_comerciais(), painel()[:120])
r = api("PATCH", "/api/v1/emporio/segments/" + G, {"archived": False})
confere("reativa 'Grãos' pela rota, sem recarregar", r["status"] == 200 and painel_aberto(), r)
marcar_segmento("Ferramentas")
enviar_painel()
esperar(lambda: not painel_aberto(), 90)
ir("/emporio/produtos/" + NOVO)
confere("o produto fica com os dois", item_da_ficha("Segmentos") == "Ferramentas, Grãos", item_da_ficha("Segmentos"))
r = api("PATCH", "/api/v1/emporio/segments/" + G, {"archived": True})
confere("arquiva 'Grãos' de novo (para o passo seguinte)", r["status"] == 200, r)

# tudo arquivado
ir("/emporio/produtos/segmentos")
arquivar("Ferramentas")
ir("/emporio/produtos/segmentos")
confere("tudo arquivado: 'Nenhum segmento ativo.'", "Nenhum segmento ativo." in pagina() and "Os arquivados aparecem em Mostrar arquivados." in pagina() and "Nenhum segmento cadastrado ainda." not in pagina(), pagina())
foto("11-segmentos-tudo-arquivado")
ir("/emporio/produtos")
confere("Produtos: filtro e coluna continuam", tem_filtro() and "Segmentos" in cabecalhos(), cabecalhos())
marcar_pagina()
confere("Produtos: sem 'Definir segmentos' (e com 'Definir lojas')", tem_botao("Definir lojas") and not tem_botao("Definir segmentos"))
confere("abre Novo produto", abrir(lambda: clicar("Novo produto"), "Unidade-base"), painel()[:120])
confere("produto novo: sem campo de segmento", not tem_campo_segmentos())
fechar()
ir(estoque_url(M))
confere("Estoque: filtro e Imprimir continuam com tudo arquivado", tem_filtro() and tem_imprimir())
ir("/emporio/produtos/segmentos?arquivados=1")
reativar("Grãos")
reativar("Ferramentas")

# --- 7 ---------------------------------------------------------------------------------
passo("7. Vendedor sem chave")
entrar("vendedor")
ir("/emporio/produtos")
confere("Produtos: tem filtro e coluna", tem_filtro() and "Segmentos" in cabecalhos(), cabecalhos())
confere("sem caixinha, sem 'Segmentos' e sem 'Definir segmentos'", js("document.querySelectorAll('main input[type=checkbox]').length") == 0 and not tem_botao_segmentos() and not tem_botao("Definir segmentos"))
r = filtrar("Grãos")
confere("o Vendedor filtra Produtos", r is True and mostrando() == "Mostrando 1 a 20 de 30", [r, mostrando()])
foto("12-vendedor-produtos")
ir(estoque_url(M))
r = filtrar("Grãos")
confere("o Vendedor filtra o Estoque", r is True and mostrando() == "Mostrando 1 a 20 de 30", [r, mostrando()])
confere("sem coluna Valor, sem pe e sem Imprimir", "Produto" in cabecalhos() and "Valor" not in cabecalhos() and pe() == "" and not tem_imprimir() and "Valor em estoque" not in pagina(), cabecalhos())
foto("13-vendedor-estoque")
ir("/emporio/imprimir/estoque?loja=" + M + "&segmento=" + G)
confere("a folha responde pagina nao encontrada", eh_404(), texto_principal(200))
ir("/emporio/produtos/segmentos")
confere("a pagina Segmentos tambem", eh_404(), texto_principal(200))

passo("7b. Gestor de parte das lojas: 'Todas' soma so as dele")
entrar("gestor")
ir(estoque_url(None, G, "&por_pagina=100"))
valores = {x["Produto"].split("\n")[0]: x.get("Valor") for x in linhas_da_tela()}
confere("Gestor: 'Todas as minhas lojas'", titulo_da_secao() == "Todas as minhas lojas", titulo_da_secao())
valores = {k: v.split("\n")[0] for k, v in valores.items()}
confere("Gestor: duas lojas somam 50 (sem o Deposito)", valores.get("SG Extra Duas Lojas") == reais(50), valores.get("SG Extra Duas Lojas"))
confere("Gestor: o pe soma so as lojas dele (3340)", pe().endswith(reais(3340)), pe())
foto("13b-gestor-todas", inteira=True)
ir("/emporio/imprimir/estoque?segmento=" + G)
confere("Gestor: a folha tambem (3340)", "Todas as minhas lojas" in pagina() and "Valor total: " + reais(3340) in pagina(), pagina()[-300:])
foto("13c-gestor-folha", inteira=True)


# --- 8 ---------------------------------------------------------------------------------
def busca_venda(texto):
    js("(() => { const i = document.querySelector('input[aria-label=\"Buscar produto\"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, " + repr(texto) + "); i.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)


def adicionar(nome):
    busca_venda(nome)
    js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.split('\\n')[0].trim() === " + repr(nome) + "); if (b) b.click(); })()")
    time.sleep(0.8)
    return bool(js("!!document.querySelector('button[aria-label=\\'Remover " + nome + "\\']')"))


passo("8. Vender: o segmento nao esconde produto")
entrar("dono")
ir("/emporio/vender")
r = escolher("Loja", "SG Matriz")
confere("escolhe a Matriz", r is True, r)
confere("produto de Grãos entra na venda", adicionar("SG Lote 01"), pagina()[:600])
confere("produto sem segmento entra na venda", adicionar("SG Fora"), pagina()[:600])
foto("14-vender-os-dois")

# --- 9 ---------------------------------------------------------------------------------
passo("9. A folha 'Estoque a custo'")
ir(estoque_url(M, G))
href = href_imprimir()
confere("o link de Imprimir leva loja e segmento", href == "/emporio/imprimir/estoque?loja=" + M + "&segmento=" + G, href)
pe_da_tela = pe()
ir(href or "/emporio/imprimir/estoque?loja=" + M + "&segmento=" + G)
folha = pagina()
confere("titulo, segmento e loja", titulo_da_tela() == "Estoque a custo" and "Segmento: Grãos" in folha and "SG Matriz" in folha, folha[:200])
confere("as quatro colunas", [c.lower() for c in cabecalhos()] == ["produto", "quantidade", "custo médio", "valor"], cabecalhos())
nomes = js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.children[0].innerText.trim())") or []
confere("as 30 linhas das duas paginas numa folha so", len(nomes) == 30 and len(set(nomes)) == 30 and "SG Lote 01" in nomes and "SG Lote 25" in nomes and "SG Novo pela Tela" in nomes, len(nomes))
total = t("(() => { const p = Array.from(document.querySelectorAll('main p')).find(x => x.innerText.startsWith('Valor total')); return p ? p.innerText.trim() : ''; })()")
confere("o mesmo total da tela", total == "Valor total: " + reais(3310) and pe_da_tela.endswith(reais(3310)), [total, pe_da_tela])
confere("as frases do que fica fora", SEM_CUSTO_1 in folha and NEGATIVO_1 in folha)
confere("folha de uma loja: sem nota por linha", "Fora do valor" not in folha)
foto("15-folha", inteira=True)
ir("/emporio/imprimir/estoque?loja=loja-inventada&segmento=" + G)
confere("folha com loja invalida: 'Todas as minhas lojas' e 3350", "Todas as minhas lojas" in pagina() and "Valor total: " + reais(3350) in pagina(), pagina()[:200])
ir("/emporio/imprimir/estoque?segmento=" + G)
notas = js("Array.from(document.querySelectorAll('main tbody tr')).filter(r => r.innerText.includes('Fora do valor')).map(r => r.children[0].innerText.trim()).sort()")
confere("folha de todas as lojas: a nota nas tres linhas", notas == ["SG Extra Mista", "SG Extra Negativo", "SG Extra Sem Custo"] and NOTA_NEG in pagina() and NOTA_CUSTO in pagina() and NOTA_DUPLA in pagina(), notas)
# [linhas do nome, linhas da nota, largura do nome em px, sobra da tabela para fora da folha]
MEDIR = "(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('e 1 loja sem custo')); const linhas = el => { const r = document.createRange(); r.selectNodeContents(el); return new Set(Array.from(r.getClientRects()).map(x => Math.round(x.top))).size; }; const nota = tr.querySelector('td div'); const tb = tr.closest('table').getBoundingClientRect(); const art = tr.closest('article').getBoundingClientRect(); return [linhas(tr.children[0]), linhas(nota), Math.round(tr.children[0].getBoundingClientRect().width), Math.round(tb.right - art.right)]; })()"
medida = js(MEDIR)
confere("nome curto: numa linha so, e a tabela cabe na folha", medida[0] == 1 and medida[3] <= 0, medida)
# Com nome curto a folha tem largura de sobra: a quebra da nota so aparece com nome de produto comprido (trocado no DOM).
js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('e 1 loja sem custo')); tr.children[0].textContent = 'SG Extra Mista Suplemento Mineral Proteinado para Bovinos de Corte em Recria Saco de 30 kg'; })()")
time.sleep(0.5)
longa = js(MEDIR)
confere("nome comprido: a nota quebra linha, o nome nao e espremido e a tabela cabe", longa[1] >= 2 and longa[0] <= 2 and longa[2] >= 200 and longa[3] <= 0, longa)
foto("15b-folha-todas", inteira=True)
confere("folha sem loja: 'Todas as minhas lojas' e 3350", "Todas as minhas lojas" in pagina() and "Valor total: " + reais(3350) in pagina(), pagina()[-200:])

# --- 10 --------------------------------------------------------------------------------
passo("10. A 390 px")
largura(390, 844)
ir("/emporio/produtos/segmentos")
sem_rolagem("16-segmentos-390")
ir("/emporio/produtos?segmento=" + G)
marcar_pagina()
confere("390: a barra do lote aparece", marcados() == "20 marcados" and tem_botao("Definir segmentos"), marcados())
sem_rolagem("17-produtos-com-barra-390", "Array.from(document.querySelectorAll('main p[aria-live]')).find(x => /marcado/.test(x.textContent))")
confere("390: abre Definir segmentos", abrir_lote(), painel()[:120])
sem_rolagem("18-painel-do-lote-390")
medida = js("(() => { const d = " + PAINEL + "; return [d.scrollWidth, d.clientWidth]; })()")
confere("390: o painel nao rola de lado", medida[0] <= medida[1] + 1, medida)
fechar()
ir(estoque_url(M, G))
confere("390: a aba Tudo tem a coluna Valor", "Valor" in cabecalhos(), cabecalhos())
larguras = js("(() => { const b = document.getElementById('filtro-segmento'); const l = document.querySelector('label[for=filtro-segmento]'); return [l ? l.innerText.trim() : '', Math.round(b.getBoundingClientRect().width), Math.round(document.querySelector('main h1').closest('header').getBoundingClientRect().width)]; })()")
confere("390: o filtro tem o rotulo 'Segmento' e ocupa a largura toda", larguras[0] == "Segmento" and larguras[1] >= larguras[2] - 2, larguras)
sem_rolagem("19-estoque-tudo-390", inteira=True)
js("(() => { const th = Array.from(document.querySelectorAll('main thead th')).find(x => x.textContent.trim() === 'Valor'); if (th) th.scrollIntoView({ inline: 'center', block: 'center' }); })()")
time.sleep(0.8)
tirar_foto("20-estoque-coluna-valor-390")
largura(1366)

# --- conta sem segmento ----------------------------------------------------------------
passo("11. Outra conta, sem segmento: nada novo")
entrar("outra")
ir("/emporio/produtos?segmento=" + G)
confere("Produtos: ignora ?segmento=, sem filtro nem coluna", linha_de("SG Outro Produto") is not None and not tem_filtro() and "Segmentos" not in cabecalhos(), cabecalhos())
ir(estoque_url(None, G))
confere("Estoque: sem filtro, Valor, pe nem Imprimir", linha_de("SG Outro Produto") is not None and not tem_filtro() and "Valor" not in cabecalhos() and pe() == "" and not tem_imprimir(), cabecalhos())
ir("/emporio/produtos/segmentos")
confere("nao ve os segmentos da outra conta", "Nenhum segmento cadastrado ainda." in pagina(), pagina()[-200:])
cdp("Emulation.clearDeviceMetricsOverride")
