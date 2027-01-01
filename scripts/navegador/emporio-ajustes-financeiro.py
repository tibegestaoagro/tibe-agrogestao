# Validacao viva dos ajustes do financeiro do Meu Emporio, Onda 1 (decisoes C151 a C158 do plano
# docs/superpowers/plans/2026-12-07-emporio-ajustes-financeiro-onda-1.md), pela tela, como Dono de um grupo de duas empresas:
#
#   1. receber por titulo com titulos de DOIS clientes: a opcao Cheque fica desabilitada e a tela diz por que
#   2. receber por titulo com "Transferencia ou deposito" para uma conta SEM PIX ("Conta onde entrou"): o titulo quita e a
#      conta ganha o valor; a conta da outra empresa nao e oferecida
#   3. receber DOIS titulos do mesmo cliente com UM cheque so: nasce um cheque de R$ 250,00 e os dois titulos quitam
#   4. o filtro de Empresa no A pagar (so com mais de uma empresa) recorta a lista; e na aba Cheques do A receber
#   5. pagar uma conta com a data de amanha saindo da conta bancaria: "Agendado" em Pago no periodo e o nome vira link
#   6. o extrato na pagina nova /emporio/caixa/extrato, com "Descricao · Fornecedor" na linha e "Voltar ao Caixa"
#   7. os links antigos /emporio/caixa?lugar=... e ?lugares=a,b redirecionam para a pagina nova com o mesmo recorte
#   8. a busca "estorno" e "extrato" no Manual do Emporio
#   9. o hint do Subcentro na conta avulsa
#
# cenario: scripts/_cenario-emporio-ajustes-financeiro.ts
# sessao: grupo af-grupo@teste.local
# sessao: solo af-solo@teste.local
import datetime
import re

NBSP = chr(160)
RECEBER = "/emporio/financeiro/receber"
PAGAR = "/emporio/financeiro/pagar"
CAIXA = "/emporio/caixa"
MANUAL = "/manual/emporio"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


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


def linhas_da_tabela():
    return js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []


def linhas_com(trecho):
    return [l for l in linhas_da_tabela() if trecho in l]


def tem_botao_no_main(rotulo):
    return bool(js("Array.from(document.querySelectorAll('main button')).some(x => x.innerText.trim().startsWith(" + repr(rotulo) + "))"))


def abrir_botao(prefixo, segundos=60):
    """Abre o painel pelo botao do main cujo texto COMECA com `prefixo`, repetindo ate abrir (antes de hidratar o clique nao faz nada)."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => !x.disabled && x.innerText.trim().startsWith(" + repr(prefixo) + ")); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


def marcar_titulo(documento, cliente):
    """Marca a caixa cujo rotulo ("Marcar <descricao, documento> de <cliente>") traz o documento e o cliente."""
    return js("(() => { const i = Array.from(document.querySelectorAll('main input[type=checkbox]')).find(x => { const a = x.getAttribute('aria-label') || ''; return a.startsWith('Marcar ') && a.includes(" + repr(documento) + ") && a.endsWith(' de ' + " + repr(cliente) + "); }); if (!i) return 'SEM CAIXA'; if (!i.checked) i.click(); return i.checked; })()")


def esperar_titulos(trecho):
    return esperar(lambda: any(trecho in l for l in linhas_da_tabela()), 90)


def abrir_select_do_painel(rotulo):
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    return _abrir_select(gatilho)


def opcoes_abertas():
    """[(texto, desabilitada)] das opcoes do Select aberto."""
    return js("Array.from(document.querySelectorAll('[role=option]')).map(o => [o.innerText.replace(/\\u00a0/g, ' ').trim(), o.getAttribute('aria-disabled') === 'true' || o.hasAttribute('data-disabled')])") or []


def clicar_opcao_aberta(texto):
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim() === " + repr(texto) + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def valor_do_campo(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? (el.value !== undefined && el.tagName !== 'BUTTON' ? el.value : el.innerText) : null; })()")


def enviar_e_esperar_fechar():
    enviar_painel()
    return bool(esperar(lambda: not painel_aberto(), 60))


def alertas_do_painel():
    return js("Array.from(document.querySelectorAll('[role=dialog] [role=alert]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim())") or []


def hoje_em_brasilia():
    return js("new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())")


def dia_mais(n):
    return (datetime.date.fromisoformat(hoje_em_brasilia()) + datetime.timedelta(days=n)).isoformat()


def caminho_e_busca():
    return js("location.pathname + location.search")


def saldo_de(nome):
    ir(CAIXA)
    esperar(lambda: len(linhas_com(nome)) > 0, 60)
    return moeda((linhas_com(nome) or [""])[0].replace(nome, ""))


def href_do_extrato_de(nome):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(nome) + ")); const a = tr && Array.from(tr.querySelectorAll('a')).find(x => x.innerText.trim() === 'Ver extrato'); return a ? a.getAttribute('href') : null; })()")


def trocar_empresa(nome):
    r = escolher("Empresa", nome)
    time.sleep(2)
    esperar(lambda: "empresa=" in caminho_e_busca() or nome == "Todas as empresas", 30)
    time.sleep(3)
    return r


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. Cheque desabilitado com titulos de dois clientes ---------------------------------------------------
passo("1. Titulos de dois clientes: a opcao Cheque fica desabilitada")
entrar("grupo")
ir(RECEBER)
confere("o A receber abre", not eh_404() and "A receber" in titulo_da_tela(), texto_principal(120))
confere("a lista por titulo tem os titulos do cenario", bool(esperar_titulos("AF-U1")), texto_principal(200))
confere("marca AF-U1 (Um)", marcar_titulo("AF-U1", "AF Cliente Um") is True)
confere("marca AF-D1 (Dois)", marcar_titulo("AF-D1", "AF Cliente Dois") is True)
confere("abre o painel Receber os marcados", abrir_botao("Receber os marcados"), texto_principal(200))
txt = painel()
confere("a dica diz que cheque so vale com titulos do mesmo cliente", "Cheque só quando todos os títulos marcados são do mesmo cliente." in txt, txt[:500])
confere("abre a lista de Como pagaram", abrir_select_do_painel("Como pagaram") == "ABERTO")
ops = opcoes_abertas()
print("   opcoes:", ops)
cheque = [o for o in ops if o[0].startswith("Cheque")]
confere("existe a opcao Cheque e esta DESABILITADA (texto: so de um cliente)", len(cheque) == 1 and cheque[0][1] is True and "só de um cliente" in cheque[0][0], ops)
confere("a opcao Transferencia ou deposito existe e esta habilitada", any(o[0] == "Transferência ou depósito" and not o[1] for o in ops), ops)
clicar_opcao_aberta("Transferência ou depósito")

# --- 2. Transferencia para conta sem PIX -------------------------------------------------------------------
passo("2. Cliente Dois paga AF-D1 (R$ 80,00) por Transferencia ou deposito para a conta sem PIX")
saldo0 = saldo_de("AF Banco Matriz")
confere("o saldo inicial da AF Banco Matriz e R$ 5.000,00", saldo0 == 5000.0, saldo0)
ir(RECEBER)
esperar_titulos("AF-D1")
confere("marca AF-D1", marcar_titulo("AF-D1", "AF Cliente Dois") is True)
confere("abre o painel", abrir_botao("Receber os marcados"), texto_principal(200))
confere("escolhe Transferencia ou deposito", escolher("Como pagaram", "Transferência ou depósito") is True, painel()[:300])
confere("aparece o campo Conta onde entrou", bool(esperar(lambda: "Conta onde entrou" in painel(), 30)), painel()[:500])
confere("abre a lista da conta", abrir_select_do_painel("Conta onde entrou") == "ABERTO")
ops = opcoes_abertas()
print("   contas:", ops)
confere("a lista tem a AF Banco Matriz (SEM PIX) e NAO a da Filial", any(o[0] == "AF Banco Matriz" for o in ops) and not any("Filial" in o[0] for o in ops), ops)
clicar_opcao_aberta("AF Banco Matriz")
confere("a conta escolhida e a AF Banco Matriz", "AF Banco Matriz" in painel(), painel()[:500])
confere("o botao de enviar diz Receber R$ 80,00", "Receber R$ 80,00" in painel(), painel()[-200:])
confere("o recebimento fecha o painel", enviar_e_esperar_fechar(), alertas_do_painel())
esperar(lambda: not any("AF-D1" in l for l in linhas_da_tabela()), 60)
confere("o titulo AF-D1 saiu da lista (quitado)", not any("AF-D1" in l for l in linhas_da_tabela()), linhas_da_tabela())
saldo1 = saldo_de("AF Banco Matriz")
confere("a AF Banco Matriz ganhou R$ 80,00 (R$ 5.080,00)", saldo1 == 5080.0, saldo1)

# --- 3. Um cheque para dois titulos ------------------------------------------------------------------------
passo("3. Cliente Um paga AF-U1 e AF-U2 com UM cheque de R$ 250,00")
ir(RECEBER)
esperar_titulos("AF-U1")
confere("marca AF-U1", marcar_titulo("AF-U1", "AF Cliente Um") is True)
confere("marca AF-U2", marcar_titulo("AF-U2", "AF Cliente Um") is True)
confere("abre o painel", abrir_botao("Receber os marcados"), texto_principal(200))
confere("do mesmo cliente, a dica de cheque some", "Cheque só quando todos" not in painel(), painel()[:400])
confere("escolhe Cheque", escolher("Como pagaram", "Cheque (fica na carteira até compensar)") is True, painel()[:300])
confere("a tela diz 'Valor do cheque: R$ 250,00 ... Um cheque so'", "Valor do cheque: R$ 250,00" in painel() and "Um cheque só para todos os títulos" in painel(), painel()[:700])
preencher("Número do cheque", "9001")
preencher("Banco", "Banco AF")
confere("o botao de enviar diz Receber R$ 250,00", "Receber R$ 250,00" in painel(), painel()[-200:])
confere("o recebimento fecha o painel", enviar_e_esperar_fechar(), alertas_do_painel())
esperar(lambda: not any("AF-U1" in l or "AF-U2" in l for l in linhas_da_tabela()), 60)
confere("os dois titulos de Um saíram da lista (quitados)", not any("AF-U1" in l or "AF-U2" in l for l in linhas_da_tabela()), linhas_da_tabela())

passo("3b. Na aba Cheques existe UM cheque de R$ 250,00")
ir(RECEBER + "?aba=cheques")
esperar(lambda: len(linhas_com("9001")) > 0, 60)
cheques = linhas_com("9001")
print("   cheques:", cheques)
confere("ha exatamente uma linha de cheque 9001 e ela vale R$ 250,00", len(cheques) == 1 and "250,00" in cheques[0], cheques)
confere("nao nasceu cheque de R$ 100,00 nem de R$ 150,00 do Cliente Um", not any("AF Cliente Um" in l and ("R$ 100,00" in l or "R$ 150,00" in l) for l in linhas_da_tabela()), linhas_da_tabela())

# --- 4. Filtro de empresa -------------------------------------------------------------------------------------
passo("4. Filtro de Empresa: aparece com duas empresas, recorta o A pagar e a aba Cheques; some com uma so")
ir(PAGAR)
esperar(lambda: len(linhas_com("AF Aluguel")) > 0, 90)
confere("o A pagar mostra o filtro Empresa (duas empresas)", bool(js("!!document.getElementById('filtro-empresa')")), texto_principal(300))
confere("Todas as empresas: as duas contas a pagar aparecem", len(linhas_com("AF Aluguel")) == 1 and len(linhas_com("AF Energia Filial")) == 1, linhas_da_tabela())
trocar_empresa("AF Filial")
esperar(lambda: len(linhas_com("AF Energia Filial")) > 0, 60)
confere("AF Filial: so a Energia Filial", len(linhas_com("AF Energia Filial")) == 1 and len(linhas_com("AF Aluguel")) == 0, [caminho_e_busca(), linhas_da_tabela()])
trocar_empresa("AF Matriz")
esperar(lambda: len(linhas_com("AF Aluguel")) > 0, 60)
confere("AF Matriz: so o Aluguel", len(linhas_com("AF Aluguel")) == 1 and len(linhas_com("AF Energia Filial")) == 0, [caminho_e_busca(), linhas_da_tabela()])

ir(RECEBER + "?aba=cheques")
esperar(lambda: len(linhas_com("9001")) > 0, 60)
confere("a aba Cheques do A receber mostra o filtro Empresa", bool(js("!!document.getElementById('filtro-empresa')")), texto_principal(300))
trocar_empresa("AF Filial")
esperar(lambda: "empresa=" in caminho_e_busca(), 30)
time.sleep(3)
confere("AF Filial: o cheque da Matriz sai da aba Cheques e a aba continua", len(linhas_com("9001")) == 0 and "aba=cheques" in caminho_e_busca(), [caminho_e_busca(), linhas_da_tabela()])
trocar_empresa("AF Matriz")
esperar(lambda: len(linhas_com("9001")) > 0, 60)
confere("AF Matriz: o cheque volta", len(linhas_com("9001")) == 1, [caminho_e_busca(), linhas_da_tabela()])

entrar("solo")
ir(PAGAR)
confere("a conta de uma empresa so abre o A pagar", not eh_404() and bool(titulo_da_tela()), texto_principal(150))
confere("com uma empresa so, o filtro Empresa NAO aparece no A pagar", not js("!!document.getElementById('filtro-empresa')"), texto_principal(300))
ir(RECEBER)
confere("com uma empresa so, o filtro Empresa NAO aparece no A receber", not eh_404() and not js("!!document.getElementById('filtro-empresa')"), texto_principal(300))

# --- 5. Pagar com data de amanha ---------------------------------------------------------------------------
passo("5. Pagar o Aluguel (R$ 200,00) com a data de amanha, saindo da conta bancaria")
entrar("grupo")
amanha = dia_mais(1)
ir(PAGAR)
esperar(lambda: len(linhas_com("AF Aluguel")) > 0, 90)
confere("marca AF Aluguel", js("(() => { const i = document.querySelector('main input[type=checkbox][aria-label=\"Marcar AF Aluguel\"]'); if (!i) return 'SEM'; if (!i.checked) i.click(); return i.checked; })()") is True)
confere("abre Pagar selecionadas", abrir_botao("Pagar selecionadas"), texto_principal(200))
confere("abre a lista De onde sai o dinheiro", abrir_select_do_painel("De onde sai o dinheiro") == "ABERTO", painel()[:300])
ops = opcoes_abertas()
print("   origens:", ops)
origem = next((o[0] for o in ops if o[0].startswith("Conta: AF Banco Matriz")), None)
confere("a AF Banco Matriz e uma origem", origem is not None, ops)
clicar_opcao_aberta(origem)
confere("a data do pagamento aceita ate 31 dias a frente (max)", js("(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Data do pagamento'); return document.getElementById(l.htmlFor).max; })()") == dia_mais(31), valor_do_campo("Data do pagamento"))
preencher("Data do pagamento", amanha)
time.sleep(1)
confere("o pagamento fecha o painel", enviar_e_esperar_fechar(), alertas_do_painel() or painel()[-300:])
ir(PAGAR + "?ver=pago&de=" + dia_mais(-1) + "&ate=" + dia_mais(3))
esperar(lambda: len(linhas_com("AF Aluguel")) > 0, 90)
pagas = linhas_com("AF Aluguel")
print("   pagas:", pagas)
confere("Pago no periodo tem a linha do Aluguel de R$ 200,00", len(pagas) == 1 and "200,00" in pagas[0], pagas)
confere("a linha leva o selo Agendado", len(pagas) == 1 and "Agendado" in pagas[0], pagas)
href = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('AF Aluguel')); const a = tr && Array.from(tr.querySelectorAll('a')).find(x => x.innerText.trim() === 'AF Aluguel'); return a ? a.getAttribute('href') : null; })()")
confere("o nome da conta e link para o detalhe do lancamento", bool(href) and href.startswith("/emporio/financeiro/lancamentos/"), href)
ir(href)
confere("o link abre o detalhe do lancamento (nao e 404)", not eh_404() and "lancamentos/" in caminho_e_busca(), texto_principal(200))
confere("o detalhe tem o botao Estornar", tem_botao_no_main("Estornar"), texto_principal(400))

# --- 6. Extrato em pagina propria --------------------------------------------------------------------------
passo("6. O Ver extrato do Caixa abre a pagina nova, com o fornecedor na linha")
saldo2 = saldo_de("AF Banco Matriz")
href_extrato = href_do_extrato_de("AF Banco Matriz")
print("   href do Ver extrato:", href_extrato)
confere("o Ver extrato da AF Banco Matriz aponta para /emporio/caixa/extrato", bool(href_extrato) and href_extrato.startswith("/emporio/caixa/extrato?") and "lugar=conta" in href_extrato, href_extrato)
conta_id = re.search(r"lugar=conta(?::|%3A)([^&]+)", href_extrato or "")
conta_id = conta_id.group(1) if conta_id else ""
ir(href_extrato + "&de=" + dia_mais(-1) + "&ate=" + dia_mais(3))
esperar(lambda: "Extrato" in titulo_da_tela(), 60)
esperar(lambda: "Conta paga" in texto_do_main(), 60)
txt = texto_do_main()
confere("a pagina e a nova (/emporio/caixa/extrato) com o titulo Extrato: AF Banco Matriz", js("location.pathname") == "/emporio/caixa/extrato" and "AF Banco Matriz" in titulo_da_tela(), [js("location.pathname"), titulo_da_tela()])
confere("tem o botao Voltar ao Caixa apontando para /emporio/caixa", bool(js("Array.from(document.querySelectorAll('main a')).some(a => a.innerText.trim() === 'Voltar ao Caixa' && a.getAttribute('href').startsWith('/emporio/caixa'))")), txt[:300])
confere("a linha do pagamento diz 'Conta paga · AF Fornecedor Aluguel'", "Conta paga · AF Fornecedor Aluguel" in txt, txt[:900])
confere("a linha do recebimento por transferencia diz '... · AF Cliente Dois'", "· AF Cliente Dois" in txt, txt[:900])
confere("o extrato de uma pagina so mostra esse lugar (nao a lista de saldos do Caixa)", "Saldo de cada lugar" not in txt, txt[:200])

# C25: o "Voltar ao Caixa" leva a loja e o período com que o extrato foi aberto.
from urllib.parse import parse_qs, urlsplit
loja_id = api("GET", "/api/v1/emporio/establishments")["body"]["data"][0]["id"]
de_v, ate_v = dia_mais(-4), dia_mais(1)
ir("/emporio/caixa/extrato?lugar=conta:" + conta_id + "&loja=" + loja_id + "&de=" + de_v + "&ate=" + ate_v)
VOLTAR = "(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Voltar ao Caixa'); return a ? a.getAttribute('href') : ''; })()"
esperar(lambda: js(VOLTAR), 60)
volta = urlsplit(js(VOLTAR) or "")
quer = {"aba": ["contas"], "loja": [loja_id], "de": [de_v], "ate": [ate_v]}
confere("'Voltar ao Caixa' volta na aba Contas e leva loja, de e ate (Q697)", volta.path == "/emporio/caixa" and parse_qs(volta.query) == quer, [volta.geturl(), quer])
# --- 7. Links antigos ---------------------------------------------------------------------------------------
passo("7. Os links antigos do extrato redirecionam para a pagina nova, com o mesmo recorte")
de, ate = dia_mais(-2), dia_mais(2)
ir(CAIXA + "?lugar=conta:" + conta_id + "&de=" + de + "&ate=" + ate)
esperar(lambda: js("location.pathname") == "/emporio/caixa/extrato", 30)
url = caminho_e_busca()
print("   depois do redirect:", url)
confere("?lugar= vai para /emporio/caixa/extrato com lugar, de e ate iguais", js("location.pathname") == "/emporio/caixa/extrato" and ("lugar=conta:" + conta_id) in url.replace("%3A", ":") and ("de=" + de) in url and ("ate=" + ate) in url, url)
confere("e a pagina mostra o extrato daquela conta", "AF Banco Matriz" in titulo_da_tela(), titulo_da_tela())
filial_href = None
ir(CAIXA)
esperar(lambda: len(linhas_com("AF Banco Filial")) > 0, 60)
filial_href = href_do_extrato_de("AF Banco Filial")
filial_id = re.search(r"lugar=conta(?::|%3A)([^&]+)", filial_href or "")
filial_id = filial_id.group(1) if filial_id else ""
ir(CAIXA + "?lugares=conta:" + conta_id + ",conta:" + filial_id + "&de=" + de + "&ate=" + ate)
esperar(lambda: js("location.pathname") == "/emporio/caixa/extrato", 30)
esperar(lambda: "2 lugares" in titulo_da_tela(), 30)
url = caminho_e_busca()
print("   depois do redirect (lugares):", url)
confere("?lugares=a,b vai para /emporio/caixa/extrato com os dois lugares e o periodo", js("location.pathname") == "/emporio/caixa/extrato" and "lugares=" in url and conta_id in url and filial_id in url and ("de=" + de) in url and ("ate=" + ate) in url, url)
confere("e a pagina abre o extrato dos 2 lugares juntos", "Extrato de 2 lugares" in titulo_da_tela(), titulo_da_tela())

# --- 8. Busca do Manual --------------------------------------------------------------------------------------
passo("8. A busca do Manual acha 'estorno' e 'extrato'")
ir(MANUAL)


def links_do_manual():
    return js("Array.from(document.querySelectorAll('main section ul.grid li a')).map(a => a.getAttribute('href'))") or []


def buscar_no_manual(termo, total):
    """Digita `termo` na busca e repete ate a lista mudar do total (antes de hidratar a digitacao nao faz nada)."""
    fim_em = time.time() + 40
    achadas = links_do_manual()
    while time.time() < fim_em:
        js("(() => { const el = document.querySelector('input[aria-label=\"Buscar no capítulo pelo título\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(termo) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
        time.sleep(1.5)
        achadas = links_do_manual()
        if len(achadas) != total:
            break
    return achadas


esperar(lambda: js("!!document.querySelector('input[aria-label=\"Buscar no capítulo pelo título\"]')"), 60)
time.sleep(3)
TODAS_AS_PARTES = links_do_manual()
confere("sem busca, o Manual lista varias partes (a base de comparacao)", len(TODAS_AS_PARTES) > 10, len(TODAS_AS_PARTES))
achadas = buscar_no_manual("estorno", len(TODAS_AS_PARTES))
print("   estorno:", achadas)
confere("'estorno' filtra a lista (menos que o total) e acha o A pagar e o Fiado", 0 < len(achadas) < len(TODAS_AS_PARTES) and any(h.endswith("/a-pagar") for h in achadas) and any(h.endswith("/fiado") for h in achadas), achadas)
achadas = buscar_no_manual("extrato", len(TODAS_AS_PARTES))
print("   extrato:", achadas)
confere("'extrato' filtra a lista e acha o Caixa", 0 < len(achadas) < len(TODAS_AS_PARTES) and any(h.endswith("/caixa") for h in achadas), achadas)
achadas = buscar_no_manual("zzzxxx", len(TODAS_AS_PARTES))
confere("uma palavra que nao existe nao acha nada (a busca nao casa tudo)", len(achadas) == 0, achadas)

# --- 9. Hint do Subcentro --------------------------------------------------------------------------------------
passo("9. A conta avulsa explica o Subcentro")
ir(PAGAR)
confere("abre o painel Adicionar conta", abrir_botao("Adicionar conta"), texto_principal(200))
confere("o campo Subcentro traz a explicacao do DRE", "Diz em que linha do resultado (DRE) este valor cai. Os subcentros ficam em Centros de custo." in painel(), painel()[:800])
