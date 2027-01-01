# Validacao viva dos centros de custo do Meu Emporio (Documento Mestre, Entrega 1;
# docs/superpowers/specs/2026-11-30-emporio-financeiro-mestre-design.md 6.1 e 6.2): a arvore em
# /emporio/centros-de-custo, o subcentro novo, a ordem entre irmaos por teclado e salva no servidor, a recusa de
# ciclo, a conta avulsa que exige subcentro e aparece no detalhe dele, a reclassificacao de "A classificar" e o
# menu que o Vendedor nao ve.
#
# O cenario monta, debaixo de Despesas: "CC Grupo" com "CC Filho A" (que tem o neto "CC Neto"), "CC Filho B" e
# "CC Filho C", e a conta "CC Despesa Solta" em "A classificar". O roteiro cria "CC Novo" e a "CC Conta Nova".
#
# cenario: scripts/_cenario-emporio-centros-de-custo.ts
# sessao: dono owner@example.com
# sessao: vend cc-vendedor@teste.local
import re

NBSP = chr(160)
PAI = "CC Grupo"
CAMINHO_ARVORE = "/emporio/centros-de-custo"


def norm(s):
    return (s or "").replace(NBSP, " ")


def tem(texto, n=80000):
    pagina = norm(js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ")") or "")
    return texto.lower() in pagina.lower()


def hidratada():
    """A arvore ja ligou os eventos: antes disso o clique cai num botao morto (cofre, 12o atrito)."""
    return js("document.readyState === 'complete' && (() => { const b = document.querySelector('[data-centro-nome]'); return !!b && Object.keys(b).some(k => k.startsWith('__reactProps')); })()")


def abrir_arvore():
    caminho = ir(CAMINHO_ARVORE)
    esperar(hidratada, 90)
    time.sleep(1)
    return caminho


def expandir_tudo():
    clicar("Expandir tudo")
    time.sleep(1.5)


def nomes_dos_filhos():
    """Os filhos de CC Grupo, na ordem em que a arvore os mostra (o neto fica de fora de proposito)."""
    r = js("Array.from(document.querySelectorAll('[data-centro-nome]')).map(b => b.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []
    achados = []
    for t in r:
        m = re.search(r"CC (Filho [ABC]|Novo)$", t)
        if m:
            achados.append(m.group(1))
    return achados


def selecionar(nome):
    """Toca na linha cujo texto termina com `nome` e devolve True se ela ficou selecionada (aria-pressed)."""
    ok = js("(() => { const b = Array.from(document.querySelectorAll('[data-centro-nome]')).find(x => x.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim().endsWith(" + repr(nome) + ")); if (!b) return false; if (b.getAttribute('aria-pressed') !== 'true') b.click(); return true; })()")
    if not ok:
        return "SEM LINHA"
    time.sleep(1)
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('[data-centro-nome]')).find(x => x.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim().endsWith(" + repr(nome) + ")); return !!b && b.getAttribute('aria-pressed') === 'true'; })()"))


def tecla_alt(seta):
    """Alt + seta no item focado, por evento de teclado de verdade (CDP)."""
    codigo = {"ArrowUp": 38, "ArrowDown": 40}[seta]
    cdp("Input.dispatchKeyEvent", type="rawKeyDown", modifiers=1, key=seta, code=seta, windowsVirtualKeyCode=codigo)
    cdp("Input.dispatchKeyEvent", type="keyUp", modifiers=1, key=seta, code=seta, windowsVirtualKeyCode=codigo)
    time.sleep(1)


def foco_na_linha(nome):
    return js("(() => { const b = Array.from(document.querySelectorAll('[data-centro-nome]')).find(x => x.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim().endsWith(" + repr(nome) + ")); if (!b) return false; b.focus(); return document.activeElement === b; })()")


def id_do_centro(nome):
    lista = (api("GET", "/api/v1/emporio/cost-centers") or {}).get("body", {}).get("data", []) or []
    return next((c["id"] for c in lista if c.get("name") == nome), None)


def abrir_seletor_de_subcentro():
    """Abre a lista do SeletorDeCentro do painel aberto (o botao e o controle do campo 'Subcentro')."""
    ok = js("(() => { const raiz = document.querySelector('[role=dialog]'); const l = raiz && Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Subcentro'); const b = l && document.getElementById(l.htmlFor); if (!b || b.disabled) return false; if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()")
    return bool(ok)


def escolher_subcentro(nome):
    """Abre o seletor, pesquisa pelo nome e toca na opcao. A lista le a arvore da API ao montar: espera o botao liberar."""
    if not esperar(abrir_seletor_de_subcentro, 40):
        return "SEM SELETOR"
    if not esperar(lambda: js("!!document.querySelector('[role=dialog] input[type=search]')"), 10):
        return "LISTA NAO ABRIU"
    js("(() => { const el = document.querySelector('[role=dialog] input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(nome) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)
    linha = "Array.from(document.querySelectorAll('[role=dialog] [role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().includes(" + repr(nome) + "))"
    if not esperar(lambda: js("!!(" + linha + ")"), 10):
        return "SEM OPCAO"
    js("(" + linha + ").click()")
    time.sleep(0.8)
    return True


def fechar_painel_com_escape():
    js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
    time.sleep(1)


def linha_da_conta(texto):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(texto) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim() : null; })()")


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- 1. A arvore ---------------------------------------------------------------------------------
passo("1. Dono: a arvore dos centros de custo abre, e o menu do Financeiro leva a ela")
entrar("dono")
ir("/emporio")
abrir_subgrupos()
confere("o menu do Dono tem 'Centros de custo'", "/emporio/centros-de-custo" in menu(), [h for h in menu() if "centros" in (h or "")])
caminho = abrir_arvore()
confere("a arvore abriu em " + CAMINHO_ARVORE, caminho == CAMINHO_ARVORE, caminho)
confere("o titulo da tela e 'Centros de custo'", "centros de custo" in titulo_da_tela().lower(), titulo_da_tela())
expandir_tudo()
print("   filhos de " + PAI + ":", nomes_dos_filhos())
confere("com tudo aberto, CC Grupo mostra os filhos A, B e C nessa ordem", nomes_dos_filhos() == ["Filho A", "Filho B", "Filho C"], nomes_dos_filhos())

# --- 2. Subcentro novo -----------------------------------------------------------------------------
passo("2. Novo subcentro dentro de CC Grupo")
confere("seleciona a linha CC Grupo", selecionar(PAI) is True)
confere("abre 'Novo subcentro'", clicar("Novo subcentro"))
esperar(painel_aberto, 20)
time.sleep(1)
confere("o painel mostra onde o subcentro fica ('Fica dentro de' = caminho do pai)", "Fica dentro de" in (js("document.querySelector('[role=dialog]').innerText") or ""), texto_principal(200))
enviar_painel()
time.sleep(1.5)
confere("sem nome, o painel recusa embaixo do campo (nao no rodape)", "nome" in erro_do_campo("Nome").lower(), erro_do_campo("Nome"))
preencher("Nome", "CC Novo")
enviar_painel()
esperar(lambda: not painel_aberto(), 40)
confere("o painel fechou depois de criar", not painel_aberto())
expandir_tudo()
esperar(lambda: "Novo" in nomes_dos_filhos(), 40)
print("   filhos de " + PAI + ":", nomes_dos_filhos())
confere("CC Novo nasceu no fim da lista de CC Grupo", nomes_dos_filhos() == ["Filho A", "Filho B", "Filho C", "Novo"], nomes_dos_filhos())
id_novo = id_do_centro("CC Novo")
confere("a API tambem ve o CC Novo", bool(id_novo), id_novo)

# --- 2b. C34: a pesquisa guardada na aba leva o id do usuario -----------------------------------------
passo("2b. C34: depois de pesquisar, a chave gravada no sessionStorage termina com o id do usuario")
uid = (((api("GET", "/api/auth/session") or {}).get("body") or {}).get("user") or {}).get("id")
confere("achou o id do usuario da sessao", bool(uid), uid)
preencher("Pesquisar", "CC Neto")
time.sleep(1.5)
chaves = js("Object.keys(sessionStorage).filter(k => k.indexOf('emporio-centros-de-custo:') === 0).map(k => [k, sessionStorage.getItem(k)])") or []
print("   chaves gravadas:", chaves)
com_a_pesquisa = [k for k, v in chaves if "CC Neto" in (v or "")]
confere("a pesquisa 'CC Neto' foi gravada no sessionStorage", len(com_a_pesquisa) >= 1, chaves)
confere("a chave que guarda a pesquisa termina com o id do usuario", bool(uid) and len(com_a_pesquisa) == 1 and com_a_pesquisa[0].endswith(":" + str(uid)), com_a_pesquisa)
confere("e as duas chaves (abertos e pesquisa) levam o id", bool(uid) and len([k for k, v in chaves if k.endswith(":" + str(uid))]) == 2, [k for k, v in chaves])
preencher("Pesquisar", "")
time.sleep(1)

# --- 3. Ordem por teclado, salva, recarrega ----------------------------------------------------------
passo("3. Alt + seta muda a ordem entre irmaos; salvar grava no servidor; recarregar mantem")
abrir_arvore()
expandir_tudo()
confere("depois de recarregar, a ordem de partida e A, B, C, Novo", nomes_dos_filhos() == ["Filho A", "Filho B", "Filho C", "Novo"], nomes_dos_filhos())
confere("seleciona a linha CC Novo", selecionar("CC Novo") is True)
confere("o foco esta na linha CC Novo", foco_na_linha("CC Novo") is True)
tecla_alt("ArrowUp")
print("   depois do Alt + seta acima:", nomes_dos_filhos())
confere("Alt + seta acima levou o CC Novo uma posicao acima (A, B, Novo, C)", nomes_dos_filhos() == ["Filho A", "Filho B", "Novo", "Filho C"], nomes_dos_filhos())
confere("a tela avisa que a ordem ainda nao foi salva", tem("ainda não foi salva"), texto_principal(300))

# C35: com a ordem pendente num grupo, mexer em outro (CC Padrao, filho da raiz) abre o aviso; Desfazer e Refazer o apagam.
def aviso_de_troca():
    return tem("Há uma ordem não salva em outro grupo")


def mexer_em_outro_grupo():
    foco_na_linha("CC Padrao")
    tecla_alt("ArrowUp")


mexer_em_outro_grupo()
confere("C35: mover no outro grupo com ordem pendente mostra o aviso de troca de grupo", aviso_de_troca(), texto_principal(400))
clicar("Desfazer")
time.sleep(1)
confere("C35: o Desfazer desfez a ordem pendente (A, B, C, Novo)", nomes_dos_filhos() == ["Filho A", "Filho B", "Filho C", "Novo"], nomes_dos_filhos())
confere("C35: depois do Desfazer o aviso de troca de grupo some", not aviso_de_troca(), texto_principal(400))
clicar("Refazer")
time.sleep(1)
foco_na_linha("CC Novo")
tecla_alt("ArrowUp")
clicar("Desfazer")
time.sleep(1)
mexer_em_outro_grupo()
confere("C35: com um passo a refazer, o aviso de troca de grupo aparece de novo", aviso_de_troca(), texto_principal(400))
clicar("Refazer")
time.sleep(1)
confere("C35: o Refazer refez o passo (A, Novo, B, C)", nomes_dos_filhos() == ["Filho A", "Novo", "Filho B", "Filho C"], nomes_dos_filhos())
confere("C35: depois do Refazer o aviso de troca de grupo some", not aviso_de_troca(), texto_principal(400))
clicar("Desfazer")
time.sleep(1)
confere("de volta a ordem pendente que sera salva (A, B, Novo, C)", nomes_dos_filhos() == ["Filho A", "Filho B", "Novo", "Filho C"], nomes_dos_filhos())

# C36: observa a lista desde o clique em Salvar ordem. Deixa o aviso de troca aberto: o "Salvar ordem" da barra tem de fecha-lo.
mexer_em_outro_grupo()
js("(() => { const nomes = () => Array.from(document.querySelectorAll('[data-centro-nome]')).map(b => (b.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim().match(/CC (Filho [ABC]|Novo)$/) || [])[1]).filter(Boolean); window.__amostras = []; const ler = () => { const bs = Array.from(document.querySelectorAll('button')); const d = bs.find(x => x.innerText.trim() === 'Descartar ordem'); window.__amostras.push({ ordem: nomes().join(','), salvando: bs.some(x => x.innerText.trim() === 'Salvando...'), descartar: d ? (d.disabled ? 'travado' : 'clicavel') : 'ausente' }); }; window.__obs = new MutationObserver(ler); window.__obs.observe(document.querySelector('main'), { subtree: true, childList: true, characterData: true, attributes: true }); })()")
confere("antes de salvar: mover no outro grupo com ordem pendente mostra o aviso de troca de grupo", aviso_de_troca(), texto_principal(400))
# O "Salvar ordem" DE CIMA (o da barra), nunca o de dentro do aviso: e por ele que o aviso ficava para tras.
confere("clica em 'Salvar ordem' da barra, fora do aviso", js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim() === 'Salvar ordem' && !x.closest('[role=alert]')); if (!b || b.disabled) return false; b.click(); return true; })()") is True)
# A primeira gravacao compila a rota da ordem no next dev (passou de 40 s): espera ate 150 s.
# "Arraste um item" sozinho nao basta: ele volta antes de o dado novo chegar. Espera tambem o "Salvando..." sumir.
time.sleep(1)
salvou = esperar(lambda: tem("Arraste um item") and not js("Array.from(document.querySelectorAll('button')).some(x => x.innerText.trim() === 'Salvando...')"), 150)
time.sleep(6)
amostras = js("(() => { if (window.__obs) window.__obs.disconnect(); return window.__amostras || []; })()") or []
ordens = []
for a in amostras:
    if not ordens or ordens[-1] != a["ordem"]:
        ordens.append(a["ordem"])
print("   C36, ordens vistas na lista desde o clique:", ordens)
print("   C36, 'Descartar ordem' durante o 'Salvando...':", sorted(set(a["descartar"] for a in amostras if a["salvando"])))
confere("depois de salvar pelo botao da barra, o aviso de troca de grupo some", not aviso_de_troca(), texto_principal(500))
confere("e nao sobra o botao 'Descartar ordem'", js("Array.from(document.querySelectorAll('button')).some(x => x.innerText.trim() === 'Descartar ordem')") is False, texto_principal(500))
confere("C36: o observador viu a gravacao em andamento (ha amostras com 'Salvando...')", any(a["salvando"] for a in amostras), len(amostras))
confere("C36: depois de 'Salvar ordem' a lista nunca volta a ordem antiga (A, B, C, Novo)", bool(amostras) and all(a["ordem"] == "Filho A,Filho B,Novo,Filho C" for a in amostras), ordens)
# Nao testa a ausencia de "ainda nao foi salva": o <p role=status> sr-only guarda o ultimo anuncio no innerText.
desligado = js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim() === 'Salvar ordem'); return !!b && b.disabled; })()")
confere("depois de salvar a tela volta ao texto de ordem em dia e o 'Salvar ordem' desliga", bool(salvou) and bool(desligado), [salvou, desligado])
time.sleep(2)
abrir_arvore()
expandir_tudo()
print("   depois de recarregar a pagina:", nomes_dos_filhos())
confere("recarregando a pagina, a ordem salva persiste (A, B, Novo, C)", nomes_dos_filhos() == ["Filho A", "Filho B", "Novo", "Filho C"], nomes_dos_filhos())

# --- 4. Ciclo --------------------------------------------------------------------------------------------
passo("4. Mover um centro para dentro de um descendente dele e recusado")
confere("seleciona CC Filho A (que tem o neto CC Neto)", selecionar("CC Filho A") is True)
confere("abre 'Mover'", clicar("Mover"))
esperar(painel_aberto, 20)
time.sleep(1)
opcoes = buscar_na_escolha("Novo lugar", "")
print("   destinos oferecidos no Mover do CC Filho A:", opcoes)
confere("o seletor do Mover oferece destinos (a lista abriu)", isinstance(opcoes, list) and len(opcoes) > 0, opcoes)
# Sem termo a lista para nas 50: a ausencia so se prova buscando.
opcoes = buscar_na_escolha("Novo lugar", "CC Neto")
confere("o seletor NAO oferece o CC Neto (descendente)", isinstance(opcoes, list) and not any(o.endswith("CC Neto") for o in opcoes), opcoes)
opcoes = buscar_na_escolha("Novo lugar", "CC Filho A")
confere("o seletor NAO oferece o proprio CC Filho A", isinstance(opcoes, list) and not any(o.endswith("CC Filho A") for o in opcoes), opcoes)
fechar_painel_com_escape()
fechar_painel_com_escape()
id_neto = id_do_centro("CC Neto")
id_filho_a = id_do_centro("CC Filho A")
confere("achou CC Neto e CC Filho A pela API", bool(id_neto) and bool(id_filho_a), [id_neto, id_filho_a])
r = api("POST", "/api/v1/emporio/cost-centers/" + str(id_filho_a) + "/move", {"parent_id": id_neto})
print("   POST move do CC Filho A para dentro do CC Neto:", r)
confere("o servidor recusa com 409 e CYCLE", r["status"] == 409 and ((r.get("body") or {}).get("error") or {}).get("code") == "CYCLE", r)
abrir_arvore()
expandir_tudo()
confere("e a arvore nao mudou (CC Filho A segue no CC Grupo)", nomes_dos_filhos() == ["Filho A", "Filho B", "Novo", "Filho C"], nomes_dos_filhos())

# --- 5. Conta avulsa no subcentro novo ----------------------------------------------------------------
passo("5. Conta avulsa exige subcentro e, lancada no CC Novo, aparece no detalhe dele")
# Longa de proposito: e o titulo da linha no detalhe do subcentro (C37) e e olhada tambem em 390 px.
DESCRICAO = "CC Conta Nova: conserto do telhado do galpao dos fundos, com troca de calhas e rufos antes da temporada de chuva"
ir("/emporio/financeiro/pagar")
confere("abre 'Adicionar conta'", clicar("Adicionar conta"))
esperar(painel_aberto, 20)
time.sleep(1)
confere("escolhe a loja Loja Centro", escolher("Loja", "Loja Centro") is True)
preencher("Descrição", DESCRICAO)
preencher("Valor", "55")
enviar_painel()
time.sleep(2)
print("   recusa do Subcentro sem escolha:", erro_do_campo("Subcentro"))
confere("sem subcentro o painel recusa no campo 'Subcentro'", "subcentro" in erro_do_campo("Subcentro").lower(), erro_do_campo("Subcentro"))
confere("escolhe o subcentro CC Novo", escolher_subcentro("CC Novo") is True)
# Onda 2 (C160): a conta avulsa exige o destinatario; aqui, um nome livre.
confere("escolhe o Destinatario Outros", escolher("Destinatário", "Outros") is True)
preencher("Nome de Outros", "CC Prestador")
enviar_painel()
esperar(lambda: not painel_aberto(), 40)
confere("o painel fechou depois de criar a conta", not painel_aberto())
r = js("window.location.pathname")
ir("/emporio/centros-de-custo/" + str(id_novo))
esperar(lambda: tem("R$ 55,00"), 40)
print("   detalhe do CC Novo:", texto_principal(300))
confere("o detalhe do CC Novo lista uma 'Conta avulsa' de R$ 55,00 (a que acabou de ser lancada)", tem("Conta avulsa") and tem("R$ 55,00"), texto_principal(300))
confere("e e uma linha so", js("document.querySelectorAll('main tbody tr').length") == 1, js("document.querySelectorAll('main tbody tr').length"))
titulo = (js("(document.querySelector('main tbody tr a') || { innerText: '' }).innerText") or "").strip()
pequena = (js("(() => { const a = document.querySelector('main tbody tr a'); const s = a && a.parentElement.querySelector('span.block'); return s ? s.innerText : ''; })()") or "").strip()
print("   C37, titulo da linha:", titulo, "| linha pequena:", pequena)
confere("C37: o titulo da linha da conta avulsa e a descricao digitada", titulo == DESCRICAO, titulo)
confere("C37: a categoria desce para a linha pequena ('Conta avulsa, Despesa...')", pequena.startswith("Conta avulsa, Despesa"), pequena)
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=1, mobile=True)
time.sleep(2)
larguras = js("[document.documentElement.scrollWidth, window.innerWidth]")
caixa = js("(() => { const t = document.querySelector('main table'); if (!t) return null; let p = t.parentElement; return [t.scrollWidth, p.clientWidth, getComputedStyle(p).overflowX]; })()")
print("   C37, em 390 px: pagina", larguras, "| tabela, caixa e overflow", caixa)
confere("C37: em 390 px a descricao longa nao faz a pagina rolar de lado", bool(larguras) and larguras[0] <= larguras[1], larguras)
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
time.sleep(1)

# --- 6. Reclassificar -------------------------------------------------------------------------------------
passo("6. Reclassificar uma despesa de 'A classificar' para uma folha")
# Pela busca: sem filtro a lista para nas 200 primeiras por vencimento, e esta vence em 15 dias.
ir("/emporio/financeiro/pagar?quem=Fornecedor%20de%20teste")
esperar(lambda: linha_da_conta("CC Despesa Solta") is not None, 40)
antes = linha_da_conta("CC Despesa Solta")
print("   linha antes:", antes)
confere("a conta 'CC Despesa Solta' aparece com o subcentro 'A classificar'", bool(antes) and "A classificar" in antes, antes)
abriu = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('CC Despesa Solta')); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === 'Reclassificar'); if (!b) return false; b.click(); return true; })()")
confere("clica em 'Reclassificar' na linha dela", bool(abriu))
esperar(painel_aberto, 20)
time.sleep(1)
confere("escolhe o subcentro CC Filho B", escolher_subcentro("CC Filho B") is True)
enviar_painel()
esperar(lambda: not painel_aberto(), 40)
esperar(lambda: "CC Filho B" in (linha_da_conta("CC Despesa Solta") or ""), 40)
depois = linha_da_conta("CC Despesa Solta")
print("   linha depois:", depois)
confere("a linha passou a mostrar 'CC Filho B' e saiu de 'A classificar'", bool(depois) and "CC Filho B" in depois and "A classificar" not in depois, depois)
id_b = id_do_centro("CC Filho B")
ir("/emporio/centros-de-custo/" + str(id_b))
esperar(lambda: tem("R$ 77,00"), 40)
confere("e o detalhe do CC Filho B lista a 'Conta avulsa' de R$ 77,00 (a reclassificada)", tem("Conta avulsa") and tem("R$ 77,00"), texto_principal(300))

# --- 7. Vendedor ------------------------------------------------------------------------------------------------
passo("7. Vendedor: o menu nao tem 'Centros de custo'")
entrar("vend")
ir("/emporio")
abrir_subgrupos()
links = menu()
print("   itens do menu do Vendedor:", [h for h in links if h and "emporio" in h][:20])
confere("o menu do Vendedor foi desenhado (tem Vender)", any(h and "/emporio/vender" in h for h in links), links[:10])
confere("o menu do Vendedor NAO tem 'Centros de custo'", "/emporio/centros-de-custo" not in links, links)

cdp("Emulation.clearDeviceMetricsOverride")
