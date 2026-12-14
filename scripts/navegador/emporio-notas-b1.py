# Validacao viva da Onda B1 do Emporio (notas recebidas pelo XML da NF-e), pelas telas, com os XML INVENTADOS que o
# cenario escreve em <tmp>/tibe-nb1/ (assinados por certificados de teste; nenhuma nota real):
#
#   1. Financeiro abre Notas recebidas pelo menu (Estoque), com o realce certo (so a folha da pagina acende)
#   2. importa a nota boa e cai no detalhe: Pendente, itens, duplicatas, totais; foco e recusa embaixo do campo
#   3. importa de novo: "Esta nota ja foi recebida" com o link "Abrir a nota"
#   4. importa a alterada depois de assinada (NFE_ASSINATURA) e a de outro CNPJ (NFE_OUTRO_CNPJ), no mesmo painel
#   5. descarta sem motivo (recusa embaixo do campo), com motivo (Descartada) e volta para pendente
#   6. filtros da lista: situacao e data digitada
#   7. Vendedor: sem o item no menu, a pagina manda para /emporio, sem o link em Compras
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
AVISO_PROXIMA = "Lançar a nota como compra ou despesa chega na próxima etapa."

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
confere("o aviso da proxima etapa aparece", AVISO_PROXIMA in t, t[:400])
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
confere("ate 09/11/2026 a nota some (Nenhuma nota encontrada)", bool(esperar(lambda: "Nenhuma nota encontrada" in pagina(), 30)), pagina()[:200])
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

# O cenario instala o pacote de teste na raiz do repo e cria conta nova: limpar o que ele deixou.
passo("Fim. Limpa o cenario (libera os emails e remove o pacote de teste)")
import subprocess
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-notas-b1.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario das notas foi limpo", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
