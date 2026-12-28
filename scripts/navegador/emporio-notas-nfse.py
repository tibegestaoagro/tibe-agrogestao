# Validacao viva da nota de servico (NFS-e) e do destino fixo (Q571 a Q584), pelas telas, com documentos INVENTADOS:
#
#   1. Importar o XML assinado: a ficha abre como NFS-e, sem CFOP, com o aviso do portal nacional; a lista marca NFS-e
#   2. Lancar: o destino e o texto "Prestacao de servico", sem lista, classe, produto nem Aplicar a todos
#   3. lancar a prazo, conta a pagar no fornecedor, selo na ficha, Corrigir lancamento volta a pendente
#   4. nota com retencao (pessoa fisica, com BOM): "Descontos e retencoes: R$ 61,50"; o a pagar e o liquido; celular
#   5. assinatura de fora do pacote: recusa e oferece o aceite
#   6. Bipar uma chave de 50: recusa no campo
#
# cenario: scripts/_cenario-emporio-nfse.ts
# sessao: dono ns-dono@teste.local
import base64
import json
import os
import subprocess
import tempfile

NBSP = chr(160)
PASTA = os.path.join(tempfile.gettempdir(), "tibe-nfse")
FOTOS = os.environ.get("TIBE_FOTOS", "")
with open(os.path.join(PASTA, "chaves.json"), encoding="utf-8") as f:
    CHAVES = json.load(f)

_ULTIMO = "(() => { const ds = document.querySelectorAll('[role=dialog]'); return ds[ds.length - 1]; })()"
SERVICO = "Prestação de serviço"


def pagina():
    return (js("(document.querySelector('main') || document.body).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = " + _ULTIMO + "; return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def abrir(rotulo, texto):
    clicar(rotulo)
    ok = bool(esperar(lambda: texto in painel(), 40))
    time.sleep(1.2)
    return ok


def fechar():
    js("(() => { const d = " + _ULTIMO + "; const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    return bool(esperar(lambda: not painel_aberto(), 15))


def item(numero):
    return "document.querySelector('[role=dialog] [data-item=\\'" + str(numero) + "\\']')"


def abrir_item(numero):
    fechado = js("(() => { const b = " + item(numero) + "; const g = b && b.querySelector('button[aria-expanded]'); return !!g && g.getAttribute('aria-expanded') === 'false'; })()")
    if fechado:
        js(item(numero) + ".querySelector('button[aria-expanded]').click()")
        time.sleep(0.6)


def escolher_centro(nome):
    r = js("(() => { const d = " + _ULTIMO + "; const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Centro de custo da despesa'); const b = l && document.getElementById(l.htmlFor); if (!b) return 'SEM CAMPO'; b.click(); return true; })()")
    if r is not True:
        return r
    time.sleep(0.8)
    ok = js("(() => { const o = Array.from(document.querySelectorAll('[role=listbox] [role=option]')).find(x => x.innerText.includes(" + repr(nome) + ")); if (!o) return false; o.click(); return true; })()")
    time.sleep(0.8)
    return True if ok else "SEM OPCAO"


def nota(nid):
    return ((api("GET", "/api/v1/emporio/received-invoices/" + nid) or {}).get("body") or {}).get("data") or {}


def foto(nome):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        dados = cdp("Page.captureScreenshot", format="png")["data"]
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(dados))


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.0)


def escolher_arquivo(nome):
    raiz = cdp("DOM.getDocument", depth=0)["root"]["nodeId"]
    no = cdp("DOM.querySelector", nodeId=raiz, selector="[role=dialog] input[type=file]")["nodeId"]
    cdp("DOM.setFileInputFiles", files=[os.path.join(PASTA, nome)], nodeId=no)
    time.sleep(0.8)


def importar(nome):
    """Importa pela tela e devolve o id da nota que abriu ('' se nao abriu)."""
    ir("/emporio/compras/notas")
    if not abrir("Importar XML", "Arquivo XML da nota"):
        return ""
    escolher_arquivo(nome)
    enviar_painel()
    esperar(lambda: "/notas/" in (js("location.pathname") or "") or erro_do_campo("Arquivo XML da nota"), 60)
    if "/notas/" not in (js("location.pathname") or ""):
        print("  recusa: " + erro_do_campo("Arquivo XML da nota"))
        return ""
    time.sleep(3.0)
    return (js("location.pathname") or "").split("/")[-1]


def destino_fixo(momento, valor):
    abrir_item(1)
    bloco = (js(item(1) + ".innerText") or "").replace(NBSP, " ")
    confere(momento + ": o destino e o texto " + SERVICO, SERVICO in bloco and "transporte" not in bloco, bloco)
    controles = js("(() => { const b = " + item(1) + "; return { lista: !!b.querySelector('button[aria-label^=\\'Destino do item\\']'), combo: b.querySelectorAll('[role=combobox]').length, radios: b.querySelectorAll('input[type=radio]').length, produto: !!b.querySelector('[data-produto-do-item]') }; })()")
    confere(momento + ": sem lista, classe nem produto", controles == {"lista": False, "combo": 0, "radios": 0, "produto": False}, controles)
    confere(momento + ": sem Aplicar a todos, Outra despesa, NCM e CFOP", not any(t in bloco for t in ("Aplicar a todos", "Outra despesa", "NCM", "CFOP")), bloco)
    confere(momento + ": o resumo fala em prestacao de servico", "1 item: 1 de prestação de serviço (" + valor + ")" in painel(), painel()[-400:])


entrar("dono")
largura(1280)

# --- 1 ---------------------------------------------------------------------------------
passo("1. Importar o XML da nota de servico")
ir("/emporio/compras/notas")
confere("a ajuda da lista fala em NFS-e", tem_com_ajuda("notas de serviço (NFS-e) dos prestadores"), "")
confere("o painel Importar abre e cita a NFS-e", abrir("Importar XML", "Arquivo XML da nota") and "NFS-e (nota de serviço)" in painel(), painel()[:600])
foto("importar")
fechar()
ID = importar("nfse.xml")
confere("a NFS-e entra e abre a ficha", bool(ID) and titulo_da_tela() == "NFS-e 1234, série 900", titulo_da_tela())
confere("o aviso de cancelamento fala no portal nacional da NFS-e", tem_com_ajuda("portal nacional da NFS-e") and not tem_com_ajuda("portal da NF-e"), pagina()[:600])
colunas = js("Array.from(document.querySelectorAll('main th')).map(t => t.innerText.trim().toUpperCase())") or []
confere("a pagina nao tem a coluna CFOP", "DESCRIÇÃO" in colunas and "CFOP" not in colunas, colunas)
confere("sem selo de assinatura nao oficial", "assinatura não oficial" not in pagina().lower(), "")
confere("as informacoes dizem o valor liquido e nao falam em retencao", "Valor líquido: R$ 480,00" in pagina() and "Descontos e retenções" not in pagina(), pagina()[:1500])
foto("ficha-pendente")
ir("/emporio/compras/notas")
linha = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('1234/900')); return tr ? tr.innerText : ''; })()") or ""
confere("a lista marca NFS-e, e nao CT-e", "NFS-e" in linha and "CT-e" not in linha, linha)
foto("lista")

# --- 2 ---------------------------------------------------------------------------------
passo("2. Lancar: o destino nao e escolha")
ir("/emporio/compras/notas/" + ID)
confere("o painel Lancar abre", abrir("Lançar", "Itens da nota"), "")
confere("o titulo do painel fala em NFS-e", "Lançar a NFS-e 1234" in painel(), painel()[:120])
destino_fixo("NFS-e nova", "R$ 480,00")
foto("lancar")

# --- 3 ---------------------------------------------------------------------------------
passo("3. Lancar a prazo, ficha do fornecedor e Corrigir lancamento")
confere("escolhe o centro", escolher_centro("Centro de servicos NS") is True, "")
escolher("Pagamento", "Parcelas")
time.sleep(0.6)
enviar_painel()
confere("o painel fecha", bool(esperar(lambda: not painel_aberto(), 60)), painel()[-400:])
n = nota(ID)
contas = (n.get("launch") or {}).get("entries") or []
confere("uma conta so, NFS-e 1234, de R$ 480,00", n.get("status") == "lancada" and len(contas) == 1 and contas[0]["description"] == "NFS-e 1234" and contas[0]["amount"] == 480, [n.get("status"), contas])
gravado = ((n.get("items") or [{}])[0].get("chosen")) or {}
confere("gravou despesa com a classe servico", gravado.get("destination") == "despesa" and gravado.get("consumption_class") == "servico", gravado)
confere("a pagina mostra o lancamento com " + SERVICO, bool(esperar(lambda: "O que a nota gerou" in pagina() and SERVICO in pagina(), 30)), pagina()[:1500])
foto("ficha-lancada")
fornecedor = (n.get("supplier") or {}).get("id", "")
ir("/emporio/fornecedores/" + fornecedor)
confere("a ficha do prestador mostra a NFS-e 1234, e nao NF 1234", "NFS-e 1234" in pagina() and "NF 1234" not in pagina(), pagina()[:1200])
selo = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('NFS-e 1234') && r.innerText.includes(" + repr(SERVICO) + ")); return tr ? tr.innerText : ''; })()") or ""
confere("o selo da nota lancada e " + SERVICO, bool(selo), pagina()[:1500])
foto("fornecedor")
ir("/emporio/financeiro/pagar")
confere("o A pagar mostra a conta NFS-e 1234 uma vez", pagina().count("NFS-e 1234") == 1, pagina().count("NFS-e 1234"))
foto("a-pagar")
ir("/emporio/compras/notas/" + ID)
confere("o painel Corrigir lancamento abre", abrir("Corrigir lançamento", "Motivo"), "")
preencher("Motivo", "prova da nota de servico")
enviar_painel()
esperar(lambda: not painel_aberto(), 60)
n = nota(ID)
confere("a nota voltou para pendente", n.get("status") == "pendente" and not n.get("launch"), n.get("status"))
ir("/emporio/compras/notas/" + ID)
confere("depois de corrigir continua NFS-e e Lancar abre", titulo_da_tela() == "NFS-e 1234, série 900" and abrir("Lançar", "Itens da nota"), titulo_da_tela())
destino_fixo("NFS-e corrigida", "R$ 480,00")
fechar()

# --- 4 ---------------------------------------------------------------------------------
passo("4. Nota com retencao, pessoa fisica, com BOM; e no celular")
IDR = importar("retencao.xml")
confere("a nota com retencao entra", bool(IDR) and titulo_da_tela() == "NFS-e 1235, série 900", titulo_da_tela())
confere("Informacoes da nota: Descontos e retencoes: R$ 61,50", "Informações da nota" in pagina() and "Descontos e retenções: R$ 61,50" in pagina(), pagina()[:1500])
descricao = ((nota(IDR).get("items") or [{}])[0].get("description")) or ""
confere("a descricao do item fica em uma linha de ate 120", 0 < len(descricao) <= 120 and "\n" not in descricao, len(descricao))
foto("retencao")
largura(390, 844)
SOBRA = "document.documentElement.scrollWidth - window.innerWidth"
ir("/emporio/compras/notas/" + IDR)
confere("a ficha nao rola de lado no celular", (js(SOBRA) or 0) <= 0, js(SOBRA))
confere("o painel Lancar abre no celular", abrir("Lançar", "Itens da nota"), "")
destino_fixo("celular", "R$ 938,50")
sobra = js("(() => { const d = " + _ULTIMO + "; return Math.max(0, ...[d, ...d.querySelectorAll('div,form')].filter(e => getComputedStyle(e).overflowX !== 'visible').map(e => e.scrollWidth - e.clientWidth)); })()")
confere("o painel de lancar nao rola de lado", (sobra or 0) <= 1, sobra)
foto("celular-lancar")
escolher_centro("Centro de servicos NS")
escolher("Pagamento", "Parcelas")
time.sleep(0.8)
foto("celular-lancar-fim")
enviar_painel()
confere("lancou no celular", bool(esperar(lambda: not painel_aberto(), 60)), painel()[-400:])
contas = (nota(IDR).get("launch") or {}).get("entries") or []
confere("o a pagar e o liquido, R$ 938,50", len(contas) == 1 and contas[0]["amount"] == 938.5, contas)
cdp("Emulation.clearDeviceMetricsOverride")
largura(1280)

# --- 5 ---------------------------------------------------------------------------------
passo("5. Assinatura de fora do pacote")
confere("a nota assinada por fora nao entra direto", importar("fora.xml") == "", "")
recusa = erro_do_campo("Arquivo XML da nota")
confere("a recusa fala na assinatura do sistema nacional, no campo", "não traz a assinatura do sistema nacional da NFS-e" in recusa, recusa)
confere("oferece Aceitar mesmo assim, e nao o aceite sem assinatura", "Aceitar mesmo assim" in painel() and "sem a assinatura" not in painel().lower(), painel())
foto("nao-oficial")
fechar()

# --- 6 ---------------------------------------------------------------------------------
passo("6. Bipar uma chave de 50")
ir("/emporio/compras/notas")
confere("o painel Bipar abre", abrir("Bipar", "Chave de acesso"), "")
preencher("Chave de acesso", CHAVES["nfse"])
enviar_painel()
FRASE = "Esta é a chave de uma nota de serviço (NFS-e). Importe o XML dela em Importar XML."
esperar(lambda: erro_do_campo("Chave de acesso"), 40)
confere("a recusa fica embaixo do campo, com a frase", erro_do_campo("Chave de acesso") == FRASE, erro_do_campo("Chave de acesso"))
confere("nao oferece Digitar", "Digitar esta nota" not in painel(), painel())
foto("bipar-50")
fechar()

passo("Fim. Limpa o cenario")
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-nfse.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario foi limpo", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
fim()
