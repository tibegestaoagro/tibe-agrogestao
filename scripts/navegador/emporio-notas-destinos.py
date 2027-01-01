# Validacao viva dos ajustes de 23/12 nas notas recebidas (Q542 a Q551), pelas telas, com documentos INVENTADOS:
#
#   1. Bipar uma chave de NF-e que ninguem importou: oferece Importar e Digitar, e o Digitar abre com a chave; a de
#      CT-e so oferece Importar
#   2. nota de 11 itens (o caso da Laiza): itens recolhidos, um destino aplicado a todos, resumo, lancar de uma vez
#   3. Corrigir lancamento: sem motivo recusa no campo; com motivo a nota volta para pendente com as escolhas
#   4. lancar de novo com o centro certo; a conta antiga fica cancelada e so uma fica a pagar
#   5. Materia-prima: busca de produto sem acento, criar insumo pela nota, estoque entra
#   6. CT-e pelo mesmo Importar: titulo, tomador, Outra despesa, conta "CT-e 456", marca na lista e na ficha do fornecedor
#   7. celular (390 px): a pagina e o painel nao rolam de lado
#   8. brinde fora do total (Q563, Q564): Aplicar a todos o deixa em Bonificacao, a recusa cai no item e ele nao e pago
#
# cenario: scripts/_cenario-emporio-notas-destinos.ts
# sessao: dono nd-dono@teste.local
import json
import os
import subprocess
import tempfile

NBSP = chr(160)
PASTA = os.path.join(tempfile.gettempdir(), "tibe-nd")
FOTOS = os.environ.get("TIBE_FOTOS", "")
with open(os.path.join(PASTA, "chaves.json"), encoding="utf-8") as f:
    CHAVES = json.load(f)

_ULTIMO = "(() => { const ds = document.querySelectorAll('[role=dialog]'); return ds[ds.length - 1]; })()"


def pagina():
    return (js("(document.querySelector('main') || document.body).innerText") or "").replace(NBSP, " ")


def painel():
    """O texto do painel de cima (o Digitar e o Importar abrem por cima do Bipar)."""
    return (js("(() => { const d = " + _ULTIMO + "; return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def n_paineis():
    return js("document.querySelectorAll('[role=dialog]').length") or 0


def botoes_do_painel():
    return js("(() => { const d = " + _ULTIMO + "; return d ? Array.from(d.querySelectorAll('button')).map(b => b.innerText.trim()) : []; })()") or []


def clicar_no_painel(rotulo):
    return bool(js("(() => { const d = " + _ULTIMO + "; const b = d && Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def fechar_de_cima():
    antes = n_paineis()
    js("(() => { const d = " + _ULTIMO + "; const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    return bool(esperar(lambda: n_paineis() < antes, 15))


def abrir(rotulo, texto):
    clicar(rotulo)
    ok = bool(esperar(lambda: texto in painel(), 40))
    time.sleep(1.2)
    return ok


def item(numero):
    return "document.querySelector('[role=dialog] [data-item=\\'" + str(numero) + "\\']')"


def item_aberto(numero):
    return js("(() => { const b = " + item(numero) + "; const g = b && b.querySelector('button[aria-expanded]'); return g ? g.getAttribute('aria-expanded') === 'true' : null; })()")


def abrir_item(numero):
    if item_aberto(numero) is False:
        js(item(numero) + ".querySelector('button[aria-expanded]').click()")
        time.sleep(0.6)


def destino(numero, opcao):
    gatilho = "document.querySelector('[role=dialog] button[aria-label=\\'Destino do item " + str(numero) + "\\']')"
    # A lista ainda se mexe ao abrir, e o clique medido antes cai fora: so vale com o campo mostrando a opcao.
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
        if destino_atual(numero) == opcao:
            return True
    return destino_atual(numero)


def destino_atual(numero):
    return js("(() => { const b = document.querySelector('[role=dialog] button[aria-label=\\'Destino do item " + str(numero) + "\\']'); return b ? b.innerText.trim() : 'FECHADO'; })()")


def marcar_classe(numero, valor):
    return bool(js("(() => { const r = document.querySelector('[role=dialog] input[name=item-" + str(numero) + "-classe][value=" + valor + "]'); if (!r) return false; r.click(); return true; })()"))


def aplicar_a_todos(numero):
    return bool(js("(() => { const b = Array.from(" + item(numero) + ".querySelectorAll('button')).find(x => x.innerText.trim() === 'Aplicar a todos os itens'); if (!b) return false; b.click(); return true; })()"))


def escolher_centro(nome):
    r = js("(() => { const d = " + _ULTIMO + "; const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Centro de custo da despesa'); const b = l && document.getElementById(l.htmlFor); if (!b) return 'SEM CAMPO'; b.click(); return true; })()")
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


def foto(nome):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        import base64
        dados = cdp("Page.captureScreenshot", format="png")["data"]
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(dados))


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.0)


entrar("dono")
largura(1280)

# --- 1 ---------------------------------------------------------------------------------
passo("1. Bipar uma chave que ninguem importou")
ir("/emporio/compras/notas")
ID1, ID2 = id_da_nota(7001), id_da_nota(7002)
confere("as duas notas do cenario estao na lista", bool(ID1 and ID2), [ID1, ID2])
confere("o painel Bipar abre", abrir("Bipar", "Chave de acesso"), "")
preencher("Chave de acesso", CHAVES["nfe"])
enviar_painel()
esperar(lambda: "Digitar esta nota" in botoes_do_painel(), 40)
confere("diz que o codigo so traz o numero", "O código de barras traz só o número da nota, e não os itens." in painel(), painel())
confere("oferece Importar XML e Digitar esta nota", all(b in botoes_do_painel() for b in ("Importar XML", "Digitar esta nota")), botoes_do_painel())
foto("bipar-sem-nota")
clicar_no_painel("Digitar esta nota")
esperar(lambda: n_paineis() == 2, 20)
valor = js("(() => { const d = " + _ULTIMO + "; return Array.from(d.querySelectorAll('input')).map(i => i.value.replace(/\\s/g, '')).find(v => v.length === 44) || ''; })()")
confere("a digitacao abre com a chave preenchida", valor == CHAVES["nfe"], valor)
confere("fechar a digitacao volta ao Bipar", fechar_de_cima() and n_paineis() == 1 and "Digitar esta nota" in botoes_do_painel(), n_paineis())
preencher("Chave de acesso", CHAVES["cte"])
confere("mudar a chave tira as saidas da anterior", bool(esperar(lambda: "Digitar esta nota" not in botoes_do_painel(), 10)), "")
enviar_painel()
esperar(lambda: "Importar XML" in botoes_do_painel(), 40)
confere("chave de CT-e: oferece so o Importar", "Importar XML" in botoes_do_painel() and "Digitar esta nota" not in botoes_do_painel(), botoes_do_painel())
fechar_de_cima()

# --- 2 ---------------------------------------------------------------------------------
passo("2. Nota de 11 itens: um destino para todos")
ir("/emporio/compras/notas/" + ID1)
confere("o painel Lancar abre", abrir("Lançar", "Itens da nota"), "")
abertos = [n for n in range(1, 12) if item_aberto(n)]
confere("CFOP 6102 ja vem resolvido: os 11 itens vem recolhidos", abertos == [], abertos)
confere("o item recolhido mostra destino, NCM e CFOP", "Uso e consumo" in (js(item(1) + ".innerText") or "") and "CFOP 6102" in (js(item(1) + ".innerText") or ""), js(item(1) + ".innerText"))
abrir_item(3)
CINCO = ["Uso e consumo", "Matéria-prima", "Mercadoria para revenda", "Prestação de serviço", "Outra despesa"]
_abrir_select("document.querySelector('[role=dialog] button[aria-label=\\'Destino do item 3\\']')")
time.sleep(0.6)
opcoes_nfe = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())") or []
confere("a NF-e continua com os cinco destinos", opcoes_nfe == CINCO, opcoes_nfe)
foto("nfe-cinco-destinos")
press_key("Escape")
time.sleep(0.6)
confere("troca o item 3 para ST", marcar_classe(3, "st"), "")
confere("aplica a todos", aplicar_a_todos(3), "")
time.sleep(0.8)
abrir_item(9)
confere("o item 9 ficou Uso e consumo ST", destino_atual(9) == "Uso e consumo" and bool(js("(document.querySelector('[role=dialog] input[name=item-9-classe][value=st]') || {}).checked")), destino_atual(9))
confere("o CFOP de entrada sugerido para ST e o 2.407", "CFOP de entrada sugerido: 2.407" in painel(), "")
confere("o resumo soma os 11 itens", "11 itens: 11 de uso e consumo (R$ 110,00)" in painel(), painel()[-400:])
foto("lancar-11-itens")
enviar_painel()
esperar(lambda: erro_do_campo("Centro de custo da despesa"), 20)
confere("sem centro: a recusa fica embaixo do campo", erro_do_campo("Centro de custo da despesa") == "Escolha o centro de custo da despesa.", erro_do_campo("Centro de custo da despesa"))
confere("escolhe o centro errado, de proposito", escolher_centro("Centro errado ND") is True, "")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
enviar_painel()
esperar(lambda: not painel_aberto(), 60)
n = nota(ID1)
confere("a nota ficou lancada como despesa", n.get("status") == "lancada" and n.get("launched_as") == "despesa", [n.get("status"), n.get("launched_as"), painel()[-300:]])
contas = (n.get("launch") or {}).get("entries") or []
confere("uma conta so, de R$ 110,00", len(contas) == 1 and contas[0]["amount"] == 110, contas)
confere("a ficha mostra a classe do item", bool(esperar(lambda: "PRODUTO USO E CONSUMO ST" in pagina(), 30)), pagina()[:600])

# --- 3 ---------------------------------------------------------------------------------
passo("3. Corrigir lancamento")
confere("o painel Corrigir lancamento abre", abrir("Corrigir lançamento", "Motivo"), "")
enviar_painel()
esperar(lambda: erro_do_campo("Motivo"), 15)
confere("sem motivo: a recusa fica embaixo do campo", erro_do_campo("Motivo") == "Diga o motivo da correção.", erro_do_campo("Motivo"))
preencher("Motivo", "centro de custo errado")
foto("corrigir")
enviar_painel()
esperar(lambda: not painel_aberto(), 60)
n = nota(ID1)
confere("a nota voltou para pendente", n.get("status") == "pendente" and not n.get("launch"), [n.get("status"), painel()[-300:]])
confere("a tela mostra o botao Lancar de novo", bool(esperar(lambda: js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Lançar')"), 30)), "")

# --- 4 ---------------------------------------------------------------------------------
passo("4. Lancar de novo, com o centro certo")
ir("/emporio/compras/notas/" + ID1)
abrir("Lançar", "Itens da nota")
confere("as escolhas voltam preenchidas (11 de uso e consumo)", "11 itens: 11 de uso e consumo (R$ 110,00)" in painel(), painel()[-400:])
abrir_item(9)
confere("a classe ST tambem volta", bool(js("(document.querySelector('[role=dialog] input[name=item-9-classe][value=st]') || {}).checked")), "")
confere("escolhe o centro certo", escolher_centro("Centro certo ND") is True, "")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
enviar_painel()
esperar(lambda: not painel_aberto(), 60)
n = nota(ID1)
contas = (n.get("launch") or {}).get("entries") or []
confere("lancada de novo, com uma conta viva de R$ 110,00", n.get("status") == "lancada" and len(contas) == 1 and contas[0]["status"] == "pending" and contas[0]["amount"] == 110, contas)
ir("/emporio/financeiro/pagar")
confere("o A pagar mostra a conta da nota uma vez so", pagina().count("NF 7001") == 1, pagina().count("NF 7001"))

# --- 5 ---------------------------------------------------------------------------------
passo("5. Materia-prima: busca sem acento e insumo criado pela nota")
ir("/emporio/compras/notas/" + ID2)
abrir("Lançar", "Itens da nota")
confere("o item 1 vira Materia-prima", destino(1, "Matéria-prima") is True, destino_atual(1))
confere("aplica a todos", aplicar_a_todos(1), "")
time.sleep(0.8)
confere("o item 2 tambem", destino_atual(2) == "Matéria-prima", destino_atual(2))
js("document.querySelector('[role=dialog] button[data-produto-do-item=\\'1\\']').click()")
time.sleep(0.8)
js("(() => { const el = document.querySelector('[role=dialog] input[aria-label=\\'Pesquisar produto pelo nome\\']'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'oleo hid'); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
time.sleep(0.8)
achados = js("Array.from(document.querySelectorAll('[role=dialog] [aria-label=Produtos] [role=option]')).map(o => o.innerText.trim())")
confere("a busca 'oleo hid' acha Óleo hidráulico ND, e so ele", achados == ["Óleo hidráulico ND"], achados)
js("document.querySelector('[role=dialog] [aria-label=Produtos] [role=option]').click()")
time.sleep(0.6)
confere("o item 1 ficou com o produto", produto_do_item(1) == "Óleo hidráulico ND", produto_do_item(1))
js("Array.from(" + item(2) + ".querySelectorAll('button')).find(b => b.innerText.trim() === 'Criar produto').click()")
esperar(lambda: n_paineis() == 2, 30)
time.sleep(1.0)
confere("o painel avisa que nasce como materia-prima", "Nasce como matéria-prima e não aparece no Vender." in painel(), painel()[:400])
_CAMPO = "(() => { const d = " + _ULTIMO + "; const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === %s); return l && document.getElementById(l.htmlFor); })()"
for rotulo, opcao in (("Categoria", "Sementes"), ("Unidade-base", "Unidade")):
    _abrir_select(_CAMPO % repr(rotulo))
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === " + repr(opcao) + ")")
    if xy:
        click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
js("(() => { const d = " + _ULTIMO + "; d.querySelector('button[type=submit]').click(); })()")
confere("criou e ligou ao item 2", bool(esperar(lambda: n_paineis() == 1 and produto_do_item(2) == "Embalagem vazia ND", 60)), [n_paineis(), produto_do_item(2), painel()[-300:]])
confere("so materia-prima: o centro de custo nem aparece", "Centro de custo da despesa" not in painel(), "")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
foto("materia-prima")
enviar_painel()
esperar(lambda: not painel_aberto(), 60)
n = nota(ID2)
compra = (n.get("launch") or {}).get("purchase") or {}
confere("a nota gerou compra de R$ 50,00", n.get("launched_as") == "compra" and compra.get("total") == 50, [n.get("launched_as"), compra, painel()[-300:]])
r = api("GET", "/api/v1/emporio/products?q=Embalagem%20vazia")
dados = ((r or {}).get("body") or {}).get("data") or []
if isinstance(dados, dict):
    dados = dados.get("items") or dados.get("products") or []
confere("o produto criado e materia-prima", len(dados) == 1 and dados[0].get("kind") == "materia_prima" and dados[0].get("is_supply") is True, dados[:1])

# --- 6 ---------------------------------------------------------------------------------
passo("6. CT-e pelo mesmo Importar")
ir("/emporio/compras/notas")
confere("o painel Importar abre e cita o CT-e", abrir("Importar XML", "Arquivo XML da nota") and "CT-e" in painel(), painel()[:300])
raiz = cdp("DOM.getDocument", depth=0)["root"]["nodeId"]
no = cdp("DOM.querySelector", nodeId=raiz, selector="[role=dialog] input[type=file]")["nodeId"]
cdp("DOM.setFileInputFiles", files=[os.path.join(PASTA, "cte.xml")], nodeId=no)
time.sleep(0.8)
enviar_painel()
esperar(lambda: "/notas/" in (js("location.pathname") or ""), 60)
time.sleep(2.0)
confere("abre a ficha do CT-e", titulo_da_tela() == "CT-e 456, série 1", [titulo_da_tela(), painel()[-300:]])
confere("diz quem paga o frete e a observacao", "Tomador do frete: ND Empresa (destinatário)" in pagina() and "Frete de teste ND" in pagina(), pagina()[:1200])
IDC = (js("location.pathname") or "").split("/")[-1]
foto("cte-ficha")
abrir("Lançar", "Itens da nota")
confere("o titulo do painel fala em CT-e", "Lançar o CT-e 456" in painel(), painel()[:120])
FRETE = "Prestação de serviço de transporte"


def cte_tem_destino_fixo(momento):
    """O destino do CT-e e texto: sem lista, classe, produto nem Aplicar a todos, e sem a linha de NCM e CFOP."""
    abrir_item(1)
    bloco = (js(item(1) + ".innerText") or "").replace(NBSP, " ")
    confere(momento + ": o destino e o texto " + FRETE, FRETE in bloco, bloco)
    controles = js("(() => { const b = " + item(1) + "; return { lista: !!b.querySelector('button[aria-label^=\\'Destino do item\\']'), combo: b.querySelectorAll('[role=combobox]').length, radios: b.querySelectorAll('input[type=radio]').length, produto: !!b.querySelector('[data-produto-do-item]') }; })()")
    confere(momento + ": sem lista, classe nem produto", controles == {"lista": False, "combo": 0, "radios": 0, "produto": False}, controles)
    confere(momento + ": sem Aplicar a todos, Outra despesa, NCM e CFOP", not any(t in bloco for t in ("Aplicar a todos", "Outra despesa", "NCM", "CFOP")), bloco)
    confere(momento + ": o resumo fala em prestacao de servico de transporte", "1 item: 1 de prestação de serviço de transporte (R$ 350,75)" in painel(), painel()[-400:])


cte_tem_destino_fixo("CT-e novo")
foto("cte-lancar")
escolher_centro("Centro certo ND")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
enviar_painel()
esperar(lambda: not painel_aberto(), 60)
contas = (nota(IDC).get("launch") or {}).get("entries") or []
confere("a conta nasce como CT-e 456, de R$ 350,75", len(contas) == 1 and contas[0]["description"] == "CT-e 456" and contas[0]["amount"] == 350.75, contas)
gravado = ((nota(IDC).get("items") or [{}])[0].get("chosen")) or {}
confere("gravou despesa com a classe servico", gravado.get("destination") == "despesa" and gravado.get("consumption_class") == "servico", gravado)
confere("a pagina lancada mostra " + FRETE, bool(esperar(lambda: FRETE in pagina(), 30)), pagina()[:1500])
confere("a pagina do CT-e continua com a coluna CFOP", "CFOP" in pagina().upper(), "")

# Foco 5: um CT-e lancado antes desta entrega, como "Uso e consumo" Tributado.
antes_disto = subprocess.run("npx tsx scripts/_cenario-emporio-notas-destinos.ts --legado " + IDC, shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario pos o CT-e como antes", antes_disto.returncode == 0, (antes_disto.stdout or "")[-200:] + (antes_disto.stderr or "")[-300:])
gravado = ((nota(IDC).get("items") or [{}])[0].get("chosen")) or {}
confere("no banco esta despesa tributado", gravado.get("consumption_class") == "tributado", gravado)
ir("/emporio/compras/notas/" + IDC)
confere("CT-e antigo: a pagina abre com o rotulo novo", bool(esperar(lambda: FRETE in pagina(), 30)) and "Uso e consumo" not in pagina() and "Tributado" not in pagina(), pagina()[:1500])
foto("cte-antigo")
confere("CT-e antigo: Corrigir lancamento abre", abrir("Corrigir lançamento", "Motivo"), "")
preencher("Motivo", "lancado antes dos ajustes")
enviar_painel()
esperar(lambda: not painel_aberto(), 60)
confere("CT-e antigo: voltou para pendente", nota(IDC).get("status") == "pendente", nota(IDC).get("status"))
ir("/emporio/compras/notas/" + IDC)
abrir("Lançar", "Itens da nota")
cte_tem_destino_fixo("CT-e antigo corrigido")
escolher_centro("Centro certo ND")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
enviar_painel()
confere("CT-e antigo: o Lancar passa (o painel fecha)", bool(esperar(lambda: not painel_aberto(), 60)), painel()[-400:])
contas = (nota(IDC).get("launch") or {}).get("entries") or []
gravado = ((nota(IDC).get("items") or [{}])[0].get("chosen")) or {}
confere("CT-e antigo: lancado de novo, com a classe servico, uma conta de R$ 350,75", nota(IDC).get("status") == "lancada" and len(contas) == 1 and contas[0]["amount"] == 350.75 and gravado.get("consumption_class") == "servico", [contas, gravado])
fornecedor = (nota(IDC).get("supplier") or {}).get("id", "")
ir("/emporio/compras/notas")
linha = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('456/1')); return tr ? tr.innerText : ''; })()") or ""
confere("a lista marca o CT-e", "CT-e" in linha, linha)
ir("/emporio/fornecedores/" + fornecedor)
confere("a ficha da transportadora mostra CT-e 456, e nao NF 456", "CT-e 456" in pagina() and "NF 456" not in pagina(), pagina()[:900])

# --- 7 ---------------------------------------------------------------------------------
passo("7. Celular (390 px)")
largura(390, 844)
SOBRA = "document.documentElement.scrollWidth - window.innerWidth"
ir("/emporio/compras/notas/" + ID1)
confere("a ficha lancada nao rola de lado", (js(SOBRA) or 0) <= 0, js(SOBRA))
foto("celular-ficha")
confere("o Corrigir lancamento tambem abre no celular", abrir("Corrigir lançamento", "Motivo"), "")
fechar_de_cima()
ir("/emporio/compras/notas/" + ID2)
abrir("Corrigir lançamento", "Motivo")
preencher("Motivo", "prova no celular")
enviar_painel()
esperar(lambda: not painel_aberto(), 60)
ir("/emporio/compras/notas/" + ID2)
abrir("Lançar", "Itens da nota")
destino(1, "Uso e consumo")
time.sleep(0.6)
sobra_do_painel = js("(() => { const d = " + _ULTIMO + "; return Math.max(0, ...[d, ...d.querySelectorAll('div,form')].filter(e => getComputedStyle(e).overflowX !== 'visible').map(e => e.scrollWidth - e.clientWidth)); })()")
confere("o painel de lancar nao rola de lado", (sobra_do_painel or 0) <= 1, sobra_do_painel)
foto("celular-lancar")
cdp("Emulation.clearDeviceMetricsOverride")

# --- 8 ---------------------------------------------------------------------------------
passo("8. Brinde fora do total da nota")
largura(1280)
ir("/emporio/compras/notas")
ID3 = id_da_nota(7003)
ir("/emporio/compras/notas/" + ID3)
confere("o painel Lancar abre", abrir("Lançar", "Itens da nota"), "")
abrir_item(1)
abrir_item(2)
confere("o item 2 avisa que nao e pago", "não compõe o total da nota e não é pago" in (js(item(2) + ".innerText") or ""), js(item(2) + ".innerText"))
confere("item 1 como Materia-prima", destino(1, "Matéria-prima") is True, destino_atual(1))
confere("aplica a todos", aplicar_a_todos(1), "")
time.sleep(0.8)
abrir_item(2)
confere("o brinde foi para Bonificacao", destino_atual(2) == "Bonificação", destino_atual(2))
confere("item 1 como Uso e consumo", destino(1, "Uso e consumo") is True and marcar_classe(1, "tributado"), destino_atual(1))
confere("aplica a todos de novo", aplicar_a_todos(1), "")
time.sleep(0.8)
abrir_item(2)
confere("com Uso e consumo o brinde acompanha", destino_atual(2) == "Uso e consumo", destino_atual(2))
confere("o a pagar e so o do item pago", "A pagar: R$ 100,00" in painel(), painel()[-700:])
foto("brinde-fora-do-total")
confere("escolhe o centro", escolher_centro("Centro certo ND") is True, "")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
enviar_painel()
esperar(lambda: not painel_aberto(), 60)
n = nota(ID3)
contas = (n.get("launch") or {}).get("entries") or []
confere("lancou uma conta so, de R$ 100,00", n.get("status") == "lancada" and len(contas) == 1 and contas[0]["amount"] == 100, [n.get("status"), contas, painel()[-300:]])

passo("Fim. Limpa o cenario")
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-notas-destinos.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario foi limpo", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
fim()
