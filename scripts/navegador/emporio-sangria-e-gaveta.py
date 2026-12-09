# Validacao viva do Meu Emporio, Onda 4 dos ajustes do financeiro (sangria com destino, Financeiro que confirma e passagem
# entre gavetas), pela tela:
#
#   1. Dono: o painel da Sangria tem "Para onde vai" com a Gerencia da loja e as contas da empresa da loja (e NAO a conta da
#      outra empresa); sangria de R$ 80,00 para "SG Banco"; a gaveta cai para R$ 220,00 na hora e a conta continua em R$ 1.000,00
#   2. Financeiro (sem loja): ve "Aguardando confirmacao" com a coluna Destino = SG Banco, confirma ("Confirme quanto caiu na
#      conta SG Banco"), e o saldo da conta sobe para R$ 1.080,00 no Caixa
#   3. Recusa no campo: com a lista ja carregada, a conta "SG Banco Mudou" passa para outra empresa; a sangria e recusada em
#      "Para onde vai" ("A conta é de outra empresa: escolha uma conta da empresa desta loja.") e o painel continua aberto
#   4. Passagem entre gavetas: R$ 50,00 da gaveta da Loja 1 para a da Loja 2 ("Caixa 1 da SG Loja 2"), com os dois saldos
#      (R$ 170,00 e R$ 150,00); valor zero e recusado no campo "Valor (R$)"
#   5. 390 px: o painel da sangria e o da passagem sem rolagem horizontal
#   6. Sangria para a gerencia: a coluna Destino da linha dela mostra "Gerência"
#
# cenario: scripts/_cenario-emporio-sangria-e-gaveta.ts
# sessao: dono sg-dono@teste.local
# sessao: fin sg-fin@teste.local
import subprocess

NBSP = chr(160)
LOJA1 = "SG Loja 1"
LOJA2 = "SG Loja 2"
CAIXA = "/emporio/caixa"
# Onda 6: o Caixa em abas. Os cartoes das lojas e as entregas ficam em Gavetas; as contas, em Contas.
GAVETAS = CAIXA + "?aba=gavetas"
CONTAS = CAIXA + "?aba=contas"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


# O cartao de uma loja na tela do Caixa: o <div> que tem o <h3> com o nome dela.
CARTAO = "(() => { const h = Array.from(document.querySelectorAll('main h3')).find(x => x.innerText.trim() === %s); return h && h.parentElement.parentElement; })()"


def cartao_texto(loja):
    return (js("(() => { const c = " + (CARTAO % repr(loja)) + "; return c ? c.innerText : ''; })()") or "").replace(NBSP, " ")


def clicar_no_cartao(loja, rotulo):
    return bool(js("(() => { const c = " + (CARTAO % repr(loja)) + "; const b = c && Array.from(c.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def clicar_na_linha(trecho, rotulo):
    return bool(js("(() => { const r = Array.from(document.querySelectorAll('main tr')).find(x => x.innerText.includes(" + repr(trecho) + ")); const b = r && Array.from(r.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def linha_da_conta(nome):
    """O texto da linha da tabela Contas bancarias cuja primeira linha de texto e exatamente `nome`."""
    return (js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.split(/[\\t\\n]/)[0].trim() === " + repr(nome) + "); return r ? r.innerText : ''; })()") or "").replace(NBSP, " ")


def conta_no_caixa(nome):
    """A linha da conta na aba Contas. Sai da aba Gavetas e volta a ela (sem painel aberto)."""
    ir(CONTAS)
    esperar(lambda: linha_da_conta(nome) != "", 30)
    texto = linha_da_conta(nome)
    ir(GAVETAS)
    return texto


def celula_do_destino(trecho):
    """O texto da celula da coluna Destino na linha da entrega que traz `trecho` (so a celula, nao a tela inteira)."""
    return (js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.includes(" + repr(trecho) + ")); const t = r && r.closest('table'); const cabecas = t ? Array.from(t.querySelectorAll('th')).map(x => x.innerText.trim().toUpperCase()) : []; const i = cabecas.indexOf('DESTINO'); const c = r && i >= 0 ? r.querySelectorAll('td')[i] : null; return c ? c.innerText.trim() : ''; })()") or "").replace(NBSP, " ")


def preenchido(rotulo, valor):
    return preencher(rotulo, valor) not in ("SEM ROTULO", "SEM CAMPO")


def abrir_painel(clique, nome):
    ok = clique()
    time.sleep(1.5)
    confere("abre o painel: " + nome, ok and esperar(painel_aberto, 15))


def sem_rolagem_horizontal():
    return js("document.documentElement.scrollWidth <= document.documentElement.clientWidth")


def opcoes_abertas():
    return js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())") or []


def abrir_lista_do_campo(rotulo):
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    return _abrir_select(gatilho)


# --- 1. Dono: sangria para a conta ------------------------------------------------
entrar("dono")
ir(GAVETAS)
passo("1. Dono: sangria de R$ 80,00 para a conta SG Banco")
confere("a tela do Caixa abre", "Caixas de cada loja" in texto_do_main(), texto_do_main()[:200])
confere("a gaveta da Loja 1 tem R$ 300,00", "300,00" in cartao_texto(LOJA1), cartao_texto(LOJA1)[:200])
confere("a gaveta da Loja 2 tem R$ 100,00", "100,00" in cartao_texto(LOJA2), cartao_texto(LOJA2)[:200])
_sg = conta_no_caixa("SG Banco")
confere("SG Banco começa com R$ 1.000,00 (aba Contas)", "1.000,00" in _sg, _sg[:200])
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria da Loja 1")
confere("o campo Para onde vai existe", "Para onde vai" in painel(), painel()[:300])
confere("a lista abre", abrir_lista_do_campo("Para onde vai") == "ABERTO")
ops = opcoes_abertas()
confere("a lista traz a Gerência da loja e as contas da empresa da loja", "Gerência da loja" in ops and "SG Banco" in ops and "SG Banco Mudou" in ops, ops)
confere("a lista NÃO traz a conta da outra empresa", "SG Banco Outra" not in ops, ops)
js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
time.sleep(0.8)
confere("preenche o valor retirado", preenchido("Valor retirado (R$)", "80"))
confere("escolhe a conta SG Banco", escolher("Para onde vai", "SG Banco") is True)
enviar_painel()
confere("a sangria fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("a gaveta da Loja 1 cai para R$ 220,00 na hora", esperar(lambda: "220,00" in cartao_texto(LOJA1), 30), cartao_texto(LOJA1)[:200])
_sg = conta_no_caixa("SG Banco")
confere("a conta continua em R$ 1.000,00 até confirmar (aba Contas)", "1.000,00" in _sg, _sg[:200])
confere("a entrega aparece em Aguardando o gerente com Destino SG Banco", esperar(lambda: celula_do_destino("Sangria do Caixa 1, " + LOJA1) == "SG Banco", 30), celula_do_destino("Sangria do Caixa 1, " + LOJA1))

# --- 2. Financeiro confirma ------------------------------------------------------
entrar("fin")
ir(GAVETAS)
passo("2. Financeiro (sem loja): confirma a sangria e o saldo da conta sobe")
confere("o Financeiro vê Aguardando confirmação (não Aguardando o gerente)", "Aguardando confirmação" in texto_do_main() and "Aguardando o gerente" not in texto_do_main(), texto_do_main()[-300:])
cabecas = js("Array.from(document.querySelectorAll('main th')).map(x => x.innerText.trim())") or []
confere("a coluna Destino existe", "DESTINO" in [c.upper() for c in cabecas], cabecas)
linha = (js("(() => { const r = Array.from(document.querySelectorAll('main tr')).find(x => x.innerText.includes('Sangria do Caixa 1')); return r ? r.innerText : ''; })()") or "").replace(NBSP, " ")
confere("a linha mostra a sangria de R$ 80,00", "80,00" in linha, linha)
confere("a coluna Destino da linha é SG Banco", celula_do_destino("Sangria do Caixa 1") == "SG Banco", celula_do_destino("Sangria do Caixa 1"))
confere("o Financeiro não vê o botão Passar para outra gaveta", "Passar para outra gaveta" not in texto_do_main(), texto_do_main()[:200])
abrir_painel(lambda: clicar_na_linha("Sangria do Caixa 1", "Confirmar"), "confirmar a sangria")
confere("o painel diz: Confirme quanto caiu na conta SG Banco.", "Confirme quanto caiu na conta SG Banco." in painel(), painel()[:300])
confere("preenche o valor recebido", preenchido("Valor recebido (R$)", "80"))
enviar_painel()
confere("a confirmação fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("a entrega sai da lista", esperar(lambda: "Sangria do Caixa 1, " + LOJA1 not in texto_do_main(), 30), texto_do_main()[-300:])
ir(CONTAS)
confere("o saldo de SG Banco sobe para R$ 1.080,00 no Caixa (aba Contas)", esperar(lambda: "1.080,00" in linha_da_conta("SG Banco"), 30), linha_da_conta("SG Banco")[:200])

# --- 3. Recusa de conta de outra empresa -----------------------------------------
entrar("dono")
ir(GAVETAS)
passo("3. Dono: a conta muda de empresa depois de a lista carregar, e a recusa aparece no campo")
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria da Loja 1 (conta que vai mudar)")
confere("preenche o valor retirado", preenchido("Valor retirado (R$)", "10"))
confere("escolhe a conta SG Banco Mudou (ainda da empresa certa)", escolher("Para onde vai", "SG Banco Mudou") is True)
_r = subprocess.run("npx tsx scripts/_cenario-emporio-sangria-e-gaveta.ts --mover", shell=True, capture_output=True, text=True, timeout=180)
confere("a conta passa para a outra empresa (por fora da tela)", _r.returncode == 0 and "SG Empresa B" in _r.stdout, (_r.stdout + _r.stderr)[-200:])
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Para onde vai"), 30)
confere("a recusa aparece no campo Para onde vai", recusa == "A conta é de outra empresa: escolha uma conta da empresa desta loja.", recusa)
confere("o painel continua aberto", painel_aberto())
confere("a gaveta não mexeu: continua em R$ 220,00", "220,00" in cartao_texto(LOJA1), cartao_texto(LOJA1)[:200])
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
time.sleep(1.5)
confere("390 px: o painel da sangria sem rolagem horizontal", sem_rolagem_horizontal(), js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth"))
confere("390 px: o painel da sangria mostra Para onde vai e o botão", "Para onde vai" in painel() and "Registrar sangria" in painel(), painel()[:300])
cdp("Emulation.clearDeviceMetricsOverride")
js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
time.sleep(1)

# --- 4. Passagem entre gavetas ---------------------------------------------------
ir(GAVETAS)
passo("4. Dono: passa R$ 50,00 da gaveta da Loja 1 para a da Loja 2")
confere("o cartão da Loja 1 tem o botão Passar para outra gaveta", "Passar para outra gaveta" in (js("(() => { const c = " + (CARTAO % repr(LOJA1)) + "; return c ? Array.from(c.querySelectorAll('button')).map(b => b.innerText.trim()) : []; })()") or []))
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Passar para outra gaveta"), "passar para outra gaveta")
confere("a lista abre", abrir_lista_do_campo("Para qual gaveta") == "ABERTO")
ops = opcoes_abertas()
confere("a lista traz só a outra gaveta: Caixa 1 da SG Loja 2", ops == ["Caixa 1 da " + LOJA2], ops)
js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
time.sleep(0.8)
confere("preenche o valor zero", preenchido("Valor (R$)", "0"))
confere("escolhe a gaveta de destino", escolher("Para qual gaveta", "Caixa 1 da " + LOJA2) is True)
enviar_painel()
confere("a recusa do valor aparece no campo", esperar(lambda: erro_do_campo("Valor (R$)"), 20) == "O valor da transferência deve ser maior que zero.", erro_do_campo("Valor (R$)"))
confere("preenche R$ 50,00", preenchido("Valor (R$)", "50"))
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
time.sleep(1.5)
confere("390 px: o painel da passagem sem rolagem horizontal", sem_rolagem_horizontal(), js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth"))
confere("390 px: o painel da passagem mostra Para qual gaveta e o botão", "Para qual gaveta" in painel() and "Passar o dinheiro" in painel(), painel()[:300])
cdp("Emulation.clearDeviceMetricsOverride")
time.sleep(1)
enviar_painel()
confere("a passagem fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("a gaveta da Loja 1 fica com R$ 170,00", esperar(lambda: "170,00" in cartao_texto(LOJA1), 30), cartao_texto(LOJA1)[:200])
confere("a gaveta da Loja 2 fica com R$ 150,00", esperar(lambda: "150,00" in cartao_texto(LOJA2), 30), cartao_texto(LOJA2)[:200])

# --- 5. Sem outra gaveta aberta ---------------------------------------------------
passo("5. Dono: encerra o turno da Loja 2 e a passagem não tem para onde ir")
abrir_painel(lambda: clicar_no_cartao(LOJA2, "Encerrar"), "encerrar o turno da Loja 2")
confere("preenche o valor contado de R$ 150,00", preenchido("Valor contado (R$)", "150"))
confere("preenche o malote de R$ 0", preenchido("Malote (R$)", "0"))
enviar_painel()
confere("o encerramento mostra os relatórios", esperar(lambda: "Concluir" in painel(), 60), painel()[:200])
clicar("Concluir")
confere("o painel fecha", esperar(lambda: not painel_aberto(), 60))
confere("a Loja 2 volta a Fechado", esperar(lambda: "Fechado" in cartao_texto(LOJA2), 30), cartao_texto(LOJA2)[:200])
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Passar para outra gaveta"), "passar para outra gaveta, sem destino")
confere("o painel diz: Nenhuma outra gaveta com o turno aberto nesta empresa.", esperar(lambda: "Nenhuma outra gaveta com o turno aberto nesta empresa." in painel(), 20), painel()[:300])
desligado = js("(() => { const b = document.querySelector('[role=dialog] button[type=submit]'); return !!b && b.disabled; })()")
confere("o envio fica desligado", desligado is True, desligado)
js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
time.sleep(1)

# --- 6. Sangria para a gerência ---------------------------------------------------
passo("6. Dono: sangria de R$ 10,00 para a gerência, com Gerência na coluna Destino")
abrir_painel(lambda: clicar_no_cartao(LOJA1, "Sangria"), "sangria da Loja 1 (gerência)")
confere("preenche o valor retirado", preenchido("Valor retirado (R$)", "10"))
enviar_painel()
confere("a sangria fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("a coluna Destino da linha é Gerência", esperar(lambda: celula_do_destino("Sangria do Caixa 1, " + LOJA1) == "Gerência", 30), celula_do_destino("Sangria do Caixa 1, " + LOJA1))

fim()
