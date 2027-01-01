# Validacao viva das bordas do tipo de produto (Q710 a Q727) pela tela, como Dono:
#
#   1. cadastro novo: com Uso e consumo somem custo, especie e o aviso da embalagem fechada
#   2. Dados comerciais: o custo digitado e nao gravado nao volta
#   3. produto ja vendido nao vira Uso e consumo (recusa no campo Tipo)
#   4. lista: selos e filtro Tipo, mantido ao paginar e ao mudar o tamanho da pagina
#   5. nota: trocar o destino limpa o material; criar material pela nota; quantidade fracionada; nota sem material
#   6. Lista de compra: "Registrar compra" de item ligado a material recusa com frase util
#   7. "vendeu, pagou": material fora das escolhas; reativar regra de embalagem que virou material e recusado (API)
#   8. celular (390 px): ficha, aba Uso e consumo, painel da nota e o cadastro nao rolam de lado
#
# cenario: scripts/_cenario-emporio-uso-e-consumo.ts
# sessao: dono uc-dono@teste.local
import os

NBSP = chr(160)
FOTOS = os.environ.get("TIBE_FOTOS", "")
RECUSA_TIPO = "Este produto já teve venda, compra ou nota e não pode virar Uso e consumo."
SOBRA_PAGINA = "document.documentElement.scrollWidth - window.innerWidth"
SOBRA_PAINEL = "(() => { const ds = document.querySelectorAll('[role=dialog]'); const d = ds[ds.length - 1]; return d ? Math.max(0, ...[d, ...d.querySelectorAll('div,form')].filter(e => getComputedStyle(e).overflowX !== 'visible').map(e => e.scrollWidth - e.clientWidth)) : -1; })()"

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


def rotulos_do_painel():
    return js("(() => { const d = document.querySelector('[role=dialog]'); return d ? Array.from(d.querySelectorAll('label')).map(l => l.innerText.replace('*','').trim()) : []; })()") or []


def abrir_painel(rotulo, texto, segundos=60):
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


def marcar_tipo(valor):
    return bool(js("(() => { const r = document.querySelector('[role=dialog] input[type=radio][value=" + valor + "]'); if (!r) return false; r.click(); return true; })()"))


def tipo_marcado():
    return js("(() => { const r = document.querySelector('[role=dialog] [role=radiogroup][aria-label=Tipo] input:checked'); return r ? r.value : ''; })()")


def tem(comeco):
    """Algum rotulo COMECA assim (a linha de apoio do radio Materia-prima tambem fala em custo)."""
    return any(r.lower().startswith(comeco.lower()) for r in rotulos_do_painel())


def id_do_produto(nome):
    r = api("GET", "/api/v1/emporio/products?q=" + nome.replace(" ", "%20"))
    dados = ((r or {}).get("body") or {}).get("data") or []
    if isinstance(dados, dict):
        dados = dados.get("items") or dados.get("products") or []
    achado = next((p for p in dados if p.get("name") == nome), None)
    return achado or {}


def item(numero):
    return "document.querySelector('[role=dialog] [data-item=\\'" + str(numero) + "\\']')"


def texto_item(numero):
    return (js("(() => { const b = " + item(numero) + "; return b ? b.innerText : ''; })()") or "").replace(NBSP, " ")


def abrir_item(numero):
    if js("(() => { const b = " + item(numero) + "; const g = b && b.querySelector('button[aria-expanded]'); return g ? g.getAttribute('aria-expanded') : null; })()") == "false":
        js(item(numero) + ".querySelector('button[aria-expanded]').click()")
        time.sleep(0.6)


def destino(numero, opcao):
    gatilho = "document.querySelector('[role=dialog] button[aria-label=\\'Destino do item " + str(numero) + "\\']')"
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


def marcar_classe(numero, valor="tributado"):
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


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.0)


def abrir_ficha(nome):
    p = id_do_produto(nome)
    ir("/emporio/produtos/" + p.get("id", "nao-achado"))
    esperar(lambda: titulo_da_tela() == nome, 60)
    return p


entrar("dono")
largura(1280)
ir("/emporio/produtos")

# --- 1 ---------------------------------------------------------------------------------
passo("1. Cadastro novo: o que some com Uso e consumo")
confere("o painel Novo produto abre", abrir_painel("Novo produto", "Unidade-base"), painel()[:200])
confere("nasce marcado Venda", tipo_marcado() == "venda", tipo_marcado())
apoios = painel()
confere("as tres linhas de apoio do Tipo", all(t in apoios for t in ("aparece no Vender", "tem estoque e custo, não se vende", "material da loja: só quantidade, sem preço")), apoios)
escolher("Unidade-base", "Saca")
time.sleep(0.6)
clicar("Mais dados")
time.sleep(0.8)
confere("em Venda: custo, Especie e o aviso da embalagem fechada na tela", tem("Custo") and "Espécie" in painel() and "embalagem fechada" in painel(), [rotulos_do_painel(), painel()])
marcar_tipo("uso_consumo")
time.sleep(0.8)
confere("em Uso e consumo: somem custo, Especie e o aviso da embalagem fechada", not tem("Custo") and "Espécie" not in painel() and "embalagem fechada" not in painel(), [rotulos_do_painel(), painel()])
confere("o conteudo da saca segue (o servidor exige)", tem("Quanto pesa ou quanto cabe"), rotulos_do_painel())
foto("novo-uso-e-consumo")
marcar_tipo("materia_prima")
time.sleep(0.8)
confere("em Materia-prima: o custo volta", tem("Custo") and "Espécie" in painel(), rotulos_do_painel())
fechar_painel()

# --- 2 ---------------------------------------------------------------------------------
passo("2. Dados comerciais: digitar um custo, mudar para Uso e consumo, salvar e voltar")
abrir_ficha("UC Muda")
confere("o painel Dados comerciais abre", abrir_painel("Editar", "Dados comerciais"), painel()[:200])
SO_VENDA = ("Custo", "Controlar lacrado e avulso", "Despesas deste produto", "Lucro deste produto")
confere("em Venda: custo, lacrado, Despesas, Lucro e Especie", all(tem(t) for t in SO_VENDA) and "Espécie" in painel(), rotulos_do_painel())
rot_custo = next((r for r in rotulos_do_painel() if r.startswith("Custo")), "SEM")
preencher(rot_custo, "9")
enviar_painel()
confere("grava o custo 9", bool(esperar(lambda: not painel_aberto() and "R$ 9,00" in pagina(), 60)), [painel()[-300:], pagina()[:700]])
time.sleep(1.5)
confere("reabre", abrir_painel("Editar", "Dados comerciais"), painel()[:200])
preencher(rot_custo, "12,34")
preencher("Despesas deste produto (%)", "17")
marcar_tipo("uso_consumo")
time.sleep(0.8)
confere("em Uso e consumo: somem custo, lacrado, Despesas, Lucro e Especie", not any(tem(t) for t in SO_VENDA) and "Espécie" not in painel(), rotulos_do_painel())
enviar_painel()
confere("produto sem historico vira Uso e consumo sem recusa", bool(esperar(lambda: not painel_aberto() and "contado por" in pagina(), 60)), painel()[-300:])
confere("a ficha deixa de mostrar custo e R$", "R$" not in pagina() and "Custo" not in pagina(), pagina()[:900])
time.sleep(1.5)
confere("reabre de novo", abrir_painel("Editar", "Dados comerciais"), painel()[:200])
confere("o painel abre marcado Uso e consumo", tipo_marcado() == "uso_consumo", tipo_marcado())
marcar_tipo("venda")
time.sleep(0.8)
valor = js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === " + repr(rot_custo) + "); const e = l && document.getElementById(l.htmlFor); return e ? e.value : 'SEM CAMPO'; })()")
desp = js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === 'Despesas deste produto (%)'); const e = l && document.getElementById(l.htmlFor); return e ? e.value : 'SEM CAMPO'; })()")
confere("voltando para Venda aparece so o gravado (custo 9, sem o 12,34 e sem o 17)", str(valor).startswith("9") and "12" not in str(valor) and desp == "", [valor, desp])
fechar_painel()

# --- 3 ---------------------------------------------------------------------------------
passo("3. Produto ja vendido nao vira Uso e consumo")
p = abrir_ficha("UC Vendido")
abrir_painel("Editar", "Dados comerciais")
marcar_tipo("uso_consumo")
time.sleep(0.6)
enviar_painel()
esperar(lambda: erro_do_campo("Tipo"), 40)
confere("a recusa fica no campo Tipo, com a frase", erro_do_campo("Tipo").startswith(RECUSA_TIPO) and "Renomeie este produto, arquive e cadastre o material como produto novo." in erro_do_campo("Tipo"), [erro_do_campo("Tipo"), painel()])
confere("o painel segue aberto e o produto segue venda", painel_aberto() and id_do_produto("UC Vendido").get("kind") == "venda", id_do_produto("UC Vendido").get("kind"))
foto("tipo-nao-muda")
fechar_painel()

# --- 4 ---------------------------------------------------------------------------------
passo("4. Lista de Produtos: selos e filtro Tipo")
ir("/emporio/produtos")
esperar(lambda: len(linhas()) > 0, 60)
ls = linhas()
confere("selo Materia-prima na materia-prima", any(l.startswith("UC MP 01") and "Matéria-prima" in l for l in ls) or any("UC Copo" in l and "Uso e consumo" in l for l in ls), ls)


def filtrar(valor):
    ir("/emporio/produtos")
    esperar(lambda: js("!!document.getElementById('busca-tipo')"), 60)
    opcoes = js("Array.from(document.getElementById('busca-tipo').options).map(o => o.text)")
    js("(() => { const s = document.getElementById('busca-tipo'); s.value = " + repr(valor) + "; s.dispatchEvent(new Event('change', { bubbles: true })); s.closest('form').requestSubmit(); })()")
    esperar(lambda: ("tipo=" + valor) in (js("location.search") or "") and len(linhas()) > 0, 90)
    time.sleep(1.5)
    return opcoes


opcoes = filtrar("uso_consumo")
confere("o filtro tem Todos, Venda, Materia-prima e Uso e consumo", opcoes == ["Todos", "Venda", "Matéria-prima", "Uso e consumo"], opcoes)
ls = linhas()
confere("filtro Uso e consumo: UC Copo, UC Muda e UC Sacola, todos com o selo", len(ls) == 3 and all("Uso e consumo" in l for l in ls) and all(any(n in l for l in ls) for n in ("UC Copo", "UC Muda", "UC Sacola")), ls)
filtrar("venda")
ls = linhas()
confere("filtro Venda: so UC Racao e UC Vendido, sem selo de tipo", len(ls) == 2 and not any(("Matéria-prima" in l or "Uso e consumo" in l) for l in ls), ls)
filtrar("materia_prima")
ls = linhas()
confere("filtro Materia-prima: 20 linhas com o selo", len(ls) == 20 and all("Matéria-prima" in l for l in ls), ls)
js("(() => { const a = document.querySelector('nav[aria-label=\\'Paginação\\'] a[aria-label=\\'Página 2\\']'); if (a) a.click(); })()")
confere("pagina 2: o tipo segue no endereco e so materia-prima", bool(esperar(lambda: "pagina=2" in (js("location.search") or "") and len(linhas()) == 3, 60)) and "tipo=materia_prima" in js("location.search") and all("Matéria-prima" in l for l in linhas()), [js("location.search"), linhas()])
gatilho_tam = "Array.from(document.querySelectorAll('main button[role=combobox]')).find(b => b.innerText.includes('por página'))"
confere("o seletor de tamanho abre", _abrir_select(gatilho_tam) == "ABERTO", "")
xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.includes('40'))")
if xy:
    click_at_xy(xy[0], xy[1])
confere("40 por pagina: o tipo segue no endereco e vem as 23", bool(esperar(lambda: "por_pagina=40" in (js("location.search") or "") and len(linhas()) == 23, 60)) and "tipo=materia_prima" in js("location.search"), [js("location.search"), len(linhas())])
foto("filtro-materia-prima")

# --- 5 ---------------------------------------------------------------------------------
passo("5. Nota: trocar de destino, criar material, quantidade fracionada, sem material")
ir("/emporio/compras/notas")
N1, N3, N4 = id_da_nota(8001), id_da_nota(8003), id_da_nota(8004)
ir("/emporio/compras/notas/" + N1)
confere("o painel Lancar abre (8001)", abrir_painel("Lançar", "Itens da nota"), "")
abrir_item(1)
abrir_item(2)
destino(1, "Uso e consumo")
confere("escolhe um material", _escolher_na_busca(_botao_do_produto(1), "UC Copo") is True, produto_do_item(1))
destino(1, "Mercadoria para revenda")
confere("trocar para Mercadoria limpa o material", produto_do_item(1) == "Escolha o produto" and "não está na lista" not in texto_item(1), [produto_do_item(1), texto_item(1)])
destino(1, "Uso e consumo")
confere("voltar para Uso e consumo: o campo vem vazio", produto_do_item(1) == "Sem material" or produto_do_item(1) == "Escolha o material", produto_do_item(1))
_escolher_na_busca(_botao_do_produto(1), "UC Copo")
destino(2, "Mercadoria para revenda")
js("(() => { const b = Array.from(" + item(2) + ".querySelectorAll('button')).find(x => x.innerText.trim() === 'Aplicar a todos os itens'); if (b) b.click(); })()")
time.sleep(1)
confere("'Aplicar a todos' de Mercadoria limpa o material do item 1", produto_do_item(1) == "Escolha o produto" and "não está na lista" not in texto_item(1), [produto_do_item(1), texto_item(1)])
fechar_painel()

ir("/emporio/compras/notas/" + N3)
confere("o painel Lancar abre (8003)", abrir_painel("Lançar", "Itens da nota"), "")
abrir_item(1)
destino(1, "Uso e consumo")
marcar_classe(1)
confere("a linha oferece 'Criar material'", bool(js("(() => { const b = Array.from(" + item(1) + ".querySelectorAll('button')).find(x => x.innerText.trim() === 'Criar material'); if (!b) return false; b.click(); return true; })()")), texto_item(1))
confere("o painel Criar material abre, dizendo que nao aparece no Vender", bool(esperar(lambda: "Nasce como material de uso e consumo e não aparece no Vender." in painel() and "O material fica ligado a ele" in painel(), 30)), painel())
for rotulo, opcao in (("Categoria", "UC Categoria"), ("Unidade-base", "Unidade")):
    r = escolher(rotulo, opcao) if rotulo == "Unidade-base" else None
    if r is None:
        js("(() => { const ds = document.querySelectorAll('[role=dialog]'); const d = ds[ds.length - 1]; const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Categoria'); document.getElementById(l.htmlFor).click(); })()")
        time.sleep(0.8)
        js("(() => { const o = Array.from(document.querySelectorAll('[role=option]')).find(x => x.innerText.trim() === 'UC Categoria'); if (o) o.click(); })()")
        time.sleep(0.8)
    else:
        pass
ultimo = "(() => { const ds = document.querySelectorAll('[role=dialog]'); return ds[ds.length - 1]; })()"
gatilho_un = "(() => { const d = " + ultimo + "; const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Unidade-base'); return l && document.getElementById(l.htmlFor); })()"
_abrir_select(gatilho_un)
xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === 'Unidade')")
if xy:
    click_at_xy(xy[0], xy[1])
time.sleep(0.8)
js("(() => { " + ultimo + ".querySelector('button[type=submit]').click(); })()")
NOME = "Copo descartavel UC"
confere("cria e liga o material ao item", bool(esperar(lambda: js("document.querySelectorAll('[role=dialog]').length") == 1 and produto_do_item(1) == NOME, 60)), [produto_do_item(1), painel()[-400:]])
confere("o produto criado e do tipo uso_consumo", id_do_produto(NOME).get("kind") == "uso_consumo", id_do_produto(NOME).get("kind"))
escolher("Loja", "UC Loja A")
escolher_centro("Despesa UC")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
enviar_painel()
FRASE_INTEIRA = "O item 1 dá 1,5 na unidade-base, e o material só aceita quantidade inteira."
confere("quantidade fracionada: a recusa fica no campo Material", bool(esperar(lambda: FRASE_INTEIRA in texto_item(1), 30)), texto_item(1))
inv = js("(() => { const b = " + _botao_do_produto(1) + "; if (!b) return 'SEM CAMPO'; const t = (b.getAttribute('aria-describedby') || '').split(' ').map(i => (document.getElementById(i) || {}).innerText || '').join(' '); return [b.getAttribute('aria-invalid'), t]; })()")
confere("o controle do Material esta marcado como invalido, com a frase ligada", isinstance(inv, list) and inv[0] == "true" and FRASE_INTEIRA in inv[1].replace(NBSP, " "), inv)
confere("e a nota segue pendente", nota(N3).get("status") == "pendente", nota(N3).get("status"))
foto("fracionada")
fechar_painel()

ir("/emporio/compras/notas/" + N4)
abrir_painel("Lançar", "Itens da nota")
abrir_item(1)
destino(1, "Uso e consumo")
marcar_classe(1)
escolher("Loja", "UC Loja A")
escolher_centro("Despesa UC")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
enviar_painel()
esperar(lambda: not painel_aberto(), 90)
n = nota(N4)
confere("nota sem material lanca como sempre (despesa de R$ 9,00)", n.get("status") == "lancada" and n.get("launched_as") == "despesa" and sum(e["amount"] for e in (n.get("launch") or {}).get("entries") or []) == 9, [n.get("status"), painel()[-300:]])

# --- 6 ---------------------------------------------------------------------------------
passo("6. Lista de compra: item ligado a produto que virou material")
ir("/lista-de-compra")
esperar(lambda: "UC copo da lista" in pagina(), 60)
confere("o item da loja esta na lista", "UC copo da lista" in pagina(), pagina()[:600])
confere("o painel Registrar compra abre", abrir_painel("Registrar compra", "Quanto pagou"), painel())
antes = painel()
preencher("Quanto pagou", "15,00")
preencher("Quantidade", "10")
enviar_painel()
FRASE_COMPRA = "UC Copo é material de uso e consumo e não entra por compra. Lance a nota com o destino Uso e consumo"
time.sleep(6)
esperar(lambda: "material de uso e consumo" in painel() or not painel_aberto(), 30)
msg = painel()
confere("a recusa aparece no painel, com o caminho certo", FRASE_COMPRA in msg, [msg, antes])
foto("lista-recusa")
confere("o item continua na lista", painel_aberto() and "UC copo da lista" in pagina(), pagina()[:600])
fechar_painel()

# --- 7 ---------------------------------------------------------------------------------
passo("7. Vendeu, Pagou")
ir("/emporio/financeiro/pagar?aba=vendeu_pagou")
esperar(lambda: "Vendeu, Pagou" in pagina(), 60)
confere("a regra arquivada nao aparece na tela (nao ha botao de reativar)", "UC Regra sacola" not in pagina() and "Reativar" not in pagina(), pagina()[-600:])
confere("o painel Nova regra abre", abrir_painel("Nova regra", "Produto vendido"), painel()[:300])
achados = buscar_na_escolha("Produto vendido", "UC")
confere("Produto vendido: sem material na lista", isinstance(achados, list) and len(achados) > 0 and not any(n in " ".join(achados) for n in ("UC Copo", "UC Sacola", "UC Muda")), achados)
fechar_painel()
regras = api("GET", "/api/v1/emporio/variable-expense-rules?incluir_arquivados=1")
dados = ((regras or {}).get("body") or {}).get("data") or []
rid = next((r["id"] for r in dados if r.get("name") == "UC Regra sacola"), "")
confere("a API lista a regra arquivada", bool(rid), regras)
r = api("PATCH", "/api/v1/emporio/variable-expense-rules/" + rid, {"archived": False})
confere("reativar pela API e recusado com a frase da embalagem", r["status"] == 422 and "UC Sacola é material de uso e consumo e não serve de embalagem de venda" in str(r["body"]), r)

# --- 8 ---------------------------------------------------------------------------------
passo("8. Celular (390 px)")
largura(390, 844)
abrir_ficha("UC Copo")
confere("a ficha do material nao rola de lado", (js(SOBRA_PAGINA) or 0) <= 0, js(SOBRA_PAGINA))
foto("celular-ficha")
ir("/emporio/estoque?aba=uso-e-consumo")
esperar(lambda: "UC Copo" in pagina(), 60)
confere("a aba Uso e consumo nao rola de lado", (js(SOBRA_PAGINA) or 0) <= 0, js(SOBRA_PAGINA))
foto("celular-aba")
ir("/emporio/produtos")
abrir_painel("Novo produto", "Unidade-base")
confere("o painel Novo produto (tres tipos) nao rola de lado", -1 < js(SOBRA_PAINEL) <= 1, js(SOBRA_PAINEL))
foto("celular-novo")
fechar_painel()
ir("/emporio/compras/notas/" + N3)
abrir_painel("Lançar", "Itens da nota")
abrir_item(1)
destino(1, "Uso e consumo")
_escolher_na_busca(_botao_do_produto(1), NOME)
time.sleep(0.6)
confere("o painel da nota com o material nao rola de lado", -1 < js(SOBRA_PAINEL) <= 1 and (js(SOBRA_PAGINA) or 0) <= 0, [js(SOBRA_PAINEL), js(SOBRA_PAGINA)])
foto("celular-nota")
fechar_painel()
cdp("Emulation.clearDeviceMetricsOverride")
