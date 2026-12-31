# Validacao viva da conciliacao bancaria do Meu Emporio (Documento Mestre, Entrega 5, Task 5b; Review Focus do plano
# docs/superpowers/plans/2026-12-02-emporio-mestre-entrega-5-conciliacao.md) pela tela, com os OFX ficticios de
# scripts/fixtures/ofx/:
#
#   R5. OFX malformado recusa no campo do arquivo e nao importa metade; OFX de outra conta recusa no campo do arquivo
#   R1. (teste G) o mesmo OFX duas vezes recusa; o arquivo de continuacao importa so as novas (4 novas, 3 repetidas) e nada duplica
#   R2. o saldo do OFX diferente do saldo do Tibe aparece com a diferenca, e nada e criado nem ajustado
#   R3. valor diferente nunca e sugerido; dois candidatos iguais nao sao "Forte"; "Confirmar as fortes" com periodo
#       filtrado confirma so as visiveis; o par de uma linha so (Confirmar)
#   R4. desfazer o par de um movimento com carimbo MANUAL mantem o carimbo e a linha volta a Abertas; o carimbo do OFX sai
#   Ignorar com motivo e desfazer; os acentos de um OFX 1.x com CHARSET:NONE e bytes cp1252; dois lotes seguidos no extrato
#   sem a selecao do primeiro vazar para o segundo; filtro por origem; celular (390 px) na conciliacao e no extrato
#
# Os valores estao no cabecalho do cenario (Conc Banco: saldo do Tibe em 15/11 de R$ 1.615,14 contra R$ 3.820,25 do OFX).
#
# cenario: scripts/_cenario-emporio-conciliacao.ts
# sessao: owner owner@example.com
import os
import re
import subprocess

NBSP = chr(160)
PASTA_OFX = os.path.abspath(os.path.join("scripts", "fixtures", "ofx"))
DE = "2026-10-01"
ATE = "2026-11-30"


_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:240].replace("\n", " | ")) if detalhe != "" else "")


def pagina():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def tem(texto):
    return texto.lower() in pagina().lower()


def secao(titulo_h2):
    return (js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim().startsWith(" + repr(titulo_h2) + ")); const s = h && h.closest('section'); return s ? s.innerText : ''; })()") or "").replace(NBSP, " ")


def linha_com(texto):
    """O texto (numa linha) da primeira <tr> do main que contem `texto`, ou ''."""
    return (js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(texto) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\n/g, ' | ') : ''; })()") or "")


def linha_na_secao(titulo_h2, trecho):
    """Como linha_com, mas so nas <tr> da <section> cujo <h2> comeca com `titulo_h2`."""
    return (js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim().startsWith(" + repr(titulo_h2) + ")); const s = h && h.closest('section'); if (!s) return ''; const tr = Array.from(s.querySelectorAll('tbody tr')).find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(trecho) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\n/g, ' | ') : ''; })()") or "")


def clicar_na_linha(texto, rotulo, indice=0):
    """Clica no `indice`-esimo botao de texto `rotulo` dentro da <tr> que contem `texto`."""
    return bool(js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(texto) + ")); if (!tr) return false; const b = Array.from(tr.querySelectorAll('button')).filter(x => x.innerText.trim() === " + repr(rotulo) + ")[" + str(indice) + "]; if (!b) return false; b.click(); return true; })()"))


def botoes_na_linha(texto, rotulo):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(texto) + ")); return tr ? Array.from(tr.querySelectorAll('button')).filter(x => x.innerText.trim() === " + repr(rotulo) + ").length : -1; })()")


def botao_com_prefixo(prefixo):
    return js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim().startsWith(" + repr(prefixo) + ")); return b ? b.innerText.trim() : ''; })()") or ""


def clicar_prefixo(prefixo):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim().startsWith(" + repr(prefixo) + ")); if (!b || b.disabled) return false; b.click(); return true; })()"))


def clicar_link(rotulo):
    return bool(js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!a) return false; a.click(); return true; })()"))


def contas():
    d = (api("GET", "/api/v1/emporio/bank-accounts")["body"] or {}).get("data") or []
    d = d.get("items") if isinstance(d, dict) else d
    return {c["name"]: c["id"] for c in d}


def linhas_da_api(conta, status="aberta", de=None, ate=None):
    url = "/api/v1/emporio/bank-accounts/" + conta + "/statement-lines?status=" + status
    if de:
        url += "&de=" + de
    if ate:
        url += "&ate=" + ate
    return ((api("GET", url)["body"] or {}).get("data") or {}).get("lines") or []


def extrato_da_api(conta, origem=None):
    url = "/api/v1/emporio/finance/statement?kind=conta&id=" + conta + "&de=" + DE + "&ate=" + ATE + ("&origem_carimbo=" + origem if origem else "")
    return (api("GET", url)["body"] or {}).get("data") or {}


def movimento(conta, valor, direcao):
    return next((l for l in (extrato_da_api(conta).get("lines") or []) if l.get("kind") == "movimento" and abs(float(l.get("amount") or 0) - valor) < 0.005 and l.get("direction") == direcao), None)


def escolher_arquivo(nome_do_arquivo):
    """Poe o arquivo no <input type=file> do painel aberto, pelo CDP (o recurso do harness para upload)."""
    caminho = os.path.join(PASTA_OFX, nome_do_arquivo)
    if not os.path.exists(caminho):
        return "ARQUIVO NAO EXISTE: " + caminho
    raiz = cdp("DOM.getDocument", depth=0)["root"]["nodeId"]
    no = cdp("DOM.querySelector", nodeId=raiz, selector="[role=dialog] input[type=file]")["nodeId"]
    if not no:
        return "SEM INPUT"
    cdp("DOM.setFileInputFiles", files=[caminho], nodeId=no)
    time.sleep(0.8)
    return True


def importar(nome_do_arquivo):
    """Abre o painel, escolhe o arquivo e envia. Devolve o texto do painel apos a resposta (bloco verde ou recusa)."""
    if not painel_aberto():
        clicar("Importar extrato (OFX)")
        esperar(painel_aberto, 20)
    escolher_arquivo(nome_do_arquivo)
    enviar_painel()
    esperar(lambda: erro_do_campo("Arquivo do banco") or "importado." in painel(), 40)
    return painel()


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def abrir_conciliacao(conta, extra=""):
    ir("/emporio/caixa/conciliacao?conta=" + conta + extra)
    esperar(lambda: tem("Linhas do banco:"), 60)


# --- 0 ---------------------------------------------------------------------------------
passo("0. Entrar como dono e achar as contas do cenario")
entrar("owner")
ir("/emporio/caixa")
mapa = contas()
BANCO = mapa.get("Conc Banco")
LOTE = mapa.get("Conc Lote")
confere("as duas contas do cenario existem", bool(BANCO and LOTE), mapa)
antes_movs = len(extrato_da_api(BANCO).get("lines") or [])
confere("Conc Banco tem 11 movimentos antes de tudo", antes_movs == 11, antes_movs)

# --- 1 ---------------------------------------------------------------------------------
passo("1. (R5) OFX malformado recusa no campo do arquivo, sem importar metade")
abrir_conciliacao(BANCO)
confere("a tela abre com o titulo da conta", "Conc Banco" in titulo_da_tela(), titulo_da_tela())
confere("a conta ja tem o par de carimbo manual so em Casadas: nenhuma linha aberta", len(linhas_da_api(BANCO)) == 0, len(linhas_da_api(BANCO)))
importar("malformado.ofx")
erro = erro_do_campo("Arquivo do banco")
confere("o malformado recusa no campo Arquivo do banco, com mensagem", bool(erro), erro)
confere("a recusa nao e um codigo cru nem ingles", not re.search(r"Too small|invalid_|expected", erro or ""), erro)
confere("nada foi importado (as duas linhas boas do arquivo nao entraram)", len(linhas_da_api(BANCO)) == 0, len(linhas_da_api(BANCO)))

# --- 2 ---------------------------------------------------------------------------------
passo("2. Primeira importacao (bradesco-sgml): 8 linhas, saldo no painel; outra conta recusa; mesmo arquivo recusa (teste G)")
abrir_conciliacao(BANCO)
resumo = importar("bradesco-sgml.ofx")
confere("o painel mostra 8 linhas novas e 0 repetidas", "8 linhas novas" in resumo and "0 repetidas" in resumo, resumo)
confere("o painel mostra o saldo do banco R$ 3.820,25 em 15/11/2026", "3.820,25" in resumo and "15/11/2026" in resumo, resumo)
confere("em mes aberto o painel nao avisa saldo nao gravado", "não foi gravado" not in resumo, resumo)
confere("a API tem 8 linhas abertas", len(linhas_da_api(BANCO)) == 8, len(linhas_da_api(BANCO)))

abrir_conciliacao(BANCO)
importar("outra-conta.ofx")
erro = erro_do_campo("Arquivo do banco")
confere("OFX de outra conta recusa no campo do arquivo", bool(erro) and "conta" in erro.lower(), erro)
confere("a linha da outra conta nao entrou (ainda 8)", len(linhas_da_api(BANCO)) == 8, len(linhas_da_api(BANCO)))

abrir_conciliacao(BANCO)
importar("bradesco-sgml.ofx")
erro = erro_do_campo("Arquivo do banco")
confere("importar o mesmo arquivo de novo recusa no campo do arquivo", bool(erro), erro)
confere("nada duplicou (ainda 8)", len(linhas_da_api(BANCO)) == 8, len(linhas_da_api(BANCO)))

abrir_conciliacao(BANCO)
resumo = importar("bradesco-sgml-continuacao.ofx")
confere("o arquivo de continuacao importa 4 novas e informa 3 repetidas", "4 linhas novas" in resumo and "3 repetidas" in resumo, resumo)
confere("a API tem 12 linhas abertas (8 + 4, nada duplicou)", len(linhas_da_api(BANCO)) == 12, len(linhas_da_api(BANCO)))
abrir_conciliacao(BANCO)
imp = secao("Importações")
confere("a lista de importacoes mostra os dois arquivos com novas e repetidas", "bradesco-sgml.ofx" in imp and "8 novas, 0 repetidas" in imp and "4 novas, 3 repetidas" in imp, imp)

# --- 3 ---------------------------------------------------------------------------------
passo("3. (R2) O saldo do OFX difere do saldo do Tibe: a diferenca aparece e nada e ajustado")
saldo = secao("Saldo informado do banco")
l15 = linha_na_secao("Saldo informado", "15/11/2026")
confere("o historico tem o saldo de 15/11: banco R$ 3.820,25, Tibe R$ 1.615,14", "3.820,25" in l15 and "1.615,14" in l15, l15)
# Destacada: o elemento que carrega o numero tem fundo proprio (nao transparente) e o texto contrasta com ele.
fundo = js("(() => { const s = Array.from(document.querySelectorAll('main section')).find(x => x.innerText.includes('Saldo informado do banco')); const el = Array.from(s.querySelectorAll('tbody td *')).filter(e => e.children.length === 0 && e.innerText.includes('2.205,11'))[0]; if (!el) return null; const c = getComputedStyle(el); return [c.backgroundColor, c.color]; })()")
confere("a diferenca R$ 2.205,11 esta destacada (Badge com fundo proprio)", bool(fundo) and fundo[0] not in ("rgba(0, 0, 0, 0)", "transparent") and fundo[0] != fundo[1], fundo)
confere("a origem diz Extrato OFX", "Extrato OFX" in l15, l15)
l30 = linha_na_secao("Saldo informado", "30/11/2026")
confere("o saldo de 30/11 (continuacao): banco R$ 5.140,75, Tibe R$ 2.385,14", "5.140,75" in l30 and "2.385,14" in l30, l30)
depois_movs = len(extrato_da_api(BANCO).get("lines") or [])
confere("nada foi criado nem ajustado: ainda 11 movimentos no extrato", depois_movs == antes_movs, depois_movs)

# --- 3b --------------------------------------------------------------------------------
passo("3b. (Q683, D7) Extrato com saldo em mes fechado: as linhas entram, o saldo nao, e o painel diz por que")
FRASE_D7 = "O extrato entrou, mas o saldo de 15/10/2026 não foi gravado: o mês está fechado. Para gravá-lo, reabra o mês e informe o saldo."
ANTIGA = contas().get("Conc Antiga")
confere("a conta da empresa com outubro fechado existe", bool(ANTIGA), contas())
abrir_conciliacao(ANTIGA)
resumo = importar("mes-fechado.ofx")
confere("o painel mostra 2 linhas novas", "2 linhas novas" in resumo and "mes-fechado.ofx importado." in resumo, resumo)
confere("o painel mostra a frase inteira do saldo nao gravado (D7)", FRASE_D7 in resumo.replace("\n", " "), resumo)
confere("o resumo verde nao anuncia 'Saldo do banco em'", "importado." in resumo and "Saldo do banco em" not in resumo, resumo)
capture_screenshot(path="D:/ClaudeTemp/claude/s/495041603646/scratchpad/conciliacao-mes-fechado.png")
abrir_conciliacao(ANTIGA)
confere("os dois lancamentos do arquivo estao na lista", "640,00" in linha_com("PIX RECEBIDO MES FECHADO") and "130,25" in linha_com("TARIFA DO MES FECHADO"), [linha_com("PIX RECEBIDO MES FECHADO"), linha_com("TARIFA DO MES FECHADO")])
hist = secao("Saldo informado do banco")
confere("a tabela de saldos nao ganhou linha em 15/10/2026", "Saldo informado do banco" in hist and "15/10/2026" not in hist and "909,75" not in hist, hist)
imp = secao("Importações")
confere("a importacao esta na lista, sem o saldo de 909,75", "mes-fechado.ofx" in imp and "909,75" not in imp, imp)

# --- 4 ---------------------------------------------------------------------------------
passo("4. (R3) Sugestoes: valor diferente nunca sugerido, dois candidatos nao sao Forte, so as fortes entram no lote")
abrir_conciliacao(BANCO)
confere("o botao diz Confirmar as fortes (7)", botao_com_prefixo("Confirmar as fortes").startswith("Confirmar as fortes (7)"), botao_com_prefixo("Confirmar as fortes"))
l_energia = linha_com("ENERGIA")
confere("a linha de -75,00 nao sugere o movimento de 75,01", "Nada no Tibé com esse valor" in l_energia and "Forte" not in l_energia, l_energia)
l_aluguel = linha_com("ALUGUEL")
confere("a linha de -1.200,00 mostra dois candidatos, sem Forte", botoes_na_linha("ALUGUEL", "Confirmar") == 2 and "Forte" not in l_aluguel, l_aluguel)
l_ted = linha_com("TED RECEBIDA CLIENTE EXEMPLO A")
confere("a TED de 1.500,00 e Forte, com um Confirmar", "Forte" in l_ted and botoes_na_linha("TED RECEBIDA CLIENTE EXEMPLO A", "Confirmar") == 1, l_ted)
l_tarifa = linha_com("TARIFA PACOTE")
confere("a tarifa nao tem sugestao", "Nada no Tibé com esse valor" in l_tarifa, l_tarifa)

abrir_conciliacao(BANCO, "&de=2026-11-01&ate=2026-11-05")
confere("com o periodo 01/11 a 05/11 o botao diz (3)", esperar(lambda: botao_com_prefixo("Confirmar as fortes").startswith("Confirmar as fortes (3)"), 30), botao_com_prefixo("Confirmar as fortes"))
confere("o periodo esconde as linhas de fora (ENERGIA nao aparece)", linha_com("ENERGIA") == "", linha_com("ENERGIA"))
confere("clica Confirmar as fortes", clicar_prefixo("Confirmar as fortes"))
confere("a tela diz '3 pares confirmados' ou a lista relida perde as 3", esperar(lambda: len(linhas_da_api(BANCO)) == 9, 40), len(linhas_da_api(BANCO)))
casadas = linhas_da_api(BANCO, "casada")
confere("so 3 foram confirmadas (4 casadas contando a de carimbo manual do cenario)", len(casadas) == 4, [c["description"] for c in casadas])
confere("a linha de 2.310,75, fora do periodo, segue aberta", any(l["amount"] == 2310.75 for l in linhas_da_api(BANCO)), "")
ofx = extrato_da_api(BANCO, "ofx").get("lines") or []
confere("o extrato filtrado por origem ofx mostra 3 movimentos", len(ofx) == 3, len(ofx))

# --- 5 ---------------------------------------------------------------------------------
passo("5. (R4) Desfazer: o carimbo do OFX sai, o carimbo manual fica, e a linha volta a Abertas")
abrir_conciliacao(BANCO, "&situacao=casada")
confere("a aba Casadas mostra a linha do banco ao lado do par", esperar(lambda: "PIX RECEBIDO CONFERIDO A MAO" in pagina() and "TED RECEBIDA CLIENTE EXEMPLO A" in pagina(), 40), pagina()[:300])
mov80 = movimento(BANCO, 80, "entrada")
confere("antes: o movimento de R$ 80,00 tem carimbo manual", bool(mov80 and mov80.get("reconciled_at") and mov80.get("reconciled_source") == "manual"), mov80)
confere("Desfazer na linha do carimbo manual", clicar_na_linha("PIX RECEBIDO CONFERIDO A MAO", "Desfazer"))
confere("a linha sai de Casadas", esperar(lambda: "PIX RECEBIDO CONFERIDO A MAO" not in pagina(), 40), pagina()[:300])
mov80 = movimento(BANCO, 80, "entrada")
confere("o carimbo manual FICOU no movimento de R$ 80,00", bool(mov80 and mov80.get("reconciled_at") and mov80.get("reconciled_source") == "manual"), mov80)
confere("a linha voltou para Abertas na API", any(l["description"] == "PIX RECEBIDO CONFERIDO A MAO" for l in linhas_da_api(BANCO)), "")
mov1500 = movimento(BANCO, 1500, "entrada")
confere("antes: o movimento de R$ 1.500,00 tem carimbo do OFX", bool(mov1500 and mov1500.get("reconciled_source") == "ofx"), mov1500)
confere("Desfazer na linha da TED de 1.500,00 (carimbo do OFX)", clicar_na_linha("TED RECEBIDA CLIENTE EXEMPLO A", "Desfazer"))
confere("a linha sai de Casadas", esperar(lambda: "TED RECEBIDA CLIENTE EXEMPLO A" not in pagina(), 40), pagina()[:300])
mov1500 = movimento(BANCO, 1500, "entrada")
confere("o carimbo do OFX saiu do movimento de R$ 1.500,00", bool(mov1500 and not mov1500.get("reconciled_at")), mov1500)

abrir_conciliacao(BANCO)
confere("em Abertas a linha de R$ 80,00 volta, sem sugestao (o movimento segue carimbado)", "Nada no Tibé com esse valor" in linha_com("PIX RECEBIDO CONFERIDO A MAO"), linha_com("PIX RECEBIDO CONFERIDO A MAO"))
confere("e a TED de 1.500,00 volta com o candidato Forte de novo", "Forte" in linha_com("TED RECEBIDA CLIENTE EXEMPLO A"), linha_com("TED RECEBIDA CLIENTE EXEMPLO A"))

# --- 6 ---------------------------------------------------------------------------------
passo("6. Confirmar uma linha (dois candidatos), Ignorar com motivo, Desfazer o ignorar")
confere("Confirmar o primeiro candidato do aluguel", clicar_na_linha("ALUGUEL", "Confirmar", 0))
confere("a linha do aluguel sai de Abertas", esperar(lambda: linha_com("ALUGUEL") == "", 40), linha_com("ALUGUEL"))
sem_par = secao("No Tibé sem par no banco")
confere("o outro movimento de 1.200,00 (09/11) aparece em 'No Tibé sem par no banco'", "1.200,00" in sem_par and "09/11/2026" in sem_par, sem_par)

confere("Ignorar a tarifa", clicar_na_linha("TARIFA PACOTE", "Ignorar"))
esperar(painel_aberto, 20)
preencher("Motivo", "Tarifa que o Tibé não lança")
enviar_painel()
confere("a tarifa sai de Abertas", esperar(lambda: linha_com("TARIFA PACOTE") == "", 40), linha_com("TARIFA PACOTE"))
abrir_conciliacao(BANCO, "&situacao=ignorada")
ign = linha_com("TARIFA PACOTE")
confere("em Ignoradas aparece com o motivo, com acento", "Tarifa que o Tibé não lança" in ign, ign)
confere("Desfazer a ignorada", clicar_na_linha("TARIFA PACOTE", "Desfazer"))
confere("a tarifa volta para Abertas", esperar(lambda: any("TARIFA PACOTE" in (l["description"] or "") for l in linhas_da_api(BANCO)), 40), "")

# --- 7 ---------------------------------------------------------------------------------
passo("7. Acentos: OFX 1.x com CHARSET:NONE e bytes cp1252 mostra os acentos corretos")
abrir_conciliacao(LOTE)
resumo = importar("acentos-cp1252.ofx")
confere("o painel confirma a importacao de 1 linha", "1 linha nova" in resumo, resumo)
abrir_conciliacao(LOTE)
l_ac = linha_com("ACENTO") or linha_com("PAGAMENTO")
confere("a descricao tem os acentos certos (AÇÚCAR E CAFÉ NÃO ENTREGUE JOSÉ)", "PAGAMENTO AÇÚCAR E CAFÉ NÃO ENTREGUE JOSÉ" in l_ac, l_ac)
confere("sem caractere de substituicao nem interrogacao", "�" not in l_ac and "?" not in l_ac, l_ac)
api_desc = [l["description"] for l in linhas_da_api(LOTE)]
confere("a API guardou o texto certo", "PAGAMENTO AÇÚCAR E CAFÉ NÃO ENTREGUE JOSÉ" in api_desc, api_desc)

# --- 8 ---------------------------------------------------------------------------------
passo("8. Carimbo em lote no extrato: dois lotes seguidos, sem a selecao do primeiro vazar para o segundo")
URL_EXTRATO = "/emporio/financeiro/caixa?lugar=conta:" + LOTE + "&de=" + DE + "&ate=" + ATE
ir(URL_EXTRATO)
confere("o extrato abre com a barra de lote", esperar(lambda: tem("Marcar como conferidas") and tem("Não conferidas"), 60), pagina()[:300])
confere("o filtro diz 'Não conferidas' (e nao 'Só a conferir')", bool(clicar_link("Não conferidas")) and not tem("Só a conferir"), "")
ir(URL_EXTRATO)
ids = {v: (movimento(LOTE, v, "entrada") or {}).get("id") for v in (10, 20, 30, 40)}
confere("os 4 movimentos do cenario existem", all(ids.values()), ids)


def marcar_ids(lista, marcado=True):
    for i in lista:
        js("(() => { const c = document.querySelector('input[name=carimbo-lote][value=" + i + "]'); if (c && c.checked !== " + ("true" if marcado else "false") + ") c.click(); })()")
    time.sleep(0.6)


def marcadas_na_tela():
    return js("Array.from(document.querySelectorAll('input[name=carimbo-lote]:checked')).map(c => c.value)") or []


marcar_ids([ids[10], ids[20]])
confere("a barra conta 2 linhas marcadas", "2 linhas marcadas" in pagina(), pagina()[:400])
confere("Marcar como conferidas (lote 1)", clicar_prefixo("Marcar como conferidas"))
confere("o primeiro lote carimba 2 como manual", esperar(lambda: all((movimento(LOTE, v, "entrada") or {}).get("reconciled_source") == "manual" for v in (10, 20)), 40), [movimento(LOTE, v, "entrada") for v in (10, 20)])
confere("os outros 2 seguem sem carimbo", not any((movimento(LOTE, v, "entrada") or {}).get("reconciled_at") for v in (30, 40)), "")
confere("o aviso conta '2 linhas conferidas'", esperar(lambda: "2 linhas conferidas" in (js("document.body.innerText") or ""), 15), "")
confere("depois do lote 1 nenhuma caixinha segue marcada", esperar(lambda: marcadas_na_tela() == [], 15), marcadas_na_tela())
confere("a barra volta a 'Nenhuma linha marcada'", "Nenhuma linha marcada" in pagina(), pagina()[:400])

marcar_ids([ids[30], ids[40]])
confere("no segundo lote so as 2 novas estao marcadas", sorted(marcadas_na_tela()) == sorted([ids[30], ids[40]]), marcadas_na_tela())
confere("Marcar como conferidas (lote 2)", clicar_prefixo("Marcar como conferidas"))
confere("o segundo lote carimba as 2 (se a selecao do primeiro tivesse vazado, o servidor recusaria)", esperar(lambda: all((movimento(LOTE, v, "entrada") or {}).get("reconciled_source") == "manual" for v in (30, 40)), 40), [movimento(LOTE, v, "entrada") for v in (30, 40)])
confere("sem recusa na tela", not js("!!document.querySelector('main [role=alert]')"), "")
confere("o aviso conta '2 linhas conferidas' de novo", esperar(lambda: "2 linhas conferidas" in (js("document.body.innerText") or ""), 15), "")

ir(URL_EXTRATO + "&carimbo=manual")
confere("o filtro Conferido à mão mostra as 4 linhas", esperar(lambda: all(js("document.querySelector('input[name=carimbo-lote][value=" + i + "]') !== null") for i in ids.values()), 40), "")
ir(URL_EXTRATO + "&carimbo=sem")
confere("o filtro Não conferidas nao mostra nenhuma", esperar(lambda: tem("Nada neste período"), 40), pagina()[:300])
confere("o aviso do filtro diz que saldos e a conferir sao do extrato inteiro", tem("extrato inteiro"), pagina()[:500])
ir(URL_EXTRATO)
marcar_ids([ids[10]])
confere("Desfazer a conferência da marcada", clicar_prefixo("Desfazer a conferência das marcadas"))
confere("o carimbo da linha de 10 sai", esperar(lambda: not (movimento(LOTE, 10, "entrada") or {}).get("reconciled_at"), 40), movimento(LOTE, 10, "entrada"))
confere("o aviso diz '1 conferência desfeita'", esperar(lambda: "1 conferência desfeita" in (js("document.body.innerText") or ""), 15), "")

passo("8b. Filtro por origem na conta do OFX: Conferido pelo OFX")
ir("/emporio/financeiro/caixa?lugar=conta:" + BANCO + "&de=" + DE + "&ate=" + ATE + "&carimbo=ofx")
confere("so aparecem as linhas conferidas pelo OFX", esperar(lambda: tem("Conferido pelo OFX"), 40), pagina()[:300])
n_ofx = js("document.querySelectorAll('input[name=carimbo-lote]').length")
confere("o extrato filtrado mostra os 3 movimentos carimbados pelo OFX (320,50, 89,90 e o aluguel)", n_ofx == 3, n_ofx)

passo("8c. (divida 5.40) A palavra carimbo nao aparece na conciliacao nem no extrato com o lote")
for extra in ("", "&situacao=casada", "&situacao=ignorada"):
    abrir_conciliacao(BANCO, extra)
    txt_todo = js("document.querySelector('main').textContent") or ""
    confere("a conciliacao" + (extra or " (abertas)") + " nao diz carimbo", "carimb" not in txt_todo.lower(), [p for p in txt_todo.split(".") if "carimb" in p.lower()][:3])
ir(URL_EXTRATO)
esperar(lambda: tem("Marcar como conferidas"), 60)
txt_todo = js("document.querySelector('main').textContent") or ""
confere("o extrato com o lote e o filtro nao diz carimbo", "carimb" not in txt_todo.lower(), [p for p in txt_todo.split(".") if "carimb" in p.lower()][:3])

# --- 9 ---------------------------------------------------------------------------------
passo("9. Celular (390 px): conciliacao e extrato sem rolagem horizontal")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=3, mobile=True)
abrir_conciliacao(BANCO)
larg = js("document.documentElement.scrollWidth")
confere("a conciliacao (abertas) sem rolagem horizontal", larg is not None and larg <= 390, larg)
confere("o botao Confirmar das linhas tem alvo de toque de 36 px ou mais", (js("Math.min(...Array.from(document.querySelectorAll('main tbody button')).filter(b => b.innerText.trim() === 'Confirmar').map(b => b.getBoundingClientRect().height))") or 0) >= 36, js("Math.min(...Array.from(document.querySelectorAll('main tbody button')).filter(b => b.innerText.trim() === 'Confirmar').map(b => b.getBoundingClientRect().height))"))
abrir_conciliacao(BANCO, "&situacao=casada")
larg = js("document.documentElement.scrollWidth")
confere("Casadas sem rolagem horizontal", larg is not None and larg <= 390, larg)
ir(URL_EXTRATO)
esperar(lambda: tem("Marcar como conferidas"), 60)
larg = js("document.documentElement.scrollWidth")
confere("o extrato com o lote sem rolagem horizontal", larg is not None and larg <= 390, larg)
tam = js("Math.min(...Array.from(document.querySelectorAll('input[name=carimbo-lote]')).map(c => c.getBoundingClientRect().width))")
confere("a caixinha do lote tem 20 px no celular", tam is not None and tam >= 20, tam)
cdp("Emulation.clearDeviceMetricsOverride")

# O cenario cria a empresa "Conc Empresa" ATIVA na conta do owner; com duas empresas ativas, os cenarios dos outros
# roteiros recusam criar loja sem empresa ("Escolha a empresa."). O proprio cenario sabe apagar o que criou (--limpar).
passo("Fim. Limpa o cenario: a conta do owner volta a ter uma empresa so")
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-conciliacao.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario da conciliacao foi limpo (sem a Conc Empresa ativa)", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
