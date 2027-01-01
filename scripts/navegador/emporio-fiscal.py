# Validacao viva da funcao Fiscal (Q606 a Q614), telas que nao sao de compra (as de compra e nota estao em
# emporio-fiscal-compras.py):
#
#   1. menu do Fiscal e os enderecos que ele nao abre
#   2. A pagar: abas Contas e Pagas, adicionar sem Status, editar (so o valor) e arquivar so na conta dele
#      2d. ficha do lancamento: a receita (fiado recebido em parte) volta ao Inicio, a despesa abre; o Dono abre as duas
#   3. folhas impressas que ele abre e as que nao abre
#   4. leituras sem botao de escrita; cliente sem link
#   5. produto (novo, editar, apresentacao, sem Arquivar), etiquetas, fornecedor novo
#   6. Inicio e Meu Dia
#   7. 390 px: A pagar com Editar aberto e Adicionar conta
#   8. Gestor e Vendedor: nada sumiu
#
# cenario: scripts/_cenario-emporio-fiscal.ts
# sessao: fiscal fc-fiscal@teste.local
# sessao: dono fc-dono@teste.local
# sessao: gestor fc-gestor@teste.local
# sessao: vendedor fc-vendedor@teste.local
import base64
import json
import os
import tempfile

NBSP = chr(160)
FOTOS = os.environ.get("TIBE_FOTOS", "")
with open(os.path.join(tempfile.gettempdir(), "tibe-fc", "dados.json"), encoding="utf-8") as f:
    D = json.load(f)

_PAINEL = "document.querySelector('[role=dialog]')"


def pagina():
    return (js("(document.querySelector('main') || document.body).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = " + _PAINEL + "; return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def foto(nome):
    if FOTOS:
        os.makedirs(FOTOS, exist_ok=True)
        dados = cdp("Page.captureScreenshot", format="png")["data"]
        with open(os.path.join(FOTOS, nome + ".png"), "wb") as arq:
            arq.write(base64.b64decode(dados))


def ir_solto(caminho):
    """Como o ir(), sem exigir <main>: o "nao encontrado" da folha impressa nao tem, e o ir() esperava 240 s."""
    js("window.__tibe_ir = 1; setTimeout(() => { location.href = " + repr(BASE + caminho) + " }, 50)")
    time.sleep(1.5)
    esperar(lambda: js("!window.__tibe_ir && document.readyState === 'complete' && !!(document.querySelector('main') || /could not be found/.test(document.body.innerText))"), 180)
    time.sleep(2.5)
    print("  abriu " + caminho)


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.2)


def controles(seletor="main"):
    """Os textos de todo botao e link dentro do seletor."""
    return js("Array.from(document.querySelectorAll(" + repr(seletor + " button, " + seletor + " a") + ")).map(e => e.innerText.trim()).filter(Boolean)") or []


def linha(texto):
    """Os controles da linha da tabela que tem `texto` (None sem a linha)."""
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(texto) + ")); return tr ? Array.from(tr.querySelectorAll('button,a')).map(e => e.innerText.trim()).filter(Boolean) : null; })()")


def clicar_na_linha(texto, rotulo):
    return bool(js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(texto) + ")); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def abrir_painel(clicou, texto):
    """`clicou` e uma funcao que aperta o botao; repete ate o painel aparecer (antes da hidratacao o clique se perde)."""
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if not painel_aberto():
            clicou()
        if esperar(lambda: texto in painel(), 6):
            time.sleep(1.0)
            return True
    return False


def fechar():
    press_key("Escape")
    time.sleep(0.5)
    js("(() => { const d = " + _PAINEL + "; const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + x.innerText)); if (b) b.click(); })()")
    return bool(esperar(lambda: not painel_aberto(), 15))


def escolher_centro_no_painel(trecho):
    r = js("(() => { const d = " + _PAINEL + "; const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Subcentro'); const b = l && document.getElementById(l.htmlFor); if (!b) return false; b.click(); return true; })()")
    if not r:
        return "SEM CAMPO"
    time.sleep(1.0)
    ok = js("(() => { const o = Array.from(document.querySelectorAll('[role=listbox] [role=option]')).find(x => x.innerText.includes(" + repr(trecho) + ")); if (!o) return false; o.click(); return true; })()")
    time.sleep(0.8)
    return True if ok else "SEM OPCAO"


def painel_no_celular(nome):
    """Sem rolagem horizontal (pagina e painel) e com o botao de enviar alcancavel e dentro da tela."""
    pagina_sobra = js("document.documentElement.scrollWidth - window.innerWidth")
    sobra = js("(() => { const d = " + _PAINEL + "; return Math.max(0, ...[d, ...d.querySelectorAll('div,form')].filter(e => getComputedStyle(e).overflowX !== 'visible').map(e => e.scrollWidth - e.clientWidth)); })()")
    confere(nome + " a 390 px: nem a pagina nem o painel rolam de lado", (pagina_sobra or 0) <= 0 and (sobra or 0) <= 1, [pagina_sobra, sobra])
    foto(nome + "-390-topo")
    caixa = js("(() => { const b = " + _PAINEL + ".querySelector('button[type=submit]'); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); const alvo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), window.innerWidth, window.innerHeight, !!alvo && (alvo === b || b.contains(alvo))]; })()")
    ok = bool(caixa) and caixa[0] >= 0 and caixa[1] <= caixa[4] and caixa[2] >= 0 and caixa[3] <= caixa[5] and caixa[6]
    confere(nome + " a 390 px: o botao de salvar e alcancavel", ok, caixa)
    foto(nome + "-390-botao")


def nomes_das_contas():
    return js("Array.from(document.querySelectorAll('main tbody input[type=checkbox]')).map(i => i.getAttribute('aria-label'))") or []


entrar("fiscal")
largura(1280)

# --- 1 ---------------------------------------------------------------------------------
passo("1. Menu do Fiscal e enderecos fechados")
onde = ir("/emporio")
confere("o Inicio abre", onde == "/emporio", onde)
abrir_subgrupos()
hrefs = sorted(set(h for h in menu() if h.startswith("/emporio")))
ESPERADO = sorted(["/emporio", "/emporio/vendas", "/emporio/orcamentos", "/emporio/franqueados", "/emporio/vendedores", "/emporio/produtos", "/emporio/estoque", "/emporio/transferencias", "/emporio/compras", "/emporio/compras/notas", "/emporio/fornecedores", "/emporio/maquinas-usadas", "/emporio/financeiro/pagar", "/emporio/estabelecimentos"])
confere("o menu e exatamente o da Q614", hrefs == ESPERADO, {"sobra": sorted(set(hrefs) - set(ESPERADO)), "falta": sorted(set(ESPERADO) - set(hrefs))})
grupos = js("Array.from(document.querySelectorAll('nav button[aria-expanded]')).map(b => b.innerText.trim())") or []
confere("tem o grupo Compras e nao tem o grupo Financeiro nem Ajustes", "Compras" in grupos and "Financeiro" not in grupos and "Ajustes" not in grupos, grupos)
foto("fiscal-menu")
for caminho in ["/emporio/vender", "/emporio/clientes", "/emporio/fiado", "/emporio/caixa", "/emporio/financeiro", "/emporio/financeiro/receber", "/emporio/financeiro/encontro-de-contas", "/emporio/financeiro/aprovacoes", "/emporio/financeiro/fechamentos", "/emporio/centros-de-custo", "/emporio/estatisticas", "/emporio/equipe", "/emporio/historico", "/emporio/configuracoes"]:
    onde = ir(caminho)
    confere(caminho + " volta ao Inicio", onde == "/emporio", onde)
for rota in ["/api/v1/emporio/cash", "/api/v1/emporio/receivables", "/api/v1/emporio/settings"]:
    confere("GET " + rota + " responde 403", status_api(rota) == 403, status_api(rota))

# --- 2 ---------------------------------------------------------------------------------
passo("2. A pagar do Fiscal")
ir("/emporio/financeiro/pagar")
abas = [t for t in controles() if t in ("Contas", "Pagas", "Despesas fixas", "Vendeu, Pagou")]
confere("so as abas Contas e Pagas", abas == ["Contas", "Pagas"], abas)
confere("tem os quatro cartoes", (js("document.querySelectorAll('main section[aria-label=Resumo] a').length") or 0) == 4, "")
todos = controles()
confere("sem Pagar, sem Arquivadas", not any(t.startswith("Pagar") for t in todos) and "Arquivadas" not in todos, todos)
confere("a conta do Dono nao tem botao", linha("FC Conta do Dono") is not None and [t for t in linha("FC Conta do Dono") if t in ("Editar", "Arquivar", "Reclassificar", "Corrigir valor", "Prever", "Adiar", "Pagar")] == [], linha("FC Conta do Dono"))
confere("a conta dele tem so Editar e Arquivar", [t for t in (linha("FC Conta do Fiscal") or []) if t in ("Editar", "Arquivar", "Reclassificar", "Corrigir valor", "Prever", "Adiar")] == ["Editar", "Arquivar"], linha("FC Conta do Fiscal"))

confere("abre Adicionar conta", abrir_painel(lambda: clicar("Adicionar conta"), "Descrição"), painel()[:200])
rotulos = js("Array.from(" + _PAINEL + ".querySelectorAll('label')).map(l => l.innerText.replace('*','').trim())") or []
confere("o painel nao tem Status", "Status" not in rotulos and "Vencimento" in rotulos, rotulos)
confere("o aviso de Compras aparece com o link", "Lance em Compras: lá a compra gera o estoque e a conta a pagar." in painel() and bool(js("!!" + _PAINEL + ".querySelector('a[href=\"/emporio/compras\"]')")), painel()[:400])
r = escolher("Loja", "FC Matriz")
confere("escolhe a loja", r is True, r)
preencher("Descrição", "FC Conta nova")
r = escolher_centro_no_painel("FC Limpeza")
confere("escolhe o subcentro", r is True, r)
preencher("Valor", "45,00")
r = escolher("Destinatário", "Outros")
confere("escolhe Outros", r is True, r)
preencher("Nome de Outros", "FC Diarista")
enviar_painel()
confere("a conta e criada e o painel fecha", bool(esperar(lambda: not painel_aberto(), 90)), painel()[-300:])
esperar(lambda: linha("FC Conta nova") is not None, 40)
confere("a conta nova nasce em aberto e com Editar e Arquivar", [t for t in (linha("FC Conta nova") or []) if t in ("Editar", "Arquivar")] == ["Editar", "Arquivar"], linha("FC Conta nova"))

passo("2b. Editar so o valor da propria conta (C1)")
confere("abre o Editar", abrir_painel(lambda: clicar_na_linha("FC Conta do Fiscal", "Editar"), "Editar a conta"), painel()[:200])
_DESABILITADOS = "Array.from(" + _PAINEL + ".querySelectorAll('input:disabled, button[role=combobox]:disabled')).length"
# O subcentro fica desligado enquanto a arvore carrega: espera antes de contar.
esperar(lambda: js(_DESABILITADOS) == 0, 30)
desabilitados = js(_DESABILITADOS)
confere("os cinco campos vem habilitados", desabilitados == 0, desabilitados)
preencher("Valor", "210,00")
enviar_painel()
confere("salva (o painel fecha)", bool(esperar(lambda: not painel_aberto(), 90)), painel()[-300:])
confere("a linha mostra R$ 210,00", bool(esperar(lambda: "R$ 210,00" in (js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('FC Conta do Fiscal')); return tr ? tr.innerText : ''; })()") or "").replace(NBSP, " "), 40)), pagina()[-600:])
confere("abre o Editar de novo", abrir_painel(lambda: clicar_na_linha("FC Conta do Fiscal", "Editar"), "Editar a conta"), "")
preencher("Descrição", "FC Conta do Fiscal revista")
enviar_painel()
esperar(lambda: not painel_aberto(), 90)
confere("a descricao nova aparece na linha", bool(esperar(lambda: "FC Conta do Fiscal revista" in pagina(), 40)), painel()[-300:])

passo("2c. Arquivar a propria e marcar para imprimir")
confere("abre o Arquivar da conta nova", abrir_painel(lambda: clicar_na_linha("FC Conta nova", "Arquivar"), "Motivo"), painel()[:200])
preencher("Motivo", "lancada duas vezes")
enviar_painel()
confere("a conta nova sai da lista", bool(esperar(lambda: not painel_aberto() and "FC Conta nova" not in pagina(), 90)), painel()[-300:])
js("document.querySelector('main tbody input[aria-label=\\'Marcar FC Conta Beta\\']').click()")
confere("'1 marcada, R$ 120,00', sem Pagar selecionadas", bool(esperar(lambda: "1 marcada, R$ 120,00" in pagina(), 10)) and not any(t.startswith("Pagar") for t in controles()), [t for t in controles() if "arc" in t or "agar" in t])
FOLHA_MARCADAS = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim().startsWith('Imprimir marcadas')); return a ? a.getAttribute('href') : ''; })()") or ""
FOLHA = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Imprimir' || x.innerText.trim() === 'Imprimir A4' || x.innerText.trim() === 'Imprimir lista'); return a ? a.getAttribute('href') : ''; })()") or ""
confere("ha o link Imprimir da lista", bool(FOLHA), [t for t in controles() if "mprimir" in t])
foto("fiscal-a-pagar")
onde = ir("/emporio/financeiro/pagar?aba=fixas")
confere("?aba=fixas abre Contas", "FC Conta Beta" in pagina() and "Nova despesa fixa" not in pagina(), pagina()[:200])
ir("/emporio/financeiro/pagar?aba=pagas")
confere("a aba Pagas abre, sem Estornar", "Pago no período" in pagina() and "Estornar" not in controles() and "FC" in pagina(), pagina()[:600])

passo("2d. Ficha do lancamento: receita fechada, despesa aberta (Q613)")
RECEITA = "/emporio/financeiro/lancamentos/" + D["receita"]
DESPESA = "/emporio/financeiro/lancamentos/" + D["despesa"]
onde = ir(RECEITA)
tela = pagina()
confere("Fiscal: a ficha da receita volta a /emporio", onde == "/emporio", onde)
confere("Fiscal: sem o valor recebido nem gaveta na tela", "R$ 37,00" not in tela and "R$ 120,00" not in tela and "gaveta" not in tela.lower(), tela[:600])
onde = ir(DESPESA)
confere("Fiscal: a ficha da despesa abre", onde == DESPESA and not eh_404() and "R$ 300,00" in pagina(), [onde, pagina()[:300]])
entrar("dono")
onde = ir(RECEITA)
confere("Dono: a ficha da receita abre, com o recebimento", onde == RECEITA and not eh_404() and "R$ 37,00" in pagina(), [onde, pagina()[:600]])
onde = ir(DESPESA)
confere("Dono: a ficha da despesa abre", onde == DESPESA and not eh_404() and "R$ 300,00" in pagina(), [onde, pagina()[:300]])
entrar("fiscal")
ir("/emporio/financeiro/pagar")

# --- 3 ---------------------------------------------------------------------------------
passo("3. Folhas impressas")
if FOLHA:
    ir(FOLHA)
    confere("a folha do A pagar abre com as contas", not eh_404() and "FC Conta do Dono" in pagina() and "FC Conta Beta" in pagina(), pagina()[:400])
    foto("fiscal-folha-a-pagar")
if FOLHA_MARCADAS:
    ir(FOLHA_MARCADAS)
    confere("a folha das marcadas traz so a marcada", not eh_404() and "FC Conta Beta" in pagina() and "FC Conta do Dono" not in pagina(), pagina()[:400])
else:
    confere("ha o link Imprimir marcadas", False, "")
for rotulo, caminho, trecho in [("venda", "/emporio/imprimir/venda/" + D["venda"], "FC Cliente"), ("orcamento", "/emporio/imprimir/orcamento/" + D["orcamento"], "FC Cliente"), ("romaneio", "/emporio/imprimir/romaneio/" + D["venda"], "FC Cliente")]:
    ir(caminho)
    confere("a folha de " + rotulo + " abre", not eh_404() and trecho in pagina(), pagina()[:300])
for tipo in ["contas-a-receber", "disponibilidades", "fluxo-de-caixa", "extrato", "vendedores"]:
    ir_solto("/emporio/imprimir/relatorio/" + tipo)
    confere("a folha " + tipo + " nao abre", eh_404() and "R$" not in pagina(), pagina()[:200])

# --- 4 ---------------------------------------------------------------------------------
passo("4. Leituras, sem botao de escrita")
PROIBIDOS = ("Cancelar", "Arquivar", "Devolver", "Devolver ou trocar", "Trocar", "Editar", "Novo orçamento", "Nova venda", "Transferir", "Nova transferência", "Novo franqueado", "Novo vendedor", "Nova máquina", "Nova loja", "Pagar", "Receber", "Contar", "Contagem", "Registrar perda", "Estoque inicial", "Ir para o Fiado", "Faturar", "Converter em venda", "Vender")
for caminho, deve in [
    ("/emporio/vendas", "FC Cliente"),
    ("/emporio/vendas/" + D["venda"], "FC Cliente"),
    ("/emporio/orcamentos", "FC Cliente"),
    ("/emporio/orcamentos/" + D["orcamento"], "FC Cliente"),
    ("/emporio/franqueados", "FC Franqueado"),
    ("/emporio/franqueados/" + D["franqueado"], "FC Franqueado"),
    ("/emporio/vendedores", "FC Vendedor de Campo"),
    ("/emporio/vendedores/" + D["vendedor"], "FC Vendedor de Campo"),
    ("/emporio/maquinas-usadas", ""),
    ("/emporio/maquinas-usadas/" + D["maquina"], ""),
    ("/emporio/estoque", "Precisa repor"),
    ("/emporio/transferencias", ""),
    ("/emporio/estabelecimentos", "FC Matriz"),
]:
    onde = ir(caminho)
    nome = caminho.split("?")[0]
    achados = [t for t in controles() if t in PROIBIDOS or t.startswith(("Pagar", "Cancelar", "Arquivar", "Novo ", "Nova ", "Editar", "Adicionar", "Registrar"))]
    confere(nome + " abre sem botao de escrita", onde == caminho and not eh_404() and deve in pagina() and achados == [], [onde, achados, pagina()[:150] if deve not in pagina() else ""])
    links = js("Array.from(document.querySelectorAll('main a[href^=\"/emporio/clientes\"]')).length")
    confere(nome + ": sem link para cliente", links == 0, links)

# --- 5 ---------------------------------------------------------------------------------
passo("5. Produto, etiquetas e fornecedor")
ir("/emporio/produtos")
confere("tem Novo produto", "Novo produto" in controles(), controles())
confere("abre Novo produto", abrir_painel(lambda: clicar("Novo produto"), "Unidade-base"), painel()[:200])
preencher("Nome", "FC Produto do Fiscal")
r = escolher("Categoria", "Sementes")
confere("escolhe a categoria", r is True, r)
r = escolher("Unidade-base", "Unidade")
confere("escolhe a unidade", r is True, r)
enviar_painel()
confere("o produto e criado", bool(esperar(lambda: not painel_aberto() or "/produtos/" in (js("location.pathname") or ""), 90)), painel()[-300:])
time.sleep(2)
ir("/emporio/produtos")
ID_PRODUTO = js("(() => { const a = Array.from(document.querySelectorAll('main a[href^=\"/emporio/produtos/\"]')).find(x => x.innerText.includes('FC Produto do Fiscal')); return a ? a.getAttribute('href').split('/').pop() : ''; })()") or ""
confere("o produto novo esta na lista", bool(ID_PRODUTO), pagina()[:300])
ir("/emporio/produtos/" + D["produto"])
botoes = controles()
confere("a ficha do produto nao tem Arquivar nem Converter", not any("Arquivar" in t or "Converter" in t for t in botoes), botoes)
confere("a ficha tem edicao e apresentacao", any(t.startswith("Editar") for t in botoes) and any("presenta" in t for t in botoes), botoes)
if ID_PRODUTO:
    ir("/emporio/produtos/" + ID_PRODUTO)
    confere("abre Editar nome", abrir_painel(lambda: clicar("Editar nome"), "Nome"), controles())
    preencher("Nome", "FC Produto revisto")
    enviar_painel()
    confere("o nome novo aparece", bool(esperar(lambda: not painel_aberto() and "FC Produto revisto" in titulo_da_tela(), 90)), [titulo_da_tela(), painel()[-200:]])
ir("/emporio/produtos/etiquetas")
confere("a tela de etiquetas abre", titulo_da_tela() == "Etiquetas", pagina()[:300])
js("(() => { const s = document.getElementById('etq-loja'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, " + repr(D["loja"]) + "); s.dispatchEvent(new Event('change', { bubbles: true })); })()")
time.sleep(1)
confere("na FC Matriz o produto com preco aparece", bool(esperar(lambda: "MAQ Filtro FC" in pagina() and "R$ 40,00" in pagina(), 20)), pagina()[:500])
confere("Selecionar todas", clicar("Selecionar todas"), "")
time.sleep(1)
FOLHA_ETIQ = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.getAttribute('href').startsWith('/emporio/imprimir/etiquetas')); return a ? a.getAttribute('href') : ''; })()") or ""
confere("ha o link Imprimir etiquetas", bool(FOLHA_ETIQ), pagina()[-200:])
if FOLHA_ETIQ:
    # A folha chama window.print() sozinha, e o dialogo trava a pagina no Chrome com janela.
    SEM_DIALOGO = cdp("Page.addScriptToEvaluateOnNewDocument", source="window.print = function () {};")
    ir(FOLHA_ETIQ)
    confere("a folha de etiquetas abre com o produto e o preco", not eh_404() and "MAQ Filtro FC" in pagina() and "40,00" in pagina(), pagina()[:300])
    foto("fiscal-folha-etiquetas")
    cdp("Page.removeScriptToEvaluateOnNewDocument", identifier=SEM_DIALOGO["identifier"])
ir("/emporio/fornecedores")
confere("abre Novo fornecedor", abrir_painel(lambda: clicar("Novo fornecedor"), "Tipo de fornecedor"), controles())
preencher("Nome", "FC Fornecedor novo do Fiscal")
enviar_painel()
confere("o fornecedor e criado", bool(esperar(lambda: not painel_aberto(), 90)), painel()[-300:])
ir("/emporio/fornecedores")
confere("o fornecedor novo esta na lista", "FC Fornecedor novo do Fiscal" in pagina(), pagina()[:300])
ir("/emporio/fornecedores/" + D["fornecedor"])
botoes = controles()
confere("a ficha do fornecedor abre, com Editar e sem Arquivar", not eh_404() and "Editar" in botoes and "Arquivar" not in botoes and "Não foi possível" not in pagina(), [botoes, pagina()[:200]])

# --- 6 ---------------------------------------------------------------------------------
passo("6. Inicio e Meu Dia")
ir("/emporio")
inicio = pagina()
confere("o Inicio nao fala em caixa, gaveta, saldo nem A receber", not any(t in inicio.lower() for t in ("saldo", "gaveta", "no caixa", "a receber")), inicio[:900])
print("  Inicio do Fiscal: " + inicio[:700].replace("\n", " | "))
foto("fiscal-inicio")
onde = ir("/meu-dia")
confere("o Meu Dia abre sem valor em dinheiro", onde == "/meu-dia" and "R$" not in pagina(), pagina()[:600])
foto("fiscal-meu-dia")

# --- 7 ---------------------------------------------------------------------------------
passo("7. Celular (390 px), Fiscal")
largura(390, 844)
ir("/emporio/financeiro/pagar")
abrir_painel(lambda: clicar_na_linha("FC Conta do Fiscal revista", "Editar"), "Editar a conta")
painel_no_celular("fiscal-editar-conta")
fechar()
ir("/emporio/financeiro/pagar")
abrir_painel(lambda: clicar("Adicionar conta"), "Descrição")
painel_no_celular("fiscal-adicionar-conta")
fechar()
largura(1280)

# --- 8 ---------------------------------------------------------------------------------
passo("8. Gestor e Vendedor: nada sumiu")
entrar("gestor")
ir("/emporio/financeiro/pagar")
abas = [t for t in controles() if t in ("Contas", "Pagas", "Despesas fixas", "Vendeu, Pagou")]
confere("Gestor: as quatro abas", abas == ["Contas", "Pagas", "Despesas fixas", "Vendeu, Pagou"], abas)
confere("Gestor: Adicionar conta e Pagar", "Adicionar conta" in controles() and any(t.startswith("Pagar") for t in controles()), [t for t in controles() if "agar" in t or "Adicionar" in t])
ir("/emporio/compras")
confere("Gestor: Compra sem nota e Bipar", "Compra sem nota" in controles() and "Bipar nota" in controles(), controles()[:12])
abrir_painel(lambda: clicar("Compra sem nota"), "Forma de pagamento")
_abrir_select("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === 'Forma de pagamento'); return l && document.getElementById(l.htmlFor); })()")
formas = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())") or []
confere("Gestor: a Compra sem nota continua com À vista", formas == ["À vista", "A prazo", "Parcelada"], formas)
press_key("Escape")
fechar()
entrar("vendedor")
onde = ir("/emporio/compras")
confere("Vendedor com chave: Compras abre com Compra sem nota", onde == "/emporio/compras" and "Compra sem nota" in controles(), controles()[:12])
abrir_subgrupos()
grupos = js("Array.from(document.querySelectorAll('nav button[aria-expanded]')).map(b => b.innerText.trim())") or []
confere("Vendedor: grupo Compras com Compras e Fornecedores", "Compras" in grupos and "/emporio/compras" in menu() and "/emporio/fornecedores" in menu() and "/emporio/compras/notas" not in menu(), [grupos, menu()])
