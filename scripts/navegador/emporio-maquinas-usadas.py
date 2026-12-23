# Validacao viva das maquinas usadas:
# `docs/superpowers/specs/2026-12-22-emporio-maquinas-usadas-design.md`
#
# Como DONO da conta "MQ Grupo" (a Vendedora so no passo 7). Todos os valores sao inventados, e os esperados sao
# somados AQUI, a partir do que o roteiro digita:
#   0. DRE antes de tudo: a conta avulsa de R$ 900,00 e despesa (o controle do passo 9)
#   1. Maquina A comprada a prazo pela ficha (valor mais frete), com peca do estoque, servico e conta ligada; o custo da
#      ficha e a soma feita a mao; ela nao aparece em Produtos nem em Estoque; ficha a 390 px sem rolagem
#   2. Vender em reforma recusa na tela; Disponivel, venda achando por `MAQ-`, margem e custo na ficha; a venda nao tem
#      Devolver nem Trocar, e a frase esta no lugar
#   3. Maquina B "ja era nossa" com data no mes FECHADO (aceita); conta paga ao desfazer (COST_PAID); custo com data em mes
#      fechado; unidade da peca trocada com o painel aberto (UNIT_CHANGED)
#   4. Desfazer uma de tres parcelas ligadas diz 3 parcelas e o total, e as tres saem
#   5. Orcamento da B, custo lancado DEPOIS do orcamento, Faturar: o custo e o da hora de faturar
#   6. Maquina F comprada parcelada e ainda nao chegada: a ficha diz que falta receber, e vender recusa
#   7. Vendedora (chave Lancar compra, sem ser gestora): cadastra sem ver o preco
#   8. Arquivar pelo botao, inclusive a "ja era nossa" (a entrada sai junto); a nota pendente so oferece maquina sem entrada e da loja dela; anexos desligados
#   9. DRE: CMV igual aos custos das fichas e nenhum servico, pintura ou pneu como despesa
#  10. Venda comum continua com Devolver e Trocar (o controle do passo 2)
#
# Nao coberto aqui: o envio de anexo (emporio-maquinas-anexos), a compra cancelada e a devolucao pela API (suites), e a
# troca com fiado e Encontro de contas (o Encontro tem roteiro proprio, emporio-encontro-de-contas).
#
# cenario: scripts/_cenario-emporio-maquinas-usadas.ts
# sessao: dono mq-dono@teste.local
# sessao: vend mq-vend@teste.local
import datetime
import os
import tempfile

NBSP = chr(160)
MAQUINAS = "/emporio/maquinas-usadas"
DRE = "/emporio/estatisticas?aba=dre"
CAPTURAS = os.environ.get("TIBE_CAPTURAS") or os.path.join(tempfile.gettempdir(), "tibe-maquinas-usadas")
os.makedirs(CAPTURAS, exist_ok=True)

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:500].replace("\n", " | ")) if detalhe != "" else "")


HOJE = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).date()


def dia10(n):
    """O dia 10 do mes `n` meses depois (ou antes) do atual."""
    m = HOJE.year * 12 + HOJE.month - 1 + n
    return datetime.date(m // 12, m % 12 + 1, 10).isoformat()


# O que o roteiro digita, e as somas feitas a mao.
A_VALOR, A_FRETE, A_PECA_QTD, A_PECA_CUSTO, A_SERVICO, A_PINTURA, A_PRECO = 40000, 1500, 3, 80, 2300, 900, 55000
A_ENTRADA = A_VALOR + A_FRETE
A_REFORMA = A_PECA_QTD * A_PECA_CUSTO + A_SERVICO + A_PINTURA
A_CUSTO = A_ENTRADA + A_REFORMA
B_ENTRADA, B_PNEU, B_DEPOIS_DO_ORCAMENTO, B_PRECO = 18000, 150, 500, 25000
G_ENTRADA = 7000
B_CUSTO = B_ENTRADA + B_PNEU + B_DEPOIS_DO_ORCAMENTO


def reais(v):
    inteiro, centavos = ("%.2f" % v).split(".")
    grupos = []
    while len(inteiro) > 3:
        grupos.insert(0, inteiro[-3:])
        inteiro = inteiro[:-3]
    grupos.insert(0, inteiro)
    return "R$ " + ".".join(grupos) + "," + centavos


def texto(seletor="main"):
    return (js("(document.querySelector(" + repr(seletor) + ") || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return texto("[role=dialog]")


def tem(trecho):
    return trecho.lower() in texto().lower()


def caminho():
    return js("location.pathname") or ""


def foto(nome):
    try:
        capture_screenshot(CAPTURAS + "/" + nome + ".png", full=True, max_dim=1900)
    except Exception as e:
        print("   (sem captura " + nome + ": " + str(e)[:120] + ")")


def numero(rotulo):
    """O <dd> do <dt> `rotulo` (os tres numeros do topo da ficha, os totais e os dados)."""
    return (js("(() => { const dt = Array.from(document.querySelectorAll('main dt')).find(d => d.innerText.trim().toLowerCase() === " + repr(rotulo.lower()) + "); if (!dt) return 'SEM ROTULO'; const dd = dt.parentElement.querySelector('dd'); return dd ? dd.innerText : 'SEM VALOR'; })()") or "").replace(NBSP, " ").strip()


def dados(resposta):
    return ((resposta or {}).get("body") or {}).get("data")


def maquina(mid):
    return dados(api("GET", "/api/v1/emporio/used-machines/" + mid)) or {}


def lista_de_maquinas():
    return (dados(api("GET", "/api/v1/emporio/used-machines")) or {}).get("machines", [])


def numero_de_vendas():
    return len(dados(api("GET", "/api/v1/emporio/sales?limit=500")) or [])


def abrir_painel(rotulo, segundos=90):
    """Clica ate o painel abrir: antes de hidratar o clique nao faz nada."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        clicar(rotulo)
        if esperar(painel_aberto, 5):
            time.sleep(1)
            return True
    return False


def enviar_e_fechar(segundos=90):
    enviar_painel()
    ok = bool(esperar(lambda: not painel_aberto(), segundos))
    if not ok:
        print("   painel nao fechou: " + painel()[:600].replace("\n", " | "))
        foto("painel-preso")
    return ok


def fechar_painel():
    js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => /^(fechar|close|cancelar)$/i.test((x.getAttribute('aria-label') || x.innerText).trim())); if (b) b.click(); })()")
    esperar(lambda: not painel_aberto(), 10)


def preencher_aria(aria, valor):
    return js("(() => { const el = Array.from(document.querySelectorAll('input')).find(x => x.getAttribute('aria-label') === " + repr(aria) + "); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def abrir_maquina(mid):
    ir(MAQUINAS + "/" + mid)
    return bool(esperar(lambda: caminho().endswith(mid) and numero("Código").startswith("MAQ-"), 90))


def recarregar_ate(condicao, segundos=60):
    return bool(esperar(condicao, segundos))


def cadastrar(tipo, marca, modelo, ano, modo, preco=None, situacao=None, loja="MQ Loja"):
    """Abre Nova maquina e preenche o comum; quem chama completa o modo e envia."""
    ir(MAQUINAS)
    confere(marca + ": o painel Nova maquina abre", abrir_painel("Nova máquina"))
    if loja:
        r = escolher("Loja", loja)
        if r is not True:
            print("   loja: " + str(r))
    confere(marca + ": tipo", escolher("Tipo", tipo) is True)
    preencher("Marca", marca)
    preencher("Modelo", modelo)
    preencher("Ano", ano)
    if situacao:
        confere(marca + ": situacao " + situacao, escolher("Situação", situacao) is True)
    if preco is not None:
        confere(marca + ": preco", preencher("Preço de venda (R$)", preco) != "SEM ROTULO")
    confere(marca + ": marca o modo '" + modo + "'", marcar(modo) is True)
    time.sleep(0.8)


def concluir_cadastro(nome):
    enviar_painel()
    ok = bool(esperar(lambda: caminho().startswith(MAQUINAS + "/") and not painel_aberto(), 120))
    confere(nome + ": cadastra e abre a ficha", ok, caminho() + " " + painel()[:400])
    mid = caminho().split("/")[-1] if ok else ""
    if ok:
        esperar(lambda: numero("Código").startswith("MAQ-"), 60)
    return mid


def lancar_conta(o_que, descricao, valor, vencimento, data=None):
    confere(descricao + ": o painel do custo com conta abre", abrir_painel("Custo com conta a pagar"))
    confere(descricao + ": o que e", escolher("O que é", o_que) is True)
    confere(descricao + ": fornecedor", escolher_fornecedor("MQ Fornecedor") is True)
    preencher("Descrição", descricao)
    preencher("Valor (R$)", valor)
    preencher("Vencimento", vencimento)
    if data:
        preencher("Data do custo", data)


def desfazer_de(trecho):
    """Abre o painel Desfazer da linha cujo aria-label contem `trecho`, clicando ate abrir."""
    fim_em = time.time() + 60
    while time.time() < fim_em:
        js("(() => { const b = Array.from(document.querySelectorAll('button[aria-label^=Desfazer]')).find(x => x.getAttribute('aria-label').includes(" + repr(trecho) + ")); if (b) b.click(); })()")
        if esperar(painel_aberto, 5):
            time.sleep(0.8)
            return True
    return False


def abrir_balcao(orcamento=False):
    ir("/emporio/vender")
    confere("o balcao abre", tem("Total da venda"), texto_principal(200))
    if orcamento:
        confere("troca para o modo Orcamento", bool(esperar(lambda: clicar("Orçamento") and esperar(lambda: tem("Total do orçamento"), 6), 40)))


def adicionar(busca, nome):
    clicar_js = "(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.includes(" + repr(nome) + ") && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()"
    achou = esperar(lambda: preencher_aria("Buscar produto", busca) != "SEM CAMPO" and esperar(lambda: js(clicar_js), 6), 40)
    confere("o Vender acha por '" + busca + "' e adiciona " + nome, bool(achou), texto()[:300])


def pagar_e_fechar(valor):
    confere("adiciona dinheiro", clicar("+ Dinheiro"))
    time.sleep(1)
    confere("valor em dinheiro " + valor, preencher_aria("Valor em Dinheiro (R$)", valor) != "SEM CAMPO")
    js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.includes('Fechar a venda')); if (b) b.click(); })()")


def vender(codigo, nome, valor, vendedor=False):
    abrir_balcao()
    confere("escolhe a loja MQ Loja", escolher("Loja", "MQ Loja") is True)
    adicionar(codigo, nome)
    confere("Consumidor final", escolher_cliente("Consumidor final") is True)
    if vendedor:
        r = escolher("Vendedor (opcional)", "MQ Atendente")
        confere("escolhe o vendedor do cadastro", r is True, r)
    pagar_e_fechar(valor)


def saiu_a_venda():
    return bool(esperar(lambda: tem("Venda registrada"), 90))


def link_da_venda():
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Ver a venda'); return a ? a.getAttribute('href') : ''; })()") or ""


def sem_rolagem():
    return js("(() => { const m = document.querySelector('main'); return [document.documentElement.scrollWidth, document.documentElement.clientWidth, m.scrollWidth, m.clientWidth]; })()")


def celular(mid, nome):
    cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
    abrir_maquina(mid)
    m = sem_rolagem()
    confere(nome + " a 390 px: sem rolagem horizontal, com o codigo na tela", m[0] <= m[1] and m[2] <= m[3] and m[1] <= 390 and numero("Código").startswith("MAQ-"), m)
    foto("390-" + nome)
    computador()


def computador():
    cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)


def valor_dre(chave):
    r = js("(() => { const tr = document.querySelector('main tr[data-linha=" + '"' + chave + '"' + "]'); return tr ? tr.querySelector('[data-valor]').innerText : null; })()")
    return None if r is None else r.replace(NBSP, " ").strip()


def abrir_dre():
    ir(DRE)
    return bool(esperar(lambda: valor_dre("cmv") is not None, 150))


LINHAS_DE_DESPESA = ("despesas_fixas", "despesas_variaveis", "sem_classificacao", "resultado_financeiro", "tributos", "depreciacao")


def despesas_da_dre():
    return {k: valor_dre(k) for k in LINHAS_DE_DESPESA if valor_dre(k) is not None}


computador()
entrar("dono")

# --- 0 ---------------------------------------------------------------------------------------------------------
passo("0. DRE antes de tudo: a pintura de R$ 900,00 ainda e despesa")
confere("a DRE abre", abrir_dre(), texto()[:300])
antes = despesas_da_dre()
confere("a conta avulsa de " + reais(A_PINTURA) + " esta numa linha de despesa", any(reais(A_PINTURA) in v for v in antes.values()), antes)

# --- 1 ---------------------------------------------------------------------------------------------------------
passo("1. Maquina A: comprada a prazo pela ficha, peca, servico e conta ligada")
cadastrar("Trator", "Valtra", "BM100", "2012", "Comprei agora", preco=str(A_PRECO))
confere("A: fornecedor", escolher_fornecedor("MQ Fornecedor") is True)
preencher("Valor da máquina (R$)", str(A_VALOR))
preencher("Frete (R$)", str(A_FRETE))
confere("A: a prazo", escolher("Forma de pagamento", "A prazo") is True)
preencher("Vencimento", dia10(1))
confere("A: o painel soma valor e frete", ("Total da compra: " + reais(A_ENTRADA)) in painel(), painel()[-300:])
A = concluir_cadastro("A")
CODIGO_A = numero("Código")
NOME_A = "Trator Valtra BM100 2012 (" + CODIGO_A + ")"
confere("A: a ficha diz a compra com o frete", tem(reais(A_ENTRADA) + " com o frete"), texto()[:700])
confere("A: entrada na ficha " + reais(A_ENTRADA), numero("Entrada") == reais(A_ENTRADA), numero("Entrada"))

confere("A: o painel da peca abre", abrir_painel("Peça do estoque"))
confere("A: escolhe MQ Filtro", escolher("Peça", "MQ Filtro") is True)
confere("A: o painel diz o saldo e o custo da peca", "10 un" in painel() and reais(A_PECA_CUSTO) in painel(), painel()[:500])
preencher("Quantidade (un)", str(A_PECA_QTD))
confere("A: lanca a peca", enviar_e_fechar())
lancar_conta("Serviço de oficina", "MQ Retifica", str(A_SERVICO), HOJE.isoformat())
confere("A: lanca o servico", enviar_e_fechar())

confere("A: o painel Ligar conta abre", abrir_painel("Ligar conta já lançada"))
preencher_aria("Buscar conta", "MQ Pintura")
achou = esperar(lambda: js("(() => { const g = document.querySelector('[role=dialog] [role=radiogroup][aria-label=Contas]'); return !!g && g.querySelectorAll('input').length === 1 && g.innerText.includes('MQ Pintura'); })()"), 40)
confere("A: a busca acha so a conta da pintura", bool(achou), painel()[:600])
marcar("MQ Pintura lancada")
confere("A: o resumo diz quanto entra no custo", bool(esperar(lambda: ("Entra no custo da máquina: " + reais(A_PINTURA)) in painel(), 10)), painel()[:900])
confere("A: o que e", escolher("O que é", "Pintura") is True)
confere("A: liga a conta", enviar_e_fechar())

confere("A: custo somado igual a soma feita a mao (" + reais(A_CUSTO) + ")", recarregar_ate(lambda: numero("Custo somado") == reais(A_CUSTO)), numero("Custo somado"))
confere("A: reforma " + reais(A_REFORMA), numero("Reforma") == reais(A_REFORMA), numero("Reforma"))
confere("A: custo total " + reais(A_CUSTO), numero("Custo total") == reais(A_CUSTO), numero("Custo total"))
confere("A: margem no preco de hoje " + reais(A_PRECO - A_CUSTO), numero("Margem no preço de hoje") == reais(A_PRECO - A_CUSTO), numero("Margem no preço de hoje"))
foto("ficha-A-com-custos")
celular(A, "A-em-reforma")

passo("1b. A maquina fica fora de Produtos e de Estoque")
ir("/emporio/produtos")
confere("Produtos: tem MQ Filtro e nenhuma maquina", bool(esperar(lambda: tem("MQ Filtro"), 60)) and not tem("MAQ-") and not tem("Valtra"), texto()[:500])
ir("/emporio/estoque?aba=tudo")
confere("Estoque: tem MQ Filtro e nenhuma maquina", bool(esperar(lambda: tem("MQ Filtro"), 60)) and not tem("MAQ-") and not tem("Valtra"), texto()[:500])

# --- 2 ---------------------------------------------------------------------------------------------------------
passo("2. Em reforma o Vender recusa; Disponivel, vende e a ficha mostra a margem")
vendas_antes = numero_de_vendas()
vender(CODIGO_A, NOME_A, str(A_PRECO), vendedor=True)
recusa = esperar(lambda: erro_do_campo("Produtos"), 30) or ""
confere("a recusa fica embaixo de Produtos: marque como Disponivel", "Marque a máquina como Disponível antes de vender" in recusa, recusa or texto()[-500:])
confere("nenhuma venda gravada", not tem("Venda registrada") and numero_de_vendas() == vendas_antes, numero_de_vendas())
foto("vender-em-reforma")
abrir_maquina(A)
confere("marca como disponivel", bool(esperar(lambda: clicar("Marcar como disponível") and esperar(lambda: tem("Voltar para reforma"), 10), 60)))
vender(CODIGO_A, NOME_A, str(A_PRECO), vendedor=True)
confere("a venda sai", saiu_a_venda(), texto()[:500])
VENDA_A = link_da_venda()
abrir_maquina(A)
confere("ficha vendida: custo da maquina " + reais(A_CUSTO), numero("Custo da máquina") == reais(A_CUSTO), numero("Custo da máquina"))
confere("ficha vendida: vendida por " + reais(A_PRECO), numero("Vendida por") == reais(A_PRECO), numero("Vendida por"))
confere("ficha vendida: margem " + reais(A_PRECO - A_CUSTO), numero("Margem") == reais(A_PRECO - A_CUSTO), numero("Margem"))
confere("ficha vendida: sem lancar custo, editar nem desfazer", not tem("Peça do estoque\n") and not js("!!Array.from(document.querySelectorAll('main button')).find(b => ['Peça do estoque','Editar','Desfazer','Custo com conta a pagar','Ligar conta já lançada'].includes(b.innerText.trim()))"))
foto("ficha-A-vendida")
celular(A, "A-vendida")
ir(VENDA_A or MAQUINAS)
botoes = js("Array.from(document.querySelectorAll('main button, main a')).map(b => b.innerText.trim()).filter(Boolean)") or []
confere("venda com maquina: sem Devolver nem Trocar", bool(VENDA_A) and tem(NOME_A) and "Devolver" not in botoes and "Trocar" not in botoes, botoes)
confere("venda com maquina: a frase no lugar", tem("Venda com máquina usada não tem devolução nem troca. Para tirar outro item, edite a venda."), texto()[-500:])
foto("venda-com-maquina")

passo("2b. Vendida, a busca do Vender nao a oferece mais")
abrir_balcao()
confere("escolhe a loja MQ Loja", escolher("Loja", "MQ Loja") is True)
achou = esperar(lambda: preencher_aria("Buscar produto", CODIGO_A) != "SEM CAMPO" and esperar(lambda: tem("Nenhum produto com esse nome"), 6), 40)
confere("o codigo da maquina vendida nao oferece nada", bool(achou) and not tem(NOME_A), texto()[:500])
foto("vendida-fora-da-busca")
controle = "Array.from(document.querySelectorAll('button')).some(x => x.innerText.includes('MQ Filtro') && x.innerText.includes('Adicionar'))"
achou = esperar(lambda: preencher_aria("Buscar produto", "MQ Filtro") != "SEM CAMPO" and esperar(lambda: js(controle), 6), 40)
confere("controle: a busca segue achando o MQ Filtro", bool(achou), texto()[:500])

# --- 3 ---------------------------------------------------------------------------------------------------------
passo("3. Maquina B ja era nossa, com data num mes fechado")
cadastrar("Colheitadeira", "SLC", "6200", "1998", "Já era nossa", preco=str(B_PRECO), situacao="Disponível")
preencher("Data em que foi comprada", dia10(-1))
preencher("Quanto custou (R$)", str(B_ENTRADA))
confere("B: o aviso de nao somar reforma ja lancada", "Não some reforma que já foi lançada como despesa" in painel())
B = concluir_cadastro("B")
CODIGO_B = numero("Código")
NOME_B = "Colheitadeira SLC 6200 1998 (" + CODIGO_B + ")"
confere("B: ja era nossa, aceita com a data no mes fechado", tem("Já era nossa: comprada em " + "/".join(reversed(dia10(-1).split("-")))), texto()[:700])

passo("3a. Conta paga ao desfazer")
lancar_conta("Pneu", "MQ Pneu", str(B_PNEU), HOJE.isoformat())
confere("B: lanca o pneu", enviar_e_fechar())
confere("B: custo com o pneu", recarregar_ate(lambda: numero("Custo somado") == reais(B_ENTRADA + B_PNEU)), numero("Custo somado"))
confere("B: abre o Desfazer do pneu (conta ainda em aberto)", desfazer_de("MQ Pneu"))
entry = next((c.get("financial_entry_id") for c in maquina(B).get("costs", []) if c.get("description") == "MQ Pneu"), None)
contas_banco = (dados(api("GET", "/api/v1/emporio/cash")) or {}).get("accounts", [])
banco = next((c.get("bank_account_id") for c in contas_banco if c.get("name") == "MQ Banco"), None)
pago = api("POST", "/api/v1/emporio/payables/pay", {"entry_ids": [entry], "from": {"bank_account_id": banco}})
confere("B: a conta do pneu e paga por fora, com o painel aberto", pago["status"] in (200, 201), pago)
enviar_painel()
frase = "Esta conta já foi paga. Estorne o pagamento no A pagar antes de desfazer."
confere("COST_PAID aparece no painel", bool(esperar(lambda: frase in painel(), 40)), painel()[:500])
foto("desfazer-conta-paga")
abrir_maquina(B)
confere("B recarregada: a linha paga nao tem Desfazer e manda estornar no A pagar", tem("Para desfazer, estorne o pagamento no A pagar.") and not js("!!document.querySelector('button[aria-label^=\"Desfazer MQ Pneu\"]')"), texto()[:900])

passo("3b. Custo com data em mes fechado")
lancar_conta("Outro", "MQ Custo atrasado", "10", HOJE.isoformat(), data=dia10(-1))
enviar_painel()
recusa = esperar(lambda: erro_do_campo("Data do custo"), 40) or ""
confere("mes fechado: recusa embaixo de Data do custo", "está fechado" in recusa, recusa or painel()[-400:])
foto("custo-mes-fechado")
fechar_painel()
confere("mes fechado: nada foi gravado", not any(c.get("description") == "MQ Custo atrasado" for c in maquina(B).get("costs", [])))

passo("3c. Unidade da peca trocada com o painel aberto")
abrir_maquina(B)
confere("B: o painel da peca abre", abrir_painel("Peça do estoque"))
confere("escolhe MQ Graxa", escolher("Peça", "MQ Graxa") is True)
preencher("Quantidade (saca)" if "Quantidade (saca)" in painel() else "Quantidade (sc)", "1")
achados = dados(api("GET", "/api/v1/emporio/products?q=MQ%20Graxa"))
if isinstance(achados, dict):
    achados = achados.get("items") or achados.get("products")
graxa = (achados or [{}])[0].get("id")
conv = api("POST", "/api/v1/emporio/products/" + str(graxa) + "/convert-unit", {"content_qty": 40})
confere("a unidade da graxa e convertida por fora", conv["status"] in (200, 201), conv)
enviar_painel()
confere("UNIT_CHANGED aparece no painel", bool(esperar(lambda: "mudou de unidade" in painel(), 40)), painel()[-500:])
print("   recusa: " + painel().replace("\n", " | ")[-300:])
foto("peca-unidade-mudou")
fechar_painel()
confere("unidade trocada: nenhuma peca lancada", not any(c.get("origin") == "estoque" for c in maquina(B).get("costs", [])))

# --- 4 ---------------------------------------------------------------------------------------------------------
passo("4. Tres parcelas ligadas: desfazer uma leva as tres")
abrir_maquina(B)
confere("B: o painel Ligar conta abre", abrir_painel("Ligar conta já lançada"))
preencher_aria("Buscar conta", "MQ Oficina das Notas")
achou = esperar(lambda: js("document.querySelectorAll('[role=dialog] [role=radiogroup][aria-label=Contas] input').length") == 3, 40)
confere("a busca acha as tres parcelas", bool(achou), painel()[:700])
confere("cada linha diz 'Nota com 3 parcelas, total R$ 900,00'", painel().count("Nota com 3 parcelas, total " + reais(900)) == 3, painel()[:900])
js("document.querySelector('[role=dialog] [role=radiogroup][aria-label=Contas] input').click()")
confere("o botao diz Ligar as 3 parcelas", bool(esperar(lambda: "Ligar as 3 parcelas" in painel(), 10)), painel()[-200:])
confere("o que e", escolher("O que é", "Serviço de oficina") is True)
confere("liga as parcelas", enviar_e_fechar())
antes_das_parcelas = B_ENTRADA + B_PNEU
confere("B: as tres entram no custo", recarregar_ate(lambda: numero("Custo somado") == reais(antes_das_parcelas + 900)), numero("Custo somado"))
confere("abre o Desfazer de uma parcela", desfazer_de("saem 3 parcelas"))
confere("a confirmacao diz 3 parcelas e o total", "saem 3 parcelas, " + reais(900) in painel() and "Saem juntas as 3 parcelas desta nota, " + reais(900) in painel(), painel()[:600])
foto("desfazer-tres-parcelas")
confere("confirma", enviar_e_fechar())
confere("B: as tres saem", recarregar_ate(lambda: numero("Custo somado") == reais(antes_das_parcelas)), numero("Custo somado"))
ativos = [c for c in maquina(B).get("costs", []) if not c.get("canceled_at")]
confere("B: sobra so o pneu entre os custos", [c.get("description") for c in ativos] == ["MQ Pneu"], [c.get("description") for c in ativos])
confere("B: os lancamentos desfeitos dizem 3", tem("Lançamentos desfeitos (3)"), texto()[:1200])

# --- 5 ---------------------------------------------------------------------------------------------------------
passo("5. Orcamento da B, custo depois do orcamento e Faturar")


def orcar_a_b():
    abrir_balcao(orcamento=True)
    confere("escolhe a loja MQ Loja", escolher("Loja", "MQ Loja") is True)
    adicionar(CODIGO_B, NOME_B)
    confere("Consumidor final", escolher_cliente("Consumidor final") is True)
    js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.includes('Salvar orçamento')); if (b) b.click(); })()")
    confere("o orcamento e salvo", bool(esperar(lambda: tem("salvo, válido até"), 90)), texto()[:500])


def orcamentos():
    return [q.get("id") for q in (dados(api("GET", "/api/v1/emporio/quotes")) or [])]


orcar_a_b()
orc = (orcamentos() or [None])[0]
# O segundo orcamento da mesma maquina: fica aberto depois que o primeiro vira venda (passo 5b).
orcar_a_b()
orc2 = next((q for q in orcamentos() if q != orc), None)
confere("sao dois orcamentos da B", bool(orc) and bool(orc2), [orc, orc2])
forn = dados(api("GET", "/api/v1/emporio/suppliers?q=MQ%20Fornecedor"))
if isinstance(forn, dict):
    forn = forn.get("itens") or forn.get("items") or forn.get("suppliers")
forn = next((f.get("id") for f in (forn or []) if f.get("name") == "MQ Fornecedor"), None)
r = api("POST", "/api/v1/emporio/used-machines/" + B + "/costs", {"operation_key": "mq-depois-" + str(int(time.time())), "kind": "servico", "supplier_id": forn, "description": "MQ Solda depois do orçamento", "amount": B_DEPOIS_DO_ORCAMENTO, "due_date": HOJE.isoformat() + "T12:00:00-03:00", "occurred_at": HOJE.isoformat() + "T12:00:00-03:00"})
confere("um custo entra depois do orcamento", r["status"] in (200, 201), r)
ir("/emporio/vender?orcamento=" + str(orc))
confere("o balcao abre com o orcamento da B", bool(esperar(lambda: tem(CODIGO_B) and tem("Total da venda"), 60)), texto()[:500])
pagar_e_fechar(str(B_PRECO))
confere("a venda do orcamento sai", saiu_a_venda(), texto()[:500])
abrir_maquina(B)
confere("B vendida: o custo e o da hora de faturar (" + reais(B_CUSTO) + ")", numero("Custo da máquina") == reais(B_CUSTO), numero("Custo da máquina"))
confere("B vendida: margem " + reais(B_PRECO - B_CUSTO), numero("Margem") == reais(B_PRECO - B_CUSTO), numero("Margem"))
foto("ficha-B-vendida")

passo("5b. O segundo orcamento da B, ja vendida: a linha tem o nome e fechar e recusado")
vendas_antes = numero_de_vendas()
ir("/emporio/vender?orcamento=" + str(orc2))
confere("o balcao abre com o nome da maquina na linha", bool(esperar(lambda: tem(NOME_B) and tem("Total da venda"), 60)), texto()[:500])
pagar_e_fechar(str(B_PRECO))
recusa = esperar(lambda: erro_do_campo("Produtos"), 30) or ""
confere("a recusa fica embaixo de Produtos, com o codigo", "Esta máquina já foi vendida (" + CODIGO_B + ")." in recusa, recusa or texto()[-500:])
confere("nenhuma venda gravada", not tem("Venda registrada") and numero_de_vendas() == vendas_antes, numero_de_vendas())
foto("orcamento-de-maquina-vendida")

# --- 6 ---------------------------------------------------------------------------------------------------------
passo("6. Maquina F comprada parcelada e ainda nao chegada")
cadastrar("Plantadeira", "Jumil", "2090", "2015", "Comprei agora", preco="20000")
confere("F: fornecedor", escolher_fornecedor("MQ Fornecedor") is True)
confere("F: desmarca 'ja chegou'", marcar("A máquina já chegou", False) is False)
preencher("Valor da máquina (R$)", "12000")
confere("F: parcelada", escolher("Forma de pagamento", "Parcelada") is True)
preencher_aria("Número de parcelas", "3")
preencher_aria("Primeiro vencimento", dia10(1))
time.sleep(0.5)
confere("F: divide", clicar("Dividir o restante em parcelas mensais"))
confere("F: as parcelas fecham o total", bool(esperar(lambda: "As parcelas fecham o total." in painel(), 10)), painel()[-400:])
foto("compra-parcelada")
F = concluir_cadastro("F")
CODIGO_F = numero("Código")
confere("F: selo Compra a receber e a frase da ficha", tem("Compra a receber") and tem("A máquina ainda não foi recebida. Receba a compra em Compras."), texto()[:900])
confere("F: entrada e margem dizem que falta receber", numero("Entrada") == "Compra lançada, falta receber" and numero("Margem no preço de hoje") == "Compra lançada, falta receber", [numero("Entrada"), numero("Margem no preço de hoje")])
foto("ficha-F-a-receber")
confere("F: marca como disponivel", bool(esperar(lambda: clicar("Marcar como disponível") and esperar(lambda: tem("Voltar para reforma"), 10), 60)))
vendas_antes = numero_de_vendas()
vender(CODIGO_F, "Plantadeira Jumil 2090 2015 (" + CODIGO_F + ")", "20000")
recusa = esperar(lambda: erro_do_campo("Produtos"), 30) or ""
confere("F: vender recusa, falta a entrada", "Lance a entrada da máquina antes de vender" in recusa, recusa or texto()[-500:])
confere("F: nenhuma venda gravada", numero_de_vendas() == vendas_antes)

# --- 7 ---------------------------------------------------------------------------------------------------------
passo("7. Vendedora com a chave Lancar compra, sem ser gestora")
entrar("vend")
CRIADAS = []
for modelo in ("Rocadeira da nota", "Cadastro por engano"):
    ir(MAQUINAS)
    confere("Vendedora: o painel Nova maquina abre", abrir_painel("Nova máquina"))
    confere("Vendedora: o painel tem Marca e nao tem preco", "Marca" in painel() and "Preço de venda" not in painel(), painel()[:800])
    foto("vendedora-sem-preco")
    confere("tipo", escolher("Tipo", "Implemento") is True)
    preencher("Marca", "Kamaq")
    preencher("Modelo", modelo)
    confere("aguardando a nota", marcar("Aguardando a nota") is True)
    CRIADAS.append(concluir_cadastro(modelo))
    confere("Vendedora: a ficha diz que o preco e do gestor", tem("O gestor da loja define o preço."), texto()[:700])
    confere("Vendedora: Editar abre sem o campo de preco", abrir_painel("Editar") and "Marca" in painel() and "Preço de venda" not in painel(), painel()[:500])
    fechar_painel()
C, E = CRIADAS
CODIGO_C = maquina(C).get("code")
CODIGO_E = maquina(E).get("code")

# --- 8 ---------------------------------------------------------------------------------------------------------
passo("8. Arquivar pelo botao, a nota pendente e os anexos")
entrar("dono")
abrir_maquina(E)
confere("E: pede a confirmacao", abrir_painel("Arquivar") or bool(js("!!document.querySelector('[role=alertdialog]')")), texto()[:200])
confere("E: confirma", clicar("Arquivar máquina"))
confere("E: volta para a lista", bool(esperar(lambda: caminho() == MAQUINAS, 60)), caminho())
ir(MAQUINAS)
confere("E saiu da lista (a C continua nela)", bool(esperar(lambda: tem(CODIGO_C), 60)) and not tem(CODIGO_E), texto()[:900])
foto("lista")

passo("8a. Arquivar a que ja era nossa: a entrada informada e cancelada junto")
cadastrar("Pulverizador", "Jacto", "Condorito", "2010", "Já era nossa")
preencher("Data em que foi comprada", HOJE.isoformat())
preencher("Quanto custou (R$)", str(G_ENTRADA))
G = concluir_cadastro("G")
CODIGO_G = numero("Código")


def capital():
    return ((dados(api("GET", "/api/v1/emporio/used-machines")) or {}).get("summary") or {}).get("capital")


confere("G: soma no capital a custo", capital() == G_ENTRADA, capital())
confere("G: o Arquivar abre a confirmacao", abrir_painel("Arquivar"), texto()[:300])
confere("G: a confirmacao diz que a entrada e cancelada, com o valor", ("A entrada informada, de " + reais(G_ENTRADA) + ", também é cancelada.") in painel(), painel()[:500])
foto("arquivar-ja-era-nossa")
confere("G: confirma", clicar("Arquivar máquina"))
confere("G: volta para a lista", bool(esperar(lambda: caminho() == MAQUINAS, 60)), caminho())
ir(MAQUINAS)
confere("G saiu da lista", bool(esperar(lambda: tem(CODIGO_C), 60)) and not tem(CODIGO_G), texto()[:900])
confere("G saiu do capital a custo", capital() == 0, capital())
abrir_maquina(G)
confere("G arquivada: a ficha diz, sem 'falta' nem 'aguardando'", tem("Cadastro arquivado, sem entrada lançada.") and not tem("Aguardando a nota") and not tem("Falta a entrada") and not tem("Falta lançar"), texto()[:900])
confere("G arquivada: nao tem mais o botao Arquivar", not js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Arquivar')"))
foto("ficha-arquivada")

abrir_maquina(C)
confere("anexos: o aviso de desligado aparece, sem o botao de enviar", tem("Os anexos estão desligados nesta conta: falta configurar o armazenamento.") and not tem("Enviar fotos ou PDF"), texto()[-700:])
confere("anexos desligados: a ficha segue inteira", tem("Entrada") and tem("Custos da reforma") and numero("Código") == CODIGO_C and tem("Aguardando a nota"))
foto("anexos-desligados")

ir("/emporio/compras/notas")
nota = esperar(lambda: js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('8002')); const a = tr && tr.querySelector('a'); return a ? a.getAttribute('href') : ''; })()"), 60)
confere("a nota pendente 8002 esta na lista", bool(nota), texto()[:500])
ir(nota or "/emporio/compras/notas")
confere("o painel Lancar abre", abrir_painel("Lançar"))
# CFOP 5102 vem como Uso e consumo: o campo Produto so aparece com outro destino.
if _abrir_select("Array.from(document.querySelectorAll('button[role=combobox]')).find(b => b.getAttribute('aria-label') === 'Destino do item 1')") == "ABERTO":
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim() === 'Mercadoria para revenda')")
    if xy:
        click_at_xy(xy[0], xy[1])
        time.sleep(0.8)
opcoes = opcoes_de_produto(1)
print("   opcoes do item: " + str(opcoes))
foto("nota-produtos-do-item")
de_maquina = [o for o in opcoes if "MAQ-" in o]
confere("o produto comum esta no painel", "MQ Filtro" in opcoes, opcoes)
confere("so a maquina sem entrada e da loja da nota aparece (a C)", len(de_maquina) == 1 and CODIGO_C in de_maquina[0], de_maquina)
fechar_painel()

# --- 9 ---------------------------------------------------------------------------------------------------------
passo("9. DRE: o CMV e o das fichas e a reforma nao vira despesa")
confere("a DRE abre", abrir_dre(), texto()[:300])
confere("valor bruto " + reais(A_PRECO + B_PRECO), valor_dre("valor_bruto") == reais(A_PRECO + B_PRECO), valor_dre("valor_bruto"))
confere("CMV igual aos custos das fichas (" + reais(A_CUSTO + B_CUSTO) + ")", valor_dre("cmv") == reais(A_CUSTO + B_CUSTO), valor_dre("cmv"))
depois = despesas_da_dre()
confere("nenhuma linha de despesa com valor: servico, pintura e pneu nao viraram despesa", set(depois) == set(antes) and all(v in (reais(0), "-") for v in depois.values()), depois)
foto("dre")

# --- 10 --------------------------------------------------------------------------------------------------------
passo("10. Controle: a venda comum continua com Devolver e Trocar")
vender("MQ Filtro", "MQ Filtro", "120")
confere("a venda comum sai", saiu_a_venda(), texto()[:500])
ir(link_da_venda() or MAQUINAS)
botoes = js("Array.from(document.querySelectorAll('main button, main a')).map(b => b.innerText.trim()).filter(Boolean)") or []
confere("venda comum: tem Devolver e Trocar, sem a frase da maquina", "Devolver" in botoes and "Trocar" in botoes and not tem("não tem devolução nem troca"), botoes)
cdp("Emulation.clearDeviceMetricsOverride")
