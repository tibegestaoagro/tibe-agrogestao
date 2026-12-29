# Validacao viva da consulta de pagos e recebidos do Meu Emporio, Onda 2 dos ajustes do financeiro (decisoes C159 a C164 do plano
# docs/superpowers/plans/2026-12-07-emporio-ajustes-financeiro-onda-2.md), pela tela, como Dono de um grupo de duas empresas:
#
#   1. A pagar, Pago no periodo: colunas "Valor da conta" e "Pago" (a conta parcial mostra os dois), "Sem destinatario", e o
#      total do filtro NAO aparece sem busca
#   2. a busca "Fornecedor ou pessoa" sem acento e sem caixa: lista so quem bate, "Total pago no filtro" e o "Limpar"
#   3. a busca mantem a loja do topo, o periodo e a empresa, ao buscar e ao trocar o chip de periodo; o Limpar mantem o periodo
#   4. as duas tabelas a 390px de largura: a pagina nao estoura e a tabela rola na horizontal
#   5. A receber, Recebido no periodo: o mesmo, com "Cliente ou pessoa" e "Recebido"
#   6. a conta avulsa e o lancamento direto de saida abrem em "Fornecedor" e nao oferecem "Nenhum"
#   7. a despesa fixa a pagar pede o Destinatario (Fornecedor ou Outros) e recusa com a frase, embaixo do campo; a fixa antiga
#      sem destinatario recusa a edicao ate escolher um
#   8. o detalhe do lancamento mostra "Sem destinatario" e o "Mudar destinatario" conserta; compra e frete nao oferecem o botao
#   9. a ficha do fornecedor tem "Contas pagas" (90 dias, total, "Ver no A pagar" com ver, quem, de e ate)
#  10. a busca do Manual acha "contas pagas" e "folha"
#
# cenario: scripts/_cenario-emporio-consulta-pagos.ts
# sessao: dono cp-dono@teste.local
import re
import urllib.parse

NBSP = chr(160)
PAGAR = "/emporio/financeiro/pagar"
RECEBER = "/emporio/financeiro/receber"
DINHEIRO = "/emporio/financeiro"
MANUAL = "/manual/emporio"
FRASE = "Escolha para quem é a conta: um fornecedor ou o nome de quem recebe."

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ").replace("\n", " ")


def linhas_da_tabela():
    """As linhas de pagamento, sem as de bloco: desde a Q525 (21/12), com Loja: Todas a tabela tem o
    cabecalho de cada loja ("CP Loja A · 3 pagamentos") e o Total geral, e nenhum dos dois tem data."""
    todas = js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []
    return [l for l in todas if re.search(r"\d{2}/\d{2}/\d{4}", l) or not (l.startswith("Total geral") or re.search(r" · \d+ (pagamentos?|contas?|títulos?)\b", l))]


def linhas_com(trecho):
    return [l for l in linhas_da_tabela() if trecho in l]


def cabecalhos():
    """Os cabecalhos em minuscula: o CSS os desenha em caixa alta e o innerText devolve assim."""
    return js("Array.from(document.querySelectorAll('main thead th')).map(h => h.innerText.replace(/\\u00a0/g, ' ').trim().toLowerCase())") or []


def caminho_e_busca():
    return js("location.pathname + location.search")


def parametros():
    return dict(urllib.parse.parse_qsl(js("location.search").lstrip("?")))


def tem_botao_no_main(rotulo):
    return bool(js("Array.from(document.querySelectorAll('main button')).some(x => x.innerText.trim().startsWith(" + repr(rotulo) + "))"))


def tem_link_no_main(rotulo):
    return bool(js("Array.from(document.querySelectorAll('main a')).some(x => x.innerText.trim() === " + repr(rotulo) + ")"))


def href_do_link(rotulo):
    return js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); return a ? a.getAttribute('href') : null; })()")


def abrir_botao(prefixo, segundos=60):
    """Abre o painel pelo botao do main cujo texto COMECA com `prefixo`, repetindo ate abrir (antes de hidratar o clique nao faz nada)."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        if painel_aberto():
            time.sleep(1)
            return True
        js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => !x.disabled && x.innerText.trim().startsWith(" + repr(prefixo) + ")); if (b) b.click(); })()")
        time.sleep(2)
    return painel_aberto()


def abrir_select_do_painel(rotulo):
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    return _abrir_select(gatilho)


def opcoes_abertas():
    return js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.replace(/\\u00a0/g, ' ').trim())") or []


def fechar_lista():
    cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    time.sleep(0.8)


def valor_do_campo(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? (el.value !== undefined && el.tagName !== 'BUTTON' ? el.value : el.innerText) : null; })()")


def rotulos_do_painel():
    return js("Array.from(document.querySelectorAll('[role=dialog] label')).map(l => l.innerText.replace('*', '').trim())") or []


def alertas_do_painel():
    return js("Array.from(document.querySelectorAll('[role=dialog] [role=alert]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim())") or []


def recusas_do_painel():
    """Todo texto de recusa do painel: o que o Field desenha embaixo do campo e o rodape."""
    return js("Array.from(document.querySelectorAll('[role=dialog] [role=alert], [role=dialog] [id$=-erro], [role=dialog] [id$=-error]')).map(e => e.innerText.replace(/\\u00a0/g, ' ').trim())") or []


def fechar_painel():
    cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    esperar(lambda: not painel_aberto(), 10)


def buscar_quem(id_do_campo, termo):
    """Digita `termo` no campo de busca da lista e envia o formulario GET (o botao Buscar). Espera a URL trazer a busca."""
    fim_em = time.time() + 60
    while time.time() < fim_em:
        ok = js("(() => { const el = document.getElementById(" + repr(id_do_campo) + "); if (!el) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(termo) + "); el.dispatchEvent(new Event('input', { bubbles: true })); const b = el.form && Array.from(el.form.querySelectorAll('button')).find(x => x.innerText.trim() === 'Buscar'); if (!b) return false; b.click(); return true; })()")
        if ok and esperar(lambda: "quem=" in caminho_e_busca(), 20):
            break
        time.sleep(1.5)
    time.sleep(3)
    return caminho_e_busca()


def clicar_link(rotulo):
    ok = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!a) return false; a.click(); return true; })()")
    time.sleep(3)
    return ok


def trocar_empresa(nome):
    r = escolher("Empresa", nome)
    time.sleep(2)
    esperar(lambda: "empresa=" in caminho_e_busca() or nome == "Todas as empresas", 30)
    time.sleep(3)
    return r


def loja_do_topo(loja_id):
    return api("POST", "/api/v1/emporio/loja-do-topo", {"establishment_id": loja_id or None})


def contas_da_api(status):
    r = api("GET", "/api/v1/emporio/payables?status=" + status + "&limit=200")
    corpo = (r or {}).get("body") or {}
    dados = corpo.get("data")
    if isinstance(dados, dict):
        dados = dados.get("items") or dados.get("entries") or dados.get("payables") or []
    return dados or []


def id_da_conta(status, trecho, origem=None):
    for c in contas_da_api(status):
        texto = " ".join(str(v) for v in c.values() if isinstance(v, (str, int, float)))
        if (origem and c.get("origin") == origem) or (not origem and trecho in texto):
            return c.get("entry_id") or c.get("id")
    return None


def sem_estouro():
    return js("document.documentElement.scrollWidth <= window.innerWidth + 1")


def tabela_rola():
    return js("(() => { const t = document.querySelector('main table'); let el = t; while (el && el !== document.body) { const o = getComputedStyle(el).overflowX; if ((o === 'auto' || o === 'scroll') && el.scrollWidth > el.clientWidth) return [el.scrollWidth, el.clientWidth]; el = el.parentElement; } return null; })()")


def cabecalho_visivel_na_rolagem():
    """A primeira coluna e o texto do cabecalho 'Pago'/'Recebido' (a coluna nova) existem e a rolagem leva ate a ultima."""
    return js("(() => { const t = document.querySelector('main table'); let el = t; while (el && el !== document.body) { const o = getComputedStyle(el).overflowX; if (o === 'auto' || o === 'scroll') { el.scrollLeft = el.scrollWidth; const ths = Array.from(t.querySelectorAll('th')); const u = ths[ths.length - 1].getBoundingClientRect(); const c = el.getBoundingClientRect(); return [ths[ths.length - 1].innerText.trim(), u.right <= c.right + 1 && u.left >= c.left - 1]; } el = el.parentElement; } return null; })()")


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("dono")

# --- 1. Pago no periodo -----------------------------------------------------------------------------------------
passo("1. A pagar, Pago no periodo: Valor da conta, Pago, Sem destinatario")
ir("/emporio")
loja_do_topo(None)
ir(PAGAR + "?ver=pago")
esperar(lambda: len(linhas_com("CP Cimento")) > 0, 120)
cab = cabecalhos()
print("   colunas:", cab)
confere("a tabela tem as colunas Fornecedor ou pessoa, Valor da conta e Pago", "fornecedor ou pessoa" in cab and "valor da conta" in cab and "pago" in cab, cab)
confere("a busca 'Fornecedor ou pessoa' existe e o campo traz o id esperado", bool(js("!!document.getElementById('busca-quem-pago')")), texto_do_main()[:300])
tijolo = linhas_com("CP Tijolo")
print("   tijolo:", tijolo)
confere("a conta parcial mostra Valor da conta R$ 500,00 e Pago R$ 200,00", len(tijolo) == 1 and "R$ 500,00" in tijolo[0] and "R$ 200,00" in tijolo[0], tijolo)
antiga = linhas_com("CP Conta antiga")
confere("a conta antiga sem destinatario diz 'Sem destinatário'", len(antiga) == 1 and "Sem destinatário" in antiga[0], antiga)
confere("sem busca nao ha 'Total pago no filtro'", "Total pago no filtro" not in texto_do_main(), texto_do_main()[:300])
confere("sem busca nao ha o link Limpar", not tem_link_no_main("Limpar"))
confere("a conta com fornecedor mostra o nome dele (link para a ficha)", any("José Álvaro Materiais" in l for l in linhas_com("CP Cimento")), linhas_com("CP Cimento"))

# --- 2. Busca sem acento ---------------------------------------------------------------------------------------
passo("2. Busca 'jose alvaro' (sem acento, minuscula): so quem bate, total e Limpar")
url = buscar_quem("busca-quem-pago", "jose alvaro")
print("   url:", url)
esperar(lambda: len(linhas_da_tabela()) > 0 and not linhas_com("CP Folha"), 60)
linhas = linhas_da_tabela()
confere("a URL leva aba=pagas e quem (o ?ver=pago antigo abre a aba)", parametros().get("aba") == "pagas" and parametros().get("quem") == "jose alvaro", url)
confere("ficam as 5 contas do Jose Alvaro (Cimento, Areia, Tijolo, Parafuso, Cimento Filial)", len(linhas) == 5 and all("José Álvaro Materiais" in l for l in linhas), linhas)
confere("a Folha da Maria e a Luz nao entram", not linhas_com("CP Folha") and not linhas_com("CP Luz"), linhas)
confere("o total do filtro e R$ 470,00 (120 + 80 + 200 + 40 + 30)", "Total pago no filtro: R$ 470,00" in texto_do_main(), texto_do_main()[:400])
confere("o campo guarda o que foi digitado", js("document.getElementById('busca-quem-pago').value") == "jose alvaro")
confere("aparece o link Limpar", tem_link_no_main("Limpar"))
url = buscar_quem("busca-quem-pago", "JOSÉ ÁLVARO")
esperar(lambda: len(linhas_da_tabela()) == 5, 30)
confere("'JOSÉ ÁLVARO' (com acento e maiuscula) acha as mesmas 5", len(linhas_da_tabela()) == 5 and "Total pago no filtro: R$ 470,00" in texto_do_main(), [url, linhas_da_tabela()])
url = buscar_quem("busca-quem-pago", "ninguem assim")
esperar(lambda: "Nada pago para essa busca" in texto_do_main(), 30)
confere("uma busca sem resultado diz 'Nada pago para essa busca' e o total e R$ 0,00", "Nada pago para essa busca" in texto_do_main() and "Total pago no filtro: R$ 0,00" in texto_do_main(), texto_do_main()[:400])
url = buscar_quem("busca-quem-pago", "maria da conceicao")
esperar(lambda: len(linhas_com("CP Folha")) > 0, 30)
confere("'maria da conceicao' acha o nome livre de Outros", len(linhas_da_tabela()) == 1 and "Maria da Conceição" in linhas_da_tabela()[0] and "R$ 800,00" in linhas_da_tabela()[0], linhas_da_tabela())

# Item 1 da Review Focus, de ponta a ponta: a folha pela DESPESA FIXA. O mes foi pago como "Maria Souza" e depois o modelo
# passou a "Maria S. Oliveira": a linha ja paga nao pode mudar de nome.
url = buscar_quem("busca-quem-pago", "maria")
esperar(lambda: len(linhas_da_tabela()) == 2, 30)
linhas = linhas_da_tabela()
print("   maria:", linhas)
fixa_maria = linhas_com("CP Folha Maria")
confere("'maria' acha as duas folhas: a avulsa (Maria da Conceição) e a da despesa fixa (Maria Souza)", len(linhas) == 2 and len(fixa_maria) == 1 and len(linhas_com("CP Folha de pagamento")) == 1, linhas)
confere("a linha da despesa fixa diz 'Maria Souza', Despesa fixa, Valor da conta R$ 800,00 e Pago R$ 800,00", len(fixa_maria) == 1 and "Maria Souza" in fixa_maria[0] and "Despesa fixa" in fixa_maria[0] and fixa_maria[0].count("R$ 800,00") == 2, fixa_maria)
confere("o nome novo do modelo (Maria S. Oliveira) NAO aparece nessa linha nem na tela", "Oliveira" not in " ".join(linhas) and "Oliveira" not in texto_do_main(), linhas)
confere("o total do filtro 'maria' e R$ 1.600,00", "Total pago no filtro: R$ 1.600,00" in texto_do_main(), texto_do_main()[:400])
url = buscar_quem("busca-quem-pago", "oliveira")
esperar(lambda: "Nada pago para essa busca" in texto_do_main(), 30)
confere("buscar o nome NOVO do modelo ('oliveira') nao acha o mes ja pago", "Nada pago para essa busca" in texto_do_main() and len(linhas_da_tabela()) == 0, linhas_da_tabela())
url = buscar_quem("busca-quem-pago", "maria souza")
esperar(lambda: len(linhas_da_tabela()) == 1, 30)
confere("'maria souza' acha so a folha da despesa fixa, com R$ 800,00", len(linhas_da_tabela()) == 1 and "CP Folha Maria" in linhas_da_tabela()[0], linhas_da_tabela())

# --- 3. Loja, periodo e empresa -----------------------------------------------------------------------------------
passo("3. A busca mantem a loja do topo, o periodo e a empresa; o Limpar mantem o periodo")
ir(PAGAR + "?ver=pago")
esperar(lambda: len(linhas_com("CP Cimento")) > 0, 120)
ESTAB = {}
r = api("GET", "/api/v1/emporio/establishments")
for e in ((r or {}).get("body") or {}).get("data") or []:
    ESTAB[e.get("name")] = e.get("id")
print("   lojas:", ESTAB)
confere("a API devolve as tres lojas do cenario", all(n in ESTAB for n in ("CP Loja A", "CP Loja B", "CP Loja F")), ESTAB)
loja_do_topo(ESTAB.get("CP Loja A"))
ir(PAGAR + "?ver=pago")
esperar(lambda: len(linhas_com("CP Cimento")) > 0, 120)
confere("com a Loja A no topo, a Parafuso (Loja B) e a Luz (Loja F) saem da lista", not linhas_com("CP Parafuso") and not linhas_com("CP Luz") and len(linhas_com("CP Cimento")) >= 1, linhas_da_tabela())
url = buscar_quem("busca-quem-pago", "jose")
esperar(lambda: not linhas_com("CP Folha"), 30)
linhas = linhas_da_tabela()
print("   loja A + jose:", linhas)
confere("buscar 'jose' com a Loja A no topo: so Cimento, Areia e Tijolo (a Loja B e a Filial seguem de fora)", len(linhas) == 3 and not linhas_com("CP Parafuso") and not linhas_com("CP Cimento Filial"), linhas)
confere("o total do filtro e R$ 400,00 (a loja do topo valeu)", "Total pago no filtro: R$ 400,00" in texto_do_main(), texto_do_main()[:400])
p_antes = parametros()
confere("sem periodo escolhido, a busca nao grava de e ate na URL (Q592)", "de" not in p_antes and "ate" not in p_antes and p_antes.get("quem") == "jose" and p_antes.get("aba") == "pagas", p_antes)
clicar_link("Hoje")
esperar(lambda: parametros().get("de") is not None and parametros().get("de") == parametros().get("ate"), 30)
time.sleep(3)
p_hoje = parametros()
print("   depois do chip Hoje:", caminho_e_busca())
confere("trocar o chip de periodo mantem quem e ver", p_hoje.get("quem") == "jose" and p_hoje.get("aba") == "pagas" and p_hoje.get("de") == p_hoje.get("ate"), p_hoje)
confere("e a loja do topo continua valendo (3 linhas, total R$ 400,00)", len(linhas_da_tabela()) == 3 and "Total pago no filtro: R$ 400,00" in texto_do_main(), [linhas_da_tabela(), texto_do_main()[:300]])
clicar_link("Limpar")
esperar(lambda: "quem" not in parametros(), 30)
time.sleep(3)
p_limpo = parametros()
print("   depois do Limpar:", caminho_e_busca())
confere("o Limpar tira so a busca: o periodo (de e ate) e a aba=pagas ficam", "quem" not in p_limpo and p_limpo.get("de") == p_hoje.get("de") and p_limpo.get("ate") == p_hoje.get("ate") and p_limpo.get("aba") == "pagas", p_limpo)
confere("depois do Limpar a lista volta inteira da Loja A (com a Folha) e some o total do filtro", len(linhas_com("CP Folha de pagamento")) == 1 and len(linhas_com("CP Folha Maria")) == 1 and "Total pago no filtro" not in texto_do_main(), linhas_da_tabela())

loja_do_topo(None)
ir(PAGAR + "?ver=pago")
esperar(lambda: len(linhas_com("CP Cimento")) > 0, 120)
confere("com duas empresas o filtro Empresa aparece", bool(js("!!document.getElementById('filtro-empresa')")), texto_do_main()[:300])
trocar_empresa("CP Filial")
esperar(lambda: len(linhas_com("CP Luz")) > 0 and not linhas_com("CP Folha"), 60)
confere("CP Filial: so a Luz e o Cimento Filial", len(linhas_da_tabela()) == 2, [caminho_e_busca(), linhas_da_tabela()])
buscar_quem("busca-quem-pago", "jose")
esperar(lambda: len(linhas_da_tabela()) == 1, 30)
p = parametros()
print("   empresa + busca:", caminho_e_busca())
confere("buscar mantem a empresa na URL (hidden) e acha so o Cimento Filial", p.get("empresa") and p.get("quem") == "jose" and len(linhas_da_tabela()) == 1 and "CP Cimento Filial" in linhas_da_tabela()[0], [p, linhas_da_tabela()])
confere("o total do filtro da Filial e R$ 30,00", "Total pago no filtro: R$ 30,00" in texto_do_main(), texto_do_main()[:400])
clicar_link("Este mês")
esperar(lambda: parametros().get("de") is not None, 30)
time.sleep(3)
p = parametros()
confere("trocar o chip mantem a empresa e a busca", p.get("empresa") and p.get("quem") == "jose" and len(linhas_da_tabela()) == 1, [p, linhas_da_tabela()])
clicar_link("Limpar")
esperar(lambda: "quem" not in parametros(), 30)
time.sleep(3)
p = parametros()
confere("o Limpar mantem a empresa e o periodo", p.get("empresa") and p.get("de") and p.get("ate") and "quem" not in p, p)
trocar_empresa("Todas as empresas")

# --- 4. 390px -------------------------------------------------------------------------------------------------------
passo("4. As duas tabelas a 390px de largura")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=800, deviceScaleFactor=2, mobile=True)
ir(PAGAR + "?ver=pago")
esperar(lambda: len(linhas_com("CP Cimento")) > 0, 120)
time.sleep(2)
confere("A pagar (Pago) a 390px: a pagina nao estoura na horizontal", sem_estouro(), js("document.documentElement.scrollWidth"))
rolagem = tabela_rola()
confere("a tabela rola na horizontal dentro do proprio quadro", bool(rolagem), rolagem)
ult = cabecalho_visivel_na_rolagem()
confere("rolando ate o fim, a coluna nova 'Pago' fica inteira a vista", bool(ult) and ult[0].lower() == "pago" and ult[1] is True, ult)
confere("o campo de busca nao sai da tela", js("(() => { const b = document.getElementById('busca-quem-pago').getBoundingClientRect(); return b.left >= 0 && b.right <= window.innerWidth; })()"))
ir(RECEBER + "?ver=recebido")
esperar(lambda: len(linhas_com("CP Titulo")) > 0, 120)
time.sleep(2)
confere("A receber (Recebido) a 390px: a pagina nao estoura na horizontal", sem_estouro(), js("document.documentElement.scrollWidth"))
confere("a tabela rola na horizontal dentro do proprio quadro", bool(tabela_rola()), tabela_rola())
ult = cabecalho_visivel_na_rolagem()
confere("rolando ate o fim, a coluna nova 'Recebido' fica inteira a vista", bool(ult) and ult[0].lower() == "recebido" and ult[1] is True, ult)
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 5. A receber ----------------------------------------------------------------------------------------------------
passo("5. A receber, Recebido no periodo: Cliente ou pessoa, Valor da conta, Recebido")
ir(RECEBER + "?ver=recebido")
esperar(lambda: len(linhas_com("CP Titulo")) > 0, 120)
cab = cabecalhos()
print("   colunas:", cab)
confere("a tabela tem Cliente ou pessoa, Valor da conta e Recebido", "cliente ou pessoa" in cab and "valor da conta" in cab and "recebido" in cab, cab)
confere("a busca 'Cliente ou pessoa' existe", bool(js("!!document.getElementById('busca-quem-recebido')")), texto_do_main()[:300])
confere("sem busca nao ha 'Total recebido no filtro'", "Total recebido no filtro" not in texto_do_main(), texto_do_main()[:300])
clara = linhas_com("Clara Açúcar")
print("   clara:", clara)
confere("a cliente com dois recebimentos aparece em duas linhas, cada uma com Valor da conta R$ 500,00", len(clara) == 2 and all("R$ 500,00" in l for l in clara), clara)
url = buscar_quem("busca-quem-recebido", "clara acucar")
esperar(lambda: len(linhas_da_tabela()) == 2, 30)
print("   url:", url)
confere("'clara acucar' (sem acento) acha os dois recebimentos", len(linhas_da_tabela()) == 2 and all("Clara Açúcar" in l for l in linhas_da_tabela()), linhas_da_tabela())
confere("o total recebido no filtro e R$ 300,00 (200 + 100)", "Total recebido no filtro: R$ 300,00" in texto_do_main(), texto_do_main()[:400])
confere("a URL leva aba=recebidas e o link Limpar aparece", parametros().get("aba") == "recebidas" and tem_link_no_main("Limpar"), url)
buscar_quem("busca-quem-recebido", "ZE DA PADARIA")
esperar(lambda: len(linhas_da_tabela()) == 1, 30)
confere("'ZE DA PADARIA' acha o nome livre 'Zé da Padaria' com R$ 120,00", len(linhas_da_tabela()) == 1 and "Zé da Padaria" in linhas_da_tabela()[0] and "R$ 120,00" in linhas_da_tabela()[0], linhas_da_tabela())
clicar_link("Limpar")
esperar(lambda: "quem" not in parametros(), 30)
time.sleep(3)
confere("o Limpar mantem o periodo e a aba=recebidas", parametros().get("aba") == "recebidas" and "quem" not in parametros() and bool(parametros().get("de")), parametros())

# --- 6. Formularios sem "Nenhum" -----------------------------------------------------------------------------------
passo("6. Conta avulsa e lancamento direto: abrem em Fornecedor, sem 'Nenhum'")
ir(PAGAR)
confere("abre o painel Adicionar conta", abrir_botao("Adicionar conta"), texto_do_main()[:200])
confere("o campo Destinatario abre em 'Fornecedor'", "Fornecedor" in (valor_do_campo("Destinatário") or ""), valor_do_campo("Destinatário"))
confere("o painel ja mostra o campo Fornecedor (escolha), nao um 'Nenhum'", "Fornecedor" in rotulos_do_painel(), rotulos_do_painel())
confere("abre a lista do Destinatario", abrir_select_do_painel("Destinatário") == "ABERTO")
ops = opcoes_abertas()
print("   destinatario:", ops)
confere("as opcoes sao so Fornecedor e Outros (sem 'Nenhum')", ops == ["Fornecedor", "Outros"], ops)
fechar_lista()
fechar_painel()

ir(DINHEIRO)
confere("abre o painel Lancamento direto", abrir_botao("Lançamento direto"), texto_do_main()[:200])
confere("escolhe Tipo Saida", escolher("Tipo", "Saída") is True, painel()[:300])
confere("o campo 'Para quem' existe (saida)", "Para quem" in rotulos_do_painel(), rotulos_do_painel())
confere("'Para quem' abre em Fornecedor", "Fornecedor" in (valor_do_campo("Para quem") or ""), valor_do_campo("Para quem"))
confere("abre a lista de 'Para quem'", abrir_select_do_painel("Para quem") == "ABERTO")
ops = opcoes_abertas()
print("   para quem (saida):", ops)
confere("a saida oferece Fornecedor e Outro (nome livre), sem 'Sem identificação' nem 'Nenhum'", ops == ["Fornecedor", "Outro (nome livre)"], ops)
fechar_lista()
confere("escolhe Tipo Entrada", escolher("Tipo", "Entrada") is True)
confere("abre a lista de 'Quem pagou'", abrir_select_do_painel("Quem pagou") == "ABERTO")
ops = opcoes_abertas()
print("   quem pagou (entrada):", ops)
confere("a entrada continua com 'Sem identificação' (so a saida mudou)", "Sem identificação" in ops, ops)
fechar_lista()
fechar_painel()

# --- 7. Despesa fixa ----------------------------------------------------------------------------------------------
passo("7. Despesa fixa a pagar: Destinatario obrigatorio e a recusa embaixo do campo")
ir(PAGAR + "?aba=fixas")
esperar(lambda: len(linhas_com("CP Aluguel fixo")) > 0, 90)
confere("a lista de despesas fixas mostra as duas do cenario", len(linhas_com("CP Aluguel fixo")) == 1 and len(linhas_com("CP Fixa antiga")) == 1, linhas_da_tabela())
confere("abre o painel Nova despesa fixa", abrir_botao("Nova despesa fixa"), texto_do_main()[:200])
rot = rotulos_do_painel()
confere("o painel tem o campo Destinatario", "Destinatário" in rot, rot)
confere("o Destinatario abre em Fornecedor e o campo Fornecedor (obrigatorio) aparece", "Fornecedor" in (valor_do_campo("Destinatário") or "") and "Fornecedor" in rot, [valor_do_campo("Destinatário"), rot])
confere("abre a lista do Destinatario", abrir_select_do_painel("Destinatário") == "ABERTO")
ops = opcoes_abertas()
print("   destinatario (fixa nova):", ops)
confere("na fixa nova so ha Fornecedor e Outros", ops == ["Fornecedor", "Outros"], ops)
fechar_lista()
preencher("Nome", "CP Fixa de teste")
preencher("Valor por mês", "100,00")
preencher("Dia do vencimento", "10")
preencher("CP Loja A", "100")
enviar_painel()
time.sleep(3)
recusas = recusas_do_painel()
print("   recusas:", recusas, "| painel aberto:", painel_aberto())
confere("sem escolher quem recebe, o painel NAO fecha", painel_aberto(), painel()[:300])
confere("a recusa de quem recebe aparece (embaixo do campo Fornecedor) e e a unica", recusas == ["Escolha o fornecedor."], recusas)
confere("a recusa esta LIGADA ao campo Fornecedor (aria-describedby)", "fornecedor" in (erro_do_campo("Fornecedor") or "").lower(), erro_do_campo("Fornecedor"))
fechar_painel()

passo("7b. A fixa antiga, sem destinatario, recusa a edicao ate escolher um")
ir(PAGAR + "?aba=fixas")
esperar(lambda: len(linhas_com("CP Fixa antiga")) > 0, 90)
clicou = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('CP Fixa antiga')); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); if (!b) return false; b.click(); return true; })()")
confere("clica em Editar na fixa antiga", clicou is True)
esperar(lambda: painel_aberto(), 20)
time.sleep(1)
rot = rotulos_do_painel()
confere("a edicao da fixa antiga mostra o Destinatario", "Destinatário" in rot, rot)
confere("a fixa antiga nao oferece 'Manter' (nao tem destinatario)", abrir_select_do_painel("Destinatário") == "ABERTO" and "Manter" not in " ".join(opcoes_abertas()), opcoes_abertas())
ops = opcoes_abertas()
print("   destinatario (fixa antiga):", ops)
fechar_lista()
confere("o Destinatario da fixa antiga abre em Fornecedor", "Fornecedor" in (valor_do_campo("Destinatário") or ""), valor_do_campo("Destinatário"))
enviar_painel()
time.sleep(3)
recusas = recusas_do_painel()
print("   recusas da edicao:", recusas, "| painel aberto:", painel_aberto())
confere("salvar sem escolher quem recebe e recusado (o painel fica aberto)", painel_aberto(), painel()[:300])
confere("a recusa da edicao e 'Escolha o fornecedor.', embaixo do campo", recusas == ["Escolha o fornecedor."] and "fornecedor" in (erro_do_campo("Fornecedor") or "").lower(), [recusas, erro_do_campo("Fornecedor")])
fechar_painel()

passo("7c. A fixa com destinatario oferece 'Manter'")
clicou = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('CP Aluguel fixo')); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); if (!b) return false; b.click(); return true; })()")
confere("clica em Editar na fixa com destinatario", clicou is True)
esperar(lambda: painel_aberto(), 20)
time.sleep(1)
confere("abre a lista do Destinatario", abrir_select_do_painel("Destinatário") == "ABERTO")
ops = opcoes_abertas()
print("   destinatario (fixa com destinatario):", ops)
confere("a lista tem 'Manter' (comeca com Manter) alem de Fornecedor e Outros", any(o.startswith("Manter") for o in ops) and "Fornecedor" in ops and "Outros" in ops, ops)
fechar_lista()
fechar_painel()

# --- 8. Detalhe e Mudar destinatario --------------------------------------------------------------------------------
passo("8. O detalhe do lancamento: 'Sem destinatario' e o 'Mudar destinatario'")
loja_do_topo(None)
ir(PAGAR + "?ver=pago")
esperar(lambda: len(linhas_com("CP Conta antiga")) > 0, 120)
href = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('CP Conta antiga')); const a = tr && Array.from(tr.querySelectorAll('a')).find(x => x.innerText.trim() === 'CP Conta antiga'); return a ? a.getAttribute('href') : null; })()")
confere("a conta antiga tem link para o detalhe", bool(href) and "/emporio/financeiro/lancamentos/" in href, href)
ir(href)
txt = texto_do_main()
confere("o detalhe diz 'Destinatário' e 'Sem destinatário'", "Destinatário" in txt and "Sem destinatário" in txt, txt[:600])
confere("o botao 'Mudar destinatário' aparece (conta avulsa, mesmo paga)", tem_botao_no_main("Mudar destinatário"), txt[:400])
confere("abre o painel Mudar destinatario", abrir_botao("Mudar destinatário"), txt[:200])
confere("o painel diz 'hoje sem destinatário'", "sem destinatário" in painel(), painel()[:400])
confere("escolhe Destinatario Outros", escolher("Destinatário", "Outros") is True, painel()[:300])
preencher("Nome de quem recebe", "Pessoa Corrigida")
enviar_painel()
fechou = esperar(lambda: not painel_aberto(), 60)
confere("a troca fecha o painel", bool(fechou), alertas_do_painel())
esperar(lambda: "Pessoa Corrigida" in texto_do_main(), 30)
txt = texto_do_main()
confere("o detalhe passa a mostrar 'Pessoa Corrigida' e nao mais 'Sem destinatário'", "Pessoa Corrigida" in txt and "Sem destinatário" not in txt, txt[:600])
ir(PAGAR + "?ver=pago&quem=pessoa+corrigida")
esperar(lambda: len(linhas_da_tabela()) > 0, 60)
confere("a busca do Pago acha a conta pelo nome novo", len(linhas_da_tabela()) == 1 and "CP Conta antiga" in linhas_da_tabela()[0] and "Pessoa Corrigida" in linhas_da_tabela()[0], linhas_da_tabela())

passo("8b. Compra e frete nao oferecem o botao; a conta cancelada")
amostra = contas_da_api("all")
print("   api (amostra):", str(amostra[:1])[:300])
id_compra = id_da_conta("all", "CP Compra de mercadoria")
id_frete = id_da_conta("all", "", "frete")
id_cancelada = id_da_conta("cancelled", "CP Conta cancelada")
print("   ids:", id_compra, id_frete, id_cancelada)
confere("achou a conta de compra, a de frete e a cancelada pela API", bool(id_compra) and bool(id_frete) and bool(id_cancelada), [id_compra, id_frete, id_cancelada])
id_folha = id_da_conta("all", "CP Folha de pagamento")
r = api("PATCH", "/api/v1/emporio/payables/" + str(id_folha) + "/payee", {}) if id_folha else None
erro = (((r or {}).get("body") or {}).get("error") or {})
confere("a API recusa sem destinatario com a frase exata, em supplier_id (422)", (r or {}).get("status") == 422 and erro.get("message") == FRASE and erro.get("field") == "supplier_id", r)
r = api("PATCH", "/api/v1/emporio/payables/" + str(id_compra) + "/payee", {"other_name": "Fulano"}) if id_compra else None
erro = (((r or {}).get("body") or {}).get("error") or {})
confere("a API recusa trocar o destinatario da compra: 'O fornecedor desta conta vem da compra.' (422)", (r or {}).get("status") == 422 and erro.get("message") == "O fornecedor desta conta vem da compra." and erro.get("field") == "supplier_id", r)
for rotulo, ident in (("compra", id_compra), ("frete", id_frete)):
    if ident:
        ir("/emporio/financeiro/lancamentos/" + ident)
        txt = texto_do_main()
        confere("a conta de " + rotulo + " abre o detalhe (nao e 404)", not eh_404() and "Destinatário" in txt, txt[:300])
        confere("a conta de " + rotulo + " NAO oferece 'Mudar destinatário'", not tem_botao_no_main("Mudar destinatário"), txt[:400])
if id_cancelada:
    ir("/emporio/financeiro/lancamentos/" + id_cancelada)
    txt = texto_do_main()
    print("   cancelada (texto):", txt[:500].replace("\n", " | "))
    print("   cancelada: botao Mudar destinatario aparece =", tem_botao_no_main("Mudar destinatário"))
    confere("a conta cancelada abre o detalhe e diz 'Sem destinatário' (so relato: o botao aparece = " + str(tem_botao_no_main("Mudar destinatário")) + ")", not eh_404() and "Sem destinatário" in txt, txt[:300])

# --- 9. Ficha do fornecedor -----------------------------------------------------------------------------------------
passo("9. A ficha do fornecedor: Contas pagas")
ir(PAGAR + "?ver=pago")
esperar(lambda: len(linhas_com("CP Cimento")) > 0, 120)
href_forn = js("(() => { const a = Array.from(document.querySelectorAll('main tbody a')).find(x => x.innerText.trim() === 'José Álvaro Materiais'); return a ? a.getAttribute('href') : null; })()")
print("   link da ficha:", href_forn)
confere("o nome do fornecedor na lista leva a ficha", bool(href_forn) and "/emporio/fornecedores/" in href_forn, href_forn)
ir(href_forn)
esperar(lambda: "Contas pagas" in texto_do_main(), 60)
txt = texto_do_main()
confere("a ficha tem a secao 'Contas pagas'", "Contas pagas" in txt, txt[:300])
confere("a secao mostra o total sempre: 'Total pago no filtro: R$ 470,00'", "Total pago no filtro: R$ 470,00" in txt, txt[:600])
confere("a secao NAO tem a busca (a ficha ja fixa o fornecedor)", not js("!!document.getElementById('busca-quem-pago')"))
confere("as cinco contas do fornecedor aparecem", all(n in txt for n in ("CP Cimento", "CP Areia", "CP Tijolo", "CP Parafuso", "CP Cimento Filial")), txt[:800])
confere("tem os atalhos de periodo (Hoje, Este mês)", tem_link_no_main("Hoje") and tem_link_no_main("Este mês"), txt[:300])
# A ficha tem dois links com este nome (Q541): o das contas em aberto e o das Contas pagas, que leva ver=pago.
LINK_DAS_PAGAS = "Array.from(document.querySelectorAll('main a')).find(a => a.innerText.trim() === 'Ver no A pagar' && (a.getAttribute('href') || '').includes('ver=pago'))"
verlink = js("(() => { const a = " + LINK_DAS_PAGAS + "; return a ? a.getAttribute('href') : null; })()")
print("   Ver no A pagar:", verlink)
q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(verlink or "").query))
confere("'Ver no A pagar' leva ver=pago, quem=<nome>, de e ate", bool(verlink) and verlink.startswith("/emporio/financeiro/pagar?") and q.get("ver") == "pago" and q.get("quem") == "José Álvaro Materiais" and bool(q.get("de")) and bool(q.get("ate")), verlink)
js("(() => { const a = " + LINK_DAS_PAGAS + "; if (a) a.click(); })()")
esperar(lambda: "/emporio/financeiro/pagar" in js("location.pathname") and len(linhas_da_tabela()) > 0, 60)
time.sleep(2)
confere("o link abre o A pagar ja filtrado: campo com o nome e as 5 contas", js("(document.getElementById('busca-quem-pago') || {}).value") == "José Álvaro Materiais" and len(linhas_da_tabela()) == 5, [js("(document.getElementById('busca-quem-pago') || {}).value"), len(linhas_da_tabela())])
clicar_link("Limpar")
esperar(lambda: "quem" not in parametros(), 30)
time.sleep(2)

# --- 10. Busca do Manual --------------------------------------------------------------------------------------------
passo("10. A busca do Manual acha 'contas pagas' e 'folha'")
ir(MANUAL)


def links_do_manual():
    return js("Array.from(document.querySelectorAll('main section ul.grid li a')).map(a => a.getAttribute('href'))") or []


def buscar_no_manual(termo, total):
    fim_em = time.time() + 40
    achadas = links_do_manual()
    while time.time() < fim_em:
        js("(() => { const el = document.querySelector('input[aria-label=\"Buscar no capítulo pelo título\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(termo) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
        time.sleep(1.5)
        achadas = links_do_manual()
        if len(achadas) != total:
            break
    return achadas


esperar(lambda: js("!!document.querySelector('input[aria-label=\"Buscar no capítulo pelo título\"]')"), 60)
time.sleep(3)
TODAS = links_do_manual()
confere("sem busca, o Manual lista varias partes (a base de comparacao)", len(TODAS) > 10, len(TODAS))
achadas = buscar_no_manual("contas pagas", len(TODAS))
print("   contas pagas:", achadas)
confere("'contas pagas' filtra a lista e acha o A pagar e os Fornecedores", 0 < len(achadas) < len(TODAS) and any(h.endswith("/a-pagar") for h in achadas) and any(h.endswith("/fornecedores") for h in achadas), achadas)
achadas = buscar_no_manual("folha", len(TODAS))
print("   folha:", achadas)
confere("'folha' filtra a lista e acha o A pagar", 0 < len(achadas) < len(TODAS) and any(h.endswith("/a-pagar") for h in achadas), achadas)
achadas = buscar_no_manual("zzzxxx", len(TODAS))
confere("uma palavra que nao existe nao acha nada", len(achadas) == 0, achadas)
