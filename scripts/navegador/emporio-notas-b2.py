# Validacao viva da Onda B2 do Emporio (LANCAR a nota recebida), pelas telas, com tres notas INVENTADAS que o cenario
# importa pela propria action (assinadas por certificados de teste; nenhuma nota real):
#
#   0. entrar como Financeiro e achar as tres notas pendentes
#   1. nota 5001 (mercadoria em caixa, combustivel, bonificado, 2 duplicatas): o painel abre com as sugestoes do CFOP
#      e as recusas embaixo dos campos
#   2. nota 5001: loja, produto e embalagem "Caixa com 600", brinde, folha, totais, e recusa das parcelas que passam
#      do total
#   3. lancar a nota 5001 com 75,00 e 65,00 (divisao nao redonda) e ver o que gerou (loja, quem, compra, 4 contas
#      somando 100,00 e 40,00, cada duplicata fechada), o destino de cada item, "Lancada: Compra e despesa" na lista,
#      e nao ha como voltar com a compra viva
#   4. nota 5002: o item do mesmo codigo ja vem ligado (vinculo), recusa das parcelas que nao fecham no campo (tela e rota)
#   5. nota 5003 a vista: gaveta sem turno recusa em "Caixa de onde saiu o dinheiro"; conta sem saldo pede a confirmacao
#      e, confirmada, lanca como despesa e o saldo da conta fica negativo
#   6. voltar a nota 1: a rota recusa com a compra viva; com a compra e as contas canceladas, o botao aparece, a nota
#      volta a Pendente e o vinculo continua valendo
#   7. nota 5004 (CFOP 5949 com codigo de barras de produto do catalogo)
#   8. nota 5005 (fornecedor arquivado)
#
# cenario: scripts/_cenario-emporio-notas-b2.ts
# sessao: fin nb2-fin@teste.local
# sessao: dono nb2-dono@teste.local
import re
import subprocess

NBSP = chr(160)
SALDO_CONTA = "Conta: NB2 Conta (R$" + NBSP + "50,00)"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:700].replace("\n", " | ")) if detalhe != "" else "")


_erro_da_lib = erro_do_campo


def erro_do_campo(rotulo):
    """A recusa do campo, com o espaco sem quebra dos valores (R$ 1,00) trocado por espaco comum."""
    return (_erro_da_lib(rotulo) or "").replace(NBSP, " ")


def pagina():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def tem(texto):
    return texto.lower() in pagina().lower()


def tem_no_painel(texto):
    return texto.lower() in painel().lower()


def caminho():
    return js("location.pathname + location.search") or ""


def foco_no_campo(rotulo):
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return !!l && document.activeElement === document.getElementById(l.htmlFor); })()"))


def escolher_na_lista(aria, opcao):
    """Select (Radix) pelo aria-label do gatilho, dentro do painel aberto."""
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


def gatilho_texto(aria):
    """O texto que o gatilho do select mostra (o valor escolhido)."""
    return (js("(() => { const b = Array.from(document.querySelectorAll('button[role=combobox]')).find(x => x.getAttribute('aria-label') === " + repr(aria) + "); return b ? b.innerText : 'SEM GATILHO'; })()") or "").replace(NBSP, " ").strip()


def preencher_aria(aria, valor):
    return js("(() => { const el = Array.from(document.querySelectorAll('input')).find(x => x.getAttribute('aria-label') === " + repr(aria) + "); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def valor_aria(aria):
    return js("(() => { const el = Array.from(document.querySelectorAll('input')).find(x => x.getAttribute('aria-label') === " + repr(aria) + "); return el ? el.value : 'SEM CAMPO'; })()")


def escolher_folha(nome):
    """O seletor de subcentro: abre o botao do campo e toca na opcao cujo texto traz `nome`."""
    r = js("(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Centro de custo da despesa'); const b = l && document.getElementById(l.htmlFor); if (!b) return 'SEM CAMPO'; b.click(); return true; })()")
    if r is not True:
        return r
    esperar(lambda: js("!!document.querySelector('[role=listbox]')"), 20)
    ok = js("(() => { const o = Array.from(document.querySelectorAll('[role=listbox] [role=option]')).find(x => x.innerText.includes(" + repr(nome) + ")); if (!o) return false; o.click(); return true; })()")
    time.sleep(0.8)
    return True if ok else "SEM OPCAO"


def texto_do_campo_folha():
    return (js("(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Centro de custo da despesa'); const b = l && document.getElementById(l.htmlFor); return b ? b.innerText : 'SEM CAMPO'; })()") or "").replace(NBSP, " ")


def n_dialogs():
    return js("document.querySelectorAll('[role=dialog]').length") or 0


# O painel de dentro (Criar produto) e o ultimo dialog: os helpers da biblioteca olham o primeiro.
_ULTIMO = "(() => { const ds = document.querySelectorAll('[role=dialog]'); return ds[ds.length - 1]; })()"
_CAMPO_INTERNO = "(() => { const d = " + _ULTIMO + "; const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === %s); return l && document.getElementById(l.htmlFor); })()"


def criar_produto_do_item3():
    js("(() => { const b = Array.from(document.querySelectorAll('button')).filter(x => x.innerText.trim() === 'Criar produto'); if (b.length) b[b.length - 1].click(); })()")
    esperar(lambda: n_dialogs() >= 2, 40)
    time.sleep(1.0)
    return n_dialogs() >= 2


def preencher_interno(rotulo, valor):
    return js("(() => { const el = " + (_CAMPO_INTERNO % repr(rotulo)) + "; if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def valor_interno(rotulo):
    return js("(() => { const el = " + (_CAMPO_INTERNO % repr(rotulo)) + "; return el ? el.value : 'SEM CAMPO'; })()")


def erro_interno(rotulo):
    return (js("(() => { const el = " + (_CAMPO_INTERNO % repr(rotulo)) + "; if (!el || el.getAttribute('aria-invalid') !== 'true') return ''; return (el.getAttribute('aria-describedby') || '').split(' ').map(i => (document.getElementById(i) || {}).innerText || '').join(' ').trim() || 'invalido sem texto'; })()") or "").replace(NBSP, " ")


def escolher_interno(rotulo, opcao):
    aberto = _abrir_select(_CAMPO_INTERNO % repr(rotulo))
    if aberto != "ABERTO":
        return aberto
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === " + repr(opcao) + ")")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def produtos_com_nome(trecho):
    """Quantos produtos do catalogo trazem `trecho` no nome (pela API, com a sessao do navegador)."""
    r = api("GET", "/api/v1/emporio/products?q=" + trecho.replace(" ", "%20"))
    dados = ((r or {}).get("body") or {}).get("data")
    if isinstance(dados, dict):
        dados = dados.get("items") or dados.get("products") or []
    return len(dados or [])


def enviar_interno():
    js("(() => { const d = " + _ULTIMO + "; const b = d && d.querySelector('button[type=submit]'); if (b) b.click(); })()")


def abrir_lancar():
    clicar("Lançar")
    esperar(lambda: painel_aberto() and tem_no_painel("Itens da nota"), 40)
    time.sleep(1.5)
    return painel_aberto()


def fechar_painel():
    js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    esperar(lambda: not painel_aberto(), 10)


def id_da_nota(numero):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(str(numero)) + ")); const a = tr && tr.querySelector('a'); return a ? a.getAttribute('href').split('/').pop() : ''; })()") or ""


def linha_da_lista(numero):
    return (js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(str(numero)) + ")); return tr ? tr.innerText : ''; })()") or "").replace(NBSP, " ")


def reais(texto):
    """'R$ 1.234,50' (com ou sem NBSP) em centavos."""
    m = re.search(r"R\$\s*(-?[\d.]+),(\d{2})", texto.replace(NBSP, " "))
    return int(m.group(1).replace(".", "")) * 100 + int(m.group(2)) if m else None


def contas_da_nota():
    """As linhas da tabela 'Conta a pagar' da nota lancada: [descricao, vencimento, valor em centavos, situacao]."""
    linhas = js("(() => { const t = Array.from(document.querySelectorAll('main table')).find(x => x.innerText.toLowerCase().includes('conta a pagar')); if (!t) return []; return Array.from(t.querySelectorAll('tbody tr')).map(r => Array.from(r.querySelectorAll('td')).map(c => c.innerText)); })()") or []
    return [[c[0], c[1], reais(c[2]), c[3]] for c in linhas]


def nota_pela_api(nid):
    r = api("GET", "/api/v1/emporio/received-invoices/" + nid)
    return (r or {}).get("body", {}).get("data") if r else None


# --- 0 ---------------------------------------------------------------------------------
passo("0. Entrar como Financeiro e achar as tres notas pendentes")
entrar("fin")
ir("/emporio/compras/notas")
ID1 = id_da_nota(5001)
ID2 = id_da_nota(5002)
ID3 = id_da_nota(5003)
ID4 = id_da_nota(5004)
ID5 = id_da_nota(5005)
confere("as tres notas estao na lista, Pendentes", bool(ID1 and ID2 and ID3) and all("Pendente" in linha_da_lista(n) for n in (5001, 5002, 5003)), [ID1, ID2, ID3])

# --- 1 ---------------------------------------------------------------------------------
passo("1. Nota 5001: abrir o painel, ver as sugestoes do CFOP e as recusas embaixo dos campos")
ir("/emporio/compras/notas/" + ID1)
confere("a nota pendente oferece o botao Lancar", bool(js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Lançar')")), pagina()[:200])
confere("o painel Lancar abre", abrir_lancar(), "")
confere("o titulo do painel e Lancar a NF 5001", "Lançar a NF 5001" in painel(), painel()[:120])
confere("com duas lojas, o campo Loja aparece", bool(js("Array.from(document.querySelectorAll('[role=dialog] label')).some(l => l.innerText.replace('*','').trim() === 'Loja')")), "")
confere("a tabela de itens mostra os CFOP de saida 5.102, 5.656 e 5.910 (os da nota real)", all(c in pagina() for c in ("5102", "5656", "5910")), "")
confere("o destino do item 1 vem Uso e consumo (CFOP 5102)", gatilho_texto("Destino do item 1") == "Uso e consumo", gatilho_texto("Destino do item 1"))
confere("com a classe Tributado marcada", bool(js("(() => { const r = document.querySelector('[role=dialog] input[name=item-1-classe][value=tributado]'); return !!r && r.checked; })()")), "")
confere("e o CFOP de entrada sugerido e o 1.556", "CFOP de entrada sugerido: 1.556." in painel(), painel()[:900])
confere("o NCM e o CFOP aparecem no item", "NCM " in painel() and "CFOP 5102" in painel(), painel()[:900])
confere("o resumo conta os itens por destino", "3 itens: 1 de uso e consumo" in painel(), painel()[-300:])
confere("o destino do item 2 vem Outra despesa (CFOP 5656)", gatilho_texto("Destino do item 2") == "Outra despesa", gatilho_texto("Destino do item 2"))
confere("o destino do item 3 vem Bonificacao (CFOP 5910)", gatilho_texto("Destino do item 3") == "Bonificação", gatilho_texto("Destino do item 3"))
confere("a origem da sugestao e dita (pelo CFOP)", painel().count("Destino sugerido pelo CFOP da nota.") == 3, painel().count("Destino sugerido pelo CFOP da nota."))
confere("o Financeiro ve Criar produto (quem lanca a nota cria o produto pela nota)", "Criar produto" in painel(), "")
confere("com destino em todos, os totais aparecem (nada de 'Escolha o destino')", "Escolha o destino de todos os itens" not in painel() and "A pagar:" in painel(), painel()[-500:])

confere("troca o item 1 para Mercadoria para revenda", escolher_na_lista("Destino do item 1", "Mercadoria para revenda") is True, "")
enviar_painel()
esperar(lambda: erro_do_campo("Loja"), 20)
confere("sem loja: a recusa fica embaixo do campo Loja", erro_do_campo("Loja") == "Escolha a loja que recebeu a nota.", erro_do_campo("Loja"))
confere("item sem produto: a recusa fica embaixo do Produto do item", erro_do_campo("Produto") == "Ligue o item 1 (Parafuso em caixa NB2) a um produto.", erro_do_campo("Produto"))
confere("despesa sem folha: a recusa fica embaixo do campo da folha", erro_do_campo("Centro de custo da despesa") == "Escolha o centro de custo da despesa.", erro_do_campo("Centro de custo da despesa"))
confere("o foco foi para o primeiro campo recusado (Loja)", esperar(lambda: foco_no_campo("Loja"), 10), js("document.activeElement && (document.activeElement.id + '|' + document.activeElement.tagName)"))
confere("nenhuma recusa foi para o rodape (so 3 recusas no painel)", sum(1 for r in ("Escolha a loja que recebeu a nota.", "Ligue o item 1", "Escolha o centro de custo da despesa.") if painel().count(r) == 1) == 3, painel()[-300:])

# --- 2 ---------------------------------------------------------------------------------
passo("2. Nota 5001: loja, produto e embalagem, brinde, folha, totais e parcelas")
confere("escolhe a loja Norte", escolher("Loja", "NB2 Loja Norte") is True, "")
confere("a recusa da loja some ao escolher", esperar(lambda: erro_do_campo("Loja") == "", 10), erro_do_campo("Loja"))
confere("liga o item 1 ao Parafuso NB2", escolher_produto(1, "Parafuso NB2") is True, "")
confere("o item 1 mostra a embalagem Em un (unidade-base) e a quantidade 2", "Entra no estoque: 2 un" in painel(), painel()[:900])
confere("escolhe a embalagem Caixa com 600", escolher_na_lista("Embalagem do item 1", "Caixa com 600") is True, "")
confere("2 caixas de 600 entram como 1.200 un", "Entra no estoque: 1.200 un" in painel(), painel()[:900])

# O Financeiro cria o produto do item 3 (bonificacao) pela propria nota, com a embalagem, numa chamada so (Q501).
confere("o painel de Criar produto abre para o item 3", criar_produto_do_item3(), "")
enviar_interno()
esperar(lambda: erro_interno("Categoria"), 20)
confere("sem categoria: a recusa fica embaixo de Categoria", erro_interno("Categoria") == "Escolha a categoria.", erro_interno("Categoria"))
confere("sem unidade-base: a recusa fica embaixo de Unidade-base", erro_interno("Unidade-base").startswith("Escolha a unidade-base"), erro_interno("Unidade-base"))
confere("o nome vem da descricao do item", valor_interno("Nome") == "Brinde da campanha NB2", valor_interno("Nome"))
preencher_interno("Nome", "Brinde Novo NB2")
confere("escolhe a categoria Sementes", escolher_interno("Categoria", "Sementes") is True, "")
confere("escolhe a unidade-base Unidade", escolher_interno("Unidade-base", "Unidade") is True, "")
js("(() => { const ds = document.querySelectorAll('[role=dialog]'); const d = ds[ds.length - 1]; const c = Array.from(d.querySelectorAll('label')).find(l => l.innerText.includes('Criar também a embalagem')); if (c) c.querySelector('input').click(); })()")
confere("marca criar a embalagem e os campos dela aparecem", bool(esperar(lambda: erro_interno("Nome da embalagem") == "" and valor_interno("Nome da embalagem") != "SEM CAMPO", 10)), "")
preencher_interno("Nome da embalagem", "Caixa com 10")
preencher_interno("Quantidade na unidade-base", "10")
preencher_interno("Código de barras", "123")
enviar_interno()
confere("codigo de barras invalido: a recusa do servidor cai embaixo do campo da embalagem", bool(esperar(lambda: erro_interno("Código de barras") != "", 40)), erro_interno("Código de barras") + " || " + painel()[-300:])
confere("o painel do produto segue aberto e nada nasceu (transacao unica)", n_dialogs() >= 2 and produtos_com_nome("Brinde Novo") == 0, produtos_com_nome("Brinde Novo"))
preencher_interno("Código de barras", "")
enviar_interno()
confere("criado: o painel interno fecha", bool(esperar(lambda: n_dialogs() == 1, 60)), "")
confere("sanidade da busca: o produto criado pela nota aparece uma vez no catalogo", produtos_com_nome("Brinde Novo") == 1, produtos_com_nome("Brinde Novo"))
confere("o produto novo ja esta no item 3", bool(esperar(lambda: produto_do_item(3) == "Brinde Novo NB2", 40)), produto_do_item(3))
confere("e a embalagem Caixa com 10 tambem", bool(esperar(lambda: gatilho_texto("Embalagem do item 3") == "Caixa com 10", 40)), gatilho_texto("Embalagem do item 3"))
confere("depois do refresh, o aviso de produto fora da lista nao aparece", bool(esperar(lambda: "O produto ligado não está na lista" not in painel(), 20)), "")
confere("a bonificacao entra com custo zero", "com custo zero" in painel(), painel()[:1200])
confere("escolhe a folha Frete de entrega NB2", escolher_folha("Frete de entrega NB2") is True, texto_do_campo_folha())
confere("o botao da folha mostra a escolhida", "Frete de entrega NB2" in texto_do_campo_folha(), texto_do_campo_folha())
t = painel()
confere("total da compra R$ 100,00", "Compra: R$ 100,00" in t, t[-700:])
confere("total da despesa R$ 40,00", "Despesa: R$ 40,00" in t, "")
confere("a bonificacao R$ 10,00", "Bonificação: R$ 10,00" in t, "")
confere("a pagar R$ 140,00 (150 da nota menos 10 bonificados)", "A pagar: R$ 140,00" in t, "")
confere("as parcelas nascem das duplicatas (75,00 e 75,00)", valor_aria("Valor da parcela 1") == "75,00" and valor_aria("Valor da parcela 2") == "75,00", [valor_aria("Valor da parcela 1"), valor_aria("Valor da parcela 2")])
confere("o painel diz que as parcelas passam R$ 10,00", "As parcelas passam R$ 10,00 do total." in t, t[-400:])

enviar_painel()
esperar(lambda: erro_do_campo("Parcelas"), 20)
confere("parcelas que passam: a recusa fica embaixo do campo Parcelas", erro_do_campo("Parcelas") == "As parcelas somam R$ 150,00 e a nota tem R$ 140,00 a pagar.", erro_do_campo("Parcelas"))
confere("o foco foi para as parcelas", esperar(lambda: foco_no_campo("Parcelas"), 10), js("document.activeElement && (document.activeElement.id + '|' + document.activeElement.tagName)"))
confere("a nota continua Pendente (nada foi gravado)", (nota_pela_api(ID1) or {}).get("status") == "pendente", "")
preencher_aria("Valor da parcela 2", "65,00")
confere("digitar a parcela limpa a recusa e diz que fecha", esperar(lambda: erro_do_campo("Parcelas") == "" and "As parcelas fecham o total a pagar." in painel(), 10), painel()[-300:])

# --- 3 ---------------------------------------------------------------------------------
passo("3. Lancar a nota 5001 e ver o que ela gerou")
enviar_painel()
confere("o painel fecha e a nota vira Lancada: Compra e despesa", bool(esperar(lambda: (not painel_aberto()) and "Lançada: Compra e despesa" in pagina(), 90)), pagina()[:300])
t = pagina()
confere("a secao 'O que a nota gerou' traz a loja, quem lancou e a compra recebida", "O que a nota gerou" in t and "NB2 Loja Norte" in t and "NB2 Financeiro" in t and "R$ 100,00, mercadoria recebida" in t, t[:700])
contas = contas_da_nota()
despesas = [c for c in contas if c[0].startswith("NF 5001")]
compras = [c for c in contas if not c[0].startswith("NF 5001")]
confere("quatro contas: duas da compra e duas da despesa", len(contas) == 4 and len(despesas) == 2 and len(compras) == 2, contas)
confere("a compra soma R$ 100,00 e a despesa R$ 40,00", sum(c[2] for c in compras) == 10000 and sum(c[2] for c in despesas) == 4000, contas)
confere("cada duplicata fecha: 10/01/2027 = 75,00 e 10/02/2027 = 65,00", sum(c[2] for c in contas if c[1] == "10/01/2027") == 7500 and sum(c[2] for c in contas if c[1] == "10/02/2027") == 6500, contas)
confere("nenhuma parte e zero ou negativa e todas estao A pagar", all(c[2] > 0 and c[3] == "A pagar" for c in contas), contas)
confere("a descricao da despesa traz a parcela", any(c[0] == "NF 5001, parcela 2 de 2" for c in despesas), [c[0] for c in despesas])
linhas_itens = js("(() => { const t = Array.from(document.querySelectorAll('main table')).find(x => x.innerText.toLowerCase().includes('cfop')); return Array.from(t.querySelectorAll('tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ')); })()") or []
confere("o item 1 mostra Mercadoria para revenda, o produto e a embalagem", len(linhas_itens) == 3 and "Mercadoria para revenda" in linhas_itens[0] and "Parafuso NB2, Caixa com 600" in linhas_itens[0], linhas_itens[:1])
confere("o item 2 mostra Outra despesa e a folha", "Outra despesa" in linhas_itens[1] and "Frete de entrega NB2" in linhas_itens[1], linhas_itens[1:2])
confere("o item 3 mostra Bonificacao e o Brinde", "Bonificação" in linhas_itens[2] and "Brinde Novo NB2, Caixa com 10" in linhas_itens[2], linhas_itens[2:3])
confere("com a compra viva, nao ha botao Voltar para pendente", not js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Voltar para pendente')"), "")
confere("a frase diz para cancelar a compra e arquivar as contas", "Para voltar esta nota, cancele antes a compra e arquive as contas que ela gerou." in pagina(), "")
confere("o botao Lancar sumiu da nota lancada", not js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Lançar')"), "")

ir("/emporio/compras/notas")
confere("a lista mostra 'Lancada: Compra e despesa' na 5001 e Pendente na 5002", "Lançada: Compra e despesa" in linha_da_lista(5001) and "Pendente" in linha_da_lista(5002), [linha_da_lista(5001), linha_da_lista(5002)])

# --- 4 ---------------------------------------------------------------------------------
passo("4. Nota 5002: o item do mesmo codigo ja vem ligado; parcelas que nao fecham recusam no campo")
ir("/emporio/compras/notas/" + ID2)
confere("o painel Lancar abre na 5002", abrir_lancar(), "")
confere("o item 1 ja vem Mercadoria para revenda", gatilho_texto("Destino do item 1") == "Mercadoria para revenda", gatilho_texto("Destino do item 1"))
confere("o item 1 ja vem ligado ao Parafuso NB2", produto_do_item(1) == "Parafuso NB2", produto_do_item(1))
confere("o item 1 ja vem com a embalagem Caixa com 600", gatilho_texto("Embalagem do item 1") == "Caixa com 600", gatilho_texto("Embalagem do item 1"))
confere("a origem diz que e como na ultima nota do fornecedor", "Ligado como na última nota deste fornecedor." in painel(), painel()[:900])
confere("1 caixa de 600 entra como 600 un", "Entra no estoque: 600 un" in painel(), painel()[:900])
confere("o item 2 (outro codigo, sem vinculo) vem Outra despesa pelo CFOP", gatilho_texto("Destino do item 2") == "Outra despesa", gatilho_texto("Destino do item 2"))
print("   folha ja sugerida na 5002: " + texto_do_campo_folha())
if "Frete de entrega NB2" not in texto_do_campo_folha():
    escolher_folha("Frete de entrega NB2")
escolher("Loja", "NB2 Loja Sul")
confere("a parcela vem da duplicata (70,00)", valor_aria("Valor da parcela 1") == "70,00", valor_aria("Valor da parcela 1"))
preencher_aria("Valor da parcela 1", "10,00")
confere("o painel diz quanto falta fechar", esperar(lambda: "Falta fechar R$ 60,00." in painel(), 10), painel()[-300:])
enviar_painel()
esperar(lambda: erro_do_campo("Parcelas"), 20)
confere("parcelas que nao fecham: recusa embaixo do campo", erro_do_campo("Parcelas") == "As parcelas somam R$ 10,00 e a nota tem R$ 70,00 a pagar.", erro_do_campo("Parcelas"))
confere("o foco foi para as parcelas", esperar(lambda: foco_no_campo("Parcelas"), 10), "")

# O servidor recusa o mesmo, no mesmo campo (a tela nao e a unica guarda).
lojas = (api("GET", "/api/v1/emporio/establishments") or {}).get("body", {}).get("data", [])
sul = next((l["id"] for l in lojas if l.get("name") == "NB2 Loja Sul"), None)
n2 = nota_pela_api(ID2)
corpo = {
    "establishment_id": sul,
    "purchased_at": "2026-11-10",
    "received": True,
    "items": [{"item_number": i["item_number"], "destination": "despesa", "emporio_product_id": None, "presentation_id": None} for i in n2["items"]],
    "payment": {"kind": "parcelas", "installments": [{"due_date": "2027-03-10", "amount": 10}]},
}
centros = (api("GET", "/api/v1/emporio/cost-centers") or {}).get("body", {}).get("data", [])
folha = next((c["id"] for c in centros if c.get("name") == "Frete de entrega NB2"), None)
corpo["cost_center_id"] = folha
r = api("POST", "/api/v1/emporio/received-invoices/" + ID2 + "/launch", corpo)
erro_api = ((r or {}).get("body") or {}).get("error") or {}
confere("a rota tambem recusa (422, campo installments, mesma frase)", (r or {}).get("status") == 422 and erro_api.get("field") == "installments" and (erro_api.get("message") or "").replace(NBSP, " ").startswith("As parcelas somam R$ 10,00 e a nota tem R$ 70,00 a pagar."), r)
confere("a 5002 segue Pendente depois das duas recusas", (nota_pela_api(ID2) or {}).get("status") == "pendente", "")
fechar_painel()

# --- 5 ---------------------------------------------------------------------------------
passo("5. Nota 5003 a vista: gaveta sem turno recusa no campo do caixa; conta sem saldo pede a confirmacao")
ir("/emporio/compras/notas/" + ID3)
confere("o painel Lancar abre na 5003", abrir_lancar(), "")
escolher("Loja", "NB2 Loja Sul")
escolher_folha("Frete de entrega NB2")
t = painel()
confere("sem duplicata, o pagamento nasce A vista e o total e R$ 80,00", "A pagar: R$ 80,00" in t and (js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === 'Pagamento'); const b = l && document.getElementById(l.htmlFor); return b ? b.innerText : ''; })()") or "").strip() == "À vista", t[-500:])
enviar_painel()
esperar(lambda: erro_do_campo("De onde saiu o dinheiro"), 20)
confere("sem escolher a origem: recusa embaixo de 'De onde saiu o dinheiro'", erro_do_campo("De onde saiu o dinheiro") == "Diga de onde saiu o dinheiro: a gaveta da loja ou uma conta.", erro_do_campo("De onde saiu o dinheiro"))
confere("escolhe a Gaveta da loja", escolher("De onde saiu o dinheiro", "Gaveta da loja") is True, "")
enviar_painel()
confere("o Financeiro nao paga pela gaveta: a recusa fica embaixo de 'De onde saiu o dinheiro'", bool(esperar(lambda: erro_do_campo("De onde saiu o dinheiro").startswith("O Financeiro paga pela conta bancária"), 40)), erro_do_campo("De onde saiu o dinheiro") + " || " + painel()[-300:])
confere("a nota segue Pendente", (nota_pela_api(ID3) or {}).get("status") == "pendente", "")
fechar_painel()

# A gaveta sem turno aberto so se alcanca por quem paga pela gaveta (o Dono): a recusa cai no campo do caixa.
entrar("dono")
ir("/emporio/compras/notas/" + ID3)
confere("o Dono abre o painel Lancar na 5003", abrir_lancar(), "")
escolher("Loja", "NB2 Loja Sul")
escolher_folha("Frete de entrega NB2")
escolher("De onde saiu o dinheiro", "Gaveta da loja")
enviar_painel()
esperar(lambda: erro_do_campo("Caixa de onde saiu o dinheiro") or tem_no_painel("turno"), 40)
texto_caixa = erro_do_campo("Caixa de onde saiu o dinheiro")
print("   recusa da gaveta sem turno (campo do caixa): " + repr(texto_caixa))
print("   fim do painel: " + painel()[-420:].replace("\n", " | "))
confere("gaveta sem turno aberto: a recusa fica embaixo de 'Caixa de onde saiu o dinheiro'", texto_caixa != "", painel()[-400:])
confere("a dica do caixa nao repete a recusa (so uma frase 'Nenhum caixa aberto')", painel().count("Nenhum caixa aberto") == 1 and "Abrir o caixa" in painel(), painel()[-400:])
confere("a nota segue Pendente", (nota_pela_api(ID3) or {}).get("status") == "pendente", "")
confere("escolhe a conta NB2 Conta (R$ 50,00)", escolher("De onde saiu o dinheiro", SALDO_CONTA) is True, painel()[-300:])
confere("trocar a origem limpa a recusa do caixa", esperar(lambda: not tem_no_painel("Caixa de onde saiu o dinheiro"), 10), painel()[-300:])
enviar_painel()
confere("a conta de R$ 50,00 pagando R$ 80,00 mostra o aviso de saldo negativo", bool(esperar(lambda: "A conta vai ficar negativa." in painel(), 40)), painel()[-500:])
confere("o botao de enviar passou a dizer Confirmar mesmo assim", bool(js("Array.from(document.querySelectorAll('[role=dialog] button[type=submit]')).some(b => b.innerText.trim() === 'Confirmar mesmo assim')")), "")
confere("nada foi gravado antes da confirmacao", (nota_pela_api(ID3) or {}).get("status") == "pendente", "")
enviar_painel()
confere("confirmado: o painel fecha e a nota vira Lancada: Despesa", bool(esperar(lambda: (not painel_aberto()) and "Lançada: Despesa" in pagina(), 90)), pagina()[:300])
contas = contas_da_nota()
confere("a conta nasce Paga, de R$ 80,00, com a descricao NF 5003", len(contas) == 1 and contas[0][0] == "NF 5003" and contas[0][2] == 8000 and contas[0][3] == "Paga", contas)
confere("nao ha compra (so despesa) e o texto de compra nao aparece", "mercadoria recebida" not in pagina() and "mercadoria ainda não chegou" not in pagina(), "")
dinheiro = (api("GET", "/api/v1/emporio/cash") or {}).get("body", {}).get("data", {})
saldo = next((a.get("balance") for a in dinheiro.get("accounts", []) if a.get("name") == "NB2 Conta"), None)
confere("o saldo da conta ficou em -30,00 (50 menos 80)", saldo == -30, saldo)
ir("/emporio/compras/notas")
confere("a lista mostra 'Lancada: Despesa' na 5003", "Lançada: Despesa" in linha_da_lista(5003), linha_da_lista(5003))

# --- 6 ---------------------------------------------------------------------------------
passo("6. Voltar a nota 5001: a rota recusa com a compra viva; cancelada a compra e as contas, o botao aparece")
r = api("POST", "/api/v1/emporio/received-invoices/" + ID1 + "/reopen")
erro_api = ((r or {}).get("body") or {}).get("error") or {}
confere("voltar com a compra viva: 422 NFE_GEROU_ATIVO com a frase", (r or {}).get("status") == 422 and erro_api.get("code") == "NFE_GEROU_ATIVO" and erro_api.get("message") == "Para voltar esta nota, cancele antes a compra e arquive as contas que ela gerou.", r)
confere("e a nota segue Lancada", (nota_pela_api(ID1) or {}).get("status") == "lancada", "")

entrar("dono")
ir("/emporio")
n1 = nota_pela_api(ID1)
compra_id = ((n1.get("launch") or {}).get("purchase") or {}).get("id")
r = api("POST", "/api/v1/emporio/purchases/" + str(compra_id) + "/cancel", {"reason": "Prova viva da B2"})
confere("o Dono cancela a compra", (r or {}).get("status") == 200, r)
n1 = nota_pela_api(ID1)
vivas = [e for e in n1["launch"]["entries"] if e.get("status") != "cancelled"]
print("   contas ainda vivas depois de cancelar a compra: " + str(len(vivas)) + " de " + str(len(n1["launch"]["entries"])))
for e in vivas:
    api("POST", "/api/v1/emporio/payables/" + e["id"] + "/cancel", {"reason": "Prova viva da B2"})
n1 = nota_pela_api(ID1)
confere("todas as contas ligadas ficaram canceladas e a rota diz que pode voltar", all(e.get("status") == "cancelled" for e in n1["launch"]["entries"]) and n1["launch"]["can_reopen"] is True, n1["launch"])

entrar("fin")
ir("/emporio/compras/notas/" + ID1)
confere("com a compra e as contas canceladas, o botao Voltar para pendente aparece", bool(js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Voltar para pendente')")), pagina()[:300])
confere("a compra aparece como cancelada e as contas Canceladas", ", cancelada" in pagina() and all(c[3] == "Cancelada" for c in contas_da_nota()), contas_da_nota())
confere("a frase de nao poder voltar sumiu", "Para voltar esta nota, cancele antes" not in pagina(), "")
clicar("Voltar para pendente")
confere("a nota volta a Pendente", bool(esperar(lambda: "Voltar para pendente" not in pagina() and "O que a nota gerou" not in pagina() and "Pendente" in pagina(), 60)), pagina()[:300])
confere("e oferece Lancar de novo", bool(js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Lançar')")), "")
confere("o painel reabre com o vinculo valendo (produto e embalagem do item 1)", abrir_lancar() and produto_do_item(1) == "Parafuso NB2" and gatilho_texto("Embalagem do item 1") == "Caixa com 600", [produto_do_item(1), gatilho_texto("Embalagem do item 1")])
fechar_painel()

# --- 7 ---------------------------------------------------------------------------------
passo("7. Nota 5004: codigo de barras com CFOP 5949 (sem destino): a linha 'Achado pelo codigo de barras' so aparece com o destino escolhido")
ir("/emporio/compras/notas/" + ID4)
confere("o painel Lancar abre na 5004", abrir_lancar(), "")
confere("sem destino pelo CFOP (5949), o item 1 pede o destino", gatilho_texto("Destino do item 1") != "Mercadoria para revenda" and "Achado pelo código de barras." not in painel(), [gatilho_texto("Destino do item 1"), painel()[:600]])
confere("escolhe Mercadoria para revenda no item 1", escolher_na_lista("Destino do item 1", "Mercadoria para revenda") is True, "")
confere("o produto do item 1 ja e o Selo NB2 (achado pelo codigo)", bool(esperar(lambda: produto_do_item(1) == "Selo NB2", 20)), produto_do_item(1))
confere("a linha diz 'Achado pelo codigo de barras.'", "Achado pelo código de barras." in painel(), painel()[:900])
confere("trocar o produto tira a linha (o produto ja nao e o do codigo)", escolher_produto(1, "Parafuso NB2") is True and "Achado pelo código de barras." not in painel(), painel()[:900])
fechar_painel()

# --- 8 ---------------------------------------------------------------------------------
passo("8. Nota 5005 de fornecedor arquivado: aviso com link para a ficha; lancar recusa com a frase no rodape")
ir("/emporio/compras/notas/" + ID5)
AVISO_ARQ = "O fornecedor Fornecedor Arquivado NB2 Ltda está arquivado: desarquive em Fornecedores para lançar esta nota."
confere("o aviso do fornecedor arquivado aparece na pagina", AVISO_ARQ in pagina(), pagina()[:500])
confere("o aviso traz o link para a ficha do fornecedor", bool(js("Array.from(document.querySelectorAll('main a')).some(a => /^\\/emporio\\/fornecedores\\/[^/]+$/.test(a.getAttribute('href') || '') && a.innerText.includes('ficha'))")), "")
confere("o botao Lancar continua (a trava e a recusa do servidor)", bool(js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Lançar')")), "")
confere("o painel Lancar abre na 5005", abrir_lancar(), "")
escolher("Loja", "NB2 Loja Norte")
escolher_folha("Frete de entrega NB2")
enviar_painel()
confere("lancar recusa com a frase do fornecedor arquivado no rodape do painel", bool(esperar(lambda: AVISO_ARQ in painel(), 40)), painel()[-400:])
confere("a 5005 segue Pendente", (nota_pela_api(ID5) or {}).get("status") == "pendente", "")
fechar_painel()
ir("/emporio/compras/notas/" + ID1)
confere("uma nota de fornecedor ativo nao mostra o aviso de arquivado", "está arquivado: desarquive" not in pagina(), "")

# O cenario instala o pacote de teste na raiz do repo e cria conta nova: limpar o que ele deixou.
passo("Fim. Limpa o cenario (libera os emails e remove o pacote de teste)")
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-notas-b2.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario das notas foi limpo", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])
