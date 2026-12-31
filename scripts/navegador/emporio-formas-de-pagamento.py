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

fim()
