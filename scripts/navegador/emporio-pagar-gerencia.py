# Validacao viva do pagar com o dinheiro que esta com a gerencia (Q585, Q586):
# `docs/superpowers/specs/2026-12-24-emporio-ajustes-24-12-design.md`, secao 6.
#
#   1. Gestor: Caixa mostra R$ 500,00 com a gerencia da Matriz (e nada da Filial, de que ele nao e gestor)
#   2. A pagar: a lista de origens tem "Com a gerência: PG Matriz", sem a Filial; sem origem, recusa no campo
#   3. Paga R$ 200,00 pela gerencia: sem campo de caixa, vai para Pagas, saldo R$ 300,00
#   4. R$ 600,00 recusa na tela (origem unica e outra saida) e no servidor (409)
#      4b. com a Data do pagamento de ontem, R$ 200,00 recusa pelo saldo daquele dia (Q589, Q590), e a conta fica
#   5. Foco 4: Adicionar conta (Gestor e Dono) e Lancamento direto (Dono) nao tem a opcao da gerencia
#   6. O Financeiro nao ve a opcao; o Gestor nao estorna; o Dono estorna e o saldo volta a R$ 500,00
#   7. Acima do teto: vira pedido "Com a gerência: PG Matriz", aprovado pelo Dono
#
# cenario: scripts/_cenario-emporio-pagar-gerencia.ts
# sessao: dono pg-dono@teste.local
# sessao: gestor pg-gestor@teste.local
# sessao: fin pg-fin@teste.local
import datetime
import os
import tempfile

PAGAR = "/emporio/financeiro/pagar"
CAIXA = "/emporio/caixa"
GERENCIA = "Com a gerência: PG Matriz"
CAPTURAS = os.environ.get("TIBE_CAPTURAS") or os.path.join(tempfile.gettempdir(), "tibe-pagar-gerencia")
os.makedirs(CAPTURAS, exist_ok=True)


def foto(nome):
    try:
        capture_screenshot(CAPTURAS + "/" + nome + ".png", max_dim=1900)
    except Exception as e:
        print("   (sem captura " + nome + ": " + str(e)[:120] + ")")


def limpo(expr):
    return (js("(" + expr + ").replace(/\\u00a0/g, ' ')") or "")


def main_texto():
    return limpo("(document.querySelector('main') || { innerText: '' }).innerText")


def painel_texto():
    return limpo("(document.querySelector('[role=dialog]') || { innerText: '' }).innerText")


def linhas():
    return js("Array.from(document.querySelectorAll('main tbody tr')).map(r => Array.from(r.children).map(c => c.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim()).filter(x => x !== '').join(' | '))") or []


def com(trecho):
    return [l for l in linhas() if trecho in l]


def _gatilho(rotulo):
    return "(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"


def _ler_opcoes():
    return js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.replace(/\\u00a0/g, ' ').trim())") or []


def opcoes_de(rotulo, nome_da_foto=""):
    """Abre o Select do campo, le as opcoes e fecha com Escape."""
    if _abrir_select(_gatilho(rotulo)) != "ABERTO":
        return ["NAO ABRIU " + rotulo]
    time.sleep(0.6)
    nomes = _ler_opcoes()
    if nome_da_foto:
        foto(nome_da_foto)
    press_key("Escape")
    time.sleep(0.6)
    return nomes


def escolher_que_comeca(gatilho, prefixo):
    if _abrir_select(gatilho) != "ABERTO":
        return False
    time.sleep(0.6)
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr(prefixo) + "))")
    if not xy:
        press_key("Escape")
        return False
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def marcar_conta(nome):
    return js("(() => { const i = document.querySelector('main input[aria-label=' + JSON.stringify('Marcar ' + " + repr(nome) + ") + ']'); if (!i) return 'SEM CAMPO'; if (!i.checked) i.click(); return i.checked; })()")


def abrir_pagar(nome):
    """Na aba Contas, marca a conta e abre o painel Pagar contas (repete ate a pagina hidratar)."""
    ir(PAGAR)
    esperar(lambda: nome in main_texto(), 30)
    fim_em = time.time() + 60
    while time.time() < fim_em:
        marcar_conta(nome)
        if clicar("Pagar selecionadas (1)") and esperar(painel_aberto, 6):
            time.sleep(1)
            return True
        time.sleep(2)
    return False


def abrir_painel(botao):
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if clicar(botao) and esperar(painel_aberto, 6):
            time.sleep(1)
            return True
        time.sleep(2)
    return False


def fechar_painel():
    for _ in range(3):
        if not painel_aberto():
            return True
        press_key("Escape")
        time.sleep(1)
    return not painel_aberto()


def saldo_gerencia_na_tela():
    ir(CAIXA + "?aba=gavetas")
    esperar(lambda: "Com a gerência" in main_texto(), 40)
    import re
    return re.findall(r"Com a gerência:\s*(R\$ [\d\.]+,\d\d)", main_texto())


def tem_gerencia(opcoes):
    return any("gerência" in o.lower() for o in opcoes)


# --- 1 -------------------------------------------------------------------------------------------------------
passo("1. Gestor: Caixa mostra R$ 500,00 com a gerencia da Matriz, caixa sem turno")
entrar("gestor")
saldos = saldo_gerencia_na_tela()
confere("o gestor ve um unico saldo de gerencia, R$ 500,00", saldos == ["R$ 500,00"], saldos)
confere("o gestor nao ve a PG Filial no Caixa", "PG Filial" not in main_texto(), texto_principal(300))
foto("01-caixa-500")

# --- 2 -------------------------------------------------------------------------------------------------------
passo("2. A pagar: origens, textos do painel e recusa sem origem")
confere("abre o painel Pagar contas com a PG Racao", abrir_pagar("PG Racao"))
papel = painel_texto()
confere("descricao do painel: sai do lugar que voce escolher", "O dinheiro sai do lugar que você escolher, e o pagamento entra no caixa do Empório." in papel, papel[:200])
confere("placeholder Escolha de onde sai", "Escolha de onde sai" in limpo("(" + _gatilho("De onde sai o dinheiro") + " || { innerText: '' }).innerText"))
enviar_painel()
r = esperar(lambda: erro_do_campo("De onde sai o dinheiro"), 10)
confere("sem origem: recusa no campo", (r or "").replace("\u00a0", " ") == "Diga de onde sai o dinheiro.", r)
foto("02-sem-origem")
ops = opcoes_de("De onde sai o dinheiro", "03-opcoes-gestor")
print("   opcoes do gestor: " + str(ops))
confere("tem a gerencia da Matriz com o saldo", GERENCIA + " (R$ 500,00)" in ops, ops)
confere("nao tem a gerencia da Filial", not any("PG Filial" in o for o in ops), ops)
ordem = [o.split(":")[0] for o in ops]
confere("ordem: Gaveta, Com a gerencia, Conta", ordem == ["Gaveta", "Com a gerência", "Conta"], ordem)

# --- 3 -------------------------------------------------------------------------------------------------------
passo("3. Paga R$ 200,00 pela gerencia, com o caixa fechado")
confere("escolhe a gerencia", escolher_que_comeca(_gatilho("De onde sai o dinheiro"), GERENCIA))
confere("o campo de caixa nao aparece", "Caixa de onde sai o dinheiro" not in painel_texto(), painel_texto()[:300])
foto("04-gerencia-escolhida")
enviar_painel()
confere("o painel fecha", bool(esperar(lambda: not painel_aberto(), 60)), painel_texto()[-300:])
confere("aviso Conta paga.", bool(esperar(lambda: "Conta paga." in limpo("document.body.innerText"), 8)))
confere("a PG Racao saiu de Contas", bool(esperar(lambda: not com("PG Racao"), 30)), linhas())
ir(PAGAR + "?aba=pagas")
esperar(lambda: com("PG Racao"), 30)
confere("em Pagas: Com a gerência: PG Matriz", bool(com("PG Racao")) and GERENCIA in com("PG Racao")[0], com("PG Racao"))
confere("o gestor nao ve Estornar em Pagas", not js("!!Array.from(document.querySelectorAll('main a, main button')).find(x => x.innerText.trim() === 'Estornar')"))
foto("05-pagas")
entry_racao = js("(() => { const a = Array.from(document.querySelectorAll('main tbody a')).find(x => x.innerText.trim() === 'PG Racao'); return a ? a.getAttribute('href') : ''; })()") or ""
confere("o nome da conta leva ao lancamento", entry_racao.startswith("/emporio/financeiro/lancamentos/"), entry_racao)
saldos = saldo_gerencia_na_tela()
confere("Caixa: R$ 300,00 com a gerencia", saldos == ["R$ 300,00"], saldos)
foto("06-caixa-300")

# --- 4 -------------------------------------------------------------------------------------------------------
passo("4. R$ 600,00: falta de saldo, na tela e no servidor")
FRASE_600 = "Saldo insuficiente com a gerência da PG Matriz: há R$ 300,00 e as contas somam R$ 600,00."
confere("abre o painel com a PG Adubo", abrir_pagar("PG Adubo"))
confere("escolhe a gerencia", escolher_que_comeca(_gatilho("De onde sai o dinheiro"), GERENCIA))
js("window.__posts = 0; const f = window.fetch; window.fetch = (u, o) => { if (String(u).includes('/payables/pay')) window.__posts++; return f(u, o); }")
enviar_painel()
r = (esperar(lambda: erro_do_campo("De onde sai o dinheiro"), 10) or "").replace("\u00a0", " ")
confere("recusa com a frase no campo De onde sai o dinheiro", r == FRASE_600, r)
confere("o foco foi para o campo recusado", bool(js("(() => { const t = " + _gatilho("De onde sai o dinheiro") + "; return !!t && (t === document.activeElement || t.contains(document.activeElement)); })()")))
confere("a tela recusou antes de enviar (nenhum POST)", js("window.__posts") == 0, js("window.__posts"))
confere("o painel continua aberto", painel_aberto())
foto("07-sem-saldo")
# outra saida: conta como primeira origem, R$ 350,00 pela gerencia
confere("troca a origem para a conta", escolher_que_comeca(_gatilho("De onde sai o dinheiro"), "Conta: PG Banco"))
confere("acrescenta outra saida", clicar("Acrescentar outra saída"))
time.sleep(1)
confere("a saida 2 e a gerencia", escolher_que_comeca("document.querySelector('[role=dialog] [aria-label=\"Origem da saída 2\"]')", GERENCIA))
js("(() => { const el = document.querySelector('[role=dialog] input[aria-label=\"Valor da saída 2\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '350'); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
time.sleep(0.8)
enviar_painel()
r = (esperar(lambda: erro_do_campo("Outras saídas do dinheiro"), 10) or "").replace("\u00a0", " ")
confere("com outra saida: recusa embaixo de Outras saidas, com R$ 350,00", "Saldo insuficiente com a gerência da PG Matriz: há R$ 300,00 e as contas somam R$ 350,00." in r, r)
foto("08-sem-saldo-outra-saida")
fechar_painel()
contas = ((api("GET", "/api/v1/emporio/establishments") or {}).get("body") or {}).get("data") or []
matriz = next((l["id"] for l in contas if l["name"] == "PG Matriz"), "")
ir(PAGAR)
esperar(lambda: com("PG Adubo"), 30)
entry_adubo = js("(() => { const a = Array.from(document.querySelectorAll('main tbody a')).find(x => x.innerText.trim() === 'PG Adubo' && (x.getAttribute('href') || '').includes('/lancamentos/')); return a ? a.getAttribute('href') : ''; })()") or ""
if not entry_adubo:
    lista = ((api("GET", "/api/v1/emporio/payables?status=pending") or {}).get("body") or {}).get("data") or []
    entry_adubo = next((c["entry_id"] for c in lista if "PG Adubo" in (c.get("name") or "") or "PG Adubo" in (c.get("description") or "")), "")
    print("   entry pela API: " + str(entry_adubo))
entry_adubo = entry_adubo.split("?")[0].split("/")[-1]
resp = api("POST", "/api/v1/emporio/payables/pay", {"entry_ids": [entry_adubo], "from": {"manager_establishment_id": matriz}})
erro = ((resp or {}).get("body") or {}).get("error") or {}
confere("o servidor recusa com 409 INSUFFICIENT_CASH no campo from", resp["status"] == 409 and erro.get("code") == "INSUFFICIENT_CASH" and erro.get("field") == "from", [resp["status"], resp.get("body")])
confere("a frase do servidor e a mesma", (erro.get("message") or "").replace("\u00a0", " ") == FRASE_600, erro.get("message"))
saldos = saldo_gerencia_na_tela()
confere("nada saiu: continua R$ 300,00", saldos == ["R$ 300,00"], saldos)

# --- 4b ------------------------------------------------------------------------------------------------------
# Q589 e Q590: o saldo do cenario nasce hoje. Com a data de ontem, R$ 200,00 cabem no total (R$ 300,00) e nao no dia.
passo("4b. Data do pagamento ontem: R$ 200,00 recusa pelo saldo do dia, e a conta segue em aberto")
hoje = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).date()
ontem = hoje - datetime.timedelta(days=1)
# Q662: o ano so aparece quando o dia e de outro ano (em 1o de janeiro, ontem e do ano passado).
FRASE_ONTEM = "Em " + ontem.strftime("%d/%m" if ontem.year == hoje.year else "%d/%m/%Y") + " havia R$ 0,00 com a gerência da PG Matriz, e as contas somam R$ 200,00."
confere("abre o painel com a PG Adubo", abrir_pagar("PG Adubo"))
js("(() => { const el = document.querySelector('[role=dialog] input[aria-label=\"Valor a pagar de PG Adubo\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '200'); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
time.sleep(0.8)
confere("escolhe a gerencia", escolher_que_comeca(_gatilho("De onde sai o dinheiro"), GERENCIA))
confere("muda a Data do pagamento para ontem", preencher("Data do pagamento", ontem.isoformat()) not in ("SEM ROTULO", "SEM CAMPO"))
time.sleep(0.8)
confere("o botao diz Pagar R$ 200,00", "Pagar R$ 200,00" in painel_texto(), painel_texto()[-200:])
enviar_painel()
r = (esperar(lambda: erro_do_campo("De onde sai o dinheiro") or not painel_aberto(), 60) and erro_do_campo("De onde sai o dinheiro") or "").replace("\u00a0", " ")
confere("recusa com o saldo de ontem embaixo de De onde sai o dinheiro", r == FRASE_ONTEM, r)
confere("o painel continua aberto", painel_aberto())
foto("08b-saldo-de-ontem")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
time.sleep(0.8)
cabe = js("(() => { const d = document.querySelector('[role=dialog]'); const p = Array.from(d.querySelectorAll('p,span,div')).filter(x => x.children.length === 0 && x.innerText.startsWith('Em ') && x.innerText.includes('as contas somam'))[0]; if (!p) return null; p.scrollIntoView({ block: 'center' }); const r = p.getBoundingClientRect(); return { esquerda: r.left, direita: r.right, cortada: p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1, painel: d.scrollWidth > d.clientWidth + 1 }; })()")
confere("celular (390 px): a frase cabe inteira e o painel nao rola de lado", bool(cabe) and cabe["esquerda"] >= 0 and cabe["direita"] <= 390 and not cabe["cortada"] and not cabe["painel"], cabe)
foto("08c-saldo-de-ontem-celular")
cdp("Emulation.clearDeviceMetricsOverride")
time.sleep(0.5)
fechar_painel()
ir(PAGAR)
esperar(lambda: com("PG Adubo"), 30)
confere("a PG Adubo segue em aberto, por R$ 600,00 e sem baixa parcial", bool(com("PG Adubo")) and "R$ 600,00" in com("PG Adubo")[0] and "Parcial" not in com("PG Adubo")[0], com("PG Adubo"))
saldos = saldo_gerencia_na_tela()
confere("nada saiu com a data de ontem: continua R$ 300,00", saldos == ["R$ 300,00"], saldos)

# --- 5 -------------------------------------------------------------------------------------------------------
passo("5. Foco 4: a gerencia nao aparece em Adicionar conta nem em Lancamento direto")


def origens_da_conta_nova(quem):
    ir(PAGAR)
    esperar(lambda: "Adicionar conta" in main_texto(), 30)
    confere(quem + ": abre Adicionar conta", abrir_painel("Adicionar conta"))
    if len(((api("GET", "/api/v1/emporio/establishments") or {}).get("body") or {}).get("data") or []) > 1 and quem == "Dono":
        confere("Dono: escolhe a loja PG Matriz", escolher("Loja", "PG Matriz") is True)
    confere(quem + ": status Paga", escolher("Status", "Paga") is True)
    time.sleep(1)
    ops = opcoes_de("De onde sai o dinheiro", "09-adicionar-conta-" + quem.lower())
    print("   " + quem + ", Adicionar conta: " + str(ops))
    fechar_painel()
    return ops


ops = origens_da_conta_nova("Gestor")
confere("Gestor, Adicionar conta: tem origens e nenhuma e da gerencia", any(o.startswith("Conta:") for o in ops) and not tem_gerencia(ops), ops)
entrar("dono")
ops = origens_da_conta_nova("Dono")
confere("Dono, Adicionar conta: tem origens e nenhuma e da gerencia", any(o.startswith("Conta:") for o in ops) and not tem_gerencia(ops), ops)
ir("/emporio/financeiro")
confere("Dono: abre Lancamento direto", abrir_painel("Lançamento direto"))
confere("escolhe a loja PG Matriz", escolher("Loja", "PG Matriz") is True)
confere("escolhe Saida", escolher("Tipo", "Saída") is True)
ops = opcoes_de("De onde sai o dinheiro", "10-lancamento-direto")
print("   Dono, Lancamento direto: " + str(ops))
confere("Lancamento direto: tem origens e nenhuma e da gerencia", any(o.startswith("Conta:") for o in ops) and not tem_gerencia(ops), ops)
fechar_painel()

# --- 6 -------------------------------------------------------------------------------------------------------
passo("6. Financeiro nao ve a gerencia; o Dono estorna e o saldo volta")
entrar("fin")
confere("Financeiro: abre Pagar contas", abrir_pagar("PG Adubo"))
ops = opcoes_de("De onde sai o dinheiro", "11-opcoes-financeiro")
print("   opcoes do Financeiro: " + str(ops))
confere("Financeiro: so conta bancaria, sem gerencia", bool(ops) and all(o.startswith("Conta:") for o in ops), ops)
fechar_painel()
resp = api("POST", "/api/v1/emporio/payables/pay", {"entry_ids": [entry_adubo], "from": {"manager_establishment_id": matriz}})
erro = ((resp or {}).get("body") or {}).get("error") or {}
confere("Financeiro pela API: recusa de permissao, com a frase", resp["status"] in (403, 422) and "Só o gestor da loja paga" in (erro.get("message") or ""), [resp["status"], erro])

entrar("dono")
ir(entry_racao)
esperar(lambda: "PG Racao" in main_texto(), 30)
foto("12-lancamento-antes-do-estorno")
confere("o detalhe da conta diz Com a gerência: PG Matriz (spec 6.3.9)", GERENCIA in main_texto(), texto_principal(900))
confere("abre Estornar a baixa", abrir_painel("Estornar"))
confere("preenche o motivo", preencher("Motivo", "prova viva") not in ("SEM ROTULO", "SEM CAMPO"))
enviar_painel()
confere("o painel de estorno fecha", bool(esperar(lambda: not painel_aberto(), 60)), painel_texto()[-300:])
time.sleep(2)
foto("13-lancamento-estornado")
saldos = saldo_gerencia_na_tela()
confere("Dono: Matriz volta a R$ 500,00 e Filial segue R$ 90,00", sorted(saldos) == ["R$ 500,00", "R$ 90,00"], saldos)
ir(PAGAR)
confere("a PG Racao volta para Contas", bool(esperar(lambda: com("PG Racao"), 30)), linhas())
ir(PAGAR + "?aba=pagas")
esperar(lambda: com("PG Racao"), 30)
confere("Pagas mostra o estorno na mesma origem", len(com("PG Racao")) == 2 and all(GERENCIA in l for l in com("PG Racao")), com("PG Racao"))

# --- 7 -------------------------------------------------------------------------------------------------------
passo("7. Acima do teto: pedido com a gerencia, aprovado pelo Dono")
resp = api("PATCH", "/api/v1/emporio/settings/approval", {"payment_approval_limit": 50})
confere("teto de R$ 50,00 gravado", resp["status"] == 200, [resp["status"], resp.get("body")])
entrar("gestor")
confere("gestor abre o painel com a PG Frete", abrir_pagar("PG Frete"))
confere("escolhe a gerencia", escolher_que_comeca(_gatilho("De onde sai o dinheiro"), GERENCIA))
enviar_painel()
confere("o painel fecha", bool(esperar(lambda: not painel_aberto(), 60)), painel_texto()[-300:])
confere("aviso de aprovacao", bool(esperar(lambda: "Ficou esperando aprovação do Dono ou do Gerente geral." in limpo("document.body.innerText"), 8)))
saldos = saldo_gerencia_na_tela()
confere("o pedido nao tira dinheiro: R$ 500,00", saldos == ["R$ 500,00"], saldos)
entrar("dono")
ir("/emporio/financeiro/aprovacoes")
esperar(lambda: "PG" in main_texto(), 30)
foto("14-aprovacao-pendente")
confere("Aprovacoes diz Com a gerência: PG Matriz", GERENCIA in main_texto(), texto_principal(600))
confere("e nao diz Sai de gaveta", "Sai de gaveta" not in main_texto())
confere("abre Aprovar", bool(esperar(lambda: clicar("Aprovar"), 20)))
time.sleep(1.5)
dialogo = limpo("(document.querySelector('[role=alertdialog], [role=dialog]') || { innerText: '' }).innerText")
print("   dialogo de aprovar: " + dialogo.replace("\n", " | "))
foto("15-dialogo-aprovar")
confere("confirma Aprovar e pagar", bool(clicar("Aprovar e pagar")))
confere("aviso de aprovado", bool(esperar(lambda: "Pagamento aprovado e feito." in limpo("document.body.innerText"), 40)))
saldos = saldo_gerencia_na_tela()
confere("depois de aprovado: Matriz R$ 400,00", "R$ 400,00" in saldos, saldos)
ir(PAGAR + "?aba=pagas")
esperar(lambda: com("PG Frete"), 30)
confere("Pagas: a PG Frete saiu Com a gerência: PG Matriz", bool(com("PG Frete")) and GERENCIA in com("PG Frete")[0], com("PG Frete"))
foto("16-pagas-final")
print("   capturas em " + CAPTURAS)
