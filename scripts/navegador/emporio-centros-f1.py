# Validacao viva da frente F1 dos centros de custo (docs/superpowers/plans/2026-12-21-emporio-centros-de-custo-f1.md,
# tarefa T7; spec 2026-12-21-emporio-ajustes-21-12, itens C-1 e C-2): o "Novo centro" do topo, a finalidade dos nos de
# sistema na arvore, o "Nome original" de um no renomeado, o motivo de nao haver "Novo subcentro" num no de sistema,
# o aviso e o "Voltar ao nome original" do painel de editar, e o CICLO DA LAIZA inteiro: criar um grupo, mover um no
# de sistema com lancamento para dentro dele e ver o lancamento seguir no no.
#
# Desde 21/12/2026 o nome de no de sistema nao se troca (SYSTEM_NAME_LOCKED). O no renomeado e o estado ANTIGO,
# de antes da trava, e nasce no cenario direto no banco (--no-renomeado: "Despesas financeiras F1" em a_classificar).
# O roteiro confere a recusa da API, o campo Nome travado, o "Voltar ao nome original", e depois o ciclo da Laiza
# com o no ja com o nome de fabrica. O cenario devolve qualquer no de sistema a raiz e ao nome de fabrica antes de
# limpar, e o roteiro termina com o no de volta (passo 9).
#
# Com FOTOS_F1=<pasta> no ambiente, o roteiro tambem salva fotos (computador e largura de celular).
#
# cenario: scripts/_cenario-emporio-centros-de-custo.ts --no-renomeado
# sessao: dono owner@example.com
import base64
import os

NBSP = chr(160)
CAMINHO_ARVORE = "/emporio/centros-de-custo"
NOME_TESTE = "Despesas financeiras F1"
FOTOS = os.environ.get("FOTOS_F1")


def norm(s):
    return (s or "").replace(NBSP, " ")


def tem(texto, n=80000):
    pagina = norm(js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ")") or "")
    return texto.lower() in pagina.lower()


def hidratada():
    return js("document.readyState === 'complete' && (() => { const b = document.querySelector('[data-centro-nome]'); return !!b && Object.keys(b).some(k => k.startsWith('__reactProps')); })()")


def abrir_arvore():
    caminho = ir(CAMINHO_ARVORE)
    esperar(hidratada, 90)
    time.sleep(1)
    clicar("Expandir tudo")
    time.sleep(1.5)
    return caminho


def lista_de_centros():
    return (api("GET", "/api/v1/emporio/cost-centers") or {}).get("body", {}).get("data", []) or []


def centro_por_nome(nome):
    return next((c for c in lista_de_centros() if c.get("name") == nome), None)


def no_de_sistema(chave):
    return next((c for c in lista_de_centros() if c.get("system_key") == chave), None)


def raiz_de(tipo):
    return next((c for c in lista_de_centros() if c.get("parent_id") is None and c.get("system_key") is None and c.get("type") == tipo), None)


def seletor_do_no(id_):
    return "document.querySelector(" + repr('[data-centro-nome="' + str(id_) + '"]') + ")"


def selecionar_id(id_):
    ok = js("(() => { const b = " + seletor_do_no(id_) + "; if (!b) return false; if (b.getAttribute('aria-pressed') !== 'true') b.click(); return true; })()")
    if not ok:
        return "SEM LINHA"
    time.sleep(1)
    return bool(js("(() => { const b = " + seletor_do_no(id_) + "; return !!b && b.getAttribute('aria-pressed') === 'true'; })()"))


def texto_da_linha(id_):
    return norm(js("(() => { const b = " + seletor_do_no(id_) + "; const li = b && b.closest('li'); return li ? li.innerText.replace(/\\s+/g, ' ').trim() : null; })()") or "")


def botao_na_linha(id_, rotulo):
    return bool(js("(() => { const b = " + seletor_do_no(id_) + "; const li = b && b.closest('li'); return !!li && Array.from(li.querySelectorAll('button')).some(x => x.innerText.trim() === " + repr(rotulo) + "); })()"))


def existe_linha(nome):
    return bool(js("Array.from(document.querySelectorAll('[data-centro-nome]')).some(b => b.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim().endsWith(" + repr(nome) + "))"))


def fechar_com_escape():
    js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
    time.sleep(1)


def abrir_novo_centro():
    ok = clicar("Novo centro")
    esperar(painel_aberto, 20)
    time.sleep(1)
    return ok


def listar_onde_fica(termo):
    """O que 'Onde fica' oferece para `termo`. Sem termo a lista para nas 50: a ausencia so se prova buscando."""
    r = buscar_na_escolha("Onde fica", termo)
    return [norm(o) for o in r] if isinstance(r, list) else r


def campo_travado(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? el.disabled : null; })()")


def valor_do_campo(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? el.value : null; })()")


def texto_do_painel():
    return norm(js("(document.querySelector('[role=dialog]') || { innerText: '' }).innerText.replace(/\\s+/g, ' ')") or "")


def clicar_comecando_com(prefixo):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('[role=dialog] button')).find(x => x.innerText.trim().startsWith(" + repr(prefixo) + ")); if (!b) return false; b.click(); return true; })()"))


def renomear_pela_api(id_, nome):
    return api("PATCH", "/api/v1/emporio/cost-centers/" + str(id_), {"name": nome})


def foto(nome):
    if not FOTOS:
        return
    os.makedirs(FOTOS, exist_ok=True)
    r = cdp("Page.captureScreenshot", format="png", captureBeyondViewport=False)
    with open(os.path.join(FOTOS, nome + ".png"), "wb") as f:
        f.write(base64.b64decode(r["data"]))
    print("   foto salva: " + nome)


def rolar_ate(id_):
    js("(() => { const b = " + seletor_do_no(id_) + "; if (b) b.closest('li').scrollIntoView({ block: 'center' }); })()")
    time.sleep(1)


def foto_nos_dois_tamanhos(nome, id_=None):
    if id_:
        rolar_ate(id_)
    foto(nome + "-computador")
    if not FOTOS:
        return
    cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
    time.sleep(1.5)
    if id_:
        rolar_ate(id_)
    foto(nome + "-celular")
    cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
    time.sleep(1)


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("dono")

# --- 1. Novo centro no topo -----------------------------------------------------------------------
passo("1. Dono abre a arvore: Novo centro esta no topo, e sem nome a recusa vem embaixo do campo Nome")
abrir_arvore()
no_topo = js("(() => { const nc = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === 'Novo centro'); const ex = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === 'Expandir tudo'); const l = document.querySelector('[data-centro-nome]'); if (!nc || !ex || !l) return null; const a = nc.getBoundingClientRect(), b = ex.getBoundingClientRect(), c = l.getBoundingClientRect(); return { dentroDaBarra: nc.parentElement === ex.parentElement, mesmaFaixa: Math.abs(a.top - b.top) < 40, acimaDaArvore: a.bottom <= c.top }; })()")
confere("o botao 'Novo centro' esta no topo, na faixa do 'Expandir tudo' e acima da primeira linha", bool(no_topo) and no_topo["dentroDaBarra"] and no_topo["mesmaFaixa"] and no_topo["acimaDaArvore"], no_topo)
confere("abre o painel 'Novo centro'", abrir_novo_centro() and painel_aberto())
confere("o painel traz a descricao do plano", "O código é gerado pelo sistema e não muda" in texto_do_painel(), texto_do_painel()[:200])
enviar_painel()
time.sleep(1.5)
confere("sem nome, a recusa aparece embaixo do campo Nome", "nome" in erro_do_campo("Nome").lower(), erro_do_campo("Nome"))
confere("e o rodape do painel nao repete a recusa", "Dê um nome ao centro" not in texto_do_painel().replace(erro_do_campo("Nome"), "", 1), texto_do_painel()[:300])

# --- 2. Criar na raiz ------------------------------------------------------------------------------
passo("2. Criar pelo botao do topo, na raiz de despesas")
confere("Tipo Despesa e Onde fica 'Despesas' sao o padrao", "Despesa" in texto_do_painel(), texto_do_painel()[:200])
preencher("Nome", "CC F1 Grupo")
enviar_painel()
esperar(lambda: not painel_aberto(), 40)
confere("o painel fechou depois de criar", not painel_aberto())
grupo = centro_por_nome("CC F1 Grupo")
raiz_d = raiz_de("despesa")
confere("a API ve o CC F1 Grupo, filho da raiz Despesas", bool(grupo) and bool(raiz_d) and grupo.get("parent_id") == raiz_d.get("id"), grupo)
clicar("Expandir tudo")
time.sleep(1.5)
confere("a arvore mostra o centro novo", esperar(lambda: existe_linha("CC F1 Grupo"), 40))

# --- 3. Criar dentro de outro centro ----------------------------------------------------------------
passo("3. Novo centro dentro de um grupo; a lista de Onde fica nao oferece no de sistema nem, em Receita, nada de Despesas")
confere("abre 'Novo centro' de novo", abrir_novo_centro() and painel_aberto())
oferta = listar_onde_fica("CC Grupo")
print("   Onde fica (Despesa), 'CC Grupo':", oferta)
confere("a lista oferece o grupo 'Despesas > CC Grupo'", "Despesas > CC Grupo" in oferta, oferta)
oferta = listar_onde_fica("CC F1 Grupo")
confere("a lista oferece o recem-criado 'Despesas > CC F1 Grupo'", "Despesas > CC F1 Grupo" in oferta, oferta)
oferta = listar_onde_fica("A classificar")
confere("a lista NAO oferece 'A classificar' (no de sistema)", isinstance(oferta, list) and not any(o.endswith("A classificar") for o in oferta), oferta)
oferta = listar_onde_fica("Receitas")
confere("em Despesa, a lista NAO oferece nada de Receitas", isinstance(oferta, list) and not any("Receitas" in o for o in oferta), oferta)
confere("escolhe 'Despesas > CC Grupo'", escolher("Onde fica", "Despesas > CC Grupo") is True)
preencher("Nome", "CC F1 Dentro")
enviar_painel()
esperar(lambda: not painel_aberto(), 40)
dentro = centro_por_nome("CC F1 Dentro")
grupo_cenario = centro_por_nome("CC Grupo")
confere("a API ve o CC F1 Dentro, filho do CC Grupo", bool(dentro) and bool(grupo_cenario) and dentro.get("parent_id") == grupo_cenario.get("id"), dentro)
confere("abre 'Novo centro' e troca o Tipo para Receita", abrir_novo_centro() and escolher("Tipo", "Receita") is True)
oferta_r = listar_onde_fica("Receitas")
print("   Onde fica (Receita):", oferta_r)
confere("em Receita, a lista tem 'Receitas'", "Receitas" in oferta_r, oferta_r)
oferta_r = listar_onde_fica("Despesas")
confere("em Receita, a lista nao tem nenhum 'Despesas'", isinstance(oferta_r, list) and not any(o.startswith("Despesas") for o in oferta_r), oferta_r)
fechar_com_escape()
fechar_com_escape()

# --- 4. Finalidade de no renomeado ------------------------------------------------------------------
passo("4. No de sistema renomeado mostra a finalidade e o nome original; no que nao foi renomeado nao mostra o original")
no = no_de_sistema("a_classificar")
confere("achou o no a_classificar pela API", bool(no), no)
id_no = no["id"]
confere("o no chega renomeado, o estado de antes da trava (o cenario o renomeou no banco)", no["name"] == NOME_TESTE, no["name"])
r = renomear_pela_api(id_no, "Outro nome F1")
erro_api = ((r.get("body") or {}).get("error") or {})
confere("o PATCH com outro nome e recusado: 409 SYSTEM_NAME_LOCKED no campo name", r["status"] == 409 and erro_api.get("code") == "SYSTEM_NAME_LOCKED" and erro_api.get("field") == "name", r)
confere("a frase da recusa diz para qual nome ele pode voltar", "só pode voltar a A classificar" in (erro_api.get("message") or ""), erro_api)
confere("e o nome ficou", (no_de_sistema("a_classificar") or {}).get("name") == NOME_TESTE)
raiz_r = api("PATCH", "/api/v1/emporio/cost-centers/" + str(raiz_d["id"]), {"name": "Saidas F1"})
confere("renomear a raiz Despesas pela API: 409 SYSTEM_NAME_LOCKED", raiz_r["status"] == 409 and (((raiz_r.get("body") or {}).get("error") or {}).get("code") == "SYSTEM_NAME_LOCKED"), raiz_r)
abrir_arvore()
linha = texto_da_linha(id_no)
print("   linha do no renomeado:", linha)
confere("a linha mostra 'O sistema lança aqui:' com a finalidade de a_classificar", "O sistema lança aqui: a despesa lançada sem centro de custo, até alguém reclassificar." in linha, linha)
confere("a linha mostra 'Nome original: A classificar.'", "Nome original: A classificar." in linha, linha)
outro = no_de_sistema("frete")
linha_frete = texto_da_linha(outro["id"]) if outro else ""
print("   linha do no nao renomeado (frete):", linha_frete)
confere("um no de sistema nao renomeado mostra a finalidade", "O sistema lança aqui:" in linha_frete, linha_frete)
confere("e NAO mostra 'Nome original'", "Nome original" not in linha_frete, linha_frete)

# --- 5. Motivo sem Novo subcentro ---------------------------------------------------------------------
passo("5. Clicar no no de sistema mostra o motivo no lugar do Novo subcentro; a raiz segue com o botao")
confere("seleciona o no renomeado", selecionar_id(id_no) is True)
linha = texto_da_linha(id_no)
confere("aparece 'Este centro é do sistema' apontando para 'Novo centro'", "Este centro é do sistema" in linha and "Novo centro" in linha, linha)
confere("NAO existe botao 'Novo subcentro' no no de sistema", not botao_na_linha(id_no, "Novo subcentro"))
confere("seleciona a raiz Despesas", selecionar_id(raiz_d["id"]) is True)
confere("na raiz Despesas o botao 'Novo subcentro' existe", botao_na_linha(raiz_d["id"], "Novo subcentro"))
selecionar_id(id_no)
foto_nos_dois_tamanhos("arvore-no-renomeado", id_no)

# --- 6. Aviso e Voltar ao nome original -------------------------------------------------------------------
passo("6. Editar o no renomeado: aviso, 'Voltar ao nome original', Salvar")
confere("selecionado o no renomeado, abre 'Editar'", selecionar_id(id_no) is True and clicar("Editar"))
esperar(painel_aberto, 20)
time.sleep(1)
painel = texto_do_painel()
confere("o painel mostra 'Por isso o nome dele não se troca'", "Por isso o nome dele não se troca" in painel, painel[:300])
confere("o campo Nome esta travado", campo_travado("Nome") is True, campo_travado("Nome"))
confere("o campo Codigo segue editavel", campo_travado("Código") is False, campo_travado("Código"))
confere("o painel mostra o botao 'Voltar ao nome original (A classificar)'", "Voltar ao nome original (A classificar)" in painel, painel[:300])
foto_nos_dois_tamanhos("editar-no-renomeado")
confere("clica em 'Voltar ao nome original'", clicar_comecando_com("Voltar ao nome original"))
time.sleep(0.8)
confere("o campo Nome vira 'A classificar'", valor_do_campo("Nome") == "A classificar", valor_do_campo("Nome"))
enviar_painel()
esperar(lambda: not painel_aberto(), 40)
confere("o painel fechou depois de salvar", not painel_aberto())
esperar(lambda: "Nome original" not in texto_da_linha(id_no), 40)
linha = texto_da_linha(id_no)
print("   linha depois de voltar:", linha)
confere("a arvore mostra 'A classificar' e a linha deixou de mostrar 'Nome original'", "A classificar" in linha and "Nome original" not in linha and NOME_TESTE not in linha, linha)
confere("selecionado o no de volta, abre 'Editar' outra vez", selecionar_id(id_no) is True and clicar("Editar"))
esperar(painel_aberto, 20)
time.sleep(1)
painel = texto_do_painel()
confere("agora o botao 'Voltar ao nome original' nao existe, e o aviso do no de sistema segue", "Voltar ao nome original" not in painel and "Este centro é do sistema" in painel, painel[:300])
fechar_com_escape()
filho_b = centro_por_nome("CC Filho B")
confere("seleciona um centro comum (CC Filho B) e abre 'Editar'", bool(filho_b) and selecionar_id(filho_b["id"]) is True and clicar("Editar"))
esperar(painel_aberto, 20)
time.sleep(1)
painel = texto_do_painel()
confere("o centro comum nao tem aviso nem botao de voltar", "Este centro é do sistema" not in painel and "Voltar ao nome original" not in painel, painel[:300])
confere("e o Nome do centro comum segue editavel", campo_travado("Nome") is False, campo_travado("Nome"))
fechar_com_escape()

# --- 7. O ciclo da Laiza ----------------------------------------------------------------------------------
passo("7. Ciclo da Laiza: sem renomear, mover o no de sistema com lancamento para dentro do grupo, ver o lancamento seguir")
NOME_FABRICA = "A classificar"
confere("o no segue com o nome de fabrica", (no_de_sistema("a_classificar") or {}).get("name") == NOME_FABRICA)
n_antes = (no_de_sistema("a_classificar") or {}).get("entries_count")
print("   lancamentos no no antes de mover (N):", n_antes)
confere("o no tem lancamento (o cenario poe 'CC Despesa Solta' nele)", isinstance(n_antes, int) and n_antes >= 1, n_antes)
abrir_arvore()
confere("seleciona o no renomeado", selecionar_id(id_no) is True)
confere("o botao 'Mover' aparece no no de sistema", botao_na_linha(id_no, "Mover"))
confere("abre 'Mover'", clicar("Mover"))
esperar(painel_aberto, 20)
time.sleep(1)
enviar_painel()
esperar(lambda: bool(erro_do_campo("Novo lugar")), 10)
confere("sem escolher o destino, o envio e recusado embaixo de Novo lugar", painel_aberto() and "Escolha para onde mover" in erro_do_campo("Novo lugar"), erro_do_campo("Novo lugar"))
confere("escolhe 'Despesas > CC F1 Grupo' em Novo lugar", escolher("Novo lugar", "Despesas > CC F1 Grupo") is True)
enviar_painel()
esperar(lambda: not painel_aberto(), 40)
confere("o painel do Mover fechou", not painel_aberto())
no_depois = no_de_sistema("a_classificar") or {}
grupo = centro_por_nome("CC F1 Grupo") or {}
print("   pela API: parent_id", no_depois.get("parent_id"), "grupo", grupo.get("id"), "system_key", no_depois.get("system_key"), "entries_count", no_depois.get("entries_count"))
confere("pela API, o no tem parent_id do grupo e segue com system_key a_classificar", no_depois.get("parent_id") == grupo.get("id") and no_depois.get("system_key") == "a_classificar", no_depois)
confere("pela API, o no segue com os mesmos N lancamentos", no_depois.get("entries_count") == n_antes, [no_depois.get("entries_count"), n_antes])
abrir_arvore()
esperar(lambda: existe_linha(NOME_FABRICA), 40)
linha = texto_da_linha(id_no)
print("   linha do no dentro do grupo:", linha)
rotulo_n = str(n_antes) + (" lançamento" if n_antes == 1 else " lançamentos")
confere("na arvore, o no aparece dentro de CC F1 Grupo, com N lancamentos", rotulo_n in linha, [rotulo_n, linha])
dentro_do_grupo = js("(() => { const b = " + seletor_do_no(id_no) + "; const g = " + seletor_do_no(grupo.get("id")) + "; if (!b || !g) return null; const pb = parseInt(b.closest('li').style.paddingLeft || '0'), pg = parseInt(g.closest('li').style.paddingLeft || '0'); return pb > pg; })()")
confere("o no esta recuado em relacao ao grupo (dentro dele)", dentro_do_grupo is True, dentro_do_grupo)
ir(CAMINHO_ARVORE + "/" + str(id_no))
esperar(lambda: tem("Despesas > CC F1 Grupo"), 40)
print("   detalhe do no:", texto_principal(300))
linhas_do_no = js("document.querySelectorAll('main tbody tr').length")
confere("em Ver lancamentos, o no abre com o caminho 'Despesas > CC F1 Grupo' e com lancamentos listados (a lista e paginada: no dev o no tem N de seed)", tem("Despesas > CC F1 Grupo") and linhas_do_no > 0, [linhas_do_no, texto_principal(200)])
# Pela busca: sem filtro a lista para nas 200 primeiras por vencimento, e esta vence em 15 dias.
ir("/emporio/financeiro/pagar?quem=Fornecedor%20de%20teste")
esperar(lambda: js("Array.from(document.querySelectorAll('main tbody tr')).some(r => r.innerText.includes('CC Despesa Solta'))"), 40)
tr = js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes('CC Despesa Solta')); return tr ? tr.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim() : null; })()") or ""
print("   conta em Pagar:", tr)
confere("em Pagar, a conta mostra o subcentro com o nome do no (o sistema seguiu lancando no no)", NOME_FABRICA in tr, tr)

# --- 8. Recusa do servidor embaixo de Onde fica -------------------------------------------------------------
passo("8. Recusa do servidor: Onde fica = centro que e o padrao de uma despesa fixa volta embaixo do campo Onde fica")
abrir_arvore()
confere("abre 'Novo centro'", abrir_novo_centro() and painel_aberto())
confere("escolhe 'Despesas > CC Padrao' (a lista e mais larga que a do servidor)", escolher("Onde fica", "Despesas > CC Padrao") is True)
preencher("Nome", "CC F1 Recusa")
enviar_painel()
esperar(lambda: bool(erro_do_campo("Onde fica")), 40)
erro = erro_do_campo("Onde fica")
print("   recusa em Onde fica:", erro)
confere("a recusa HAS_DEFAULTS aparece embaixo de 'Onde fica'", "padrão" in erro.lower() and "despesa fixa" in erro.lower(), erro)
confere("o painel segue aberto e o campo Nome nao ficou com a recusa", painel_aberto() and erro_do_campo("Nome") == "", [painel_aberto(), erro_do_campo("Nome")])
confere("nada foi criado", centro_por_nome("CC F1 Recusa") is None)
# O POST direto no no de sistema: SYSTEM_NODE com o campo parent_id.
r = api("POST", "/api/v1/emporio/cost-centers", {"name": "CC F1 Recusa 2", "parent_id": (no_de_sistema("frete") or {}).get("id")})
confere("POST direto com parent_id de no de sistema: 409 SYSTEM_NODE no campo parent_id", r["status"] == 409 and ((r.get("body") or {}).get("error") or {}).get("code") == "SYSTEM_NODE" and ((r.get("body") or {}).get("error") or {}).get("field") == "parent_id", r)

# --- 9. Fechar limpo ----------------------------------------------------------------------------------------
passo("9. Fechar limpo: o no volta para Despesas pelo Mover, com o nome original")
abrir_arvore()
confere("seleciona o no (dentro do grupo)", selecionar_id(id_no) is True)
confere("abre 'Mover'", clicar("Mover"))
esperar(painel_aberto, 20)
time.sleep(1)
confere("escolhe 'Despesas' em Novo lugar", escolher("Novo lugar", "Despesas") is True)
enviar_painel()
esperar(lambda: not painel_aberto(), 40)
time.sleep(1.5)
final = no_de_sistema("a_classificar") or {}
print("   no no fim:", final.get("name"), final.get("parent_id"), "raiz", raiz_d.get("id"))
confere("pela API, o no esta com o nome original e na raiz Despesas", final.get("name") == "A classificar" and final.get("parent_id") == raiz_d.get("id"), final)

cdp("Emulation.clearDeviceMetricsOverride")
