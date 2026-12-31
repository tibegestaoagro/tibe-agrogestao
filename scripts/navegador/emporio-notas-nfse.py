# Validacao viva da nota de servico (NFS-e) e do destino fixo (Q571 a Q584), pelas telas, com documentos INVENTADOS:
#
#   1. Importar o XML assinado: a ficha abre como NFS-e, sem CFOP, com o aviso do portal nacional; a lista marca NFS-e
#   2. Lancar: o destino e o texto "Prestacao de servico", sem lista, classe, produto nem Aplicar a todos
#   3. lancar a prazo, conta a pagar no fornecedor, selo na ficha, Corrigir lancamento volta a pendente
#   4. nota com retencao (pessoa fisica, com BOM): "Descontos e retencoes: R$ 61,50"; o a pagar e o liquido; celular
#   5. assinatura de fora do pacote: recusa e oferece o aceite
#   6. Bipar uma chave de 50 nova: o formulario "Digitar a nota de servico" abre por cima; foco, Esc, reabrir
#   7. recusas no campo (vazios, data futura, liquido zero) sem perder o digitado; guardar; ficha, lista, lancar,
#      conta a pagar pelo liquido; bipar de novo abre a nota
#   8. leitor de QR Code (endereco inteiro e Enter), chave repetida com "Abrir a nota", prestador ja cadastrado,
#      busca do prestador com falha, CPF; "Lancar nota impressa" recusa a chave de 50
#   9. celular (390 px) e os links do Manual
#
# cenario: scripts/_cenario-emporio-nfse.ts
# sessao: dono ns-dono@teste.local
import base64
import datetime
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
sobra = js("(() => { const d = " + _ULTIMO + "; if (!d) return 9999; return Math.max(0, ...[d, ...d.querySelectorAll('div,form')].filter(e => getComputedStyle(e).overflowX !== 'visible').map(e => e.scrollWidth - e.clientWidth)); })()")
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

# --- 6 a 9 --- a nota de servico sem XML (Q689). Os paineis se empilham: tudo aqui fala com o dialogo de CIMA
# (o `preencher`, o `erro_do_campo` e o `enviar_painel` da lib pegam o primeiro dialogo, o do Bipar).
TITULO_FORM = "Digitar a nota de serviço"
AVISO_FICHA = "Esta nota de serviço foi digitada à mão. O Tibé não a conferiu com o XML: confira os valores com a NFS-e antes de lançar."
AVISO_PREFEITURA = "O Tibé não conferiu esta nota com a prefeitura e não sabe se ela foi cancelada. Na dúvida, consulte a nota no portal da NFS-e ou no site da prefeitura."
FRASE_SEM_VALORES = "A chave traz só a identificação da nota, e não os valores."


def dialogos():
    return js("document.querySelectorAll('[role=dialog]').length") or 0


def titulo_do_topo():
    return (js("(() => { const d = " + _ULTIMO + "; const h = d && d.querySelector('h2'); return h ? h.innerText.trim() : ''; })()") or "")


def _campo_topo(rotulo):
    return "(() => { const d = " + _ULTIMO + "; const l = d && Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l ? document.getElementById(l.htmlFor) : null; })()"


def preencher_topo(rotulo, valor):
    return js("(() => { const el = " + _campo_topo(rotulo) + "; if (!el) return 'SEM CAMPO'; const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def valor_topo(rotulo):
    return js("(() => { const el = " + _campo_topo(rotulo) + "; return el ? el.value : 'SEM CAMPO'; })()")


def erro_topo(rotulo):
    return js("(() => { const el = " + _campo_topo(rotulo) + "; if (!el || el.getAttribute('aria-invalid') !== 'true') return ''; return (el.getAttribute('aria-describedby') || '').split(' ').map(i => (document.getElementById(i) || {}).innerText || '').join(' ').trim() || 'invalido sem texto'; })()") or ""


def obrigatorio_topo(rotulo):
    return js("(() => { const d = " + _ULTIMO + "; const l = d && Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l ? l.innerText.includes('*') : null; })()")


def enviar_topo():
    b = "(() => { const d = " + _ULTIMO + "; return d && d.querySelector('button[type=submit]'); })()"
    esperar(lambda: js("(() => { const x = " + b + "; return !x || !x.disabled; })()"), 20)
    js("(() => { const x = " + b + "; if (x) x.click(); })()")


def tecla(key, code, vk, text=""):
    cdp("Input.dispatchKeyEvent", type="keyDown" if text else "rawKeyDown", key=key, code=code, windowsVirtualKeyCode=vk, text=text)
    cdp("Input.dispatchKeyEvent", type="keyUp", key=key, code=code, windowsVirtualKeyCode=vk)
    time.sleep(1.0)


def foco_no_topo():
    return js("(() => { const d = " + _ULTIMO + "; const a = document.activeElement; if (!a) return 'NADA'; const l = a.id && document.querySelector('label[for=\\'' + a.id + '\\']'); return (d && d.contains(a) ? 'topo|' : 'fora|') + a.tagName + '|' + (l ? l.innerText.replace('*','').trim() : (a.getAttribute('aria-label') || a.innerText || '')); })()") or ""


def em_grupos(chave):
    return " ".join(chave[i:i + 4] for i in range(0, len(chave), 4))


def bipar(texto, enter=False):
    """Abre o Bipar na lista, poe o texto e envia (pelo botao, ou por Enter como o leitor faz)."""
    ir("/emporio/compras/notas")
    abrir("Bipar", "Chave de acesso")
    preencher("Chave de acesso", texto)
    if enter:
        js("(() => { const i = document.querySelector('[role=dialog] input'); i.focus(); })()")
        tecla("Enter", "Enter", 13, "\r")
    else:
        enviar_painel()


def formulario_abriu():
    ok = bool(esperar(lambda: dialogos() == 2 and titulo_do_topo() == TITULO_FORM, 60))
    time.sleep(1.5)
    return ok


def escolher_empresa_no_topo():
    b = _campo_topo("Empresa que recebeu")
    xy = js("(() => { const el = " + b + "; if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
    if not xy:
        return "SEM CAMPO"
    click_at_xy(xy[0], xy[1])
    time.sleep(1.0)
    opcao = js("(() => { const o = Array.from(document.querySelectorAll('[role=option]')).find(x => x.innerText.trim().startsWith('NS Empresa')); if (!o) return null; const r = o.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
    if not opcao:
        return "SEM OPCAO"
    click_at_xy(opcao[0], opcao[1])
    time.sleep(1.0)
    return ((js("(() => { const el = " + b + "; return el ? el.innerText : ''; })()") or "").startswith("NS Empresa"))


def preencher_o_resto(descricao="Conserto inventado da balanca", valor="500,00", emissao="2026-11-15"):
    preencher_topo("Data de emissão", emissao)
    preencher_topo("Descrição do serviço", descricao)
    preencher_topo("Valor do serviço (R$)", valor)


def formatado(doc):
    if len(doc) == 11:
        return doc[:3] + "." + doc[3:6] + "." + doc[6:9] + "-" + doc[9:]
    return doc[:2] + "." + doc[2:5] + "." + doc[5:8] + "/" + doc[8:12] + "-" + doc[12:]


def inscricao(chave):
    """O documento do prestador dentro da chave de 50 (posicoes 9 a 23); CPF quando o tipo (posicao 8) e 1."""
    doc = chave[9:23]
    return doc[3:] if chave[8] == "1" else doc


passo("6. Bipar uma chave de 50 nova: o formulario abre por cima")
CH = CHAVES["nfse"]
bipar(em_grupos(CH))
confere("o painel 'Digitar a nota de servico' abre sozinho sobre o Bipar (2 paineis)", formulario_abriu(), [dialogos(), titulo_do_topo()])
foto("nfse-aberto")
t = painel()
confere("a descricao do painel", "Digite os dados como estão na NFS-e. A nota entra como pendente e não cria nada até ser lançada." in t, t[:400])
confere("o quadro diz o prestador (CNPJ da chave), a nota n 7999 e Sao Paulo, 11/2026", formatado(inscricao(CH)) in t and "nº 7999" in t and "São Paulo, 11/2026" in t, t[:500])
confere("nao manda usar Importar XML como recusa", "Importe o XML" not in t, t[:300])
confere("a chave vem so de leitura, em grupos", js("(() => { const el = " + _campo_topo("Chave de acesso") + "; return !!el && el.readOnly && el.value.replace(/\\s/g, '') === " + repr(CH) + "; })()"), valor_topo("Chave de acesso"))
foco = foco_no_topo()
confere("o foco fica no primeiro campo do painel de cima (a chave de acesso)", foco == "topo|TEXTAREA|Chave de acesso", foco)
confere("o prestador novo pede o nome, com asterisco", obrigatorio_topo("Nome do prestador") is True, painel()[:600])

tecla("Escape", "Escape", 27)
confere("Esc fecha so o painel de cima", bool(esperar(lambda: dialogos() == 1, 10)) and titulo_do_topo() == "Bipar a nota", [dialogos(), titulo_do_topo()])
t = painel()
confere("atras fica a frase, com Importar XML e Digitar esta nota", FRASE_SEM_VALORES in t and "Importar XML" in t and "Digitar esta nota" in t and erro_do_campo("Chave de acesso") == "", t)
foto("nfse-atras")
js("(() => { const d = " + _ULTIMO + "; const b = d && Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === 'Digitar esta nota'); if (b) b.click(); })()")
confere("Digitar esta nota reabre o formulario", formulario_abriu(), [dialogos(), titulo_do_topo()])

passo("7. Recusas no campo, guardar, ficha, lista, lancar")
confere("o campo de empresa vem vazio (duas empresas)", (js("(() => { const el = " + _campo_topo("Empresa que recebeu") + "; return el ? el.innerText.trim() : ''; })()") or "") == "Escolha", "")
enviar_topo()
esperar(lambda: erro_topo("Data de emissão"), 20)
erros = {r: erro_topo(r) for r in ("Empresa que recebeu", "Nome do prestador", "Data de emissão", "Descrição do serviço", "Valor do serviço (R$)")}
confere("vazio: empresa", erros["Empresa que recebeu"].startswith("Escolha a empresa que recebeu a nota."), erros)
confere("vazio: nome do prestador com CNPJ", "Informe o nome do prestador: este CNPJ ainda não está em Fornecedores." in erros["Nome do prestador"], erros)
confere("vazio: data, descricao e valor", "Informe a data de emissão da nota" in erros["Data de emissão"] and "Informe a descrição do serviço." in erros["Descrição do serviço"] and "O valor do serviço precisa ser um valor em reais" in erros["Valor do serviço (R$)"], erros)
confere("o campo de empresa funciona dentro do painel de cima", escolher_empresa_no_topo() is True, "")
preencher_topo("Nome do prestador", "Oficina Inventada NS Ltda")
# Hoje de Brasilia mais 30 dias: data fixa deixaria de ser futura e a nota seria guardada.
futura = (datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).date() + datetime.timedelta(days=30)).isoformat()
preencher_o_resto(emissao=futura)
enviar_topo()
esperar(lambda: erro_topo("Data de emissão"), 40)
confere("data futura: a recusa do servidor fica na data", "A data de emissão não pode ser futura." in erro_topo("Data de emissão"), erro_topo("Data de emissão"))
confere("a recusa do servidor nao fecha o painel nem apaga o digitado (o Bipar de tras nao reenvia)", dialogos() == 2 and valor_topo("Nome do prestador") == "Oficina Inventada NS Ltda" and valor_topo("Descrição do serviço") == "Conserto inventado da balanca", [dialogos(), valor_topo("Nome do prestador")])
preencher_topo("Data de emissão", "2026-11-15")
preencher_topo("Descontos e retenções (R$)", "500,00")
enviar_topo()
esperar(lambda: erro_topo("Valor do serviço (R$)"), 40)
confere("desconto igual ao valor: a recusa do liquido fica no valor do servico", "O valor líquido precisa ser maior que zero." in erro_topo("Valor do serviço (R$)"), erro_topo("Valor do serviço (R$)"))
preencher_topo("Descontos e retenções (R$)", "5x")
enviar_topo()
time.sleep(1.0)
confere("desconto ilegivel: recusado no campo, nao vira 'sem desconto'", "Descontos e retenções precisa ser um valor em reais" in erro_topo("Descontos e retenções (R$)") and dialogos() == 2, [erro_topo("Descontos e retenções (R$)"), valor_topo("Descontos e retenções (R$)")])
preencher_topo("Descontos e retenções (R$)", "50,00")
preencher_topo("Vencimento", "2027-01-20")
preencher_topo("Anotação", "Anotacao inventada")
foto("nfse-preenchido")
enviar_topo()
foi = bool(esperar(lambda: "/notas/" in (js("location.pathname") or "") and dialogos() == 0, 90))
time.sleep(3.0)
ID_DIG = (js("location.pathname") or "").split("/")[-1]
confere("guardar leva para a ficha", foi, [js("location.pathname"), painel()[-300:]])
foto("nfse-ficha")
confere("o titulo e 'NFS-e 7999', sem serie", titulo_da_tela() == "NFS-e 7999", titulo_da_tela())
confere("a ficha avisa que foi digitada a mao (texto de servico)", tem_com_ajuda(AVISO_FICHA), pagina()[:800])
confere("a ficha avisa da prefeitura", tem_com_ajuda(AVISO_PREFEITURA), pagina()[:800])
confere("a ficha nao fala em DANFE nem em Receita", not tem_com_ajuda("DANFE") and not tem_com_ajuda("Receita"), pagina()[:800])
p = pagina()
def selo(texto):
    # Elemento de texto exato, antes do primeiro titulo de secao (o cabecalho da ficha).
    return js("(() => { const h = document.querySelector('main h2'); const e = Array.from(document.querySelectorAll('main *')).find(x => x.children.length === 0 && x.textContent.trim() === " + repr(texto) + "); return !!e && !!h && e.getBoundingClientRect().top < h.getBoundingClientRect().top; })()")


confere("o cabecalho tem o selo Digitada", selo("Digitada"), p[:600])
confere("a nota de servico digitada esta Pendente", selo("Pendente") and nota(ID_DIG).get("status") == "pendente", [p[:600], nota(ID_DIG).get("status")])
confere("desconto R$ 50,00, liquido R$ 450,00 e o vencimento 20/01/2027", "Descontos e retenções: R$ 50,00" in p and "R$ 450,00" in p and "20/01/2027" in p, p[:1800])
ir("/emporio/compras/notas")
linha = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('7999')); return tr ? tr.innerText : ''; })()") or ""
confere("a lista mostra so o numero 7999, sem /0", "7999" in linha and "7999/0" not in linha, linha)
outra = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('1235')); return tr ? tr.innerText : ''; })()") or ""
confere("a NFS-e por XML continua com numero/serie", "1235/900" in outra, outra)
bipar(CH)
confere("bipar de novo a chave digitada abre a ficha, sem formulario", bool(esperar(lambda: (js("location.pathname") or "").endswith("/" + ID_DIG), 60)) and dialogos() == 0, [js("location.pathname"), dialogos()])
bipar(CHAVES["nfse"])
esperar(lambda: (js("location.pathname") or "").endswith("/" + ID_DIG), 60)
ir("/emporio/compras/notas/" + ID_DIG)
confere("o painel Lancar abre", abrir("Lançar", "Itens da nota"), "")
destino_fixo("digitada", "R$ 450,00")
confere("escolhe o centro", escolher_centro("Centro de servicos NS") is True, "")
escolher("Pagamento", "Parcelas")
time.sleep(0.8)
enviar_painel()
confere("lancou", bool(esperar(lambda: not painel_aberto(), 60)), painel()[-500:])
contas = (nota(ID_DIG).get("launch") or {}).get("entries") or []
confere("a conta a pagar e pelo liquido, R$ 450,00, vencendo 20/01/2027", len(contas) == 1 and contas[0]["amount"] == 450 and (contas[0].get("due_date") or "").startswith("2027-01-20"), contas)
ir("/emporio/financeiro/pagar")
confere("o A pagar mostra a NFS-e 7999", "NFS-e 7999" in pagina(), pagina()[:1500])

passo("8. Leitor de QR Code, repetida, prestador cadastrado, busca com falha, CPF e a nota impressa")
CH_E = CHAVES["endereco"]
bipar("https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=" + CH_E, enter=True)
confere("o endereco inteiro com Enter abre o formulario", formulario_abriu(), [dialogos(), titulo_do_topo(), erro_do_campo("Chave de acesso")])
confere("a chave tirada do endereco e a certa", (valor_topo("Chave de acesso") or "").replace(" ", "") == CH_E, valor_topo("Chave de acesso"))
# Menor conhecido: o digitado se perde ao fechar e bipar de novo. So observa.
preencher_topo("Descrição do serviço", "texto que some")
tecla("Escape", "Escape", 27)
js("(() => { const d = " + _ULTIMO + "; const b = d && Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === 'Digitar esta nota'); if (b) b.click(); })()")
formulario_abriu()
print("   observado: fechando so o formulario e reabrindo, a descricao fica " + repr(valor_topo("Descrição do serviço")))
preencher_topo("Descrição do serviço", "texto que some")
tecla("Escape", "Escape", 27)
tecla("Escape", "Escape", 27)
esperar(lambda: dialogos() == 0, 10)
abrir("Bipar", "Chave de acesso")
preencher("Chave de acesso", CH_E)
enviar_painel()
formulario_abriu()
print("   observado: fechando tambem o Bipar e bipando de novo, a descricao fica " + repr(valor_topo("Descrição do serviço")))

# Repetida: a mesma chave entra por outro caminho enquanto o formulario esta aberto.
empresas = ((api("GET", "/api/v1/emporio/companies") or {}).get("body") or {}).get("data") or []
if isinstance(empresas, dict):
    empresas = empresas.get("companies") or []
empresa_id = next((e["id"] for e in empresas if e.get("name") == "NS Empresa"), "")
r = api("POST", "/api/v1/emporio/received-invoices/manual-service", {"access_key": CH_E, "company_id": empresa_id, "supplier_name": "Pintura Inventada NS", "issued_on": "2026-11-15", "description": "Pintura inventada", "service_amount": 80})
confere("a outra pessoa guardou a mesma chave (201)", r["status"] == 201, r)
escolher_empresa_no_topo()
preencher_topo("Nome do prestador", "Pintura Inventada NS")
preencher_o_resto()
enviar_topo()
esperar(lambda: erro_topo("Chave de acesso"), 40)
confere("repetida: a recusa fica na chave de acesso", "Esta nota já foi digitada à mão em" in erro_topo("Chave de acesso"), [erro_topo("Chave de acesso"), painel()[:400]])
confere("repetida: o link Abrir a nota aparece", js("(() => { const d = " + _ULTIMO + "; const a = Array.from((d || document).querySelectorAll('a')).find(x => x.innerText.trim() === 'Abrir a nota'); return a ? a.getAttribute('href') : ''; })()") == "/emporio/compras/notas/" + ((r.get("body") or {}).get("data") or {}).get("id", "?"), painel()[:600])
foto("nfse-repetida")

# Prestador ja cadastrado (o da nfse.xml): mostra o nome e nao pede.
bipar(CHAVES["cadastrado"])
formulario_abriu()
confere("prestador cadastrado: mostra o nome", bool(esperar(lambda: "Prestador já cadastrado: Prestador Inventado Ltda" in painel(), 40)), painel()[:600])
confere("prestador cadastrado: nao ha campo de nome", obrigatorio_topo("Nome do prestador") is None, "")

# Busca do prestador com falha.
CH_F = CHAVES["cpf"]
for jeito, resposta in (("500 do servidor", "Promise.resolve(new Response('{}', { status: 500 }))"), ("sem rede", "Promise.reject(new TypeError('Failed to fetch'))")):
    ir("/emporio/compras/notas")
    js("(() => { window.__soltas = []; window.addEventListener('unhandledrejection', e => window.__soltas.push(String(e.reason))); window.__f0 = window.fetch; window.__buscas = 0; window.fetch = (u, o) => { if (String(u).includes('received-invoices/manual/supplier')) { window.__buscas++; return " + resposta + "; } return window.__f0(u, o); }; })()")
    abrir("Bipar", "Chave de acesso")
    preencher("Chave de acesso", CH_F)
    enviar_painel()
    formulario_abriu()
    time.sleep(2.0)
    t = painel()
    confere("busca com falha (" + jeito + "): a busca foi feita e o campo de nome aparece sem asterisco", (js("window.__buscas") or 0) >= 1 and obrigatorio_topo("Nome do prestador") is False, [js("window.__buscas"), obrigatorio_topo("Nome do prestador")])
    confere("busca com falha (" + jeito + "): a consulta nao fica presa (nenhuma rejeicao sem tratamento)", js("window.__soltas") == [], js("window.__soltas"))
    confere("busca com falha (" + jeito + "): nao afirma que o prestador nao existe", "não está em Fornecedores" not in t and "Prestador já cadastrado" not in t, t[:700])
    foto("nfse-busca-falha")
    escolher_empresa_no_topo()
    preencher_o_resto()
    enviar_topo()
    esperar(lambda: erro_topo("Nome do prestador"), 40)
    confere("busca com falha (" + jeito + "): quem recusa o nome vazio e o servidor, no campo, falando em CPF", "Informe o nome do prestador: este CPF ainda não está em Fornecedores." in erro_topo("Nome do prestador"), erro_topo("Nome do prestador"))
    js("window.fetch = window.__f0;")

bipar(CH_F)
formulario_abriu()
t = painel()
confere("prestador pessoa fisica: o quadro mostra o CPF", formatado(inscricao(CH_F)) in t, t[:400])

ir("/emporio/compras/notas")
abrir("Lançar nota impressa", "Chave de acesso")
preencher("Chave de acesso", CHAVES["cadastrado"])
time.sleep(1.5)
enviar_painel()
esperar(lambda: erro_do_campo("Chave de acesso"), 40)
confere("Lancar nota impressa recusa a chave de 50 com a frase nova", "Nota de serviço não se lança aqui. Use Bipar nota, em Notas recebidas." in erro_do_campo("Chave de acesso"), [erro_do_campo("Chave de acesso"), painel()[:500]])

passo("9. Celular e os links do Manual")
largura(390, 844)
bipar(CHAVES["cpf"])
confere("no celular o formulario abre", formulario_abriu(), [dialogos(), titulo_do_topo()])
foto("nfse-celular")
def medida_da_chave():
    return js("(() => { const el = document.getElementById('nfse-digitada-access_key'); return el ? { texto: [el.scrollWidth, el.scrollHeight], campo: [el.clientWidth, el.clientHeight], linhas: el.rows, caracteres: el.value.length } : null; })()")


for px, alto in ((360, 800), (390, 844), (1280, 900)):
    largura(px, alto)
    time.sleep(1.0)
    m = medida_da_chave()
    print("   medida da chave a " + str(px) + " px: " + str(m))
    confere(str(px) + " px: a chave de 50 aparece inteira no campo so de leitura", bool(m) and m["caracteres"] == 62 and m["texto"][0] <= m["campo"][0] and m["texto"][1] <= m["campo"][1], m)
    foto("nfse-chave-" + str(px))
largura(390, 844)
sobra = js("(() => { const d = " + _ULTIMO + "; if (!d) return 9999; return Math.max(0, ...[d, ...d.querySelectorAll('div,form')].filter(e => getComputedStyle(e).overflowX !== 'visible').map(e => e.scrollWidth - e.clientWidth)); })()")
confere("390 px: o formulario nao rola de lado", (sobra or 0) <= 1, sobra)
botao = js("(() => { const d = " + _ULTIMO + "; const b = d && d.querySelector('button[type=submit]'); if (!b) return null; const r = b.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })()")
confere("390 px: o botao Guardar a nota esta visivel sem rolar", bool(botao) and botao[0] >= 0 and botao[1] <= botao[2] + 1, botao)
cdp("Emulation.clearDeviceMetricsOverride")
largura(1280)

LEGENDA = "Digitando a nota de serviço pela chave bipada"
ir("/manual/emporio/notas-recebidas#nfse-sem-xml")
IMG = "Array.from(document.querySelectorAll('main figure img')).find(i => i.alt.startsWith('Painel Digitar a nota de serviço') && i.getBoundingClientRect().width > 0)"
esperar(lambda: js("!!(" + IMG + ")"), 30)
js("(() => { const i = " + IMG + "; if (i) i.scrollIntoView({ block: 'center' }); })()")
esperar(lambda: js("(() => { const i = " + IMG + "; return !!i && i.complete && i.naturalWidth > 0; })()"), 30)
fig = js("(() => { const i = " + IMG + "; return i ? { largura: i.naturalWidth, src: i.getAttribute('src'), legenda: i.closest('figure').innerText } : null; })()")
confere("Manual #nfse-sem-xml: a figura do formulario carrega", bool(fig) and fig["largura"] > 0 and "nfse-digitada" in fig["src"], fig)
confere("Manual #nfse-sem-xml: a figura tem a legenda", bool(fig) and LEGENDA in fig["legenda"], fig)

for caminho_manual, ancora, titulo in (
    ("notas-recebidas", "trocar-pelo-original", "Trocar a cópia pelo XML original"),
    ("notas-recebidas", "nfse-sem-xml", "Nota de serviço sem XML"),
    ("notas-recebidas", "importar-nfse", "Importar a nota de serviço"),
    ("configuracoes", "cartoes", "Cartões: adquirentes e taxas"),
):
    # Outra pagina antes: trocar so a ancora nao recarrega, e o `ir` esperaria a toa.
    ir("/emporio/compras/notas")
    ir("/manual/emporio/" + caminho_manual + "#" + ancora)
    time.sleep(1.5)
    achado = js("(() => { const e = document.getElementById(" + repr(ancora) + "); return e ? [e.innerText.split('\\n')[0], Math.round(e.getBoundingClientRect().top), innerHeight] : null; })()")
    confere("Manual #" + ancora + " abre na secao certa", bool(achado) and titulo in achado[0] and -5 <= achado[1] < achado[2] / 2, achado)


for pagina_manual, alvo, ancora, titulo in (
    ("notas-recebidas", "notas-recebidas", "trocar-pelo-original", "Trocar a cópia pelo XML original"),
    ("notas-recebidas", "notas-recebidas", "nfse-sem-xml", "Nota de serviço sem XML"),
    ("notas-recebidas", "notas-recebidas", "importar-nfse", "Importar a nota de serviço"),
    ("configuracoes", "configuracoes", "cartoes", "Cartões: adquirentes e taxas"),
):
    ir("/emporio/compras/notas")
    ir("/manual/emporio/" + pagina_manual)
    clicou = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.getAttribute('href') === " + repr("/manual/emporio/" + alvo + "#" + ancora) + "); if (!a) return false; a.click(); return true; })()")
    time.sleep(2.0)
    achado = js("(() => { const e = document.getElementById(" + repr(ancora) + "); return e ? [e.innerText.split('\\n')[0], Math.round(e.getBoundingClientRect().top), innerHeight, location.pathname + location.hash] : null; })()")
    confere("Manual: clicar no link para #" + ancora + " leva a secao", clicou is True and bool(achado) and titulo in achado[0] and -5 <= achado[1] < achado[2] / 2 and achado[3].endswith("#" + ancora), [clicou, achado])

passo("Fim. Limpa o cenario")
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-nfse.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario foi limpo", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
fim()
