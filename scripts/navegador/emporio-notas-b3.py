# Validacao viva da Onda B3 do Emporio (BIPAR a chave da nota no escritorio e na loja), pelas telas, com cinco notas
# INVENTADAS que o cenario importa pela propria action (assinadas por certificados de teste; nenhuma nota real):
#
#   7001 pendente (R$ 1.234,56)  7002 lancada com compra pendente na Norte (R$ 77,77)  7003 lancada so como despesa
#   7004 descartada              7005 lancada com compra pendente na Norte (a corrida do "Receber agora")
#
#   1. Financeiro, Notas recebidas: bipa a chave da pendente COM ESPACOS (o parametro da URL chega decodificado ao
#      servidor) e cai na pagina da nota; campo vazio, digito trocado (frase e foco no campo) e chave que ninguem importou
#   2. Financeiro nao ve "Bipar nota" em Compras
#   3. Vendedor da outra loja (Sul): a compra da 7002 e da Norte, frase C4, sem valor nem itens; sem o link Notas recebidas
#   4. Vendedor da Norte, em Compras: pendente (frase da 5.5, pagina sem o total), despesa (C1), descartada (C2),
#      chave que ninguem importou (C3), no celular (390 px) o painel cabe sem rolagem lateral, "Receber agora" da 7002
#      (aviso e a linha vira Recebida), bipar de novo mostra "Recebida em", e a 7005 recebida por outro terminal antes do
#      clique mostra a frase de ja recebida sem quebrar o painel
#
# cenario: scripts/_cenario-emporio-notas-b3.ts
# sessao: fin nb3-fin@teste.local
# sessao: vend nb3-vend@teste.local
# sessao: outra nb3-outra@teste.local
import subprocess

NBSP = chr(160)
F_RUIM = "Este código não é uma chave de NF-e."
F_PENDENTE = "Esta nota ainda não foi lançada pelo escritório."
F_C1 = "Esta nota foi lançada sem compra de mercadoria: não há o que receber."
F_C2 = "Esta nota foi descartada pelo escritório: ela não gera compra."
F_C3_NOTAS = "Nenhuma nota com esta chave foi importada. Use Importar XML."
F_C3_COMPRAS = "Nenhuma nota com esta chave chegou ao escritório."
F_C4 = "A compra desta nota é de outra loja."
F_VAZIA = "Bipe ou digite a chave de acesso."
P_VENDEDOR = "Peça ao escritório (Financeiro, Gerente geral ou Dono) para lançar esta nota à mão ou importar o XML dela."
CAMPO = "Chave de acesso"
FORNECEDOR = "Fornecedor Ficticio NB3 Ltda"

_confere_da_lib = confere
_erro_da_lib = erro_do_campo


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:700].replace("\n", " | ")) if detalhe != "" else "")


def erro_do_campo(rotulo):
    return (_erro_da_lib(rotulo) or "").replace(NBSP, " ")


def pagina():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def tudo():
    """O texto de TUDO o que esta na tela, painel (fora do main) e avisos inclusos."""
    return (js("document.body.innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def tem_botao(rotulo):
    return bool(js("Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim() === " + repr(rotulo) + ")"))


def tem_link(rotulo):
    return bool(js("Array.from(document.querySelectorAll('a')).some(a => a.innerText.trim() === " + repr(rotulo) + ")"))


def foco_no_campo(rotulo):
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return !!l && document.activeElement === document.getElementById(l.htmlFor); })()"))


def id_da_nota(numero):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(str(numero)) + ")); const a = tr && tr.querySelector('a'); return a ? a.getAttribute('href').split('/').pop() : ''; })()") or ""


def linha_da_lista(trecho):
    return (js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(trecho) + ")); return tr ? tr.innerText : ''; })()") or "").replace(NBSP, " ")


def com_espacos(c):
    return " ".join(c[i:i + 4] for i in range(0, len(c), 4))


def trocar_digito(c):
    return c[:43] + str((int(c[43]) + 1) % 10)


def dv(c43):
    soma, peso = 0, 2
    for ch in reversed(c43):
        soma += (ord(ch) - 48) * peso
        peso = 2 if peso == 9 else peso + 1
    resto = soma % 11
    return 0 if resto < 2 else 11 - resto


def chave_valida_que_ninguem_importou(c):
    base = c[:35] + "99999999"
    return base + str(dv(base))


def abrir_painel(rotulo):
    ok = clicar(rotulo)
    esperar(lambda: painel_aberto() and js("!!document.querySelector('[role=dialog] input')"), 40)
    time.sleep(0.8)
    return ok and painel_aberto()


def fechar_painel():
    js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    esperar(lambda: not painel_aberto(), 10)


def enviar_por_enter():
    """O Enter de verdade no campo da chave (Input.dispatchKeyEvent, com o foco nele): e como o leitor envia."""
    js("(() => { const d = document.querySelector('[role=dialog]'); const l = d && Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(CAMPO) + "); const el = l && document.getElementById(l.htmlFor); if (el) el.focus(); })()")
    cdp("Input.dispatchKeyEvent", type="keyDown", key="Enter", code="Enter", windowsVirtualKeyCode=13, nativeVirtualKeyCode=13, text="\r")
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Enter", code="Enter", windowsVirtualKeyCode=13, nativeVirtualKeyCode=13)


def tirar_o_foco():
    """Tira o foco do campo (o `autoFocus` e o clique por JS o deixariam la antes e depois): quem o devolve ao campo e o codigo."""
    js("document.activeElement && document.activeElement.blur()")
    return not foco_no_campo(CAMPO)


def bipar(chave, enter=False, sem_foco=False):
    """Digita a chave no campo do painel aberto e envia: pelo botao, ou com `enter=True` pelo Enter (o leitor digita e manda Enter)."""
    preencher(CAMPO, chave)
    if sem_foco:
        confere("(premissa) o foco foi tirado do campo antes de enviar", tirar_o_foco(), js("document.activeElement && document.activeElement.tagName"))
    if enter:
        enviar_por_enter()
    else:
        enviar_painel()


def bipar_e_ler_recusa(chave, sem_foco=False):
    bipar(chave, sem_foco=sem_foco)
    return esperar(lambda: erro_do_campo(CAMPO), 40) or ""


def nota_pela_api(nid):
    r = api("GET", "/api/v1/emporio/received-invoices/" + nid)
    return (r or {}).get("body", {}).get("data") if r else None


# --- 0 ---------------------------------------------------------------------------------
passo("0. Entrar como Financeiro e pegar as chaves das cinco notas")
entrar("fin")
ir("/emporio/compras/notas")
IDS = {n: id_da_nota(n) for n in (7001, 7002, 7003, 7004, 7005)}
confere("as cinco notas estao na lista", all(IDS.values()), IDS)
CH = {n: (nota_pela_api(i) or {}).get("access_key", "") for n, i in IDS.items()}
confere("as cinco chaves tem 44 caracteres", all(len(c) == 44 for c in CH.values()), CH)
confere("a 7001 esta Pendente, a 7004 Descartada e a 7002 e a 7003 Lancadas", "Pendente" in linha_da_lista("7001") and "Descartada" in linha_da_lista("7004") and "Lançada" in linha_da_lista("7002") and "Lançada" in linha_da_lista("7003"), [linha_da_lista(n) for n in ("7001", "7004", "7002", "7003")])

# --- 1 ---------------------------------------------------------------------------------
passo("1. Financeiro, Notas recebidas: bipar a chave")
confere("o botao Bipar existe ao lado de Importar XML", tem_botao("Bipar") and tem_botao("Importar XML"), "")
confere("o painel Bipar a nota abre", abrir_painel("Bipar"), painel()[:200])
confere("o campo ja nasce com o foco (o leitor digita direto)", foco_no_campo(CAMPO), js("document.activeElement && document.activeElement.tagName"))
confere("a dica diz que pode digitar com espacos", "Pode digitar com espaços" in painel(), painel()[:300])

confere("(premissa) vazio: o foco foi tirado do campo antes de enviar", tirar_o_foco(), js("document.activeElement && document.activeElement.tagName"))
enviar_painel()
confere("vazio: a recusa fica embaixo do campo", bool(esperar(lambda: erro_do_campo(CAMPO) == F_VAZIA, 20)), erro_do_campo(CAMPO))
confere("vazio: o foco VOLTA ao campo (foi tirado antes de enviar)", esperar(lambda: foco_no_campo(CAMPO), 10), "")

r = bipar_e_ler_recusa(trocar_digito(CH[7001]), sem_foco=True)
confere("digito trocado: a frase de chave invalida fica embaixo do campo", r == F_RUIM, r)
confere("digito trocado: o foco VOLTA ao campo (foi tirado antes de enviar)", esperar(lambda: foco_no_campo(CAMPO), 10), js("document.activeElement && document.activeElement.tagName"))
confere("digito trocado: a frase nao foi para o rodape (aparece uma vez so)", painel().count(F_RUIM) == 1, painel()[-300:])
preencher(CAMPO, "x")
confere("digitar limpa a recusa", esperar(lambda: erro_do_campo(CAMPO) == "", 10), erro_do_campo(CAMPO))

r = bipar_e_ler_recusa(chave_valida_que_ninguem_importou(CH[7001]))
confere("chave valida que ninguem importou: frase C3 das Notas", r == F_C3_NOTAS, r)

# A chave como vem impressa na nota (grupos de 4 com espaco): o Next decodifica o %20 do parametro da URL.
digitada = com_espacos(CH[7001])
preencher(CAMPO, digitada)
confere("o campo guarda a chave COM espacos (grupos de 4)", js("document.getElementById(Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.includes('Chave de acesso')).htmlFor).value") == digitada and " " in digitada, digitada)
enviar_por_enter()  # o Enter do leitor, sem clicar no botao
confere("a chave com espacos, enviada pelo ENTER, chega certa ao servidor e cai na pagina da nota pendente", bool(esperar(lambda: (js("location.pathname") or "") == "/emporio/compras/notas/" + IDS[7001], 60)), js("location.pathname"))
confere("a pagina da nota e a 7001 (Pendente)", bool(esperar(lambda: "7001" in pagina() and "Pendente" in pagina(), 30)), pagina()[:200])
confere("o painel fechou ao navegar", not painel_aberto(), "")

# O mesmo, direto na rota, com os espacos como %20 e como + (o que um cliente de verdade manda).
r = api("GET", "/api/v1/emporio/received-invoices/by-key/" + com_espacos(CH[7002]).replace(" ", "%20"))
confere("a rota com %20 na chave acha a 7002", (r or {}).get("status") == 200 and ((r or {}).get("body") or {}).get("data", {}).get("id") == IDS[7002], r)
r = api("GET", "/api/v1/emporio/received-invoices/by-key/" + CH[7004].lower())
confere("a rota acha a descartada em qualquer situacao", (r or {}).get("status") == 200 and ((r or {}).get("body") or {}).get("data", {}).get("status") == "descartada", r)

# --- 2 ---------------------------------------------------------------------------------
passo("2. Financeiro: Compras nao oferece Bipar nota (so quem recebe)")
ir("/emporio/compras")
confere("a tela de Compras abre para o Financeiro", titulo_da_tela() == "Compras", titulo_da_tela())
confere("o link Notas recebidas aparece", tem_link("Notas recebidas"), "")
confere("nao ha o botao Bipar nota", not tem_botao("Bipar nota"), "")
r = api("GET", "/api/v1/emporio/purchases/by-invoice-key/" + CH[7002])
confere("e a rota recusa o Financeiro (403)", (r or {}).get("status") == 403, r)

# --- 3 ---------------------------------------------------------------------------------
passo("3. Vendedor da outra loja (Sul): a compra da 7002 e da Norte")
entrar("outra")
ir("/emporio/compras")
confere("a tela de Compras abre", titulo_da_tela() == "Compras", titulo_da_tela())
confere("o Vendedor tem o botao Bipar nota", tem_botao("Bipar nota"), "")
confere("o Vendedor nao ve o link Notas recebidas", not tem_link("Notas recebidas"), "")
confere("o painel abre", abrir_painel("Bipar nota"), "")
r = bipar_e_ler_recusa(com_espacos(CH[7002]), sem_foco=True)
confere("C4: 'A compra desta nota e de outra loja.' embaixo do campo", r == F_C4, r)
confere("C4: sem valor, itens nem fornecedor na tela", "77,77" not in tudo() and FORNECEDOR not in tudo() and "Parafuso NB3" not in painel(), painel()[:400])
confere("C4: o foco VOLTA ao campo (foi tirado antes de enviar)", esperar(lambda: foco_no_campo(CAMPO), 10), "")
r = api("GET", "/api/v1/emporio/purchases/by-invoice-key/" + CH[7002])
corpo = ((r or {}).get("body") or {})
confere("C4 na rota: 404 NOTA_DE_OUTRA_LOJA no campo chave, sem data", (r or {}).get("status") == 404 and corpo.get("error", {}).get("code") == "NOTA_DE_OUTRA_LOJA" and corpo.get("error", {}).get("field") == "chave" and not corpo.get("data"), r)
fechar_painel()

# --- 4 ---------------------------------------------------------------------------------
passo("4. Vendedor da Norte: pendente, despesa, descartada e inexistente")
entrar("vend")
ir("/emporio/compras")
confere("o Vendedor da Norte nao ve o link Notas recebidas", not tem_link("Notas recebidas"), "")
confere("o painel Bipar a nota que chegou abre", abrir_painel("Bipar nota") and "Bipar a nota que chegou" in painel(), painel()[:200])

r = bipar_e_ler_recusa(com_espacos(CH[7001]))
confere("pendente: a frase da 5.5 embaixo do campo", r == F_PENDENTE, r)
t = tudo()
confere("pendente: a pagina nao tem o total (1.234,56), o fornecedor nem o item", "1.234,56" not in t and "1234,56" not in t and FORNECEDOR not in painel() and "Item pendente NB3" not in t, [x for x in ("1.234,56", "1234,56", "Item pendente NB3") if x in t] + ([FORNECEDOR] if FORNECEDOR in painel() else []))
r = api("GET", "/api/v1/emporio/purchases/by-invoice-key/" + CH[7001])
corpo = (r or {}).get("body") or {}
confere("pendente na rota: 409 NOTA_PENDENTE e o JSON cru sem total, itens nem fornecedor", (r or {}).get("status") == 409 and corpo.get("error", {}).get("code") == "NOTA_PENDENTE" and "1234" not in str(r) and "123456" not in str(r) and "Fornecedor" not in str(r), r)

r = bipar_e_ler_recusa(CH[7003])
confere("so despesa: frase C1 embaixo do campo", r == F_C1, r)
r = bipar_e_ler_recusa(CH[7004])
confere("descartada: frase C2 embaixo do campo", r == F_C2, r)
r = bipar_e_ler_recusa(trocar_digito(CH[7002]))
confere("digito trocado: a frase de chave invalida", r == F_RUIM, r)
r = bipar_e_ler_recusa(chave_valida_que_ninguem_importou(CH[7002]))
confere("chave que ninguem importou: frase C3 de Compras", r == F_C3_COMPRAS, r)
confere("sem nota, o Vendedor da loja le a orientacao (Financeiro, Gerente geral ou Dono) e NAO ve o botao Lancar esta nota a mao", P_VENDEDOR in painel() and not tem_link("Lançar esta nota à mão") and not tem_botao("Lançar esta nota à mão"), painel()[:600])
confere("e a frase velha (importe o XML em Notas recebidas, Nova compra) nao aparece para ele", "Nova compra" not in painel() and "Notas recebidas" not in painel(), painel()[:600])

# --- 5 ---------------------------------------------------------------------------------
passo("5. A 7002 achada: a compra aparece com Receber agora (celular 390 px sem rolagem lateral)")
bipar(com_espacos(CH[7002]), enter=True)  # o Enter do leitor, sem clicar em Procurar
confere("a compra achada pelo ENTER aparece com o fornecedor, a nota, a loja e Receber agora", bool(esperar(lambda: tem_botao("Receber agora"), 40)) and FORNECEDOR in painel() and "Nota nº 7002" in painel() and "NB3 Loja Norte" in painel() and "Situação: Pendente" in painel(), painel()[:500])
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
time.sleep(1.5)
medida = js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && d.getBoundingClientRect(); const bt = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim() === 'Receber agora'); const r = bt && bt.getBoundingClientRect(); return { largura: window.innerWidth, doc: document.documentElement.scrollWidth, painel: d ? d.scrollWidth : -1, painelBox: b ? [b.left, b.right] : null, botao: r ? [r.left, r.right] : null }; })()")
print("   medida a 390 px: " + str(medida))
confere("a 390 px a janela mede 390", medida and medida["largura"] == 390, medida)
confere("a 390 px a pagina nao rola para o lado", medida and medida["doc"] <= medida["largura"], medida)
confere("a 390 px o painel cabe na tela e o conteudo dele nao passa da largura", medida and medida["painelBox"] and medida["painelBox"][0] >= 0 and medida["painelBox"][1] <= 391 and medida["painel"] <= medida["largura"] + 1, medida)
confere("a 390 px o botao Receber agora esta dentro da tela", medida and medida["botao"] and medida["botao"][0] >= 0 and medida["botao"][1] <= 391, medida)
cdp("Emulation.clearDeviceMetricsOverride")
time.sleep(1.0)

# --- 6 ---------------------------------------------------------------------------------
passo("6. Receber agora na 7002: aviso, a linha da lista vira Recebida, bipar de novo mostra Recebida em")
ir("/emporio/compras")
confere("antes, a linha da compra de R$ 77,77 esta Pendente", "Pendente" in linha_da_lista("77,77"), linha_da_lista("77,77"))
abrir_painel("Bipar nota")
bipar(CH[7002])
esperar(lambda: tem_botao("Receber agora"), 40)
confere("Receber agora esta na tela", tem_botao("Receber agora"), painel()[:300])
clicar("Receber agora")
confere("o aviso 'Compra recebida: o estoque foi atualizado.' aparece", bool(esperar(lambda: "Compra recebida: o estoque foi atualizado." in tudo(), 40)), tudo()[-300:])
confere("o painel fechou", bool(esperar(lambda: not painel_aberto(), 20)), "")
confere("a linha da lista vira Recebida", bool(esperar(lambda: "Recebida" in linha_da_lista("77,77"), 40)), linha_da_lista("77,77"))
abrir_painel("Bipar nota")
bipar(CH[7002])
confere("bipar a mesma chave de novo mostra 'Recebida em'", bool(esperar(lambda: "Recebida em" in painel(), 40)), painel()[:400])
confere("e nao oferece Receber agora", not tem_botao("Receber agora"), "")
fechar_painel()

# --- 7 ---------------------------------------------------------------------------------
passo("7. A 7005 recebida por outro terminal antes do clique: a frase de ja recebida, sem quebrar")
abrir_painel("Bipar nota")
bipar(com_espacos(CH[7005]))
esperar(lambda: tem_botao("Receber agora"), 40)
confere("a 7005 aparece pendente com Receber agora", tem_botao("Receber agora") and "Nota nº 7005" in painel(), painel()[:300])
achada = (api("GET", "/api/v1/emporio/purchases/by-invoice-key/" + CH[7005]) or {}).get("body", {}).get("data", {})
compra_id = (achada.get("compra") or {}).get("id")
r1 = api("POST", "/api/v1/emporio/purchases/" + str(compra_id) + "/receive", {})
confere("o outro terminal recebe a compra (200)", (r1 or {}).get("status") == 200, r1)
clicar("Receber agora")
confere("o clique atrasado mostra a frase de ja recebida no painel", bool(esperar(lambda: "já foi recebida" in painel(), 40)), painel()[-300:])
confere("depois da recusa o bloco mostra a situacao ATUAL: Recebida em, sem o botao Receber agora (a busca foi refeita)", bool(esperar(lambda: "Recebida em" in painel() and not tem_botao("Receber agora"), 40)), painel()[:400])
confere("o painel segue aberto e a tela nao quebrou", painel_aberto() and "Application error" not in tudo() and not eh_404(), painel()[-200:])
r2 = api("POST", "/api/v1/emporio/purchases/" + str(compra_id) + "/receive", {})
confere("a rota diz 409 ALREADY_RECEIVED", (r2 or {}).get("status") == 409 and ((r2 or {}).get("body") or {}).get("error", {}).get("code") == "ALREADY_RECEIVED", r2)
bipar(CH[7005])
confere("bipar de novo a 7005 mostra 'Recebida em'", bool(esperar(lambda: "Recebida em" in painel(), 40)), painel()[:400])
fechar_painel()

# O cenario instala o pacote de teste na raiz do repo e cria conta nova: limpar o que ele deixou.
passo("Fim. Limpa o cenario (libera os emails e remove o pacote de teste)")
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-notas-b3.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario das notas foi limpo", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
