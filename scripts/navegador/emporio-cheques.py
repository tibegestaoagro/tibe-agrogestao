# Validacao viva do cheque do Documento Mestre do Meu Emporio (Entrega 3, Task 6b; decisoes C22 a C27 e R1 a R4):
# `.superpowers/sdd/2026-12-01-emporio-mestre-entrega-3-cheques/contexto.md`
#
#   1. TESTE D: Ck Ana (fiado R$ 100,00) paga com cheque completo e quita a divida; o cheque cobre a conta "Ck Forn A"
#      (R$ 100,00) do Ck Fornecedor sem escolher origem; o banco e a gaveta nao ganham nada; "Repassado voltou" faz Ck Ana
#      dever de novo e a conta voltar a aberta; o banco de dados nao tem baixa nem movimento duplicado
#   2. A COMPLETAR: venda no balcao com cheque sem CPF/CNPJ do emitente; a carteira mostra "A completar", sem Depositar;
#      o servidor recusa o deposito com o campo; o CPF invalido recusa embaixo do campo; completo, deposita (sem crédito
#      no banco antes da compensacao)
#   3. TEMPORARIA E REAPRESENTACAO: Ck Beto (fiado R$ 80,00) paga com cheque; deposita; "Devolucao temporaria" com nova
#      previsao; a divida segue quitada; o cheque aparece em "Reapresentados"; deposita de novo; "Voltou de vez" estorna
#      uma vez so
#   4. FIADO COM CHEQUE E DINHEIRO: Ck Carla (R$ 100,00) paga R$ 40,00 em dinheiro e R$ 60,00 em cheque na mesma liquidacao;
#      so o dinheiro entra na gaveta; estornar a liquidacao devolve o cheque ao cliente
#   5. CPF invalido no "Outros meios" do receber fiado recusa embaixo do campo, sem gravar nada
#   6. BALCAO: venda com cheque completo (agencia, conta, CPF/CNPJ, observacao); editar a venda traz os campos de volta e o
#      cheque continua completo
#   7. PAGAR CONTAS: duas contas marcadas nao oferecem cheque; cheque maior que a conta mostra o aviso e recusa; cheque que
#      cobre a conta inteira paga sem origem; cheque mais dinheiro tambem paga
#   8. Celular (390 px): o painel de receber fiado com cheque nao rola de lado
#
# Valores no cabecalho do cenario (todos na "Ck Loja 1"): saldo inicial da Ck Banco R$ 300,00.
#
# cenario: scripts/_cenario-emporio-cheques.ts
# sessao: owner owner@example.com
import re
import json
import datetime
import subprocess

NBSP = chr(160)
LOJA = "Ck Loja 1"
CONTA = "Ck Banco"
FIADO = "/emporio/fiado"
RECEBER_BASE = "/emporio/financeiro/receber"
PAGAR = "/emporio/financeiro/pagar"
CAIXA = "/emporio/caixa"
CPF = "52998224725"
CPF_MASCARADO = "529.982.247-25"

_confere_da_lib = confere
_api_da_lib = api


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def api(metodo, caminho_, corpo=None):
    """A `api` da lib, repetida quando o next dev recarrega a pagina no meio do fetch."""
    for tentativa in range(6):
        try:
            return _api_da_lib(metodo, caminho_, corpo)
        except RuntimeError as e:
            if "navigated or closed" not in str(e) or tentativa == 5:
                raise
            time.sleep(6)


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def moeda(texto):
    m = re.search(r"(-?)\s*R\$\s*(-?)\s*([\d.]+,\d{2})", (texto or "").replace(NBSP, " "))
    if not m:
        return None
    n = float(m.group(3).replace(".", "").replace(",", "."))
    return -n if (m.group(1) or m.group(2)) else n


def br(dia_iso):
    return dia_iso[8:10] + "/" + dia_iso[5:7] + "/" + dia_iso[0:4]


def soma_dias(dia_iso, n):
    return (datetime.date.fromisoformat(dia_iso) + datetime.timedelta(days=n)).isoformat()


def linha_da_tabela(texto):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').includes(" + repr(texto) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim() : null; })()")


def valor_do_campo(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? el.value : null; })()")


def valor_por_aria(rotulo):
    return js("(() => { const el = document.querySelector('[role=dialog] [aria-label=' + JSON.stringify(" + repr(rotulo) + ") + ']'); return el ? el.value : null; })()")


def preencher_por_aria(rotulo, valor):
    return js("(() => { const el = document.querySelector('[role=dialog] [aria-label=' + JSON.stringify(" + repr(rotulo) + ") + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def numero_do_cheque(valor):
    """O primeiro campo do bloco leva o id do <Field> do cheque, sem o sufixo -number: acha pelo rotulo."""
    return js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.trim() === 'Número do cheque'); const el = l && document.getElementById(l.htmlFor); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def campo_cheque(sufixo, valor, indice=0):
    """Campo do bloco de cheque do painel de receber (ids `fiado-<id>-cheque[-<linha>]-<sufixo>`), pelo sufixo."""
    return js("(() => { const els = Array.from(document.querySelectorAll('[role=dialog] input')).filter(x => x.id.includes('-cheque') && x.id.endsWith('-" + sufixo + "')); const el = els[" + str(indice) + "]; if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def clicar_no_painel(rotulo):
    return bool(js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def abrir_pela_linha(trecho, rotulo, segundos=60):
    """Clica no botao `rotulo` da <tr> que tem `trecho`, repetindo ate o painel abrir (antes de hidratar o clique nao faz nada)."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(tr => tr.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho) + ") && Array.from(tr.querySelectorAll('button')).some(b => b.innerText.trim() === " + repr(rotulo) + ")); if (r) Array.from(r.querySelectorAll('button')).find(b => b.innerText.trim() === " + repr(rotulo) + ").click(); })()")
        time.sleep(2)
    return painel_aberto()


def abrir_botao_do_main(rotulo, segundos=60):
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === " + repr(rotulo) + " && !x.disabled); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


def enviar_e_esperar_fechar(segundos=60):
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), segundos))


def fechar_painel():
    js("(() => { const d = document.querySelector('[role=dialog]'); if (!d) return; const b = Array.from(d.querySelectorAll('button')).find(x => x.getAttribute('aria-label') === 'Close' || x.innerText.trim() === 'Fechar' || x.innerText.trim() === 'Cancelar'); if (b) b.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); })()")
    esperar(lambda: not painel_aberto(), 10)
    time.sleep(0.5)


def escolher_por_aria(aria, opcao):
    """Escolhe `opcao` no Select (Radix) do painel cujo gatilho tem `aria-label`."""
    gatilho = "document.querySelector('[role=dialog] [aria-label=' + JSON.stringify(" + repr(aria) + ") + ']')"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim() === " + repr(opcao) + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


# O bloco dos cheques do Pagar contas nasce recolhido (Q622): o botao e o controle do campo.
_BOTAO_DOS_CHEQUES = "(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === 'Pagar com cheques da carteira'); return l && document.getElementById(l.htmlFor); })()"


def botao_dos_cheques():
    """(aria-expanded, texto) do botao do bloco, ou ('SEM BOTAO', '')."""
    r = js("(() => { const b = " + _BOTAO_DOS_CHEQUES + "; return b ? [b.getAttribute('aria-expanded'), b.innerText.trim()] : null; })()")
    return (r[0], r[1].replace(NBSP, " ")) if r else ("SEM BOTAO", "")


def clicar_no_bloco_dos_cheques():
    js("(() => { const b = " + _BOTAO_DOS_CHEQUES + "; if (b) b.click(); })()")
    time.sleep(0.8)


def abrir_cheques():
    if botao_dos_cheques()[0] == "false":
        clicar_no_bloco_dos_cheques()
    return botao_dos_cheques()[0] == "true"


def buscar_cheque(termo):
    """Digita na busca do bloco e devolve o texto das caixas oferecidas."""
    js("(() => { const el = document.querySelector('[role=dialog] input[aria-label=\\'Pesquisar cheque\\']'); if (!el) return; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(termo) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)
    return js("Array.from(document.querySelectorAll('[role=dialog] input[type=checkbox]')).map(i => i.closest('label').innerText)") or []


def escolher_conta_de_origem():
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'De onde sai o dinheiro'); return l && document.getElementById(l.htmlFor); })()"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr("Conta: " + CONTA) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def marcar_na_lista(nome, rotulo_do_botao):
    """Marca a caixa `Marcar <nome>` e espera o botao `rotulo_do_botao` liberar."""
    def tentar():
        js("(() => { const i = document.querySelector('input[aria-label=' + JSON.stringify(" + repr("Marcar " + nome) + ") + ']'); if (i && !i.checked) i.click(); })()")
        time.sleep(1)
        return bool(js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo_do_botao) + "); return !!b && !b.disabled; })()"))
    return bool(esperar(tentar, 60))


def desmarcar_na_lista(nome):
    js("(() => { const i = document.querySelector('input[aria-label=' + JSON.stringify(" + repr("Marcar " + nome) + ") + ']'); if (i && i.checked) i.click(); })()")
    time.sleep(1)


# --- numeros: a tela do Caixa (conta e gaveta), o Fiado, a API e o banco ---------------------------------------
def saldo_da_conta():
    ir(CAIXA)
    esperar(lambda: linha_da_tabela(CONTA) is not None, 60)
    return moeda((linha_da_tabela(CONTA) or "").replace(CONTA, ""))


def gaveta_da_loja():
    ir(CAIXA)
    esperar(lambda: linha_da_tabela(LOJA + " Gaveta") is not None, 60)
    return moeda((linha_da_tabela(LOJA + " Gaveta") or "").replace(LOJA, ""))


def fiado_na_tela(nome):
    """O que o cliente deve, lido na linha da tela Fiado (0,0 quando a linha nao existe: quem nao deve some da lista)."""
    ir(FIADO)
    # Com o papel que recebe, a 1a coluna e a caixa de marcar: o nome e a 2a, o que deve e a 3a.
    v = esperar(lambda: js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(nome) + ")); if (!tr) return null; const td = tr.querySelectorAll('td'); return td[tr.querySelector('input[type=checkbox]') ? 2 : 1].innerText; })()"), 6)
    return moeda(v) if v else 0.0


def fiado_na_api(nome):
    r = api("GET", "/api/v1/emporio/finance/receivables?establishment_id=" + LOJA_ID)
    fiado = (((r["body"] or {}).get("data") or {}).get("fiado")) or []
    return next((float(c["owed"]) for c in fiado if c["customer_name"] == nome), 0.0)


def cheque_api(valor):
    r = api("GET", "/api/v1/emporio/checks?establishment_id=" + LOJA_ID)
    lista = (r["body"] or {}).get("data") or []
    return next((c for c in lista if float(c["amount"]) == valor), None)


def conta_a_pagar(nome):
    r = api("GET", "/api/v1/emporio/payables?status=all&limit=500&establishment_id=" + LOJA_ID)
    lista = (r["body"] or {}).get("data") or []
    return next((c for c in lista if c["name"] == nome), None)


def banco_de_dados():
    """Movimentos de dinheiro e baixas do cenario, lidos direto do banco local (scripts/_conferir-emporio-cheques.ts)."""
    r = subprocess.run("npx tsx scripts/_conferir-emporio-cheques.ts", shell=True, capture_output=True, text=True, timeout=120)
    for linha in (r.stdout or "").splitlines():
        if linha.startswith("JSON:"):
            return json.loads(linha[5:])
    print("   conferir falhou:", (r.stdout or "")[-200:], (r.stderr or "")[-300:])
    return None


# --- a tabela de cheques (A receber): a que tem a coluna "Bom para"; o valor esta na 4a celula -------------------
_LINHA = "(() => { const ts = Array.from(document.querySelectorAll('main table')).filter(t => t.innerText.toLowerCase().includes('bom para')); for (const t of ts) { const r = Array.from(t.querySelectorAll('tbody tr')).find(tr => { const td = tr.querySelectorAll('td'); return td.length >= 5 && td[3].innerText.replace(/\\u00a0/g, ' ').trim() === VALOR; }); if (r) return r; } return null; })()"


def _linha_expr(valor):
    return _LINHA.replace("VALOR", repr(valor))


def linha_cheque(valor):
    return js("(() => { const t = " + _linha_expr(valor) + "; return t ? t.innerText.replace(/\\u00a0/g, ' ').split('\\n').join(' | ') : ''; })()") or ""


def botoes_cheque(valor):
    return js("(() => { const t = " + _linha_expr(valor) + "; return t ? Array.from(t.querySelectorAll('button')).map(b => b.innerText.trim()) : null; })()")


def clicar_no_cheque(valor, rotulo):
    return bool(js("(() => { const t = " + _linha_expr(valor) + "; if (!t) return false; const b = Array.from(t.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def valores_dos_cheques():
    return js("(() => { const ts = Array.from(document.querySelectorAll('main table')).filter(t => t.innerText.toLowerCase().includes('bom para')); return ts.length ? Array.from(ts[0].querySelectorAll('tbody tr')).map(tr => { const td = tr.querySelectorAll('td'); return td.length >= 5 ? td[3].innerText.replace(/\\u00a0/g, ' ').trim() : ''; }) : []; })()") or []


def abrir_painel(clicar_fn, segundos=60):
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        clicar_fn()
        if esperar(painel_aberto, 6):
            time.sleep(1)
            return True
    return False


def carteira(situacao=""):
    ir(RECEBER_BASE + "?aba=cheques&loja=" + LOJA_ID + (("&situacao=" + situacao) if situacao else ""))
    api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": LOJA_ID or None})


def ficha_do_cliente(nome):
    """Abre a ficha do cliente (pela lista de clientes) e devolve o texto da pagina."""
    ir("/emporio/clientes?q=" + nome.replace(" ", "%20"))
    href = esperar(lambda: js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === " + repr(nome) + "); return a ? a.getAttribute('href') : null; })()"), 40)
    if not href:
        return ""
    ir(str(href))
    esperar(lambda: "Recebimentos" in texto_do_main(), 40)
    return texto_do_main()


# --- o recebimento do fiado com cheque (reaproveitado nas historias) ------------------------------------------------
def receber_fiado_com_cheque(cliente, valor_br, numero, banco="Sicoob", agencia="0001", conta="12345-6", documento=CPF, bom_para=None):
    """Abre Receber do cliente na tela Fiado, escolhe Cheque como forma principal, preenche TODOS os campos e envia."""
    ir(FIADO)
    ok = abrir_pela_linha(cliente, "Receber")
    if not ok:
        return "SEM PAINEL"
    preencher("Valor recebido (R$)", valor_br)
    escolher("Como o cliente pagou", "Cheque (fica na carteira até compensar)")
    escolher("Loja que recebe", LOJA)
    time.sleep(0.8)
    if numero_do_cheque(numero) != numero:
        return "SEM CAMPO DO NUMERO"
    campo_cheque("bank", banco)
    campo_cheque("agency", agencia)
    campo_cheque("account", conta)
    campo_cheque("holder_name", cliente)
    campo_cheque("holder_document", documento)
    campo_cheque("good_for", bom_para or soma_dias(HOJE, 3))
    time.sleep(0.5)
    return True


# --- balcao ----------------------------------------------------------------------------------------------------------
def por_aria(aria, valor, indice=0):
    return js("(() => { const els = Array.from(document.querySelectorAll('input')).filter(x => x.getAttribute('aria-label') === " + repr(aria) + "); const el = els[" + str(indice) + "]; if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def por_id(prefixo, valor, indice=0):
    return js("(() => { const els = Array.from(document.querySelectorAll(" + repr('[id^="' + prefixo + '"]') + ")); const el = els[" + str(indice) + "]; if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def ler_ids(prefixo):
    return js("Array.from(document.querySelectorAll(" + repr('[id^="' + prefixo + '"]') + ")).map(el => el.value)") or []


def buscar_e_adicionar(nome):
    js("(() => { const el = document.querySelector('input[aria-label=\"Buscar produto\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(nome) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)
    ok = js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.includes(" + repr(nome) + ") && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()")
    time.sleep(0.8)
    return bool(ok)


def cheque_e_fecha_a_janela():
    """'+ Cheque' com o Consumidor final abre a janela de clientes sozinha: fecha-se com Escape e o cliente se escolhe depois."""
    ok = clicar("+ Cheque")
    aberta = esperar(lambda: js("!!document.querySelector('[data-escolha=cliente]')"), 10)
    if aberta:
        cdp("Input.dispatchKeyEvent", type="rawKeyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27, nativeVirtualKeyCode=27)
        cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27, nativeVirtualKeyCode=27)
        esperar(lambda: not js("!!document.querySelector('[data-escolha=cliente]')"), 8)
    return ok and bool(aberta)


def enviar_botao(rotulo):
    js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) b.click(); })()")


def resumo():
    return (js("(() => { const s = document.querySelector('[role=status]'); return s ? s.innerText.replace(/\\s+/g, ' ').replace(/\\u00a0/g, ' ') : ''; })()") or "")


def vender_com_cheque(cliente, quantidade, valor, dados):
    """No balcao: uma venda de `quantidade` de Ck Ração toda no cheque de `valor`, com os campos de `dados` no bloco 'Tenho os dados do cheque'."""
    ir("/emporio/vender")
    if not (caminho_atual() == "/emporio/vender" and "Fechar a venda" in texto_do_main()):
        return "BALCAO NAO ABRIU"
    escolher("Loja", LOJA)
    if not esperar(lambda: buscar_e_adicionar("Ck Ração"), 30):
        return "SEM PRODUTO"
    por_aria("Quantidade do item 1", str(quantidade))
    time.sleep(0.5)
    if not cheque_e_fecha_a_janela():
        return "SEM CHEQUE"
    time.sleep(0.8)
    por_aria("Valor em Cheque (R$)", str(valor), 0)
    if escolher_cliente(cliente) is not True:
        return "SEM CLIENTE"
    time.sleep(0.5)
    clicar("Tenho os dados do cheque")
    esperar(lambda: ler_ids("cheque-numero-") == [""], 10)
    for prefixo, chave in [("cheque-numero-", "number"), ("cheque-banco-", "bank"), ("cheque-agencia-", "agency"), ("cheque-conta-", "account"), ("cheque-documento-", "holder_document"), ("cheque-obs-", "notes"), ("cheque-bom-para-", "good_for")]:
        if chave in dados:
            por_id(prefixo, dados[chave])
    time.sleep(0.5)
    enviar_botao("Fechar a venda")
    ok = esperar(lambda: "Venda registrada" in texto_do_main(), 90)
    return True if ok else "VENDA NAO REGISTRADA: " + texto_do_main()[:200]


def caminho_atual():
    return js("location.pathname + location.search") or ""


# --- montagem ----------------------------------------------------------------------------------------------------------
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("owner")
ir("/emporio")
HOJE = js("new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())")
lojas = api("GET", "/api/v1/emporio/establishments")["body"]["data"]
l1 = next((l for l in lojas if l["name"] == LOJA), None)
confere("acha a loja do cenario pela API", l1 is not None, len(lojas))
LOJA_ID = l1["id"] if l1 else ""
api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": LOJA_ID or None})
contas = api("GET", "/api/v1/emporio/bank-accounts")["body"]["data"]
CONTA_ID = next((c["id"] for c in contas if c["name"] == CONTA), "")
confere("acha a conta Ck Banco", CONTA_ID != "", [c["name"] for c in contas][:8])
inicial = (api("GET", "/api/v1/emporio/checks?establishment_id=" + LOJA_ID)["body"] or {}).get("data") or []
confere("o cenario deixou 3 cheques completos na carteira (R$ 120, 90 e 45)", sorted(float(c["amount"]) for c in inicial if not c["incomplete"] and c["status"] == "recebido") == [45.0, 90.0, 120.0], [(c["amount"], c["incomplete"], c["status"]) for c in inicial])
BANCO0 = saldo_da_conta()
GAVETA0 = gaveta_da_loja()
confere("o saldo inicial da Ck Banco e R$ 300,00", BANCO0 == 300.0, BANCO0)
print("   gaveta da Ck Loja 1 no inicio:", GAVETA0)
for nome, valor in [("Ck Ana", 100.0), ("Ck Beto", 80.0), ("Ck Carla", 100.0), ("Ck Davi", 50.0)]:
    confere(nome + " deve R$ " + str(valor) + " no inicio (tela do Fiado e API)", fiado_na_tela(nome) == valor and fiado_na_api(nome) == valor, [fiado_na_tela(nome), fiado_na_api(nome)])
FORN_A = conta_a_pagar("Ck Forn A")
confere("a conta Ck Forn A esta aberta com R$ 100,00", FORN_A is not None and FORN_A["open_amount"] == 100.0 and FORN_A["status"] == "pending", FORN_A and [FORN_A["open_amount"], FORN_A["status"]])

# --- 1 ---------------------------------------------------------------------------------------------------------------
passo("1. TESTE D: o cheque do fiado cobre a conta do fornecedor; 'Repassado voltou' restaura as duas obrigacoes")
r = receber_fiado_com_cheque("Ck Ana", "100,00", "1001")
confere("abre Receber de Ck Ana e preenche o cheque completo (8 campos, com a mascara do CPF)", r is True, r)
confere("a mascara do CPF vale na tela do receber: " + CPF_MASCARADO, js("(() => { const e = Array.from(document.querySelectorAll('[role=dialog] input')).find(x => x.id.endsWith('-holder_document')); return e ? e.value : null; })()") == CPF_MASCARADO, "")
p = painel()
confere("o painel separa 'Dinheiro: R$ 0,00' de 'Cheque: R$ 100,00'", "Dinheiro: R$ 0,00" in p and "Cheque: R$ 100,00" in p, p[-400:])
confere("o recebimento fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
confere("o aviso de sucesso diz cheque na carteira e nao fala em dinheiro", bool(esperar(lambda: "na carteira" in (js("document.body.innerText") or ""), 8)), (js("document.body.innerText") or "")[-300:])
confere("Ck Ana deixa de dever (tela do Fiado e API)", fiado_na_tela("Ck Ana") == 0.0 and fiado_na_api("Ck Ana") == 0.0, [fiado_na_tela("Ck Ana"), fiado_na_api("Ck Ana")])
c = cheque_api(100.0) or {}
confere("o cheque de R$ 100,00 esta na carteira, completo, com CPF so de digitos", c.get("status") == "recebido" and c.get("incomplete") is False and c.get("holder_document") == CPF and c.get("number") == "1001" and c.get("account") == "12345-6", c)
confere("o banco nao ganhou nada (R$ 300,00)", saldo_da_conta() == BANCO0, saldo_da_conta())
confere("a gaveta nao ganhou nada", gaveta_da_loja() == GAVETA0, gaveta_da_loja())

ficha = ficha_do_cliente("Ck Ana")
trecho = ficha[ficha.find("Recebimentos"):][:400].replace("\n", " | ")
print("   OBSERVACAO: Recebimentos na ficha de Ck Ana depois de pagar R$ 100,00 so em cheque:", trecho)
carteira()
l = linha_cheque("R$ 100,00")
print("   linha do cheque do fiado na carteira:", l)
confere("a carteira mostra o cheque do fiado de Ck Ana 'Na carteira', sem 'A completar'", "Ck Ana" in l and "Na carteira" in l and "A completar" not in l, l)
confere("a linha do cheque do fiado nao mostra 'Venda nº null' nem 'undefined'", "null" not in l and "undefined" not in l, l)
b = botoes_cheque("R$ 100,00") or []
confere("o cheque completo tem Corrigir, Depositar e Voltou de vez", "Corrigir" in b and "Depositar" in b and "Voltou de vez" in b, b)

ir(PAGAR)
esperar(lambda: linha_da_tabela("Ck Forn A") is not None, 60)
confere("a conta Ck Forn A aparece em A pagar", linha_da_tabela("Ck Forn A") is not None, texto_do_main()[:200])
confere("marca Ck Forn A", marcar_na_lista("Ck Forn A", "Pagar selecionadas (1)"))
confere("abre o painel Pagar contas", abrir_botao_do_main("Pagar selecionadas (1)"), painel()[:200])
time.sleep(1)
b = botao_dos_cheques()
confere("o bloco dos cheques nasce fechado, com o botao 'Pagar com cheque da carteira (N)'", b[0] == "false" and b[1].startswith("Pagar com cheque da carteira (") and "cheque nº 1001" not in painel(), [b, painel()[:500]])
confere("o bloco abre no botao", abrir_cheques(), botao_dos_cheques())
p = painel()
confere("o painel oferece 'Pagar com cheques da carteira' com o cheque nº 1001", "Pagar com cheques da carteira" in p and "cheque nº 1001" in p and "emitente Ck Ana" in p, p[:700])
achados = buscar_cheque("1001")
confere("a busca pelo numero 1001 acha o cheque", any("cheque nº 1001" in t for t in achados), achados)
confere("um numero que nao existe nao acha nada", buscar_cheque("77777") == [] and "Nenhum cheque encontrado." in painel(), painel()[:700])
buscar_cheque("1001")
confere("marca o cheque nº 1001", marcar("cheque nº 1001") is True)
time.sleep(1)
clicar_no_bloco_dos_cheques()
b = botao_dos_cheques()
confere("fechado com o cheque marcado, o botao mostra o resumo", b == ("false", "1 cheque marcado, R$ 100,00"), b)
p = painel()
confere("o botao vira 'Pagar R$ 100,00' e 'De onde sai o dinheiro' deixa de ser obrigatorio", "Pagar R$ 100,00" in p and (valor_por_aria("Valor a pagar de Ck Forn A") in ("0,00", "0", "")), [p[-300:], valor_por_aria("Valor a pagar de Ck Forn A")])
confere("o pagamento so com cheque fecha o painel sem escolher origem", enviar_e_esperar_fechar(), painel()[:400])
time.sleep(2)
ca = conta_a_pagar("Ck Forn A") or {}
confere("a conta Ck Forn A foi paga: aberto R$ 0,00 e status paid", ca.get("open_amount") == 0.0 and ca.get("status") == "paid", [ca.get("open_amount"), ca.get("status")])
ir(PAGAR)
confere("na tela, Ck Forn A deixou de estar em aberto", linha_da_tabela("Ck Forn A") is None or "R$ 0,00" in (linha_da_tabela("Ck Forn A") or ""), linha_da_tabela("Ck Forn A"))
c = cheque_api(100.0) or {}
confere("o cheque ficou 'repassado' ao Ck Fornecedor", c.get("status") == "repassado" and c.get("supplier_name") == "Ck Fornecedor", [c.get("status"), c.get("supplier_name")])
confere("o banco segue em R$ 300,00 (nenhum credito inventado)", saldo_da_conta() == BANCO0, saldo_da_conta())
confere("a gaveta segue igual", gaveta_da_loja() == GAVETA0, gaveta_da_loja())
confere("Ck Ana segue quitada depois do repasse", fiado_na_tela("Ck Ana") == 0.0, fiado_na_tela("Ck Ana"))
carteira()
confere("a carteira inteira nao mostra mais o cheque repassado", "R$ 100,00" not in valores_dos_cheques(), valores_dos_cheques())
carteira("repassado")
l = linha_cheque("R$ 100,00")
confere("em 'Repassados' a linha mostra 'Repassado a Ck Fornecedor'", "Repassado a Ck Fornecedor" in l, l)
bb = botoes_cheque("R$ 100,00") or []
confere("o repassado so tem 'Repassado voltou' (sem Depositar nem Voltou de vez)", bb == ["Repassado voltou"], bb)
confere("abre o painel 'Repassado voltou'", abrir_painel(lambda: clicar_no_cheque("R$ 100,00", "Repassado voltou")), painel()[:200])
enviar_painel()
time.sleep(1.5)
rec = esperar(lambda: erro_do_campo("Motivo"), 10) or ""
confere("sem motivo, a recusa aparece embaixo do campo Motivo e o painel segue aberto", rec != "" and painel_aberto(), rec)
preencher("Motivo", "Sem fundos")
confere("o fornecedor devolveu o cheque: o painel fecha", enviar_e_esperar_fechar(), painel()[:300])
time.sleep(2)
confere("Ck Ana volta a dever R$ 100,00 (tela e API)", fiado_na_tela("Ck Ana") == 100.0 and fiado_na_api("Ck Ana") == 100.0, [fiado_na_tela("Ck Ana"), fiado_na_api("Ck Ana")])
ca = conta_a_pagar("Ck Forn A") or {}
confere("a conta Ck Forn A volta a aberta com R$ 100,00", ca.get("open_amount") == 100.0 and ca.get("status") == "pending", [ca.get("open_amount"), ca.get("status")])
ir(PAGAR)
esperar(lambda: linha_da_tabela("Ck Forn A") is not None, 60)
confere("na tela de A pagar a conta Ck Forn A esta de volta", linha_da_tabela("Ck Forn A") is not None, linha_da_tabela("Ck Forn A"))
c = cheque_api(100.0) or {}
print("   situacao do cheque depois do 'Repassado voltou':", c.get("status"), c.get("return_reason"))
confere("o cheque saiu da carteira como devolvido (definitiva)", c.get("status") in ("devolvido", "devolvido_ao_cliente"), c.get("status"))
confere("o banco segue em R$ 300,00 e a gaveta igual", saldo_da_conta() == BANCO0 and gaveta_da_loja() == GAVETA0, [saldo_da_conta(), gaveta_da_loja()])
bd = banco_de_dados() or {"movimentos": {}, "baixas": {}}
print("   banco de dados:", json.dumps(bd))
confere("nenhum movimento de dinheiro novo: 1 no banco (so o saldo inicial) e 0 na gaveta", bd["movimentos"].get("banco") == {"n": 1, "liquido": 300} and bd["movimentos"].get("gaveta") == {"n": 0, "liquido": 0}, bd["movimentos"])
confere("a conta Ck Forn A tem 2 baixas (pagamento e estorno), liquido 0", bd["baixas"].get("Ck Forn A") == {"total": 2, "estornos": 1, "liquido": 0}, bd["baixas"].get("Ck Forn A"))
confere("Ck Ana tem 2 baixas (o cheque e o estorno), liquido 0", bd["baixas"].get("Ck Ana") == {"total": 2, "estornos": 1, "liquido": 0}, bd["baixas"].get("Ck Ana"))

# --- 2 ---------------------------------------------------------------------------------------------------------------
passo("2. A completar: venda no balcao sem CPF/CNPJ do emitente")
r = vender_com_cheque("Ck Fabio", 2, 20, {"number": "2001", "bank": "Sicoob", "agency": "0001", "account": "99887-1", "good_for": soma_dias(HOJE, 3)})
confere("a venda de R$ 20,00 no cheque sem CPF/CNPJ do emitente fecha (balcao nao exige)", r is True, r)
c = cheque_api(20.0) or {}
confere("o cheque de R$ 20,00 foi gravado 'A completar' (sem CPF/CNPJ)", c.get("incomplete") is True and c.get("holder_document") is None and c.get("agency") == "0001" and c.get("account") == "99887-1", c)
carteira()
l = linha_cheque("R$ 20,00")
confere("a carteira mostra o selo 'A completar' no cheque de R$ 20,00", "A completar" in l, l)
b = botoes_cheque("R$ 20,00") or []
confere("o incompleto tem Completar e NAO tem Depositar", "Completar" in b and "Depositar" not in b, b)
r = api("POST", "/api/v1/emporio/checks/" + c.get("id", "x") + "/deposit", {"bank_account_id": CONTA_ID})
confere("o servidor recusa depositar: 409 CHEQUE_INCOMPLETO com o campo holder_document", r["status"] == 409 and (r["body"] or {}).get("error", {}).get("code") == "CHEQUE_INCOMPLETO" and (r["body"] or {}).get("error", {}).get("field") == "holder_document", [r["status"], r["body"]])
confere("abre o painel Completar", abrir_painel(lambda: clicar_no_cheque("R$ 20,00", "Completar")), painel()[:200])
confere("o painel traz agencia e conta ja preenchidas e o CPF vazio", valor_do_campo("Agência") == "0001" and valor_do_campo("Conta") == "99887-1" and valor_do_campo("CPF ou CNPJ do emitente") == "", [valor_do_campo("Agência"), valor_do_campo("Conta"), valor_do_campo("CPF ou CNPJ do emitente")])
preencher("CPF ou CNPJ do emitente", "11111111111")
time.sleep(0.5)
enviar_painel()
time.sleep(2)
rec = esperar(lambda: erro_do_campo("CPF ou CNPJ do emitente"), 20) or ""
confere("CPF invalido recusa embaixo do campo CPF/CNPJ, com o painel aberto", rec != "" and rec != "invalido sem texto" and painel_aberto(), rec)
preencher("CPF ou CNPJ do emitente", CPF)
time.sleep(0.5)
confere("completar com CPF valido fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
time.sleep(2.5)
l = linha_cheque("R$ 20,00")
confere("o selo 'A completar' sumiu", "A completar" not in l and "Na carteira" in l, l)
b = botoes_cheque("R$ 20,00") or []
confere("agora tem Depositar e Corrigir, sem Completar", "Depositar" in b and "Corrigir" in b and "Completar" not in b, b)
confere("abre o painel Depositar", abrir_painel(lambda: clicar_no_cheque("R$ 20,00", "Depositar")), painel()[:200])
confere("escolhe a Ck Banco", escolher("Conta do depósito", CONTA) is True)
confere("o deposito fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
time.sleep(2)
c = cheque_api(20.0) or {}
confere("o cheque ficou 'depositado'", c.get("status") == "depositado", c.get("status"))
confere("o banco ainda nao ganhou o credito: segue em R$ 300,00 ate compensar", saldo_da_conta() == BANCO0, saldo_da_conta())

# --- 3 ---------------------------------------------------------------------------------------------------------------
passo("3. Devolucao temporaria e reapresentacao: Ck Beto")
r = receber_fiado_com_cheque("Ck Beto", "80,00", "1002")
confere("Ck Beto paga os R$ 80,00 com cheque completo", r is True and enviar_e_esperar_fechar(), r)
confere("Ck Beto deixa de dever", fiado_na_tela("Ck Beto") == 0.0 and fiado_na_api("Ck Beto") == 0.0, [fiado_na_tela("Ck Beto"), fiado_na_api("Ck Beto")])
carteira()
confere("abre o painel Depositar do cheque de R$ 80,00", abrir_painel(lambda: clicar_no_cheque("R$ 80,00", "Depositar")), painel()[:200])
escolher("Conta do depósito", CONTA)
confere("deposita", enviar_e_esperar_fechar(), painel()[:300])
time.sleep(2)
l = linha_cheque("R$ 80,00")
b = botoes_cheque("R$ 80,00") or []
confere("depositado: tem Compensou, Devolucao temporaria e Voltou de vez", "Depositado" in l and "Compensou" in b and "Devolução temporária" in b and "Voltou de vez" in b, [l, b])
confere("abre o painel Devolucao temporaria", abrir_painel(lambda: clicar_no_cheque("R$ 80,00", "Devolução temporária")), painel()[:200])
enviar_painel()
time.sleep(1.5)
confere("sem previsao e sem motivo, as duas recusas aparecem embaixo dos campos", erro_do_campo("Nova previsão de depósito") != "" and erro_do_campo("Motivo da devolução") != "", [erro_do_campo("Nova previsão de depósito"), erro_do_campo("Motivo da devolução")])
NOVA = soma_dias(HOJE, 7)
preencher("Nova previsão de depósito", NOVA)
preencher("Motivo da devolução", "Sem fundos, apresentar de novo")
confere("a devolucao temporaria fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
time.sleep(2)
l = linha_cheque("R$ 80,00")
confere("o cheque voltou como 'Reapresentado', 'Voltou do banco 1 vez', com a nova previsao " + br(NOVA), "Reapresentado" in l and "Voltou do banco 1 vez" in l and br(NOVA) in l, l)
confere("a divida de Ck Beto segue quitada", fiado_na_tela("Ck Beto") == 0.0 and fiado_na_api("Ck Beto") == 0.0, [fiado_na_tela("Ck Beto"), fiado_na_api("Ck Beto")])
carteira("reapresentado")
confere("a aba 'Reapresentados' traz o cheque de R$ 80,00 e so ele", valores_dos_cheques() == ["R$ 80,00"], valores_dos_cheques())
b = botoes_cheque("R$ 80,00") or []
confere("o reapresentado volta a ter Depositar e Voltou de vez", "Depositar" in b and "Voltou de vez" in b, b)
confere("abre o painel Depositar de novo", abrir_painel(lambda: clicar_no_cheque("R$ 80,00", "Depositar")), painel()[:200])
escolher("Conta do depósito", CONTA)
confere("deposita de novo", enviar_e_esperar_fechar(), painel()[:300])
time.sleep(2)
carteira()
confere("depositado outra vez", "Depositado" in linha_cheque("R$ 80,00"), linha_cheque("R$ 80,00"))
confere("abre o painel Voltou de vez", abrir_painel(lambda: clicar_no_cheque("R$ 80,00", "Voltou de vez")), painel()[:200])
preencher("Motivo", "Conta encerrada")
confere("Voltou de vez fecha o painel", enviar_e_esperar_fechar(), painel()[:300])
time.sleep(2)
confere("Ck Beto volta a dever R$ 80,00, uma vez so (nao R$ 160,00)", fiado_na_tela("Ck Beto") == 80.0 and fiado_na_api("Ck Beto") == 80.0, [fiado_na_tela("Ck Beto"), fiado_na_api("Ck Beto")])
c = cheque_api(80.0) or {}
confere("o cheque saiu da carteira como devolvido pelo banco", c.get("status") == "devolvido", c.get("status"))
confere("o banco segue em R$ 300,00", saldo_da_conta() == BANCO0, saldo_da_conta())
bd = banco_de_dados() or {"baixas": {}}
confere("Ck Beto tem 2 baixas (o cheque e um estorno), liquido 0", bd["baixas"].get("Ck Beto") == {"total": 2, "estornos": 1, "liquido": 0}, bd["baixas"].get("Ck Beto"))

# --- 4 ---------------------------------------------------------------------------------------------------------------
passo("4. Fiado com dinheiro (R$ 40,00) e cheque (R$ 60,00) na mesma liquidacao: Ck Carla")
GAVETA1 = gaveta_da_loja()
ir(FIADO)
confere("abre Receber de Ck Carla", abrir_pela_linha("Ck Carla", "Receber"), texto_do_main()[:200])
preencher("Valor recebido (R$)", "40,00")
escolher("Loja que recebe", LOJA)
confere("acrescenta outro meio", clicar_no_painel("Acrescentar outro meio"), painel()[:300])
time.sleep(1)
confere("a linha 2 vira Cheque", escolher_por_aria("Meio da linha 2", "Cheque") is True)
time.sleep(1)
preencher_por_aria("Valor da linha 2", "60,00")
for sufixo, valor in [("number", "1003"), ("bank", "Sicoob"), ("agency", "0001"), ("account", "12345-6"), ("holder_name", "Ck Carla"), ("holder_document", CPF), ("good_for", soma_dias(HOJE, 3))]:
    campo_cheque(sufixo, valor)
time.sleep(0.8)
p = painel()
confere("o painel diz 'Dinheiro: R$ 40,00 (soma de 2 linhas)' e 'Cheque: R$ 60,00'", "Dinheiro: R$ 40,00 (soma de 2 linhas)" in p and "Cheque: R$ 60,00" in p, p[-420:])
confere("o recebimento fecha o painel", enviar_e_esperar_fechar(), painel()[:400])
time.sleep(2)
confere("Ck Carla deixa de dever (a divida quitou)", fiado_na_tela("Ck Carla") == 0.0 and fiado_na_api("Ck Carla") == 0.0, [fiado_na_tela("Ck Carla"), fiado_na_api("Ck Carla")])
g = gaveta_da_loja()
confere("so o dinheiro entrou na gaveta: +R$ 40,00 (nao R$ 100,00)", g == GAVETA1 + 40.0, [GAVETA1, g])
confere("o banco segue em R$ 300,00", saldo_da_conta() == BANCO0, saldo_da_conta())
c = cheque_api(60.0) or {}
confere("o cheque de R$ 60,00 esta 'recebido' e completo", c.get("status") == "recebido" and c.get("incomplete") is False, [c.get("status"), c.get("incomplete")])
ir("/emporio/clientes?q=Ck%20Carla")
href = esperar(lambda: js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Ck Carla'); return a ? a.getAttribute('href') : null; })()"), 40)
confere("acha a ficha de Ck Carla", bool(href), href)
ir(str(href))
esperar(lambda: "Estornar" in texto_do_main(), 40)
print("   ficha de Ck Carla, recebimentos:", texto_do_main()[:900])
confere("a ficha tem 'Estornar liquidação' (a liquidacao tem as duas baixas)", abrir_botao_do_main("Estornar liquidação"), painel()[:200])
preencher("Motivo", "Cheque e dinheiro lancados errado")
confere("estornar a liquidacao fecha o painel", enviar_e_esperar_fechar(), painel()[:400])
time.sleep(2)
confere("Ck Carla volta a dever R$ 100,00", fiado_na_tela("Ck Carla") == 100.0 and fiado_na_api("Ck Carla") == 100.0, [fiado_na_tela("Ck Carla"), fiado_na_api("Ck Carla")])
c = cheque_api(60.0) or {}
confere("o cheque ainda na carteira foi devolvido ao cliente", c.get("status") == "devolvido_ao_cliente", c.get("status"))
confere("a gaveta voltou ao que era (so o dinheiro saiu de volta)", gaveta_da_loja() == GAVETA1, [GAVETA1, gaveta_da_loja()])
confere("o banco segue em R$ 300,00", saldo_da_conta() == BANCO0, saldo_da_conta())
carteira()
confere("o cheque de R$ 60,00 deixou a carteira", "R$ 60,00" not in valores_dos_cheques(), valores_dos_cheques())

# --- o CPF do emitente (passos 5 e 6b): a frase, onde ela aparece e o que sai para o servidor -------------------------
FRASE_CPF = "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para o emitente do cheque."
CPF_ERRADO = "52998224724"  # o CPF de teste com o ultimo digito trocado
NO_RECEBER = "Array.from(document.querySelectorAll('[role=dialog] input')).find(x => x.id.endsWith('-holder_document'))"


def digitar_no_campo(campo, valor):
    """Foca o campo, digita (setter nativo + input) e continua nele: e o que a pessoa faz antes de sair."""
    return js("(() => { const el = " + campo + "; if (!el) return 'SEM CAMPO'; el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return document.activeElement === el; })()")


def sair_do_campo(campo):
    js("(() => { const el = " + campo + "; if (el) el.blur(); })()")
    time.sleep(0.8)


def embaixo_do_campo(campo):
    """O texto do bloco do proprio campo (rotulo, input e o aviso), sem o resto do painel."""
    return js("(() => { const el = " + campo + "; return el ? el.parentElement.innerText : 'SEM CAMPO'; })()") or ""


def quantas_frases():
    """Quantas vezes a frase aparece na tela inteira (painel, pagina e aviso flutuante)."""
    return js("document.body.innerText.split(" + repr(FRASE_CPF) + ").length - 1")


def foco_no_campo(campo):
    return bool(js("(() => { const el = " + campo + "; return !!el && document.activeElement === el; })()"))


def existe_o_rotulo(rotulo):
    """Sem isto, 'nada embaixo do campo' passaria tambem com o campo ausente."""
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]') || document; return Array.from(raiz.querySelectorAll('label')).some(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); })()"))


def espiar_envios():
    """Anota todo POST no momento da chamada: e o que prova que o envio barrado na tela nao saiu."""
    js("(() => { window.__envios = []; const f = window.fetch; window.fetch = (...a) => { if (a[1] && a[1].method === 'POST') window.__envios.push(String(a[0])); return f(...a); }; })()")


def envios():
    return [u for u in (js("window.__envios || []") or []) if "loja-do-topo" not in u]


def confere_barrado_na_tela(onde, campo, rotulo_de_fora):
    """Q677: depois do envio, a frase uma vez so, no campo do CPF, com o foco nele, nada no `rotulo_de_fora`, nenhum POST."""
    confere_quando(onde + ": a frase aparece embaixo do campo do CPF", lambda: FRASE_CPF in embaixo_do_campo(campo), 10, lambda: embaixo_do_campo(campo))
    time.sleep(3)
    confere(onde + ": a frase aparece uma vez so na tela", quantas_frases() == 1, quantas_frases())
    confere(onde + ": nada embaixo de '" + rotulo_de_fora + "'", existe_o_rotulo(rotulo_de_fora) and erro_do_campo(rotulo_de_fora) == "", [existe_o_rotulo(rotulo_de_fora), erro_do_campo(rotulo_de_fora)])
    confere(onde + ": o foco esta no campo do CPF", foco_no_campo(campo), js("(() => { const a = document.activeElement; return a ? a.tagName + ' ' + a.id : 'NADA'; })()"))
    confere(onde + ": nada saiu para o servidor", envios() == [], envios())


# --- 5 ---------------------------------------------------------------------------------------------------------------
passo("5. CPF invalido no 'Outros meios' do receber fiado: Ck Davi")
GAVETA2 = gaveta_da_loja()
ir(FIADO)
confere("abre Receber de Ck Davi", abrir_pela_linha("Ck Davi", "Receber"), texto_do_main()[:200])
preencher("Valor recebido (R$)", "20,00")
escolher("Loja que recebe", LOJA)
clicar_no_painel("Acrescentar outro meio")
time.sleep(1)
escolher_por_aria("Meio da linha 2", "Cheque")
time.sleep(1)
preencher_por_aria("Valor da linha 2", "30,00")
for sufixo, valor in [("number", "1004"), ("bank", "Sicoob"), ("agency", "0001"), ("account", "12345-6"), ("holder_name", "Ck Davi"), ("holder_document", "11111111111"), ("good_for", soma_dias(HOJE, 3))]:
    campo_cheque(sufixo, valor)
time.sleep(0.8)
espiar_envios()
confere("antes de enviar: sem a frase e com o foco fora do campo do CPF", quantas_frases() == 0 and not foco_no_campo(NO_RECEBER), [quantas_frases(), foco_no_campo(NO_RECEBER)])
enviar_painel()
confere_barrado_na_tela("outros meios", NO_RECEBER, "Outros meios")
confere("o painel segue aberto", painel_aberto())
fechar_painel()
confere("Ck Davi segue devendo R$ 50,00 e a gaveta nao mexeu", fiado_na_api("Ck Davi") == 50.0 and gaveta_da_loja() == GAVETA2, [fiado_na_api("Ck Davi"), gaveta_da_loja(), GAVETA2])
confere("nenhum cheque de R$ 30,00 de Ck Davi foi gravado", cheque_api(30.0) is None, cheque_api(30.0))

# --- 6 ---------------------------------------------------------------------------------------------------------------
passo("6. Balcao: cheque completo; editar a venda traz os campos de volta")
r = vender_com_cheque("Ck Gabi", 3, 30, {"number": "4001", "bank": "Sicoob", "agency": "0002", "account": "55443-2", "holder_document": CPF_MASCARADO, "notes": "Entregue pelo filho", "good_for": soma_dias(HOJE, 4)})
confere("a venda de R$ 30,00 no cheque completo fecha", r is True, r)
c = cheque_api(30.0) or {}
confere("o cheque foi gravado completo, com os campos novos (CPF so digitos)", c.get("incomplete") is False and c.get("agency") == "0002" and c.get("account") == "55443-2" and c.get("holder_document") == CPF and c.get("notes") == "Entregue pelo filho", c)
VENDA_ID = c.get("sale_id") or ""
confere("o cheque tem a venda de origem", VENDA_ID != "", c.get("sale_id"))
ir("/emporio/vender?editar=" + VENDA_ID)
confere("o balcao abre editando a venda", bool(esperar(lambda: "Editando a venda nº" in texto_do_main(), 60)), texto_do_main()[:200])
time.sleep(2)
confere("a venda tem 1 cheque no formulario", bool(esperar(lambda: len(ler_ids("cheque-titular-")) == 1, 20)), ler_ids("cheque-titular-"))
campos = {"numero": ler_ids("cheque-numero-"), "banco": ler_ids("cheque-banco-"), "agencia": ler_ids("cheque-agencia-"), "conta": ler_ids("cheque-conta-"), "doc": ler_ids("cheque-documento-"), "obs": ler_ids("cheque-obs-"), "bom": ler_ids("cheque-bom-para-")}
print("   campos na edicao:", campos)
confere("o bloco do cheque completo vem aberto com os campos de volta (numero, banco, agencia, conta, CPF, observacao e data)", campos["numero"] == ["4001"] and campos["banco"] == ["Sicoob"] and campos["agencia"] == ["0002"] and campos["conta"] == ["55443-2"] and [re.sub(r"\D", "", x) for x in campos["doc"]] == [CPF] and campos["obs"] == ["Entregue pelo filho"] and campos["bom"] == [soma_dias(HOJE, 4)], campos)
enviar_botao("Salvar a venda nova")
ok_ = esperar(lambda: caminho_atual().startswith("/emporio/vendas/") and "Substitui a venda nº" in texto_do_main(), 90)
confere("salvar a venda nova funciona e abre a venda que substitui a antiga", bool(ok_), [caminho_atual(), texto_do_main()[:200]])
time.sleep(1.5)
lista = (api("GET", "/api/v1/emporio/checks?establishment_id=" + LOJA_ID + "&customer_id=" + (c.get("customer_id") or ""))["body"] or {}).get("data") or []
novos = [x for x in lista if float(x["amount"]) == 30.0 and x["status"] == "recebido"]
confere("a venda nova guardou UM cheque na carteira, completo e com os campos novos", len(novos) == 1 and novos[0]["incomplete"] is False and novos[0]["agency"] == "0002" and novos[0]["account"] == "55443-2" and novos[0]["holder_document"] == CPF and novos[0]["notes"] == "Entregue pelo filho", [(x["status"], x["incomplete"], x["agency"], x["holder_document"], x["notes"]) for x in lista])
carteira()
confere("a carteira tem uma linha de R$ 30,00, sem 'A completar'", valores_dos_cheques().count("R$ 30,00") == 1 and "A completar" not in linha_cheque("R$ 30,00"), [valores_dos_cheques(), linha_cheque("R$ 30,00")])

# --- 7 ---------------------------------------------------------------------------------------------------------------
passo("7. Pagar contas: duas contas, cheque maior que a conta, cheque que cobre tudo, cheque mais dinheiro")
ir(PAGAR)
esperar(lambda: linha_da_tabela("Ck Pagar Aviso") is not None and linha_da_tabela("Ck Pagar Misto") is not None, 60)
confere("as duas contas aparecem em A pagar", linha_da_tabela("Ck Pagar Aviso") is not None and linha_da_tabela("Ck Pagar Misto") is not None, texto_do_main()[:200])
marcar_na_lista("Ck Pagar Aviso", "Pagar selecionadas (1)")
confere("marca a segunda conta e o botao vira 'Pagar selecionadas (2)'", marcar_na_lista("Ck Pagar Misto", "Pagar selecionadas (2)"))
confere("abre o painel com duas contas", abrir_botao_do_main("Pagar selecionadas (2)"), painel()[:200])
time.sleep(1)
p = painel()
caixas = js("document.querySelectorAll('[role=dialog] input[type=checkbox]').length")
confere("com duas contas o bloco de cheques some: so o aviso 'uma conta por vez' e nenhuma caixa de cheque", "marque só uma conta" in p and caixas == 0, [caixas, p[:500]])
fechar_painel()
desmarcar_na_lista("Ck Pagar Misto")

confere("so Ck Pagar Aviso marcada: abre o painel", abrir_botao_do_main("Pagar selecionadas (1)"), painel()[:200])
time.sleep(1)
confere("abre o bloco dos cheques", abrir_cheques(), botao_dos_cheques())
p = painel()
confere("a lista de cheques mostra os de R$ 120, 90 e 45 com valor, emitente e previsao", all(t in p for t in ["R$ 120,00, cheque nº 9001", "R$ 90,00, cheque nº 9002", "R$ 45,00, cheque nº 9003", "emitente Ck Eva", "bom para " + br(soma_dias(HOJE, 3))]), p[:900])
confere("marca o cheque de R$ 120,00 (maior que a conta de R$ 90,00)", marcar("cheque nº 9001") is True)
time.sleep(1)
p = painel()
confere("aparece o aviso 'Os cheques somam R$ 120,00 e faltam R$ 90,00 na conta'", "Os cheques somam R$ 120,00 e faltam R$ 90,00 na conta" in p, p[:900])
clicar_no_bloco_dos_cheques()
confere("a pessoa fecha o bloco com o cheque marcado", botao_dos_cheques()[0] == "false", botao_dos_cheques())
enviar_painel()
time.sleep(1.5)
rec = esperar(lambda: erro_do_campo("Pagar com cheques da carteira"), 10) or ""
confere("o envio recusa embaixo do campo dos cheques (sem troco) e o painel segue aberto", "troco" in rec and painel_aberto(), rec)
ca = conta_a_pagar("Ck Pagar Aviso") or {}
confere("a recusa abre de novo o bloco que estava fechado", botao_dos_cheques()[0] == "true", botao_dos_cheques())
confere("a conta Ck Pagar Aviso segue aberta com R$ 90,00 e o cheque nº 9001 segue na carteira", ca.get("open_amount") == 90.0 and (cheque_api(120.0) or {}).get("status") == "recebido", [ca.get("open_amount"), (cheque_api(120.0) or {}).get("status")])
marcar("cheque nº 9001", False)
confere("marca o cheque de R$ 90,00, que cobre a conta inteira", marcar("cheque nº 9002") is True)
time.sleep(1)
p = painel()
confere("o botao vira 'Pagar R$ 90,00', sem aviso de troco", "Pagar R$ 90,00" in p and "o repasse não dá troco." not in p, p[-300:])
confere("o cheque que cobre tudo paga sem escolher a origem do dinheiro", enviar_e_esperar_fechar(), painel()[:400])
time.sleep(2)
ca = conta_a_pagar("Ck Pagar Aviso") or {}
confere("Ck Pagar Aviso foi paga (aberto R$ 0,00, paid)", ca.get("open_amount") == 0.0 and ca.get("status") == "paid", [ca.get("open_amount"), ca.get("status")])
c = cheque_api(90.0) or {}
confere("o cheque nº 9002 ficou 'repassado' ao Ck Fornecedor", c.get("status") == "repassado" and c.get("supplier_name") == "Ck Fornecedor", [c.get("status"), c.get("supplier_name")])
confere("o banco segue em R$ 300,00 e a gaveta igual", saldo_da_conta() == BANCO0 and gaveta_da_loja() == GAVETA2, [saldo_da_conta(), gaveta_da_loja()])

ir(PAGAR)
esperar(lambda: linha_da_tabela("Ck Pagar Misto") is not None, 60)
confere("marca Ck Pagar Misto (R$ 100,00)", marcar_na_lista("Ck Pagar Misto", "Pagar selecionadas (1)"))
confere("abre o painel", abrir_botao_do_main("Pagar selecionadas (1)"), painel()[:200])
time.sleep(1)
confere("abre o bloco dos cheques", abrir_cheques(), botao_dos_cheques())
confere("marca o cheque de R$ 45,00 (nº 9003)", marcar("cheque nº 9003") is True)
time.sleep(1)
confere("o dinheiro da conta vira R$ 55,00 (a conta menos o cheque)", valor_por_aria("Valor a pagar de Ck Pagar Misto") == "55,00", valor_por_aria("Valor a pagar de Ck Pagar Misto"))
p = painel()
confere("o painel mostra 'Total em cheque' R$ 45,00 e o botao 'Pagar R$ 100,00'", "Total em cheque" in p and "R$ 45,00" in p and "Pagar R$ 100,00" in p, p[-500:])
confere("escolhe a Ck Banco como origem do dinheiro", escolher_conta_de_origem() is True)
confere("cheque mais dinheiro paga e o painel fecha", enviar_e_esperar_fechar(), painel()[:400])
time.sleep(2)
ca = conta_a_pagar("Ck Pagar Misto") or {}
confere("Ck Pagar Misto foi paga (aberto R$ 0,00, paid)", ca.get("open_amount") == 0.0 and ca.get("status") == "paid", [ca.get("open_amount"), ca.get("status")])
confere("so os R$ 55,00 em dinheiro saíram da Ck Banco (300 - 55 = 245)", saldo_da_conta() == BANCO0 - 55.0, saldo_da_conta())
confere("o cheque nº 9003 ficou 'repassado'", (cheque_api(45.0) or {}).get("status") == "repassado", (cheque_api(45.0) or {}).get("status"))
bd = banco_de_dados() or {"movimentos": {}, "baixas": {}}
print("   banco de dados:", json.dumps(bd))
confere("Ck Pagar Aviso: 1 baixa de R$ 90,00 (so o cheque)", bd["baixas"].get("Ck Pagar Aviso") == {"total": 1, "estornos": 0, "liquido": 90}, bd["baixas"].get("Ck Pagar Aviso"))
confere("Ck Pagar Misto: 2 baixas somando R$ 100,00 (cheque e dinheiro)", bd["baixas"].get("Ck Pagar Misto") == {"total": 2, "estornos": 0, "liquido": 100}, bd["baixas"].get("Ck Pagar Misto"))
confere("no banco so entrou o saldo inicial (+300) e saiu o dinheiro (-55): 2 movimentos, liquido 245", bd["movimentos"].get("banco") == {"n": 2, "liquido": 245}, bd["movimentos"].get("banco"))

# --- 7b. CPF do emitente (C31, Q664) --------------------------------------------------------------------------------
passo("6b. CPF do emitente com digito errado: a frase aparece embaixo do campo ao sair dele, no balcao e no receber")
def confere_o_aviso(onde, campo):
    confere(onde + ": digita o CPF com digito errado", digitar_no_campo(campo, CPF_ERRADO) is True)
    time.sleep(0.8)
    confere(onde + ": ainda dentro do campo, sem a frase", FRASE_CPF not in embaixo_do_campo(campo), embaixo_do_campo(campo))
    sair_do_campo(campo)
    confere_quando(onde + ": ao sair do campo, a frase aparece embaixo dele", lambda: FRASE_CPF in embaixo_do_campo(campo), 10, lambda: embaixo_do_campo(campo))
    digitar_no_campo(campo, CPF)
    time.sleep(0.8)
    confere(onde + ": digitar de novo apaga a frase", FRASE_CPF not in embaixo_do_campo(campo), embaixo_do_campo(campo))
    sair_do_campo(campo)
    confere(onde + ": CPF certo, ao sair, nao mostra a frase", "SEM CAMPO" not in embaixo_do_campo(campo) and FRASE_CPF not in embaixo_do_campo(campo), embaixo_do_campo(campo))
    digitar_no_campo(campo, "")
    sair_do_campo(campo)
    confere(onde + ": campo vazio, ao sair, nao mostra a frase", "SEM CAMPO" not in embaixo_do_campo(campo) and FRASE_CPF not in embaixo_do_campo(campo), embaixo_do_campo(campo))
    digitar_no_campo(campo, CPF_ERRADO)
    sair_do_campo(campo)


ir(FIADO)
confere("receber: abre Receber de Ck Davi", abrir_pela_linha("Ck Davi", "Receber"), texto_do_main()[:200])
preencher("Valor recebido (R$)", "50,00")
escolher("Como o cliente pagou", "Cheque (fica na carteira até compensar)")
escolher("Loja que recebe", LOJA)
time.sleep(0.8)
confere_o_aviso("receber", NO_RECEBER)
espiar_envios()
enviar_painel()
time.sleep(5)
confere("receber: a frase aparece uma vez so, embaixo do campo do CPF", quantas_frases() == 1 and FRASE_CPF in embaixo_do_campo(NO_RECEBER), [quantas_frases(), embaixo_do_campo(NO_RECEBER)])
confere("receber: nada saiu para o servidor", painel_aberto() and envios() == [], envios())
fechar_painel()

NO_BALCAO = "document.querySelector('[id^=\"cheque-documento-\"]')"
ir("/emporio/vender")
escolher("Loja", LOJA)
confere("balcao: produto no carrinho", bool(esperar(lambda: buscar_e_adicionar("Ck Ração"), 30)))
# 2 unidades de R$ 10,00: a venda fecha nos R$ 20,00 do cheque e a unica recusa possivel e a do CPF
por_aria("Quantidade do item 1", "2")
time.sleep(0.5)
confere("balcao: cheque", cheque_e_fecha_a_janela())
por_aria("Valor em Cheque (R$)", "20", 0)
confere("balcao: escolhe o cliente", escolher_cliente("Ck Davi") is True)
clicar("Tenho os dados do cheque")
esperar(lambda: ler_ids("cheque-documento-") == [""], 10)
confere_o_aviso("balcao", NO_BALCAO)
# Digita o CPF errado SEM focar o campo: o aviso fica apagado, e quem tem de ligar e o envio barrado.
for v_ in (CPF, CPF_ERRADO):
    js("(() => { const el = " + NO_BALCAO + "; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(v_) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.5)
confere("balcao: antes de enviar, sem a frase e com o foco fora do campo do CPF", quantas_frases() == 0 and not foco_no_campo(NO_BALCAO), [quantas_frases(), foco_no_campo(NO_BALCAO)])
# anota o que o balcao manda ao servidor: sem isto, "nada gravado" passaria com a venda travada ainda na tela
espiar_envios()
enviar_botao("Fechar a venda")
confere_barrado_na_tela("balcao", NO_BALCAO, "Pagamento")
confere("balcao: a tela continua no Vender, sem venda registrada", caminho_atual().startswith("/emporio/vender") and "Venda registrada" not in texto_do_main(), caminho_atual())


def cheques_do_cliente(nome):
    r = api("GET", "/api/v1/emporio/checks?establishment_id=" + LOJA_ID)
    lista = (r["body"] or {}).get("data")
    return None if not isinstance(lista, list) else [[c["customer_name"], c["amount"]] for c in lista if c["customer_name"] == nome]


confere("balcao e receber: nada foi gravado com o CPF errado", fiado_na_api("Ck Davi") == 50.0 and cheques_do_cliente("Ck Davi") == [], [fiado_na_api("Ck Davi"), cheques_do_cliente("Ck Davi")])
# --- 8 ---------------------------------------------------------------------------------------------------------------
passo("8. Celular (390 px): o receber fiado com cheque nao rola de lado")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=1, mobile=True)
ir(FIADO)
confere("abre Receber de Ck Davi no celular", abrir_pela_linha("Ck Davi", "Receber"), texto_do_main()[:200])
escolher("Como o cliente pagou", "Cheque (fica na carteira até compensar)")
time.sleep(1)
larg = js("[document.documentElement.scrollWidth, window.innerWidth]")
caixa = js("(() => { const d = document.querySelector('[role=dialog]'); if (!d) return null; const b = d.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), d.scrollWidth, d.clientWidth]; })()")
confere("390 px: o painel com os campos do cheque cabe na largura e nao rola de lado", caixa is not None and caixa[0] >= 0 and caixa[1] <= 390 and caixa[2] <= caixa[3] + 1 and larg[0] <= larg[1], [caixa, larg])
fechar_painel()
ir(RECEBER_BASE + "?aba=cheques&loja=" + LOJA_ID)
time.sleep(2)
larg = js("[document.documentElement.scrollWidth, window.innerWidth]")
confere("390 px: a carteira de cheques nao rola a pagina de lado", larg[0] <= larg[1], larg)
cdp("Emulation.clearDeviceMetricsOverride")
