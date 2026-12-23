# Validacao viva de corrigir e cancelar o que foi pago a vista (Q554 a Q562), pelas telas, com dados INVENTADOS:
#
#   1. Corrigir lancamento da nota a vista: o bloco "Dinheiro que volta" (valor, conta e data), a nota volta para
#      pendente com as escolhas, e o saldo da conta sobe o que tinha saido
#   2. Cancelar compra: a vista da conta, a prazo (sem o bloco) e da gaveta
#   3. o total mudou com o painel aberto: recusa, mostra o que vale agora e guarda o motivo
#   4. sem conexao: diz, trava o botao e "Tentar de novo" resolve
#   5. Estornar na aba Pagas leva ao lancamento da compra, que tem o botao
#   6. celular (390 px): o painel cabe sem rolar de lado
#
# cenario: scripts/_cenario-emporio-a-vista.ts
# sessao: dono av-dono@teste.local
import base64
import json
import os
import re
import tempfile

NBSP = chr(160)
with open(os.path.join(tempfile.gettempdir(), "tibe-av", "ids.json"), encoding="utf-8") as f:
    IDS = json.load(f)
FOTOS = os.environ.get("TIBE_FOTOS", "")
BOTAO = "document.querySelector('[role=dialog] button[type=submit]')"


def limpo(texto):
    return (texto or "").replace(NBSP, " ")


def painel():
    return limpo(js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()"))


def bloco():
    return limpo(js("(() => { const s = document.querySelector('[role=dialog] section[aria-label=\"Dinheiro que volta\"]'); return s ? s.innerText : ''; })()"))


def travado():
    return js("(() => { const b = " + BOTAO + "; return b ? b.disabled : null; })()")


def pronto():
    return bool(esperar(lambda: travado() is False, 60))


def saldo_da_conta():
    """O saldo da Conta AV na tela Caixa e bancos, em centavos."""
    ir("/emporio/caixa")
    texto = limpo(js("(() => { const nos = Array.from(document.querySelectorAll('main li, main tr, main div')).filter(e => e.innerText && e.innerText.includes('Conta AV') && /R\\$/.test(e.innerText)); nos.sort((a, b) => a.innerText.length - b.innerText.length); return nos.length ? nos[0].innerText : ''; })()"))
    achado = re.search(r"(-?)\s*R\$\s*(-?)([\d.]+),(\d\d)", texto)
    if not achado:
        return "SEM SALDO: " + texto[:200]
    valor = int(achado.group(3).replace(".", "") + achado.group(4))
    return -valor if achado.group(1) or achado.group(2) else valor


def linha_da_compra(valor):
    return "Array.from(document.querySelectorAll('main tbody tr')).find(l => l.innerText.replace(/\\u00a0/g, ' ').includes('R$ " + valor + "'))"


def abrir_cancelar(valor):
    ir("/emporio/compras")
    esperar(lambda: js("!!(" + linha_da_compra(valor) + ")"), 40)
    js("(() => { const l = " + linha_da_compra(valor) + "; const b = l && Array.from(l.querySelectorAll('button')).find(x => x.innerText.trim() === 'Cancelar'); if (b) b.click(); })()")
    return bool(esperar(painel_aberto, 20))


def confirmar():
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), 60))


def compra(valor):
    dados = ((api("GET", "/api/v1/emporio/purchases") or {}).get("body") or {}).get("data") or []
    return next((c for c in dados if c["total"] == valor), {})


def foto(nome):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(cdp("Page.captureScreenshot", format="png")["data"]))


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.0)


entrar("dono")
largura(1280)
hoje = js("new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(new Date())")

# --- 1 ---------------------------------------------------------------------------------
passo("1. Corrigir o lancamento da nota a vista")
saldo = saldo_da_conta()
confere("a tela mostra o saldo da Conta AV", isinstance(saldo, int), saldo)
ir("/emporio/compras/notas")
NOTA = js("(() => { const a = Array.from(document.querySelectorAll('main tbody a')).find(x => x.innerText.startsWith('8001/')); return a ? a.getAttribute('href') : ''; })()") or ""
confere("a nota 8001 esta na lista", NOTA != "", texto_principal(300))
ir(NOTA)
clicar("Corrigir lançamento")
confere("o painel abre e libera o botao", bool(esperar(painel_aberto, 20)) and pronto(), painel())
confere("o bloco diz quanto, para onde e quando", "R$ 150,00 para a conta Conta AV, em " + hoje in bloco(), bloco())
foto("corrigir-1280")
enviar_painel()
esperar(lambda: erro_do_campo("Motivo"), 10)
confere("sem motivo, recusa no campo", "motivo" in (erro_do_campo("Motivo") or "").lower(), erro_do_campo("Motivo"))
preencher("Motivo", "centro de custo errado")
confere("corrigiu e o painel fechou", confirmar(), painel())
confere("o aviso diz que o dinheiro voltou", bool(esperar(lambda: "dinheiro devolvido" in limpo(js("document.body.innerText")), 15)), "")
esperar(lambda: "Pendente" in texto_principal(2000), 30)
n = ((api("GET", "/api/v1" + NOTA.replace("/compras/notas/", "/received-invoices/")) or {}).get("body") or {}).get("data") or {}
confere("a nota voltou para pendente", n.get("status") == "pendente", n.get("status"))
escolhas = [((i.get("suggestion") or {}).get("destination")) for i in n.get("items") or []]
confere("com as escolhas preenchidas", escolhas == ["mercadoria", "despesa"], escolhas)
novo = saldo_da_conta()
confere("a conta recebeu os R$ 150,00 de volta", isinstance(novo, int) and novo == saldo + 15000, [saldo, novo])
saldo = novo

# --- 2 ---------------------------------------------------------------------------------
passo("2. Cancelar compra: conta, a prazo e gaveta")
confere("o painel da compra a vista abre", abrir_cancelar("111,00") and pronto(), painel())
confere("o bloco diz a conta", "R$ 111,00 para a conta Conta AV, em " + hoje in bloco(), bloco())
foto("cancelar-1280")
preencher("Motivo", "lançada errada")
confere("cancelou", confirmar(), painel())
confere("a compra esta cancelada", compra(111).get("status") == "cancelada", compra(111))
novo = saldo_da_conta()
confere("a conta recebeu os R$ 111,00 de volta", isinstance(novo, int) and novo == saldo + 11100, [saldo, novo])
saldo = novo
confere("o painel da compra a prazo abre", abrir_cancelar("222,00") and pronto(), painel())
confere("sem o bloco: nada foi pago", bloco() == "", bloco())
preencher("Motivo", "lançada errada")
confere("cancelou a compra a prazo", confirmar() and compra(222).get("status") == "cancelada", painel())
confere("o painel da compra da gaveta abre", abrir_cancelar("333,00") and pronto(), painel())
confere("o bloco diz a gaveta da loja", "R$ 333,00 para a gaveta da AV Loja, em " + hoje in bloco(), bloco())
preencher("Motivo", "lançada errada")
confere("cancelou a compra da gaveta", confirmar() and compra(333).get("status") == "cancelada", painel())

turnos = (api("GET", "/api/v1/emporio/cash/sessions?status=open").get("body") or {}).get("data") or []
confere("o turno da loja esta aberto", len(turnos) == 1, turnos)
for formato in ("a4", "cupom"):
    ir("/emporio/imprimir/turno/" + (turnos[0]["id"] if turnos else "") + "?formato=" + formato)
    folha = " ".join(limpo(js("document.body.innerText")).split())
    confere(formato + ": o relatorio do turno mostra a compra e o estorno, com o sentido (Q566)", "Compras R$ 333,00" in folha and "Estornos (entrou) R$ 333,00" in folha, folha[:900])
foto("relatorio-do-turno")
ir("/emporio/compras")

# --- 3 ---------------------------------------------------------------------------------
passo("3. O total mudou com o painel aberto")
confere("o painel da compra de R$ 444,00 abre", abrir_cancelar("444,00") and pronto(), painel())
confere("o bloco mostra R$ 444,00", "R$ 444,00" in bloco(), bloco())
preencher("Motivo", "motivo que fica")
r = api("POST", "/api/v1/emporio/payments/" + IDS["baixa_444"] + "/reverse", {"amount": 44, "reason": "estorno por fora", "operation_key": js("crypto.randomUUID()")})
confere("um estorno parcial entra por fora", (r or {}).get("status") in (200, 201), r)
enviar_painel()
confere("o painel recusa e mostra o que vale agora", bool(esperar(lambda: "R$ 400,00" in bloco(), 40)), painel())
confere("a recusa aparece no rodape", "Confira e confirme de novo" in painel(), painel())
confere("o motivo continua escrito", js("Array.from(document.querySelectorAll('[role=dialog] input')).some(i => i.value === 'motivo que fica')"), painel())
foto("total-mudou-1280")
confere("confirmando de novo, cancela", pronto() and confirmar() and compra(444).get("status") == "cancelada", painel())
novo = saldo_da_conta()
confere("a conta recebeu os R$ 444,00, uma vez so", isinstance(novo, int) and novo == saldo + 44400, [saldo, novo])

# --- 4 ---------------------------------------------------------------------------------
passo("4. Sem conexao")
ir("/emporio/compras")
js("window.__fetch = window.fetch; window.fetch = (u, o) => String(u).includes('undo-preview') ? Promise.reject(new TypeError('Failed to fetch')) : window.__fetch(u, o)")
js("(() => { const l = " + linha_da_compra("555,00") + "; const b = l && Array.from(l.querySelectorAll('button')).find(x => x.innerText.trim() === 'Cancelar'); if (b) b.click(); })()")
confere("diz que esta sem conexao", bool(esperar(lambda: "Sem conexão com o Tibé." in painel(), 20)), painel())
confere("o botao fica travado", travado() is True, travado())
js("window.fetch = window.__fetch")
clicar("Tentar de novo")
confere("Tentar de novo traz o bloco e libera o botao", pronto() and "R$ 555,00" in bloco(), painel())

# --- 5 ---------------------------------------------------------------------------------
passo("5. Estornar a compra a vista, pela aba Pagas")
ir("/emporio/financeiro/pagar?aba=pagas")
destino = js("(() => { const l = Array.from(document.querySelectorAll('main tr, main li')).filter(x => x.innerText.replace(/\\u00a0/g, ' ').includes('R$ 555,00') && Array.from(x.querySelectorAll('a')).some(k => k.innerText.trim() === 'Estornar')).pop(); const a = l && Array.from(l.querySelectorAll('a')).find(x => x.innerText.trim() === 'Estornar'); return a ? a.getAttribute('href') : ''; })()") or ""
confere("a conta de R$ 555,00 tem Estornar", destino != "", texto_principal(600))
if destino:
    ir(destino)
    clicar("Estornar")
    confere("o lancamento abre o painel do estorno", bool(esperar(lambda: "Valor a estornar" in painel(), 20)), painel())
    preencher("Motivo", "conta errada")
    confere("estornou", confirmar(), painel())
    ir("/emporio/financeiro/pagar")
    confere("a conta voltou para o A pagar", bool(esperar(lambda: "R$ 555,00" in limpo(texto_principal(4000)), 30)), texto_principal(600))
    confere("e a compra continua recebida", compra(555).get("status") == "recebida", compra(555))

# --- 6 ---------------------------------------------------------------------------------
passo("6. Celular")
largura(390, 844)
confere("o painel abre no celular", abrir_cancelar("555,00") and pronto(), painel())
confere("sem rolagem de lado", js("(() => { const d = document.querySelector('[role=dialog]'); return !!d && d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth; })()"), "")
foto("cancelar-390")
cdp("Emulation.clearDeviceMetricsOverride")

fim()
