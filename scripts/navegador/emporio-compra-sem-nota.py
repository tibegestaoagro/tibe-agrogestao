# Validacao viva da Compra sem nota e das quatro dividas que foram junto (Q653 a Q660):
# `docs/superpowers/specs/2026-12-30-emporio-nota-manual-design.md`
#
#   1. Gestor da loja em Compras: Bipar nota e Compra sem nota, sem Lancar nota impressa; titulo, descricao e linha
#      de apoio do painel (Q653, Q654)
#   2. Compra sem produto: a recusa embaixo de Itens, o foco no botao Produto do item 1, e o foco fica no item depois
#      de escolher o produto (Q658)
#   3. Gestor imprime o A pagar: so as contas da loja dele, "Todas as minhas lojas", e o endereco nao abre a loja 2
#      (Q657)
#   3b. A folha das PAGAS do Gestor tambem so traz a loja dele, com o controle na sessao do Dono (Q657)
#   4. As outras folhas continuam fechadas para o Gestor
#   5. Dono: os quatro botoes na ordem, a linha de apoio, o painel Lancar nota impressa, o atalho do Inicio e a folha
#      com as duas lojas (Q655)
#   6. O selo "Cancelada" com contorno e a mesma altura do "Pendente" (Q660)
#   7. Fotos (com TIBE_FOTOS): botoes, painel, folha do Gestor e o selo cinza no Emporio e fora dele
#
# cenario: scripts/_cenario-emporio-compra-sem-nota.ts
# sessao: gestor sn-gestor@teste.local
# sessao: dono sn-dono@teste.local
# sessao: demo owner@example.com
import base64
import json
import os
import tempfile

FOTOS = os.environ.get("TIBE_FOTOS", "")
CEN = json.load(open(os.path.join(tempfile.gettempdir(), "tibe-sn", "cenario.json"), encoding="utf-8"))
CONTA1 = "SN Conta da Loja 1"
CONTA2 = "SN Conta da Loja 2"
PAGA1 = "SN Paga da Loja 1"
PAGA2 = "SN Paga da Loja 2"
PAGAS = "/emporio/financeiro/pagar?aba=pagas"
PRODUTO = "MAQ Filtro SN"
QUATRO = ["Notas recebidas", "Bipar nota", "Lançar nota impressa", "Compra sem nota"]
DESCRICAO = "Para a compra que não tem nota fiscal. A mercadoria entra no estoque quando a compra é recebida."
APOIO_SEM_NOTAS = "Tem nota com chave de 44 números? Feche este painel e use Bipar nota; se ela ainda não chegou ao Tibé, peça ao escritório para lançá-la. Talão sem chave se lança aqui."
APOIO_COM_NOTAS = "Tem nota com chave de 44 números? Feche este painel e use Bipar nota ou Lançar nota impressa. Talão sem chave se lança aqui. Nota de serviço entra em Notas recebidas, por Importar XML ou Bipar nota."
FOLHA = "/emporio/imprimir/relatorio/contas-a-pagar"


def limpo(expr):
    return (js(expr) or "").replace(chr(160), " ")


def painel():
    return limpo("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()")


def titulo_do_painel():
    return limpo("(() => { const h = document.querySelector('[role=dialog] h2'); return h ? h.innerText.trim() : ''; })()")


def apoio():
    return limpo("(() => { const p = document.querySelector('[role=dialog] [data-apoio-da-nota]'); return p ? p.innerText.trim() : ''; })()")


def botoes_de_compras():
    """Os botoes e links do cabecalho de Compras que interessam, na ordem em que a tela desenha."""
    return js("Array.from(document.querySelectorAll('main a, main button')).map(e => e.innerText.trim()).filter(t => " + json.dumps(QUATRO + ["Nova compra"]) + ".includes(t))") or []


def foco():
    return js("(() => { const a = document.activeElement; if (!a) return 'NADA'; return a.tagName + ' aria-label=' + (a.getAttribute('aria-label') || '') + ' id=' + a.id; })()")


def rotulo_do_foco():
    return js("(document.activeElement && document.activeElement.getAttribute('aria-label')) || ''") or ""


def foto(nome, clip=None):
    """Uma foto da janela (ou de um recorte ampliado). Sem TIBE_FOTOS, nao grava."""
    if not FOTOS:
        return
    os.makedirs(FOTOS, exist_ok=True)
    if clip:
        dados = cdp("Page.captureScreenshot", format="png", clip=clip)["data"]
    else:
        dados = cdp("Page.captureScreenshot", format="png")["data"]
    with open(os.path.join(FOTOS, nome + ".png"), "wb") as f:
        f.write(base64.b64decode(dados))


def tela(largura, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=largura, height=altura, deviceScaleFactor=1 if largura > 500 else 2, mobile=largura <= 500)
    # A largura do documento, e nao o innerWidth: no celular o innerWidth cresce junto com o que estoura.
    esperar(lambda: largura - 20 <= js("document.documentElement.clientWidth") <= largura, 20)


# --- a folha impressa ----------------------------------------------------------------------
def ir_folha(caminho_da_folha):
    """Como `ir`, para as paginas de impressao: o 'nao encontrado' delas nao tem `main`, e o `ir` esperaria os 240 s."""
    js("window.__tibe_ir = 1; setTimeout(() => { location.href = " + json.dumps(BASE + caminho_da_folha) + " }, 50)")
    chegou = esperar(lambda: js("!window.__tibe_ir && document.readyState === 'complete' && (!!document.querySelector('main article.a4 h1') || document.body.innerText.includes('could not be found'))"), 120)
    return bool(chegou)


def busca():
    """A busca do endereco que esta na tela: sem ela, a folha anterior passaria pela nova."""
    return js("location.search") or ""


def folha_aberta():
    return bool(js("!!document.querySelector('main article.a4 h1')")) and not eh_404()


def texto_da_folha():
    return limpo("(() => { const a = document.querySelector('main article.a4'); return a ? a.innerText : ''; })()")


def cabecalho_da_folha():
    return limpo("(() => { const h = document.querySelector('main article.a4 header.topo'); return h ? h.innerText : ''; })()")


def link_imprimir():
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Imprimir'); return a ? a.getAttribute('href') : ''; })()") or ""


# --- o selo ----------------------------------------------------------------------------------
def selo(texto):
    """O selo (pilula) de texto exato `texto`: altura, contorno e retangulo na pagina."""
    return js("(() => { const s = Array.from(document.querySelectorAll('main span.rounded-full')).find(x => x.innerText.trim() === " + json.dumps(texto) + "); if (!s) return null; s.scrollIntoView({ block: 'center' }); const b = s.getBoundingClientRect(); return { sombra: getComputedStyle(s).boxShadow, altura: b.height, x: b.left + window.scrollX, y: b.top + window.scrollY, largura: b.width }; })()")


def foto_do_selo(nome, texto):
    s = selo(texto)
    if not s:
        print("   sem selo '" + texto + "' para fotografar em " + nome)
        return
    # So para a foto: o scrollIntoView de `selo` assenta antes de medir o recorte.
    time.sleep(0.5)
    s = selo(texto)
    foto(nome)
    foto(nome + "-zoom", {"x": max(s["x"] - 220, 0), "y": max(s["y"] - 45, 0), "width": s["largura"] + 440, "height": s["altura"] + 90, "scale": 3})


def abrir_compra_sem_nota():
    clicar("Compra sem nota")
    esperar(lambda: painel_aberto() and titulo_do_painel() != "", 30)
    # A animacao de entrada do painel: sem ela o clique e a foto pegam o painel no meio do caminho.
    time.sleep(0.8)
    return painel_aberto()


# --- 1 -----------------------------------------------------------------------------------------
passo("1. Gestor da loja em Compras")
tela(1300)
entrar("gestor")
ir("/emporio/compras")
confere_quando("tem Bipar nota e Compra sem nota", lambda: "Bipar nota" in botoes_de_compras() and "Compra sem nota" in botoes_de_compras(), detalhe=botoes_de_compras)
confere("nao tem Lancar nota impressa", "Compra sem nota" in botoes_de_compras() and "Lançar nota impressa" not in botoes_de_compras(), botoes_de_compras())
confere("nao tem Nova compra", "Compra sem nota" in texto_principal(2000) and "nova compra" not in limpo("document.body.innerText").lower(), botoes_de_compras())
confere("o painel abre", abrir_compra_sem_nota(), painel()[:200])
confere("o titulo do painel e Compra sem nota", titulo_do_painel() == "Compra sem nota", titulo_do_painel())
confere("a descricao e a da Q654", DESCRICAO in painel(), painel()[:400])
confere("a linha de apoio e a de quem nao lanca nota", apoio() == APOIO_SEM_NOTAS, apoio())
foto("painel-compra-sem-nota")

# --- 2 -----------------------------------------------------------------------------------------
passo("2. Compra sem produto")
enviar_painel()
confere_quando("a recusa aparece embaixo de Itens", lambda: erro_do_campo("Itens") == "Cada item precisa de produto, quantidade maior que zero e valor.", detalhe=lambda: erro_do_campo("Itens"))
confere_quando("o foco esta no botao Produto do item 1", lambda: rotulo_do_foco() == "Produto do item 1", 10, detalhe=foco)
# So para a foto: o rolar ate o campo recusado e suave.
time.sleep(1.0)
foto("compra-sem-produto")
GATILHO = "document.querySelector('[role=dialog] button[aria-label=\"Produto do item 1\"]')"
confere("abre a busca de produto do item 1", _abrir_select(GATILHO) == "ABERTO", foco())
OPCAO = "Array.from(document.querySelectorAll('[role=dialog] [role=option]')).find(o => o.querySelector('[data-rotulo]') && o.querySelector('[data-rotulo]').textContent.trim() === " + json.dumps(PRODUTO) + ")"
esperar(lambda: js("!!(" + OPCAO + ")"), 10)
xy = _centro(OPCAO)
if xy:
    click_at_xy(xy[0], xy[1])
confere_quando("o item 1 mostra o produto escolhido", lambda: PRODUTO in limpo("(" + GATILHO + " || { innerText: '' }).innerText"), 10, detalhe=lambda: painel()[:600])
# O efeito que roubaria o foco roda depois do desenho: olha com folga, e nao na primeira leitura boa.
time.sleep(2.0)
onde = js("(() => { const a = document.activeElement; const botao = " + GATILHO + "; const item = botao && botao.closest('div.rounded-lg.border'); const quadro = item && item.parentElement; return { no_item: !!(item && item.contains(a)), no_quadro: a === quadro, campo: a === botao }; })()")
confere("depois de escolher o produto, o foco nao volta para o quadro Itens nem pula de campo", bool(onde) and onde["no_item"] and not onde["no_quadro"] and onde["campo"], [onde, foco()])
print("   foco depois de escolher o produto: " + str(foco()) + " " + str(onde))

# --- 3 -----------------------------------------------------------------------------------------
passo("3. Gestor imprime o A pagar")
ir("/emporio/financeiro/pagar")
confere_quando("o A pagar tem o botao Imprimir", lambda: link_imprimir().startswith(FOLHA), detalhe=lambda: texto_principal(300))
href = link_imprimir() or FOLHA
chegou = ir_folha(href)
confere("a folha abre", chegou and folha_aberta(), [href, texto_principal(200)])
confere("traz SN Conta da Loja 1", CONTA1 in texto_da_folha(), texto_da_folha()[:600])
confere("nao traz SN Conta da Loja 2", folha_aberta() and CONTA2 not in texto_da_folha(), texto_da_folha()[:600])
confere("o cabecalho diz Todas as minhas lojas", "Todas as minhas lojas" in cabecalho_da_folha(), cabecalho_da_folha())
tela(900, 1100)
foto("folha-do-gestor")
tela(1300)
chegou = ir_folha(FOLHA + "?loja=" + CEN["loja2"])
confere("com ?loja=<loja 2>: continua sem a conta da loja 2", chegou and CEN["loja2"] in busca() and folha_aberta() and CONTA1 in texto_da_folha() and CONTA2 not in texto_da_folha(), texto_da_folha()[:600])
chegou = ir_folha(FOLHA + "?ids=" + CEN["conta2"])
confere("com ?ids=<conta 2>: continua sem a conta da loja 2", chegou and CEN["conta2"] in busca() and folha_aberta() and CONTA2 not in texto_da_folha() and "Nenhuma conta neste recorte." in texto_da_folha(), texto_da_folha()[:600])
chegou = ir_folha(FOLHA + "?ids=" + CEN["conta1"])
confere("controle do ?ids: a conta da loja 1 marcada sai sozinha", chegou and CEN["conta1"] in busca() and folha_aberta() and CONTA1 in texto_da_folha() and "Só a 1 conta marcada" in cabecalho_da_folha(), texto_da_folha()[:600])

# --- 3b ----------------------------------------------------------------------------------------
passo("3b. Gestor imprime as pagas: so as da loja dele (Q657)")
ir(PAGAS)
confere_quando("o A pagar, na aba Pagas, tem o botao Imprimir", lambda: "aba=pagas" in link_imprimir(), detalhe=lambda: [link_imprimir(), texto_principal(300)])
href = link_imprimir() or (FOLHA + "?loja=&aba=pagas")
print("   folha das pagas que a tela usa: " + href)
chegou = ir_folha(href)
confere("a folha das pagas abre para o Gestor", chegou and "aba=pagas" in busca() and folha_aberta(), [href, texto_da_folha()[:600]])
confere("traz SN Paga da Loja 1", PAGA1 in texto_da_folha(), texto_da_folha()[:600])
confere("nao traz SN Paga da Loja 2", folha_aberta() and "aba=pagas" in busca() and PAGA2 not in texto_da_folha(), texto_da_folha()[:600])
chegou = ir_folha(href.replace("loja=", "loja=" + CEN["loja2"], 1))
confere("com ?loja=<loja2> continua sem a paga da loja 2", chegou and CEN["loja2"] in busca() and folha_aberta() and PAGA1 in texto_da_folha() and PAGA2 not in texto_da_folha(), [js("location.search"), texto_da_folha()[:600]])

# --- 4 -----------------------------------------------------------------------------------------
passo("4. As outras folhas nao abriram para o Gestor")
chegou = ir_folha("/emporio/imprimir/relatorio/contas-a-receber")
confere("contas a receber: nao encontrado", chegou and eh_404(), texto_principal(200))

# --- 5 -----------------------------------------------------------------------------------------
passo("5. Dono em Compras")
entrar("dono")
ir("/emporio/compras")
confere_quando("os quatro botoes, na ordem: Notas recebidas, Bipar nota, Lancar nota impressa, Compra sem nota", lambda: botoes_de_compras() == QUATRO, detalhe=botoes_de_compras)
foto("compras-botoes-1300")
tela(390, 844)
ir("/emporio/compras")
esperar(lambda: botoes_de_compras() == QUATRO, 30)
medida = js("(() => { const nomes = " + json.dumps(QUATRO) + "; const els = Array.from(document.querySelectorAll('main a, main button')).filter(e => nomes.includes(e.innerText.trim())); return { largura: 390, doc: document.documentElement.scrollWidth, botoes: els.map(e => { const b = e.getBoundingClientRect(); return [e.innerText.trim(), Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.height), e.scrollWidth <= e.clientWidth + 1]; }) }; })()")
print("   botoes a 390 px: " + str(medida))
confere("a 390 px os quatro botoes cabem na tela, sem cortar e sem rolar para o lado", medida["doc"] <= medida["largura"] and len(medida["botoes"]) == 4 and all(b[1] >= 0 and b[3] <= medida["largura"] and b[5] for b in medida["botoes"]), medida)
foto("compras-botoes-390")
tela(1300)
ir("/emporio/compras")
confere("o painel Compra sem nota abre", abrir_compra_sem_nota(), painel()[:200])
confere("a linha de apoio cita Lancar nota impressa", apoio() == APOIO_COM_NOTAS, apoio())
foto("painel-compra-sem-nota-dono")
ir("/emporio/compras")
clicar("Lançar nota impressa")
confere_quando("o painel Lancar nota impressa abre com Chave de acesso", lambda: titulo_do_painel() == "Lançar nota impressa" and "Chave de acesso" in painel(), detalhe=lambda: painel()[:300])

ir("/emporio")
ATALHO = "Array.from(document.querySelectorAll('main a')).find(a => a.getAttribute('href') === '/emporio/compras?nova=1')"
confere_quando("o Inicio tem o atalho Compra sem nota", lambda: limpo("(" + ATALHO + " || { innerText: '' }).innerText").strip() == "Compra sem nota", detalhe=lambda: texto_principal(500))
js("(() => { const a = " + ATALHO + "; if (a) a.click(); })()")
confere_quando("o atalho do Inicio abre o painel", lambda: js("location.pathname") == "/emporio/compras" and titulo_do_painel() == "Compra sem nota", 90, detalhe=lambda: [js("location.href"), painel()[:200]])

ir("/emporio/financeiro/pagar")
confere_quando("o A pagar do Dono tem o botao Imprimir", lambda: link_imprimir().startswith(FOLHA), detalhe=lambda: texto_principal(300))
chegou = ir_folha(link_imprimir() or FOLHA)
confere("a folha do Dono diz Todas as lojas", chegou and folha_aberta() and "Todas as lojas" in cabecalho_da_folha(), cabecalho_da_folha())
confere("e traz as duas contas", CONTA1 in texto_da_folha() and CONTA2 in texto_da_folha(), texto_da_folha()[:800])

# Controle do 3b: a paga da loja 2 e listavel, entao a ausencia dela na folha do Gestor e recorte.
ir(PAGAS)
confere_quando("o A pagar do Dono, na aba Pagas, tem o botao Imprimir", lambda: "aba=pagas" in link_imprimir(), detalhe=lambda: [link_imprimir(), texto_principal(300)])
chegou = ir_folha(link_imprimir() or (FOLHA + "?loja=&aba=pagas"))
confere("a folha das pagas do Dono traz SN Paga da Loja 2", chegou and "aba=pagas" in busca() and folha_aberta() and PAGA2 in texto_da_folha(), texto_da_folha()[:800])

# --- 6 -----------------------------------------------------------------------------------------
passo("6. O selo na lista de Compras")
ir("/emporio/compras")
esperar(lambda: selo("Cancelada") and selo("Pendente"), 30)
cancelada, pendente = selo("Cancelada"), selo("Pendente")
confere("o selo Cancelada tem contorno", bool(cancelada) and "inset" in cancelada["sombra"], cancelada)
confere("e a mesma altura do selo Pendente", bool(cancelada) and bool(pendente) and abs(cancelada["altura"] - pendente["altura"]) < 0.5, [cancelada, pendente])
foto_do_selo("selo-compras", "Cancelada")

# --- 7 -----------------------------------------------------------------------------------------
if FOTOS:
    passo("7. Fotos do selo cinza")
    for caminho_da_tela, nome in (("/emporio/produtos?arquivados=1", "selo-produtos"), ("/emporio/produtos/segmentos?arquivados=1", "selo-segmentos"), ("/emporio/fornecedores?arquivados=1", "selo-fornecedores")):
        ir(caminho_da_tela)
        esperar(lambda: selo("Arquivado"), 30)
        print("   " + nome + ": " + str(selo("Arquivado")))
        foto_do_selo(nome, "Arquivado")

    entrar("demo")
    CINZAS = "Array.from(document.querySelectorAll('main span.rounded-full')).filter(s => s.classList.contains('bg-superficie-afundada') && s.classList.contains('text-texto-secundario') && s.getBoundingClientRect().width > 0)"
    fotografadas = 0
    for caminho_da_tela in ("/servicos", "/rebanho", "/maquinas", "/contatos", "/mao-de-obra", "/financeiro", "/lavoura", "/alertas", "/manual"):
        if fotografadas >= 2:
            break
        ir(caminho_da_tela)
        achados = js(CINZAS + ".map(s => s.innerText.trim())") or []
        print("   conta de demonstracao, " + caminho_da_tela + ": " + str(len(achados)) + " selo(s) cinza " + str(achados[:5]))
        if achados:
            fotografadas += 1
            foto_do_selo("selo-fora-" + caminho_da_tela.strip("/"), achados[0])
    print("   telas de fora do Emporio com selo cinza fotografadas: " + str(fotografadas))

cdp("Emulation.clearDeviceMetricsOverride")
fim()
