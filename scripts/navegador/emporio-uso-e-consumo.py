# Validacao viva do material de uso e consumo (Q704 a Q727), o caminho inteiro pela tela, como Dono e Vendedor:
#
#   1. o total em dinheiro de Estoque, aba Tudo, antes do material
#   2. cadastrar o material (tipo Uso e consumo) e a embalagem dele
#   3. lancar a nota 8001 com o material e a embalagem numa linha e a outra sem material
#   4. saldo na aba "Uso e consumo" (uma loja e Todas), sem R$; o total de "Tudo" e o mesmo
#   5. Registrar uso (recusa de saldo, aviso, saldo novo), contagem para menos, minimo e maximo, estoque inicial
#   6. Compras deste material
#   7. o material nao aparece no Vender, no orcamento, nas etiquetas nem na Compra sem nota
#   8. a nota seguinte do mesmo fornecedor vem com o material; "Corrigir lancamento" tira a entrada
#   9. Vendedor sem a chave nao ve "Registrar uso" nem as compras; com a chave, ve o botao
#
# cenario: scripts/_cenario-emporio-uso-e-consumo.ts
# sessao: dono uc-dono@teste.local
# sessao: vend uc-vend@teste.local
import os

NBSP = chr(160)
FOTOS = os.environ.get("TIBE_FOTOS", "")
MATERIAL = "UC Papel A4"
CODIGO_PACOTE = "7891000100103"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:500].replace("\n", " | ")) if detalhe != "" else "")


def pagina():
    return (js("(document.querySelector('main') || document.body).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const ds = document.querySelectorAll('[role=dialog]'); const d = ds[ds.length - 1]; return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def foto(nome):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        import base64
        dados = cdp("Page.captureScreenshot", format="png")["data"]
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(dados))


def linhas():
    return js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []


def abrir_painel(rotulo, texto, segundos=60):
    """Clica no primeiro botao do main de texto `rotulo` ate o painel trazer `texto`."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if texto in painel():
            time.sleep(1)
            return True
        js("(() => { if (document.querySelector('[role=dialog]')) return; const b = Array.from(document.querySelectorAll('main button')).find(x => !x.disabled && x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")
        time.sleep(1.5)
    return False


def fechar_painel():
    press_key("Escape")
    esperar(lambda: not painel_aberto(), 10)


_CARTAO = "(Array.from(document.querySelectorAll('main h3')).find(h => h.innerText.includes(%s)) || {closest: () => null}).closest('div.rounded-lg')"


def cartao_da_loja(loja):
    return (js("(() => { const c = " + _CARTAO % repr(loja) + "; return c ? c.innerText : ''; })()") or "").replace(NBSP, " ")


def botoes_da_loja(loja):
    return js("(() => { const c = " + _CARTAO % repr(loja) + "; return c ? Array.from(c.querySelectorAll('button')).map(b => b.innerText.trim()) : []; })()") or []


def abrir_na_loja(loja, rotulo, texto, segundos=60):
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto() and texto in painel():
            time.sleep(1)
            return True
        js("(() => { if (document.querySelector('[role=dialog]')) return; const c = " + _CARTAO % repr(loja) + "; const b = c && Array.from(c.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")
        time.sleep(1.5)
    return False


def item(numero):
    return "document.querySelector('[role=dialog] [data-item=\\'" + str(numero) + "\\']')"


def texto_item(numero):
    return (js("(() => { const b = " + item(numero) + "; return b ? b.innerText : ''; })()") or "").replace(NBSP, " ")


def abrir_item(numero):
    if js("(() => { const b = " + item(numero) + "; const g = b && b.querySelector('button[aria-expanded]'); return g ? g.getAttribute('aria-expanded') : null; })()") == "false":
        js(item(numero) + ".querySelector('button[aria-expanded]').click()")
        time.sleep(0.6)


def escolher_na_lista_do_select(gatilho, opcao):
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
        if (js("(() => { const t = " + gatilho + "; return t ? t.innerText.trim() : ''; })()") or "") == opcao:
            return True
    return "NAO ESCOLHEU"


def destino(numero, opcao):
    return escolher_na_lista_do_select("document.querySelector('[role=dialog] button[aria-label=\\'Destino do item " + str(numero) + "\\']')", opcao)


def gatilho_embalagem(numero):
    return "document.querySelector('[role=dialog] button[aria-label=\\'Embalagem do item " + str(numero) + "\\']')"


def escolher_material(numero, nome):
    return _escolher_na_busca(_botao_do_produto(numero), nome)


def marcar_classe(numero, valor):
    return bool(js("(() => { const r = document.querySelector('[role=dialog] input[name=item-" + str(numero) + "-classe][value=" + valor + "]'); if (!r) return false; if (!r.checked) r.click(); return true; })()"))


def escolher_centro(nome):
    r = js("(() => { const d = document.querySelector('[role=dialog]'); const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Centro de custo da despesa'); const b = l && document.getElementById(l.htmlFor); if (!b) return 'SEM CAMPO'; b.click(); return true; })()")
    if r is not True:
        return r
    time.sleep(0.8)
    ok = js("(() => { const o = Array.from(document.querySelectorAll('[role=listbox] [role=option]')).find(x => x.innerText.includes(" + repr(nome) + ")); if (!o) return false; o.click(); return true; })()")
    time.sleep(0.8)
    return True if ok else "SEM OPCAO"


def id_da_nota(numero):
    return js("(() => { const a = Array.from(document.querySelectorAll('main tbody a')).find(x => x.innerText.startsWith(" + repr(str(numero)) + " + '/')); return a ? a.getAttribute('href').split('/').pop() : ''; })()") or ""


def nota(nid):
    return ((api("GET", "/api/v1/emporio/received-invoices/" + nid) or {}).get("body") or {}).get("data") or {}


def todas_as_lojas():
    """Tira a loja do topo (cookie): sem ela e sem ?loja= a tela soma todas."""
    cdp("Network.deleteCookies", name="tibe_emporio_loja", domain="localhost", path="/")


def foto_do_total(url):
    """O que a aba Tudo mostra: linhas e pe do valor."""
    if "loja=" not in url:
        todas_as_lojas()
    ir(url)
    esperar(lambda: len(linhas()) > 0, 90)
    return {"linhas": linhas(), "pe": [l for l in pagina().split("\n") if "R$" in l or "fora do total" in l or "sem custo" in l.lower()]}


def saldo_na_aba(loja_id):
    if not loja_id:
        todas_as_lojas()
    ir("/emporio/estoque?aba=uso-e-consumo" + ("&loja=" + loja_id if loja_id else ""))
    esperar(lambda: len(linhas()) > 0, 90)
    return [l for l in linhas() if l.startswith(MATERIAL)]


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("dono")
ir("/emporio/produtos")
lojas = ((api("GET", "/api/v1/emporio/establishments") or {}).get("body") or {}).get("data") or []
LOJA_A = next((l["id"] for l in lojas if l["name"] == "UC Loja A"), "")
LOJA_B = next((l["id"] for l in lojas if l["name"] == "UC Loja B"), "")
confere("o cenario tem as duas lojas", bool(LOJA_A and LOJA_B), lojas)

# --- 1 ---------------------------------------------------------------------------------
passo("1. Total em dinheiro de Estoque > Tudo antes do material")
URL_TUDO = "/emporio/estoque?aba=tudo&segmento=sem"
antes_loja = foto_do_total(URL_TUDO + "&loja=" + LOJA_A)
print("   antes:", antes_loja)
confere("o total em dinheiro da Loja A aparece (R$ 500,00 de racao)", any("R$ 500,00" in l and "Valor em estoque" in l for l in antes_loja["pe"]), antes_loja["pe"])
antes_todas = foto_do_total(URL_TUDO)
confere("o total em dinheiro de Todas as lojas aparece", any("R$ 500,00" in l and "Valor em estoque" in l for l in antes_todas["pe"]), antes_todas["pe"])

# --- 2 ---------------------------------------------------------------------------------
passo("2. Cadastrar o material e a embalagem")
ir("/emporio/produtos")
confere("o painel Novo produto abre", abrir_painel("Novo produto", "Unidade-base"), painel()[:200])
preencher("Nome", MATERIAL)
confere("escolhe a categoria", escolher("Categoria", "UC Categoria") is True, "")
confere("marca o tipo Uso e consumo", bool(js("(() => { const r = document.querySelector('[role=dialog] input[type=radio][value=uso_consumo]'); if (!r) return false; r.click(); return true; })()")), "")
confere("escolhe a unidade-base Unidade", escolher("Unidade-base", "Unidade") is True, "")
time.sleep(0.8)
confere("com Uso e consumo o formulario nao pede custo", "Custo" not in painel(), painel())
foto("novo-material")
enviar_painel()
confere("cria e abre a ficha", bool(esperar(lambda: "/emporio/produtos/" in (js("location.pathname") or "") and titulo_da_tela() == MATERIAL, 90)), [js("location.pathname"), painel()[-300:]])
ficha = js("location.pathname")
MAT_ID = ficha.split("/")[-1]
esperar(lambda: "Compras deste material" in pagina(), 60)
txt = pagina()
confere("a ficha diz 'contado por unidade' e leva o selo Uso e consumo", "contado por unidade" in txt and "Uso e consumo" in txt, txt[:300])
confere("a ficha do material nao mostra preco, custo, composicao nem perda", not any(t in txt for t in ("R$", "Preço por loja", "Composição", "Registrar perda", "Custo", "Espécie", "Lucro")), txt)
confere("o quadro de compras nasce vazio", "Nenhuma nota ligada a este material ainda." in txt, txt[-300:])

confere("o painel Nova apresentacao abre sem as caixas de venda", abrir_painel("Nova apresentação", "Vale quanto") and "É uma embalagem fechada" not in painel() and "Embalagem de compra: serve para lançar a nota" in painel(), painel())
preencher("Nome", "Pacote com 10")
preencher("Vale quanto (un)", "10")
preencher("Código de barras (opcional)", CODIGO_PACOTE)
enviar_painel()
confere("a embalagem e criada sem recusa", bool(esperar(lambda: not painel_aberto() and any(l.startswith("Pacote com 10") for l in linhas()), 60)), painel()[-300:])
pac = [l for l in linhas() if l.startswith("Pacote com 10")]
confere("a embalagem nasce 'Só para compra'", len(pac) == 1 and "Só para compra" in pac[0], pac)
js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('Pacote com 10')); const b = Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); b.click(); })()")
confere("editar a embalagem abre sem as caixas de venda", bool(esperar(lambda: "Editar apresentação" in painel(), 20)) and "É uma embalagem fechada" not in painel(), painel())
preencher("Nome", "Pacote com 10")
enviar_painel()
confere("editar a embalagem salva sem recusa", bool(esperar(lambda: not painel_aberto(), 45)), painel()[-300:])

# --- 3 ---------------------------------------------------------------------------------
passo("3. Lancar a nota 8001: um item com material, outro sem")
ir("/emporio/compras/notas")
ID1, ID2 = id_da_nota(8001), id_da_nota(8002)
confere("as notas do cenario estao na lista", bool(ID1 and ID2), [ID1, ID2])
ir("/emporio/compras/notas/" + ID1)
confere("o painel Lancar abre", abrir_painel("Lançar", "Itens da nota"), "")
abrir_item(1)
abrir_item(2)
confere("o item 1 fica em Uso e consumo", destino(1, "Uso e consumo") is True or "Uso e consumo" in texto_item(1), texto_item(1))
destino(2, "Uso e consumo")
marcar_classe(1, "tributado")
marcar_classe(2, "tributado")
confere("a linha tem o campo Material, opcional, com o apoio", "Material" in texto_item(1) and "Opcional. Com o material, a quantidade entra no estoque ao lançar." in texto_item(1), texto_item(1))
opcoes = buscar_na_escolha_mat = None
_abrir_busca(_botao_do_produto(1))
rotulos = _rotulos_da_busca(_botao_do_produto(1))
js("(" + _botao_do_produto(1) + ").click()")
time.sleep(0.6)
confere("a lista do Material traz so materiais (e a opcao Sem material)", MATERIAL in rotulos and "Sem material" in rotulos and not any(n in rotulos for n in ("UC Racao", "UC Muda", "UC Materia", "UC MP 01")), rotulos)
confere("escolhe o material no item 1", escolher_material(1, MATERIAL) is True, produto_do_item(1))
confere("escolhe a embalagem", escolher_na_lista_do_select(gatilho_embalagem(1), "Pacote com 10") is True, "")
time.sleep(0.6)
confere("'Entra no estoque: 20 un'", "Entra no estoque: 20 un." in texto_item(1), texto_item(1))
confere("o texto de conta a pagar perde o 'sem entrar no estoque'", "sem entrar no estoque" not in texto_item(1) and "sem entrar no estoque" in texto_item(2), [texto_item(1), texto_item(2)])
escolher("Loja", "UC Loja A")
confere("centro de custo", escolher_centro("Despesa UC") is True, "")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
foto("lancar-material")
enviar_painel()
esperar(lambda: not painel_aberto(), 90)
n = nota(ID1)
confere("a nota 8001 fica lancada como despesa de R$ 80,00", n.get("status") == "lancada" and n.get("launched_as") == "despesa" and sum(e["amount"] for e in (n.get("launch") or {}).get("entries") or []) == 80, [n.get("status"), n.get("launched_as"), (n.get("launch") or {}).get("entries"), painel()[-300:]])
confere("a ficha da nota mostra o material e a embalagem", bool(esperar(lambda: MATERIAL in pagina() and "Pacote com 10" in pagina(), 30)), pagina()[:1200])

# --- 4 ---------------------------------------------------------------------------------
passo("4. Saldo na aba Uso e consumo, sem valor; total de Tudo igual")
s = saldo_na_aba(LOJA_A)
confere("Loja A: 20 un na aba Uso e consumo", len(s) == 1 and "20 un" in s[0], s)
corpo = pagina()
confere("a aba nao mostra R$ nenhum", "R$" not in corpo, corpo)
confere("a ajuda do cabecalho e a da aba (entrada pela nota)", tem_com_ajuda("Para dar entrada, lance a nota com o destino Uso e consumo e escolha o Material."), "")
foto("aba-uso-loja-a")
s = saldo_na_aba("")
confere("Todas as lojas: linhas da Loja A (20 un) e da Loja B (0 un)", any("UC Loja A" in l and "20 un" in l for l in s) and any("UC Loja B" in l and "0 un" in l for l in s), s)
confere("em Todas tambem nao ha R$", "R$" not in pagina(), pagina())
depois = foto_do_total(URL_TUDO + "&loja=" + LOJA_A)
confere("o total de Tudo (linhas e pe) e o mesmo de antes", depois == antes_loja, [antes_loja, depois])
depois_todas = foto_do_total(URL_TUDO)
confere("o total de Tudo em Todas as lojas e o mesmo de antes", depois_todas == antes_todas, [antes_todas, depois_todas])
confere("nenhum material na aba Tudo", not any(any(m in l for m in (MATERIAL, "UC Copo", "UC Sacola")) for l in depois["linhas"]), depois["linhas"])

# --- 5 ---------------------------------------------------------------------------------
passo("5. Registrar uso, contagem, minimo e estoque inicial")
ir(ficha)
esperar(lambda: "20 un" in cartao_da_loja("UC Loja A"), 60)
confere("as duas lojas na tela, cada uma com Registrar uso", "Registrar uso" in botoes_da_loja("UC Loja A") and "Registrar uso" in botoes_da_loja("UC Loja B"), [botoes_da_loja("UC Loja A"), botoes_da_loja("UC Loja B")])
confere("o painel Registrar uso abre na Loja A", abrir_na_loja("UC Loja A", "Registrar uso", "O que foi usado sai do estoque."), painel())
preencher("Quantidade", "100")
enviar_painel()
esperar(lambda: erro_do_campo("Quantidade"), 40)
confere("saldo insuficiente: a recusa fica no campo Quantidade", erro_do_campo("Quantidade").startswith("Saldo insuficiente para esse uso: há 20"), [erro_do_campo("Quantidade"), painel()])
foto("uso-sem-saldo")
preencher("Quantidade", "5")
preencher("Observação", "impressora do caixa")
enviar_painel()
confere("aviso 'Uso registrado.'", bool(esperar(lambda: "Uso registrado." in (js("document.body.innerText") or ""), 40)), painel())
confere("saldo novo 15 un na Loja A, e a Loja B segue em 0", bool(esperar(lambda: "15 un" in cartao_da_loja("UC Loja A"), 40)) and "0 un" in cartao_da_loja("UC Loja B"), [cartao_da_loja("UC Loja A"), cartao_da_loja("UC Loja B")])
confere("o painel de contagem abre com o apoio", abrir_na_loja("UC Loja A", "Contar estoque", "O que faltar na contagem entra como uso."), painel())
preencher("Quantidade (un)", "12")
preencher("Motivo", "contagem de teste")
enviar_painel()
confere("contagem para menos: saldo 12 un", bool(esperar(lambda: not painel_aberto() and "12 un" in cartao_da_loja("UC Loja A"), 40)), [cartao_da_loja("UC Loja A"), painel()])
confere("o painel de limites abre", abrir_na_loja("UC Loja A", "Limites", "Mínimo e máximo"), painel())
preencher("Mínimo (un)", "20")
preencher("Máximo (un)", "50")
enviar_painel()
esperar(lambda: not painel_aberto(), 40)
s = saldo_na_aba(LOJA_A)
confere("na aba: 12 un, minimo 20, maximo 50 e o selo 'Abaixo do mínimo'", len(s) == 1 and all(t in s[0] for t in ("12 un", "20 un", "50 un", "Abaixo do mínimo")), s)
foto("aba-abaixo-do-minimo")
ir("/emporio/estoque?aba=repor&loja=" + LOJA_A)
esperar(lambda: "Precisa repor" in pagina(), 60)
time.sleep(1.5)
confere("a aba Precisa repor nao muda: nao lista o material", MATERIAL not in pagina(), pagina()[:600])
ir(ficha)
esperar(lambda: "Estoque inicial" in botoes_da_loja("UC Loja B"), 60)
confere("estoque inicial na Loja B sem campo de custo", abrir_na_loja("UC Loja B", "Estoque inicial", "Só vale uma vez") and "Custo" not in painel(), painel())
preencher("Quantidade (un)", "3")
enviar_painel()
confere("estoque inicial grava: 3 un na Loja B", bool(esperar(lambda: not painel_aberto() and "3 un" in cartao_da_loja("UC Loja B"), 40)), [cartao_da_loja("UC Loja B"), painel()])

# --- 6 ---------------------------------------------------------------------------------
passo("6. Compras deste material")
esperar(lambda: "Total dos últimos 12 meses" in pagina(), 30)
compra = [l for l in linhas() if "Fornecedor Ficticio UC" in l]
confere("uma linha com o fornecedor, 20 un e R$ 50,00", len(compra) == 1 and "20 un" in compra[0] and "R$ 50,00" in compra[0], compra)
confere("o total dos 12 meses e R$ 50,00", "Total dos últimos 12 meses: R$ 50,00" in pagina(), pagina()[-200:])
foto("compras-do-material")

# --- 7 ---------------------------------------------------------------------------------
passo("7. O material nao aparece no Vender, no orcamento, nas etiquetas nem na Compra sem nota")
ir("/emporio/vender")
escolher("Loja", "UC Loja A")
confere("a busca do balcao existe", bool(esperar(lambda: js("!!document.querySelector('input[data-atalho=busca]')"), 60)), pagina()[:300])


def busca_no_balcao(texto):
    js("(() => { const el = document.querySelector('input[data-atalho=busca]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(texto) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)
    return pagina()


def bipar(codigo):
    js("document.querySelector('input[data-atalho=busca]').focus()")
    busca_no_balcao(codigo)
    for t in ("keyDown", "keyUp"):
        cdp("Input.dispatchKeyEvent", type=t, key="Enter", code="Enter", windowsVirtualKeyCode=13, **({"text": "\r"} if t == "keyDown" else {}))
    time.sleep(1.2)
    return pagina()


def procura_nada(modo):
    txt = busca_no_balcao("UC Papel")
    confere(modo + ": buscar o material nao acha nada", "Nenhum produto com esse nome." in txt, txt[:400])
    busca_no_balcao("UC Racao")
    confere(modo + ": contraprova, a busca acha UC Racao", bool(js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.includes('UC Racao'))")), pagina()[:400])
    busca_no_balcao("")
    txt = bipar(CODIGO_PACOTE)
    confere(modo + ": bipar o codigo do pacote do material nao acha", "Nenhum produto com o código " + CODIGO_PACOTE in txt, txt[:400])
    busca_no_balcao("")


procura_nada("Venda")
confere("muda para o modo Orçamento", bool(js("(() => { const b = Array.from(document.querySelectorAll('main button, main [role=radio], main [role=tab], main label')).find(x => x.innerText.trim() === 'Orçamento'); if (!b) return false; b.click(); return true; })()")), "")
time.sleep(1.5)
procura_nada("Orçamento")
ir("/emporio/produtos/etiquetas")
esperar(lambda: "UC Racao" in pagina(), 60)
confere("etiquetas: UC Racao esta, o material nao", "UC Racao" in pagina() and "UC Papel" not in pagina() and "Pacote com 10" not in pagina(), pagina()[:900])
ir("/emporio/compras")
confere("o painel Compra sem nota abre", abrir_painel("Compra sem nota", "Itens"), painel()[:200])
escolher("Loja", "UC Loja A")
achados = buscar_na_escolha("Produto do item 1", "UC Papel")
confere("Compra sem nota: o material nao esta na lista", achados == [], achados)
_digitar_na_busca(_gatilho_do_campo("Produto do item 1"), "UC Muda")
time.sleep(0.5)
achados = _rotulos_da_busca(_gatilho_do_campo("Produto do item 1"))
confere("contraprova: UC Muda esta na lista da compra", "UC Muda" in achados, achados)
fechar_painel()

# --- 8 ---------------------------------------------------------------------------------
passo("8. A nota seguinte vem com o material; Corrigir lancamento tira a entrada")
ir("/emporio/compras/notas/" + ID2)
confere("o painel Lancar abre", abrir_painel("Lançar", "Itens da nota"), "")
abrir_item(1)
confere("o material ja vem escolhido", produto_do_item(1) == MATERIAL, produto_do_item(1))
confere("a embalagem ja vem escolhida", (js("(() => { const b = " + gatilho_embalagem(1) + "; return b ? b.innerText.trim() : ''; })()") or "") == "Pacote com 10", texto_item(1))
confere("'Entra no estoque: 20 un'", "Entra no estoque: 20 un." in texto_item(1), texto_item(1))
foto("sugestao")
marcar_classe(1, "tributado")
escolher("Loja", "UC Loja A")
escolher_centro("Despesa UC")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
enviar_painel()
esperar(lambda: not painel_aberto(), 90)
confere("a nota 8002 fica lancada", nota(ID2).get("status") == "lancada", painel()[-300:])
s = saldo_na_aba(LOJA_A)
confere("saldo 32 un depois da segunda nota", len(s) == 1 and "32 un" in s[0], s)
ir("/emporio/compras/notas/" + ID2)
confere("o painel Corrigir lancamento abre", abrir_painel("Corrigir lançamento", "Motivo"), "")
confere("avisa que 1 entrada de material sai do estoque", bool(esperar(lambda: "1 entrada de material de uso e consumo sai do estoque." in painel(), 30)), painel())
foto("corrigir-lancamento")
preencher("Motivo", "prova da volta")
enviar_painel()
esperar(lambda: not painel_aberto(), 90)
confere("a nota volta para pendente", nota(ID2).get("status") == "pendente", [nota(ID2).get("status"), painel()[-300:]])
s = saldo_na_aba(LOJA_A)
confere("o saldo volta para 12 un", len(s) == 1 and "12 un" in s[0], s)

# --- 9 ---------------------------------------------------------------------------------
passo("9. Vendedor sem a chave, depois com a chave")
entrar("vend")
ir(ficha)
esperar(lambda: "Estoque por loja" in pagina(), 60)
txt = pagina()
confere("o vendedor abre a ficha do material", titulo_da_tela() == MATERIAL, titulo_da_tela())
confere("sem a chave: sem 'Registrar uso'", "Registrar uso" not in txt, txt)
confere("sem 'Compras deste material' nem valor", "Compras deste material" not in txt and "R$" not in txt, txt)
r = api("GET", "/api/v1/emporio/products/" + MAT_ID + "/material-purchases")
confere("a API das compras recusa o vendedor (403)", r["status"] == 403, r)
foto("vendedor-sem-chave")
entrar("dono")
ir("/emporio/equipe")
esperar(lambda: "UC Vendedor" in pagina(), 60)
js("(() => { const tr = Array.from(document.querySelectorAll('main tr, main li')).find(r => r.innerText.includes('UC Vendedor')); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); if (b) b.click(); })()")
confere("o painel Editar funcao abre com a chave 'Registrar uso de material'", bool(esperar(lambda: "Registrar uso de material" in painel(), 40)), painel())
marcada = js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.includes('Registrar uso de material')); return l ? l.querySelector('input').checked : 'SEM ROTULO'; })()")
confere("a chave nasce desmarcada", marcada is False, marcada)
confere("marca a chave", marcar("Registrar uso de material") is True, "")
foto("equipe-chave")
enviar_painel()
confere("salva a funcao", bool(esperar(lambda: not painel_aberto(), 45)), painel()[-300:])
entrar("vend")
ir(ficha)
esperar(lambda: "Estoque por loja" in pagina(), 60)
confere("com a chave: 'Registrar uso' aparece na Loja A", "Registrar uso" in botoes_da_loja("UC Loja A"), botoes_da_loja("UC Loja A"))
confere("e as compras seguem escondidas", "Compras deste material" not in pagina(), "")
cdp("Emulation.clearDeviceMetricsOverride")
