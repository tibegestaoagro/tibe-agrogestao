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
#
# Valores do cenario: ver o cabecalho de scripts/_cenario-emporio-caixa-abas.ts.
#
# cenario: scripts/_cenario-emporio-caixa-abas.ts
# sessao: dono ca-dono@teste.local
# sessao: gestor ca-gestor@teste.local
# sessao: vendedor ca-vendedor@teste.local
# sessao: fin ca-fin@teste.local
NBSP = chr(160)
CAIXA = "/emporio/caixa"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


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
confere("o Gestor, ao clicar em Contas, fica em Contas (aba=contas na URL)", "aba=contas" in busca() and aba_atual() == "Contas", busca())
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
confere("sem titulo de conta nem de saldo de conta", titulos() == ["Caixas de cada loja"] and "CA Banco" not in texto_do_main(), titulos())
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
id_da_conta = js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => (x.getAttribute('href') || '').includes('/emporio/caixa/conciliacao?conta=')); return a ? a.getAttribute('href').split('conta=')[1] : ''; })()") or ""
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

fim()
