# Validacao viva da Onda B1 do Emporio (notas recebidas pelo XML da NF-e), pelas telas, com os XML INVENTADOS que o
# cenario escreve em <tmp>/tibe-nb1/ (assinados por certificados de teste; nenhuma nota real):
#
#   1. Financeiro abre Notas recebidas pelo menu (Compras), com o realce certo (so a folha da pagina acende)
#   2. importa a nota boa e cai no detalhe: Pendente, itens, duplicatas, totais; foco e recusa embaixo do campo
#   3. importa de novo: "Esta nota ja foi recebida" com o link "Abrir a nota"
#   4. importa a alterada depois de assinada (NFE_ASSINATURA) e a de outro CNPJ (NFE_OUTRO_CNPJ), no mesmo painel
#   5. descarta sem motivo (recusa embaixo do campo), com motivo (Descartada) e volta para pendente
#   6. filtros da lista: situacao e data digitada
#   7. Vendedor: sem o item no menu, a pagina manda para /emporio, sem o link em Compras
#   8. (passo 7) XML de assinatura nao oficial (tipo FSist): aviso embaixo do campo, "Aceitar mesmo assim" com
#      confirmacao sobre o painel (foco, Escape, Aguarde...), selo na lista e no detalhe, faixa com quem assinou e quem
#      aceitou; alterada depois de assinada nao oferece o aceite; nota emitida por CPF; Vendedor com o aceite leva 403
#
# cenario: scripts/_cenario-emporio-notas-b1.ts
# sessao: fin nb1-fin@teste.local
# sessao: vend nb1-vend@teste.local
import os
import re
import tempfile

NBSP = chr(160)
PASTA_XML = os.path.join(tempfile.gettempdir(), "tibe-nb1")
FRASE_ASSINATURA = "A assinatura da nota não confere: o arquivo foi alterado depois de emitido."
AVISO_CANCELAMENTO = "O Tibé confere a assinatura e a autorização da nota, mas não sabe se ela foi cancelada depois."

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:700].replace("\n", " | ")) if detalhe != "" else "")


def pagina():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def tem(texto):
    return texto.lower() in pagina().lower()


def caminho():
    return js("location.pathname + location.search") or ""


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def foco_no_campo(rotulo):
    """O campo do <label> `rotulo` e o elemento com o foco?"""
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return !!l && document.activeElement === document.getElementById(l.htmlFor); })()"))


def escolher_arquivo(nome_do_arquivo):
    caminho_xml = os.path.join(PASTA_XML, nome_do_arquivo)
    if not os.path.exists(caminho_xml):
        return "ARQUIVO NAO EXISTE: " + caminho_xml
    raiz = cdp("DOM.getDocument", depth=0)["root"]["nodeId"]
    no = cdp("DOM.querySelector", nodeId=raiz, selector="[role=dialog] input[type=file]")["nodeId"]
    if not no:
        return "SEM INPUT"
    cdp("DOM.setFileInputFiles", files=[caminho_xml], nodeId=no)
    time.sleep(0.8)
    return True


def abrir_painel_importar():
    if not painel_aberto():
        clicar("Importar XML")
        esperar(painel_aberto, 20)
    return painel_aberto()


def enviar_arquivo(nome_do_arquivo):
    """Escolhe o arquivo no painel aberto e envia; espera a recusa do campo ou a navegacao para a nota."""
    escolhido = escolher_arquivo(nome_do_arquivo)
    if escolhido is not True:
        confere("o arquivo " + nome_do_arquivo + " foi escolhido no painel", False, escolhido)
        return "NAO ESCOLHEU: " + str(escolhido)
    enviar_painel()
    esperar(lambda: erro_do_campo("Arquivo XML da nota") or re.search(r"/emporio/compras/notas/[a-z0-9]{10,}", js("location.pathname") or ""), 60)
    return erro_do_campo("Arquivo XML da nota")


def id_da_nota():
    m = re.search(r"/emporio/compras/notas/([a-z0-9]{10,})", js("location.pathname") or "")
    return m.group(1) if m else ""


def folhas_acesas():
    """Os hrefs das folhas da sidebar (nao a trilha de migalhas, que tambem e um nav) com o estilo de ativo."""
    return js("Array.from(document.querySelectorAll('nav a')).filter(a => a.className.includes('min-h-11') && a.className.includes('font-medium')).map(a => a.getAttribute('href'))") or []


def clicar_no_menu(href):
    return bool(js("(() => { const a = Array.from(document.querySelectorAll('nav a')).find(x => x.getAttribute('href') === " + repr(href) + "); if (!a) return false; a.click(); return true; })()"))


def escolher_na_lista(aria, opcao):
    gatilho = "Array.from(document.querySelectorAll('button[role=combobox]')).find(b => b.getAttribute('aria-label') === " + repr(aria) + ")"
    aberto = _abrir_select(gatilho)
    if aberto != "ABERTO":
        return aberto
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === " + repr(opcao) + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(1.0)
    return True


def digitar_data(seletor, ddmmaaaa):
    """Foca o campo de data e digita as teclas, como uma pessoa (o setter nativo nao imita os valores intermediarios)."""
    js("(() => { const el = document.querySelector(" + repr(seletor) + "); el.focus(); })()")
    for ch in ddmmaaaa:
        cdp("Input.dispatchKeyEvent", type="keyDown", key=ch, text=ch)
        cdp("Input.dispatchKeyEvent", type="keyUp", key=ch)
        time.sleep(0.15)
    time.sleep(2.5)


# --- 0 ---------------------------------------------------------------------------------
passo("0. Entrar como Financeiro e abrir Notas recebidas pelo menu")
entrar("fin")
ir("/emporio")
abrir_subgrupos()
hrefs = menu()
confere("o menu do Financeiro tem Notas recebidas", "/emporio/compras/notas" in hrefs, hrefs)
confere("clicar no item do menu abre a lista", bool(clicar_no_menu("/emporio/compras/notas")) and bool(esperar(lambda: (js("location.pathname") == "/emporio/compras/notas") and tem("Notas recebidas"), 90)), caminho())
confere("o titulo da tela e Notas recebidas", titulo_da_tela() == "Notas recebidas", titulo_da_tela())
confere("o aviso fixo do cancelamento esta na lista", AVISO_CANCELAMENTO in pagina(), pagina()[:300])
confere("a lista nova diz que nao ha nota", "Nenhuma nota recebida" in pagina(), pagina()[:300])
abrir_subgrupos()
acesas = folhas_acesas()
confere("realce: so Notas recebidas acende no menu, Compras nao", "/emporio/compras/notas" in acesas and "/emporio/compras" not in acesas, [acesas, js("location.pathname"), js("Array.from(document.querySelectorAll('nav a')).filter(a => (a.getAttribute('href') || '').startsWith('/emporio/compras')).map(a => a.getAttribute('href') + ' => ' + a.className.slice(-75))")])

ir("/emporio/compras")
abrir_subgrupos()
acesas = folhas_acesas()
confere("realce: em Compras so Compras acende", "/emporio/compras" in acesas and "/emporio/compras/notas" not in acesas, acesas)
confere("o link Notas recebidas esta no cabecalho de Compras", bool(js("Array.from(document.querySelectorAll('main a')).some(a => a.getAttribute('href') === '/emporio/compras/notas' && a.innerText.trim() === 'Notas recebidas')")), "")

# --- 1 ---------------------------------------------------------------------------------
passo("1. Importar: sem arquivo recusa embaixo do campo com o foco nele; nota boa cai no detalhe")
ir("/emporio/compras/notas")
confere("o painel Importar XML abre", abrir_painel_importar(), "")
enviar_painel()
esperar(lambda: erro_do_campo("Arquivo XML da nota"), 20)
erro = erro_do_campo("Arquivo XML da nota")
confere("sem arquivo: a recusa fica embaixo do campo", erro == "Escolha o arquivo XML da nota.", erro)
confere("o foco foi para o campo do arquivo", esperar(lambda: foco_no_campo("Arquivo XML da nota"), 10), js("document.activeElement && (document.activeElement.id + '|' + document.activeElement.tagName)"))

erro = enviar_arquivo("nota-boa.xml")
confere("a nota boa nao recusa", erro == "", erro)
confere("cai no detalhe da nota", bool(id_da_nota()), caminho())
ID_BOA = id_da_nota()
esperar(lambda: tem("Duplicatas"), 60)
t = pagina()
confere("o titulo e NF 4321, serie 1", titulo_da_tela().startswith("NF 4321"), titulo_da_tela())
confere("a situacao e Pendente", "Pendente" in t, t[:200])
confere("a nota pendente oferece o botao Lancar", bool(js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Lançar')")), t[:400])
confere("o aviso da proxima etapa (da B1) nao existe mais", "chega na próxima etapa" not in t, t[:400])
confere("o aviso do cancelamento aparece", AVISO_CANCELAMENTO in t, t[:400])
confere("os tres itens aparecem", all(x in t for x in ("Racao de teste NB1", "Vitamina de teste NB1", "Sal de teste NB1")), t[:600])
confere("o valor unitario do item 2 e R$ 8,50", "R$ 8,50" in t, "")
confere("o total da nota e R$ 130,50 (formato brasileiro)", "R$ 130,50" in t, "")
confere("as duas duplicatas aparecem (R$ 65,25, 10/12/2026 e 10/01/2027)", t.count("R$ 65,25") >= 2 and "10/12/2026" in t and "10/01/2027" in t, "")
confere("o fornecedor e o CNPJ formatado aparecem", "Fornecedor Ficticio NB1 Ltda" in t and "11.223.344/0001" in t, "")
confere("a empresa e a do cenario", "NB1 Empresa" in t, "")

# --- 2 ---------------------------------------------------------------------------------
passo("2. A mesma nota de novo: recusa com o link Abrir a nota")
ir("/emporio/compras/notas")
confere("a lista mostra a nota importada, com Pendente", "4321" in pagina() and "Pendente" in pagina(), pagina()[:400])
abrir_painel_importar()
erro = enviar_arquivo("nota-boa.xml")
confere("a repetida recusa embaixo do campo", erro.startswith("Esta nota já foi recebida em ") and "situação Pendente" in erro, erro)
confere("o painel mostra o link Abrir a nota", bool(js("Array.from(document.querySelectorAll('[role=dialog] a')).some(a => a.innerText.trim() === 'Abrir a nota' && a.getAttribute('href') === '/emporio/compras/notas/" + ID_BOA + "')")), painel()[:300])
confere("o foco foi para o campo na recusa", esperar(lambda: foco_no_campo("Arquivo XML da nota"), 10), "")
js("Array.from(document.querySelectorAll('[role=dialog] a')).find(a => a.innerText.trim() === 'Abrir a nota').click()")
confere("clicar em Abrir a nota leva ao detalhe da primeira nota", bool(esperar(lambda: id_da_nota() == ID_BOA and tem("Duplicatas"), 60)), caminho())
confere("o painel nao ficou aberto por cima do detalhe", not painel_aberto(), painel()[:200])

# --- 3 ---------------------------------------------------------------------------------
passo("3. Alterada depois de assinada e nota para outro CNPJ, no mesmo painel")
ir("/emporio/compras/notas")
abrir_painel_importar()
erro = enviar_arquivo("nota-alterada.xml")
confere("a alterada recusa com a frase da assinatura, embaixo do campo", erro == FRASE_ASSINATURA, erro)
erro = enviar_arquivo("nota-outro-cnpj.xml")
confere("a recusa antiga some e a de outro CNPJ aparece", erro.startswith("Esta nota é para o CNPJ 77.665.544/0001-05, que não é de nenhuma empresa desta conta."), erro)
confere("nao ha rodape global com a recusa repetida", painel().count("não é de nenhuma empresa desta conta") == 1, painel()[:400])
confere("a recusa de outro CNPJ traz a lista das empresas da conta e para onde corrigir", "Empresas da conta: NB1 Empresa (55.667.788/0001-86)." in erro and erro.endswith("corrija em Configurações > Empresas."), erro)
js("(() => { const d = document.querySelector('[role=dialog]'); const b = Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape")
cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape")
esperar(lambda: not painel_aberto(), 10)
ir("/emporio/compras/notas")
linhas = js("document.querySelectorAll('main tbody tr').length")
confere("so a nota boa esta na lista (1 linha)", linhas == 1, linhas)

# --- 4 ---------------------------------------------------------------------------------
passo("4. Descartar sem motivo, com motivo, e voltar para pendente")
ir("/emporio/compras/notas/" + ID_BOA)
confere("o detalhe da boa tem Descartar", bool(clicar("Descartar")), "")
esperar(painel_aberto, 20)
enviar_painel()
esperar(lambda: erro_do_campo("Motivo"), 20)
confere("sem motivo: a recusa fica embaixo do campo Motivo", erro_do_campo("Motivo") == "Diga por que a nota não gera nada aqui.", erro_do_campo("Motivo"))
confere("o foco foi para o campo Motivo", esperar(lambda: foco_no_campo("Motivo"), 10), "")
preencher("Motivo", "Nota de uma compra que não fizemos")
confere("digitar limpa a recusa do campo", esperar(lambda: erro_do_campo("Motivo") == "", 10), erro_do_campo("Motivo"))
enviar_painel()
confere("o painel fecha e a nota fica Descartada", bool(esperar(lambda: (not painel_aberto()) and "Descartada" in pagina(), 60)), pagina()[:300])
t = pagina()
confere("o motivo e o responsavel aparecem", "Motivo: Nota de uma compra que não fizemos" in t and "NB1 Financeiro" in t, t[:400])
confere("o botao Voltar para pendente aparece e Descartar sumiu", bool(js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Voltar para pendente')")) and not js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Descartar')"), "")
confere("clicar em Voltar para pendente", clicar("Voltar para pendente"), "")
confere("a nota volta a Pendente", bool(esperar(lambda: "Voltar para pendente" not in pagina() and "Pendente" in pagina() and "Descartada" not in pagina(), 60)), pagina()[:300])

# --- 5 ---------------------------------------------------------------------------------
passo("5. Filtros da lista: situacao e data digitada")
ir("/emporio/compras/notas")
confere("filtrar por Descartada", escolher_na_lista("Filtrar por situação", "Descartada") is True, "")
confere("a URL leva status=descartada e a lista fica vazia", bool(esperar(lambda: "status=descartada" in caminho() and "Nenhuma nota encontrada" in pagina(), 40)), caminho() + " " + pagina()[:200])
confere("filtrar por Pendente", escolher_na_lista("Filtrar por situação", "Pendente") is True, "")
confere("com Pendente a nota volta", bool(esperar(lambda: "status=pendente" in caminho() and "4321" in pagina(), 40)), caminho() + " " + pagina()[:200])

ir("/emporio/compras/notas")
digitar_data("#notas-de", "10112026")
confere("data digitada inteira (Emissao de 10/11/2026): a URL leva de=2026-11-10", "de=2026-11-10" in caminho(), caminho())
confere("o campo ficou com a data inteira, sem ser desfeito pela recarga", js("document.querySelector('#notas-de').value") == "2026-11-10", js("document.querySelector('#notas-de').value"))
confere("a nota emitida em 10/11/2026 segue na lista", "4321" in pagina(), pagina()[:200])
digitar_data("#notas-ate", "09112026")
confere("ate 09/11/2026: a URL leva ate=2026-11-09", "ate=2026-11-09" in caminho(), caminho())
# De 10/11 ate 09/11: o periodo invertido vale em ordem (Q568), entao a nota de 10/11 continua dentro dele.
time.sleep(1.5)
confere("de 10/11 ate 09/11, invertido, vale em ordem: a nota segue na lista", "4321" in pagina() and "Nenhuma nota encontrada" not in pagina(), pagina()[:200])
confere("o campo ate manteve 2026-11-09", js("document.querySelector('#notas-ate').value") == "2026-11-09", js("document.querySelector('#notas-ate').value"))

ir("/emporio/compras/notas")
digitar_data("#notas-de", "11112026")
confere("data de posterior a emissao (11/11/2026): a URL leva de=2026-11-11", "de=2026-11-11" in caminho(), caminho())
confere("de 11/11/2026 a nota emitida em 10/11 some (Nenhuma nota encontrada)", bool(esperar(lambda: "Nenhuma nota encontrada" in pagina(), 30)), pagina()[:200])
confere("o campo de manteve 2026-11-11", js("document.querySelector('#notas-de').value") == "2026-11-11", js("document.querySelector('#notas-de').value"))

# --- 6 ---------------------------------------------------------------------------------
passo("6. Vendedor: sem o item no menu, a pagina manda para /emporio, sem o link em Compras")
entrar("vend")
ir("/emporio")
abrir_subgrupos()
hrefs = menu()
confere("o menu do Vendedor nao tem Notas recebidas", "/emporio/compras/notas" not in hrefs, hrefs)
ir("/emporio/compras/notas")
confere("a pagina da lista manda para /emporio", js("location.pathname") == "/emporio", js("location.pathname"))
ir("/emporio/compras/notas/" + ID_BOA)
confere("a pagina do detalhe manda para /emporio", js("location.pathname") == "/emporio", js("location.pathname"))
ir("/emporio/compras")
esperar(lambda: js("location.pathname") in ("/emporio", "/emporio/compras"), 30)
caminho_compras = js("location.pathname")
sem_link = not js("Array.from(document.querySelectorAll('main a')).some(a => (a.getAttribute('href') || '').startsWith('/emporio/compras/notas'))")
print("   Vendedor em /emporio/compras: " + ("abriu a tela de Compras" if caminho_compras == "/emporio/compras" else "foi levado para " + str(caminho_compras)))
confere("Vendedor: ou abriu /emporio/compras sem o link Notas recebidas, ou foi levado para /emporio", (caminho_compras == "/emporio/compras" and sem_link) or caminho_compras == "/emporio", caminho_compras)
confere("a API recusa o Vendedor (403)", status_api("/api/v1/emporio/received-invoices") == 403, status_api("/api/v1/emporio/received-invoices"))

# --- 7 ---------------------------------------------------------------------------------
TITULO_CONFIRMA = "Aceitar nota com assinatura não oficial?"
AVISO_ACEITE = "Se você confia neste arquivo, pode aceitar mesmo assim."


def confirma_aberta():
    return bool(js("Array.from(document.querySelectorAll('[role=dialog]')).some(d => d.innerText.includes(" + repr(TITULO_CONFIRMA) + "))"))


def painel_do_arquivo_aberto():
    """O painel lateral do import (o dialogo que NAO e a confirmacao)."""
    return bool(js("Array.from(document.querySelectorAll('[role=dialog]')).some(d => !d.innerText.includes(" + repr(TITULO_CONFIRMA) + ") && d.innerText.includes('Importar XML da nota'))"))


def botao_aceitar_no_painel():
    """O botao Aceitar mesmo assim do painel (o gatilho), nao o da confirmacao."""
    return bool(js("Array.from(document.querySelectorAll('[role=dialog]')).filter(d => !d.innerText.includes(" + repr(TITULO_CONFIRMA) + ")).some(d => Array.from(d.querySelectorAll('button')).some(b => b.innerText.trim() === 'Aceitar mesmo assim'))"))


def clicar_aceitar_no_painel():
    return bool(js("(() => { const d = Array.from(document.querySelectorAll('[role=dialog]')).filter(x => !x.innerText.includes(" + repr(TITULO_CONFIRMA) + ")); for (const p of d) { const b = Array.from(p.querySelectorAll('button')).find(x => x.innerText.trim() === 'Aceitar mesmo assim'); if (b) { b.click(); return true; } } return false; })()"))


def clicar_confirmar_na_confirmacao():
    return bool(js("(() => { const d = Array.from(document.querySelectorAll('[role=dialog]')).find(x => x.innerText.includes(" + repr(TITULO_CONFIRMA) + ")); if (!d) return false; const b = Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === 'Aceitar mesmo assim' || x.innerText.trim() === 'Aguarde...'); if (!b) return false; b.click(); return true; })()"))


def foco_na_confirmacao():
    return bool(js("(() => { const a = document.activeElement; const d = a && a.closest('[role=dialog]'); return !!d && d.innerText.includes(" + repr(TITULO_CONFIRMA) + "); })()"))


def apertar_escape():
    cdp("Input.dispatchKeyEvent", type="rawKeyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    time.sleep(1.0)


def selo_visivel():
    """O selo da nota nao oficial tem fundo proprio, diferente do fundo de quem o envolve (nao some)."""
    return js("(() => { const els = Array.from(document.querySelectorAll('main span, main div')).filter(e => e.children.length === 0 && e.innerText.trim() === 'Assinatura não oficial'); const e = els[0]; if (!e) return 'SEM SELO'; const cs = getComputedStyle(e); let p = e.parentElement, fundo = 'rgba(0, 0, 0, 0)'; while (p) { const f = getComputedStyle(p).backgroundColor; if (f !== 'rgba(0, 0, 0, 0)') { fundo = f; break; } p = p.parentElement; } return JSON.stringify({ bg: cs.backgroundColor, fundo: fundo, cor: cs.color, borda: cs.borderTopColor + ' ' + cs.borderTopWidth }); })()")


def sombra_do_selo(escopo, texto):
    """O box-shadow (o contorno `ring`) do selo de texto exato dentro do elemento `escopo`."""
    return js("(() => { const r = " + escopo + "; const e = r && Array.from(r.querySelectorAll('span, div')).find(x => x.children.length === 0 && x.innerText.trim() === " + repr(texto) + "); return e ? getComputedStyle(e).boxShadow : 'SEM SELO'; })()")


def linha_js(numero):
    return "Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(numero) + "))"


def tem_contorno(sombra):
    return "0px 0px 0px 1px inset" in (sombra or "")


passo("7. Assinatura nao oficial (XML do tipo FSist): aviso, aceite com confirmacao, selo, faixa; nota por CPF")
entrar("fin")
ir("/emporio/compras/notas")
confere("o painel Importar XML abre (7)", abrir_painel_importar(), "")
erro = enviar_arquivo("nota-nao-oficial.xml")
confere("a nao oficial recusa embaixo do campo, citando quem assinou (o titular)", "EMPRESA DE TESTE" in erro, erro)
confere("a recusa nao cita a autoridade (AC) como se fosse quem assinou", "AC Fora do Pacote" not in erro, erro)
confere("o foco foi para o campo do arquivo na recusa", esperar(lambda: foco_no_campo("Arquivo XML da nota"), 10), "")
confere("o bloco do aceite aparece com o botao Aceitar mesmo assim", AVISO_ACEITE in painel() and botao_aceitar_no_painel(), painel()[:400])
confere("a recusa nao veio para o rodape do painel (so uma vez no painel)", painel().count("EMPRESA DE TESTE") == 1, painel()[:500])

# Confirmacao aberta de dentro do painel lateral: camadas, foco e Escape.
confere("clicar em Aceitar mesmo assim abre a confirmacao", bool(clicar_aceitar_no_painel()) and bool(esperar(confirma_aberta, 10)), "")
confere("o painel lateral continua aberto por baixo da confirmacao", painel_do_arquivo_aberto(), "")
confere("o foco foi para dentro da confirmacao", bool(esperar(foco_na_confirmacao, 5)), js("document.activeElement && (document.activeElement.tagName + '|' + document.activeElement.innerText)"))
camadas = js("(() => { const d = Array.from(document.querySelectorAll('[role=dialog]')).find(x => x.innerText.includes(" + repr(TITULO_CONFIRMA) + ")); const s = Array.from(document.querySelectorAll('[role=dialog]')).find(x => x !== d); const z = e => parseInt(getComputedStyle(e).zIndex) || 0; return JSON.stringify({ confirma: z(d), painel: s ? z(s) : null }); })()")
print("   z-index: " + str(camadas))
confere("a confirmacao esta numa camada acima do painel", bool(camadas) and (lambda o: o["painel"] is not None and o["confirma"] > o["painel"])(__import__("json").loads(camadas)), camadas)
apertar_escape()
confere("Escape fecha SO a confirmacao", (not confirma_aberta()) and painel_do_arquivo_aberto(), "confirma=" + str(confirma_aberta()) + " painel=" + str(painel_do_arquivo_aberto()))
confere("depois do Escape o aviso e o botao seguem no painel", botao_aceitar_no_painel() and "EMPRESA DE TESTE" in painel(), painel()[:300])

# Aceita de verdade, com a resposta atrasada 4 s para ver o Aguarde...
confere("reabre a confirmacao", bool(clicar_aceitar_no_painel()) and bool(esperar(confirma_aberta, 10)), "")
js("(() => { if (!window.__f0) { window.__f0 = window.fetch; } window.fetch = (u, o) => (String(u).includes('received-invoices') && o && o.method === 'POST') ? new Promise(r => setTimeout(r, 4000)).then(() => window.__f0(u, o)) : window.__f0(u, o); })()")
confere("clica em confirmar", bool(clicar_confirmar_na_confirmacao()), "")
time.sleep(1.2)
rotulo_durante = js("(() => { const d = Array.from(document.querySelectorAll('[role=dialog]')).find(x => x.innerText.includes(" + repr(TITULO_CONFIRMA) + ")); return d ? Array.from(d.querySelectorAll('button')).map(b => b.innerText.trim() + (b.disabled ? '(desabilitado)' : '')).join(' / ') : 'SEM CONFIRMACAO'; })()")
confere("durante a resposta: Aguarde... e os botoes desabilitados", "Aguarde..." in rotulo_durante and rotulo_durante.count("(desabilitado)") == 2, rotulo_durante)
apertar_escape()
confere("Escape durante o envio nao fecha a confirmacao", confirma_aberta(), "")
confere("a nota entra e cai no detalhe", bool(esperar(lambda: id_da_nota() and tem("Duplicatas") or (id_da_nota() and tem("Pendente")), 90)), caminho())
ID_NAO_OFICIAL = id_da_nota()
confere("o aceite fechou tudo (nenhum dialogo aberto)", not painel_aberto(), painel()[:200])
t = pagina()
confere("o detalhe tem o selo Assinatura nao oficial", "Assinatura não oficial" in t, t[:300])
confere("a faixa diz que entrou sem a assinatura original, quem assinou e quem aceitou", "sem a assinatura original" in t and "EMPRESA DE TESTE" in t and "NB1 Financeiro" in t, t[:600])
so = sombra_do_selo("document.querySelector('main')", "Assinatura não oficial")
confere("C04: no detalhe, o selo Assinatura nao oficial tem contorno de 1 px", tem_contorno(so), so)
sv = selo_visivel()
try:
    o = __import__("json").loads(sv)
    confere("selo do detalhe: fundo diferente do fundo de quem o envolve", o["bg"] != o["fundo"] and o["bg"] != "rgba(0, 0, 0, 0)", sv)
except Exception:
    confere("selo do detalhe legivel", False, sv)
faixa_bg = js("(() => { const p = Array.from(document.querySelectorAll('main p')).find(e => e.innerText.includes('sem a assinatura original')); if (!p) return 'SEM FAIXA'; const a = getComputedStyle(p).backgroundColor; let q = p.parentElement, f = 'rgba(0, 0, 0, 0)'; while (q) { const c = getComputedStyle(q).backgroundColor; if (c !== 'rgba(0, 0, 0, 0)') { f = c; break; } q = q.parentElement; } return a + ' sobre ' + f; })()")
confere("a faixa tem fundo diferente do da pagina", bool(faixa_bg) and faixa_bg.split(" sobre ")[0] != faixa_bg.split(" sobre ")[-1], faixa_bg)

ir("/emporio/compras/notas")
linha = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('4400')); return tr ? tr.innerText.replace(/\\u00a0/g, ' ') : ''; })()")
confere("a lista mostra o selo na linha da nota 4400", "Assinatura não oficial" in linha, linha)
linha_boa = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('4321')); return tr ? tr.innerText : ''; })()")
confere("a nota oficial (4321) nao tem o selo", linha_boa != "" and "Assinatura não oficial" not in linha_boa, linha_boa)
print("   selo na lista: " + str(selo_visivel()))
so = sombra_do_selo(linha_js("4400"), "Assinatura não oficial")
sp = sombra_do_selo(linha_js("4321"), "Pendente")
confere("C04: na lista, o selo Assinatura nao oficial tem contorno de 1 px (box-shadow diferente de none)", tem_contorno(so), so)
confere("C04: na lista, o selo Pendente segue sem contorno (box-shadow none)", sp == "none", sp)

# Alterada depois de assinada: o aceite nao e oferecido.
abrir_painel_importar()
erro = enviar_arquivo("nota-nao-oficial-alterada.xml")
confere("a nao oficial ALTERADA recusa pela assinatura, sem oferecer o aceite", erro == FRASE_ASSINATURA and not botao_aceitar_no_painel(), erro)
# A mesma nota de novo: oferece o aceite, e com ele o servidor diz que ja foi recebida.
erro = enviar_arquivo("nota-nao-oficial.xml")
confere("a nao oficial repetida oferece o aceite (a recusa da cadeia vem antes da repetida)", botao_aceitar_no_painel(), erro)
clicar_aceitar_no_painel()
esperar(confirma_aberta, 10)
clicar_confirmar_na_confirmacao()
esperar(lambda: erro_do_campo("Arquivo XML da nota").startswith("Esta nota já foi recebida"), 40)
erro = erro_do_campo("Arquivo XML da nota")
confere("com o aceite, a repetida diz Esta nota ja foi recebida e mostra Abrir a nota", erro.startswith("Esta nota já foi recebida") and bool(js("Array.from(document.querySelectorAll('[role=dialog] a')).some(a => a.innerText.trim() === 'Abrir a nota' && a.getAttribute('href') === '/emporio/compras/notas/" + ID_NAO_OFICIAL + "')")), erro)
confere("a confirmacao fechou e o painel segue aberto", (not confirma_aberta()) and painel_do_arquivo_aberto(), "")
confere("depois da nova recusa o botao do aceite sumiu", not botao_aceitar_no_painel(), painel()[:300])
# Trocar o arquivo apaga o aceite oferecido.
erro = enviar_arquivo("nota-nao-oficial.xml")
tinha = botao_aceitar_no_painel()
escolher_arquivo("nota-alterada.xml")
confere("trocar o arquivo some com o botao do aceite", tinha is False or not botao_aceitar_no_painel(), "")

# Nota emitida por CPF (produtor rural), com e-CPF.
js("(() => { const b = Array.from(document.querySelectorAll('[role=dialog] button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
esperar(lambda: not painel_aberto(), 10)
ir("/emporio/compras/notas")
abrir_painel_importar()
erro = enviar_arquivo("nota-cpf.xml")
confere("a nota por CPF nao recusa", erro == "", erro)
confere("cai no detalhe da nota por CPF", bool(esperar(lambda: id_da_nota() and id_da_nota() != ID_NAO_OFICIAL and tem("Produtor Rural Ficticio NB1"), 90)), caminho())
t = pagina()
confere("o detalhe mostra o produtor e o CPF formatado", "Produtor Rural Ficticio NB1" in t and "123.456.789-09" in t, t[:500])
confere("a nota por CPF e oficial: sem selo nem faixa", "Assinatura não oficial" not in t and "sem a assinatura original" not in t, t[:300])
confere("a nota por CPF esta Pendente com o item e o total", "Pendente" in t and "Milho de teste NB1 produtor" in t and "R$ 30,00" in t, t[:500])

# Vendedor: o aceite nao passa pela API (permissao antes de tudo).
entrar("vend")
ir("/emporio")
r = api("POST", "/api/v1/emporio/received-invoices", {"file_name": "x.xml", "content": "<a/>", "aceitar_assinatura_nao_oficial": True})
confere("Vendedor com o aceite: 403", r and r.get("status") == 403, r)

# Tema: o projeto so tem :root. Com o navegador pedindo escuro, os tokens do aviso nao mudam.
entrar("fin")
ir("/emporio/compras/notas/" + ID_NAO_OFICIAL)
claro = js("(() => { const s = getComputedStyle(document.documentElement); return s.getPropertyValue('--atencao-suave').trim() + ' ' + s.getPropertyValue('--atencao-tinta').trim() + ' ' + s.getPropertyValue('--superficie').trim(); })()")
cdp("Emulation.setEmulatedMedia", features=[{"name": "prefers-color-scheme", "value": "dark"}])
time.sleep(1.0)
escuro = js("(() => { const s = getComputedStyle(document.documentElement); return s.getPropertyValue('--atencao-suave').trim() + ' ' + s.getPropertyValue('--atencao-tinta').trim() + ' ' + s.getPropertyValue('--superficie').trim(); })()")
cdp("Emulation.setEmulatedMedia", features=[{"name": "prefers-color-scheme", "value": "light"}])
cdp("Emulation.setEmulatedMedia", media="")
print("   tokens claro : " + str(claro))
print("   tokens escuro: " + str(escuro))
print("   (NAO VALIDADO: o projeto nao tem tema escuro em globals.css, so :root; se os tokens acima forem iguais, nao ha o que ver)")

# O cenario instala o pacote de teste na raiz do repo e cria conta nova: limpar o que ele deixou.
passo("Fim. Limpa o cenario (libera os emails e remove o pacote de teste)")
import subprocess
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-notas-b1.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario das notas foi limpo", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
