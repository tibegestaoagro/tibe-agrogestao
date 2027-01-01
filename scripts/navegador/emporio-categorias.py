# Validacao viva das categorias de produto (Q700), plano de
# docs/superpowers/plans/2026-12-31-emporio-reuniao-29-12.md (D16 a D18).
# A edicao do produto NAO tem campo de categoria: o que se prova e que o produto com categoria arquivada abre,
# mostra o nome dela e, salvo, continua com ela.
#
# cenario: scripts/_cenario-emporio-categorias.ts
# sessao: dono ct-dono@teste.local
# sessao: gestor ct-gestor@teste.local
# sessao: comchave ct-comchave@teste.local
# sessao: semchave ct-semchave@teste.local
# sessao: caixa ct-caixa@teste.local
# sessao: fiscal ct-fiscal@teste.local
# sessao: adm ct-adm@teste.local
import json
import os
import tempfile

with open(os.path.join(tempfile.gettempdir(), "tibe-categorias", "dados.json"), encoding="utf-8") as f:
    D = json.load(f)

TELA = "/emporio/produtos/categorias"
FRASE = "As categorias valem para a conta inteira: são as mesmas do Estoque da fazenda e da Lista de compra."
VAZIO = "Informe o nome da categoria."
LONGO = "O nome vai até 60 caracteres."
REPETIDA = "Já existe uma categoria com esse nome."
ARQUIVADA = "Já existe uma categoria arquivada com esse nome. Reative a que existe."
ORIGEM = "Esse era o nome de origem da categoria CT Sal da Casa. Escolha outro nome."


def t(expr):
    return (js(expr) or "").replace(chr(160), " ")


def titulo():
    return titulo_da_tela()


def linhas():
    """[nome, quantidade, [rotulos dos botoes], tem o selo Arquivada] de cada linha."""
    return js("Array.from(document.querySelectorAll('main tbody tr')).map(r => [r.children[0].querySelector('span').innerText.trim(), r.children[1].innerText.trim(), Array.from(r.querySelectorAll('button')).map(b => b.innerText.trim()), r.children[0].innerText.includes('Arquivada')])") or []


def linha(nome):
    return next((l for l in linhas() if l[0] == nome), None)


def nomes():
    return [l[0] for l in linhas()]


def clicar_aria(aria):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.getAttribute('aria-label') === " + repr(aria) + "); if (!b) return false; b.click(); return true; })()"))


def painel():
    return t("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()")


def abrir_painel(clique, marca):
    """Clica ate o painel com `marca` aparecer: antes da hidratacao o clique se perde."""
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if not painel_aberto():
            clique()
        if esperar(lambda: marca in painel(), 5):
            time.sleep(0.8)
            return True
    return False


def fechar():
    press_key("Escape")
    return bool(esperar(lambda: not painel_aberto(), 15))


def valor_do_nome():
    return js("(() => { const d = document.querySelector('[role=dialog]'); const i = d && d.querySelector('input'); return i ? i.value : null; })()")


def foco_no_nome():
    return bool(js("(() => { const d = document.querySelector('[role=dialog]'); const i = d && d.querySelector('input'); return !!i && document.activeElement === i; })()"))


def recusa(titulo_do_painel, valor, frase, nome_da_conferencia):
    """Preenche o Nome, envia e exige a frase embaixo do campo, com o foco nele."""
    preencher("Nome", valor)
    js("document.activeElement && document.activeElement.blur()")
    enviar_painel()
    ok = esperar(lambda: erro_do_campo("Nome") == frase and foco_no_nome(), 40)
    confere(nome_da_conferencia, bool(ok) and titulo_do_painel in painel(), [erro_do_campo("Nome"), foco_no_nome()])


def recusa_de_novo(frase, nome_da_conferencia):
    """Envia outra vez sem mexer no valor: o foco tem de voltar ao campo."""
    time.sleep(1.0)
    js("document.activeElement && document.activeElement.blur()")
    sem_foco = not foco_no_nome()
    enviar_painel()
    ok = esperar(lambda: erro_do_campo("Nome") == frase and foco_no_nome(), 40)
    confere(nome_da_conferencia, sem_foco and bool(ok), [sem_foco, erro_do_campo("Nome"), foco_no_nome()])


def opcoes_do_select(rotulo):
    """As opcoes de um Select (Radix) ou de uma busca, no painel aberto."""
    gatilho = _gatilho_do_campo(rotulo)
    if js("(() => { const g = " + gatilho + "; return !!g && g.hasAttribute('data-escolha-com-busca'); })()"):
        if _abrir_busca(gatilho) != "ABERTO":
            return None
        time.sleep(0.5)
        r = _rotulos_da_busca(gatilho)
        js("(" + gatilho + ").click()")
    else:
        if _abrir_select(gatilho) != "ABERTO":
            return None
        r = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())") or []
        press_key("Escape")
    time.sleep(0.8)
    return r


def botao_ou_link(rotulo):
    return bool(js("Array.from(document.querySelectorAll('main a, main button')).some(x => x.innerText.trim() === " + repr(rotulo) + " && x.offsetParent)"))


def texto_da_confirmacao(nome):
    ok = abrir_painel(lambda: clicar_aria("Arquivar " + nome), "Ela some das escolhas.")
    return painel() if ok else ""


def confirmar_arquivo(nome):
    js("(() => { const b = Array.from(document.querySelectorAll('[role=dialog] button')).find(x => x.innerText.trim() === 'Arquivar'); if (b) b.click(); })()")
    return bool(esperar(lambda: not painel_aberto() and nome not in nomes(), 60))


def sem_rolagem_de_lado():
    return js("[document.documentElement.scrollWidth, window.innerWidth]")


def alvos(expr):
    """[texto, largura, altura, esquerda, direita] de cada alvo."""
    return js("Array.from(" + expr + ").filter(e => e.offsetParent).map(e => { const b = e.getBoundingClientRect(); return [e.innerText.trim(), Math.round(b.width), Math.round(b.height), Math.round(b.left), Math.round(b.right)]; })") or []


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

passo("1. Dono: o botao Categorias em Produtos e a tela")
entrar("dono")
ir("/emporio/produtos")
confere("o Dono ve os botoes Segmentos e Categorias em Produtos", botao_ou_link("Segmentos") and botao_ou_link("Categorias"), texto_principal(200))
js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Categorias'); if (a) a.click(); })()")
confere_quando("o botao Categorias leva a tela, com o titulo Categorias", lambda: js("location.pathname") == TELA and titulo() == "Categorias", 90, titulo)
caminho_txt = t("(() => { const n = document.querySelector('main nav[aria-label=\"Caminho\"]'); return n ? n.innerText : ''; })()")
confere("o caminho mostra Produtos", "Produtos" in caminho_txt, caminho_txt)
confere("a frase de que as categorias valem para a conta inteira", tem_com_ajuda(FRASE))
confere("a lista traz CT Uma com 1 produto", (linha("CT Uma") or [None, None])[1] == "1 produto", linha("CT Uma"))
confere("CT Varias com 3 produtos (o arquivado nao conta)", (linha("CT Várias") or [None, None])[1] == "3 produtos", linha("CT Várias"))
confere("a arquivada nao aparece sem Mostrar arquivadas", linha("CT Antiga") is None, nomes())
confere("as categorias iniciais nasceram (Ração na lista)", linha("Ração") is not None, nomes()[:10])

passo("2. Recusas ao criar: embaixo do campo, com foco")
confere("abre Nova categoria", abrir_painel(lambda: clicar("Nova categoria"), "Nova categoria"))
recusa("Nova categoria", "", VAZIO, "criar vazio: 'Informe o nome da categoria.' no campo, com foco")
recusa_de_novo(VAZIO, "criar vazio, segunda vez seguida: o foco volta ao campo")
recusa("Nova categoria", "x" * 61, LONGO, "criar com 61 caracteres: 'O nome vai até 60 caracteres.'")
recusa("Nova categoria", "sal MINERAL", REPETIDA, "criar repetido (outra maiuscula): 'Já existe uma categoria com esse nome.'")
recusa_de_novo(REPETIDA, "criar repetido, segunda vez seguida: o foco volta ao campo")
recusa("Nova categoria", "ct antiga", ARQUIVADA, "criar com nome de arquivada: a frase que manda reativar")
preencher("Nome", "CT Nova")
enviar_painel()
confere_quando("criar CT Nova: o painel fecha e a linha aparece com 0 produtos", lambda: not painel_aberto() and (linha("CT Nova") or [None, None])[1] == "0 produtos", 60, lambda: [painel()[:200], linha("CT Nova")])

passo("3. Renomear em duas linhas seguidas mostra o nome certo em cada")
confere("abre Renomear de CT Uma", abrir_painel(lambda: clicar_aria("Renomear CT Uma"), "Renomear categoria"))
confere("o campo traz CT Uma", valor_do_nome() == "CT Uma", valor_do_nome())
confere("fecha", fechar())
confere("abre Renomear de CT Várias", abrir_painel(lambda: clicar_aria("Renomear CT Várias"), "Renomear categoria"))
confere("o campo traz CT Várias, sem sobra da anterior", valor_do_nome() == "CT Várias", valor_do_nome())
confere("fecha", fechar())

passo("4. Renomear uma categoria inicial")
confere("abre Renomear de Sal mineral", abrir_painel(lambda: clicar_aria("Renomear Sal mineral"), "Renomear categoria"))
preencher("Nome", "CT Sal da Casa")
enviar_painel()
confere_quando("renomeada: CT Sal da Casa na lista, Sal mineral fora", lambda: not painel_aberto() and linha("CT Sal da Casa") is not None and linha("Sal mineral") is None, 60, nomes)
confere("a renomeada segue com os 2 produtos dela", (linha("CT Sal da Casa") or [None, None])[1] == "2 produtos", linha("CT Sal da Casa"))

passo("5. Recusas ao renomear (e o nome de origem ao criar)")
confere("abre Renomear de CT Nova", abrir_painel(lambda: clicar_aria("Renomear CT Nova"), "Renomear categoria"))
recusa("Renomear categoria", "", VAZIO, "renomear para vazio: a frase no campo, com foco")
recusa_de_novo(VAZIO, "renomear para vazio, segunda vez seguida: o foco volta")
recusa("Renomear categoria", "x" * 61, LONGO, "renomear com 61 caracteres: a frase no campo")
recusa("Renomear categoria", "ct uma", REPETIDA, "renomear para nome repetido: a frase no campo")
recusa("Renomear categoria", "CT Antiga", ARQUIVADA, "renomear para nome de arquivada: a frase no campo")
recusa("Renomear categoria", "Sal mineral", ORIGEM, "renomear para nome de origem: diz de qual categoria era")
recusa_de_novo(ORIGEM, "nome de origem, segunda vez seguida: o foco volta")
confere("fecha", fechar())
confere("abre Nova categoria", abrir_painel(lambda: clicar("Nova categoria"), "Nova categoria"))
recusa("Nova categoria", "sal mineral", ORIGEM, "criar com o nome de origem: a mesma frase")
confere("fecha", fechar())
confere("abre Renomear de CT Nova", abrir_painel(lambda: clicar_aria("Renomear CT Nova"), "Renomear categoria"))
preencher("Nome", "CT Renomeada")
enviar_painel()
confere_quando("renomeacao valida grava: CT Renomeada na lista", lambda: not painel_aberto() and linha("CT Renomeada") is not None and linha("CT Nova") is None, 60, nomes)

passo("6. O nome antigo nao volta: Produtos, Estoque e Lista de compra")
ir("/emporio/produtos")
confere("abre Novo produto", abrir_painel(lambda: clicar("Novo produto"), "Unidade-base"))
ops = opcoes_do_select("Categoria") or []
confere("Novo produto (Empório): oferece CT Sal da Casa e nao Sal mineral", "CT Sal da Casa" in ops and "Sal mineral" not in ops, ops[:40])
ir("/estoque")
confere("Estoque mostra o produto na categoria renomeada", "CT Sal da Casa" in t("document.querySelector('main').innerText"), texto_principal(400))
confere("abre Cadastrar produto no Estoque", abrir_painel(lambda: clicar("Cadastrar produto"), "Categoria"))
ops = opcoes_do_select("Categoria") or []
confere("Estoque: a escolha tem CT Sal da Casa e nao Sal mineral", "CT Sal da Casa" in ops and "Sal mineral" not in ops, ops)
ir("/lista-de-compra")
confere("abre Anotar item na Lista de compra", abrir_painel(lambda: clicar("Anotar item"), "O que comprar"))
ops = opcoes_do_select("Categoria") or []
confere("Lista de compra: a escolha tem CT Sal da Casa e nao Sal mineral", "CT Sal da Casa" in ops and "Sal mineral" not in ops, ops)
r = api("GET", "/api/v1/emporio/product-categories?incluir_arquivadas=1")
todas = [c["name"] for c in (r["body"] or {}).get("data", [])]
confere("depois das tres telas, Sal mineral nao nasceu de novo no banco", "CT Sal da Casa" in todas and "Sal mineral" not in todas, todas)

passo("7. A categoria de maquinas renomeia e nao arquiva")
ir(TELA)
m = linha("Máquinas usadas")
confere("Máquinas usadas tem Renomear e nao tem Arquivar", bool(m) and m[2] == ["Renomear"], m)
confere("abre Renomear de Máquinas usadas", abrir_painel(lambda: clicar_aria("Renomear Máquinas usadas"), "Renomear categoria"))
preencher("Nome", "CT Tratores")
enviar_painel()
confere_quando("renomeada, continua sem Arquivar", lambda: not painel_aberto() and (linha("CT Tratores") or [0, 0, None])[2] == ["Renomear"], 60, lambda: linha("CT Tratores"))

passo("8. Arquivar (as tres frases), mostrar arquivadas e reativar")
txt = texto_da_confirmacao("CT Renomeada")
confere("zero produtos: 'Ela some das escolhas. Nenhum produto a usa.'", "Arquivar CT Renomeada?" in txt and "Ela some das escolhas. Nenhum produto a usa." in txt, txt)
confere("confirma e a linha some", confirmar_arquivo("CT Renomeada"), nomes())
txt = texto_da_confirmacao("CT Uma")
confere("um produto: 'O produto que a usa continua com ela.'", "Ela some das escolhas. O produto que a usa continua com ela." in txt, txt)
confere("confirma e a linha some", confirmar_arquivo("CT Uma"), nomes())
txt = texto_da_confirmacao("CT Várias")
confere("varios: 'Os 3 produtos que a usam continuam com ela.'", "Ela some das escolhas. Os 3 produtos que a usam continuam com ela." in txt, txt)
confere("confirma e a linha some", confirmar_arquivo("CT Várias"), nomes())
js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Mostrar arquivadas'); if (a) a.click(); })()")
confere_quando("Mostrar arquivadas traz as quatro com o selo Arquivada", lambda: all((linha(n) or [0, 0, 0, False])[3] for n in ("CT Renomeada", "CT Uma", "CT Várias", "CT Antiga")), 90, linhas)
confere("a arquivada oferece Reativar, e nao Arquivar", (linha("CT Renomeada") or [0, 0, []])[2] == ["Renomear", "Reativar"], linha("CT Renomeada"))
confere("clica Reativar", clicar_aria("Reativar CT Renomeada"))
confere_quando("reativada: sem o selo e com Arquivar de novo", lambda: (linha("CT Renomeada") or [0, 0, [], True])[3] is False and "Arquivar" in linha("CT Renomeada")[2], 60, lambda: linha("CT Renomeada"))

passo("9. Produto com categoria arquivada abre, mostra a categoria e salvar nao a muda")


def categoria_do_produto():
    lista = api("GET", "/api/v1/emporio/products?q=CT%20Produto")["body"]["data"]
    return next(((p["category_id"], p["category_name"]) for p in lista if p["name"] == "CT Produto Único"), None)


ficha = "/emporio/produtos/" + D["produtoDaUma"]
confere("a ficha abre", ir(ficha) == ficha and not eh_404(), texto_principal(200))
confere("a ficha mostra o nome da categoria arquivada", "CT Uma, vendido por" in t("document.querySelector('main').innerText"), texto_principal(200))
abrir_dados = lambda: js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Dados comerciais'); const b = h && Array.from(h.parentElement.querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); if (b) b.click(); })()")
confere("abre Dados comerciais", abrir_painel(abrir_dados, "Fabricante"))
preencher("Marca", "CT Marca Nova")
enviar_painel()
confere_quando("salva: o painel fecha e a ficha mostra a marca nova", lambda: not painel_aberto() and "CT Marca Nova" in t("document.querySelector('main').innerText"), 60, lambda: painel()[:300])
confere("depois de salvar, a categoria e a mesma (CT Uma)", categoria_do_produto() == (D["uma"], "CT Uma"), categoria_do_produto())
ir("/emporio/produtos")
confere("abre Novo produto", abrir_painel(lambda: clicar("Novo produto"), "Unidade-base"))
ops = opcoes_do_select("Categoria") or []
confere("Novo produto nao oferece a arquivada", "CT Sal da Casa" in ops and "CT Uma" not in ops, ops[:40])

passo("10. O link do Historico abre a tela")
ir("/emporio/historico")
href = js("(() => { const l = Array.from(document.querySelectorAll('main li')).find(x => x.innerText.includes('Renomeou a categoria')); const a = l && l.querySelector('a'); if (!a) return null; window.__link = a; return a.getAttribute('href'); })()")
confere("a linha 'Renomeou a categoria' tem o link para a tela", href == TELA, href)
js("window.__link && window.__link.click()")
confere_quando("o link abre Categorias", lambda: js("location.pathname") == TELA and titulo() == "Categorias", 90, titulo)


passo("11. Quem ve o botao e quem abre a tela")
for quem, rotulo, segmentos, categorias in (
    ("gestor", "Gestor", True, True),
    ("comchave", "Vendedor com a chave", False, True),
    ("semchave", "Vendedor sem a chave", False, False),
    ("fiscal", "Fiscal", None, True),
    ("adm", "Administrativo", None, True),
):
    entrar(quem)
    ir("/emporio/produtos")
    onde = js("location.pathname")
    viu_seg, viu_cat = botao_ou_link("Segmentos"), botao_ou_link("Categorias")
    ok = onde == "/emporio/produtos" and viu_cat == categorias and (segmentos is None or viu_seg == segmentos)
    confere(rotulo + ": em Produtos, Categorias " + ("aparece" if categorias else "nao aparece") + ("" if segmentos is None else ", Segmentos " + ("aparece" if segmentos else "nao aparece")), ok, [onde, viu_seg, viu_cat])
    ir(TELA)
    if categorias:
        confere(rotulo + ": abre a tela de Categorias", titulo() == "Categorias" and not eh_404(), texto_principal(200))
    else:
        confere(rotulo + ": a URL direta da nao encontrado", eh_404(), [js("location.pathname"), texto_principal(200)])
entrar("caixa")
ir("/emporio")
ir(TELA)
confere("Caixa: a URL direta da nao encontrado", eh_404(), [js("location.pathname"), texto_principal(200)])

passo("12. 360 px: cabecalho de Produtos e botoes da tabela")
entrar("dono")
cdp("Emulation.setDeviceMetricsOverride", width=360, height=800, deviceScaleFactor=1, mobile=True)
ir("/emporio/produtos")
m = sem_rolagem_de_lado()
confere("360 px, Produtos: a pagina nao rola de lado", m[0] <= 360, m)
cab = alvos("(() => { const s = Array.from(document.querySelectorAll('main a, main button')).filter(e => ['Segmentos','Categorias','Novo produto','Usar produto da fazenda'].includes(e.innerText.trim())); return s; })()")
print("   alvos do cabecalho de Produtos [texto, larg, alt, esq, dir]:", cab)
confere("360 px: os botoes do cabecalho de Produtos cabem na tela", len(cab) >= 3 and all(a[3] >= 0 and a[4] <= 360 for a in cab), cab)
confere("360 px: os botoes do cabecalho tem ao menos 44 px de altura", all(a[2] >= 44 for a in cab), cab)
capture_screenshot(os.path.join(tempfile.gettempdir(), "tibe-categorias", "produtos-360.png"))
ir(TELA)
m = sem_rolagem_de_lado()
confere("360 px, Categorias: a pagina nao rola de lado", m[0] <= 360, m)
tab = alvos("document.querySelectorAll('main tbody tr:first-child button, main h1, main a')")
botoes_da_tabela = alvos("document.querySelectorAll('main tbody tr button')")[:4]
print("   alvos da tabela [texto, larg, alt, esq, dir]:", botoes_da_tabela)
print("   rolagem da tabela [conteudo, visivel]:", js("(() => { const e = document.querySelector('main table').parentElement; return [e.scrollWidth, e.clientWidth]; })()"))
capture_screenshot(os.path.join(tempfile.gettempdir(), "tibe-categorias", "categorias-360.png"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

fim()
