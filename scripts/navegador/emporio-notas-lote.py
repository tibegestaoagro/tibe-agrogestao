# Validacao viva do envio de VARIOS XMLs de uma vez em Notas recebidas, pelas telas, com os XML INVENTADOS que o
# cenario escreve em <tmp>/tibe-nlote/ (assinados por certificados de teste; nenhuma nota real):
#
#   1. um arquivo so: vai para o detalhe da nota, como sempre (guarda o id)
#   2. 101 arquivos: a recusa fica embaixo do campo, com o foco nele, e nenhum POST sai
#   3. lote de 10 em ordem fixa: importadas, repetida (copia), arquivo que ja estava no Tibe, outro CNPJ, duas nao
#      oficiais, uma nao oficial alterada e um PDF; resumo, ids, contagem de POST (9, nao 10), painel parado na lista
#   4. aceite das duas nao oficiais: botao com o numero, confirmacao com os nomes, selo na lista, faixa no detalhe
#   4b. parar no meio do aceite em lote: "Aceite parado." com o numero que falta (C06)
#   5. parar no meio: fetch atrasado, Escape nao fecha, aviso de nao fechar, Parar deixa o resto como nao enviada
#   6. sessao expirada no meio: o lote para e diz por que
#   7. limite de 30 em 10 minutos: 429 no 2o e no 3o POST, a fila espera (60 s encurtados para 300 ms) e segue
#   8. dois arquivos que nao sao XML: o fim do lote e anunciado (C07)
#   9. um arquivo so com 401: o rodape diz que a sessao expirou (C07)
#  10. 429 sem o corpo do Tibe: a linha espera na fila, nao vira recusada, e Parar interrompe (Q665)
#  11. o XML original troca a copia sem assinatura (Q688): pendente, original que nao bate, lancada, descartada,
#      nao oficial aceita, lote, Historico e o link do Manual
#
# cenario: scripts/_cenario-emporio-notas-lote.ts
# sessao: fin nl-fin@teste.local
# sessao: fin2 nl-fin2@teste.local
import json
import os
import re
import tempfile

NBSP = chr(160)
PASTA = os.path.join(tempfile.gettempdir(), "tibe-nlote")
FRASE_ASSINATURA = "A assinatura da nota não confere: o arquivo foi alterado depois de emitido."
TITULO_ACEITE = "Aceitar as notas com assinatura não oficial?"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:700].replace("\n", " | ")) if detalhe != "" else "")


def pagina():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def tem(texto):
    return texto.lower() in pagina().lower()


def caminho():
    return js("location.pathname + location.search") or ""


def id_da_nota():
    m = re.search(r"/emporio/compras/notas/([a-z0-9]{10,})", js("location.pathname") or "")
    return m.group(1) if m else ""


def foco_no_campo(rotulo):
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return !!l && document.activeElement === document.getElementById(l.htmlFor); })()"))


def escolher_arquivos(subpasta, nomes):
    """Poe a lista de arquivos no input do painel, na ordem dada (como o seletor do sistema faria)."""
    caminhos = [os.path.join(PASTA, subpasta, n) for n in nomes]
    faltando = [c for c in caminhos if not os.path.exists(c)]
    if faltando:
        return "ARQUIVO NAO EXISTE: " + faltando[0]
    raiz = cdp("DOM.getDocument", depth=0)["root"]["nodeId"]
    no = cdp("DOM.querySelector", nodeId=raiz, selector="[role=dialog] input[type=file]")["nodeId"]
    if not no:
        return "SEM INPUT"
    cdp("DOM.setFileInputFiles", files=caminhos, nodeId=no)
    time.sleep(0.8)
    return True


def abrir_painel_importar():
    if not painel_aberto():
        clicar("Importar XML")
        esperar(painel_aberto, 20)
    return painel_aberto()


def fechar_painel():
    js("(() => { const b = Array.from(document.querySelectorAll('[role=dialog] button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    esperar(lambda: not painel_aberto(), 10)


def instalar_contador(atraso=0):
    """Envolve o fetch: guarda o file_name de cada POST de nota e, se pedido, atrasa a ida."""
    js("(() => { if (!window.__f0) { window.__f0 = window.fetch; } window.__posts = []; window.__atraso = " + str(atraso) + "; window.fetch = (u, o) => { if (String(u).includes('received-invoices') && o && o.method === 'POST') { try { window.__posts.push(JSON.parse(o.body).file_name); } catch (e) { window.__posts.push('?'); } const a = window.__atraso; return a ? new Promise(r => setTimeout(r, a)).then(() => window.__f0(u, o)) : window.__f0(u, o); } return window.__f0(u, o); }; })()")


def posts():
    return js("window.__posts || []") or []


def linhas():
    bruto = js("JSON.stringify(Array.from(document.querySelectorAll('[role=dialog] ul[data-lote=resultado] > li')).map(li => { const a = li.querySelector('a'); return { nome: li.querySelector('span').innerText.trim(), sit: li.getAttribute('data-situacao'), texto: li.innerText.replace(/\\u00a0/g, ' '), href: a ? a.getAttribute('href') : '' }; }))")
    return {l["nome"]: l for l in json.loads(bruto or "[]")}


def resumo():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); if (!d) return ''; const p = Array.from(d.querySelectorAll('p')).map(x => x.innerText.trim()).find(t => /^[0-9]+ /.test(t)); return p || ''; })()") or "").replace(NBSP, " ")


def ocupado():
    return bool(js("Array.from(document.querySelectorAll('[role=dialog] button')).some(b => b.innerText.trim() === 'Parar')"))


def andamento():
    return (js("(() => { const p = document.querySelector('[role=dialog] p[aria-live=polite]'); return p ? p.innerText.trim() : ''; })()") or "")


def texto_do_painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def confirmacao():
    return (js("(() => { const d = Array.from(document.querySelectorAll('[role=dialog]')).find(x => x.innerText.includes(" + repr(TITULO_ACEITE) + ")); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def botao_do_painel(rotulo):
    """Botao do painel do import (o dialogo que NAO e a confirmacao do aceite)."""
    return bool(js("Array.from(document.querySelectorAll('[role=dialog]')).filter(d => !d.innerText.includes(" + repr(TITULO_ACEITE) + ")).some(d => Array.from(d.querySelectorAll('button')).some(b => b.innerText.trim() === " + repr(rotulo) + "))"))


def clicar_no_painel(rotulo):
    return bool(js("(() => { for (const d of Array.from(document.querySelectorAll('[role=dialog]')).filter(x => !x.innerText.includes(" + repr(TITULO_ACEITE) + "))) { const b = Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (b) { b.click(); return true; } } return false; })()"))


def clicar_na_confirmacao(rotulo):
    return bool(js("(() => { const d = Array.from(document.querySelectorAll('[role=dialog]')).find(x => x.innerText.includes(" + repr(TITULO_ACEITE) + ")); if (!d) return false; const b = Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def escape_rapido():
    cdp("Input.dispatchKeyEvent", type="rawKeyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)


def linhas_da_lista():
    return (js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\n/g, ' | '))") or [])


def linha_da_lista(numero):
    for l in linhas_da_lista():
        if numero in l:
            return l
    return ""


# --- 0 ---------------------------------------------------------------------------------
passo("0. Entrar como Financeiro")
entrar("fin")

# --- 1 ---------------------------------------------------------------------------------
passo("1. Um arquivo so: vai para o detalhe da nota, como sempre")
ir("/emporio/compras/notas")
instalar_contador()
confere("o painel Importar XML abre", abrir_painel_importar(), "")
confere("o campo aceita varios arquivos (multiple)", bool(js("document.querySelector('[role=dialog] input[type=file]').multiple")), "")
confere("o campo continua com o rotulo Arquivo XML da nota", "Arquivo XML da nota" in texto_do_painel(), texto_do_painel()[:200])
confere("escolhe nota-sozinha.xml", escolher_arquivos("lote", ["nota-sozinha.xml"]) is True, "")
enviar_painel()
confere("vai para o detalhe da nota", bool(esperar(lambda: id_da_nota(), 120)), caminho())
ID_SOZINHA = id_da_nota()
confere("o detalhe e a NF 6000", bool(esperar(lambda: "6000" in pagina() and "Pendente" in pagina(), 60)), pagina()[:200])
confere("um arquivo so: um POST", posts() == ["nota-sozinha.xml"], posts())

# --- 2 ---------------------------------------------------------------------------------
passo("2. 101 arquivos: a recusa fica embaixo do campo, sem enviar nada")
ir("/emporio/compras/notas")
instalar_contador()
abrir_painel_importar()
nomes_muitos = ["x-%03d.xml" % i for i in range(1, 102)]
confere("escolhe os 101 arquivos", escolher_arquivos("muitos", nomes_muitos) is True, "")
enviar_painel()
esperar(lambda: erro_do_campo("Arquivo XML da nota"), 20)
erro = erro_do_campo("Arquivo XML da nota")
confere("a recusa embaixo do campo diz o limite e quantos foram", erro == "Escolha até 100 arquivos por vez. Você escolheu 101.", erro)
confere("o foco foi para o campo do arquivo", bool(esperar(lambda: foco_no_campo("Arquivo XML da nota"), 10)), js("document.activeElement && (document.activeElement.id + '|' + document.activeElement.tagName)"))
confere("nenhum POST saiu", posts() == [], posts())
confere("nenhuma lista de resultado foi desenhada", linhas() == {}, "")

# --- 3 ---------------------------------------------------------------------------------
passo("3. O lote de 10, em ordem: importadas, repetidas, outro CNPJ, nao oficiais, alterada e PDF")
ORDEM_LOTE = ["nota-1.xml", "nota-2.xml", "nota-3.xml", "nota-1-copia.xml", "nota-sozinha.xml", "nota-outro-cnpj.xml", "nao-oficial-1.xml", "nao-oficial-2.xml", "nao-oficial-alterada.xml", "danfe.pdf"]
instalar_contador()
confere("escolhe os 10 arquivos nesta ordem", escolher_arquivos("lote", ORDEM_LOTE) is True, "")
confere("trocar a escolha apagou a recusa antiga", erro_do_campo("Arquivo XML da nota") == "", erro_do_campo("Arquivo XML da nota"))
enviar_painel()
confere("o lote termina com o resumo na tela", bool(esperar(lambda: (not ocupado()) and resumo() != "", 240)), texto_do_painel()[:400])
L = linhas()
confere("o resumo e 3 importadas, 2 ja estavam no Tibe, 2 com assinatura nao oficial, 3 recusadas", resumo() == "3 importadas, 2 já estavam no Tibé, 2 com assinatura não oficial, 3 recusadas", resumo())
confere("a lista tem uma linha por arquivo, na ordem escolhida", list(L.keys()) == ORDEM_LOTE, list(L.keys()))
confere("nota-1, nota-2 e nota-3 importadas, cada uma com o link", all(L.get(n, {}).get("sit") == "importada" and L[n]["href"].startswith("/emporio/compras/notas/") for n in ["nota-1.xml", "nota-2.xml", "nota-3.xml"]), [(n, L.get(n, {}).get("sit"), L.get(n, {}).get("href")) for n in ORDEM_LOTE[:3]])
confere("nota-1-copia e repetida e aponta para o mesmo id da nota-1", L.get("nota-1-copia.xml", {}).get("sit") == "repetida" and L["nota-1-copia.xml"]["href"] == L["nota-1.xml"]["href"] != "", [L.get("nota-1-copia.xml"), L.get("nota-1.xml", {}).get("href")])
confere("nota-sozinha e repetida e aponta para a nota do passo 1", L.get("nota-sozinha.xml", {}).get("sit") == "repetida" and L["nota-sozinha.xml"]["href"] == "/emporio/compras/notas/" + ID_SOZINHA, [L.get("nota-sozinha.xml"), ID_SOZINHA])
confere("a repetida mostra a etiqueta Ja estava no Tibe e o link Abrir a nota", "Já estava no Tibé" in L["nota-1-copia.xml"]["texto"] and "Abrir a nota" in L["nota-1-copia.xml"]["texto"], L["nota-1-copia.xml"]["texto"])
confere("nota-outro-cnpj esta recusada, citando o CNPJ", L.get("nota-outro-cnpj.xml", {}).get("sit") == "recusada" and "não é de nenhuma empresa desta conta" in L["nota-outro-cnpj.xml"]["texto"], L.get("nota-outro-cnpj.xml"))
confere("o aviso das empresas da conta aparece UMA vez no painel, com a empresa e para onde corrigir", texto_do_painel().count("Estas são as empresas desta conta:") == 1 and "NL Empresa (" in texto_do_painel() and "Configurações > Empresas" in texto_do_painel(), texto_do_painel()[:600])
confere("as duas nao oficiais esperam o aceite", L.get("nao-oficial-1.xml", {}).get("sit") == "nao_oficial" and L.get("nao-oficial-2.xml", {}).get("sit") == "nao_oficial", [L.get("nao-oficial-1.xml", {}).get("sit"), L.get("nao-oficial-2.xml", {}).get("sit")])
sombra_da_linha = js("(() => { const li = Array.from(document.querySelectorAll('[role=dialog] ul[data-lote=resultado] > li')).find(x => x.querySelector('span').innerText.trim() === 'nao-oficial-1.xml'); const e = li && Array.from(li.querySelectorAll('span')).find(x => x.innerText.trim() === 'Assinatura não oficial'); return e ? getComputedStyle(e).boxShadow : 'SEM SELO'; })()")
confere("C04: na linha do lote, o selo Assinatura nao oficial tem contorno de 1 px", "0px 0px 0px 1px inset" in (sombra_da_linha or ""), sombra_da_linha)
confere("nao-oficial-alterada esta recusada com a frase da assinatura alterada", L.get("nao-oficial-alterada.xml", {}).get("sit") == "recusada" and FRASE_ASSINATURA in L["nao-oficial-alterada.xml"]["texto"], L.get("nao-oficial-alterada.xml"))
confere("danfe.pdf diz Nao e um arquivo .xml.", L.get("danfe.pdf", {}).get("sit") == "recusada" and "Não é um arquivo .xml." in L["danfe.pdf"]["texto"], L.get("danfe.pdf"))
P = posts()
confere("9 POST saíram, nao 10 (o PDF nao foi enviado)", len(P) == 9 and "danfe.pdf" not in P, P)
confere("os POST sairam na ordem escolhida (um por vez)", P == [n for n in ORDEM_LOTE if n != "danfe.pdf"], P)
confere("o painel nao navegou: segue na lista e aberto", caminho().startswith("/emporio/compras/notas") and id_da_nota() == "" and painel_aberto(), caminho())
confere("o campo do arquivo voltou a vazio", js("document.querySelector('[role=dialog] input[type=file]').files.length") == 0, "")
confere("o fim do lote e anunciado so para leitor de tela", "Importação terminada: " + resumo() in (js("(() => { const p = document.querySelector('[role=dialog] p[aria-live=polite]'); return p ? p.textContent : ''; })()") or ""), andamento())
# Um clique por reflexo em Importar, sem arquivo escolhido, nao apaga o resultado.
enviar_painel()
esperar(lambda: erro_do_campo("Arquivo XML da nota"), 20)
confere("Importar sem arquivo recusa embaixo do campo", erro_do_campo("Arquivo XML da nota") == "Escolha o arquivo XML da nota.", erro_do_campo("Arquivo XML da nota"))
confere("a lista do lote continua la, com as 10 linhas", len(linhas()) == 10 and resumo() != "", list(linhas().keys()))
# O painel continua aberto (a lista de resultado so existe com ele): a tabela de tras ja recebeu o refresh.
for numero in ("6001", "6002", "6003", "6000"):
    confere("a lista atras do painel tem a NF " + numero, linha_da_lista(numero) != "", linhas_da_lista())
confere("a lista nao tem a NF 6004 (outro CNPJ)", linha_da_lista("6004") == "", linhas_da_lista())
confere("a lista nao tem as nao oficiais ainda (6101, 6102)", linha_da_lista("6101") == "" and linha_da_lista("6102") == "", linhas_da_lista())

# --- 4 ---------------------------------------------------------------------------------
passo("4. Aceitar as 2 nao oficiais: botao com o numero, confirmacao com os nomes, selo e faixa")
confere("o botao diz Aceitar as 2 nao oficiais", botao_do_painel("Aceitar as 2 não oficiais"), texto_do_painel()[:500])
posts_antes = len(posts())
confere("clicar no botao abre a confirmacao", bool(clicar_no_painel("Aceitar as 2 não oficiais")) and bool(esperar(lambda: confirmacao() != "", 10)), "")
c = confirmacao()
confere("a confirmacao lista nao-oficial-1.xml e nao-oficial-2.xml", "nao-oficial-1.xml" in c and "nao-oficial-2.xml" in c, c)
confere("a confirmacao NAO lista nao-oficial-alterada.xml", "nao-oficial-alterada.xml" not in c, c)
confere("confirma", bool(clicar_na_confirmacao("Aceitar as 2 não oficiais")), "")
confere("a confirmacao fecha e o aceite termina", bool(esperar(lambda: confirmacao() == "" and (not ocupado()) and linhas().get("nao-oficial-1.xml", {}).get("sit") == "importada" and linhas().get("nao-oficial-2.xml", {}).get("sit") == "importada", 120)), [(n, v["sit"]) for n, v in linhas().items()])
L = linhas()
confere("as duas nao oficiais viraram importada, cada uma com o link", all(L.get(n, {}).get("sit") == "importada" and L[n]["href"].startswith("/emporio/compras/notas/") for n in ["nao-oficial-1.xml", "nao-oficial-2.xml"]), [(n, L.get(n, {}).get("sit"), L.get(n, {}).get("href")) for n in ("nao-oficial-1.xml", "nao-oficial-2.xml")])
confere("foram 2 POST novos, so dessas duas, em ordem", posts()[posts_antes:] == ["nao-oficial-1.xml", "nao-oficial-2.xml"], posts()[posts_antes:])
confere("o botao do aceite sumiu", not botao_do_painel("Aceitar as 2 não oficiais") and "Aceitar as" not in texto_do_painel(), texto_do_painel()[:400])
confere("a alterada segue recusada", L.get("nao-oficial-alterada.xml", {}).get("sit") == "recusada", L.get("nao-oficial-alterada.xml"))
HREF_NO1 = L["nao-oficial-1.xml"]["href"]
fechar_painel()
confere("o painel fechou", not painel_aberto(), "")
ir("/emporio/compras/notas")
for numero in ("6101", "6102"):
    confere("a lista mostra o selo Assinatura nao oficial na NF " + numero, "Assinatura não oficial" in linha_da_lista(numero), linha_da_lista(numero))
confere("a NF 6001 (oficial) nao tem o selo", linha_da_lista("6001") != "" and "Assinatura não oficial" not in linha_da_lista("6001"), linha_da_lista("6001"))
ir(HREF_NO1)
esperar(lambda: tem("Duplicatas") or tem("Pendente"), 60)
t = pagina()
confere("o detalhe da nao oficial mostra a faixa e NL Financeiro como quem aceitou", "sem a assinatura original" in t and "NL Financeiro" in t, t[:600])

# --- 4b --------------------------------------------------------------------------------
passo("4b. Parar no meio do aceite em lote: a tela diz quantos arquivos faltam (C06)")
ir("/emporio/compras/notas")
instalar_contador()
abrir_painel_importar()
confere("escolhe nao-oficial-3 e nao-oficial-4", escolher_arquivos("lote", ["nao-oficial-3.xml", "nao-oficial-4.xml"]) is True, "")
enviar_painel()
confere("as duas esperam o aceite", bool(esperar(lambda: (not ocupado()) and botao_do_painel("Aceitar as 2 não oficiais"), 90)), texto_do_painel()[:400])
posts_antes = len(posts())
js("window.__atraso = 1500")
confere("clicar em Aceitar as 2 abre a confirmacao", bool(clicar_no_painel("Aceitar as 2 não oficiais")) and bool(esperar(lambda: confirmacao() != "", 10)), "")
confere("confirma o aceite", bool(clicar_na_confirmacao("Aceitar as 2 não oficiais")), "")
vimos = None
fim_em = time.time() + 20
while time.time() < fim_em:
    if andamento() == "Aceitando 1 de 2":
        vimos = True
        break
    time.sleep(0.15)
confere("a tela mostra Aceitando 1 de 2", bool(vimos), andamento())
confere("o clique em Parar achou o botao", clicar_no_painel("Parar"), "")
confere("o aceite para com um so enviado", bool(esperar(lambda: (not ocupado()) and resumo() != "", 90)) and len(posts()) - posts_antes == 1, posts()[posts_antes:])
avisou_parado = "Aceite parado. Falta 1 arquivo para aceitar." in texto_do_painel()
confere("C06: a tela diz Aceite parado. Falta 1 arquivo para aceitar.", avisou_parado, texto_do_painel()[:600])
js("window.__atraso = 0")
confere("o botao passa a dizer Aceitar a nota nao oficial", bool(clicar_no_painel("Aceitar a nota não oficial")) and bool(esperar(lambda: confirmacao() != "", 10)), texto_do_painel()[:400])
confere("confirma o resto", bool(clicar_na_confirmacao("Aceitar a nota não oficial")), "")
confere("o resto e aceito", bool(esperar(lambda: confirmacao() == "" and (not ocupado()) and linhas().get("nao-oficial-4.xml", {}).get("sit") == "importada", 90)), [(n, v["sit"]) for n, v in linhas().items()])
confere("C06: o aviso Aceite parado, que estava na tela, some depois do novo aceite", avisou_parado and "Aceite parado" not in texto_do_painel(), texto_do_painel()[:600])
fechar_painel()

# --- 5 ---------------------------------------------------------------------------------
passo("5. Parar no meio: Escape nao fecha, aviso de nao fechar, o resto fica como nao enviada")
ir("/emporio/compras/notas")
instalar_contador(1500)
abrir_painel_importar()
confere("escolhe nota-1, nota-2 e nota-3", escolher_arquivos("lote", ["nota-1.xml", "nota-2.xml", "nota-3.xml"]) is True, "")
enviar_painel()
vimos = None
fim_em = time.time() + 20
while time.time() < fim_em:
    if andamento() == "Importando 1 de 3":
        vimos = True
        break
    time.sleep(0.15)
confere("a tela mostra Importando 1 de 3", bool(vimos), andamento())
js("(() => { const b = Array.from(document.querySelectorAll('[role=dialog] button')).find(x => x.innerText.trim() === 'Parar'); if (b) b.focus(); })()")
confere("o foco esta dentro do painel antes do Escape", bool(js("(() => { const a = document.activeElement; return !!a && !!a.closest('[role=dialog]'); })()")), js("document.activeElement && document.activeElement.tagName"))
escape_rapido()
time.sleep(0.3)
confere("Escape nao fecha o painel durante o envio", painel_aberto(), "")
confere("o aviso Nao feche este painel ate terminar aparece", "Não feche este painel até terminar" in texto_do_painel(), texto_do_painel()[:400])
confere("o botao Parar esta na tela", ocupado(), "")
clicou_parar = clicar_no_painel("Parar")
confere("o clique em Parar achou o botao", clicou_parar, "")
confere("o lote termina, com o resumo", bool(esperar(lambda: (not ocupado()) and resumo() != "", 90)), texto_do_painel()[:400])
L = linhas()
tratadas = [n for n in ("nota-1.xml", "nota-2.xml", "nota-3.xml") if L.get(n, {}).get("sit") not in (None, "nao_enviada", "esperando")]
nao_enviadas = [n for n in ("nota-1.xml", "nota-2.xml", "nota-3.xml") if L.get(n, {}).get("sit") == "nao_enviada"]
confere("terminou com 1 ou 2 linhas tratadas (repetidas) e o resto Nao enviada", len(tratadas) in (1, 2) and len(nao_enviadas) == 3 - len(tratadas), [(n, v["sit"]) for n, v in L.items()])
confere("as tratadas voltam como repetida (ja estavam no Tibe)", all(L[n]["sit"] == "repetida" for n in tratadas), [(n, L[n]["sit"]) for n in tratadas])
confere("as nao enviadas mostram a etiqueta Nao enviada", all("Não enviada" in L[n]["texto"] for n in nao_enviadas), [L[n]["texto"] for n in nao_enviadas])
confere("o resumo cita nao enviada", "não enviada" in resumo().lower(), resumo())
confere("so as tratadas foram ao servidor", len(posts()) == len(tratadas), posts())
time.sleep(3.5)
confere("depois do Parar nenhum envio novo sai (a segunda e a terceira nao vao ao servidor)", posts() == tratadas and len(nao_enviadas) >= 1, posts())
confere("sem envio, o aviso e o Parar sumiram", (not ocupado()) and "Não feche este painel" not in texto_do_painel(), texto_do_painel()[:300])
fechar_painel()
confere("agora o painel fecha", not painel_aberto(), "")

# --- 6 ---------------------------------------------------------------------------------
passo("6. Sessao expirada no meio do lote: o servidor responde 401 a partir do segundo envio")
ir("/emporio/compras/notas")
js("(() => { if (!window.__f0) { window.__f0 = window.fetch; } window.__posts = []; window.fetch = (u, o) => { if (String(u).includes('received-invoices') && o && o.method === 'POST') { try { window.__posts.push(JSON.parse(o.body).file_name); } catch (e) { window.__posts.push('?'); } if (window.__posts.length >= 2) { return Promise.resolve(new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Não autenticado' } }), { status: 401, headers: { 'Content-Type': 'application/json' } })); } } return window.__f0(u, o); }; })()")
abrir_painel_importar()
confere("escolhe nota-1, nota-2 e nota-3", escolher_arquivos("lote", ["nota-1.xml", "nota-2.xml", "nota-3.xml"]) is True, "")
enviar_painel()
confere("o lote termina com o resumo", bool(esperar(lambda: (not ocupado()) and resumo() != "", 90)), texto_do_painel()[:400])
L = linhas()
confere("so 2 POST saíram (o terceiro arquivo nao foi enviado)", posts() == ["nota-1.xml", "nota-2.xml"], posts())
confere("a segunda linha esta recusada com a mensagem do servidor", L.get("nota-2.xml", {}).get("sit") == "recusada" and "Não autenticado" in L["nota-2.xml"]["texto"], L.get("nota-2.xml"))
confere("a terceira linha esta como Nao enviada", L.get("nota-3.xml", {}).get("sit") == "nao_enviada" and "Não enviada" in L["nota-3.xml"]["texto"], L.get("nota-3.xml"))
confere("o rodape do painel diz que a sessao expirou", "Sua sessão expirou" in texto_do_painel(), texto_do_painel()[:500])
confere("o painel continua aberto", painel_aberto(), "")
fechar_painel()
confere("depois do lote o painel fecha", not painel_aberto(), "")

# --- 7 ---------------------------------------------------------------------------------
passo("7. Limite de 30 envios em 10 minutos: o 2o e o 3o POST voltam 429, o lote espera na fila e segue sozinho")
ir("/emporio/compras/notas")
js("(() => { if (!window.__f0) { window.__f0 = window.fetch; } window.__posts = []; window.__vistos = []; if (!window.__st0) { window.__st0 = window.setTimeout; } window.setTimeout = (f, ms, ...r) => window.__st0(f, ms === 60000 ? 300 : ms, ...r); window.__sonda = window.setInterval(() => { const p = document.querySelector('[role=dialog] p[aria-live=polite]'); if (p && p.innerText.trim()) window.__vistos.push(p.innerText.trim()); const lis = Array.from(document.querySelectorAll('[role=dialog] ul[data-lote=resultado] > li')); window.__vistos.push('SIT:' + lis.map(li => li.getAttribute('data-situacao')).join(',')); }, 40); window.fetch = (u, o) => { if (String(u).includes('received-invoices') && o && o.method === 'POST') { try { window.__posts.push(JSON.parse(o.body).file_name); } catch (e) { window.__posts.push('?'); } if (window.__posts.length === 2 || window.__posts.length === 3) { return Promise.resolve(new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Muitos envios em pouco tempo. Espere alguns minutos e tente de novo.' } }), { status: 429, headers: { 'Content-Type': 'application/json' } })); } } return window.__f0(u, o); }; })()")
abrir_painel_importar()
confere("escolhe nota-1, nota-2 e nota-3", escolher_arquivos("lote", ["nota-1.xml", "nota-2.xml", "nota-3.xml"]) is True, "")
enviar_painel()
confere("o lote termina com o resumo", bool(esperar(lambda: (not ocupado()) and resumo() != "", 90)), texto_do_painel()[:400])
vistos = js("window.__vistos || []") or []
js("clearInterval(window.__sonda); window.setTimeout = window.__st0; window.fetch = window.__f0;")
L = linhas()
confere("a tela mostrou A fila continua as", any("A fila continua às" in v for v in vistos), vistos[:12])
confere("a tela mostrou o limite de 30 envios a cada 10 minutos", any("Limite de 30 envios a cada 10 minutos" in v for v in vistos), vistos[:12])
confere("nenhuma linha ficou recusada em momento algum", not any("recusada" in v for v in vistos if v.startswith("SIT:")), [v for v in vistos if v.startswith("SIT:")][-3:])
confere("as tres linhas estao tratadas (repetida)", all(L.get(n, {}).get("sit") == "repetida" for n in ("nota-1.xml", "nota-2.xml", "nota-3.xml")), [(n, v["sit"]) for n, v in L.items()])
confere("houve 5 POST (3 arquivos + 2 recusas do limite)", posts() == ["nota-1.xml", "nota-2.xml", "nota-2.xml", "nota-2.xml", "nota-3.xml"], posts())
confere("o resumo nao cita recusada", "recusada" not in resumo().lower(), resumo())
fechar_painel()
confere("depois do lote o painel fecha", not painel_aberto(), "")

# --- 8 ---------------------------------------------------------------------------------
passo("8. Nenhum arquivo e XML: o lote todo e recusado na tela, e o fim e anunciado (C07)")
ir("/emporio/compras/notas")
instalar_contador()
abrir_painel_importar()
confere("escolhe danfe.pdf e danfe-2.pdf", escolher_arquivos("lote", ["danfe.pdf", "danfe-2.pdf"]) is True, "")
enviar_painel()
confere("as duas linhas saem recusadas", bool(esperar(lambda: len(linhas()) == 2 and all(v["sit"] == "recusada" for v in linhas().values()), 30)), [(n, v["sit"]) for n, v in linhas().items()])
anuncio = js("(() => { const p = document.querySelector('[role=dialog] p[aria-live=polite]'); return p ? p.textContent : 'SEM PARAGRAFO'; })()")
confere("C07: o paragrafo aria-live diz Importacao terminada: com o resumo", anuncio == "Importação terminada: 2 recusadas", repr(anuncio))
confere("nenhum POST saiu", posts() == [], posts())
fechar_painel()

# --- 9 ---------------------------------------------------------------------------------
def erro_do_rodape():
    """O texto do erro do rodape do painel (o bloco do botao de enviar), sem o resto do painel."""
    return js("(() => { const b = document.querySelector('[role=dialog] button[type=submit]'); const e = b && b.parentElement.querySelector('[role=alert]'); return e ? e.innerText : ''; })()") or ""


passo("9. Um arquivo so com a sessao vencida (401): o rodape diz o que fazer (C07)")
ir("/emporio/compras/notas")
js("(() => { window.__f0 = window.fetch; window.__posts = []; window.fetch = (u, o) => { if (String(u).includes('received-invoices') && o && o.method === 'POST') { window.__posts.push('401'); return Promise.resolve(new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Não autenticado' } }), { status: 401, headers: { 'Content-Type': 'application/json' } })); } return window.__f0(u, o); }; })()")
abrir_painel_importar()
confere("escolhe nota-1.xml", escolher_arquivos("lote", ["nota-1.xml"]) is True, "")
enviar_painel()
confere("o envio foi ao fetch", bool(esperar(lambda: len(posts()) == 1, 30)), posts())
confere_quando("C07: o rodape mostra Sua sessao expirou. Entre de novo e envie o arquivo.", lambda: "Sua sessão expirou. Entre de novo e envie o arquivo." in erro_do_rodape(), 15, detalhe=lambda: texto_do_painel()[:600])
js("window.fetch = window.__f0;")
fechar_painel()

# --- 10 --------------------------------------------------------------------------------
passo("10. 429 sem o corpo do Tibe: a linha espera na fila e Parar interrompe (Q665)")
ir("/emporio/compras/notas")
js("(() => { window.__f0 = window.fetch; window.__posts = []; window.fetch = (u, o) => { if (String(u).includes('received-invoices') && o && o.method === 'POST') { window.__posts.push('429'); return Promise.resolve(new Response('', { status: 429 })); } return window.__f0(u, o); }; })()")
abrir_painel_importar()
confere("escolhe nota-1 e nota-2", escolher_arquivos("lote", ["nota-1.xml", "nota-2.xml"]) is True, "")
enviar_painel()
esperar(lambda: "A fila continua às" in andamento() or ((not ocupado()) and resumo() != ""), 30)
confere("429 sem corpo: a tela mostra a fila esperando", "A fila continua às" in andamento() and ocupado(), andamento() + " / " + texto_do_painel()[:400])
confere("429 sem corpo: as duas linhas seguem esperando, nenhuma recusada", [v["sit"] for v in linhas().values()] == ["esperando", "esperando"], [(n, v["sit"], v["texto"]) for n, v in linhas().items()])
parou = clicar_no_painel("Parar")
confere("429 sem corpo: Parar interrompe a espera", bool(parou) and bool(esperar(lambda: (not ocupado()) and resumo() == "2 não enviadas", 10)), resumo() + " / " + texto_do_painel()[:400])
confere("429 sem corpo: um so POST saiu", len(posts()) == 1, posts())
js("window.fetch = window.__f0;")
fechar_painel()

# --- 11 --------------------------------------------------------------------------------
# Q688: o XML original toma o lugar da copia sem assinatura. Outro Financeiro, para o limite de envios comecar do zero.
passo("11. Trocar a copia pelo XML original: um arquivo, nota pendente")
FRASE_TROCA = "A cópia foi trocada pelo XML original. O lançamento não mudou."
FRASE_DIFERENTE = "O XML original não bate com a cópia guardada. A nota não foi trocada."
AVISO_SEM_ASSINATURA = "Esta nota entrou sem a assinatura do fornecedor"
with open(os.path.join(PASTA, "troca", "ids.json"), encoding="utf-8") as arq:
    IDS = json.load(arq)
entrar("fin2")


def tem_em_qualquer(texto):
    """Na tela ou no balao de ajuda da ficha."""
    return tem(texto) or tem_com_ajuda(texto)


def dados(caminho_api):
    return ((api("GET", caminho_api) or {}).get("body") or {}).get("data")


def nota_api(nid):
    return dados("/api/v1/emporio/received-invoices/" + nid) or {}


def escutar_avisos():
    """Guarda o texto dos avisos (toasts) que aparecerem: somem sozinhos."""
    js("(() => { window.__avisos = []; new MutationObserver(() => { const t = document.body.innerText; if (t.includes('trocada pelo XML original')) window.__avisos.push('troca'); if (t.includes('Nota importada.')) window.__avisos.push('importada'); }).observe(document.body, { childList: true, subtree: true, characterData: true }); })()")


def um_arquivo(nome):
    ir("/emporio/compras/notas")
    escutar_avisos()
    abrir_painel_importar()
    escolher_arquivos("troca", [nome])
    enviar_painel()


def importar_copia(letra):
    um_arquivo("copia-" + letra + ".xml")
    esperar(lambda: "Aceitar sem a assinatura" in texto_do_painel(), 90)
    clicar_no_painel("Aceitar sem a assinatura")
    esperar(lambda: js("document.querySelectorAll('[role=dialog]').length") == 2, 20)
    js("(() => { const ds = document.querySelectorAll('[role=dialog]'); const b = Array.from(ds[ds.length - 1].querySelectorAll('button')).find(x => x.innerText.trim() === 'Aceitar sem a assinatura'); if (b) b.click(); })()")
    esperar(lambda: id_da_nota(), 90)
    time.sleep(2.5)
    return id_da_nota()


def original(nome):
    um_arquivo(nome)
    esperar(lambda: id_da_nota() or erro_do_campo("Arquivo XML da nota") or "Aceitar mesmo assim" in texto_do_painel(), 90)
    time.sleep(3.0)


A = importar_copia("a")
confere("a copia entra com o aceite e a ficha diz Nao conferida e sem assinatura", bool(A) and tem("Não conferida") and tem_em_qualquer(AVISO_SEM_ASSINATURA), pagina()[:600])
original("orig-a.xml")
confere("o original leva para a mesma ficha", id_da_nota() == A, [id_da_nota(), A, erro_do_campo("Arquivo XML da nota")])
confere("o aviso e o da troca, e nao 'Nota importada'", "troca" in (js("window.__avisos") or []) and "importada" not in (js("window.__avisos") or []), js("window.__avisos"))
confere("a ficha perde o selo Nao conferida e o aviso sem assinatura (sem recarregar a mao)", not tem("Não conferida") and not tem_em_qualquer(AVISO_SEM_ASSINATURA), pagina()[:600])
confere("o painel fechou", not painel_aberto(), texto_do_painel()[:300])
confere("no servidor: xml_assinado, ainda pendente", nota_api(A).get("origin") == "xml_assinado" and nota_api(A).get("status") == "pendente", [nota_api(A).get("origin"), nota_api(A).get("status")])

passo("11b. Original que nao bate: recusa embaixo do campo")
B = importar_copia("b")
antes = nota_api(B)
original("dif-b.xml")
confere("a frase fica embaixo do campo do arquivo", erro_do_campo("Arquivo XML da nota") == FRASE_DIFERENTE, erro_do_campo("Arquivo XML da nota"))
confere("o painel continua aberto na lista", painel_aberto() and id_da_nota() == "", caminho())
link = js("(() => { const a = Array.from(document.querySelectorAll('[role=dialog] a')).find(x => x.innerText.trim() === 'Abrir a nota'); return a ? a.getAttribute('href') : ''; })()") or ""
confere("Abrir a nota aponta para a copia guardada", link == "/emporio/compras/notas/" + B, [link, B])
confere("a copia nao mudou", nota_api(B) == antes and antes.get("origin") == "xml_sem_assinatura", antes.get("origin"))

passo("11c. Nota ja lancada: compra, estoque e conta a pagar continuam os mesmos")
C = importar_copia("c")
r = api("POST", "/api/v1/emporio/received-invoices/" + C + "/launch", {"establishment_id": IDS["loja"], "purchased_at": time.strftime("%Y-%m-%d"), "received": True, "cost_center_id": IDS["centro"], "items": [{"item_number": 1, "destination": "mercadoria", "emporio_product_id": IDS["produto"]}], "payment": {"kind": "parcelas", "installments": [{"due_date": "2027-03-10", "amount": 102}]}})
confere("lanca a copia", r["status"] in (200, 201), str(r)[:600])
antes = nota_api(C)
estoque_antes = dados("/api/v1/emporio/stock?establishment_id=" + IDS["loja"])
lanc = antes.get("launch") or {}
confere("ha compra, conta a pagar e estoque", bool(lanc.get("purchase")) and len(lanc.get("entries") or []) == 1 and "NL Produto da troca" in json.dumps(estoque_antes), [lanc, str(estoque_antes)[:300]])
original("orig-c.xml")
confere("a troca de nota lancada leva para a ficha", id_da_nota() == C, [caminho(), erro_do_campo("Arquivo XML da nota")])
depois = nota_api(C)
confere("trocou, e segue lancada", depois.get("origin") == "xml_assinado" and depois.get("status") == "lancada", [depois.get("origin"), depois.get("status")])
confere("compra e conta a pagar sao as mesmas", depois.get("launch") == lanc, [lanc, depois.get("launch")])
confere("o estoque e o mesmo", dados("/api/v1/emporio/stock?establishment_id=" + IDS["loja"]) == estoque_antes, "")
confere("a ficha diz Lancada e sem Nao conferida", tem("Lançada") and not tem("Não conferida"), pagina()[:600])
ir("/emporio/financeiro/pagar")
# A tabela nao mostra o numero da NF: as linhas sao achadas pelo fornecedor, que so tem a conta da NF 6203 (a unica lancada).
das_contas = [l for l in linhas_da_lista() if "Fornecedor Ficticio NL Ltda" in l]
confere("o A pagar mostra uma linha so da NF 6203, de R$ 102,00", len(das_contas) == 1 and "R$ 102,00" in das_contas[0] and len((nota_api(C).get("launch") or {}).get("entries") or []) == 1, das_contas)

passo("11d. Nota descartada")
D = importar_copia("d")
r = api("POST", "/api/v1/emporio/received-invoices/" + D + "/discard", {"reason": "prova da troca"})
confere("descarta a copia", r["status"] in (200, 201), str(r)[:400])
original("orig-d.xml")
confere("a troca de nota descartada leva para a ficha", id_da_nota() == D, [caminho(), erro_do_campo("Arquivo XML da nota")])
confere("trocou, e segue descartada", nota_api(D).get("origin") == "xml_assinado" and nota_api(D).get("status") == "descartada", [nota_api(D).get("origin"), nota_api(D).get("status")])

passo("11e. Original com assinatura nao oficial: aceitar mesmo assim tambem troca")
E = importar_copia("e")
original("orig-e.xml")
confere("pede o aceite", "Aceitar mesmo assim" in texto_do_painel(), erro_do_campo("Arquivo XML da nota"))
escutar_avisos()
clicar_no_painel("Aceitar mesmo assim")
esperar(lambda: js("document.querySelectorAll('[role=dialog]').length") == 2, 20)
js("(() => { const ds = document.querySelectorAll('[role=dialog]'); const b = Array.from(ds[ds.length - 1].querySelectorAll('button')).find(x => x.innerText.trim() === 'Aceitar mesmo assim'); if (b) b.click(); })()")
esperar(lambda: id_da_nota(), 90)
time.sleep(2.5)
confere("depois do aceite, leva para a ficha com o aviso da troca", id_da_nota() == E and "troca" in (js("window.__avisos") or []), [caminho(), js("window.__avisos")])
confere("a ficha diz Assinatura nao oficial, e nao mais Nao conferida", tem("Assinatura não oficial") and not tem("Não conferida"), pagina()[:600])

passo("11f. Lote: duas trocadas e uma que nao bate")
ids_lote = {}
for letra in ("f", "g", "h"):
    ids_lote[letra] = importar_copia(letra)
ir("/emporio/compras/notas")
abrir_painel_importar()
ARQUIVOS = ["orig-f.xml", "orig-g.xml", "dif-h.xml"]
confere("escolhe os 3 originais", escolher_arquivos("troca", ARQUIVOS) is True, "")
enviar_painel()
confere("o lote termina", bool(esperar(lambda: (not ocupado()) and resumo() != "", 180)), texto_do_painel()[:400])
L = linhas()
confere("o resumo e '2 trocadas pela original, 1 recusada'", resumo() == "2 trocadas pela original, 1 recusada", resumo())
for letra in ("f", "g"):
    l = L.get("orig-" + letra + ".xml", {})
    confere("linha " + letra + ": etiqueta Trocada pela original e Abrir a nota para a mesma nota", l.get("sit") == "trocada" and "Trocada pela original" in l.get("texto", "") and l.get("href") == "/emporio/compras/notas/" + ids_lote[letra], l)
l = L.get("dif-h.xml", {})
confere("linha h: Recusada, com a frase e Abrir a nota para a copia", l.get("sit") == "recusada" and "Recusada" in l.get("texto", "") and FRASE_DIFERENTE in l.get("texto", "") and l.get("href") == "/emporio/compras/notas/" + ids_lote["h"], l)
fechar_painel()
confere("atras, a lista tira o Nao conferida das trocadas (6206, 6207) e mantem na 6208", all(linha_da_lista(n) != "" and "Não conferida" not in linha_da_lista(n) for n in ("6206", "6207")) and "Não conferida" in linha_da_lista("6208"), [linha_da_lista("6206"), linha_da_lista("6208")])

passo("11g. Uma trocada no singular, o Historico e o Manual")
ir("/emporio/compras/notas")
abrir_painel_importar()
escolher_arquivos("troca", ["orig-h.xml", "orig-a.xml"])
enviar_painel()
esperar(lambda: (not ocupado()) and resumo() != "", 120)
confere("o resumo no singular, com a repetida: '1 trocada pela original, 1 ja estava no Tibe'", resumo() == "1 trocada pela original, 1 já estava no Tibé", resumo())
fechar_painel()
ir("/emporio/historico")
confere("o Historico tem a linha 'Trocou a copia da NF 6201 ... pelo XML original'", bool(re.search(r"Trocou a cópia da NF 6201 .* pelo XML original", pagina())), pagina()[:900])
rotulo = js("(() => { const o = document.querySelector('#hist-action option[value=\\'nota.trocar_xml\\']'); return o ? o.textContent : ''; })()")
confere("o rotulo da acao e 'Trocou a copia da nota pelo XML original'", rotulo == "Trocou a cópia da nota pelo XML original", rotulo)
ir("/emporio/historico?action=nota.trocar_xml")
filtradas = js("Array.from(document.querySelectorAll('main ul > li > p')).map(p => p.innerText)") or []
confere("filtrando pelo rotulo, so aparecem as trocas, com a da NF 6201", bool(filtradas) and all("pelo XML original" in l for l in filtradas) and any("NF 6201 " in l for l in filtradas), filtradas)
ir("/manual/emporio/notas-recebidas#trocar-pelo-original")
time.sleep(1.5)
achado = js("(() => { const e = document.getElementById('trocar-pelo-original'); return e ? [e.innerText, Math.round(e.getBoundingClientRect().top), innerHeight] : null; })()")
confere("o Manual abre em Trocar a copia pelo XML original", bool(achado) and "Trocar a cópia pelo XML original" in achado[0] and -5 <= achado[1] < achado[2] / 2, achado)

# O cenario instala o pacote de teste na raiz do repo e cria conta nova: limpar o que ele deixou.
passo("Fim. Limpa o cenario (libera o email e remove o pacote de teste)")
import subprocess
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-notas-lote.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario do lote foi limpo", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
