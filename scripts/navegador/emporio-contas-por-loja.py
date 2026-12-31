# Validacao viva das contas por loja (A pagar e A receber com "Loja: Todas") e do botao Imprimir (Q525 e Q526):
# `docs/superpowers/specs/2026-12-21-emporio-acrescimo-e-contas-por-loja-design.md`
#
# Como DONO da conta "CL Grupo" (duas lojas, "CL Beta" criada ANTES da "CL Alfa"):
#   1. A pagar, aba Contas, Loja Todas: blocos Alfa e Beta na ordem do nome, subtotais R$ 200,00 e R$ 250,00, Total geral R$ 450,00
#   2. Com a loja escolhida (?loja=): sem blocos e sem Total geral
#   3. Aba Pagas: blocos com o pago (R$ 70,00 e R$ 30,00) e Total geral R$ 100,00
#   4. A receber, Por titulo, Todas: blocos (R$ 150,00 e R$ 150,00) e Total geral R$ 300,00; Por cliente: sem blocos
#   5. Imprimir (A pagar Contas, Pagas, A receber): o botao leva a folha A4 com a mesma lista e os mesmos subtotais,
#      respeitando loja, subcentro e o recorte Hoje
#   6. Pagar uma conta de um bloco e receber um titulo de outro bloco, com os blocos na tela
#   7. Celular (390 px): o subtotal e o Total geral caem na coluna do valor, sem rolagem horizontal
#
# cenario: scripts/_cenario-emporio-contas-por-loja.ts
# sessao: dono cl-dono@teste.local
import re

PAGAR = "/emporio/financeiro/pagar"
RECEBER = "/emporio/financeiro/receber"


def ir_t(url):
    """Vai para a tela; sem `loja=` na URL, pede 'Todas' (`loja=` vazio), porque a loja do topo e lembrada de uma visita
    para a outra e a escolha de uma loja num passo vazaria para o seguinte."""
    if "loja=" not in url:
        # Sem loja na URL, vale o cookie: o seletor do topo escolhe "Todas" pela rota que apaga o cookie.
        if js("location.protocol") == "about:":
            ir("/emporio")
        api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": None})
    return ir(url)


def caminho():
    return js("location.pathname") or ""


def texto_do_main():
    return js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.replace(/\\u00a0/g, ' ')") or ""


def texto_da_pagina():
    return js("(document.body.innerText || '').replace(/\\u00a0/g, ' ')") or ""


def tem(texto):
    return texto.lower() in texto_do_main().lower()


def linhas(raiz="main"):
    """Cada linha do corpo das tabelas como texto de uma linha, colunas separadas por ' | '."""
    return js("Array.from(document.querySelectorAll(" + repr(raiz + " tbody tr") + ")).map(r => Array.from(r.children).map(c => c.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim()).filter(x => x !== '').join(' | '))") or []


def com(trecho, lista):
    return [l for l in lista if trecho in l]


def cabecalho_de_bloco(nome, lista):
    return next((l for l in lista if l.startswith(nome + " ·") or l.startswith(nome + " (")), "")


def ordem_dos_blocos(lista):
    return [m.group(1) for m in (re.match(r"(CL \w+) [·(] ?\d", l) for l in lista) if m]


def lojas_da_api():
    return ((api("GET", "/api/v1/emporio/establishments") or {}).get("body") or {}).get("data") or []


def sem_rolagem_horizontal():
    return js("document.documentElement.scrollWidth <= document.documentElement.clientWidth")


def medida():
    return js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth")


def href_imprimir():
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Imprimir'); return a ? a.getAttribute('href') : ''; })()") or ""


def alvo_imprimir():
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Imprimir'); return a ? a.getAttribute('target') : ''; })()") or ""


def opcoes_de(rotulo):
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    return _abrir_select(gatilho) == "ABERTO"


def escolher_opcao_que_comeca_com(prefixo):
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + repr(prefixo) + "))")
    if not xy:
        return False
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def marcar_por_aria(trecho):
    """Marca o checkbox de linha cujo aria-label contem `trecho`."""
    return js("(() => { const i = Array.from(document.querySelectorAll('main input[type=checkbox]')).find(x => (x.getAttribute('aria-label') || '').includes(" + repr(trecho) + ")); if (!i) return 'SEM CAMPO'; if (!i.checked) i.click(); return i.checked; })()")


def marcar_na_linha(trecho):
    """Marca o checkbox da linha da tabela cujo texto contem `trecho`."""
    return js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho) + ") && x.querySelector('input[type=checkbox]')); if (!r) return 'SEM LINHA'; const i = r.querySelector('input[type=checkbox]'); if (!i.checked) i.click(); return i.checked; })()")


def valor_ok(rotulo, texto):
    return rotulo in texto


entrar("dono")
ir("/emporio")
LOJAS = lojas_da_api()
ALFA = next((l["id"] for l in LOJAS if l["name"] == "CL Alfa"), "")
BETA = next((l["id"] for l in LOJAS if l["name"] == "CL Beta"), "")
confere("acha as duas lojas pela API", ALFA != "" and BETA != "", [l["name"] for l in LOJAS])
CENTROS = ((api("GET", "/api/v1/emporio/cost-centers") or {}).get("body") or {}).get("data")
print("   centros (forma): " + str(CENTROS)[:200])


def achar_centro(nome, no):
    if isinstance(no, list):
        for x in no:
            r = achar_centro(nome, x)
            if r:
                return r
    elif isinstance(no, dict):
        if no.get("name") == nome and no.get("id"):
            return no["id"]
        for v in no.values():
            if isinstance(v, (list, dict)):
                r = achar_centro(nome, v)
                if r:
                    return r
    return ""


OUTRO = achar_centro("CL Outro", CENTROS)
confere("acha o subcentro CL Outro", OUTRO != "", OUTRO)

# --- 1. A pagar, Contas, Todas -------------------------------------------------------------------------------
passo("1. A pagar, aba Contas, Loja Todas: blocos por loja na ordem do nome, subtotal e Total geral")
ir_t(PAGAR)
confere("A pagar abre", caminho() == PAGAR, caminho())
confere("as contas do cenario aparecem", bool(esperar(lambda: tem("CL Cimento"), 30)), texto_principal(400))
L = linhas()
for l in L:
    print("   | " + l)
confere("a ordem dos blocos e Alfa, depois Beta (pelo nome, nao pela criacao)", ordem_dos_blocos(L) == ["CL Alfa", "CL Beta"], ordem_dos_blocos(L))
ha = cabecalho_de_bloco("CL Alfa", L)
hb = cabecalho_de_bloco("CL Beta", L)
confere("bloco Alfa: 2 contas e subtotal R$ 200,00", "2 contas" in ha and "R$ 200,00" in ha, ha)
confere("bloco Beta: 2 contas e subtotal R$ 250,00", "2 contas" in hb and "R$ 250,00" in hb, hb)
tg = next((l for l in L if l.startswith("Total geral")), "")
confere("Total geral: 4 contas, R$ 450,00 (200 + 250)", "4 contas" in tg and "R$ 450,00" in tg, tg)
confere("o Total geral e a ultima linha", bool(L) and L[-1].startswith("Total geral"), L[-1:] if L else L)
# O aviso de lista cortada so aparece quando a action devolve o limite padrao (200): aqui sao poucas contas.
confere("a lista curta nao avisa corte", not js("!!document.querySelector('[data-lista-cortada]')"))
i_alfa = next((i for i, l in enumerate(L) if l.startswith("CL Alfa ·")), -1)
i_beta = next((i for i, l in enumerate(L) if l.startswith("CL Beta ·")), -1)
dentro_alfa = L[i_alfa + 1:i_beta] if i_alfa >= 0 and i_beta > i_alfa else []
dentro_beta = L[i_beta + 1:-1] if i_beta >= 0 else []
confere("dentro do bloco Alfa estao Cimento e Racao, e nenhuma conta da Beta", len(com("CL Cimento", dentro_alfa)) == 1 and len(com("CL Racao", dentro_alfa)) == 1 and not com("CL Frete", dentro_alfa) and not com("CL Aluguel", dentro_alfa), dentro_alfa)
confere("dentro do bloco Beta estao Frete e Aluguel, e nenhuma conta da Alfa", len(com("CL Frete", dentro_beta)) == 1 and len(com("CL Aluguel", dentro_beta)) == 1 and not com("CL Cimento", dentro_beta), dentro_beta)
confere("as contas pagas (Pago Alfa, Pago Beta) nao estao na aba Contas", not com("CL Pago", L), com("CL Pago", L))
confere("o botao Imprimir existe", href_imprimir().startswith("/emporio/imprimir/relatorio/contas-a-pagar"), href_imprimir())
confere("o Imprimir abre em outra aba (target=_blank)", alvo_imprimir() == "_blank", alvo_imprimir())

# --- 2. Com a loja escolhida: como antes -------------------------------------------------------------------
passo("2. Com a loja escolhida no topo: sem blocos, sem Total geral")
ir_t(PAGAR + "?loja=" + ALFA)
confere("a lista da Alfa abre", bool(esperar(lambda: tem("CL Cimento"), 30)), texto_principal(300))
L2 = linhas()
for l in L2:
    print("   | " + l)
confere("tem Cimento e Racao e nao tem Frete nem Aluguel", len(com("CL Cimento", L2)) == 1 and len(com("CL Racao", L2)) == 1 and not com("CL Frete", L2) and not com("CL Aluguel", L2), L2)
confere("sem cabecalho de bloco (nenhuma linha 'CL Alfa · N contas')", not [l for l in L2 if re.match(r"CL \w+ · \d", l)], L2)
confere("sem Total geral na tabela", not [l for l in L2 if l.startswith("Total geral")], L2)

# --- 3. Pagas ------------------------------------------------------------------------------------------------
passo("3. A pagar, aba Pagas: blocos com o pago e Total geral")
ir_t(PAGAR + "?aba=pagas")
confere("a aba Pagas lista os pagamentos", bool(esperar(lambda: tem("CL Pago Alfa"), 30)), texto_principal(400))
L3 = linhas()
for l in L3:
    print("   | " + l)
confere("ordem dos blocos: Alfa, Beta", ordem_dos_blocos(L3) == ["CL Alfa", "CL Beta"], ordem_dos_blocos(L3))
ha = cabecalho_de_bloco("CL Alfa", L3)
hb = cabecalho_de_bloco("CL Beta", L3)
confere("bloco Alfa: 1 pagamento e R$ 70,00", "1 pagamento" in ha and "R$ 70,00" in ha, ha)
confere("bloco Beta: 1 pagamento e R$ 30,00", "1 pagamento" in hb and "R$ 30,00" in hb, hb)
tg = next((l for l in L3 if l.startswith("Total geral")), "")
confere("Total geral: 2 pagamentos, R$ 100,00", "2 pagamentos" in tg and "R$ 100,00" in tg, tg)
confere("o Imprimir da aba Pagas aponta para a folha com aba=pagas", "aba=pagas" in href_imprimir() and "contas-a-pagar" in href_imprimir(), href_imprimir())

# --- 4. A receber ---------------------------------------------------------------------------------------------
passo("4. A receber, Por titulo, Todas: blocos e Total geral; Por cliente: sem blocos")
ir_t(RECEBER + "?aba=fiado")
confere("A receber abre na vista Por titulo", bool(esperar(lambda: tem("Por título") and tem("CL Cliente"), 30)), texto_principal(400))
L4 = linhas()
for l in L4:
    print("   | " + l)
confere("ordem dos blocos: Alfa, Beta", ordem_dos_blocos(L4) == ["CL Alfa", "CL Beta"], ordem_dos_blocos(L4))
ha = cabecalho_de_bloco("CL Alfa", L4)
hb = cabecalho_de_bloco("CL Beta", L4)
confere("bloco Alfa: 2 titulos e R$ 150,00 (90 + 60)", "2 títulos" in ha and "R$ 150,00" in ha, ha)
confere("bloco Beta: 1 titulo e R$ 150,00", "1 título" in hb and "R$ 150,00" in hb, hb)
tg = next((l for l in L4 if l.startswith("Total geral")), "")
confere("Total geral: R$ 300,00", "R$ 300,00" in tg, tg)
confere("o rodape diz Total geral: R$ 300,00 em 3 titulos", "Total geral: R$ 300,00" in texto_do_main(), texto_do_main()[-500:])
confere("o botao Imprimir existe", href_imprimir().startswith("/emporio/imprimir/relatorio/contas-a-receber"), href_imprimir())
ir_t(RECEBER + "?aba=fiado&modo=cliente")
confere("Por cliente abre com o cliente", bool(esperar(lambda: tem("CL Cliente"), 30)), texto_principal(300))
L4b = linhas()
confere("Por cliente: sem cabecalho de bloco e sem Total geral de bloco", not [l for l in L4b if re.match(r"CL \w+ · \d", l)] and not [l for l in L4b if l.startswith("Total geral")], L4b)
ir_t(RECEBER + "?aba=fiado&loja=" + BETA)
confere("com a loja Beta escolhida: so o titulo da Beta e sem blocos", bool(esperar(lambda: tem("CL Cliente"), 30)) and not [l for l in linhas() if re.match(r"CL \w+ · \d", l)] and not [l for l in linhas() if l.startswith("Total geral")], linhas())

# --- 5. Imprimir -----------------------------------------------------------------------------------------------
passo("5. Imprimir: a folha tem a mesma lista e os mesmos subtotais, respeitando loja, subcentro e Hoje")


def folha(href):
    ir(href)
    return texto_da_pagina()


ir_t(PAGAR)
esperar(lambda: tem("CL Cimento"), 30)
H = href_imprimir()
papel = folha(H)
print("   folha A pagar (todas): " + papel.replace("\n", " | ").replace("\t", " ")[:900])
LP = linhas("body")
confere("a folha abre no endereco do relatorio", caminho() == "/emporio/imprimir/relatorio/contas-a-pagar", caminho())
confere("a folha tem o titulo Contas a pagar", "Contas a pagar" in papel, papel[:300])
confere("a folha tem os blocos Alfa (2 contas, R$ 200,00) e Beta (2 contas, R$ 250,00)", bool(re.search(r"CL Alfa \(2 contas\)\s*R\$ 200,00", papel.replace("\t", " "))) and bool(re.search(r"CL Beta \(2 contas\)\s*R\$ 250,00", papel.replace("\t", " "))), papel[:900])
confere("a folha tem Total geral (4 contas) R$ 450,00", bool(re.search(r"Total geral \(4 contas\)\s*R\$ 450,00", papel.replace("\t", " "))), papel[-400:])
confere("a ordem na folha e Alfa antes de Beta", papel.find("CL Alfa (") != -1 and papel.find("CL Alfa (") < papel.find("CL Beta ("), papel[:600])
confere("a folha tem as quatro contas", all(x in papel for x in ("CL Cimento", "CL Racao", "CL Frete", "CL Aluguel")), papel[:900])

# loja escolhida
ir_t(PAGAR + "?loja=" + BETA)
esperar(lambda: tem("CL Frete"), 30)
papel = folha(href_imprimir())
print("   folha A pagar (so Beta): " + papel.replace("\n", " | ").replace("\t", " ")[:600])
confere("loja Beta: a folha tem Frete e Aluguel e nao tem Cimento", "CL Frete" in papel and "CL Aluguel" in papel and "CL Cimento" not in papel, papel[:600])
confere("loja Beta: sem cabecalho de bloco e Total geral R$ 250,00", not re.search(r"CL \w+ \(\d contas?\)", papel) and bool(re.search(r"Total geral \(2 contas\)\s*R\$ 250,00", papel.replace("\t", " "))), papel[:700])

# Hoje: so o que vence hoje (Racao 80 na Alfa e Aluguel 200 na Beta)
ir_t(PAGAR + "?ver=hoje")
esperar(lambda: tem("CL Racao"), 30)
Lh = linhas()
for l in Lh:
    print("   hoje | " + l)
confere("recorte Hoje na tela: Racao e Aluguel, sem Cimento nem Frete", len(com("CL Racao", Lh)) == 1 and len(com("CL Aluguel", Lh)) == 1 and not com("CL Cimento", Lh) and not com("CL Frete", Lh), Lh)
confere("recorte Hoje na tela: blocos R$ 80,00 e R$ 200,00, Total geral R$ 280,00", "R$ 80,00" in cabecalho_de_bloco("CL Alfa", Lh) and "R$ 200,00" in cabecalho_de_bloco("CL Beta", Lh) and any("R$ 280,00" in l and l.startswith("Total geral") for l in Lh), Lh)
H_HOJE = href_imprimir()
confere("Hoje: o endereco da folha leva ver=hoje", "ver=hoje" in H_HOJE, H_HOJE)
papel = folha(H_HOJE)
print("   folha A pagar (Hoje): " + papel.replace("\n", " | ").replace("\t", " ")[:700])
confere("Hoje: a folha tem Racao e Aluguel e nao tem Cimento nem Frete", "CL Racao" in papel and "CL Aluguel" in papel and "CL Cimento" not in papel and "CL Frete" not in papel, papel[:700])
confere("Hoje: a folha tem Total geral (2 contas) R$ 280,00", bool(re.search(r"Total geral \(2 contas\)\s*R\$ 280,00", papel.replace("\t", " "))), papel[-300:])

# subcentro
if OUTRO:
    ir_t(PAGAR + "?centro=" + OUTRO)
    esperar(lambda: tem("CL Racao"), 30)
    Ls = linhas()
    confere("subcentro CL Outro na tela: so a Racao", len(com("CL Racao", Ls)) == 1 and not com("CL Cimento", Ls) and not com("CL Aluguel", Ls), Ls)
    papel = folha(href_imprimir())
    print("   folha A pagar (subcentro): " + papel.replace("\n", " | ").replace("\t", " ")[:600])
    confere("subcentro: a folha so tem a Racao", "CL Racao" in papel and "CL Cimento" not in papel and "CL Aluguel" not in papel and "CL Frete" not in papel, papel[:600])
    confere("subcentro: a folha tem Total geral (1 conta) R$ 80,00", bool(re.search(r"Total geral \(1 conta\)\s*R\$ 80,00", papel.replace("\t", " "))), papel[-300:])

# Pagas
ir_t(PAGAR + "?aba=pagas")
esperar(lambda: tem("CL Pago Alfa"), 30)
papel = folha(href_imprimir())
print("   folha Pagas: " + papel.replace("\n", " | ").replace("\t", " ")[:700])
confere("Pagas: a folha tem os blocos Alfa R$ 70,00 e Beta R$ 30,00 e Total geral R$ 100,00", bool(re.search(r"CL Alfa \(1 conta\)\s*R\$ 70,00", papel.replace("\t", " "))) and bool(re.search(r"CL Beta \(1 conta\)\s*R\$ 30,00", papel.replace("\t", " "))) and bool(re.search(r"Total geral \(2 contas\)\s*R\$ 100,00", papel.replace("\t", " "))), papel[:800])

# A receber
ir_t(RECEBER + "?aba=fiado")
esperar(lambda: tem("CL Cliente"), 30)
papel = folha(href_imprimir())
print("   folha A receber: " + papel.replace("\n", " | ").replace("\t", " ")[:800])
confere("a folha abre no endereco contas-a-receber", caminho() == "/emporio/imprimir/relatorio/contas-a-receber", caminho())
confere("A receber: blocos Alfa R$ 150,00 e Beta R$ 150,00 e Total geral R$ 300,00", bool(re.search(r"CL Alfa \(2 contas\)\s*R\$ 150,00", papel.replace("\t", " "))) and bool(re.search(r"CL Beta \(1 conta\)\s*R\$ 150,00", papel.replace("\t", " "))) and bool(re.search(r"Total geral \(3 contas\)\s*R\$ 300,00", papel.replace("\t", " "))), papel[:900])
confere("A receber: o cliente aparece nas linhas", "CL Cliente" in papel, papel[:600])
ir_t(RECEBER + "?aba=fiado&ver=hoje")
esperar(lambda: tem("CL Cliente") or tem("Nenhum"), 30)
papel = folha(href_imprimir())
print("   folha A receber (Hoje): " + papel.replace("\n", " | ").replace("\t", " ")[:600])
confere("A receber Hoje: a folha so tem o titulo que vence hoje (Alfa 2, R$ 60,00)", bool(re.search(r"Total geral \(1 conta\)\s*R\$ 60,00", papel.replace("\t", " "))) and "CL Beta" not in papel, papel[:700])

# --- 5b. Periodo, marcadas e busca (antes do passo 6, que paga uma conta) ----------------------------------------
passo("5b. Periodo (chips Hoje e Todas), o quadradinho da loja, Imprimir marcadas e a busca Fornecedor ou pessoa")

QUATRO = ("CL Cimento", "CL Racao", "CL Frete", "CL Aluguel")


def chip(rotulo):
    return bool(js("(() => { const a = Array.from(document.querySelectorAll('main [role=group][aria-label=Período] a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!a) return false; a.click(); return true; })()"))


def contas_na_tela():
    atuais = linhas()
    return [nome for nome in QUATRO if com(nome, atuais)]


def href_marcadas(quantas):
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Imprimir marcadas (" + str(quantas) + ")'); return a ? a.getAttribute('href') : ''; })()") or ""


def caixa(aria):
    """[marcado, indeterminado] do checkbox com esse aria-label."""
    return js("(() => { const i = document.querySelector('main input[aria-label=' + JSON.stringify(" + repr(aria) + ") + ']'); return i ? [i.checked, i.indeterminate] : null; })()")


def clicar_caixa(aria):
    return js("(() => { const i = document.querySelector('main input[aria-label=' + JSON.stringify(" + repr(aria) + ") + ']'); if (!i) return false; i.click(); return true; })()")


def buscar_quem(texto):
    return js("(() => { const i = document.getElementById('busca-quem-a-pagar'); if (!i) return false; i.value = " + repr(texto) + "; i.form.requestSubmit(); return true; })()")


ir_t(PAGAR)
esperar(lambda: tem("CL Cimento"), 30)
confere("clica no chip Hoje", chip("Hoje"))
confere("Hoje: so Racao e Aluguel", bool(esperar(lambda: contas_na_tela() == ["CL Racao", "CL Aluguel"], 30)), linhas())
H = href_imprimir()
confere("Hoje: o Imprimir leva de e ate", "de=" in H and "ate=" in H, H)
confere("clica no chip Todas", chip("Todas"))
confere("Todas: as quatro voltam", bool(esperar(lambda: contas_na_tela() == list(QUATRO), 30)), linhas())
confere("Todas: o Imprimir sem de nem ate", "de=" not in href_imprimir() and "ate=" not in href_imprimir(), href_imprimir())

ALFA_TODA = "Marcar todas as contas de CL Alfa"


def marca_a_loja():
    if not (caixa(ALFA_TODA) or [False])[0]:
        clicar_caixa(ALFA_TODA)
    return href_marcadas(2)


HM = esperar(marca_a_loja, 30) and href_marcadas(2)
confere("o quadradinho da Alfa marca as duas dela e nenhuma da Beta", caixa("Marcar CL Cimento") == [True, False] and caixa("Marcar CL Racao") == [True, False] and caixa("Marcar CL Frete") == [False, False], [caixa("Marcar CL Cimento"), caixa("Marcar CL Racao"), caixa("Marcar CL Frete")])
confere("o botao diz Imprimir marcadas (2) e leva ids", bool(HM) and "ids=" in HM, HM)
if HM:
    papel = folha(HM)
    print("   folha das marcadas: " + papel.replace("\n", " | ").replace("\t", " ")[:600])
    confere("a folha das marcadas tem so Cimento e Racao e diz quantas", "CL Cimento" in papel and "CL Racao" in papel and "CL Frete" not in papel and "CL Aluguel" not in papel and "Só as 2 contas marcadas" in papel, papel[:700])

ir_t(PAGAR)
esperar(lambda: tem("CL Cimento"), 30)
esperar(marca_a_loja, 30)
clicar_caixa("Marcar CL Cimento")
confere("desmarcando uma, o da loja fica indeterminado", bool(esperar(lambda: caixa(ALFA_TODA) == [False, True], 10)), caixa(ALFA_TODA))
confere("e o botao passa a Imprimir marcadas (1)", bool(href_marcadas(1)))

ir_t(PAGAR)
esperar(lambda: tem("CL Cimento"), 30)
confere("busca por cl fornecedor", buscar_quem("cl fornecedor"))
confere("a busca vai para a URL e mantem as quatro", bool(esperar(lambda: "quem=" in (js("location.search") or "") and contas_na_tela() == list(QUATRO), 30)), linhas())
confere("mostra o total em aberto no filtro (R$ 450,00)", tem("Total em aberto no filtro: R$ 450,00"), texto_do_main()[:600])
confere("o Imprimir leva quem", "quem=" in href_imprimir(), href_imprimir())
papel = folha(href_imprimir())
confere("a folha diz Fornecedor ou pessoa: cl fornecedor", "Fornecedor ou pessoa: cl fornecedor" in papel, papel[:500])
ir_t(PAGAR)
esperar(lambda: tem("CL Cimento"), 30)
confere("busca sem resultado", buscar_quem("zzz ninguem"))
confere("mostra o vazio da busca", bool(esperar(lambda: tem("Nada em aberto para essa busca"), 30)), texto_principal(400))
confere("Limpar volta as quatro", bool(js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Limpar'); if (!a) return false; a.click(); return true; })()")) and bool(esperar(lambda: contas_na_tela() == list(QUATRO), 30)), linhas())

# --- 6. Pagar e receber com blocos -------------------------------------------------------------------------------
passo("6. Marcar uma conta de um bloco e pagar; marcar um titulo e receber")
ir_t(PAGAR)
esperar(lambda: tem("CL Frete"), 30)
confere("marca CL Frete", marcar_por_aria("Marcar CL Frete") is True)
fim_em = time.time() + 60
abriu = False
while time.time() < fim_em:
    if clicar("Pagar selecionadas (1)") and esperar(painel_aberto, 6):
        abriu = True
        break
    time.sleep(2)
confere("o painel Pagar contas abre", abriu)
time.sleep(1)
confere("abre o seletor De onde sai o dinheiro", opcoes_de("De onde sai o dinheiro"))
confere("escolhe a conta CL Banco", escolher_opcao_que_comeca_com("Conta: CL Banco"))
enviar_painel()
confere("o painel fecha (pagou)", bool(esperar(lambda: not painel_aberto(), 60)), texto_principal(300))
esperar(lambda: not tem("CL Frete"), 30)
L6 = linhas()
for l in L6:
    print("   | " + l)
hb = cabecalho_de_bloco("CL Beta", L6)
confere("a conta paga saiu da lista e o bloco Beta fica com 1 conta e R$ 200,00", not com("CL Frete", L6) and "1 conta" in hb and "R$ 200,00" in hb, hb)
confere("o bloco Alfa continua R$ 200,00 e o Total geral cai para R$ 400,00", "R$ 200,00" in cabecalho_de_bloco("CL Alfa", L6) and any(l.startswith("Total geral") and "R$ 400,00" in l for l in L6), L6)

ir_t(RECEBER + "?aba=fiado")
esperar(lambda: tem("CL Cliente"), 30)
Lr = linhas()
marcado = marcar_na_linha("R$ 150,00") if any("R$ 150,00" in l and "CL Cliente" in l for l in Lr) else "SEM LINHA"
print("   marcar titulo de R$ 150,00 (Beta): " + str(marcado))
confere("marca o titulo da Beta (a linha de R$ 150,00 que tem checkbox)", marcado is True, marcado)
abriu = False
fim_em = time.time() + 60
while time.time() < fim_em:
    if clicar("Receber os marcados (1)") and esperar(painel_aberto, 6):
        abriu = True
        break
    time.sleep(2)
confere("o painel Receber os titulos marcados abre", abriu, texto_principal(300))
time.sleep(1)
confere("Como pagaram: Transferencia ou deposito", escolher("Como pagaram", "Transferência ou depósito") is True)
confere("Loja que recebe: CL Beta", escolher("Loja que recebe", "CL Beta") is True)
time.sleep(1)
confere("Conta onde entrou: CL Banco", escolher("Conta onde entrou", "CL Banco") is True)
enviar_painel()
fechou = esperar(lambda: not painel_aberto(), 60)
confere("o painel fecha (recebeu)", bool(fechou), (js("(document.querySelector('[role=dialog]') || { innerText: '' }).innerText") or "")[-400:])
esperar(lambda: not [l for l in linhas() if l.startswith("CL Beta ·")], 30)
L7 = linhas()
for l in L7:
    print("   | " + l)
confere("o bloco Beta some e o Total geral cai para R$ 150,00", not [l for l in L7 if l.startswith("CL Beta ·")] and any(l.startswith("Total geral") and "R$ 150,00" in l for l in L7), L7)

# --- 7. Celular --------------------------------------------------------------------------------------------------
passo("7. Celular (390 px): o subtotal e o Total geral na coluna do valor, sem rolagem horizontal")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)


def alinhamento(valor_do_dado, titulo_do_bloco):
    """Compara a borda esquerda da celula do valor na linha do dado, na do subtotal do bloco e na do Total geral.
    Devolve (esq_dado, esq_subtotal, esq_total) ou None."""
    return js("(() => { const trs = Array.from(document.querySelectorAll('main tbody tr')); const esq = (tr, v) => { const c = Array.from(tr.children).reverse().find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(v)); return c ? Math.round(c.getBoundingClientRect().left) : null; }; const d = trs.find(r => r.querySelector('input[type=checkbox]') && r.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(valor_do_dado) + ")); const b = trs.find(r => r.innerText.trim().startsWith(" + repr(titulo_do_bloco) + ")); const t = trs.find(r => r.innerText.startsWith('Total geral')); if (!d || !b || !t) return [!!d, !!b, !!t]; return [esq(d, " + repr(valor_do_dado) + "), esq(b, 'R$'), esq(t, 'R$')]; })()")


entrar("dono")
ir_t(PAGAR)
esperar(lambda: tem("CL Cimento"), 30)
confere("390 px A pagar: sem rolagem horizontal", sem_rolagem_horizontal(), medida())
a = alinhamento("R$ 120,00", "CL Alfa")
print("   A pagar (esq do valor: dado, subtotal, total): " + str(a))
confere("390 px A pagar: o subtotal e o Total geral caem na coluna do valor da conta (esq iguais, +-4 px)", bool(a) and all(isinstance(x, int) for x in a) and abs(a[0] - a[1]) <= 4 and abs(a[0] - a[2]) <= 4, a)
tabela = js("(() => { const t = document.querySelector('main table'); const r = t.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), t.parentElement.scrollWidth, t.parentElement.clientWidth]; })()")
print("   A pagar tabela (esq, dir, scrollW do pai, clientW do pai): " + str(tabela))
cabecalhos_visiveis = js("Array.from(document.querySelectorAll('main thead th')).filter(th => th.getBoundingClientRect().width > 0).map(th => th.innerText.trim())")
print("   A pagar colunas visiveis no celular: " + str(cabecalhos_visiveis))

ir_t(PAGAR + "?aba=pagas")
esperar(lambda: tem("CL Pago Alfa"), 30)
confere("390 px Pagas: sem rolagem horizontal", sem_rolagem_horizontal(), medida())
a = alinhamento("R$ 70,00", "CL Alfa")
print("   Pagas (esq do valor: dado, subtotal, total): " + str(a))
# A linha de dado das Pagas nao tem checkbox: mede pela linha que tem o valor.
b = js("(() => { const trs = Array.from(document.querySelectorAll('main tbody tr')); const esq = (tr, v) => { const c = Array.from(tr.children).reverse().find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(v)); return c ? Math.round(c.getBoundingClientRect().left) : null; }; const d = trs.find(r => r.innerText.includes('CL Pago Alfa')); const bl = trs.find(r => r.innerText.startsWith('CL Alfa')); const t = trs.find(r => r.innerText.startsWith('Total geral')); if (!d || !bl || !t) return [!!d, !!bl, !!t]; return [esq(d, 'R$ 70,00'), esq(bl, 'R$'), esq(t, 'R$')]; })()")
print("   Pagas (esq do valor, medido pela linha do pagamento): " + str(b))
confere("390 px Pagas: o subtotal e o Total geral caem na coluna do valor (esq iguais, +-4 px)", bool(b) and all(isinstance(x, int) for x in b) and abs(b[0] - b[1]) <= 4 and abs(b[0] - b[2]) <= 4, b)

ir_t(RECEBER + "?aba=fiado")
esperar(lambda: tem("CL Cliente"), 30)
confere("390 px A receber: sem rolagem horizontal", sem_rolagem_horizontal(), medida())
c = js("(() => { const trs = Array.from(document.querySelectorAll('main tbody tr')); const esq = (tr, v) => { const c = Array.from(tr.children).reverse().find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(v)); return c ? Math.round(c.getBoundingClientRect().left) : null; }; const d = trs.find(r => r.querySelector('input[type=checkbox]') && r.innerText.replace(/\\u00a0/g, ' ').includes('R$ 90,00')); const bl = trs.find(r => r.innerText.startsWith('CL Alfa')); const t = trs.find(r => r.innerText.startsWith('Total geral')); if (!d || !bl || !t) return [!!d, !!bl, !!t]; return [esq(d, 'R$ 90,00'), esq(bl, 'R$'), esq(t, 'R$')]; })()")
print("   A receber (esq do valor: dado, subtotal, total): " + str(c))
print("   A receber colunas visiveis no celular (th, esq): " + str(js("Array.from(document.querySelectorAll('main thead th')).filter(th => th.getBoundingClientRect().width > 0).map(th => [th.innerText.trim(), Math.round(th.getBoundingClientRect().left)])")))
print("   A receber: celulas da linha do bloco (texto, esq, larg): " + str(js("(() => { const r = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.startsWith('CL Alfa')); return Array.from(r.children).map(c => [c.innerText.replace(/\\u00a0/g, ' ').trim(), Math.round(c.getBoundingClientRect().left), Math.round(c.getBoundingClientRect().width), c.colSpan]); })()")))
confere("390 px A receber: o subtotal e o Total geral caem na coluna do valor (esq iguais, +-4 px)", bool(c) and all(isinstance(x, int) for x in c) and abs(c[0] - c[1]) <= 4 and abs(c[0] - c[2]) <= 4, c)
for caminho_imp, rotulo in ((PAGAR, "A pagar"), (RECEBER + "?aba=fiado", "A receber")):
    ir_t(caminho_imp)
    esperar(lambda: tem("CL"), 30)
    papel = folha(href_imprimir())
    confere("390 px: a folha A4 de " + rotulo + " abre e tem Total geral", "Total geral" in papel, papel[:300])
cdp("Emulation.clearDeviceMetricsOverride")

# --- 8. Falha na leitura das contas (C26) e empresa sem conta ativa (C27) ----------------------------------------
passo("8. Leitura das contas falhando: o aviso nos dois paineis de receber; e a loja trocada depois")
AVISO_CONTAS = "Não foi possível carregar as contas. Feche este painel e abra de novo."
SEM_CONTA = "Esta empresa não tem conta bancária ativa."


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(chr(160), " ")


def derrubar_as_contas(rejeitar=False):
    """Intercepta no navegador a leitura das contas da loja Alfa: resposta 500, ou requisicao rejeitada (queda de
    rede). As outras lojas e o resto seguem normais. Vale ate a proxima navegacao."""
    falha = "Promise.reject(new TypeError('Failed to fetch'))" if rejeitar else "Promise.resolve(new Response(JSON.stringify({ error: { code: 'ERRO', message: 'falhou' } }), { status: 500 }))"
    js("(() => { window.__falhas_de_conta = 0; window.__fetch0 = window.__fetch0 || window.fetch.bind(window); window.fetch = (u, o) => { if (String(u).includes('bank-accounts?establishment_id=" + ALFA + "')) { window.__falhas_de_conta += 1; return " + falha + "; } return window.__fetch0(u, o); }; })()")


def falhas_de_conta():
    return js("window.__falhas_de_conta") or 0


def abrir_fiado():
    ir_t(RECEBER + "?aba=fiado&modo=cliente")
    esperar(lambda: tem("CL Cliente"), 30)
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if not painel_aberto():
            clicar("Receber")
        if esperar(painel_aberto, 6):
            time.sleep(1)
            return True
    return False


def abrir_por_titulo():
    ir_t(RECEBER + "?aba=fiado")
    esperar(lambda: tem("CL Cliente"), 30)
    fim_em = time.time() + 60
    while time.time() < fim_em:
        marcar_na_linha("R$ 90,00")
        if clicar("Receber os marcados (1)") and esperar(painel_aberto, 6):
            time.sleep(1)
            return True
        time.sleep(2)
    return False


PAINEIS = (("fiado", abrir_fiado, "Como o cliente pagou"), ("por titulo", abrir_por_titulo, "Como pagaram"))

entrar("dono")
for nome_do_painel, abrir, campo_do_meio in PAINEIS:
    confere(nome_do_painel + ": o painel abre", abrir(), texto_principal(300))
    derrubar_as_contas()
    if nome_do_painel == "fiado":
        confere(nome_do_painel + ": escolhe a loja CL Alfa", escolher("Loja que recebe", "CL Alfa") is True)
    confere(nome_do_painel + ": escolhe Transferencia ou deposito", escolher(campo_do_meio, "Transferência ou depósito") is True)
    confere(nome_do_painel + ": a leitura das contas foi interceptada", bool(esperar(lambda: falhas_de_conta() > 0, 20)), falhas_de_conta())
    confere_quando(nome_do_painel + ": o painel avisa '" + AVISO_CONTAS + "'", lambda: AVISO_CONTAS in painel(), 10, lambda: painel()[-600:])
    confere(nome_do_painel + ": troca para a loja CL Beta", escolher("Loja que recebe", "CL Beta") is True)
    confere_quando(nome_do_painel + ": lidas as contas da Beta, o campo Conta onde entrou aparece", lambda: "Conta onde entrou" in painel(), 30, lambda: painel()[-600:])
    confere(nome_do_painel + ": e o aviso da loja anterior some", AVISO_CONTAS not in painel(), painel()[-600:])

# Queda de rede (requisicao rejeitada, sem resposta HTTP): o mesmo aviso, nos dois paineis.
for nome_do_painel, abrir, campo_do_meio in PAINEIS:
    confere(nome_do_painel + ", sem rede: o painel abre", abrir(), texto_principal(300))
    derrubar_as_contas(rejeitar=True)
    if nome_do_painel == "fiado":
        confere(nome_do_painel + ", sem rede: escolhe a loja CL Alfa", escolher("Loja que recebe", "CL Alfa") is True)
    confere(nome_do_painel + ", sem rede: escolhe Transferencia ou deposito", escolher(campo_do_meio, "Transferência ou depósito") is True)
    confere(nome_do_painel + ", sem rede: a leitura das contas foi rejeitada", bool(esperar(lambda: falhas_de_conta() > 0, 20)), falhas_de_conta())
    confere_quando(nome_do_painel + ", sem rede: o painel avisa '" + AVISO_CONTAS + "'", lambda: AVISO_CONTAS in painel(), 10, lambda: painel()[-600:])

passo("9. Empresa sem conta bancaria ativa: a linha extra em transferencia diz por que (C27)")
BANCO = next((c["id"] for c in api("GET", "/api/v1/emporio/bank-accounts")["body"]["data"] if c["name"] == "CL Banco"), "")
# A conta e da rodada (tenant novo a cada cenario): arquivar aqui, no fim, nao deixa sobra para outro roteiro.
r = api("PATCH", "/api/v1/emporio/bank-accounts/" + BANCO, {"archived": True})
confere("arquiva a unica conta da empresa", r["status"] == 200, r)
confere("fiado: o painel abre", abrir_fiado(), texto_principal(300))
confere("escolhe a loja CL Alfa", escolher("Loja que recebe", "CL Alfa") is True)
confere("acrescenta outro meio", clicar("Acrescentar outro meio"))
time.sleep(1)
MEIO_2 = "document.querySelector('[role=dialog] button[aria-label=\\'Meio da linha 2\\']')"
abriu = _abrir_select(MEIO_2)
xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === 'Transferência ou depósito')")
confere("a linha 2 em Transferencia ou deposito", abriu == "ABERTO" and bool(xy), abriu)
if xy:
    click_at_xy(xy[0], xy[1])
LINHA_2 = "(() => { const s = " + MEIO_2 + "; return s ? s.parentElement.innerText : 'SEM LINHA'; })()"
confere_quando("a linha extra mostra '" + SEM_CONTA + "'", lambda: SEM_CONTA in (js(LINHA_2) or ""), 20, lambda: [js(LINHA_2), painel()[-500:]])
fim()
