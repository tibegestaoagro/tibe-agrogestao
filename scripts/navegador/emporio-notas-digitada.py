# Validacao viva da F2b do Emporio (a nota impressa DIGITADA, o XML SEM ASSINATURA, a transportadora e a anotacao,
# Q519), pelas telas, com chaves e XML INVENTADOS que o cenario escreve em <tmp>/tibe-ndig/ (nenhuma nota real):
#
#   1. Financeiro: Lancar nota impressa com a chave bipada (sem espacos) e digitada (com espacos): o quadro "O que a
#      chave diz" aparece nas duas; recusas embaixo do campo, com o foco nele (digito da chave, data futura, total
#      diferente do calculado, parcelas que nao somam)
#   2. guardar a nota SEM transportadora nem anotacao (os quatro campos vazios): POST 201, aviso "Nota guardada.", ficha
#      com "Digitada", sem Autorizacao nem Arquivo, aviso do cancelamento da origem digitada, selo na lista
#   3. Lancar essa nota pelo painel e conferir a compra e as contas a pagar
#   4. outra nota do mesmo fornecedor, com transportadora, frete e anotacao preenchidos: o fornecedor e achado pelo CNPJ
#   5. nota avulsa (serie 890 a 899): o campo do CNPJ de quem vendeu aparece, sem ele a recusa cai no campo, e o
#      fornecedor da nota e o de quem vendeu (nao o da Fazenda que a chave traz)
#   6. XML remontado (sem assinatura) com transp e infAdic: o bloco do aceite, "Nao conferida" e quem aceitou, a
#      transportadora e as "Informacoes da nota" na ficha
#   7. Editar anotacao numa nota LANCADA, persistindo depois de recarregar; o Vendedor nao chega a ficha
#   8. lote com um remontado, um assinado e dois de outro CNPJ: "Nao conferida" na linha, "Aceitar as N nao conferidas",
#      e o aviso das empresas uma vez so
#   9. Bipar em Compras com uma chave que ninguem importou: Dono e Gerente geral veem o paragrafo e o botao "Lancar
#      esta nota a mao" (leva a lista com o painel e a chave); o Vendedor le a orientacao, sem botao
#  10. fotos do painel, da ficha e da tela Compras no celular (390x844)
#  11. (roda antes do 10) pela tela Compras: Lancar nota impressa, a recusa do NCM e o NCM na ficha (Q655, Q656)
#
# cenario: scripts/_cenario-emporio-notas-digitada.ts
# sessao: fin nd-fin@teste.local
# sessao: dono nd-dono@teste.local
# sessao: ger nd-ger@teste.local
# sessao: vend nd-vend@teste.local
import base64
import json
import os
import re
import subprocess
import tempfile

NBSP = chr(160)
PASTA = os.path.join(tempfile.gettempdir(), "tibe-ndig")
FOTOS = os.environ.get("TIBE_FOTOS", "")
CH = json.load(open(os.path.join(PASTA, "chaves.json"), encoding="utf-8"))
K1, K2, K3, K9 = CH["k1"], CH["k2"], CH["k3"], CH["k9"]

F_RUIM = "Este código não é uma chave de NF-e."
F_FUTURO = "A data de emissão não pode ser no futuro."
F_AVULSA = "Informe o CNPJ ou CPF de quem vendeu, como está no quadro do emitente."
F_C3_COMPRAS = "Nenhuma nota com esta chave chegou ao escritório."
P_DONO = "Esta nota ainda não chegou ao Tibé. Você pode importar o XML em Notas recebidas ou lançar a nota à mão a partir da nota impressa."
P_VENDEDOR = "Peça ao escritório (Financeiro, Gerente geral ou Dono) para lançar esta nota à mão ou importar o XML dela."
AVISO_DIGITADA_CANCELAMENTO = "O Tibé não conferiu esta nota com a Receita e não sabe se ela foi cancelada."
AVISO_SEM_ASSINATURA_CANCELAMENTO = "O Tibé confere a autorização da nota, mas não sabe se ela foi cancelada depois."
AVISO_GERAL = "O Tibé confere a assinatura e a autorização da nota"
TITULO_ACEITE = "Aceitar nota sem a assinatura do fornecedor?"
TITULO_ACEITE_LOTE = "Aceitar as notas sem a assinatura do fornecedor?"
NOME_F1 = "ND Fornecedor Digitado Ltda"
NOME_F3 = "ND Vendedor Avulso Ltda"
TRANSPORTADORA = "Transportes ND Ltda"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:700].replace("\n", " | ")) if detalhe != "" else "")


_erro_da_lib = erro_do_campo


def erro_do_campo(rotulo):
    return (_erro_da_lib(rotulo) or "").replace(NBSP, " ")


def pagina():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def tudo():
    return (js("document.body.innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def tem_botao(rotulo):
    return bool(js("Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim() === " + repr(rotulo) + ")"))


def tem_link(rotulo):
    return bool(js("Array.from(document.querySelectorAll('a')).some(a => a.innerText.trim() === " + repr(rotulo) + ")"))


def foco_no_campo(rotulo):
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return !!l && document.activeElement === document.getElementById(l.htmlFor); })()"))


def tem_campo(rotulo):
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]') || document; return Array.from(raiz.querySelectorAll('label')).some(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); })()"))


def valor_do_campo(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? el.value : 'SEM CAMPO'; })()")


# Os campos dos itens e das parcelas vivem em <label><span>Rotulo</span><input></label> (sem htmlFor): acha-se pelo texto do span.
_ROT = "Array.from(document.querySelector('[role=dialog]').querySelectorAll('label')).filter(l => !l.htmlFor && l.firstElementChild && l.firstElementChild.tagName === 'SPAN' && l.firstElementChild.innerText.trim() === %s)[%d]"


def preencher_rot(texto, valor, n=0):
    return js("(() => { const l = " + (_ROT % (repr(texto), n)) + "; const el = l && l.querySelector('input'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def valor_rot(texto, n=0):
    return js("(() => { const l = " + (_ROT % (repr(texto), n)) + "; const el = l && l.querySelector('input'); return el ? el.value : 'SEM CAMPO'; })()")


def abrir_painel(rotulo, campo):
    ok = clicar(rotulo)
    esperar(lambda: painel_aberto() and tem_campo(campo), 40)
    time.sleep(0.8)
    return ok and painel_aberto()


def fechar_painel():
    js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    esperar(lambda: not painel_aberto(), 10)


def caminho():
    return js("location.pathname + location.search") or ""


def id_da_ficha():
    m = re.search(r"/emporio/compras/notas/([a-z0-9]{10,})$", js("location.pathname") or "")
    return m.group(1) if m else ""


def linha_da_lista(trecho):
    return (js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(trecho) + ")); return tr ? tr.innerText : ''; })()") or "").replace(NBSP, " ")


def rotulos_da_ficha():
    return js("(() => { const d = Array.from(document.querySelectorAll('main dl')).find(x => x.innerText.includes('Chave de acesso')); return d ? Array.from(d.querySelectorAll('dt')).map(x => x.innerText.trim()) : []; })()") or []


def valor_da_ficha(rotulo):
    return (js("(() => { const dt = Array.from((Array.from(document.querySelectorAll('main dl')).find(x => x.innerText.includes('Chave de acesso')) || document).querySelectorAll('dt')).find(x => x.innerText.trim() === " + repr(rotulo) + "); return dt && dt.nextElementSibling ? dt.nextElementSibling.innerText : null; })()") or "").replace(NBSP, " ")


def nota_pela_api(nid):
    r = api("GET", "/api/v1/emporio/received-invoices/" + nid)
    return (r or {}).get("body", {}).get("data") if r else None


def mascara(d):
    """O CNPJ como vem impresso na nota: 00.000.000/0000-00."""
    return d[:2] + "." + d[2:5] + "." + d[5:8] + "/" + d[8:12] + "-" + d[12:]


def trocar_digito(c):
    return c[:43] + str((int(c[43]) + 1) % 10)


def com_espacos(c):
    return " ".join(c[i:i + 4] for i in range(0, len(c), 4))


def quadro_da_chave():
    return (js("(() => { const q = document.querySelector('[role=dialog] dl[aria-label=\"O que a chave diz\"]'); return q ? q.innerText : ''; })()") or "").replace(NBSP, " ")


def quadro_do_servidor():
    """Aguarda o POST: o painel fecha e a ficha da nota nova abre."""
    return bool(esperar(lambda: id_da_ficha() != "", 90))


def preencher_item(descricao="Parafuso ND", cfop="1102", unidade="UN", qtd="10", unitario="5,00"):
    preencher_rot("Descrição", descricao)
    preencher_rot("CFOP", cfop)
    preencher_rot("Unidade", unidade)
    preencher_rot("Quantidade", qtd)
    preencher_rot("Valor unitário (R$)", unitario)


def toast():
    return tudo()


def abrir_lancar():
    clicar("Lançar")
    esperar(lambda: painel_aberto() and "Itens da nota" in painel(), 40)
    time.sleep(1.5)
    return painel_aberto()


def gatilho_texto(aria):
    return (js("(() => { const b = Array.from(document.querySelectorAll('button[role=combobox]')).find(x => x.getAttribute('aria-label') === " + repr(aria) + "); return b ? b.innerText : 'SEM GATILHO'; })()") or "").replace(NBSP, " ").strip()


def escolher_na_lista(aria, opcao):
    gatilho = "Array.from(document.querySelectorAll('button[role=combobox]')).find(b => b.getAttribute('aria-label') === " + repr(aria) + ")"
    aberto = _abrir_select(gatilho)
    if aberto != "ABERTO":
        return aberto
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === " + repr(opcao) + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def valor_aria(aria):
    return js("(() => { const el = Array.from(document.querySelectorAll('input')).find(x => x.getAttribute('aria-label') === " + repr(aria) + "); return el ? el.value : 'SEM CAMPO'; })()")


def reais(texto):
    m = re.search(r"R\$\s*(-?[\d.]+),(\d{2})", texto.replace(NBSP, " "))
    return int(m.group(1).replace(".", "")) * 100 + int(m.group(2)) if m else None


def contas_da_nota():
    linhas = js("(() => { const t = Array.from(document.querySelectorAll('main table')).find(x => x.innerText.toLowerCase().includes('conta a pagar')); if (!t) return []; return Array.from(t.querySelectorAll('tbody tr')).map(r => Array.from(r.querySelectorAll('td')).map(c => c.innerText)); })()") or []
    return [[c[0], c[1], reais(c[2]), c[3]] for c in linhas]


def foto(nome):
    """Uma foto da janela (para olhar depois). Sem TIBE_FOTOS, nao grava."""
    if not FOTOS:
        return
    os.makedirs(FOTOS, exist_ok=True)
    dados = cdp("Page.captureScreenshot", format="png")["data"]
    with open(os.path.join(FOTOS, nome + ".png"), "wb") as f:
        f.write(base64.b64decode(dados))


def rolar_painel_ate_o_fim():
    js("(() => { const d = document.querySelector('[role=dialog]'); const h = d && Array.from(d.querySelectorAll('h3')).find(x => x.innerText.trim() === 'Transporte e anotação'); if (h) h.scrollIntoView({ block: 'start' }); })()")
    time.sleep(0.6)


def escolher_arquivos(subpasta, nomes):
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


def confirmacao(titulo):
    return (js("(() => { const d = Array.from(document.querySelectorAll('[role=dialog]')).find(x => x.innerText.includes(" + repr(titulo) + ")); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def clicar_na_confirmacao(titulo, rotulo):
    return bool(js("(() => { const d = Array.from(document.querySelectorAll('[role=dialog]')).find(x => x.innerText.includes(" + repr(titulo) + ")); if (!d) return false; const b = Array.from(d.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def linhas_do_lote():
    bruto = js("JSON.stringify(Array.from(document.querySelectorAll('[role=dialog] ul[data-lote=resultado] > li')).map(li => { const a = li.querySelector('a'); return { nome: li.querySelector('span').innerText.trim(), sit: li.getAttribute('data-situacao'), texto: li.innerText.replace(/\\u00a0/g, ' '), href: a ? a.getAttribute('href') : '' }; }))")
    return {l["nome"]: l for l in json.loads(bruto or "[]")}


# --- 0 ---------------------------------------------------------------------------------
passo("0. Entrar como Financeiro e abrir Notas recebidas")
entrar("fin")
ir("/emporio/compras/notas")
confere("a tela abre vazia (cenario limpo)", titulo_da_tela() == "Notas recebidas" and js("document.querySelectorAll('main tbody tr').length") == 0, texto_principal(200))
confere("a tela tem o botao Lancar nota impressa", tem_botao("Lançar nota impressa"), "")

# --- 1 ---------------------------------------------------------------------------------
passo("1. Lancar nota impressa: chave bipada e digitada, e as recusas embaixo dos campos")
confere("o painel abre", abrir_painel("Lançar nota impressa", "Chave de acesso"), painel()[:200])
confere("a tela mostra a dica de que pode digitar com espacos", "Pode ser com espaços" in painel(), painel()[:300])
confere("a empresa unica ja vem escolhida", "ND Empresa" in painel(), painel()[:500])
# C03: no computador, o rotulo "Outras despesas (R$)" fica numa linha so, da altura do "Frete (R$)".
def altura_do_rotulo(rotulo):
    return js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l ? Math.round(l.getBoundingClientRect().height) : -1; })()")


h_frete, h_outras = altura_do_rotulo("Frete (R$)"), altura_do_rotulo("Outras despesas (R$)")
confere("C03: o rotulo Outras despesas (R$) tem a mesma altura do rotulo Frete (R$), no computador", js("window.innerWidth") >= 640 and h_frete > 0 and h_frete == h_outras, "largura %s, Frete %s px, Outras despesas %s px" % (js("window.innerWidth"), h_frete, h_outras))
confere("sem chave, nao ha o quadro 'O que a chave diz'", quadro_da_chave() == "", quadro_da_chave())

preencher("Chave de acesso", K1)
confere("chave BIPADA (sem espacos): o quadro aparece com o emitente, a nota e o mes", bool(esperar(lambda: "nº 8001, série 1" in quadro_da_chave(), 10)) and "Emitente:" in quadro_da_chave() and "12/2026" in quadro_da_chave(), quadro_da_chave())
quadro_bipado = quadro_da_chave()
preencher("Chave de acesso", "")
preencher("Chave de acesso", com_espacos(K1))
confere("chave DIGITADA (com espacos): o quadro e o mesmo", bool(esperar(lambda: quadro_da_chave() == quadro_bipado and quadro_bipado != "", 10)), quadro_da_chave())
confere("o campo guarda os espacos como foram digitados", valor_do_campo("Chave de acesso") == com_espacos(K1), valor_do_campo("Chave de acesso"))
confere("a chave nova (sem fornecedor) pede o nome do fornecedor", tem_campo("Nome do fornecedor"), "")
confere("nao e nota avulsa: nao ha o campo do CNPJ de quem vendeu", not tem_campo("CNPJ ou CPF de quem vendeu"), "")

# Os quatro campos de transporte e a anotacao estao no painel e sao opcionais.
confere("o painel traz a secao Transporte e anotacao, 'Tudo opcional'", "Transporte e anotação" in painel() and "Tudo opcional" in painel(), "")
confere("e nenhum dos quatro campos e obrigatorio (sem asterisco no rotulo)", not js("Array.from(document.querySelectorAll('[role=dialog] label')).filter(l => ['Transportadora','CNPJ ou CPF da transportadora','Frete por conta de','Anotação'].includes(l.innerText.replace('*','').trim())).some(l => l.innerText.includes('*'))"), "")

# digito da chave trocado + o resto vazio: tudo recusado de uma vez, com o foco na chave
preencher("Chave de acesso", trocar_digito(K1))
enviar_painel()
confere("digito trocado: a frase da chave fica embaixo do campo", bool(esperar(lambda: erro_do_campo("Chave de acesso") == F_RUIM, 20)), erro_do_campo("Chave de acesso"))
confere("e o foco foi para a chave", bool(esperar(lambda: foco_no_campo("Chave de acesso"), 10)), js("document.activeElement && document.activeElement.id"))
confere("o resto recusa tambem, cada um no seu campo (data, nome, itens)", erro_do_campo("Data de emissão") != "" and erro_do_campo("Nome do fornecedor") != "" and erro_do_campo("Itens") != "", [erro_do_campo("Data de emissão"), erro_do_campo("Nome do fornecedor"), erro_do_campo("Itens")])
confere("nada foi para o rodape do painel (a frase da chave aparece uma vez)", painel().count(F_RUIM) == 1, painel()[-300:])

preencher("Chave de acesso", com_espacos(K1))
confere("digitar a chave certa limpa a recusa dela", bool(esperar(lambda: erro_do_campo("Chave de acesso") == "", 10)), erro_do_campo("Chave de acesso"))
preencher("Nome do fornecedor", NOME_F1)
preencher("Data de emissão", "2027-01-15")
preencher_item()
confere("o valor do item sai da quantidade vezes o unitario (50,00)", valor_rot("Valor do item (R$)") == "50,00", valor_rot("Valor do item (R$)"))
preencher("Frete (R$)", "5,00")
preencher("Desconto (R$)", "2,00")
confere("o total calculado ao vivo e R$ 53,00", bool(esperar(lambda: "Total calculado: R$ 53,00" in painel(), 10)), painel()[-900:])

enviar_painel()
confere("data futura: a recusa do servidor fica embaixo da Data de emissao", bool(esperar(lambda: erro_do_campo("Data de emissão") == F_FUTURO, 40)), erro_do_campo("Data de emissão"))
confere("e o foco vai para a data", bool(esperar(lambda: foco_no_campo("Data de emissão"), 10)), js("document.activeElement && document.activeElement.id"))
confere("a frase nao foi para o rodape", painel().count(F_FUTURO) == 1, "")
preencher("Data de emissão", "2026-12-10")
preencher("Total impresso na nota (para conferir)", "60,00")
enviar_painel()
r = esperar(lambda: erro_do_campo("Total impresso na nota (para conferir)"), 40)
confere("total impresso diferente: a recusa diz os dois totais, no campo", bool(r) and "R$ 60,00" in r and "R$ 53,00" in r, r)
confere("e o foco vai para o total impresso", bool(esperar(lambda: foco_no_campo("Total impresso na nota (para conferir)"), 10)), js("document.activeElement && document.activeElement.id"))
preencher("Total impresso na nota (para conferir)", "53,00")

clicar("Adicionar parcela")
clicar("Adicionar parcela")
time.sleep(0.6)
preencher_rot("Vencimento", "2027-01-10", 0)
preencher_rot("Valor (R$)", "26,50", 0)
preencher_rot("Vencimento", "2027-02-10", 1)
preencher_rot("Valor (R$)", "20,00", 1)
enviar_painel()
r = esperar(lambda: erro_do_campo("Parcelas (duplicatas)"), 40)
confere("parcelas que nao somam: a recusa diz R$ 46,50 e R$ 53,00, embaixo do campo Parcelas", bool(r) and "R$ 46,50" in r and "R$ 53,00" in r, r)
confere("e o foco vai para as parcelas", bool(esperar(lambda: js("(document.activeElement && document.activeElement.id) === document.getElementById(Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.includes('Parcelas (duplicatas)')).htmlFor).id"), 10)), js("document.activeElement && document.activeElement.id"))
foto("painel-recusa")
preencher_rot("Valor (R$)", "26,50", 1)

# --- 2 ---------------------------------------------------------------------------------
passo("2. Guardar a nota com os quatro campos de transporte e a anotacao VAZIOS")
js("(() => { window.__vi = false; new MutationObserver(() => { if (document.body.innerText.includes('Nota guardada.')) window.__vi = true; }).observe(document.body, { childList: true, subtree: true, characterData: true }); return true; })()")
posts = js("(() => { window.__posts = []; if (!window.__f0) window.__f0 = window.fetch; window.fetch = (u, o) => { if (String(u).includes('received-invoices/manual') && o && o.method === 'POST') { return window.__f0(u, o).then(r => { window.__posts.push(r.status); return r; }); } return window.__f0(u, o); }; return true; })()")
enviar_painel()
confere("o POST da nota digitada devolve 201", bool(esperar(lambda: js("window.__posts && window.__posts[0]") == 201, 90)), js("window.__posts"))
confere("a ficha da nota abre", quadro_do_servidor(), js("location.pathname"))
ID1 = id_da_ficha()
confere("o aviso 'Nota guardada.' apareceu (visto por um observador, porque some em poucos segundos)", js("window.__vi") is True, js("window.__vi"))
esperar(lambda: "NF 8001" in pagina(), 60)
t = pagina()
confere("a ficha e a NF 8001, serie 1, Pendente e com o selo Digitada", "NF 8001, série 1" in t and "Pendente" in t and "Digitada" in t, t[:300])
confere("o aviso do cancelamento e o da origem digitada (nao conferiu com a Receita)", AVISO_DIGITADA_CANCELAMENTO in t, t[:400])
confere("e NAO traz a frase da assinatura nem a da autorizacao", AVISO_GERAL not in t and AVISO_SEM_ASSINATURA_CANCELAMENTO not in t, t[:400])
confere("a faixa diz que foi digitada a partir da nota impressa", "Esta nota foi digitada a partir da nota impressa." in t, "")
rot = rotulos_da_ficha()
confere("a ficha NAO tem as linhas Autorizacao nem Arquivo", "Autorização" not in rot and "Arquivo" not in rot, rot)
confere("diz 'Digitada por' (e nao 'Importada por')", "Digitada por" in rot and "Importada por" not in rot, rot)
confere("sem transportadora nem frete preenchidos, as duas linhas nao aparecem", "Transportadora" not in rot and "Frete" not in rot, rot)
confere("a anotacao diz 'Sem anotacao.' e o botao Editar anotacao existe", "Sem anotação." in t and tem_botao("Editar anotação"), "")
confere("o fornecedor novo foi criado com o nome e o CNPJ da chave", NOME_F1 in t and re.search(r"22\.334\.455/0001-\d\d", t) is not None, t[:900])
confere("os totais batem: frete 5,00, desconto 2,00, total 53,00", "Frete R$ 5,00" in t.replace("\n", " ") and "Desconto R$ 2,00" in t.replace("\n", " ") and "Total da nota R$ 53,00" in t.replace("\n", " "), t[-700:])
confere("duas duplicatas de 26,50", t.count("R$ 26,50") >= 2, "")
n = nota_pela_api(ID1) or {}
confere("a API diz origin=digitada e os quatro campos vazios (nulos)", n.get("origin") == "digitada" and not n.get("carrier_name") and not n.get("carrier_document") and not n.get("freight_payer") and not n.get("notes"), {k: n.get(k) for k in ("origin", "carrier_name", "carrier_document", "freight_payer", "notes", "file_name", "protocol")})
foto("ficha-digitada-desktop")

ir("/emporio/compras/notas")
l = linha_da_lista("8001")
confere("a lista mostra a nota com o selo Digitada e a situacao Pendente", "Digitada" in l and "Pendente" in l and NOME_F1 in l, l)

# --- 3 ---------------------------------------------------------------------------------
passo("3. Lancar a nota digitada pelo painel: a compra e as contas a pagar")
ir("/emporio/compras/notas/" + ID1)
confere("a nota digitada pendente oferece o botao Lancar", tem_botao("Lançar"), "")
confere("o painel Lancar abre", abrir_lancar(), painel()[:200])
confere("o item vem como Mercadoria para revenda (CFOP 1102)", gatilho_texto("Destino do item 1") == "Mercadoria para revenda", gatilho_texto("Destino do item 1"))
if tem_campo("Loja"):
    escolher("Loja", "ND Loja Norte")
confere("liga o item ao Parafuso ND", escolher_produto(1, "Parafuso ND") is True, "")
confere("as parcelas nascem das duplicatas digitadas (26,50 e 26,50)", valor_aria("Valor da parcela 1") == "26,50" and valor_aria("Valor da parcela 2") == "26,50", [valor_aria("Valor da parcela 1"), valor_aria("Valor da parcela 2")])
t = painel()
print("   painel Lancar (fim): " + t[-420:].replace("\n", " | "))
enviar_painel()
confere("a nota vira Lancada: Compra", bool(esperar(lambda: (not painel_aberto()) and "Lançada: Compra" in pagina(), 90)), pagina()[:300])
t = pagina()
confere("'O que a nota gerou' traz a loja, quem lancou e a compra", "O que a nota gerou" in t and "ND Loja Norte" in t and "ND Financeiro" in t and "Compra" in t, t[:900])
contas = contas_da_nota()
confere("duas contas a pagar que somam R$ 53,00, cada uma A pagar", len(contas) == 2 and sum(c[2] or 0 for c in contas) == 5300 and all(c[3] == "A pagar" for c in contas), contas)
confere("os vencimentos sao os digitados (10/01/2027 e 10/02/2027)", sorted(c[1] for c in contas) == ["10/01/2027", "10/02/2027"], contas)
confere("a ficha lancada mantem o aviso da origem digitada", AVISO_DIGITADA_CANCELAMENTO in t, "")
foto("ficha-lancada")

# --- 4 ---------------------------------------------------------------------------------
passo("4. Outra nota do mesmo fornecedor, com transportadora, frete e anotacao")
ir("/emporio/compras/notas")
abrir_painel("Lançar nota impressa", "Chave de acesso")
preencher("Chave de acesso", K2)
confere("o fornecedor e achado pelo CNPJ da chave", bool(esperar(lambda: ("Fornecedor: " + NOME_F1) in painel(), 20)), painel()[:900])
confere("e o campo do nome do fornecedor some", not tem_campo("Nome do fornecedor"), "")
preencher("Data de emissão", "2026-12-11")
preencher_item(descricao="Combustivel ND", cfop="1653", qtd="1", unitario="20,00")
preencher("Transportadora", TRANSPORTADORA)
preencher("CNPJ ou CPF da transportadora", mascara(CH["transportadora"]))
confere("escolhe 'Por conta do emitente (CIF)' em Frete por conta de", escolher("Frete por conta de", "Por conta do emitente (CIF)") is True, "")
preencher("Anotação", "Conferir o prazo de entrega ND")
enviar_painel()
confere("a nota abre na ficha", quadro_do_servidor(), js("location.pathname"))
ID2 = id_da_ficha()
esperar(lambda: "NF 8002" in pagina(), 60)
rot = rotulos_da_ficha()
confere("a ficha tem Transportadora e Frete", "Transportadora" in rot and "Frete" in rot, rot)
confere("a transportadora mostra o nome", TRANSPORTADORA in valor_da_ficha("Transportadora"), valor_da_ficha("Transportadora"))
confere("o frete mostra 'Por conta do emitente (CIF)'", valor_da_ficha("Frete") == "Por conta do emitente (CIF)", valor_da_ficha("Frete"))
confere("a anotacao aparece na ficha", "Conferir o prazo de entrega ND" in pagina(), "")
n = nota_pela_api(ID2) or {}
confere("a API guarda a transportadora, o documento (so digitos), o frete e a anotacao", n.get("carrier_name") == TRANSPORTADORA and n.get("carrier_document") == CH["transportadora"] and n.get("freight_payer") == "emitente" and n.get("notes") == "Conferir o prazo de entrega ND", {k: n.get(k) for k in ("carrier_name", "carrier_document", "freight_payer", "notes")})

# --- 5 ---------------------------------------------------------------------------------
passo("5. Nota avulsa (serie 895): o CNPJ de quem vendeu")
ir("/emporio/compras/notas")
abrir_painel("Lançar nota impressa", "Chave de acesso")
confere("antes da chave, nao ha o campo do CNPJ de quem vendeu", not tem_campo("CNPJ ou CPF de quem vendeu"), "")
preencher("Chave de acesso", K3)
confere("com a chave avulsa, o campo 'CNPJ ou CPF de quem vendeu' aparece", bool(esperar(lambda: tem_campo("CNPJ ou CPF de quem vendeu"), 10)), painel()[:600])
confere("o quadro diz que o CNPJ da chave e o da Fazenda", "CNPJ na chave (da Fazenda):" in quadro_da_chave(), quadro_da_chave())
preencher("Data de emissão", "2026-12-12")
preencher_item(descricao="Item avulso ND")
enviar_painel()
confere("sem o CNPJ de quem vendeu: a recusa cai embaixo do campo", bool(esperar(lambda: erro_do_campo("CNPJ ou CPF de quem vendeu") == F_AVULSA, 20)), erro_do_campo("CNPJ ou CPF de quem vendeu"))
confere("e o foco vai para esse campo (e nao para o da chave)", bool(esperar(lambda: foco_no_campo("CNPJ ou CPF de quem vendeu"), 10)), js("document.activeElement && document.activeElement.id"))
confere("a frase nao foi para o rodape", painel().count(F_AVULSA) == 1, "")
preencher("CNPJ ou CPF de quem vendeu", CH["f3"])
confere("com o CNPJ valido, a recusa some", bool(esperar(lambda: erro_do_campo("CNPJ ou CPF de quem vendeu") == "", 10)), "")
preencher("Nome do fornecedor", NOME_F3)
enviar_painel()
confere("a nota avulsa abre na ficha", quadro_do_servidor(), js("location.pathname"))
ID3 = id_da_ficha()
esperar(lambda: "NF 8003" in pagina(), 60)
n = nota_pela_api(ID3) or {}
confere("a nota guardada tem o fornecedor de quem vendeu, NAO o CNPJ da Fazenda da chave", n.get("emitter_document") == CH["f3"] and n.get("emitter_document") != CH["fazenda"], {k: n.get(k) for k in ("emitter_document", "origin")})
confere("a ficha mostra o nome e o CNPJ de quem vendeu", NOME_F3 in pagina() and re.search(r"33\.445\.566/0001-\d\d", pagina()) is not None and "44.556.655" not in pagina().split("Chave de acesso")[0], pagina()[:700])

# --- 6 ---------------------------------------------------------------------------------
passo("6. XML remontado (sem assinatura) com transp e infAdic: aceitar, Nao conferida, transportadora e informacoes")
ir("/emporio/compras/notas")
abrir_painel("Importar XML", "Arquivo XML da nota")
confere("o painel de importar abre", painel_aberto(), "")
confere("a dica fala do XML remontado por site de consulta", "NF-e remontada por site de consulta entra como nota não conferida" in painel(), painel()[:500])
confere("escolhe o arquivo remontado", escolher_arquivos("unica", ["remontada-transporte.xml"]) is True, "")
enviar_painel()
confere("sem a assinatura: o bloco do aceite aparece com o botao Aceitar sem a assinatura", bool(esperar(lambda: "Aceitar sem a assinatura" in painel() and "remontado por um site de consulta" in painel(), 60)), painel()[:700])
confere("a recusa fica embaixo do campo do arquivo, uma vez so (nao no rodape)", erro_do_campo("Arquivo XML da nota") != "", erro_do_campo("Arquivo XML da nota"))
clicar("Aceitar sem a assinatura")
confere("a confirmacao abre", bool(esperar(lambda: confirmacao(TITULO_ACEITE) != "", 10)), painel()[:200])
confere("a confirmacao diz que fica 'Nao conferida' e que o Historico guarda quem aceitou", "Não conferida" in confirmacao(TITULO_ACEITE) and "Histórico guarda que foi você quem aceitou" in confirmacao(TITULO_ACEITE), confirmacao(TITULO_ACEITE))
clicar_na_confirmacao(TITULO_ACEITE, "Aceitar sem a assinatura")
confere("o aceite leva a ficha da nota", quadro_do_servidor(), js("location.pathname"))
ID4 = id_da_ficha()
esperar(lambda: "NF 8101" in pagina(), 60)
t = pagina()
confere("a ficha tem o selo Nao conferida e a situacao Pendente", "NF 8101, série 1" in t and "Não conferida" in t and "Pendente" in t, t[:300])
confere("a faixa diz que o XML foi remontado e quem aceitou (ND Financeiro)", "o XML foi remontado por um site de consulta" in t and "Quem aceitou a nota assim foi ND Financeiro." in t, t[:700])
confere("o aviso do cancelamento e o da origem sem assinatura (confere a autorizacao)", AVISO_SEM_ASSINATURA_CANCELAMENTO in t and AVISO_GERAL not in t and AVISO_DIGITADA_CANCELAMENTO not in t, t[:400])
rot = rotulos_da_ficha()
confere("a ficha tem Autorizacao e Arquivo (veio de XML) e 'Importada por'", "Autorização" in rot and "Arquivo" in rot and "Importada por" in rot, rot)
confere("a transportadora vem do XML (nome e CNPJ)", "Transportadora Remontada ND" in valor_da_ficha("Transportadora") and re.search(r"66\.778\.855/0001-\d\d", valor_da_ficha("Transportadora")) is not None, valor_da_ficha("Transportadora"))
confere("o frete vem do XML: 'Por conta do destinatario (FOB)'", valor_da_ficha("Frete") == "Por conta do destinatário (FOB)", valor_da_ficha("Frete"))
confere("o bloco 'Informacoes da nota' traz o texto do infAdic", "Informações da nota" in t and "Entrega combinada com o motorista ND" in t, t[-900:])
confere("a anotacao propria esta vazia", "Sem anotação." in t, "")
n = nota_pela_api(ID4) or {}
confere("a API diz origin=xml_sem_assinatura e quem aceitou", n.get("origin") == "xml_sem_assinatura" and bool(n.get("signature_accepted_by")), {k: n.get(k) for k in ("origin", "signature_accepted_by", "carrier_name", "freight_payer")})
ir("/emporio/compras/notas")
l = linha_da_lista("8101")
confere("a lista mostra 'Nao conferida' na linha da 8101", "Não conferida" in l and "Pendente" in l, l)

# --- 7 ---------------------------------------------------------------------------------
passo("7. Editar anotacao numa nota LANCADA e persistir depois de recarregar; o Vendedor nao chega")
ir("/emporio/compras/notas/" + ID1)
confere("a nota 8001 esta Lancada", "Lançada: Compra" in pagina(), pagina()[:200])
confere("o botao Editar anotacao existe na lancada", tem_botao("Editar anotação"), "")
clicar("Editar anotação")
esperar(lambda: painel_aberto() and tem_campo("Anotação"), 20)
time.sleep(0.6)
confere("o painel Editar anotacao abre vazio", painel_aberto() and valor_do_campo("Anotação") == "", valor_do_campo("Anotação"))
preencher("Anotação", "Pagar so depois de conferir o romaneio ND")
enviar_painel()
confere("o painel fecha depois de guardar", bool(esperar(lambda: not painel_aberto(), 40)), painel()[:200])
confere("a anotacao aparece na ficha", bool(esperar(lambda: "Pagar so depois de conferir o romaneio ND" in pagina(), 30)), pagina()[-500:])
ir("/emporio/compras/notas/" + ID1)
confere("DEPOIS DE RECARREGAR a anotacao continua la", "Pagar so depois de conferir o romaneio ND" in pagina() and "Sem anotação." not in pagina(), pagina()[-500:])
confere("a nota continua Lancada (editar a anotacao nao mexeu em mais nada)", "Lançada: Compra" in pagina() and len(contas_da_nota()) == 2, contas_da_nota())
n = nota_pela_api(ID1) or {}
confere("a API tem a anotacao", n.get("notes") == "Pagar so depois de conferir o romaneio ND", n.get("notes"))

entrar("vend")
ir("/emporio/compras/notas/" + ID1)
confere("o Vendedor nao chega a ficha: e levado para /emporio", js("location.pathname") == "/emporio", js("location.pathname"))
r = api("PATCH", "/api/v1/emporio/received-invoices/" + ID1, {"notes": "invasao"})
confere("e a rota recusa o Vendedor na anotacao (403)", (r or {}).get("status") == 403, r)

# --- 8 ---------------------------------------------------------------------------------
passo("8. O lote: um remontado, um assinado e dois de outro CNPJ")
entrar("fin")
confere("a anotacao do Financeiro seguiu intacta depois da tentativa do Vendedor", (nota_pela_api(ID1) or {}).get("notes") == "Pagar so depois de conferir o romaneio ND", "")
ir("/emporio/compras/notas")
abrir_painel("Importar XML", "Arquivo XML da nota")
confere("escolhe os quatro arquivos", escolher_arquivos("lote", ["remontada-lote.xml", "assinada-lote.xml", "outro-cnpj-a.xml", "outro-cnpj-b.xml"]) is True, "")
enviar_painel()
confere("o lote termina (resumo na tela)", bool(esperar(lambda: re.search(r"^\d+ ", painel(), re.M) is not None and "Parar" not in painel() and len(linhas_do_lote()) == 4 and all(l["sit"] not in ("esperando",) for l in linhas_do_lote().values()), 120)), painel()[:500])
ls = linhas_do_lote()
print("   linhas do lote: " + str({k: v["sit"] for k, v in ls.items()}))
confere("o remontado vira 'Nao conferida' na linha", ls.get("remontada-lote.xml", {}).get("sit") == "nao_conferida" and "Não conferida" in ls.get("remontada-lote.xml", {}).get("texto", ""), ls.get("remontada-lote.xml"))
confere("o assinado vira Importada", ls.get("assinada-lote.xml", {}).get("sit") == "importada", ls.get("assinada-lote.xml"))
confere("os dois de outro CNPJ ficam Recusada", ls.get("outro-cnpj-a.xml", {}).get("sit") == "recusada" and ls.get("outro-cnpj-b.xml", {}).get("sit") == "recusada", [ls.get("outro-cnpj-a.xml"), ls.get("outro-cnpj-b.xml")])
confere("o botao 'Aceitar a nota nao conferida' aparece", tem_botao("Aceitar a nota não conferida"), painel()[:900])
confere("o aviso do aceite do lote diz que cada nota fica nao conferida", "Cada nota fica marcada como não conferida" in painel(), "")
confere("NAO ha o botao das nao oficiais (um aceite nao libera o outro)", not any(tem_botao(r) for r in ("Aceitar a nota não oficial", "Aceitar as 0 não oficiais")), "")
confere("o aviso das empresas aparece UMA vez so (apesar de duas recusas de CNPJ)", painel().count("Estas são as empresas desta conta:") == 1, painel().count("Estas são as empresas desta conta:"))
confere("o aviso lista a empresa da conta e para onde corrigir", "ND Empresa (" in painel() and "Configurações > Empresas" in painel(), "")
foto("lote-antes-do-aceite")
clicar("Aceitar a nota não conferida")
confere("a confirmacao do lote abre e cita o arquivo", bool(esperar(lambda: "remontada-lote.xml" in confirmacao(TITULO_ACEITE_LOTE), 10)), confirmacao(TITULO_ACEITE_LOTE))
clicar_na_confirmacao(TITULO_ACEITE_LOTE, "Aceitar a nota não conferida")
ok_aceite = esperar(lambda: linhas_do_lote().get("remontada-lote.xml", {}).get("sit") == "importada", 90)
ls = linhas_do_lote()
print("   linhas depois do aceite: " + str({k: v["sit"] for k, v in ls.items()}))
confere("depois do aceite a linha do remontado vira Importada e o botao some", bool(ok_aceite) and not tem_botao("Aceitar a nota não conferida"), ls.get("remontada-lote.xml"))
fechar_painel()
ir("/emporio/compras/notas")
confere("a lista tem o remontado com 'Nao conferida' e o assinado sem selo", "Não conferida" in linha_da_lista("8201") and "Não conferida" not in linha_da_lista("8202") and "Digitada" not in linha_da_lista("8202"), [linha_da_lista("8201"), linha_da_lista("8202")])
confere("e a lista mostra os selos de origem juntos: Digitada (8001) e Nao conferida (8101)", "Digitada" in linha_da_lista("8001") and "Não conferida" in linha_da_lista("8101"), "")

# --- 9 ---------------------------------------------------------------------------------
passo("9. Bipar em Compras com chave sem nota: Dono, Gerente geral e Vendedor da loja")


def bipar_sem_nota(chave):
    ir("/emporio/compras")
    ok = abrir_painel("Bipar nota", "Chave de acesso")
    preencher("Chave de acesso", chave)
    enviar_painel()
    esperar(lambda: erro_do_campo("Chave de acesso") != "", 40)
    time.sleep(0.8)
    return ok


for quem, nome in (("dono", "Dono"), ("ger", "Gerente geral")):
    entrar(quem)
    confere(nome + ": o painel Bipar a nota abre", bipar_sem_nota(com_espacos(K9)), painel()[:200])
    confere(nome + ": a recusa C3 de Compras embaixo do campo", erro_do_campo("Chave de acesso") == F_C3_COMPRAS, erro_do_campo("Chave de acesso"))
    confere(nome + ": o paragrafo novo diz importar o XML ou lancar a nota a mao", P_DONO in painel(), painel()[:700])
    confere(nome + ": a frase velha ('lance a compra a mao em Nova compra') nao aparece mais", "Nova compra" not in painel(), "")
    confere(nome + ": o botao 'Lancar esta nota a mao' aparece", tem_link("Lançar esta nota à mão"), painel()[-300:])
    foto("bipar-" + quem)
    js("(() => { const a = Array.from(document.querySelectorAll('a')).find(x => x.innerText.trim() === 'Lançar esta nota à mão'); if (a) a.click(); })()")
    confere(nome + ": o botao leva a lista das notas com ?digitar=<chave>", bool(esperar(lambda: caminho() == "/emporio/compras/notas?digitar=" + K9, 60)), caminho())
    confere(nome + ": e o painel Lancar nota impressa ja abre", bool(esperar(lambda: painel_aberto() and tem_campo("Chave de acesso") and "Lançar nota impressa" in painel(), 60)), painel()[:200])
    confere(nome + ": com a chave preenchida, sem espacos", bool(esperar(lambda: valor_do_campo("Chave de acesso") == K9, 20)), valor_do_campo("Chave de acesso"))
    confere(nome + ": o quadro da chave ja mostra a nota 8009", bool(esperar(lambda: "nº 8009, série 1" in quadro_da_chave(), 20)), quadro_da_chave())

entrar("vend")
confere("Vendedor da loja: o painel Bipar a nota abre", bipar_sem_nota(com_espacos(K9)), painel()[:200])
confere("Vendedor da loja: a recusa C3 de Compras embaixo do campo", erro_do_campo("Chave de acesso") == F_C3_COMPRAS, erro_do_campo("Chave de acesso"))
confere("Vendedor da loja le a orientacao 'Peca ao escritorio (Financeiro, Gerente geral ou Dono)...'", P_VENDEDOR in painel(), painel()[:700])
confere("Vendedor da loja NAO ve o botao Lancar esta nota a mao", not tem_link("Lançar esta nota à mão") and not tem_botao("Lançar esta nota à mão"), "")
fechar_painel()

# A chave que nao e de verdade nao abre o painel sozinha.
entrar("fin")
ir("/emporio/compras/notas?digitar=123abc")
confere("?digitar com chave invalida nao abre o painel", not painel_aberto(), caminho())

# --- 11 --------------------------------------------------------------------------------
passo("11. Pela tela Compras: Lancar nota impressa, com NCM (Q655, Q656)")
F_NCM = "Item 1: o NCM tem 8 números."


def recusa_do_ncm(valor):
    """Digita o NCM, espera a recusa anterior sumir (senao a velha passaria pela nova) e envia."""
    preencher_rot("NCM", valor)
    if not esperar(lambda: erro_do_campo("Itens") == "", 10):
        return "A RECUSA ANTERIOR NAO SUMIU"
    enviar_painel()
    esperar(lambda: erro_do_campo("Itens") != "", 30)
    return erro_do_campo("Itens")


entrar("fin")
ir("/emporio/compras")
confere_quando("a tela Compras tem o botao Lancar nota impressa", lambda: tem_botao("Lançar nota impressa"), detalhe=lambda: texto_principal(200))
foto("compras-cabecalho")
confere("o painel abre com Chave de acesso", abrir_painel("Lançar nota impressa", "Chave de acesso") and tem_campo("Chave de acesso"), painel()[:200])
preencher("Chave de acesso", CH["k11"])
confere_quando("o fornecedor da chave ja e conhecido", lambda: ("Fornecedor: " + NOME_F1) in painel(), detalhe=lambda: painel()[:600])
preencher("Data de emissão", "2026-12-13")
preencher_item(descricao="Milho ND")
r = recusa_do_ncm("1005901")
confere("NCM com 7 numeros: a recusa aparece no quadro Itens", r == F_NCM, r)
r = recusa_do_ncm("1005.90.101")
confere("NCM com 9 numeros e pontos (1005.90.101): a recusa aparece no quadro Itens", r == F_NCM, r)
preencher_rot("NCM", "1005.90.10")
confere("o campo NCM guarda os pontos como foram digitados", valor_rot("NCM") == "1005.90.10", valor_rot("NCM"))
js("(() => { const l = " + (_ROT % (repr("NCM"), 0)) + "; if (l) l.scrollIntoView({ block: 'center' }); })()")
foto("compras-nota-impressa")
enviar_painel()
confere("NCM com pontos (1005.90.10): a nota e guardada", quadro_do_servidor(), [js("location.pathname"), erro_do_campo("Itens")])


def ncm_na_ficha():
    """A celula da coluna NCM na tabela Itens da ficha."""
    return js("(() => { const t = Array.from(document.querySelectorAll('main table')).find(x => Array.from(x.querySelectorAll('thead th')).some(h => h.textContent.trim() === 'NCM')); if (!t) return 'SEM TABELA'; const n = Array.from(t.querySelectorAll('thead th')).findIndex(h => h.textContent.trim() === 'NCM'); const tr = t.querySelector('tbody tr'); return tr ? tr.children[n].textContent.trim() : 'SEM LINHA'; })()")


confere_quando("a ficha da nota mostra NCM 10059010", lambda: "NF 8011" in pagina() and ncm_na_ficha() == "10059010", detalhe=ncm_na_ficha)

# --- 10 --------------------------------------------------------------------------------
passo("10. No celular (390x844): o painel de lancar nota impressa e a ficha")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
time.sleep(1.0)
ir("/emporio/compras/notas")
abrir_painel("Lançar nota impressa", "Chave de acesso")
preencher("Chave de acesso", com_espacos(K9))
preencher("Nome do fornecedor", "ND Fornecedor Celular Ltda")
preencher("Data de emissão", "2026-12-10")
preencher_item(descricao="Item do celular ND")
time.sleep(1.0)
m = js("(() => { const d = document.querySelector('[role=dialog]'); const b = d.getBoundingClientRect(); const todos = Array.from(d.querySelectorAll('*')).filter(e => e.getBoundingClientRect().right > window.innerWidth + 1 && e.getBoundingClientRect().width > 0).map(e => e.tagName + ':' + (e.innerText || '').slice(0, 20)); return { largura: window.innerWidth, doc: document.documentElement.scrollWidth, painel: [b.left, b.right], passando: todos.slice(0, 6) }; })()")
print("   medida do painel a 390 px: " + str(m))
confere("a 390 px o painel cabe na tela e a pagina nao rola para o lado", m and m["doc"] <= m["largura"] and m["painel"][0] >= 0 and m["painel"][1] <= 391, m)
foto("celular-painel-topo")
rolar_painel_ate_o_fim()
foto("celular-painel-fim")
fechar_painel()
ir("/emporio/compras/notas/" + ID2)
m = js("({ largura: window.innerWidth, doc: document.documentElement.scrollWidth })")
confere("a 390 px a ficha da nota com transportadora nao rola para o lado", m["doc"] <= m["largura"], m)
foto("celular-ficha")
# O Financeiro so ve dois botoes em Compras: a fileira de quatro e a do Dono.
entrar("dono")
ir("/emporio/compras")
QUATRO = ("Notas recebidas", "Bipar nota", "Lançar nota impressa", "Compra sem nota")


def faltando():
    # So conta o que esta desenhado: botao escondido no celular tem texto e nao tem caixa.
    visiveis = js("Array.from(document.querySelectorAll('button, a')).filter(e => e.getClientRects().length).map(e => e.innerText.trim())") or []
    return [b for b in QUATRO if not any(b in v for v in visiveis)]


esperar(lambda: not faltando(), 30)
m = js("({ largura: window.innerWidth, doc: document.documentElement.scrollWidth })")
confere("a 390 px o Dono ve os quatro botoes em Compras e a pagina nao rola para o lado", not faltando() and m["doc"] <= 390, [m, faltando()])
foto("celular-compras")
abrir_painel("Lançar nota impressa", "Chave de acesso")
js("(() => { const l = " + (_ROT % (repr("NCM"), 0)) + "; if (l) l.scrollIntoView({ block: 'center' }); })()")
foto("celular-painel-item")
fechar_painel()
cdp("Emulation.clearDeviceMetricsOverride")
time.sleep(1.0)
ir("/emporio/compras")
esperar(lambda: not faltando(), 30)
foto("compras-cabecalho-dono")

# O cenario instala o pacote de teste na raiz do repo e cria conta nova: limpar o que ele deixou.
passo("Fim. Limpa o cenario (libera os emails e remove o pacote de teste)")
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-notas-digitada.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario das notas foi limpo", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
