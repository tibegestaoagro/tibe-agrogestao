# Validacao viva do produto por loja (Q638 a Q648), spec
# docs/superpowers/specs/2026-12-29-emporio-produto-por-loja-design.md, secao 8:
#
#   1. produto novo "So estas" + Matriz: a ficha mostra so a Matriz
#   2. ficha: voltar a todas; tirar a loja com saldo e recusado, com a quantidade
#   3. lista: filtro por loja, coluna Lojas, lote de 25, lote com recusado
#   4. tela Estoque: restrito some; com saldo volta, marcado
#   5. Vender: busca, leitor de codigo, avisos; orcamento salvo mantem o item
#   6. etiquetas
#   7. Gestor so da Matriz
#   8. 390 px: lista com a barra e o painel "Definir lojas"
#   9. tirar duas lojas com saldo: uma frase por linha
#  10. troca numa venda da Matriz
#  11. Vender: trocar de loja com itens no carrinho
#  12. produto restrito a uma loja arquivada
#  13. Precisa repor, Inicio e Meu Dia
#  14. etiquetas e Estoque de uma loja em que nada vale
#
# cenario: scripts/_cenario-emporio-produto-por-loja.ts
# sessao: dono pl-dono@teste.local
# sessao: gestor pl-gestor@teste.local
# sessao: deposito pl-deposito@teste.local
import base64
import json
import os
import tempfile

NBSP = chr(160)
FOTOS = os.environ.get("TIBE_FOTOS", "")
with open(os.path.join(tempfile.gettempdir(), "tibe-pl", "dados.json"), encoding="utf-8") as f:
    D = json.load(f)
M, F, DEP = D["matriz"], D["filial"], D["deposito"]

_PAINEL = "document.querySelector('[role=dialog]')"
SEM_LOJA_MARCADA = "Marque pelo menos uma loja, ou escolha Todas as lojas."
SO_QUEM_VE_TUDO = "Só quem enxerga todas as lojas muda as lojas de um produto."
FORA = "Fora das lojas do produto"
NAO_E_DAS_SUAS = "Este produto não é das lojas que você acessa."
LANCAR = "Para lançar estoque em outra loja, inclua a loja em Lojas deste produto."
RECUSADOS = "Ficaram como estavam, porque ainda têm estoque na loja que saiu:"


def t(expr):
    return (js(expr) or "").replace(NBSP, " ")


def pagina():
    return t("(document.querySelector('main') || document.body).innerText")


def corpo():
    return t("document.body.innerText")


def painel():
    return t("(() => { const d = " + _PAINEL + "; return d ? d.innerText : ''; })()")


def secao(titulo):
    """O texto da <section> cujo h2 e `titulo`."""
    return t("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === " + repr(titulo) + "); return h ? h.closest('section').innerText : 'SEM SECAO'; })()")


def lojas_no_texto(texto):
    return [n for n in ("PL Matriz", "PL Filial", "PL Deposito") if n in texto]


def linha_das_lojas():
    return t("(() => { const d = Array.from(document.querySelectorAll('main dt')).find(x => x.innerText.trim() === 'Lojas deste produto'); return d ? d.parentElement.innerText : 'SEM LINHA'; })()").replace("\n", " | ")


def linha(nome):
    """A linha da tabela com o produto de nome `nome`, como lista de celulas."""
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(nome) + ")); return tr ? Array.from(tr.children).map(c => c.innerText.trim()) : null; })()")


def coluna_lojas(nome):
    celulas = linha(nome)
    return celulas[-1] if celulas else None


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.2)


def _tirar(nome):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        dados = cdp("Page.captureScreenshot", format="png")["data"]
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(dados))


def fotos(nome, alvo=None):
    """Foto no computador e a 390 px (sem rolagem horizontal da pagina). `alvo` e a expressao JS a centrar."""
    # O convite de instalar o app cobre o rodape das fotos num perfil novo.
    clicar("Agora não")
    rolar = "(() => { const e = " + str(alvo) + "; if (e) e.scrollIntoView({ block: 'center' }); })()"
    if alvo:
        js(rolar)
        time.sleep(0.6)
    _tirar(nome)
    largura(390, 844)
    if alvo:
        js(rolar)
        time.sleep(0.6)
    medidas = js("[document.documentElement.scrollWidth, document.body.scrollWidth, window.innerWidth, (document.querySelector('main') || document.body).scrollWidth - (document.querySelector('main') || document.body).clientWidth]")
    confere(nome + " a 390 px: a pagina nao rola de lado", medidas[0] <= 390 and medidas[1] <= 390 and medidas[2] <= 390 and medidas[3] <= 1, medidas)
    _tirar(nome + "-390")
    largura(1280)


def alvo_texto(seletor, trecho):
    return "Array.from(document.querySelectorAll(" + repr(seletor) + ")).find(x => x.innerText.includes(" + repr(trecho) + "))"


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
    return bool(esperar(lambda: not painel_aberto(), 15))


def escolher_radio(rotulo):
    return js("(() => { const l = Array.from(" + _PAINEL + ".querySelectorAll('label')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!l) return 'SEM ROTULO'; const i = l.querySelector('input'); if (!i.checked) i.click(); return i.checked; })()")


def marcar_loja(nome, marcado=True):
    return js("(() => { const l = Array.from(" + _PAINEL + ".querySelectorAll('[role=group] label')).find(x => x.innerText.trim() === " + repr(nome) + "); if (!l) return 'SEM ROTULO'; const i = l.querySelector('input'); if (i.checked !== " + ("true" if marcado else "false") + ") i.click(); return i.checked; })()")


def estado_do_campo():
    """(opcao marcada, lojas marcadas) do campo Lojas deste produto no painel."""
    return js("(() => { const g = " + _PAINEL + ".querySelector('[role=group]'); if (!g) return null; const r = Array.from(g.querySelectorAll('input[type=radio]')).find(i => i.checked); return [r ? r.parentElement.innerText.trim() : '', Array.from(g.querySelectorAll('input[type=checkbox]')).filter(i => i.checked).map(i => i.parentElement.innerText.trim())]; })()")


def abrir_lojas_da_ficha():
    return abrir_painel(lambda: js("(() => { const b = document.querySelector('button[aria-label=\"Editar lojas deste produto\"]'); if (b) b.click(); })()"), "Só estas")


def abrir_lote():
    return abrir_painel(lambda: clicar("Definir lojas"), "Só estas")


def marcar_produto(nome, marcado=True):
    return js("(() => { const i = document.querySelector('main input[type=checkbox][aria-label=\\'Marcar " + nome + "\\']'); if (!i) return 'SEM CAIXA'; if (i.checked !== " + ("true" if marcado else "false") + ") i.click(); return i.checked; })()")


def marcados():
    """O texto 'N marcado(s)' da barra visivel, ou '' sem barra."""
    return t("(() => { const p = Array.from(document.querySelectorAll('main p[aria-live]')).find(x => /marcado/.test(x.textContent) && x.offsetParent); return p ? p.innerText.trim() : ''; })()")


def buscar_na_lista(q, loja=""):
    """Usa o formulario de verdade: preenche, escolhe a loja e aperta Buscar."""
    js("(() => { const i = document.getElementById('busca-q'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, " + repr(q) + "); const s = document.getElementById('busca-loja'); s.value = " + repr(loja) + "; window.__tibe_ir = 1; setTimeout(() => i.form.requestSubmit(), 50); })()")
    esperar(lambda: js("!window.__tibe_ir && document.readyState === 'complete' && !!document.querySelector('main')"), 120)
    time.sleep(3)


def lojas_api(pid):
    r = api("GET", "/api/v1/emporio/products/" + pid)
    d = (r.get("body") or {}).get("data") or {}
    return None if d.get("all_stores") else sorted(s["name"] for s in d.get("stores", []))


def busca_venda(texto):
    js("(() => { const i = document.querySelector('input[aria-label=\"Buscar produto\"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, " + repr(texto) + "); i.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)


def enter_na_busca():
    js("document.querySelector('input[aria-label=\"Buscar produto\"]').focus()")
    press_key("Enter")
    time.sleep(1.2)


def no_carrinho(nome):
    return bool(js("!!document.querySelector('button[aria-label=\\'Remover " + nome + "\\']')"))


BUSCA = "document.querySelector('input[aria-label=\"Buscar produto\"]')"


def cartoes_de_estoque():
    """{nome da loja: texto do cartao} em Estoque por loja. O nome e o primeiro no de texto do h3."""
    return js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Estoque por loja'); if (!h) return {}; return Object.fromEntries(Array.from(h.closest('section').querySelectorAll('h3')).map(n => [n.childNodes[0].textContent.trim(), n.parentElement.parentElement.innerText])); })()") or {}


def confere_coluna_do_gestor():
    # Q645: ate duas lojas, os nomes; a lista de lojas do produto nao depende de quem le.
    v = coluna_lojas("PL Aviso So Filial")
    confere("Gestor: a coluna do restrito a Filial diz exatamente 'PL Filial'", v == "PL Filial", v)


def confere_marca_por_cartao():
    c = cartoes_de_estoque()
    confere("ficha: cartoes da Matriz e da Filial", sorted(c) == ["PL Filial", "PL Matriz"], list(c))
    confere("ficha: o cartao da Filial tem a marca", FORA in c.get("PL Filial", ""), c.get("PL Filial"))
    confere("ficha: o cartao da Matriz NAO tem a marca", "PL Matriz" in c and FORA not in c["PL Matriz"], c.get("PL Matriz"))


def confere_sem_repor():
    l = linha("PL Racao So Matriz")
    confere("com minimo 10 e saldo 3, fora da lista nao pede 'repor'", bool(l) and l[1] == "3 un" and l[5] == "10" and "repor" not in l[0], l)


def confere_gestor_sem_frase_de_lancar():
    cartoes = cartoes_de_estoque()
    confere("Gestor nao le a frase de lancar estoque em outra loja", bool(cartoes) and LANCAR not in pagina(), secao("Estoque por loja")[-200:])

entrar("dono")
largura(1280)

# --- 1 ---------------------------------------------------------------------------------
passo("1. Produto novo com 'So estas' e a Matriz")
ir("/emporio/produtos")
confere("abre Novo produto", abrir_painel(lambda: clicar("Novo produto"), "Unidade-base"), painel()[:200])
preencher("Nome", "PL Novo pela Tela")
r = escolher("Categoria", "PL Insumos")
confere("escolhe a categoria", r is True, r)
r = escolher("Unidade-base", "Unidade")
confere("escolhe a unidade", r is True, r)
confere("o campo de lojas nasce em Todas as lojas", estado_do_campo() == ["Todas as lojas", []], estado_do_campo())
confere("marca So estas", escolher_radio("Só estas") is True)
time.sleep(0.5)
confere("marca a Matriz", marcar_loja("PL Matriz") is True)
fotos("01-produto-novo-com-lojas", _PAINEL + ".querySelector('[role=group]')")
enviar_painel()
confere("o produto e criado e a ficha abre", bool(esperar(lambda: not painel_aberto() and (js("location.pathname") or "").startswith("/emporio/produtos/") and titulo_da_tela() == "PL Novo pela Tela", 120)), [js("location.pathname"), painel()[-300:]])
NOVO = (js("location.pathname") or "").split("/")[-1]
r = api("POST", "/api/v1/emporio/products/" + NOVO + "/presentations", {"name": "Unidade", "base_qty": 1, "is_sealed_package": False})
confere("apresentacao do produto novo pela API", r["status"] == 201, r)
ir("/emporio/produtos/" + NOVO)
confere("a linha mostra PL Matriz", linha_das_lojas().startswith("Lojas deste produto | PL Matriz") and lojas_no_texto(linha_das_lojas()) == ["PL Matriz"], linha_das_lojas())
confere("Estoque por loja: so a Matriz", lojas_no_texto(secao("Estoque por loja")) == ["PL Matriz"], secao("Estoque por loja")[:400])
confere("Preco por loja: so a Matriz", lojas_no_texto(secao("Preço por loja")) == ["PL Matriz"], secao("Preço por loja")[:400])
confere("frase de lancar estoque em outra loja", LANCAR in secao("Estoque por loja"), secao("Estoque por loja")[-200:])
fotos("02-ficha-so-matriz", alvo_texto("main dt", "Lojas deste produto"))

# --- 2 ---------------------------------------------------------------------------------
passo("2. Ficha: voltar a todas; tirar a loja com saldo e recusado")
confere("abre o painel das lojas", abrir_lojas_da_ficha(), painel()[:200])
confere("o painel abre com o estado do produto", estado_do_campo() == ["Só estas", ["PL Matriz"]], estado_do_campo())
fotos("03-ficha-painel-das-lojas")
confere("escolhe Todas as lojas", escolher_radio("Todas as lojas") is True)
enviar_painel()
confere("salva e avisa '1 produto atualizado.'", bool(esperar(lambda: "1 produto atualizado." in corpo(), 90)), painel()[-200:])
confere("as tres lojas em Estoque e Preco", bool(esperar(lambda: len(lojas_no_texto(secao("Estoque por loja"))) == 3 and len(lojas_no_texto(secao("Preço por loja"))) == 3, 40)), [lojas_no_texto(secao("Estoque por loja")), lojas_no_texto(secao("Preço por loja"))])
confere("a linha diz Todas as lojas e a frase de lancar some", "Todas as lojas" in linha_das_lojas() and LANCAR not in pagina(), linha_das_lojas())

ir("/emporio/produtos/" + D["comSaldo"])
confere("abre o painel do produto com saldo", abrir_lojas_da_ficha(), painel()[:200])
escolher_radio("Só estas")
time.sleep(0.5)
marcar_loja("PL Matriz")
marcar_loja("PL Deposito")
enviar_painel()
FRASE = "A loja PL Filial ainda tem 7 un de PL Com Saldo na Filial. Transfira ou ajuste o estoque antes de tirar a loja."
esperar(lambda: erro_do_campo("Lojas deste produto") != "", 90)
erro = erro_do_campo("Lojas deste produto").replace(NBSP, " ")
confere("a recusa com a quantidade, embaixo do campo", FRASE in erro and painel_aberto(), erro or painel()[-300:])
fotos("04-ficha-recusa-com-saldo", _PAINEL + ".querySelector('[role=group]')")
fechar()
ir("/emporio/produtos/" + D["comSaldo"])
confere("a lista de lojas nao mudou", "Todas as lojas" in linha_das_lojas() and lojas_api(D["comSaldo"]) is None, [linha_das_lojas(), lojas_api(D["comSaldo"])])

# --- 3 ---------------------------------------------------------------------------------
passo("3. Lista de Produtos: filtro, coluna Lojas e lote")
ir("/emporio/produtos")
buscar_na_lista("", F)
confere("o filtro pela Filial vai para a URL", ("loja=" + F) in (js("location.search") or ""), js("location.search"))
confere("filtro Filial: o restrito a Filial aparece, com o nome na coluna", coluna_lojas("PL Aviso So Filial") == "PL Filial", linha("PL Aviso So Filial"))
confere("coluna 'Todas'", coluna_lojas("PL Balde Todas") == "Todas", linha("PL Balde Todas"))
confere("coluna com dois nomes", sorted((coluna_lojas("PL Duas Lojas") or "").split(", ")) == ["PL Filial", "PL Matriz"], linha("PL Duas Lojas"))
fotos("05-lista-filtro-filial")
ir("/emporio/produtos?loja=" + F + "&por_pagina=100")
nomes = pagina()
confere("filtro Filial: o restrito a Matriz nao aparece", "PL Racao So Matriz" not in nomes and "PL Aviso So Filial" in nomes, "")
confere("coluna com tres lojas marcadas: '3 lojas'", coluna_lojas("PL Tres Lojas") == "3 lojas", linha("PL Tres Lojas"))


def trocar_por_pagina(n):
    """Toca no seletor "Por página" visivel e escolhe `n`."""
    r = _abrir_select("Array.from(document.querySelectorAll('main button[aria-label=\"Por página\"]')).find(b => b.offsetParent)")
    if r != "ABERTO":
        return r
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === " + repr(str(n) + " por página") + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    return True


# C45: a loja escolhida no formulario, sem tocar em "Buscar", vai junto com o "por pagina".
ir("/emporio/produtos")
js("document.getElementById('busca-loja').value = " + repr(F))
confere("C45: antes de trocar, o endereco nao tem loja", "loja=" not in (js("location.search") or ""), js("location.search"))
r = trocar_por_pagina(40)
confere("C45: escolhe 40 por pagina", r is True, r)
esperar(lambda: "por_pagina=40" in (js("location.search") or ""), 60)
time.sleep(1.5)
confere("C45: o endereco sai com por_pagina=40", "por_pagina=40" in (js("location.search") or ""), js("location.search"))
confere("C45: e com a loja escolhida sem Buscar", ("loja=" + F) in (js("location.search") or ""), js("location.search"))
# Controle: em Estoque o seletor fica fora de formulario e continua mudando o endereco.
ir("/emporio/estoque?aba=tudo")
r = trocar_por_pagina(80)
esperar(lambda: "por_pagina=80" in (js("location.search") or ""), 60)
confere("controle: em Estoque o 'por pagina' muda o endereco e mantem a aba", r is True and "por_pagina=80" in (js("location.search") or "") and "aba=tudo" in (js("location.search") or ""), [r, js("location.search")])

ir("/emporio/produtos")
buscar_na_lista("PL Lote")
confere("o filtro dos lotes tem duas paginas", "PL Lote 20" in pagina() and "PL Lote 21" not in pagina(), pagina()[-200:])
confere("sem nada marcado, sem barra", marcados() == "", marcados())
js("document.querySelector('main input[aria-label=\"Marcar os produtos desta página\"]').click()")
time.sleep(0.8)
confere("marcar a pagina: '20 marcados'", marcados() == "20 marcados", marcados())
confere("'Marcar os 25 do filtro'", clicar("Marcar os 25 do filtro"))
time.sleep(0.8)
confere("'25 marcados'", marcados() == "25 marcados", marcados())
fotos("06-lista-com-a-barra")
confere("abre Definir lojas", abrir_lote(), painel()[:200])
confere("o painel do lote abre em 'So estas' sem loja marcada", estado_do_campo() == ["Só estas", []], estado_do_campo())
js("window.__chamadas = []; const _f = window.fetch; window.fetch = (...a) => { window.__chamadas.push(String(a[0])); return _f(...a); };")
enviar_painel()
esperar(lambda: erro_do_campo("Lojas deste produto") != "", 15)
erro = erro_do_campo("Lojas deste produto").replace(NBSP, " ")
time.sleep(1.5)
chamadas = js("window.__chamadas.filter(u => u.includes('/products/stores'))")
confere("salvar sem loja recusa com a frase", SEM_LOJA_MARCADA in erro, erro or painel()[-200:])
confere("salvar sem loja nao chama a rota", chamadas == [], chamadas)
fotos("07-lote-sem-loja", _PAINEL + ".querySelector('[role=group]')")
marcar_loja("PL Matriz")
enviar_painel()
confere("'25 produtos atualizados.'", bool(esperar(lambda: "25 produtos atualizados." in corpo(), 180)), painel()[-300:] or corpo()[-300:])
confere("a chamada da rota foi contada (o contador funciona)", len(js("window.__chamadas.filter(u => u.includes('/products/stores'))")) == 1, js("window.__chamadas"))
confere("o painel fecha, a barra some e a coluna diz PL Matriz", bool(esperar(lambda: not painel_aberto() and marcados() == "" and coluna_lojas("PL Lote 01") == "PL Matriz", 60)), [marcados(), linha("PL Lote 01")])

ir("/emporio/produtos")
confere("marca so o produto com saldo", marcar_produto("PL Com Saldo na Filial") is True)
time.sleep(0.5)
confere("'1 marcado'", marcados() == "1 marcado", marcados())
confere("abre Definir lojas com um so marcado", abrir_lote(), painel()[:200])
confere("com um so marcado o painel e o do lote", "Definir lojas" in painel(), painel()[:120])
escolher_radio("Só estas")
marcar_loja("PL Matriz")
enviar_painel()
confere("um so recusado: a lista no painel, nao a frase do campo", bool(esperar(lambda: RECUSADOS in painel() and "PL Com Saldo na Filial: 7 un em PL Filial" in painel(), 90)) and erro_do_campo("Lojas deste produto") == "", painel())
confere("sem nada atualizado, sem frase de atualizados", "atualizado" not in painel(), painel())
fechar()
confere("continua marcado", marcados() == "1 marcado", marcados())
marcar_produto("PL Balde Todas")
marcar_produto("PL Lote 01")
time.sleep(0.5)
confere("'3 marcados'", marcados() == "3 marcados", marcados())
confere("abre Definir lojas do lote misto", abrir_lote(), painel()[:200])
marcar_loja("PL Matriz")
enviar_painel()
confere("lote misto: '1 produto atualizado.' (o que ja estava nao conta) e o recusado", bool(esperar(lambda: "1 produto atualizado." in painel() and RECUSADOS in painel() and "PL Com Saldo na Filial: 7 un em PL Filial" in painel(), 90)), painel())
confere("o outro foi atualizado, o recusado ficou como estava", lojas_api(D["todas"]) == ["PL Matriz"] and lojas_api(D["comSaldo"]) is None, [lojas_api(D["todas"]), lojas_api(D["comSaldo"])])
confere("C11 lote misto: as tres contas, com '1 produto já estava assim.'", "1 produto atualizado." in painel() and "1 produto já estava assim." in painel() and "PL Com Saldo na Filial: 7 un em PL Filial" in painel(), painel())
fotos("08-lote-com-recusado", _PAINEL + ".querySelector('[role=alert]')")
fechar()

# C11 sem recusa: um muda (Tres Lojas) e um ja estava so na Matriz; as duas contas saem no aviso.
ir("/emporio/produtos?por_pagina=100")
marcar_produto("PL Balde Todas")
marcar_produto("PL Tres Lojas")
time.sleep(0.5)
confere("'2 marcados' para o lote sem recusa", marcados() == "2 marcados", marcados())
confere("abre Definir lojas do lote sem recusa", abrir_lote(), painel()[:200])
marcar_loja("PL Matriz")
enviar_painel()
confere_quando("o painel fecha e avisa o atualizado", lambda: not painel_aberto() and "1 produto atualizado." in corpo(), 90, lambda: painel()[-300:] or corpo()[-300:])
confere("C11 aviso: '1 produto atualizado. 1 produto já estava assim.'", "1 produto atualizado. 1 produto já estava assim." in corpo(), corpo()[-300:])

# --- 4 ---------------------------------------------------------------------------------
passo("4. Tela Estoque da Filial")
ESTOQUE_F = "/emporio/estoque?aba=tudo&loja=" + F + "&por_pagina=100"
ir(ESTOQUE_F)
titulos = js("Array.from(document.querySelectorAll('main h2')).map(h => h.innerText.trim())")
confere("o titulo da secao e o da loja: PL Filial", titulos == ["PL Filial"], titulos)
confere("o restrito a Matriz nao aparece", linha("PL Racao So Matriz") is None, linha("PL Racao So Matriz"))
fotos("09-estoque-filial-antes")
r = api("POST", "/api/v1/emporio/stock/implantation", {"establishment_id": F, "emporio_product_id": D["soMatriz"], "sealed": [], "loose_qty": 3, "unit_cost": 10})
confere("estoque inicial na Filial pela API (a escrita nao muda)", r["status"] == 201, r)
# Minimo maior que o saldo: sem a Q641 a linha pediria "repor".
r = api("PUT", "/api/v1/emporio/stock/limits", {"establishment_id": F, "emporio_product_id": D["soMatriz"], "min_qty": 10, "max_qty": None})
confere("minimo de 10 na Filial pela API", r["status"] == 200, r)
ir(ESTOQUE_F)
l = linha("PL Racao So Matriz")
confere("com saldo, aparece marcado 'Fora das lojas do produto'", bool(l) and FORA in l[0] and l[1] == "3 un", l)
confere_sem_repor()
confere("quem e da lista nao leva a marca", FORA not in " ".join(linha("PL Com Saldo na Filial") or [FORA]), linha("PL Com Saldo na Filial"))
fotos("10-estoque-filial-com-fora", alvo_texto("main tbody tr", "PL Racao So Matriz"))
largura(390, 844)
m = js("(() => { const s = Array.from(document.querySelectorAll('main tbody *')).find(x => x.children.length === 0 && x.textContent.trim() === " + repr(FORA) + "); if (!s) return null; const c = getComputedStyle(s); return [s.getBoundingClientRect().height, parseFloat(c.lineHeight), parseFloat(c.paddingTop) + parseFloat(c.paddingBottom), document.documentElement.scrollWidth, window.innerWidth]; })()")
confere("a 390 px: a marca cabe numa linha so", bool(m) and m[0] <= m[1] + m[2] + 3, m)
confere("a 390 px: a tela Estoque da Filial nao rola de lado", bool(m) and m[3] <= 390 and m[4] <= 390, m)
largura(1280)
ir("/emporio/produtos/" + D["soMatriz"])
confere_marca_por_cartao()
confere("o Dono le a frase de lancar estoque em outra loja", LANCAR in secao("Estoque por loja"), secao("Estoque por loja")[-200:])
confere("ficha: Preco por loja so da Matriz", lojas_no_texto(secao("Preço por loja")) == ["PL Matriz"], secao("Preço por loja"))
fotos("11-ficha-cartoes-fora-das-lojas", alvo_texto("main h3", FORA))

# --- 5 ---------------------------------------------------------------------------------
passo("5. Vender e orcamento")
ir("/emporio/vender")
r = escolher("Loja", "PL Filial")
confere("escolhe a Filial", r is True, r)
busca_venda("PL Racao")
confere("busca por texto: '1 produto com esse nome é de outra loja.'", "1 produto com esse nome é de outra loja." in pagina(), pagina()[:600])
confere("e nao oferece o produto", "PL Racao So Matriz" not in pagina(), pagina()[:600])
fotos("12-vender-aviso-da-busca", BUSCA)
busca_venda(D["ean"][3:11])
confere("C10: 8 digitos do meio do codigo: '1 produto com esse código é de outra loja.'", "1 produto com esse código é de outra loja." in pagina() and "com esse nome" not in pagina(), pagina()[:600])
busca_venda(D["ean"])
enter_na_busca()
AVISO = "PL Racao So Matriz não é vendido na loja PL Filial. Para vender aqui, inclua a loja no cadastro do produto."
confere("leitor de codigo: a frase do leitor", AVISO in pagina(), pagina()[:600])
confere("e nao adiciona", not no_carrinho("PL Racao So Matriz"))
fotos("13-vender-aviso-do-leitor", BUSCA)
busca_venda("PL Lote")
confere("plural: '2 produtos com esse nome são de outras lojas.'", "2 produtos com esse nome são de outras lojas." in pagina(), pagina()[:600])
busca_venda("")
r = escolher("Loja", "PL Matriz")
confere("troca para a Matriz", r is True, r)
busca_venda(D["ean"])
enter_na_busca()
confere("na Matriz o mesmo produto entra", no_carrinho("PL Racao So Matriz"), pagina()[:600])

r = api("PUT", "/api/v1/emporio/products/stores", {"product_ids": [D["orcado"]], "store_ids": [M]})
confere("restringe o produto orcado a Matriz", r["status"] == 200 and r["body"]["data"]["changed"] == [D["orcado"]], r)
ir("/emporio/vender?editar_orcamento=" + D["orcamento"])
confere("o orcamento salvo na Filial mantem o item", bool(esperar(lambda: no_carrinho("PL Orcado"), 40)) and "PL Filial" in pagina(), pagina()[:800])
busca_venda("PL Orcado")
confere("mas a busca na Filial nao oferece mais o produto", "1 produto com esse nome é de outra loja." in pagina(), pagina()[:600])
fotos("14-orcamento-salvo-mantem-o-item", BUSCA)

# --- 6 ---------------------------------------------------------------------------------
passo("6. Etiquetas")


def loja_da_etiqueta(loja):
    js("(() => { const s = document.getElementById('etq-loja'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, " + repr(loja) + "); s.dispatchEvent(new Event('change', { bubbles: true })); })()")
    time.sleep(1.2)


ir("/emporio/produtos/etiquetas")
loja_da_etiqueta(F)
confere("Filial: o produto da Matriz nao esta na lista", "PL Aviso So Filial" in pagina() and "PL Racao So Matriz" not in pagina(), pagina()[:600])
fotos("15-etiquetas-filial")
loja_da_etiqueta(M)
confere("Matriz: o produto esta na lista", "PL Racao So Matriz" in pagina() and "PL Aviso So Filial" not in pagina(), pagina()[:600])

# --- 7 ---------------------------------------------------------------------------------
passo("7. Gestor so da Matriz")
entrar("gestor")
ir("/emporio/produtos?por_pagina=100")
confere("a lista abre com o produto", "PL Racao So Matriz" in pagina(), pagina()[:300])
confere("sem caixinha e sem barra", js("document.querySelectorAll('main input[type=checkbox]').length") == 0 and "Definir lojas" not in (js("document.querySelector('main').textContent") or ""), js("document.querySelectorAll('main input[type=checkbox]').length"))
confere_coluna_do_gestor()
fotos("16-gestor-lista")
confere("abre Novo produto como Gestor", abrir_painel(lambda: clicar("Novo produto"), "Unidade-base"), painel()[:200])
confere("o produto novo do Gestor nao tem o campo de lojas", "Lojas deste produto" not in painel(), painel())
fechar()
ir("/emporio/produtos/" + D["soMatriz"])
sem_editar = not js("!!document.querySelector('button[aria-label=\"Editar lojas deste produto\"]')")
confere("ficha: a linha de lojas sem Editar", linha_das_lojas().startswith("Lojas deste produto | PL Matriz") and sem_editar, linha_das_lojas())
confere("ficha: diz quem pode mudar", SO_QUEM_VE_TUDO in linha_das_lojas(), linha_das_lojas())
confere_gestor_sem_frase_de_lancar()
fotos("17-gestor-ficha", alvo_texto("main dt", "Lojas deste produto"))
ir("/emporio/produtos/" + D["soFilial"])
confere_gestor_sem_frase_de_lancar()
confere("produto da Filial: a frase em Preco por loja", NAO_E_DAS_SUAS in secao("Preço por loja"), secao("Preço por loja"))
# Q128: o Gestor le o ESTOQUE de qualquer loja, entao ali ha cartao (so leitura), e nao a frase.
estoque = secao("Estoque por loja")
confere("produto da Filial: o Gestor le o cartao da Filial, sem botao de escrita", lojas_no_texto(estoque) == ["PL Filial"] and not any(b in estoque for b in ("Estoque inicial", "Contar estoque", "Registrar perda", "Limites")), estoque)
print("  linha de lojas do produto da Filial, para o Gestor: " + linha_das_lojas())
fotos("18-gestor-produto-de-outra-loja", alvo_texto("main h2", "Estoque por loja"))
r = api("PUT", "/api/v1/emporio/products/stores", {"product_ids": [D["soMatriz"]], "store_ids": None})
confere("a rota recusa o Gestor com 403", r["status"] == 403, r)

# --- 8 ---------------------------------------------------------------------------------
passo("8. 390 px: a barra do lote e o painel Definir lojas")
entrar("dono")
largura(390, 844)
ir("/emporio/produtos?q=PL+Lote")
js("document.querySelector('main input[aria-label=\"Marcar os produtos desta página\"]').click()")
time.sleep(0.8)
confere("a 390 px: a barra com '20 marcados'", marcados() == "20 marcados", marcados())
larg = js("[document.documentElement.scrollWidth, window.innerWidth]")
confere("a 390 px: lista com a barra sem rolagem horizontal", larg[0] <= 390 and larg[1] <= 390, larg)
js("Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === 'Definir lojas').scrollIntoView({ block: 'center' })")
time.sleep(0.6)
_tirar("19-390-lista-com-a-barra")
confere("abre o painel a 390 px", abrir_lote(), painel()[:200])
larg = js("[document.documentElement.scrollWidth, window.innerWidth, " + _PAINEL + ".scrollWidth - " + _PAINEL + ".clientWidth]")
confere("a 390 px: o painel sem rolagem horizontal", larg[0] <= 390 and larg[1] <= 390 and larg[2] <= 1, larg)
_tirar("20-390-painel-definir-lojas")
botao = js("(() => { const b = " + _PAINEL + ".querySelector('button[type=submit]'); const r = b.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom, window.innerWidth, window.innerHeight]; })()")
confere("a 390 px: o botao Salvar esta dentro da tela", botao[0] >= 0 and botao[1] <= botao[4] and botao[2] >= 0 and botao[3] <= botao[5], botao)
fechar()
largura(1280)

# --- 9 ---------------------------------------------------------------------------------
passo("9. Tirar duas lojas com saldo: uma frase por linha")
largura(1280)
ir("/emporio/produtos/" + D["saldoDuas"])
confere("abre o painel do produto com saldo em duas lojas", abrir_lojas_da_ficha(), painel()[:200])
escolher_radio("Só estas")
esperar(lambda: marcar_loja("PL Deposito") is True, 20)
enviar_painel()
esperar(lambda: erro_do_campo("Lojas deste produto") != "", 120)
erro = erro_do_campo("Lojas deste produto").replace(NBSP, " ")
FRASES = [
    "A loja PL Filial ainda tem 3 un de PL Saldo Duas. Transfira ou ajuste o estoque antes de tirar a loja.",
    "A loja PL Matriz ainda tem 2 un de PL Saldo Duas. Transfira ou ajuste o estoque antes de tirar a loja.",
]
confere("as duas frases, na ordem das lojas", erro == "\n".join(FRASES), repr(erro))

# Posicao na tela da primeira letra de cada frase: [esquerda, topo].
INICIOS = "(() => { const p = Array.from(document.querySelectorAll('[role=dialog] p')).find(x => x.textContent.startsWith('A loja ')); if (!p) return null; const no = p.firstChild; const i = no.textContent.indexOf('A loja', 1); if (i < 0) return null; return [0, i].map(a => { const r = document.createRange(); r.setStart(no, a); r.setEnd(no, a + 1); const b = r.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; }); })()"


def frases_em_linhas_diferentes(onde):
    m = js(INICIOS)
    confere(onde + ": a segunda frase comeca em outra linha", bool(m) and m[1][1] > m[0][1] and abs(m[1][0] - m[0][0]) <= 1, m)


frases_em_linhas_diferentes("a 1280 px")
largura(390, 844)
frases_em_linhas_diferentes("a 390 px")
largura(1280)
fotos("22-ficha-recusa-em-duas-lojas", _PAINEL + ".querySelector('[role=group]')")
fechar()
confere("a lista de lojas nao mudou", lojas_api(D["saldoDuas"]) is None, lojas_api(D["saldoDuas"]))

# --- 10 --------------------------------------------------------------------------------
passo("10. Troca numa venda da Matriz")


def adicionar_da_busca(nome):
    return js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => { const s = x.querySelector('span'); return s && s.innerText.trim() === " + repr(nome) + " && x.innerText.includes('Adicionar'); }); if (!b) return false; b.click(); return true; })()")


ir("/emporio/vendas/" + D["venda"])
confere("abre a Troca", abrir_painel(lambda: clicar("Trocar"), "Trocar mercadoria"), pagina()[:300])
confere("a loja da troca e a Matriz", "Devolução na PL Matriz" in painel(), painel()[:300])
busca_venda("PL Aviso So Filial")
esperar(lambda: "é de outra loja" in painel(), 20)
confere("produto da Filial: o aviso de outra loja", "1 produto com esse nome é de outra loja." in painel(), painel()[-900:])
confere("e nao o oferece", adicionar_da_busca("PL Aviso So Filial") is False and not no_carrinho("PL Aviso So Filial"))
busca_venda("PL Racao So Matriz")
confere("o da Matriz e oferecido e entra", bool(esperar(lambda: adicionar_da_busca("PL Racao So Matriz"), 20)) and bool(esperar(lambda: no_carrinho("PL Racao So Matriz"), 20)), painel()[-900:])
confere("com o preco da Matriz", "Preço R$ 40,00" in painel(), painel()[-900:])
fechar()

# --- 11 --------------------------------------------------------------------------------
passo("11. Vender: trocar de loja com itens no carrinho (Q646)")


def cartao_do_item(nome):
    return t("(() => { const b = document.querySelector('button[aria-label=\\'Remover " + nome + "\\']'); return b ? b.parentElement.parentElement.innerText : ''; })()")


def adicionar_pela_busca(nome):
    busca_venda(nome)
    ok = bool(esperar(lambda: adicionar_da_busca(nome), 20))
    return ok and bool(esperar(lambda: no_carrinho(nome), 20))


ir("/emporio/vender")
r = escolher("Loja", "PL Matriz")
confere("escolhe a Matriz", r is True, r)
confere("poe o produto com preco nas duas lojas", adicionar_pela_busca("PL Racao So Matriz"), pagina()[:600])
confere("poe o produto sem preco na Filial", adicionar_pela_busca("PL Troca Matriz"), pagina()[:600])
confere("na Matriz: R$ 40,00 e R$ 30,00", "Preço R$ 40,00" in cartao_do_item("PL Racao So Matriz") and "Preço R$ 30,00" in cartao_do_item("PL Troca Matriz"), [cartao_do_item("PL Racao So Matriz"), cartao_do_item("PL Troca Matriz")])
r = escolher("Loja", "PL Filial")
confere("troca para a Filial", r is True, r)
esperar(lambda: "Preço R$ 43,00" in cartao_do_item("PL Racao So Matriz"), 20)
a, b = cartao_do_item("PL Racao So Matriz"), cartao_do_item("PL Troca Matriz")
confere("os dois itens ficam no carrinho", bool(a) and bool(b), [a, b])
confere("vale a regra de preco da loja nova: R$ 43,00", "Preço R$ 43,00" in a, a)
confere("e o que nao tem preco na Filial diz 'Sem preço nesta loja'", "Sem preço nesta loja" in b, b)
confere("sem aviso de outra loja nem recusa por causa dos itens", "não é vendido na loja" not in pagina() and "de outra loja" not in pagina(), pagina()[:900])
travados = js("Array.from(document.querySelectorAll('input[aria-label^=\"Quantidade do item\"]')).map(i => i.disabled)")
confere("os itens nao ficam travados", travados == [False, False], travados)
fotos("23-vender-itens-depois-de-trocar-a-loja", "document.querySelector('button[aria-label=\\'Remover PL Racao So Matriz\\']')")
confere("e da para remover", bool(js("(() => { const b = document.querySelector('button[aria-label=\\'Remover PL Troca Matriz\\']'); if (!b) return false; b.click(); return true; })()")) and bool(esperar(lambda: not no_carrinho("PL Troca Matriz"), 20)) and no_carrinho("PL Racao So Matriz"))

# --- 12 --------------------------------------------------------------------------------
passo("12. Produto restrito a uma loja arquivada")
ARQUIVADAS = "As lojas marcadas estão arquivadas. Este produto não aparece em nenhuma loja."
r = api("POST", "/api/v1/emporio/establishments", {"name": "PL Arquivada"})
confere("cria a loja", r["status"] == 201, r)
ARQ = r["body"]["data"]["id"]
PRODUTO_ARQ = D["lote"][1]
r = api("PUT", "/api/v1/emporio/products/stores", {"product_ids": [PRODUTO_ARQ], "store_ids": [ARQ]})
confere("restringe o produto a ela", r["status"] == 200 and r["body"]["data"]["refused"] == [], r)
r = api("POST", "/api/v1/emporio/establishments/" + ARQ + "/archive", {"archived": True})
confere("arquiva a loja", r["status"] == 200, r)
ir("/emporio/produtos/" + PRODUTO_ARQ)
for titulo in ("Estoque por loja", "Preço por loja"):
    linhas_da_secao = [x.strip() for x in secao(titulo).split("\n") if x.strip()]
    confere("ficha, " + titulo + ": a frase das lojas arquivadas", linhas_da_secao == [titulo, ARQUIVADAS], linhas_da_secao)

# --- 13 --------------------------------------------------------------------------------
passo("13. Precisa repor, Inicio e Meu Dia: fora da lista nao conta")
# Duas Lojas vale na Filial (controle: tem de contar); os outros dois sao so da Matriz.
for produto, minimo in ((D["duas"], 5), (D["lote"][2], 5), (D["soMatriz"], 10)):
    r = api("PUT", "/api/v1/emporio/stock/limits", {"establishment_id": F, "emporio_product_id": produto, "min_qty": minimo, "max_qty": None})
    confere("minimo " + str(minimo) + " na Filial", r["status"] == 200, r)
ir("/emporio/estoque?loja=" + F + "&por_pagina=100")
nomes_repor = js("Array.from(document.querySelectorAll('main tbody tr td:first-child')).map(c => c.innerText.trim())")
confere("Precisa repor da Filial: so o produto da lista", nomes_repor == ["PL Duas Lojas"], nomes_repor)


def linhas_de_repor():
    return [x.strip() for x in pagina().split("\n") if "repor" in x.lower() or "reposição" in x.lower()]


ir("/emporio")
esperar(lambda: any("para repor em" in x for x in linhas_de_repor()), 60)
confere("Inicio: '1 produto para repor em PL Filial', e so essa linha", [x for x in linhas_de_repor() if "para repor em" in x] == ["1 produto para repor em PL Filial"], linhas_de_repor())
ir("/meu-dia")
esperar(lambda: any("reposição" in x for x in linhas_de_repor()), 60)
confere("Meu Dia: '1 produto precisa de reposição'", [x for x in linhas_de_repor() if "reposição" in x] == ["1 produto precisa de reposição"], linhas_de_repor())

# --- 14 --------------------------------------------------------------------------------
passo("14. Etiquetas e Estoque de uma loja em que nenhum produto vale")
r = api("GET", "/api/v1/emporio/products")
ids = [p["id"] for p in r["body"]["data"]]
r = api("PUT", "/api/v1/emporio/products/stores", {"product_ids": ids, "store_ids": [M, F]})
confere("tira o Deposito de todos os produtos", r["status"] == 200 and r["body"]["data"]["refused"] == [], r)
ir("/emporio/produtos/etiquetas")
loja_da_etiqueta(DEP)
confere("o vazio diz 'Nenhum produto vale nesta loja'", "Nenhum produto vale nesta loja" in pagina() and "Defina o preço" not in pagina(), pagina()[:600])
fotos("21-etiquetas-nenhum-produto")

VAZIO = "Registre uma compra, ou lance o estoque inicial na tela do produto. Se a loja não aparecer na tela dele, inclua a loja em Lojas deste produto."
ir("/emporio/estoque?aba=tudo&loja=" + DEP)
linhas_do_estoque = [x.strip() for x in secao("PL Deposito").split("\n") if x.strip()]
confere("Estoque de uma loja sem nada: o vazio inteiro", linhas_do_estoque == ["PL Deposito", "Sem estoque lançado nesta loja", VAZIO], linhas_do_estoque)
fotos("24-estoque-loja-sem-nada", alvo_texto("main h2", "PL Deposito"))

# C09: para quem so acessa o Deposito nao ha item nenhum, e a tela nao manda definir preco.
entrar("deposito")
ir("/emporio/produtos/etiquetas")
confere("C09: 'Nenhum produto para etiquetar'", "Nenhum produto para etiquetar" in pagina() and "Não há produto à venda nas lojas que você acessa." in pagina(), pagina()[:600])
confere("C09: e nao manda definir preco", "Etiquetas" in pagina() and "Defina o preço" not in pagina(), pagina()[:600])
fotos("25-etiquetas-sem-item-nenhum")
