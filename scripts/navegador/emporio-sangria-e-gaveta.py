# Validacao viva da sangria na hora e do Desfazer (Q695, Q696, Q703), da confirmacao de quem recebe (loja com a chave
# ligada) e da passagem entre gavetas pelo mesmo painel, pela tela:
#
#   1. Dono: o painel da Sangria e seus tres destinos; o destino volta a Gerencia ao reabrir
#   2. Loja sem a chave: a sangria ENTRA NA HORA (conta e gerencia sobem no mesmo passo, sem "Aguardando")
#   3. Outra gaveta pelo mesmo formulario
#   4. Desfazer: com sucesso e com recusa (o dinheiro ja saiu do destino)
#   5. Quem ve o botao Desfazer (quem fez, o Gestor da loja, o Dono; outro Vendedor nao)
#   6. Recusa da conta que mudou de empresa, no campo
#   7. Loja com a chave: aguardando (desfaz), confirmada por quem recebeu (SEM Desfazer), a linha das outras lojas
#   8. Encerrar: a frase do malote so na loja com a chave
#   9. Transferir com uma loja escolhida; 360, 390 e 1280 px
#  10. Gaveta que fecha com o painel aberto; sem gaveta aberta, a opcao desligada
#  11. O impresso do turno (A4 e bobina): na hora, confirmada, a confirmar e desfeita
#
# cenario: scripts/_cenario-emporio-sangria-e-gaveta.ts
# sessao: dono sg-dono@teste.local
# sessao: fin sg-fin@teste.local
# sessao: gestor sg-gestor@teste.local
# sessao: vend sg-vend@teste.local
# sessao: vend2 sg-vend2@teste.local
import base64
import os
import subprocess
import tempfile

NBSP = chr(160)
LOJA1 = "SG Loja 1"
LOJA2 = "SG Loja 2"
LOJA3 = "SG Loja 3"
CAIXA = "/emporio/caixa"
GAVETAS = CAIXA + "?aba=gavetas"
CONTAS = CAIXA + "?aba=contas"
FOTOS = os.environ.get("TIBE_FOTOS") or os.path.join(tempfile.gettempdir(), "tibe-sg-fotos")
FRASE_MALOTE = "O malote fica aguardando até alguém confirmar o valor recebido."

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def texto_do_corpo():
    return (js("(document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def aviso_passageiro(frase, segundos=25):
    return bool(_logo(lambda: frase in texto_do_corpo(), segundos))


# O cartao de uma loja na tela do Caixa: o <div> que tem o <h3> com o nome dela.
CARTAO = "(() => { const h = Array.from(document.querySelectorAll('main h3')).find(x => x.innerText.trim() === %s); return h && h.parentElement.parentElement; })()"


def cartao_texto(loja):
    return (js("(() => { const c = " + (CARTAO % repr(loja)) + "; return c ? c.innerText : ''; })()") or "").replace(NBSP, " ")


def na_gaveta(loja, valor):
    return "(na gaveta: R$ " + valor + ")" in cartao_texto(loja)


def botoes_do_cartao(loja):
    return js("(() => { const c = " + (CARTAO % repr(loja)) + "; return c ? Array.from(c.querySelectorAll('button')).map(b => b.innerText.trim()) : []; })()") or []


def clicar_no_cartao(loja, rotulo):
    return bool(js("(() => { const c = " + (CARTAO % repr(loja)) + "; const b = c && Array.from(c.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


# As linhas de "Sangrias deste turno" do cartao: o texto de cada uma e se tem o botao Desfazer.
LINHAS = "(() => { const c = %s; const p = c && Array.from(c.querySelectorAll('p')).find(x => x.innerText.trim() === 'Sangrias deste turno'); return p ? Array.from(p.parentElement.querySelectorAll('li')) : []; })()"


def sangrias(loja):
    expr = LINHAS % (CARTAO % repr(loja))
    return js(expr + ".map(li => ({ texto: li.innerText.replace(/\\u00a0/g, ' ').replace(/\\n+/g, ' '), botao: Array.from(li.querySelectorAll('button')).some(b => b.innerText.trim() === 'Desfazer') }))") or []


def sangria_de(loja, valor):
    achadas = [l for l in sangrias(loja) if "R$ " + valor + "," in l["texto"]]
    return achadas[0] if len(achadas) == 1 else {"texto": "LINHAS: " + str(sangrias(loja)), "botao": None}


def clicar_desfazer(loja, valor):
    expr = LINHAS % (CARTAO % repr(loja))
    return bool(js("(() => { const li = " + expr + ".find(x => x.innerText.replace(/\\u00a0/g, ' ').includes('R$ " + valor + ",')); const b = li && Array.from(li.querySelectorAll('button')).find(x => x.innerText.trim() === 'Desfazer'); if (!b) return false; b.click(); return true; })()"))


def confirmar_no_dialogo():
    return bool(js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === 'Desfazer'); if (!b) return false; b.click(); return true; })()"))


def botoes_do_dialogo():
    return js("Array.from(document.querySelectorAll('[role=dialog] button')).map(b => b.innerText.trim()).filter(Boolean)") or []


def clicar_na_linha(trecho, rotulo):
    return bool(js("(() => { const r = Array.from(document.querySelectorAll('main tr')).find(x => x.innerText.includes(" + repr(trecho) + ")); const b = r && Array.from(r.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def linha_da_conta(nome):
    return (js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.split(/[\\t\\n]/)[0].trim() === " + repr(nome) + "); return r ? r.innerText : ''; })()") or "").replace(NBSP, " ")


def conta_no_caixa(nome):
    """A linha da conta na aba Contas. Sai da aba Gavetas e volta a ela (sem painel aberto)."""
    ir(CONTAS)
    esperar(lambda: linha_da_conta(nome) != "", 30)
    texto = linha_da_conta(nome)
    ir(GAVETAS)
    return texto


def celula_do_destino(trecho):
    return (js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.includes(" + repr(trecho) + ")); const t = r && r.closest('table'); const cabecas = t ? Array.from(t.querySelectorAll('th')).map(x => x.innerText.trim().toUpperCase()) : []; const i = cabecas.indexOf('DESTINO'); const c = r && i >= 0 ? r.querySelectorAll('td')[i] : null; return c ? c.innerText.trim() : ''; })()") or "").replace(NBSP, " ")


def titulos():
    return js("Array.from(document.querySelectorAll('main h2')).map(h => h.innerText.trim())") or []


def abas():
    return js("Array.from(document.querySelectorAll('nav[aria-label=\"Abas do Caixa\"] a')).map(a => a.innerText.trim().replace(/\\u00a0/g, ' '))") or []


def preenchido(rotulo, valor):
    return preencher(rotulo, valor) not in ("SEM ROTULO", "SEM CAMPO")


def abrir_painel(clique, nome):
    ok = clique()
    time.sleep(1.5)
    confere("abre o painel: " + nome, ok and esperar(painel_aberto, 15))


def escape():
    press_key("Escape")
    time.sleep(0.8)


def fechar_painel():
    escape()
    if painel_aberto():
        escape()
    esperar(lambda: not painel_aberto(), 10)


def sem_rolagem_horizontal():
    return js("document.documentElement.scrollWidth <= document.documentElement.clientWidth")


def medida():
    return js("document.documentElement.scrollWidth + ' de ' + document.documentElement.clientWidth")


def painel_cabe():
    return js("(() => { const d = document.querySelector('[role=dialog]'); if (!d) return false; const r = d.getBoundingClientRect(); return d.scrollWidth <= d.clientWidth + 1 && r.left >= -1 && r.right <= innerWidth + 1; })()")


def foto(nome):
    os.makedirs(FOTOS, exist_ok=True)
    dados = cdp("Page.captureScreenshot", format="png", captureBeyondViewport=False)["data"]
    with open(os.path.join(FOTOS, nome + ".png"), "wb") as f:
        f.write(base64.b64decode(dados))


def opcoes_abertas():
    return js("Array.from(document.querySelectorAll('[role=option]')).map(o => ({ t: o.innerText.trim(), d: o.getAttribute('aria-disabled') === 'true' }))") or []


def abrir_lista_do_campo(rotulo):
    return _abrir_select(_gatilho_do_campo(rotulo))


def destino_escolhido():
    return (js("(() => { const t = " + _gatilho_do_campo("Para onde vai") + "; return t ? t.innerText.trim() : ''; })()") or "")


def sangrar(loja, valor, destino=None, aviso=None):
    """Abre a Sangria do cartao, preenche e envia. Devolve se o painel fechou."""
    abrir_painel(lambda: clicar_no_cartao(loja, "Sangria"), "sangria da " + loja)
    preencher("Valor retirado (R$)", valor)
    if destino:
        confere("escolhe o destino " + destino, escolher("Para onde vai", destino) is True)
    enviar_painel()
    if aviso:
        confere("o aviso diz: " + aviso, aviso_passageiro(aviso), texto_do_corpo()[-200:])
    ok = bool(esperar(lambda: not painel_aberto(), 60))
    confere("a sangria fecha o painel", ok, painel()[-200:])
    time.sleep(1.5)
    return ok


def desfazer(loja, valor, frase):
    """Clica em Desfazer na linha, confirma e espera o aviso `frase`."""
    confere("clica em Desfazer na sangria de R$ " + valor + ",00", clicar_desfazer(loja, valor) and esperar(painel_aberto, 10), sangria_de(loja, valor)["texto"])
    texto = painel()
    confere("a pergunta: título Desfazer sangria e o dinheiro volta para a gaveta do Caixa 1",
            "Desfazer sangria" in texto and "Desfazer a sangria de R$ " + valor + ",00? O dinheiro volta para a gaveta do Caixa 1." in texto, texto)
    b = botoes_do_dialogo()
    confere("os botões Voltar e Desfazer", "Voltar" in b and "Desfazer" in b, b)
    confere("confirma", confirmar_no_dialogo())
    confere("o aviso diz: " + frase, aviso_passageiro(frase), texto_do_corpo()[-200:])
    esperar(lambda: not painel_aberto(), 30)
    time.sleep(1.5)


# --- 1. Dono: o painel e os destinos --------------------------------------------------
entrar("dono")
ir(GAVETAS)
passo("1. Dono: o Caixa sem loja principal abre em Todas as lojas; o painel da Sangria e os destinos")
confere("a tela do Caixa abre", "Caixas de cada loja" in texto_do_main(), texto_do_main()[:200])
confere("sem loja principal, as três lojas aparecem (Todas as lojas)", all(cartao_texto(x) for x in (LOJA1, LOJA2, LOJA3)))
confere("as gavetas começam em R$ 300, R$ 100 e R$ 200", na_gaveta(LOJA1, "300,00") and na_gaveta(LOJA2, "100,00") and na_gaveta(LOJA3, "200,00"), cartao_texto(LOJA1)[:200])
b = botoes_do_cartao(LOJA1)
confere("o cartão tem Sangria, Conferir e Encerrar, e não tem mais Passar para outra gaveta",
        all(x in b for x in ("Sangria", "Conferir", "Encerrar")) and "Passar para outra gaveta" not in b, b)
_sg = conta_no_caixa("SG Banco")
confere("SG Banco começa com R$ 1.000,00 (aba Contas)", "1.000,00" in _sg, _sg[:200])
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria da Loja 1")
confere("a descrição do painel", "Tire dinheiro do caixa e leve à gerência, ao banco ou a outra gaveta." in painel(), painel()[:300])
confere("o destino nasce em Gerência da loja", destino_escolhido() == "Gerência da loja", destino_escolhido())
confere("a lista abre", abrir_lista_do_campo("Para onde vai") == "ABERTO")
time.sleep(0.5)
ops = [o["t"] for o in opcoes_abertas()]
confere("os três destinos: gerência, as contas da empresa e as outras gavetas abertas",
        ops == ["Gerência da loja", "SG Banco", "SG Banco Mudou", "Outra gaveta: Caixa 1, " + LOJA2, "Outra gaveta: Caixa 1, " + LOJA3], ops)
escape()
confere("escolhe outra gaveta", escolher("Para onde vai", "Outra gaveta: Caixa 1, " + LOJA2) is True)
confere("o destino mostra a outra gaveta", destino_escolhido() == "Outra gaveta: Caixa 1, " + LOJA2, destino_escolhido())
fechar_painel()
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria da Loja 1 (reaberta)")
confere("fechar sem salvar e reabrir volta a Gerência da loja", destino_escolhido() == "Gerência da loja", destino_escolhido())
fechar_painel()

# --- 2. Entra na hora -----------------------------------------------------------------
passo("2. Loja sem a chave: a sangria para a conta entra na hora")
sangrar(LOJA1, "80", "SG Banco", "Sangria de R$ 80,00 feita.")
confere("o aviso não fala em aguardar", "Aguarda confirmação" not in texto_do_corpo(), texto_do_corpo()[-200:])
confere("a gaveta da Loja 1 cai para R$ 220,00", esperar(lambda: na_gaveta(LOJA1, "220,00"), 30), cartao_texto(LOJA1)[:300])
s = sangria_de(LOJA1, "80")
confere("Sangrias deste turno: R$ 80,00, SG Banco, selo Entrou na hora", "SG Banco" in s["texto"] and "Entrou na hora" in s["texto"], s["texto"])
confere("a que entrou na hora tem o botão Desfazer", s["botao"] is True, s)
confere("não há Aguardando na tela nem na aba", "Aguardando o gerente" not in titulos() and abas()[0] == "Gavetas", [titulos(), abas()])
_sg = conta_no_caixa("SG Banco")
confere("a conta já está em R$ 1.080,00 no mesmo passo (aba Contas)", "1.080,00" in _sg, _sg[:200])

sangrar(LOJA1, "10", None, "Sangria de R$ 10,00 feita.")
confere("a gaveta da Loja 1 cai para R$ 210,00", esperar(lambda: na_gaveta(LOJA1, "210,00"), 30), cartao_texto(LOJA1)[:300])
confere("o dinheiro aparece em Com a gerência: R$ 10,00, sem confirmação", esperar(lambda: "Com a gerência: R$ 10,00" in cartao_texto(LOJA1), 30), cartao_texto(LOJA1)[-300:])
s = sangria_de(LOJA1, "10")
confere("a linha da gerência: Gerência da loja e Entrou na hora", "Gerência da loja" in s["texto"] and "Entrou na hora" in s["texto"], s["texto"])

# --- 3. Outra gaveta ------------------------------------------------------------------
passo("3. Outra gaveta pelo mesmo formulário")
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria para outra gaveta")
confere("escolhe a gaveta da Loja 2", escolher("Para onde vai", "Outra gaveta: Caixa 1, " + LOJA2) is True)
preencher("Valor retirado (R$)", "0")
enviar_painel()
confere("valor zero é recusado no campo Valor retirado", esperar(lambda: erro_do_campo("Valor retirado (R$)"), 20) == "O valor da sangria deve ser maior que zero.", erro_do_campo("Valor retirado (R$)"))
preencher("Valor retirado (R$)", "50")
enviar_painel()
confere("o aviso diz: R$ 50,00 passados para outra gaveta.", aviso_passageiro("R$ 50,00 passados para outra gaveta."), texto_do_corpo()[-200:])
confere("o painel fecha", esperar(lambda: not painel_aberto(), 60))
confere("a Loja 1 fica com R$ 160,00 e a Loja 2 com R$ 150,00", esperar(lambda: na_gaveta(LOJA1, "160,00") and na_gaveta(LOJA2, "150,00"), 30), [cartao_texto(LOJA1)[:200], cartao_texto(LOJA2)[:200]])
confere("a passagem entre gavetas não vira linha com Desfazer", len(sangrias(LOJA1)) == 2, sangrias(LOJA1))

# --- 4. Desfazer ----------------------------------------------------------------------
passo("4. Desfazer a que entrou na hora, e a recusa quando o dinheiro já saiu do destino")
desfazer(LOJA1, "80", "Sangria desfeita. R$ 80,00 de volta na gaveta.")
confere("a gaveta volta a R$ 240,00", esperar(lambda: na_gaveta(LOJA1, "240,00"), 30), cartao_texto(LOJA1)[:300])
s = sangria_de(LOJA1, "80")
confere("o selo vira Desfeita e o botão some", "Desfeita" in s["texto"] and "Entrou na hora" not in s["texto"] and s["botao"] is False, s)
_sg = conta_no_caixa("SG Banco")
confere("a conta volta a R$ 1.000,00", "1.000,00" in _sg, _sg[:200])

lojas = {l["name"]: l["id"] for l in api("GET", "/api/v1/emporio/establishments")["body"]["data"]}
contas = {c["name"]: c["id"] for c in api("GET", "/api/v1/emporio/bank-accounts?establishment_id=" + lojas[LOJA1])["body"]["data"]}
r = api("POST", "/api/v1/emporio/cash/transfers", {"operation_key": "roteiro-sg-" + str(int(time.time())), "from": {"manager_establishment_id": lojas[LOJA1]}, "to": {"bank_account_id": contas["SG Banco"]}, "amount": 10})
confere("os R$ 10,00 saem da gerência para a conta (por fora da tela)", r["status"] in (200, 201), r)
confere("a tela ainda oferece o Desfazer dos R$ 10,00", sangria_de(LOJA1, "10")["botao"] is True)
desfazer(LOJA1, "10", "O dinheiro desta sangria já saiu do destino: não dá para desfazer.")
confere("a gaveta não mexe: R$ 240,00", na_gaveta(LOJA1, "240,00"), cartao_texto(LOJA1)[:300])
confere("a sangria dos R$ 10,00 segue Entrou na hora", "Entrou na hora" in sangria_de(LOJA1, "10")["texto"], sangria_de(LOJA1, "10")["texto"])

# --- 5. Quem vê o Desfazer ------------------------------------------------------------
entrar("vend")
ir(GAVETAS)
passo("5. Quem vê o Desfazer: quem fez, o Gestor da loja e o Dono; outro Vendedor não")
sangrar(LOJA1, "5", None, "Sangria de R$ 5,00 feita.")
confere("o Vendedor que fez vê Desfazer na própria sangria", esperar(lambda: sangria_de(LOJA1, "5")["botao"] is True, 30), sangrias(LOJA1))
confere("e não vê Desfazer na sangria que o Dono fez", sangria_de(LOJA1, "10")["botao"] is False, sangria_de(LOJA1, "10"))
entrar("vend2")
ir(GAVETAS)
confere("o outro Vendedor vê a lista das sangrias", esperar(lambda: len(sangrias(LOJA1)) == 3, 30), sangrias(LOJA1))
confere("e nenhum botão Desfazer", not any(l["botao"] for l in sangrias(LOJA1)), sangrias(LOJA1))
entrar("gestor")
ir(GAVETAS)
confere("o Gestor da loja vê Desfazer nas duas vivas, e não na desfeita",
        esperar(lambda: sangria_de(LOJA1, "5")["botao"] is True and sangria_de(LOJA1, "10")["botao"] is True, 30) and sangria_de(LOJA1, "80")["botao"] is False, sangrias(LOJA1))
entrar("dono")
ir(GAVETAS)
confere("o Dono vê Desfazer na sangria do Vendedor", sangria_de(LOJA1, "5")["botao"] is True, sangrias(LOJA1))

# --- 6. Conta que mudou de empresa ----------------------------------------------------
passo("6. A conta muda de empresa depois de a lista carregar: a recusa aparece no campo")
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria da Loja 1 (conta que vai mudar)")
preencher("Valor retirado (R$)", "10")
confere("escolhe a conta SG Banco Mudou (ainda da empresa certa)", escolher("Para onde vai", "SG Banco Mudou") is True)
_r = subprocess.run("npx tsx scripts/_cenario-emporio-sangria-e-gaveta.ts --mover", shell=True, capture_output=True, text=True, timeout=180)
confere("a conta passa para a outra empresa (por fora da tela)", _r.returncode == 0 and "SG Empresa B" in _r.stdout, (_r.stdout + _r.stderr)[-200:])
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Para onde vai"), 30)
confere("a recusa aparece no campo Para onde vai", recusa == "A conta é de outra empresa: escolha uma conta da empresa desta loja.", recusa)
confere("o painel continua aberto", painel_aberto())
confere("a gaveta não mexeu: R$ 235,00", na_gaveta(LOJA1, "235,00"), cartao_texto(LOJA1)[:200])
fechar_painel()

# --- 7. Loja com a chave --------------------------------------------------------------
passo("7. Loja 3, com a chave: aguardando (desfaz) e confirmada por quem recebeu (sem Desfazer)")
sangrar(LOJA3, "30", "SG Banco", "Sangria de R$ 30,00 feita. Aguarda confirmação.")
confere("a gaveta da Loja 3 cai para R$ 170,00", esperar(lambda: na_gaveta(LOJA3, "170,00"), 30), cartao_texto(LOJA3)[:300])
s = sangria_de(LOJA3, "30")
confere("selo Aguardando, com o botão Desfazer", "Aguardando" in s["texto"] and s["botao"] is True, s)
confere("a aba diz Gavetas (1 aguardando)", abas()[0] == "Gavetas (1 aguardando)", abas())
confere("a seção Aguardando o gerente aparece, com Destino SG Banco", "Aguardando o gerente" in titulos() and celula_do_destino("Sangria do Caixa 1, " + LOJA3) == "SG Banco", [titulos(), celula_do_destino("Sangria do Caixa 1, " + LOJA3)])
_sg = conta_no_caixa("SG Banco")
confere("a conta não mexe até confirmar: R$ 1.010,00", "1.010,00" in _sg, _sg[:200])
desfazer(LOJA3, "30", "Sangria desfeita. R$ 30,00 de volta na gaveta.")
confere("a gaveta da Loja 3 volta a R$ 200,00", esperar(lambda: na_gaveta(LOJA3, "200,00"), 30), cartao_texto(LOJA3)[:300])
s = sangria_de(LOJA3, "30")
confere("a aguardando desfeita: selo Desfeita, sem botão", "Desfeita" in s["texto"] and s["botao"] is False, s)
confere("sem entrega aguardando, a seção some e a aba volta a Gavetas", "Aguardando o gerente" not in titulos() and abas()[0] == "Gavetas", [titulos(), abas()])

sangrar(LOJA3, "25", "SG Banco", "Sangria de R$ 25,00 feita. Aguarda confirmação.")

entrar("fin")
ir(CONTAS + "&loja=" + lojas[LOJA1])
confere("Financeiro, aba Contas na Loja 1: Há 1 entrega(s) aguardando em outras lojas.",
        esperar(lambda: "Há 1 entrega(s) aguardando em outras lojas." in texto_do_main(), 30), texto_do_main()[:400])
cdp("Emulation.setDeviceMetricsOverride", width=360, height=780, deviceScaleFactor=2, mobile=True)
time.sleep(1.5)
confere("360 px: a linha das outras lojas sem rolagem horizontal", sem_rolagem_horizontal(), medida())
foto("outras-lojas-360")
cdp("Emulation.clearDeviceMetricsOverride")
confere("clica em Ver todas as lojas", bool(js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Ver todas as lojas'); if (!a) return false; a.click(); return true; })()")))
confere("vai a Gavetas em Todas as lojas", esperar(lambda: "loja=todas" in js("location.search") and "aba=gavetas" in js("location.search"), 30), js("location.search"))
confere("em Todas as lojas a linha das outras lojas some", esperar(lambda: "aguardando em outras lojas" not in texto_do_main(), 20))
confere("o Financeiro vê Aguardando confirmação (não Aguardando o gerente)", esperar(lambda: "Aguardando confirmação" in titulos(), 30) and "Aguardando o gerente" not in titulos(), titulos())
abrir_painel(lambda: clicar_na_linha("Sangria do Caixa 1", "Confirmar"), "confirmar a sangria")
confere("o painel diz: Confirme quanto caiu na conta SG Banco.", "Confirme quanto caiu na conta SG Banco." in painel(), painel()[:300])
preencher("Valor recebido (R$)", "25")
enviar_painel()
confere("a confirmação fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("a entrega sai da lista", esperar(lambda: "Sangria do Caixa 1, " + LOJA3 not in texto_do_main(), 30), texto_do_main()[-300:])
ir(CONTAS)
confere("o saldo de SG Banco sobe para R$ 1.035,00", esperar(lambda: "1.035,00" in linha_da_conta("SG Banco"), 30), linha_da_conta("SG Banco")[:200])

entrar("dono")
ir(GAVETAS)
s = sangria_de(LOJA3, "25")
confere("confirmada por quem recebeu: selo Confirmada (valor igual ao da sangria)", "Confirmada" in s["texto"], s["texto"])
confere("a confirmada por quem recebeu NÃO tem o botão Desfazer", s["botao"] is False, s)
sangrar(LOJA3, "15", "SG Banco", "Sangria de R$ 15,00 feita. Aguarda confirmação.")

# --- 8. Encerrar ----------------------------------------------------------------------
passo("8. Encerrar: a frase do malote aguardando só na loja com a chave")
abrir_painel(lambda: clicar_no_cartao(LOJA3, "Encerrar"), "encerrar a Loja 3")
confere("Loja 3 (com a chave): a frase do malote aguardando", FRASE_MALOTE in painel(), painel())
fechar_painel()
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Encerrar"), "encerrar a Loja 1")
confere("Loja 1 (sem a chave): sem a frase", FRASE_MALOTE not in painel() and "Malote" in painel(), painel())
fechar_painel()

# --- 9. Transferir com loja escolhida e larguras --------------------------------------
passo("9. Transferir com a Loja 1 escolhida; 360, 390 e 1280 px")
ir(CAIXA + "?aba=transferencias&loja=" + lojas[LOJA1])
confere("abre Transferir dinheiro", esperar(lambda: clicar("Transferir dinheiro"), 20) and esperar(painel_aberto, 15))
time.sleep(2)
abriu = abrir_lista_do_campo("De")
confere("a lista De abre", abriu == "ABERTO", abriu)
ops = [o["t"] for o in opcoes_abertas()]
if abriu == "ABERTO":
    escape()
confere("com a Loja 1 escolhida, De ainda oferece a gerência das outras lojas e as contas",
        any(o.startswith("Com a gerência: " + LOJA3) for o in ops) and any(o.startswith("Conta: SG Banco") for o in ops), ops)
fechar_painel()

for largura, altura, movel in ((360, 780, True), (390, 844, True), (1280, 800, False)):
    cdp("Emulation.setDeviceMetricsOverride", width=largura, height=altura, deviceScaleFactor=2 if movel else 1, mobile=movel)
    ir(GAVETAS + "&loja=" + lojas[LOJA1])
    confere(str(largura) + " px: Sangrias deste turno sem rolagem horizontal", len(sangrias(LOJA1)) == 3 and sem_rolagem_horizontal(), [len(sangrias(LOJA1)), medida()])
    fora = js("Array.from(document.querySelectorAll('main button')).filter(b => { const r = b.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth + 1); }).map(b => b.innerText)") or []
    confere(str(largura) + " px: nenhum botão sai da tela", fora == [], fora)
    js("(" + (LINHAS % (CARTAO % repr(LOJA1))) + "[0] || document.body).scrollIntoView({ block: 'center' })")
    time.sleep(0.8)
    foto("sangrias-" + str(largura))
    abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria em " + str(largura) + " px")
    confere("escolhe outra gaveta em " + str(largura) + " px", escolher("Para onde vai", "Outra gaveta: Caixa 1, " + LOJA2) is True)
    time.sleep(0.8)
    confere(str(largura) + " px: o painel da sangria cabe, sem rolagem horizontal", painel_cabe() and sem_rolagem_horizontal(), medida())
    foto("painel-sangria-" + str(largura))
    fechar_painel()
cdp("Emulation.clearDeviceMetricsOverride")

# --- 10. Gaveta que fecha; nenhuma gaveta aberta --------------------------------------
passo("10. A gaveta de destino fecha com o painel aberto; depois, sem gaveta aberta")


def turno_da(loja):
    dados = api("GET", "/api/v1/emporio/cash")["body"]["data"]["drawers"]
    return [r["turno_aberto"]["id"] for g in dados if g["name"] == loja for r in g["registers"] if r.get("turno_aberto")]


turnos = {x: (turno_da(x) or [""])[0] for x in (LOJA1, LOJA2, LOJA3)}
confere("os três turnos abertos", all(turnos.values()), turnos)
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria para a gaveta que vai fechar")
preencher("Valor retirado (R$)", "7")
confere("escolhe a gaveta da Loja 2", escolher("Para onde vai", "Outra gaveta: Caixa 1, " + LOJA2) is True)
r = api("POST", "/api/v1/emporio/cash/sessions/" + turnos[LOJA2] + "/close", {"operation_key": "roteiro-sg-fecha2-" + str(int(time.time())), "counted": 150, "malote_amount": 0})
confere("o turno da Loja 2 fecha por fora da tela", r["status"] in (200, 201), r)
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Para onde vai"), 30)
confere("a recusa da gaveta que fechou aparece no campo Para onde vai", bool(recusa), recusa)
print("   recusa lida: " + str(recusa))
confere("o painel continua aberto", painel_aberto())
fechar_painel()
r = api("POST", "/api/v1/emporio/cash/sessions/" + turnos[LOJA3] + "/close", {"operation_key": "roteiro-sg-fecha3-" + str(int(time.time())), "counted": 160, "malote_amount": 0})
confere("o turno da Loja 3 fecha por fora da tela", r["status"] in (200, 201), r)
ir(GAVETAS)
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria sem outra gaveta")
confere("a lista abre", abrir_lista_do_campo("Para onde vai") == "ABERTO")
time.sleep(0.8)
ops = opcoes_abertas()
confere("sem gaveta aberta, a opção Outra gaveta aparece desligada", {"t": "Outra gaveta: nenhuma com o turno aberto", "d": True} in ops, ops)
escape()
fechar_painel()
confere("a gaveta da Loja 1 não mexeu: R$ 235,00", na_gaveta(LOJA1, "235,00"), cartao_texto(LOJA1)[:200])

# --- 11. O impresso do turno ----------------------------------------------------------
passo("11. O impresso do turno, A4 e bobina")


def corpo():
    return texto_do_corpo()


def bloco(nome):
    return (js("(() => { const r = Array.from(document.querySelectorAll('.a4 section')).find(s => { const t = s.querySelector('.rot'); return t && t.innerText.trim().toLowerCase() === " + repr(nome.lower()) + "; }); return r ? r.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def linhas_da_bobina():
    return js("Array.from(document.querySelectorAll('.cupom .l')).map(l => { const s = l.querySelectorAll('span'); const v = s[s.length - 1]; const c = document.querySelector('.cupom').getBoundingClientRect(); return { r: s[0].innerText.replace(/\\u00a0/g, ' '), v: v.innerText.replace(/\\u00a0/g, ' '), pedacos: v.getClientRects().length, altura: Math.round(v.getBoundingClientRect().height), dentro: v.getBoundingClientRect().right <= c.right + 0.5 }; })") or []


def inteira(l):
    return l["pedacos"] == 1 and l["altura"] < 24 and l["dentro"]


ir("/emporio/imprimir/turno/" + turnos[LOJA1] + "?formato=a4")
a4 = bloco("Sangrias")
desf = bloco("Sangrias desfeitas (fora da soma)")
confere("A4 da Loja 1: as sangrias vivas dizem entrou na hora", a4.count("(entrou na hora)") == 2 and "10,00" in a4 and "5,00" in a4 and "80,00" not in a4, a4)
confere("A4 da Loja 1: a desfeita só no bloco fora da soma", "80,00" in desf and "entrou na hora" not in desf, desf)
foto("a4-loja1")
ir("/emporio/imprimir/turno/" + turnos[LOJA1] + "?formato=cupom")
ls = linhas_da_bobina()
na_hora = [l for l in ls if "(na hora)" in l["r"]]
confere("bobina da Loja 1: duas linhas (na hora), com o valor inteiro numa linha só", len(na_hora) == 2 and all(inteira(l) for l in na_hora), na_hora)
confere("bobina da Loja 1: a desfeita no bloco fora da soma",
        "Sangrias desfeitas (fora da soma):" in corpo() and any(l["r"].startswith("Desfeita ") and "80,00" in l["v"] for l in ls) and not any("80,00" in l["v"] for l in na_hora), ls)
foto("cupom-loja1")
ir("/emporio/imprimir/turno/" + turnos[LOJA3] + "?formato=a4")
a4 = bloco("Sangrias")
desf = bloco("Sangrias desfeitas (fora da soma)")
confere("A4 da Loja 3: confirmada pelo gerente e a confirmar", "25,00 " not in desf and "(confirmada pelo gerente)" in a4 and "(a confirmar)" in a4 and "entrou na hora" not in a4 and "30,00" not in a4, a4)
confere("A4 da Loja 3: a desfeita só no bloco fora da soma", "30,00" in desf, desf)
ir("/emporio/imprimir/turno/" + turnos[LOJA3] + "?formato=cupom")
ls = linhas_da_bobina()
conf = [l for l in ls if "(conf.)" in l["r"]]
pend = [l for l in ls if "(pend.)" in l["r"]]
confere("bobina da Loja 3: (conf.) com R$ 25,00 e (pend.) com R$ 15,00, sem quebrar o valor",
        len(conf) == 1 and "25,00" in conf[0]["v"] and len(pend) == 1 and "15,00" in pend[0]["v"] and inteira(conf[0]) and inteira(pend[0]), [conf, pend])

print("   fotos em " + FOTOS)
fim()
