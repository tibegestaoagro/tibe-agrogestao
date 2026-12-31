# Validacao viva das formas de pagamento configuraveis do Meu Emporio (Onda 5a dos ajustes do financeiro), pela tela:
#
#   1. Configuracoes (dono): a secao "Formas de pagamento" com as quatro iniciais desligadas ("Escolha a conta de
#      destino para ligar."); as "Taxas antigas (so consulta)" continuam
#   2. Nova forma "Link Mercado Pago" (tipo Outro, parcelado, 1x 4,5% e 2x 5,5%): ligar sem conta e recusado NO CAMPO
#      "Conta de destino"; nome repetido e recusado pelo servidor no campo "Nome"; com a conta, grava
#   3. Trocar o tipo para debito: some o "Aceita parcelado" e sobra a linha 1x
#   4. Ligar a "Cielo" escolhendo a conta
#   5. Vender: botoes Dinheiro, PIX, as formas da loja (ordem alfabetica), Cheque, Boleto e Fiado, sem Debito, Credito,
#      Parcelado, bandeira nem adquirente; 2x de R$ 100,00 pela "Link Mercado Pago" mostra o liquido R$ 94,50
#   6. O detalhe da venda mostra o nome da forma; as parcelas aparecem em "A receber, Cartoes"
#   7. A forma "FP Antecipa" (maquininha que antecipa) mostra "Antecipado: cai em ..."
#   8. Modo Orcamento: os botoes de forma continuam no balcao
#   9. A forma que ja tem venda trava o Tipo
#  10. Edicao de venda antiga no cartao (`?editar=`): a linha vem sem forma e pede a escolha
#  11. Financeiro ve a secao e cria forma; gestor da loja nao ve a secao, mas o Vender oferece as formas da loja
#  12. 390 px: o painel da forma (grade de 3 colunas da taxa) e os botoes do Vender sem rolagem horizontal
#  13. Q673: Vendedor e Caixa nao leem taxa nem liquido no Vender; leem "nao tem taxa para" na parcela sem taxa
#      ("FP Sem Avista" em 1x) e fecham a venda com a parcela que tem taxa
#  14 a 21. Q687, a maquininha com conta de recebimento: lista (390 px e Escape), conta arquivada (salva so o nome,
#      "Sem conta" envia null, tambem na maquininha arquivada), criar com e sem conta, a forma que herda so a conta
#      vazia, e as quatro recusas EMPRESAS_DIFERENTES com a saida que cada frase ensina (forma, maquininha, reativar
#      forma, mudar a empresa da conta)
#
# cenario: scripts/_cenario-emporio-formas-de-pagamento.ts
# sessao: dono fp-dono@teste.local
# sessao: fin fp-fin@teste.local
# sessao: gestor fp-gestor@teste.local
# sessao: vendedor fp-vendedor@teste.local
# sessao: caixa fp-caixa@teste.local
import re

NBSP = chr(160)
LOJA = "FP Loja"
LINK = "Link Mercado Pago"
CONFIG = "/emporio/configuracoes"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def principal():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def fechar_painel():
    js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
    esperar(lambda: not painel_aberto(), 10)
    time.sleep(0.8)


def sem_rolagem_horizontal():
    return js("document.documentElement.scrollWidth <= document.documentElement.clientWidth")


def medida():
    return js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth")


def celular(ligado):
    if ligado:
        cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
    else:
        cdp("Emulation.clearDeviceMetricsOverride")
    time.sleep(1.5)


def preenchido(rotulo, valor):
    return preencher(rotulo, valor) not in ("SEM ROTULO", "SEM CAMPO")


def por_aria(aria, valor):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const el = Array.from(raiz.querySelectorAll('input')).find(x => x.getAttribute('aria-label') === " + repr(aria) + "); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def linhas_de_taxa():
    """Os rotulos 1x, 2x... das linhas da tabela de taxas do painel."""
    return js("(() => { const d = document.querySelector('[role=dialog]'); return d ? Array.from(d.querySelectorAll('span')).map(s => s.innerText.trim()).filter(t => /^\\d+x$/.test(t)) : []; })()") or []


def abrir_painel(rotulo_do_botao, trecho_da_linha=None):
    """Clica em `rotulo_do_botao`; com `trecho_da_linha`, dentro do <li> da forma."""
    if trecho_da_linha:
        ok = js("(() => { const li = Array.from(document.querySelectorAll('main li')).find(x => x.innerText.split('\\n')[0].trim() === " + repr(trecho_da_linha) + "); const b = li && Array.from(li.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo_do_botao) + "); if (!b) return false; b.click(); return true; })()")
    else:
        ok = clicar(rotulo_do_botao)
    time.sleep(1.5)
    return bool(ok) and bool(esperar(painel_aberto, 15))


def linha_da_forma(nome):
    return (js("(() => { const li = Array.from(document.querySelectorAll('main li')).find(x => x.innerText.split('\\n')[0].trim() === " + repr(nome) + "); return li ? li.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " | ")


def botoes_de_pagamento():
    """Os botoes `+ X` do campo Pagamento do Vender."""
    return js("Array.from(document.querySelectorAll('main button')).map(b => b.innerText.trim()).filter(t => t.startsWith('+ '))") or []


def buscar_e_adicionar(nome):
    js("(() => { const el = document.querySelector('input[aria-label=\"Buscar produto\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(nome) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)
    ok = js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.includes(" + repr(nome) + ") && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()")
    time.sleep(0.8)
    return bool(ok)


def escolher_por_id(prefixo_id, opcao):
    xy = _centro("document.querySelector(" + repr('[id^="' + prefixo_id + '"]') + ")")
    if not xy:
        return "SEM CAMPO"
    click_at_xy(xy[0], xy[1])
    time.sleep(1)
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === " + repr(opcao) + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def abrir_balcao(qtd, loja=True):
    ir("/emporio/vender")
    ok = True
    if loja:
        ok = escolher("Loja", LOJA) is True
    ok = ok and buscar_e_adicionar("FP Racao")
    por_aria("Quantidade do item 1", str(qtd))
    time.sleep(0.5)
    return ok


def fechar_venda():
    js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.trim() === 'Fechar a venda'); if (b) b.click(); })()")


def fechar_desabilitado():
    return js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.trim() === 'Fechar a venda'); return b ? b.disabled : null; })()")


def resumo():
    return (js("(() => { const s = document.querySelector('[role=status]'); return s ? s.innerText.replace(/\\s+/g, ' ').replace(/\\u00a0/g, ' ') : ''; })()") or "")


def vendas_da_loja(loja_id):
    return api("GET", "/api/v1/emporio/sales?establishment_id=" + loja_id)["body"]["data"]


def pegar_forma_no_balcao(rotulo):
    return clicar("+ " + rotulo)


# --- 0. O cenario -------------------------------------------------------------------
entrar("dono")
ir("/emporio")
loja = [l for l in api("GET", "/api/v1/emporio/establishments")["body"]["data"] if l["name"] == LOJA][0]
# A primeira visita a uma rota compila no next dev e pode recarregar a pagina no meio do passo: compila antes.
aquecer([CONFIG, "/emporio/vender", "/emporio/financeiro/receber", "/emporio/vendas/x"])
time.sleep(3)

# --- 1. Configuracoes -----------------------------------------------------------------
passo("1. Configurações: a seção, as quatro formas iniciais e as taxas antigas")
ir(CONFIG)
confere("a seção Formas de pagamento existe", "Formas de pagamento" in principal(), principal()[:200])
for nome in ["Cielo", "Stone", "Mercado Pago", "Mercado Livre"]:
    texto = linha_da_forma(nome)
    confere("a forma inicial " + nome + " nasce Desligada", "Desligada" in texto, texto)
cielo_txt = linha_da_forma("Cielo")
confere("a Cielo diz: Escolha a conta de destino para ligar.", "Escolha a conta de destino para ligar." in cielo_txt, cielo_txt)
confere("a FP Antecipa do cenário está Ligada", "Ligada" in linha_da_forma("FP Antecipa"), linha_da_forma("FP Antecipa"))
confere("as Taxas antigas (só consulta) continuam", "Taxas antigas (só consulta)" in principal())
confere("as Taxas antigas não têm botão de criar, editar, renovar nem remover", js("(() => { const h = Array.from(document.querySelectorAll('main h3')).find(x => x.innerText.includes('Taxas antigas')); const sec = h && h.parentElement; if (!sec) return 'SEM SECAO'; const botoes = Array.from(sec.querySelectorAll('button')).map(b => b.innerText.trim()); return botoes.filter(t => ['Nova taxa', 'Editar', 'Nova vigência', 'Remover', 'Encerrar'].includes(t)); })()") == [], js("(() => { const h = Array.from(document.querySelectorAll('main h3')).find(x => x.innerText.includes('Taxas antigas')); const sec = h && h.parentElement; return sec ? Array.from(sec.querySelectorAll('button')).map(b => b.innerText.trim()) : 'SEM SECAO'; })()"))

# --- 2. Nova forma: recusa no campo --------------------------------------------------
passo("2. Nova forma Link Mercado Pago: ligar sem conta é recusado no campo Conta de destino")
confere("abre o painel Nova forma de pagamento", abrir_painel("Nova forma de pagamento"))
confere("preenche o nome", preenchido("Nome", LINK))
confere("escolhe o tipo Outro", escolher("Tipo", "Outro (link de pagamento, marketplace)") is True)
confere("prazo 30", preenchido("Prazo em dias", "30"))
confere("liga o parcelado", marcar("Aceita parcelado", True) is True)
confere("a tabela mostra as 12 linhas com o parcelado", len(linhas_de_taxa()) == 12, linhas_de_taxa())
confere("taxa 1x 4,5", preenchido("Taxa por parcelas", "4,5"))
confere("taxa 2x 5,5", por_aria("Taxa em 2x, em %", "5,5") is True)
confere("marca Ligada sem escolher a conta", marcar("Ligada", True) is True)
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Conta de destino"), 20)
confere("a recusa aparece no campo Conta de destino", recusa == "Escolha a conta de destino antes de ligar a forma.", recusa)
confere("o painel continua aberto", painel_aberto())

passo("2b. A tabela de taxas e o painel a 390 px")
celular(True)
confere("390 px: o painel da forma sem rolagem horizontal", sem_rolagem_horizontal(), medida())
larguras = js("(() => { const d = document.querySelector('[role=dialog]'); const ins = Array.from(d.querySelectorAll('input[aria-label^=\"Taxa\"], input[placeholder=\"% da taxa\"]')); return ins.map(i => Math.round(i.getBoundingClientRect().width)); })()")
confere("390 px: cada campo de taxa tem largura útil (60 px ou mais) e cabe na tela", bool(larguras) and min(larguras) >= 60, larguras)
dentro = js("(() => { const d = document.querySelector('[role=dialog]'); const ins = Array.from(d.querySelectorAll('input[aria-label^=\"Taxa\"]')); return ins.every(i => i.getBoundingClientRect().right <= window.innerWidth); })()")
confere("390 px: nenhum campo de taxa passa da borda direita", dentro is True, dentro)
celular(False)

confere("escolhe a conta FP Banco", escolher("Conta de destino", "FP Banco") is True)
confere("a recusa saiu do campo ao escolher a conta", erro_do_campo("Conta de destino") == "", erro_do_campo("Conta de destino"))
enviar_painel()
confere("grava e fecha o painel", esperar(lambda: not painel_aberto(), 60), erro_do_campo("Conta de destino") or painel()[-200:])
confere("a lista mostra Link Mercado Pago Ligada", bool(esperar(lambda: "Ligada" in linha_da_forma(LINK), 30)), linha_da_forma(LINK))
texto_link = linha_da_forma(LINK)
confere("a lista mostra o rótulo do tipo da Cielo (Cartão de crédito), não a chave crua", "Cartão de crédito" in linha_da_forma("FP Antecipa"), linha_da_forma("FP Antecipa"))
confere("a linha diz o tipo, a conta, o prazo e as lojas", "Outro (link de pagamento, marketplace)" in texto_link and "FP Banco" in texto_link and "30 dias" in texto_link and "Todas as lojas" in texto_link, texto_link)

passo("2c. Nome repetido: o servidor recusa no campo Nome")
confere("abre outra Nova forma", abrir_painel("Nova forma de pagamento"))
preenchido("Nome", LINK.lower())
escolher("Tipo", "Cartão de crédito")
preenchido("Taxa por parcelas", "3")
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Nome"), 30)
confere("a recusa do servidor aparece no campo Nome", recusa == "Já existe uma forma com este nome.", recusa)
confere("o painel continua aberto", painel_aberto())

passo("3. Trocar o tipo para débito: some o parcelado e sobra a linha 1x")
preenchido("Nome", "FP Debito Teste")
confere("escolhe Cartão de crédito e liga o parcelado", escolher("Tipo", "Cartão de crédito") is True and marcar("Aceita parcelado", True) is True)
confere("com o parcelado há 12 linhas", len(linhas_de_taxa()) == 12, linhas_de_taxa())
# C24: a recusa da taxa diz a parcela.
preenchido("Taxa por parcelas", "2")
confere("150 na taxa em 3x", por_aria("Taxa em 3x, em %", "150") is True)
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Taxa por parcelas"), 20) or ""
confere("com 150 na taxa de 3x, a recusa começa com 'Em 3x'", recusa.startswith("Em 3x"), recusa)
confere("troca para Cartão de débito", escolher("Tipo", "Cartão de débito") is True)
confere("some o Aceita parcelado", "Aceita parcelado" not in painel(), painel()[:400])
confere("sobra só a linha 1x", linhas_de_taxa() == ["1x"], linhas_de_taxa())
confere("o rótulo vira Taxa do débito", "Taxa do débito" in painel(), painel()[:400])
fechar_painel()

# --- 4. Ligar a Cielo -------------------------------------------------------------------
passo("4. Ligar a Cielo escolhendo a conta")
confere("abre o Editar da Cielo", abrir_painel("Editar", "Cielo"))
confere("taxa à vista 2", preenchido("Taxa por parcelas", "2"))
confere("liga a forma", marcar("Ligada", True) is True)
enviar_painel()
confere("sem conta, a recusa fica no campo", bool(esperar(lambda: erro_do_campo("Conta de destino"), 20)), erro_do_campo("Conta de destino"))
confere("escolhe a conta FP Banco Dois", escolher("Conta de destino", "FP Banco Dois") is True)
enviar_painel()
confere("grava e fecha", esperar(lambda: not painel_aberto(), 60), painel()[-200:])
confere("a Cielo fica Ligada com a conta", bool(esperar(lambda: "Ligada" in linha_da_forma("Cielo") and "FP Banco Dois" in linha_da_forma("Cielo"), 30)), linha_da_forma("Cielo"))

# --- 5. Vender -----------------------------------------------------------------------
passo("5. Vender: os botões de forma e a prévia do líquido em 2x")
abrir_balcao(5)
esperar(lambda: LINK in " ".join(botoes_de_pagamento()) if False else ("+ " + LINK) in botoes_de_pagamento(), 40)
botoes = botoes_de_pagamento()
esperado = ["+ Dinheiro", "+ PIX", "+ Cielo", "+ FP Antecipa", "+ FP Sem Avista", "+ " + LINK, "+ Cheque", "+ Boleto", "+ Fiado"]
confere("os botões são Dinheiro, PIX, as formas em ordem alfabética, Cheque, Boleto e Fiado", botoes == esperado, botoes)
confere("sem Débito, Crédito nem Parcelado", not any(b in botoes for b in ["+ Débito", "+ Crédito", "+ Parcelado"]), botoes)
confere("o Stone e o Mercado Livre (desligados) não aparecem", "+ Stone" not in botoes and "+ Mercado Livre" not in botoes, botoes)
confere("adiciona " + LINK, clicar("+ " + LINK))
time.sleep(1)
confere("não há seletor de adquirente nem de bandeira", "Adquirente" not in principal() and "Visa/Master" not in principal() and "Bandeira" not in principal(), principal()[-700:])
opcoes_de_parcelas = js("Array.from(document.querySelectorAll('[id^=\"parcelas-\"]')).length")
confere("há o seletor de parcelas (a forma é parcelada)", opcoes_de_parcelas == 1, opcoes_de_parcelas)
xy = _centro("document.querySelector('[id^=\"parcelas-\"]')")
click_at_xy(xy[0], xy[1])
time.sleep(1)
parcelas = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())")
confere("o seletor mostra só 1x e 2x (as que têm taxa)", parcelas == ["1x", "2x"], parcelas)
js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
time.sleep(0.8)
confere("escolhe 2x", escolher_por_id("parcelas-", "2x") is True)
time.sleep(1)
confere("a prévia: taxa 5,5%, líquido R$ 94,50", "Taxa 5,5" in principal() and "R$ 94,50" in principal(), principal()[-600:])
escolher_cliente("Consumidor final")
confere("Fechar a venda habilitado", fechar_desabilitado() is False, fechar_desabilitado())
antes = {v["id"] for v in vendas_da_loja(loja["id"])}
fechar_venda()
confere("a venda registra", bool(esperar(lambda: "Parcelado" in resumo() or "2x" in resumo() or "registrada" in resumo().lower() or "venda nº" in resumo().lower(), 90)), resumo()[:200])
novas = [v["id"] for v in vendas_da_loja(loja["id"]) if v["id"] not in antes]
confere("nasceu uma venda nova", len(novas) == 1, novas)
venda_nova = novas[0] if len(novas) == 1 else None

passo("6. O detalhe da venda mostra o nome da forma, e as parcelas aparecem em Cartões a receber")
if venda_nova:
    pg = api("GET", "/api/v1/emporio/sales/" + venda_nova)["body"]["data"]["payments"][0]
    confere("a API: taxa 5,5%, R$ 5,50, 2 parcelas", pg.get("fee_pct") == 5.5 and pg.get("fee_amount") == 5.5 and pg.get("installments") == 2, pg)
    ir("/emporio/vendas/" + venda_nova)
    confere("o detalhe mostra o nome da forma " + LINK, LINK in principal(), principal()[:900])
    ir("/emporio/financeiro/receber?aba=cartoes&loja=" + loja["id"])
    confere("as parcelas 1/2 e 2/2 aparecem em Cartões a receber", "1/2" in principal() and "2/2" in principal(), principal()[:900])

# --- 7. Antecipado ---------------------------------------------------------------------
passo("7. A forma cuja maquininha antecipa mostra: Antecipado: cai em ...")
abrir_balcao(5)
confere("adiciona FP Antecipa", bool(esperar(lambda: clicar("+ FP Antecipa"), 40)))
time.sleep(1)
por_aria("Valor em FP Antecipa (R$)", "100")
time.sleep(1)
confere("a prévia: taxa 3%, líquido R$ 97,00", "Taxa 3" in principal() and "R$ 97,00" in principal(), principal()[-600:])
confere("o aviso Antecipado: cai em dd/mm, líquido estimado", bool(re.search(r"Antecipado: cai em \d{2}/\d{2}, líquido estimado R\$ [\d.,]+", principal())), principal()[-600:])
_est = re.search(r"líquido estimado R\$ ([\d.]+),(\d{2})", principal())
_est_val = float(_est.group(1).replace(".", "") + "." + _est.group(2)) if _est else None
confere("o líquido estimado é menor que o de R$ 97,00 (o custo da antecipação)", _est_val is not None and 90 < _est_val < 97, _est_val)

# --- 8. Orcamento ------------------------------------------------------------------------
passo("8. Modo Orçamento")
confere("troca para o modo Orçamento", clicar("Orçamento"))
time.sleep(1.5)
botoes_orc = botoes_de_pagamento()
confere("no Orçamento os botões de pagamento somem ou seguem sem quebrar a tela", titulo_da_tela() != "" and not eh_404(), (titulo_da_tela(), botoes_orc))
print("   (observado) botões de forma no Orçamento: " + str(botoes_orc))
confere("sem erro na tela em modo Orçamento", "Erro" not in principal()[:200] and "Something went wrong" not in principal(), principal()[:300])

# --- 9. Tipo travado ----------------------------------------------------------------------
passo("9. A forma que já tem venda trava o Tipo")
ir(CONFIG)
confere("abre o Editar do " + LINK, abrir_painel("Editar", LINK))
desabilitado = js("(() => { const d = document.querySelector('[role=dialog]'); const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Tipo'); const el = l && document.getElementById(l.htmlFor); return !!el && (el.disabled || el.getAttribute('data-disabled') !== null || el.getAttribute('aria-disabled') === 'true'); })()")
confere("o campo Tipo está desabilitado", desabilitado is True, desabilitado)
confere("a dica: A forma já tem vendas: o tipo não muda. Crie outra forma.", "A forma já tem vendas: o tipo não muda. Crie outra forma." in painel(), painel()[:500])
fechar_painel()

# C23: a conta já ligada à forma está arquivada: o seletor a mostra, marcada.
confere("abre o Editar da forma com a conta arquivada", abrir_painel("Editar", "FP Conta Velha"))
CONTA_DA_FORMA = "(() => { const d = document.querySelector('[role=dialog]'); const l = d && Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Conta de destino'); const el = l && document.getElementById(l.htmlFor); return el ? el.innerText.trim() : 'SEM CAMPO'; })()"
confere_quando("o seletor da conta mostra 'FP Conta Velha (arquivada)'", lambda: js(CONTA_DA_FORMA) == "FP Conta Velha (arquivada)", 10, lambda: js(CONTA_DA_FORMA))
fechar_painel()
# --- 10. Venda antiga no cartao ---------------------------------------------------------
passo("10. Editar uma venda antiga no cartão: a linha vem sem forma e pede a escolha")
antiga = None
for v in vendas_da_loja(loja["id"]):
    d = api("GET", "/api/v1/emporio/sales/" + v["id"])["body"]["data"]
    if d["status"] == "concluida" and d["payments"] and d["payments"][0]["kind"] == "credito_parcelado" and not d["payments"][0].get("payment_method_id"):
        antiga = d
        break
confere("a venda antiga no cartão existe", antiga is not None)
if antiga:
    ir("/emporio/vender?editar=" + antiga["id"])
    confere("o balcão abre em modo edição", bool(esperar(lambda: "Salvar a venda nova" in (js("document.body.innerText") or ""), 60)), principal()[:400])
    time.sleep(2)
    confere("a linha do cartão veio com o valor R$ 100,00 e sem forma: pede 'Escolha a forma para ver a taxa.'", "Escolha a forma para ver a taxa." in principal(), principal()[-700:])
    confere("o seletor 'Forma de pagamento' aparece na linha", "Forma de pagamento" in principal(), principal()[-700:])
    habilitado = js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.trim() === 'Salvar a venda nova'); return b ? !b.disabled : null; })()")
    confere("sem forma escolhida, Salvar a venda nova fica desabilitado", habilitado is False, habilitado)
    confere("escolhe a forma Link Mercado Pago no seletor", escolher("Forma de pagamento", LINK) is True)
    time.sleep(1)
    confere("a prévia volta com a taxa 4,5% (1x) da forma", "Taxa 4,5" in principal() and "R$ 95,50" in principal(), principal()[-500:])
    confere("com a forma, Salvar a venda nova habilita", js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.trim() === 'Salvar a venda nova'); return b ? !b.disabled : null; })()") is True)
    js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.trim() === 'Salvar a venda nova'); if (b) b.click(); })()")
    nova_id = esperar(lambda: (api("GET", "/api/v1/emporio/sales/" + antiga["id"])["body"]["data"].get("replaced_by") or {}).get("id"), 90)
    confere("a venda antiga foi substituída pela nova", bool(nova_id), principal()[-400:])
    if nova_id:
        pg2 = api("GET", "/api/v1/emporio/sales/" + nova_id)["body"]["data"]["payments"][0]
        confere("a nova usa a forma: taxa 4,5%, R$ 4,50", pg2.get("fee_pct") == 4.5 and pg2.get("fee_amount") == 4.5, pg2)

# --- 11. Financeiro e gestor --------------------------------------------------------------
passo("11. Financeiro e gestor da loja")
entrar("fin")
ir(CONFIG)
confere("o Financeiro vê a seção Formas de pagamento", "Formas de pagamento" in principal(), principal()[:200])
confere("o Financeiro abre Nova forma", abrir_painel("Nova forma de pagamento"))
preenchido("Nome", "FP Fin Forma")
escolher("Tipo", "Cartão de débito")
preenchido("Taxa do débito", "1,5")
escolher("Conta de destino", "FP Banco")
enviar_painel()
confere("o Financeiro grava a forma", esperar(lambda: not painel_aberto(), 60), painel()[-200:])
confere("a forma aparece (Desligada)", bool(esperar(lambda: "FP Fin Forma" in principal(), 30)), principal()[:300])
entrar("gestor")
ir(CONFIG)
confere("o gestor da loja NÃO vê a seção Formas de pagamento", "Formas de pagamento" not in principal(), principal()[:300])
abrir_balcao(2, loja=False)
esperar(lambda: ("+ " + LINK) in botoes_de_pagamento(), 40)
botoes_g = botoes_de_pagamento()
confere("o Vender do gestor oferece as formas da loja", ("+ " + LINK) in botoes_g and "+ Cielo" in botoes_g and "+ FP Antecipa" in botoes_g, botoes_g)

# --- 12. Celular ---------------------------------------------------------------------------
passo("12. 390 px: os botões do Vender")
celular(True)
confere("390 px: o Vender sem rolagem horizontal", sem_rolagem_horizontal(), medida())
caixas = js("Array.from(document.querySelectorAll('main button')).filter(b => b.innerText.trim().startsWith('+ ')).map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; })")
confere("390 px: todos os botões de forma cabem na largura da tela", bool(caixas) and all(l >= 0 and r <= 390 for l, r in caixas), caixas)
celular(False)


# --- 13. Vendedor e Caixa no cartao (Q673) ------------------------------------------------
def bloco_do_pagamento():
    """O texto do campo Pagamento inteiro (botoes, linhas e avisos)."""
    return (js("(() => { const l = document.querySelector('main .bg-superficie-afundada input[aria-label^=\"Valor em\"]'); const c = l && l.closest('.bg-superficie-afundada'); return c ? c.parentElement.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " | ")


def sem_valores_da_taxa(t):
    baixo = t.lower().replace("não tem taxa para", "")
    return bool(t) and "taxa" not in baixo and "líquido" not in baixo and "antecipado" not in baixo


passo("13. Vendedor e Caixa: sem taxa nem líquido; o aviso da parcela sem taxa; a venda fecha")
entrar("dono")
antes = {v["id"] for v in vendas_da_loja(loja["id"])}
for quem in ("vendedor", "caixa"):
    entrar(quem)
    abrir_balcao(5, loja=False)
    confere(quem + ": adiciona FP Antecipa", bool(esperar(lambda: clicar("+ FP Antecipa"), 40)), [botoes_de_pagamento(), principal()[:200]])
    time.sleep(1)
    por_aria("Valor em FP Antecipa (R$)", "100")
    time.sleep(1)
    api_formas = api("GET", "/api/v1/emporio/establishments/" + loja["id"] + "/payment-methods")
    formas_api = (api_formas.get("body") or {}).get("data") or []
    confere(quem + ": a API do balcão vem sem os valores (fees_visible falso, taxa nula)", bool(formas_api) and all(f.get("fees_visible") is False and all(t.get("fee_pct") is None for t in f.get("fees")) for f in formas_api), api_formas)
    print("   " + quem + " bloco: " + bloco_do_pagamento()[-300:])
    confere(quem + ": em FP Antecipa 1x, sem 'Taxa', 'líquido' nem 'Antecipado'", sem_valores_da_taxa(bloco_do_pagamento()), bloco_do_pagamento()[-300:])
    confere(quem + ": o seletor de parcelas continua, escolhe 2x", escolher_por_id("parcelas-", "2x") is True)
    time.sleep(1)
    confere(quem + ": em 2x, sem 'Taxa' nem 'líquido'", sem_valores_da_taxa(bloco_do_pagamento()), bloco_do_pagamento()[-300:])
    js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => (x.getAttribute('aria-label') || '').startsWith('Remover pagamento em')); if (b) b.click(); })()")
    confere_quando(quem + ": a linha da FP Antecipa sai", lambda: js("!document.querySelector('main input[aria-label=\"Valor em FP Antecipa (R$)\"]') && !document.querySelector('main input[aria-label=\"Valor em FP Antecipa em 2x (R$)\"]')"), 10, bloco_do_pagamento)
    confere(quem + ": adiciona FP Sem Avista", clicar("+ FP Sem Avista"))
    time.sleep(1)
    por_aria("Valor em FP Sem Avista (R$)", "100")
    time.sleep(1)
    print("   " + quem + " bloco: " + bloco_do_pagamento()[-300:])
    confere(quem + ": em 1x sem taxa, lê 'não tem taxa para 1x'", "A forma FP Sem Avista não tem taxa para 1x" in bloco_do_pagamento(), bloco_do_pagamento()[-300:])
    confere(quem + ": com o aviso, continua sem 'líquido'", sem_valores_da_taxa(bloco_do_pagamento()), bloco_do_pagamento()[-300:])
    confere(quem + ": escolhe 2x, que tem taxa", escolher_por_id("parcelas-", "2x") is True)
    time.sleep(1)
    confere(quem + ": o aviso some e nada de taxa aparece", "não tem taxa para" not in bloco_do_pagamento() and sem_valores_da_taxa(bloco_do_pagamento()), bloco_do_pagamento()[-300:])
    confere(quem + ": escolhe Consumidor final", escolher_cliente("Consumidor final") is True)
    confere(quem + ": Fechar a venda habilitado", fechar_desabilitado() is False, fechar_desabilitado())
    fechar_venda()
    confere(quem + ": a venda registra", bool(esperar(lambda: "Venda registrada" in principal(), 90)), principal()[:300])
entrar("dono")
novas = [v["id"] for v in vendas_da_loja(loja["id"]) if v["id"] not in antes]
pagamentos = [api("GET", "/api/v1/emporio/sales/" + v)["body"]["data"]["payments"][0] for v in novas]
confere("a API (dono): as duas vendas saíram em 2x pela FP Sem Avista com a taxa de 4%", len(pagamentos) == 2 and all(p.get("payment_method_name") == "FP Sem Avista" and p.get("installments") == 2 and p.get("fee_pct") == 4 for p in pagamentos), pagamentos)


# --- Q687: a maquininha com conta de recebimento ----------------------------------------
EMPA = "FP Empresa A Agropecuaria do Norte"
EMPB = "FP Empresa B"
CARTOES = "#cartoes"
FORMAS = "#formas-de-pagamento"
CAMPO_CONTA = "Conta de recebimento"
FRASE_D5 = "A conta que vale em cada venda é a da forma de pagamento. Esta é a conta sugerida ao criar uma forma."
FRASE_ARQUIVADA = "A conta atual está arquivada: escolha outra ou Sem conta de recebimento."
SEM_CONTA = "Sem conta de recebimento"
LONGA_CONTA = "FP Conta de recebimento das maquininhas da matriz e das filiais"
LONGA_MAQ = "FP Maquininha das filiais de ração e sementes"
NOVA = "FP Maq Nova"


def rotulo_conta(nome, empresa=EMPA):
    return nome + " · " + empresa


def _li(secao, nome):
    return "Array.from(document.querySelectorAll(" + repr(secao + " li") + ")).find(x => x.innerText.split('\\n')[0].trim() === " + repr(nome) + ")"


def linha_em(secao, nome):
    return (js("(() => { const li = " + _li(secao, nome) + "; return li ? li.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " | ")


def clicar_na_linha(secao, nome, botao):
    return bool(js("(() => { const li = " + _li(secao, nome) + "; const b = li && Array.from(li.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(botao) + "); if (!b) return false; b.click(); return true; })()"))


def abrir_na_linha(secao, nome, botao="Editar"):
    """Repete o clique ate o painel abrir (antes da hidratacao ele se perde)."""
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if not clicar_na_linha(secao, nome, botao):
            time.sleep(1.5)
            continue
        if esperar(painel_aberto, 6):
            time.sleep(1)
            return True
    return False


def capturar():
    """Guarda o corpo de cada escrita que a tela manda (o que de fato vai no POST e no PATCH)."""
    js("(() => { window.__envios = []; if (window.__original) return; window.__original = window.fetch; window.fetch = (u, o) => { if (o && o.method && o.method !== 'GET') window.__envios.push({ u: String(u), m: o.method, b: o.body || null }); return window.__original(u, o); }; })()")


def ultimo_corpo(metodo, trecho):
    import json as _json
    envios = js("window.__envios || []") or []
    achados = [e for e in envios if e["m"] == metodo and trecho in e["u"]]
    return _json.loads(achados[-1]["b"]) if achados and achados[-1]["b"] else None


def tecla_escape():
    for tipo in ("rawKeyDown", "keyUp"):
        cdp("Input.dispatchKeyEvent", type=tipo, key="Escape", code="Escape", windowsVirtualKeyCode=27)
    time.sleep(1)


def valor_do_campo(rotulo):
    return (js("(() => { const t = " + _gatilho_do_campo(rotulo) + "; return t ? t.innerText : 'SEM CAMPO'; })()") or "").replace(NBSP, " ").replace("▾", "").replace("▴", "").strip()


def foco_em_campo(nome_na_api):
    esperar(lambda: (js("document.activeElement ? document.activeElement.id : ''") or "").endswith(nome_na_api), 8)
    return (js("document.activeElement ? document.activeElement.id : ''") or "")


def recusa_no_campo(quem, rotulo, nome_na_api, frase):
    """Envia o painel e confere: a frase embaixo do campo certo, o foco nele, o painel aberto e, a 390 px, tudo dentro da tela."""
    # A escolha devolve o foco ao próprio campo recusado e o `enviar_painel` clica por JS, que não o tira dali: sem
    # levar o foco para outro campo antes, "o foco vai para o campo" passaria mesmo sem o formulário focar nada.
    antes = js("(() => { const i = document.querySelector('[role=dialog] form input'); if (i) i.focus(); return document.activeElement ? document.activeElement.id : ''; })()") or ""
    confere(quem + ": antes de enviar, o foco está noutro campo", bool(antes) and not antes.endswith(nome_na_api), antes)
    enviar_painel()
    achada = (esperar(lambda: erro_do_campo(rotulo), 30) or "").replace(NBSP, " ")
    confere(quem + ": a recusa aparece embaixo do campo " + rotulo, achada == frase, achada)
    foco = foco_em_campo(nome_na_api)
    confere(quem + ": o foco vai para o campo " + rotulo, foco.endswith(nome_na_api), foco)
    confere(quem + ": o painel continua aberto", painel_aberto())
    celular(True)
    medidas = js("(() => { const d = document.querySelector('[role=dialog]'); const a = d && d.querySelector('[role=alert]'); if (!a) return null; a.scrollIntoView({ block: 'center' }); const r = a.getBoundingClientRect(); return { texto: a.innerText.replace(/\\u00a0/g, ' ').trim(), esquerda: Math.round(r.left), direita: Math.round(r.right), pagina: document.documentElement.scrollWidth, sobra: Array.from(d.querySelectorAll('*')).concat(d).filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === 'auto').length }; })()")
    confere(quem + ": a 390 px a frase cabe na tela, sem rolagem horizontal", bool(medidas) and medidas["texto"] == frase and medidas["esquerda"] >= 0 and medidas["direita"] <= 390 and medidas["pagina"] <= 390 and medidas["sobra"] == 0, medidas)
    celular(False)


def salvar_e_fechar(nome):
    # Sem painel aberto, "fechou" seria verdade sem nada ter sido enviado.
    if not painel_aberto():
        confere(nome, False, "o painel nem estava aberto")
        return False
    enviar_painel()
    ok = bool(esperar(lambda: not painel_aberto(), 60))
    confere(nome, ok, "" if ok else painel()[-400:])
    if not ok:
        fechar_painel()
    return ok


def nas_configuracoes():
    ir(CONFIG)
    esperar(lambda: "Conta de recebimento" in principal(), 60)
    capturar()


entrar("dono")
nas_configuracoes()
contas_api = {c["name"]: c["id"] for c in api("GET", "/api/v1/emporio/bank-accounts")["body"]["data"] if isinstance(c, dict)}
empresa_b = next((e["id"] for e in api("GET", "/api/v1/emporio/companies")["body"]["data"] if e["name"] == EMPB), None)
confere("o cenário tem a FP Banco e a segunda empresa", "FP Banco" in contas_api and bool(empresa_b), [list(contas_api), empresa_b])

passo("14. Q687: a lista de maquininhas mostra a conta de recebimento e cabe a 390 px")
t = linha_em(CARTOES, "FP Antecipa")
confere("a maquininha sem conta diz: " + SEM_CONTA, SEM_CONTA in t, t)
t = linha_em(CARTOES, LONGA_MAQ)
confere("a lista mostra 'Conta de recebimento: conta · empresa'", "Conta de recebimento: " + rotulo_conta(LONGA_CONTA) in t, t)
t = linha_em(CARTOES, "FP Maq Aposentada")
confere("a conta arquivada aparece marcada '(arquivada)' na lista", "Conta de recebimento: " + rotulo_conta("FP Conta Aposentada (arquivada)") in t, t)
celular(True)
confere("390 px: Configurações sem rolagem horizontal", sem_rolagem_horizontal(), medida())
fora = js("Array.from(document.querySelectorAll('#cartoes li, #cartoes li p, #cartoes li span, #cartoes li button')).filter(e => e.getBoundingClientRect().right > 390.5).map(e => e.innerText.slice(0, 60))")
confere("390 px: nada da lista de maquininhas passa da borda", fora == [], fora)
confere("390 px: abre o Editar da maquininha de nome comprido", abrir_na_linha(CARTOES, LONGA_MAQ))
rotulos = buscar_na_escolha(CAMPO_CONTA, "")
confere("390 px: a lista de contas abre com 'Sem conta de recebimento' e as ativas com a empresa", isinstance(rotulos, list) and rotulos[0] == SEM_CONTA and rotulo_conta("FP Banco") in rotulos and rotulo_conta("FP Conta B", EMPB) in rotulos, rotulos)
confere("a conta arquivada de outra maquininha não é oferecida", isinstance(rotulos, list) and not any("Aposentada" in r or "Velha" in r for r in rotulos), rotulos)
sobra = js("Array.from(document.querySelectorAll('[role=dialog] *')).filter(e => e.getBoundingClientRect().right > 390.5).map(e => e.tagName + ' ' + e.innerText.slice(0, 40))")
confere("390 px: o painel com a lista aberta cabe na tela", sem_rolagem_horizontal() and sobra == [], sobra)
tecla_escape()
confere("Escape com a lista aberta fecha a lista e NÃO o painel", painel_aberto() and not _busca_aberta(_gatilho_do_campo(CAMPO_CONTA)), [painel_aberto(), _busca_aberta(_gatilho_do_campo(CAMPO_CONTA))])
tecla_escape()
confere("o Escape seguinte fecha o painel (controle)", bool(esperar(lambda: not painel_aberto(), 10)))
celular(False)

# Antes da secao 15, que renomeia esta maquininha e tira a conta arquivada dela.
passo("14b. Q687: a maquininha de conta arquivada não preenche a Conta de destino")
confere("abre Nova forma e escolhe a FP Maq Aposentada", abrir_painel("Nova forma de pagamento") and escolher("Maquininha", "FP Maq Aposentada") is True)
time.sleep(2)
confere("a conta de destino continua vazia", valor_do_campo("Conta de destino") == "Escolha a conta", valor_do_campo("Conta de destino"))
# O texto do campo não basta: conta sem item na lista também aparece como "Escolha a conta". Vale o que vai no POST.
preencher("Nome", "FP Forma Sem Arquivada")
escolher("Tipo", "Cartão de débito")
preencher("Taxa do débito", "1")
if salvar_e_fechar("grava a forma desligada, sem conta"):
    corpo = ultimo_corpo("POST", "payment-methods")
    confere("o POST não leva a conta arquivada", bool(corpo) and corpo.get("name") == "FP Forma Sem Arquivada" and corpo.get("bank_account_id") is None, corpo)

passo("15. Q687: maquininha com a conta arquivada: salva só o nome; 'Sem conta' envia null")
confere("abre o Editar da FP Maq Aposentada", abrir_na_linha(CARTOES, "FP Maq Aposentada"))
confere("o campo mostra a conta '(arquivada)'", valor_do_campo(CAMPO_CONTA) == rotulo_conta("FP Conta Aposentada (arquivada)"), valor_do_campo(CAMPO_CONTA))
confere("a dica traz a frase da D5 e a da conta arquivada", FRASE_D5 in painel() and FRASE_ARQUIVADA in painel(), painel()[:600])
preencher("Nome", "FP Maq Aposentada Renomeada")
if salvar_e_fechar("salvar só o nome passa, sem recusa da conta arquivada"):
    corpo = ultimo_corpo("PATCH", "card-acquirers/")
    confere("o PATCH leva o nome e NÃO leva bank_account_id", bool(corpo) and corpo.get("name") == "FP Maq Aposentada Renomeada" and "bank_account_id" not in corpo, corpo)
    confere_quando("a lista mostra o nome novo com a mesma conta arquivada", lambda: "FP Conta Aposentada (arquivada)" in linha_em(CARTOES, "FP Maq Aposentada Renomeada"), 30, lambda: linha_em(CARTOES, "FP Maq Aposentada Renomeada"))
    confere("reabre o Editar", abrir_na_linha(CARTOES, "FP Maq Aposentada Renomeada"))
    confere("escolhe 'Sem conta de recebimento'", escolher(CAMPO_CONTA, SEM_CONTA) is True)
    confere("o campo fica limpo", valor_do_campo(CAMPO_CONTA) == SEM_CONTA, valor_do_campo(CAMPO_CONTA))
    if salvar_e_fechar("salvar sem conta passa"):
        corpo = ultimo_corpo("PATCH", "card-acquirers/")
        confere("o PATCH envia bank_account_id null", bool(corpo) and "bank_account_id" in corpo and corpo["bank_account_id"] is None, corpo)
        confere_quando("a lista diz " + SEM_CONTA, lambda: SEM_CONTA in linha_em(CARTOES, "FP Maq Aposentada Renomeada"), 30, lambda: linha_em(CARTOES, "FP Maq Aposentada Renomeada"))

passo("15b. Q687: a tela deixa tirar a conta de uma maquininha ARQUIVADA")
confere("arquiva a maquininha de nome comprido", clicar_na_linha(CARTOES, LONGA_MAQ, "Arquivar"))
confere_quando("ela fica Arquivada", lambda: "Arquivada" in linha_em(CARTOES, LONGA_MAQ), 40, lambda: linha_em(CARTOES, LONGA_MAQ))
confere("a arquivada ainda tem o Editar", abrir_na_linha(CARTOES, LONGA_MAQ))
confere("escolhe 'Sem conta de recebimento' na arquivada", escolher(CAMPO_CONTA, SEM_CONTA) is True)
if salvar_e_fechar("salva a arquivada sem conta"):
    confere_quando("a arquivada fica sem conta e continua arquivada", lambda: SEM_CONTA in linha_em(CARTOES, LONGA_MAQ) and "Arquivada" in linha_em(CARTOES, LONGA_MAQ), 30, lambda: linha_em(CARTOES, LONGA_MAQ))

passo("16. Q687: nova maquininha com e sem conta")
confere("abre Nova adquirente", abrir_painel("Nova adquirente"))
confere("o campo abre em 'Sem conta de recebimento'", valor_do_campo(CAMPO_CONTA) == SEM_CONTA, valor_do_campo(CAMPO_CONTA))
confere("a frase da D5 está embaixo do campo", FRASE_D5 in painel(), painel()[:500])
preencher("Nome", "FP Maq Sem")
if salvar_e_fechar("cria a maquininha sem conta"):
    corpo = ultimo_corpo("POST", "card-acquirers")
    confere("o POST sem conta não envia bank_account_id", bool(corpo) and "bank_account_id" not in corpo, corpo)
confere("abre Nova adquirente de novo", abrir_painel("Nova adquirente"))
preencher("Nome", NOVA)
confere("escolhe a conta FP Banco (com a empresa ao lado)", escolher(CAMPO_CONTA, rotulo_conta("FP Banco")) is True)
confere("o botão do campo mostra conta · empresa", valor_do_campo(CAMPO_CONTA) == rotulo_conta("FP Banco"), valor_do_campo(CAMPO_CONTA))
if salvar_e_fechar("cria a maquininha com conta"):
    corpo = ultimo_corpo("POST", "card-acquirers")
    confere("o POST leva a FP Banco", bool(corpo) and corpo.get("bank_account_id") == contas_api["FP Banco"], corpo)
    confere_quando("a lista mostra a conta de recebimento da nova", lambda: "Conta de recebimento: " + rotulo_conta("FP Banco") in linha_em(CARTOES, NOVA), 30, lambda: linha_em(CARTOES, NOVA))

passo("17. Q687: escolher a maquininha na forma preenche só a conta vazia")
CONTA_FORMA = "Conta de destino"
nas_configuracoes()
confere("abre Nova forma", abrir_painel("Nova forma de pagamento"))
preencher("Nome", "FP Forma Maq")
escolher("Tipo", "Cartão de débito")
preencher("Taxa do débito", "1")
confere("a conta de destino começa vazia", valor_do_campo(CONTA_FORMA) == "Escolha a conta", valor_do_campo(CONTA_FORMA))
confere("escolhe a maquininha " + NOVA, escolher("Maquininha", NOVA) is True)
time.sleep(2)
confere("o campo Conta de destino mostra a conta da maquininha (e ela fica)", valor_do_campo(CONTA_FORMA) == "FP Banco", valor_do_campo(CONTA_FORMA))
marcar("Ligada", True)
if salvar_e_fechar("grava a forma ligada só com o que a maquininha preencheu"):
    corpo = ultimo_corpo("POST", "payment-methods")
    confere("a conta preenchida vai no POST", bool(corpo) and corpo.get("bank_account_id") == contas_api["FP Banco"], corpo)
    confere_quando("a lista mostra a forma Ligada na FP Banco", lambda: "Ligada" in linha_em(FORMAS, "FP Forma Maq") and "FP Banco ·" in linha_em(FORMAS, "FP Forma Maq"), 30, lambda: linha_em(FORMAS, "FP Forma Maq"))
confere("abre outra Nova forma", abrir_painel("Nova forma de pagamento"))
confere("escolhe a FP Banco Dois antes", escolher(CONTA_FORMA, "FP Banco Dois") is True)
confere("depois escolhe a maquininha " + NOVA, escolher("Maquininha", NOVA) is True)
time.sleep(2)
confere("a conta já escolhida não é trocada", valor_do_campo(CONTA_FORMA) == "FP Banco Dois", valor_do_campo(CONTA_FORMA))
fechar_painel()
nova_id = next((a["id"] for a in api("GET", "/api/v1/emporio/card-acquirers")["body"]["data"] if a["name"] == NOVA), None)
r = api("POST", "/api/v1/emporio/payment-methods", {"name": "FP Sem Conta", "kind": "debito", "acquirer_id": nova_id, "bank_account_id": None, "days": 1, "installments_enabled": False, "all_establishments": True, "establishment_ids": [], "enabled": False, "fees": [{"installments": 1, "fee_pct": 1, "fee_fixed": 0}]})
confere("uma forma sem conta, com a maquininha que tem conta (pela API)", r["status"] in (200, 201), r)
nas_configuracoes()
confere("abre o Editar da forma sem conta", abrir_na_linha(FORMAS, "FP Sem Conta"))
time.sleep(1.5)
confere("abrir a edição não preenche a conta sozinho", valor_do_campo(CONTA_FORMA) == "Escolha a conta", valor_do_campo(CONTA_FORMA))
fechar_painel()

passo("18. Q687: forma noutra empresa que a maquininha: recusa embaixo de Maquininha")
r = api("POST", "/api/v1/emporio/establishments", {"name": "FP Loja B", "company_id": empresa_b})
confere("cria a FP Loja B na segunda empresa", r["status"] in (200, 201), r)
nas_configuracoes()
confere("abre Nova forma para a segunda empresa", abrir_painel("Nova forma de pagamento"))
preencher("Nome", "FP Forma B")
escolher("Tipo", "Cartão de débito")
preencher("Taxa do débito", "1")
confere("escolhe a FP Conta B", escolher(CONTA_FORMA, "FP Conta B") is True)
marcar("Todas as lojas", False)
confere("marca só a FP Loja B", marcar("FP Loja B", True) is True)
confere("escolhe a maquininha " + NOVA + " (conta na empresa A)", escolher("Maquininha", NOVA) is True)
FRASE_FORMA = "A maquininha " + NOVA + " recebe em outra empresa. Escolha uma conta da mesma empresa ou outra maquininha. Para mudar a maquininha de empresa, tire antes a conta dela."
recusa_no_campo("Forma", "Maquininha", "acquirer_id", FRASE_FORMA)
confere("Forma: a Conta de destino fica sem recusa", erro_do_campo(CONTA_FORMA) == "", erro_do_campo(CONTA_FORMA))
escolher(CONTA_FORMA, "FP Banco")
confere("Forma: trocar a conta tira a recusa da Maquininha", erro_do_campo("Maquininha") == "", erro_do_campo("Maquininha"))
fechar_painel()

passo("19. Q687: trocar a conta da maquininha com forma ligada noutra empresa: recusa no campo")
nas_configuracoes()
confere("abre o Editar da " + NOVA, abrir_na_linha(CARTOES, NOVA))
confere("escolhe a conta da outra empresa", escolher(CAMPO_CONTA, rotulo_conta("FP Conta B", EMPB)) is True)
FRASE_MAQ = "Estas formas usam conta de outra empresa: FP Forma Maq. Para mudar de empresa, deixe esta maquininha sem conta, troque a conta das formas e depois escolha a conta aqui."
recusa_no_campo("Maquininha", CAMPO_CONTA, "bank_account_id", FRASE_MAQ)
confere("a saída da frase: escolhe 'Sem conta de recebimento'", escolher(CAMPO_CONTA, SEM_CONTA) is True)
salvar_e_fechar("sem conta, a maquininha salva")

passo("20. Q687: reativar forma cuja maquininha passou para outra empresa")
nas_configuracoes()
confere("volta a conta da " + NOVA + " para a FP Banco", abrir_na_linha(CARTOES, NOVA) and escolher(CAMPO_CONTA, rotulo_conta("FP Banco")) is True)
salvar_e_fechar("grava a FP Banco")
confere("arquiva a FP Forma Maq", clicar_na_linha(FORMAS, "FP Forma Maq", "Arquivar"))
confere_quando("ela fica Arquivada", lambda: "Arquivada" in linha_em(FORMAS, "FP Forma Maq"), 40, lambda: linha_em(FORMAS, "FP Forma Maq"))
confere("abre o Editar da " + NOVA, abrir_na_linha(CARTOES, NOVA))
confere("passa a conta para a outra empresa", escolher(CAMPO_CONTA, rotulo_conta("FP Conta B", EMPB)) is True)
salvar_e_fechar("com a forma arquivada, a troca passa")
FRASE_REATIVAR = "A maquininha " + NOVA + " hoje recebe em outra empresa. Para reativar esta forma, deixe a maquininha sem conta, ou crie uma forma nova com uma conta da mesma empresa."


def corpo_da_pagina():
    return (js("document.body.innerText") or "").replace(NBSP, " ")


nas_configuracoes()
celular(True)
confere("clica em Reativar", clicar_na_linha(FORMAS, "FP Forma Maq", "Reativar"))
confere_quando("a tela mostra a frase inteira da recusa de reativar", lambda: FRASE_REATIVAR in corpo_da_pagina(), 40, lambda: corpo_da_pagina()[-600:])
caixa_aviso = js("(() => { const els = Array.from(document.querySelectorAll('body *')).filter(e => e.children.length === 0 && (e.innerText || '').includes('hoje recebe em outra empresa') && e.getBoundingClientRect().width > 2); return els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }); })()")
confere("390 px: o aviso da recusa cabe na tela", bool(caixa_aviso) and all(l >= 0 and r <= 390 for l, r in caixa_aviso) and sem_rolagem_horizontal(), [caixa_aviso, medida()])
celular(False)
time.sleep(2)
confere("a forma continua arquivada", "Arquivada" in linha_em(FORMAS, "FP Forma Maq"), linha_em(FORMAS, "FP Forma Maq"))
nas_configuracoes()
confere("a saída: tira a conta da " + NOVA, abrir_na_linha(CARTOES, NOVA) and escolher(CAMPO_CONTA, SEM_CONTA) is True)
salvar_e_fechar("grava a maquininha sem conta")
nas_configuracoes()
confere("clica em Reativar de novo", clicar_na_linha(FORMAS, "FP Forma Maq", "Reativar"))
confere_quando("agora a forma reativa", lambda: "Arquivada" not in linha_em(FORMAS, "FP Forma Maq") and bool(linha_em(FORMAS, "FP Forma Maq")), 40, lambda: linha_em(FORMAS, "FP Forma Maq"))

passo("21. Q687: mudar a empresa de uma conta que a maquininha usa, com a forma noutra conta")
FRASE_CONTA = "A mudança deixaria a maquininha FP Maq Empresa e as formas dela em empresas diferentes. Deixe a maquininha sem conta antes de mudar a empresa desta conta."
CONTAS = "/emporio/caixa?aba=contas"


def abrir_conta(nome):
    fim_em = time.time() + 90
    while time.time() < fim_em:
        js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.querySelector('td') && x.querySelector('td').innerText.split('\\n')[0].trim() === " + repr(nome) + " && Array.from(x.querySelectorAll('button')).some(y => y.innerText.trim() === 'Editar')); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); if (b) b.click(); })()")
        if esperar(painel_aberto, 6):
            time.sleep(1)
            return True
    return False


ir(CONTAS)
confere("abre o Editar da FP Conta Maq", abrir_conta("FP Conta Maq"))
confere("escolhe a outra empresa", escolher("Empresa", EMPB) is True)
recusa_no_campo("Conta", "Empresa", "company_id", FRASE_CONTA)
fechar_painel()


def empresa_da_conta():
    return next((c.get("company_id") for c in api("GET", "/api/v1/emporio/bank-accounts")["body"]["data"] if c["name"] == "FP Conta Maq"), None)


confere("a conta não mudou de empresa", empresa_da_conta() != empresa_b, empresa_da_conta())
nas_configuracoes()
confere("a saída: tira a conta da FP Maq Empresa", abrir_na_linha(CARTOES, "FP Maq Empresa") and escolher(CAMPO_CONTA, SEM_CONTA) is True)
salvar_e_fechar("grava a FP Maq Empresa sem conta")
ir(CONTAS)
confere("repete a mudança", abrir_conta("FP Conta Maq") and escolher("Empresa", EMPB) is True)
if salvar_e_fechar("agora a conta muda de empresa"):
    confere_quando("a API confirma a empresa nova", lambda: empresa_da_conta() == empresa_b, 30, empresa_da_conta)

fim()
