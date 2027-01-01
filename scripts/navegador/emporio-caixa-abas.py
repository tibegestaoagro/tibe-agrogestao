# Validacao viva do Meu Emporio, Onda 6 dos ajustes do financeiro (o Caixa em cinco abas), pela tela:
#
#   1. Aba inicial por papel (C201): Dono e Financeiro abrem em Contas; Gestor e Vendedor abrem em Gavetas
#   2. Quem ve cada aba (C200): o Vendedor nao ve Contas nem Transferencias; `?aba=contas` o deixa em Gavetas, sem saldo de conta
#      (Review Focus 2); aba inventada cai na inicial
#   3. Cada aba mostra os titulos da C200, e so eles; o aviso das taxas de cartao nao existe mais
#   4. Rotulo Gavetas (1 aguardando) com uma sangria pendente; o Financeiro, que abre em Contas, ve o rotulo e confirma
#      a sangria por Gavetas (Review Focus 1)
#   5. Filtros que atravessam (Review Focus 3): pagina 2 dos Movimentos, periodo das transferencias e troca de empresa
#      mantem a aba; trocar de aba mantem a empresa e larga a pagina
#   6. Enderecos antigos (Review Focus 4): `?lugar=conta:<id>` cai no extrato; /emporio/financeiro/caixa abre em Contas
#   7. 390 px (Review Focus 5): as abas quebram em linhas e a pagina nao rola na horizontal
#   8 a 23. Segunda parte (Q697, Q698): loja principal, a loja da URL, a escolha que se mantem, "Lojas desta conta",
#      conta PIX, os atalhos e avisos que levam a loja, e a chave de confirmacao no formulario da loja
#   24 a 26. Movimentos numa loja avisa das contas de mais de uma loja, com o link para Todas as lojas (Q697)
#
# Valores do cenario: ver o cabecalho de scripts/_cenario-emporio-caixa-abas.ts.
#
# cenario: scripts/_cenario-emporio-caixa-abas.ts
# sessao: dono ca-dono@teste.local
# sessao: gestor ca-gestor@teste.local
# sessao: vendedor ca-vendedor@teste.local
# sessao: fin ca-fin@teste.local
import json
import os
import subprocess
import tempfile

NBSP = chr(160)
CAIXA = "/emporio/caixa"


def painel_texto():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def historico_inteiro():
    """O "O que mudou" de cada linha vem fechado: so o textContent o le."""
    return (js("(document.querySelector('main ul') || { textContent: '' }).textContent") or "").replace(NBSP, " ")


def abas():
    """Os rotulos das abas, na ordem em que a barra as desenha."""
    return js("Array.from(document.querySelectorAll('nav[aria-label=\"Abas do Caixa\"] a')).map(a => a.innerText.trim().replace(/\\u00a0/g, ' '))") or []


def aba_atual():
    return js("(() => { const a = document.querySelector('nav[aria-label=\"Abas do Caixa\"] a[aria-current=page]'); return a ? a.innerText.trim() : ''; })()") or ""


def titulos():
    """Os <h2> do main, na ordem: os titulos de secao da aba aberta."""
    return js("Array.from(document.querySelectorAll('main h2')).map(h => h.innerText.trim())") or []


def busca():
    return js("location.search") or ""


def caminho():
    return js("location.pathname") or ""


def abrir(aba_url, rotulo_papel=""):
    r = ir(CAIXA + ("?aba=" + aba_url if aba_url else ""))
    confere("abre " + (CAIXA + ("?aba=" + aba_url if aba_url else "")) + " " + rotulo_papel, r == CAIXA, r)


def clicar_aba(rotulo_comeca):
    ok = js("(() => { const a = Array.from(document.querySelectorAll('nav[aria-label=\"Abas do Caixa\"] a')).find(x => x.innerText.trim().startsWith(" + repr(rotulo_comeca) + ")); if (!a) return false; a.click(); return true; })()")
    time.sleep(1.5)
    return bool(ok)


def sem_rolagem_horizontal():
    return js("document.documentElement.scrollWidth <= document.documentElement.clientWidth")


def sem_aviso_das_taxas():
    return "taxas de cartão agora ficam em Configurações" not in texto_do_main()


# --- 1 a 3. Gestor e Vendedor: abrem em Gavetas -----------------------------------------
entrar("gestor")
passo("1. Gestor: abre em Gavetas, ve Contas e Transferencias, com 1 entrega aguardando")
abrir("", "(sem aba)")
confere("o Gestor abre em Gavetas", aba_atual().startswith("Gavetas"), aba_atual())
confere("a barra do Gestor: Gavetas (1 aguardando), Contas, A receber, Transferencias, Movimentos",
        abas() == ["Gavetas (1 aguardando)", "Contas", "A receber", "Transferências", "Movimentos"], abas())
confere("Gavetas do Gestor: Caixas de cada loja e Aguardando o gerente", titulos() == ["Caixas de cada loja", "Aguardando o gerente"], titulos())
confere("sem o aviso das taxas de cartao", sem_aviso_das_taxas())
clicar_aba("Contas")
# Espera a condicao: a primeira navegacao depois de uma recompilacao passa do sleep de clicar_aba.
confere("o Gestor, ao clicar em Contas, fica em Contas (aba=contas na URL)", bool(esperar(lambda: "aba=contas" in busca() and aba_atual() == "Contas", 40)), busca())
confere("Contas do Gestor: so Contas bancarias (sem saldo de cada lugar)", titulos() == ["Contas bancárias"], titulos())

entrar("vendedor")
passo("2. Vendedor: abre em Gavetas, sem Contas nem Transferencias; ?aba=contas cai em Gavetas")
abrir("", "(sem aba)")
confere("o Vendedor abre em Gavetas", aba_atual() == "Gavetas", aba_atual())
confere("a barra do Vendedor: Gavetas, A receber, Movimentos (sem Contas, sem Transferencias e sem contagem)",
        abas() == ["Gavetas", "A receber", "Movimentos"], abas())
confere("Gavetas do Vendedor: so Caixas de cada loja", titulos() == ["Caixas de cada loja"], titulos())
abrir("contas", "(escondida para o Vendedor)")
confere("?aba=contas deixa o Vendedor em Gavetas", aba_atual() == "Gavetas", aba_atual())
# O destino aparece em "Sangrias deste turno" (e nos tres destinos do formulario, que o Vendedor ja escolhia): fora
# dessa lista, nenhum nome de conta.
fora_da_lista = js("(() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('p').forEach(p => { if (p.textContent.trim() === 'Sangrias deste turno') p.parentElement.remove(); }); return m.textContent; })()") or ""
confere("sem titulo de conta nem de saldo de conta", titulos() == ["Caixas de cada loja"] and "CA Banco" not in fora_da_lista, titulos())
abrir("transferencias", "(escondida para o Vendedor)")
confere("?aba=transferencias deixa o Vendedor em Gavetas", aba_atual() == "Gavetas", aba_atual())
abrir("inventada", "(aba que nao existe)")
confere("aba inventada cai em Gavetas, sem erro", aba_atual() == "Gavetas" and "Caixas de cada loja" in titulos(), aba_atual())
abrir("receber")
confere("A receber do Vendedor: Cheques e Boletos (sem A receber do cartao)", titulos() == ["Cheques", "Boletos"], titulos())
confere("sem o aviso das taxas de cartao em A receber", sem_aviso_das_taxas())
abrir("movimentos")
confere("Movimentos do Vendedor: so Movimentos", titulos() == ["Movimentos"], titulos())
passo("7a. 390 px, Vendedor")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
abrir("", "(390 px)")
confere("390 px: a pagina do Vendedor nao rola na horizontal", sem_rolagem_horizontal(), js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth"))
cdp("Emulation.clearDeviceMetricsOverride")

# --- 1 a 3, 5, 6, 7. Dono -------------------------------------------------------------------
entrar("dono")
passo("1. Dono: abre em Contas e ve as cinco abas")
abrir("", "(sem aba)")
confere("o Dono abre em Contas", aba_atual() == "Contas", aba_atual())
confere("a barra do Dono: as cinco abas na ordem fixa",
        abas() == ["Gavetas (1 aguardando)", "Contas", "A receber", "Transferências", "Movimentos"], abas())
confere("Contas do Dono: Saldo de cada lugar, Disponibilidades, Contas bancarias e Limites bancarios",
        titulos() == ["Saldo de cada lugar", "Disponibilidades", "Contas bancárias", "Limites bancários"], titulos())
confere("sem o aviso das taxas de cartao", sem_aviso_das_taxas())
confere("o filtro de empresa fica acima das abas", "Empresa" in texto_do_main() and "Todas as empresas" in texto_do_main())
passo("3. Dono: titulos das outras abas")
abrir("gavetas")
confere("Gavetas do Dono: Caixas de cada loja e Aguardando o gerente", titulos() == ["Caixas de cada loja", "Aguardando o gerente"], titulos())
confere("Gavetas do Dono: nada de saldo de conta", "Saldo de cada lugar" not in texto_do_main() and "Contas bancárias" not in texto_do_main())
abrir("receber")
confere("A receber do Dono: A receber do cartao, Cheques e Boletos", titulos() == ["A receber do cartão", "Cheques", "Boletos"], titulos())
confere("sem o aviso das taxas de cartao em A receber", sem_aviso_das_taxas())
abrir("transferencias")
confere("Transferencias do Dono: Transferir dinheiro e Transferencias do periodo", titulos() == ["Transferir dinheiro", "Transferências do período"], titulos())
abrir("movimentos")
confere("Movimentos do Dono: so Movimentos", titulos() == ["Movimentos"], titulos())

passo("5. Dono: pagina 2 dos Movimentos, periodo das transferencias, troca de empresa e troca de aba")
# Uma loja so: o Caixa abre nela, e os Movimentos dela nao trazem os da conta que vale em todas as lojas (D10).
abrir("movimentos")
confere("na loja unica (padrao) os Movimentos trazem so a gaveta e a gerencia", "CA mov" not in texto_do_main() and not js("!!document.querySelector('main a[href*=\"pagina_mov=2\"]')"), texto_do_main()[-300:])
abrir("movimentos&loja=todas")
confere("os Movimentos passam de uma pagina (ha link para a pagina 2)", bool(js("!!document.querySelector('main a[href*=\"pagina_mov=2\"]')")))
js("document.querySelector('main a[href*=\"pagina_mov=2\"]').click()")
confere("a pagina 2 dos Movimentos mantem a aba", esperar(lambda: "pagina_mov=2" in busca(), 30) and "aba=movimentos" in busca() and aba_atual() == "Movimentos", busca())
confere("a pagina 2 tem movimentos (a tabela nao esta vazia)", "Nenhum movimento ainda" not in texto_do_main() and "Saldo inicial" in texto_do_main())
clicar_aba("Gavetas")
confere("trocar de aba larga a pagina dos Movimentos", esperar(lambda: "aba=gavetas" in busca(), 30) and "pagina_mov" not in busca(), busca())
ir(CAIXA + "?aba=movimentos&ordem_mov=asc&por_pagina_mov=40")
clicar_aba("Contas")
confere("ao ir para Contas a ordem e o tamanho dos Movimentos seguem na URL", esperar(lambda: "aba=contas" in busca(), 30) and "ordem_mov=asc" in busca() and "por_pagina_mov=40" in busca(), busca())
clicar_aba("Movimentos")
confere("ao voltar para Movimentos a ordem e o tamanho escolhidos continuam", esperar(lambda: "aba=movimentos" in busca(), 30) and "ordem_mov=asc" in busca() and "por_pagina_mov=40" in busca(), busca())
abrir("transferencias")
js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Este mês'); if (a) a.click(); })()")
confere("o periodo das transferencias mantem a aba", esperar(lambda: "de=" in busca(), 30) and "aba=transferencias" in busca() and aba_atual() == "Transferências", busca())
confere("o periodo mantem o titulo da aba", "Transferências do período" in titulos(), titulos())
clicar_aba("A receber")
confere("trocar de aba mantem o periodo (de e ate na URL)", esperar(lambda: "aba=receber" in busca(), 30) and "de=" in busca() and "ate=" in busca(), busca())
abrir("movimentos")
confere("a troca de empresa: o seletor abre e escolhe CA Empresa B", escolher("Empresa", "CA Empresa B") is True)
confere("trocar a empresa mantem a aba Movimentos", esperar(lambda: "empresa=" in busca(), 30) and "aba=movimentos" in busca() and aba_atual() == "Movimentos", busca())
empresa_url = busca()
clicar_aba("Contas")
confere("trocar de aba mantem a empresa", esperar(lambda: "aba=contas" in busca(), 30) and "empresa=" in busca(), busca())
confere("a empresa mantida e a mesma da troca", [p for p in busca().lstrip("?").split("&") if p.startswith("empresa=")] == [p for p in empresa_url.lstrip("?").split("&") if p.startswith("empresa=")], busca())
def contas_da_tabela():
    """A primeira linha de texto de cada linha da tabela da secao "Contas bancarias" (o nome da conta)."""
    return js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Contas bancárias'); const s = h && h.closest('section'); return s ? Array.from(s.querySelectorAll('tbody tr')).map(r => r.innerText.split(/[\\t\\n]/)[0].trim()) : []; })()") or []


confere("a empresa B recorta as contas: a tabela tem CA Banco B e nao tem CA Banco", esperar(lambda: "CA Banco B" in contas_da_tabela(), 30) and "CA Banco" not in contas_da_tabela(), contas_da_tabela())

passo("6. Dono: enderecos antigos")
abrir("contas")
id_da_conta = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => (x.getAttribute('href') || '').includes('/emporio/caixa/conciliacao?conta=')); return a ? a.getAttribute('href').split('conta=')[1].split('&')[0] : ''; })()") or ""
confere("achou o id de uma conta pelo link Conciliar", bool(id_da_conta), id_da_conta)
ir(CAIXA + "?lugar=conta:" + id_da_conta)
confere("?lugar=conta:<id> cai no extrato", caminho() == "/emporio/caixa/extrato", caminho() + busca())
r = ir("/emporio/financeiro/caixa")
confere("/emporio/financeiro/caixa abre no Caixa", caminho() == CAIXA, caminho() + busca())
confere("... na aba Contas", aba_atual() == "Contas", aba_atual())

passo("7b. 390 px, Dono")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
abrir("", "(390 px)")
topos = js("Array.from(document.querySelectorAll('nav[aria-label=\"Abas do Caixa\"] a')).map(a => Math.round(a.getBoundingClientRect().top))") or []
confere("390 px: as cinco abas quebram em mais de uma linha", len(topos) == 5 and len(set(topos)) >= 2, topos)
confere("390 px: a pagina do Dono nao rola na horizontal", sem_rolagem_horizontal(), js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth"))
abrir("movimentos", "(390 px)")
confere("390 px: Movimentos sem rolagem horizontal da pagina", sem_rolagem_horizontal(), js("document.documentElement.scrollWidth + ' > ' + document.documentElement.clientWidth"))
cdp("Emulation.clearDeviceMetricsOverride")

# --- 1, 3, 4. Financeiro --------------------------------------------------------------------
entrar("fin")
passo("1. Financeiro (sem loja): abre em Contas, e o rotulo diz que ha entrega aguardando")
abrir("", "(sem aba)")
confere("o Financeiro abre em Contas", aba_atual() == "Contas", aba_atual())
confere("a barra do Financeiro: Gavetas (1 aguardando), Contas, A receber, Transferencias, Movimentos",
        abas() == ["Gavetas (1 aguardando)", "Contas", "A receber", "Transferências", "Movimentos"], abas())
confere("Contas do Financeiro: Saldo de cada lugar, Disponibilidades e Contas bancarias (sem Limites, que e do Dono)",
        titulos() == ["Saldo de cada lugar", "Disponibilidades", "Contas bancárias"], titulos())
abrir("transferencias")
confere("Transferencias do Financeiro: so Transferencias do periodo (ele nao transfere)", titulos() == ["Transferências do período"], titulos())
abrir("receber")
confere("A receber do Financeiro: A receber do cartao, Cheques e Boletos", titulos() == ["A receber do cartão", "Cheques", "Boletos"], titulos())

passo("4. Financeiro: confirma a sangria pela aba Gavetas")
abrir("contas")
clicar_aba("Gavetas")
confere("o clique na aba Gavetas (1 aguardando) abre Gavetas", esperar(lambda: aba_atual().startswith("Gavetas"), 30) and "aba=gavetas" in busca(), busca())
confere("o titulo e Aguardando confirmacao (nao Aguardando o gerente)", "Aguardando confirmação" in titulos() and "Aguardando o gerente" not in titulos(), titulos())
linha = (js("(() => { const r = Array.from(document.querySelectorAll('main tr')).find(x => x.innerText.includes('Sangria do Caixa 1')); return r ? r.innerText : ''; })()") or "").replace(NBSP, " ")
confere("a sangria de R$ 40,00 para CA Banco esta na lista", "40,00" in linha and "CA Banco" in linha, linha)
ok = js("(() => { const r = Array.from(document.querySelectorAll('main tr')).find(x => x.innerText.includes('Sangria do Caixa 1')); const b = r && Array.from(r.querySelectorAll('button')).find(x => x.innerText.trim() === 'Confirmar'); if (!b) return false; b.click(); return true; })()")
confere("clica em Confirmar", bool(ok) and esperar(painel_aberto, 15))
confere("preenche o valor recebido", preencher("Valor recebido (R$)", "40") not in ("SEM ROTULO", "SEM CAMPO"))
enviar_painel()
confere("a confirmacao fecha o painel", esperar(lambda: not painel_aberto(), 60))
confere("a entrega sai da lista", esperar(lambda: "Sangria do Caixa 1" not in texto_do_main(), 30), texto_do_main()[-200:])
confere("o rotulo volta a Gavetas, sem contagem", esperar(lambda: "Gavetas (" not in " ".join(abas()), 30), abas())
confere("a confirmacao manteve a aba Gavetas", aba_atual() == "Gavetas" and "aba=gavetas" in busca(), busca())

# =========================================================================================================
# Segunda parte (Q697, Q698): o cenario ganha "CA Loja Dois" (confirmacao ligada, turno encerrado, sangria de R$ 25,00
# aguardando), uma loja arquivada, a conta "CA So Dois" (so na Dois), um produto e uma nota pendente.
# =========================================================================================================
_r = subprocess.run("npx tsx scripts/_cenario-emporio-caixa-abas.ts --mais-lojas", shell=True, capture_output=True, text=True, timeout=300)
confere("o cenario cria as outras lojas", _r.returncode == 0, (_r.stdout + _r.stderr)[-400:])
with open(os.path.join(tempfile.gettempdir(), "tibe-ca", "dados.json"), encoding="utf-8") as f:
    D = json.load(f)
L1 = D["loja"]
L2 = D["dois"]
PRINCIPAL_DICA = "É a loja em que o Caixa abre para quem enxerga mais de uma loja."
ARQUIVADA = "A loja principal está arquivada e deixou de valer: escolha outra."


def corpo():
    return (js("(document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def filtro():
    return (js("(() => { const b = document.querySelector('[aria-label=\"Filtrar por loja\"]'); return b ? b.innerText.trim() : 'SEM FILTRO'; })()") or "")


def cartoes():
    return js("Array.from(document.querySelectorAll('main h3')).map(h => h.innerText.trim()).filter(t => t.startsWith('CA '))") or []


def abre_em(parametro, filtro_esperado, cartoes_esperados, nome):
    r = ir(CAIXA + "?aba=gavetas" + (("&loja=" + parametro) if parametro else ""))
    esperar(lambda: sorted(cartoes()) == sorted(cartoes_esperados), 30)
    confere(nome, r == CAIXA and filtro() == filtro_esperado and sorted(cartoes()) == sorted(cartoes_esperados) and not eh_404(), [r, filtro(), cartoes()])


def clicar_link(texto, raiz="main"):
    ok = js("(() => { const a = Array.from(document.querySelectorAll('" + raiz + " a')).find(x => x.innerText.trim().replace(/\\u00a0/g, ' ') === " + repr(texto) + "); if (!a) return false; a.click(); return true; })()")
    time.sleep(1.5)
    return bool(ok)


def clicar_trilha():
    ok = js("(() => { const n = Array.from(document.querySelectorAll('main nav')).find(x => x.getAttribute('aria-label') !== 'Abas do Caixa'); const a = n && Array.from(n.querySelectorAll('a')).find(x => x.innerText.trim() === 'Caixa'); if (!a) return false; a.click(); return true; })()")
    time.sleep(1.5)
    return bool(ok)


def loja_da_url():
    return js("new URLSearchParams(location.search).get('loja')")


def na_url(valor, nome, caminho_esperado=CAIXA, mais=""):
    ok = bool(esperar(lambda: caminho() == caminho_esperado and loja_da_url() == valor and mais in busca(), 40))
    confere(nome, ok, caminho() + busca())
    time.sleep(1.5)


def sair_por_esc():
    press_key("Escape")
    time.sleep(0.8)


def fechar_painel():
    sair_por_esc()
    if painel_aberto():
        sair_por_esc()
    esperar(lambda: not painel_aberto(), 10)


def linhas_de_contas():
    return contas_da_tabela()


# --- 8. Loja principal nas Configuracoes ------------------------------------------------------------------
entrar("dono")
passo("8. Dono: sem loja principal e com duas lojas, o Caixa abre em Todas as lojas")
abre_em("", "Todas as lojas", ["CA Loja", "CA Loja Dois"], "sem principal: Todas as lojas, sem a arquivada")

passo("9. Dono: a Loja principal nas Configuracoes (busca no painel, teclado e mouse)")
ir("/emporio/configuracoes")
confere("Configuracoes mostra Loja principal: Nenhuma, com a dica e o botao",
        esperar(lambda: "Loja principal" in texto_do_main(), 30) and PRINCIPAL_DICA in texto_do_main() and "Nenhuma" in texto_do_main(), texto_do_main()[:600])
confere("abre o painel da loja principal", esperar(lambda: clicar("Mudar loja principal"), 20) and esperar(painel_aberto, 15))
ops = buscar_na_escolha("Loja principal", "")
confere("a lista traz Nenhuma primeiro e so as lojas ativas", ops == ["Nenhuma", "CA Loja", "CA Loja Dois"], ops)
sair_por_esc()
fechada = not _busca_aberta(_gatilho_do_campo("Loja principal"))
confere("Escape fecha a lista sem fechar o painel", fechada and painel_aberto(), [fechada, painel_aberto()])
gatilho = _gatilho_do_campo("Loja principal")
confere("abre a lista de novo", _abrir_busca(gatilho) == "ABERTO")
_digitar_na_busca(gatilho, "Dois")
time.sleep(0.5)
confere("a busca filtra por Dois", "CA Loja Dois" in _rotulos_da_busca(gatilho) and "CA Loja" not in _rotulos_da_busca(gatilho), _rotulos_da_busca(gatilho))
js("(" + gatilho + ").parentElement.querySelector('input[type=search]').focus()")
press_key("ArrowDown")
time.sleep(0.3)
press_key("Enter")
time.sleep(0.8)
escolhida = js("(() => { const t = " + gatilho + "; return t ? t.innerText.trim() : ''; })()")
confere("pelo teclado (seta e Enter) escolhe CA Loja Dois, sem fechar o painel", "CA Loja Dois" in (escolhida or "") and painel_aberto(), escolhida)
confere("pelo mouse escolhe CA Loja", escolher("Loja principal", "CA Loja") is True)
enviar_painel()
confere("o aviso diz Loja principal salva.", bool(_logo(lambda: "Loja principal salva." in corpo(), 30)), corpo()[-200:])
confere("o painel fecha", esperar(lambda: not painel_aberto(), 40))
confere("a pagina mostra CA Loja como principal", esperar(lambda: bool(js("Array.from(document.querySelectorAll('main p')).some(p => p.innerText.trim() === 'Loja principal' && p.nextElementSibling && p.nextElementSibling.innerText.trim() === 'CA Loja')")), 30))
ir("/emporio/historico")
confere("o Historico registra a Loja principal", esperar(lambda: "Loja principal:" in historico_inteiro(), 30), historico_inteiro()[-600:])

passo("10. Quem nao e Dono nem Gerente geral nao ve a Loja principal")
for quem in ("gestor", "fin"):
    entrar(quem)
    ir("/emporio/configuracoes")
    confere(quem + ": sem o botao Mudar loja principal", "Mudar loja principal" not in texto_do_main(), texto_do_main()[:200])

# --- 11. A loja em que o Caixa abre -------------------------------------------------------------------------
entrar("dono")
passo("11. Dono: a loja da URL (principal, todas, lixo, arquivada, de outra empresa)")
abre_em("", "CA Loja", ["CA Loja"], "sem loja na URL: abre na principal")
abre_em("todas", "Todas as lojas", ["CA Loja", "CA Loja Dois"], "loja=todas: as duas")
abre_em(L2, "CA Loja Dois", ["CA Loja Dois"], "loja=Dois: so a Dois")
abre_em("lixo", "CA Loja", ["CA Loja"], "loja=lixo: regra padrao, sem erro")
abre_em(D["velha"], "CA Loja", ["CA Loja"], "loja arquivada: regra padrao")
confere("e a arquivada nao aparece", "CA Loja Velha" not in texto_do_main())
abre_em(D["alheia"], "CA Loja", ["CA Loja"], "loja de outra empresa: regra padrao")
confere("e o nome dela nao aparece", D["alheiaNome"] not in [x for x in cartoes()] and filtro() != D["alheiaNome"])

passo("12. Vendedor e Gestor de uma loja so: abre nela, e a loja fora do alcance nao mostra nada dela")
for quem in ("vendedor", "gestor"):
    entrar(quem)
    abre_em("", "CA Loja", ["CA Loja"], quem + ": uma loja so visivel, abre nela")
    abre_em(L2, "CA Loja", ["CA Loja"], quem + ": loja fora do alcance na URL, regra padrao")
    confere(quem + ": nada da CA Loja Dois na tela", "CA Loja Dois" not in texto_do_main() and "aguardando em outras lojas" not in texto_do_main(), texto_do_main()[:300])

# --- 13. A linha das outras lojas, em todas as abas -----------------------------------------------------------
entrar("fin")
passo("13. Financeiro: na loja principal, a linha das entregas em outras lojas aparece em todas as abas")
for aba in ("contas", "gavetas", "receber", "transferencias", "movimentos"):
    ir(CAIXA + "?aba=" + aba)
    confere("aba " + aba + ": Há 1 entrega(s) aguardando em outras lojas.", esperar(lambda: "Há 1 entrega(s) aguardando em outras lojas." in texto_do_main(), 30) and "Ver todas as lojas" in texto_do_main(), texto_do_main()[:300])

# --- 14. Todas as lojas e uma loja se mantem ------------------------------------------------------------------
entrar("dono")


def percorrer(valor, rotulo):
    passo("14. A escolha " + rotulo + " se mantem ao trocar de aba, paginar, ordenar, filtrar periodo e voltar")
    ir(CAIXA + "?loja=" + valor)
    for aba in ("Gavetas", "Contas", "A receber", "Transferências", "Movimentos"):
        clicar_aba(aba)
        na_url(valor, rotulo + ": aba " + aba)
    if valor == "todas":
        confere(rotulo + ": ha pagina 2 nos Movimentos", bool(js("(() => { const a = document.querySelector('main a[href*=\"pagina_mov=2\"]'); if (!a) return false; a.click(); return true; })()")))
        na_url(valor, rotulo + ": paginar mantem", mais="pagina_mov=2")
    ir(CAIXA + "?aba=movimentos&loja=" + valor)
    confere(rotulo + ": muda a ordem dos Movimentos", escolher_ordem())
    na_url(valor, rotulo + ": ordenar mantem", mais="ordem_mov=asc")
    ir(CAIXA + "?aba=transferencias&loja=" + valor)
    confere(rotulo + ": periodo das transferencias (Este mês)", clicar_link("Este mês"))
    na_url(valor, rotulo + ": o periodo das transferencias mantem", mais="de=")
    # Extrato: de uma conta que vale na loja escolhida.
    ir(CAIXA + "?aba=contas&loja=" + valor)
    confere(rotulo + ": abre o extrato", bool(esperar(lambda: js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => (x.getAttribute('href') || '').includes('lugar=conta')); if (!a) return false; a.click(); return true; })()"), 30)))
    na_url(valor, rotulo + ": o extrato leva a loja", "/emporio/caixa/extrato")
    confere(rotulo + ": periodo no extrato", clicar_link("Este mês"))
    na_url(valor, rotulo + ": o periodo do extrato mantem", "/emporio/caixa/extrato", "de=")
    confere(rotulo + ": filtro de conferencia", clicar_link("Não conferidas"), [a for a in (js("Array.from(document.querySelectorAll('main a')).map(a => a.innerText.trim())") or [])])
    na_url(valor, rotulo + ": o filtro de conferencia mantem", "/emporio/caixa/extrato", "carimbo=sem")
    confere(rotulo + ": Voltar ao Caixa", clicar_link("Voltar ao Caixa"))
    na_url(valor, rotulo + ": o botao Voltar ao Caixa mantem")
    ir(CAIXA + "?aba=contas&loja=" + valor)
    js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => (x.getAttribute('href') || '').includes('lugar=conta')); if (a) a.click(); })()")
    na_url(valor, rotulo + ": abre o extrato de novo", "/emporio/caixa/extrato")
    confere(rotulo + ": trilha Caixa do extrato", clicar_trilha())
    na_url(valor, rotulo + ": a trilha do extrato mantem")
    confere(rotulo + ": Conciliar", bool(esperar(lambda: clicar_link("Conciliar"), 30)))
    na_url(valor, rotulo + ": Conciliar leva a loja", "/emporio/caixa/conciliacao")
    confere(rotulo + ": situacao Casadas", clicar_link("Casadas"))
    na_url(valor, rotulo + ": a situacao mantem", "/emporio/caixa/conciliacao", "situacao=casada")
    confere(rotulo + ": periodo na conciliacao", clicar_link("Este mês"))
    na_url(valor, rotulo + ": o periodo da conciliacao mantem", "/emporio/caixa/conciliacao", "de=")
    confere(rotulo + ": Sem período", clicar_link("Sem período"))
    na_url(valor, rotulo + ": Sem periodo mantem", "/emporio/caixa/conciliacao")
    confere(rotulo + ": trilha Caixa da conciliacao", clicar_trilha())
    na_url(valor, rotulo + ": a trilha da conciliacao mantem")
    confere(rotulo + ": Entre empresas", bool(esperar(lambda: clicar_link("Entre empresas"), 30)))
    na_url(valor, rotulo + ": Entre empresas leva a loja", "/emporio/caixa/entre-empresas")
    confere(rotulo + ": periodo em Entre empresas", clicar_link("Este mês"))
    na_url(valor, rotulo + ": o periodo de Entre empresas mantem", "/emporio/caixa/entre-empresas", "de=")
    confere(rotulo + ": trilha Caixa de Entre empresas", clicar_trilha())
    na_url(valor, rotulo + ": a trilha de Entre empresas mantem")


def escolher_ordem():
    gatilho = "Array.from(document.querySelectorAll('main [role=combobox]')).find(b => b.innerText.includes('recentes'))"
    if not esperar(lambda: js("!!(" + gatilho + ")"), 20) or _abrir_select(gatilho) != "ABERTO":
        return False
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.includes('antigos'))")
    if not xy:
        return False
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


percorrer("todas", "Todas as lojas")
percorrer(L1, "CA Loja")
percorrer(L2, "CA Loja Dois")

# --- 15. Lojas desta conta -------------------------------------------------------------------------------------
passo("15. A conta marcada para uma loja some nas outras (Contas, disponibilidades e limites)")


def secao(titulo):
    return (js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === " + repr(titulo) + "); const s = h && (h.closest('section') || h.parentElement.parentElement); return s ? s.innerText : ''; })()") or "").replace(NBSP, " ")


for valor, rotulo, aparece in ((L1, "CA Loja", False), (L2, "CA Loja Dois", True), ("todas", "Todas as lojas", True)):
    ir(CAIXA + "?aba=contas&loja=" + valor)
    esperar(lambda: len(linhas_de_contas()) > 0, 30)
    confere(rotulo + ": a tabela de contas " + ("tem" if aparece else "não tem") + " CA So Dois",
            ("CA So Dois" in linhas_de_contas()) == aparece and "CA Banco" in linhas_de_contas(), linhas_de_contas())
    for titulo in ("Disponibilidades", "Limites bancários"):
        t = secao(titulo)
        confere(rotulo + ": " + titulo + " " + ("com" if aparece else "sem") + " CA So Dois", bool(t) and ("CA So Dois" in t) == aparece and "CA Banco" in t, t[:300])

passo("16. Trocar conta PIX de uma loja lista a conta que recebe PIX, mesmo marcada para outra loja")
ir(CAIXA + "?aba=gavetas&loja=" + L1)
confere("o cartao da CA Loja oferece a conta PIX", bool(esperar(lambda: clicar("Definir conta PIX") or clicar("Trocar conta PIX"), 30)) and esperar(painel_aberto, 15))
time.sleep(2)
abriu = _abrir_select(_gatilho_do_campo("Conta"))
ops = js("Array.from(document.querySelectorAll('[role=option]')).map(o => o.innerText.trim())") or []
confere("a lista tem CA So Dois (a lista nao e recortada por Lojas desta conta)", abriu == "ABERTO" and "CA So Dois" in ops, [abriu, ops])
if abriu == "ABERTO":
    sair_por_esc()
fechar_painel()

passo("17. Nova conta e editar: Lojas desta conta, com a troca de empresa")


def lojas_do_grupo():
    return js("(() => { const g = document.querySelector('[role=dialog] [role=group][aria-label=\"Lojas desta conta\"]'); if (!g) return null; return Array.from(g.querySelectorAll('input[type=checkbox]')).map(i => [i.closest('label').innerText.trim(), i.checked]); })()")


def so_estas():
    return bool(js("(() => { const g = document.querySelector('[role=dialog] [role=group][aria-label=\"Lojas desta conta\"]'); const l = g && Array.from(g.querySelectorAll('label')).find(x => x.innerText.trim() === 'Só estas'); if (!l) return false; l.querySelector('input').click(); return true; })()"))


ir(CAIXA + "?aba=contas&loja=todas")
confere("abre Nova conta", bool(esperar(lambda: clicar("Nova conta"), 30)) and esperar(painel_aberto, 15))
time.sleep(2)
confere("preenche o identificador", preencher("Identificador", "CA Nova So Um") not in ("SEM ROTULO", "SEM CAMPO"))
confere("escolhe a empresa A", escolher("Empresa", "CA Empresa A") is True)
confere("marca Só estas", so_estas())
time.sleep(0.8)
confere("as lojas da empresa A, sem a arquivada", lojas_do_grupo() == [["CA Loja", False], ["CA Loja Dois", False]], lojas_do_grupo())
enviar_painel()
recusa = esperar(lambda: "Marque pelo menos uma loja, ou escolha Todas as lojas." in painel_texto(), 20)
confere("Só estas sem marcar e recusado no campo", bool(recusa) and painel_aberto(), painel_texto()[:500])
confere("marca CA Loja Dois", marcar("CA Loja Dois") is True)
cdp("Emulation.setDeviceMetricsOverride", width=360, height=780, deviceScaleFactor=2, mobile=True)
time.sleep(1.2)
confere("360 px: o painel da conta sem rolagem horizontal", sem_rolagem_horizontal())
cdp("Emulation.clearDeviceMetricsOverride")
time.sleep(1)
enviar_painel()
confere("a conta e cadastrada", bool(_logo(lambda: "Conta cadastrada." in corpo(), 40)) and esperar(lambda: not painel_aberto(), 40), painel_texto()[-300:])
ir(CAIXA + "?aba=contas&loja=" + L1)
esperar(lambda: len(linhas_de_contas()) > 0, 30)
confere("na CA Loja a conta nova nao aparece", "CA Nova So Um" not in linhas_de_contas(), linhas_de_contas())
ir(CAIXA + "?aba=contas&loja=" + L2)
esperar(lambda: "CA Nova So Um" in linhas_de_contas(), 30)
confere("na CA Loja Dois aparece", "CA Nova So Um" in linhas_de_contas(), linhas_de_contas())
# A tabela "Saldo de cada lugar" tambem tem uma linha com o nome da conta: so a secao das contas serve.
EDITAR = "(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Contas bancárias'); const s = h && h.closest('section'); const r = s && Array.from(s.querySelectorAll('tbody tr')).find(x => x.innerText.split(/[\\t\\n]/)[0].trim() === 'CA Nova So Um'); const b = r && Array.from(r.querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); if (!b) return false; b.click(); return true; })()"


def abrir_editar():
    # Antes da hidratacao o clique se perde: repete ate o painel abrir.
    return painel_aberto() or (js(EDITAR) and bool(_logo(painel_aberto, 3)))


confere("abre Editar da conta nova", bool(esperar(abrir_editar, 40)), js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText)"))
time.sleep(2)
confere("editar abre com Só estas e a CA Loja Dois marcada", esperar(lambda: lojas_do_grupo() == [["CA Loja", False], ["CA Loja Dois", True]], 15), lojas_do_grupo())
confere("troca a empresa para B", escolher("Empresa", "CA Empresa B") is True)
time.sleep(0.8)
confere("empresa B: nenhuma loja da A segue na lista", not lojas_do_grupo(), lojas_do_grupo())
confere("volta a empresa A", escolher("Empresa", "CA Empresa A") is True)
time.sleep(0.8)
confere("de volta a A, a marcacao da loja escondida nao sobreviveu", lojas_do_grupo() == [["CA Loja", False], ["CA Loja Dois", False]], lojas_do_grupo())
fechar_painel()

# --- 18. Os atalhos levam a loja certa ------------------------------------------------------------------------
passo("18. Lancar nota sem caixa aberto na CA Loja Dois: Abrir o caixa vai para ela, e nao para a principal")
ir("/emporio/compras/notas/" + D["nota"])
confere("abre Lancar", bool(esperar(lambda: clicar("Lançar"), 40)) and esperar(painel_aberto, 20))
time.sleep(3)
confere("escolhe a CA Loja Dois", escolher("Loja", "CA Loja Dois") is True)
confere("pagamento À vista", escolher("Pagamento", "À vista") is True)
confere("sai da Gaveta da loja", escolher("De onde saiu o dinheiro", "Gaveta da loja") is True)
LINK_ABRIR = "Array.from(document.querySelectorAll('[role=dialog] a')).find(a => a.innerText.trim() === 'Abrir o caixa')"
href = esperar(lambda: js("(() => { const a = " + LINK_ABRIR + "; return a ? a.getAttribute('href') : ''; })()"), 30)
confere("o atalho Abrir o caixa aponta para a loja da operacao", bool(href) and "loja=" + L2 in href, href)
js("(() => { const a = " + LINK_ABRIR + "; if (a) a.click(); })()")
confere("e abre o Caixa na CA Loja Dois", esperar(lambda: caminho() == CAIXA and cartoes() == ["CA Loja Dois"], 40), [caminho() + busca(), cartoes()])

passo("19. Balcao na CA Loja Dois com o caixa fechado: o painel de abrir e o da loja escolhida")
ir("/emporio/vender")
confere("escolhe a CA Loja Dois no balcao", escolher("Loja", "CA Loja Dois") is True)
confere("o balcao oferece Abrir o caixa", bool(esperar(lambda: "Abrir o caixa" in texto_do_main(), 30)), texto_do_main()[:300])
confere("o painel abre o Caixa 1 com o troco da CA Loja Dois (R$ 75,00)", bool(esperar(lambda: clicar("Abrir o caixa"), 20)) and esperar(painel_aberto, 15) and bool(esperar(lambda: "75,00" in painel_texto(), 15)), painel_texto()[:300])
fechar_painel()

passo("20. Financeiro Hoje: o link das posicoes leva a escolha")
for parametro, esperado in (("", "todas"), ("?loja=" + L2, L2)):
    ir("/emporio/financeiro" + parametro)
    confere("Hoje " + (parametro or "em todas") + ": clica em Ver as posições e o extrato", bool(esperar(lambda: clicar_link("Ver as posições e o extrato"), 30)))
    na_url(esperado, "o Caixa abre com loja=" + ("todas" if esperado == "todas" else "Dois"))

passo("21. Avisos do Meu Dia e do Inicio sobre a segunda loja abrem o Caixa nela")
for tela_do_aviso, frase in (("/meu-dia", "aguardando o gerente na CA Loja Dois"), ("/emporio", "")):
    ir(tela_do_aviso)
    href = esperar(lambda: js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => (x.getAttribute('href') || '').includes('/emporio/caixa?aba=gavetas') && (x.getAttribute('href') || '').includes('loja=" + L2 + "')); if (!a) return ''; a.click(); return a.getAttribute('href'); })()"), 40)
    confere(tela_do_aviso + ": ha aviso com o link para a CA Loja Dois", bool(href), js("Array.from(document.querySelectorAll('main a')).map(a => a.getAttribute('href')).filter(h => h && h.includes('caixa'))"))
    confere(tela_do_aviso + ": o clique abre o Caixa na CA Loja Dois", esperar(lambda: caminho() == CAIXA and cartoes() == ["CA Loja Dois"], 40), [caminho() + busca(), cartoes()])

# --- 22. Principal arquivada ----------------------------------------------------------------------------------
passo("22. A loja principal arquivada deixa de valer")
_r = subprocess.run("npx tsx scripts/_cenario-emporio-caixa-abas.ts --principal-velha", shell=True, capture_output=True, text=True, timeout=180)
confere("a principal passa a ser a arquivada (por escrita direta)", _r.returncode == 0, (_r.stdout + _r.stderr)[-200:])
ir("/emporio/configuracoes")
confere("Configuracoes avisa que a principal esta arquivada e mostra Nenhuma", bool(esperar(lambda: ARQUIVADA in texto_do_main(), 30)) and bool(js("Array.from(document.querySelectorAll('main p')).some(p => p.innerText.trim() === 'Loja principal' && p.nextElementSibling.innerText.trim() === 'Nenhuma')")), texto_do_main()[:500])
r = api("PATCH", "/api/v1/emporio/settings", {"quote_validity_days": 9})
confere("salvar outra configuracao continua funcionando", r["status"] == 200, r)
abre_em("", "Todas as lojas", ["CA Loja", "CA Loja Dois"], "o Caixa volta a abrir em Todas as lojas")

# --- 23. A chave da loja no formulario ------------------------------------------------------------------------
passo("23. Lojas: Pedir confirmacao de quem recebe o dinheiro (editar, reabrir, nova loja, quem nao ve)")
CHAVE = "Pedir confirmação de quem recebe o dinheiro"
DICA_CHAVE = "Desligado, a sangria e o malote entram na hora com a gerência ou na conta. Ligado, ficam aguardando até alguém confirmar o valor recebido."


def abrir_edicao(loja):
    return bool(esperar(lambda: js("(() => { const r = Array.from(document.querySelectorAll('main tr')).find(x => x.innerText.split(/[\\t\\n]/)[0].trim() === " + repr(loja) + "); const b = r && Array.from(r.querySelectorAll('button')).find(x => x.innerText.trim() === 'Editar'); if (!b) return false; b.click(); return true; })()"), 30)) and bool(esperar(painel_aberto, 15))


def chave_marcada():
    return js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.trim() === " + repr(CHAVE) + "); return l ? l.querySelector('input').checked : null; })()")


ir("/emporio/estabelecimentos")
confere("abre Editar da CA Loja", abrir_edicao("CA Loja"))
confere("a caixa vem marcada (o cenario ligou), com a dica", chave_marcada() is True and DICA_CHAVE in painel_texto() and "Sangria e malote" in painel_texto(), [chave_marcada(), painel_texto()[-400:]])
cdp("Emulation.setDeviceMetricsOverride", width=360, height=780, deviceScaleFactor=2, mobile=True)
time.sleep(1.2)
js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.trim() === " + repr(CHAVE) + "); if (l) l.scrollIntoView({ block: 'center' }); })()")
time.sleep(0.5)
confere("360 px: o formulario da loja sem rolagem horizontal", sem_rolagem_horizontal())
cdp("Emulation.clearDeviceMetricsOverride")
time.sleep(1)
confere("desmarca", marcar(CHAVE, False) is False)
enviar_painel()
confere("salva e fecha", bool(esperar(lambda: not painel_aberto(), 60)), painel_texto()[-300:])
time.sleep(2)
confere("reabre", abrir_edicao("CA Loja"))
confere("reaberta, a caixa vem desmarcada", chave_marcada() is False, chave_marcada())
confere("marca de novo", marcar(CHAVE, True) is True)
enviar_painel()
confere("salva e fecha", bool(esperar(lambda: not painel_aberto(), 60)), painel_texto()[-300:])
time.sleep(2)
confere("reabre marcada", abrir_edicao("CA Loja") and chave_marcada() is True, chave_marcada())
fechar_painel()
confere("abre Nova loja", bool(clicar("Nova loja")) and bool(esperar(painel_aberto, 15)))
confere("loja nova: a caixa nasce desmarcada", chave_marcada() is False, chave_marcada())
fechar_painel()
# A loja do topo ficou na Dois (o Hoje do Financeiro acima): o filtro da URL vale por cima dela.
ir("/emporio/historico?establishment_id=" + L1)
confere("o Historico registra a chave da loja", bool(esperar(lambda: CHAVE + ":" in historico_inteiro(), 30)), historico_inteiro()[-600:])
entrar("fin")
ir("/emporio/estabelecimentos")
confere("Financeiro abre Editar da CA Loja", abrir_edicao("CA Loja"))
confere("Financeiro: o painel nao tem a caixa", chave_marcada() is None and CHAVE not in painel_texto(), painel_texto()[:300])
fechar_painel()

# --- 24. O aviso da aba Movimentos (Q697): conta que vale para a loja e nao e so dela ----------------------------
AVISO = "Os movimentos das contas que valem para mais de uma loja aparecem em Todas as lojas."
VER_TODAS = "Ver em Todas as lojas"


def movimentos_em(valor):
    ir(CAIXA + "?aba=movimentos&loja=" + valor)
    return bool(esperar(lambda: "Movimentos" in titulos() and aba_atual() == "Movimentos", 40))


def tem_link_ver_todas():
    return bool(js("Array.from(document.querySelectorAll('main a')).some(a => a.innerText.trim() === " + repr(VER_TODAS) + ")"))


entrar("dono")
passo("24. Dono: na loja, Movimentos avisa das contas de mais de uma loja, e o link leva a Todas as lojas")
for valor, rotulo in ((L1, "CA Loja"), (L2, "CA Loja Dois")):
    confere(rotulo + ": abre Movimentos", movimentos_em(valor))
    confere(rotulo + ": aviso e link Ver em Todas as lojas", bool(esperar(lambda: AVISO in texto_do_main() and tem_link_ver_todas(), 20)), texto_do_main()[:400])
movimentos_em(L1)
confere("na loja, os movimentos da conta de todas as lojas nao aparecem", "CA mov" not in texto_do_main(), texto_do_main()[-300:])
confere("clica em Ver em Todas as lojas", bool(esperar(lambda: clicar_link(VER_TODAS), 20)))
na_url("todas", "o link leva a loja=todas", mais="aba=movimentos")
confere("la a aba continua Movimentos", aba_atual() == "Movimentos", aba_atual())
confere("la os movimentos da conta aparecem", bool(esperar(lambda: "CA mov" in texto_do_main(), 30)), texto_do_main()[-300:])
confere("la o aviso some", AVISO not in texto_do_main() and not tem_link_ver_todas(), texto_do_main()[:400])

passo("25. Quem so ve o proprio turno nao ve o aviso")
entrar("vendedor")
confere("Vendedor: abre Movimentos da CA Loja", movimentos_em(L1))
confere("Vendedor: sem o aviso", AVISO not in texto_do_main() and not tem_link_ver_todas(), texto_do_main()[:400])

passo("26. Loja cujas contas sao so dela: sem aviso")
_r = subprocess.run("npx tsx scripts/_cenario-emporio-caixa-abas.ts --contas-de-uma-loja", shell=True, capture_output=True, text=True, timeout=180)
confere("as contas de todas as lojas passam a ser so da CA Loja (por escrita direta)", _r.returncode == 0, (_r.stdout + _r.stderr)[-200:])
entrar("dono")
for valor, rotulo in ((L1, "CA Loja"), (L2, "CA Loja Dois")):
    confere(rotulo + " (contas so dela): abre Movimentos", movimentos_em(valor))
    confere(rotulo + " (contas so dela): sem o aviso", AVISO not in texto_do_main() and not tem_link_ver_todas(), texto_do_main()[:400])

fim()
