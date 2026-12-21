# Validacao viva da Entrega 4c-1b do Meu Emporio (Review Focus 1 a 5 de
# .superpowers/sdd/2026-12-02-emporio-mestre-entrega-4c1b-titulos-e-centros/contexto.md) pela tela, como Dono:
#
#   A. Importar a planilha de centros (/emporio/centros-de-custo)
#     A1. planilha COM defeito (pai que nao existe, Comportamento fora da lista): a previa recusa as duas linhas, cita
#         linha e coluna, o botao de importar fica desligado e NADA e gravado
#     A2. planilha boa (aba "Leia-me" na frente, titulo acima do cabecalho, colunas Situacao e Observacao): a previa diz
#         8 a criar, 1 a reposicionar, 0 recusadas; importa
#     A3. a arvore: os centros nascem no lugar certo, com o codigo na frente; o no de sistema do frete foi REPOSICIONADO
#         (o mesmo no, agora dentro de "Logistica CT", com o codigo da planilha e o NOME DE FABRICA: desde 21/12/2026 o
#         nome de no de sistema nao se troca, e a previa avisa); IRPJ tem a natureza nova
#     A4. o codigo se edita (e um codigo repetido recusa embaixo do campo)
#     A5. reimportar a mesma planilha nao cria nada
#
#   B. Receber por titulo (/emporio/financeiro/receber)
#     B1. a vista padrao e por titulo: quatro titulos, cada um uma vez so (a conta avulsa do cliente nao duplica; a sem
#         cliente aparece), e o total em aberto bate com a soma (R$ 145,00)
#     B2. marcar SO a venda mais NOVA e receber: ela quita, e a venda ANTIGA do mesmo cliente continua em aberto
#     B3. parcial: R$ 15,00 de um titulo de R$ 40,00 deixa R$ 25,00 em aberto; valor acima do aberto recusa embaixo do campo
#     B4. a vista por cliente (?modo=cliente) concorda: o cliente deve a soma do que sobrou, e o avulso sem cliente segue la
#
# Valores unicos de proposito (50, 30, 40, 25): estao no cabecalho do cenario.
#
# cenario: scripts/_cenario-emporio-centros-e-titulos.ts
# sessao: dono ct-dono@teste.local
import os
import re
import shutil
import subprocess
import tempfile

NBSP = chr(160)
ARVORE = "/emporio/centros-de-custo"
RECEBER = "/emporio/financeiro/receber"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def pagina():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def tem(texto):
    return texto.lower() in pagina().lower()


def painel():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or "").replace(NBSP, " ")


def erro_global():
    """A recusa do rodape do painel (a que nenhum campo aponta por aria-describedby)."""
    return (js("(() => { const d = document.querySelector('[role=dialog]'); if (!d) return ''; const apontados = new Set(Array.from(d.querySelectorAll('[aria-describedby]')).flatMap(e => e.getAttribute('aria-describedby').split(' '))); const a = Array.from(d.querySelectorAll('[role=alert]')).find(x => !apontados.has(x.id)); return a ? a.innerText : ''; })()") or "").replace(NBSP, " ")


def abrir_painel(rotulo_do_botao):
    """Abre o painel pelo botao. Repete ate abrir (antes da hidratacao o clique nao faz nada)."""
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        clicar(rotulo_do_botao)
        esperar(painel_aberto, 4)
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)
    return painel_aberto()


def fechar_painel():
    js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
    time.sleep(1.2)


def enviar_e_esperar_fechar(segundos=40):
    enviar_painel()
    fechou = esperar(lambda: not painel_aberto(), segundos)
    time.sleep(1.5)
    return bool(fechou) and not painel_aberto()


def submit_desligado():
    return bool(js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && d.querySelector('button[type=submit]'); return !!b && b.disabled; })()"))


def texto_do_submit():
    return (js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && d.querySelector('button[type=submit]'); return b ? b.innerText : ''; })()") or "").strip()


def escolher_arquivo(caminho):
    """Poe o arquivo no <input type=file> do painel aberto, pelo CDP."""
    if not os.path.exists(caminho):
        return "ARQUIVO NAO EXISTE: " + caminho
    raiz = cdp("DOM.getDocument", depth=0)["root"]["nodeId"]
    no = cdp("DOM.querySelector", nodeId=raiz, selector="[role=dialog] input[type=file]")["nodeId"]
    if not no:
        return "SEM INPUT"
    cdp("DOM.setFileInputFiles", files=[caminho], nodeId=no)
    time.sleep(0.8)
    return True


def preencher_aria(aria, valor):
    """Como `preencher`, para o campo que so tem aria-label (o valor de cada titulo)."""
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const el = raiz.querySelector('input[aria-label=' + JSON.stringify(" + repr(aria) + ") + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def linhas_da_tabela():
    """O texto (numa linha) de cada <tr> do corpo da tabela da pagina, sem as linhas de bloco.
    Desde a Q525 (21/12), com Loja: Todas a tabela tem o cabecalho de cada loja ("CT Loja · 4 títulos")
    e o Total geral: nenhum dos dois tem data, e as linhas de titulo tem."""
    todas = js("Array.from(document.querySelectorAll('main tbody tr')).map(x => x.innerText.replace(/\\u00a0/g, ' ').replace(/\\n/g, ' | '))") or []
    return [l for l in todas if re.search(r"\d{2}/\d{2}/\d{4}", l) or not (l.startswith("Total geral") or re.search(r" · \d+ (títulos?|contas?|pagamentos?)\b", l))]


def linhas_com(*trechos):
    return [l for l in linhas_da_tabela() if all(t in l for t in trechos)]


def marcar_linha(*trechos, marcado=True):
    """Marca (ou desmarca) a caixa da primeira linha da tabela que contem todos os trechos."""
    return js("(() => { const ts = " + repr(list(trechos)) + "; const tr = Array.from(document.querySelectorAll('main tbody tr')).find(x => { const t = x.innerText.replace(/\\u00a0/g, ' '); return ts.every(s => t.includes(s)); }); if (!tr) return 'SEM LINHA'; const i = tr.querySelector('input[type=checkbox]'); if (!i) return 'SEM CAIXA'; if (i.checked !== " + ("true" if marcado else "false") + ") i.click(); return i.checked; })()")


def hidratada_arvore():
    return js("document.readyState === 'complete' && (() => { const b = document.querySelector('[data-centro-nome]'); return !!b && Object.keys(b).some(k => k.startsWith('__reactProps')); })()")


def abrir_arvore():
    ir(ARVORE)
    esperar(hidratada_arvore, 90)
    time.sleep(1)
    clicar("Expandir tudo")
    time.sleep(1.5)


def nomes_da_arvore():
    return js("Array.from(document.querySelectorAll('[data-centro-nome]')).map(b => b.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []


def selecionar(sufixo):
    """Toca na linha da arvore cujo texto termina com `sufixo`."""
    ok = js("(() => { const b = Array.from(document.querySelectorAll('[data-centro-nome]')).find(x => x.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim().endsWith(" + repr(sufixo) + ")); if (!b) return false; if (b.getAttribute('aria-pressed') !== 'true') b.click(); return true; })()")
    time.sleep(1)
    return bool(ok)


def centros_da_api():
    return ((api("GET", "/api/v1/emporio/cost-centers")["body"] or {}).get("data")) or []


def centro(nome=None, system_key=None):
    for c in centros_da_api():
        if (nome and c.get("name") == nome) or (system_key and c.get("system_key") == system_key):
            return c
    return None


def hoje_br_abertos():
    return js("(() => { const m = document.querySelector('main').innerText.replace(/\\u00a0/g, ' ').match(/Total (?:em aberto|geral): R\\$ ([0-9.,]+) em (\\d+)/); return m ? [m[1], m[2]] : null; })()")


# --- planilhas fictícias, geradas no python do sistema, numa pasta temporaria ------------------------------------------
PASTA = tempfile.mkdtemp(prefix="tibe-planilha-ct-")
_r = subprocess.run([shutil.which("python") or "python", os.path.abspath(os.path.join("scripts", "navegador", "_planilha-de-centros.py")), PASTA], capture_output=True, text=True, encoding="utf-8")
if _r.returncode != 0:
    raise RuntimeError("nao gerei as planilhas (openpyxl no python do sistema?): " + _r.stderr[-300:])
BOA = os.path.join(PASTA, "centros-ct.xlsx")
DEFEITO = os.path.join(PASTA, "centros-ct-defeito.xlsx")

cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)

# --- A1 --------------------------------------------------------------------------------
passo("A1. Planilha com defeito: a previa recusa, o botao fica desligado e nada e gravado")
entrar("dono")
abrir_arvore()
confere("a arvore abriu", "centros de custo" in (titulo_da_tela() or "").lower(), titulo_da_tela())
confere("abriu o painel 'Importar planilha'", abrir_painel("Importar planilha"))
confere("subiu o arquivo com defeito", escolher_arquivo(DEFEITO) is True)
enviar_painel()
esperar(lambda: "recusadas" in painel(), 40)
p = painel()
confere("a previa mostra '2 recusadas'", "2 recusadas" in p, p[:300])
confere("recusa o pai que nao existe, com a linha e o codigo", "Linha 13" in p and "99.99" in p and "não existe" in p, p[-500:])
confere("recusa o valor fora da lista, com a coluna e o valor", "Comportamento 'Mensalzinho'" in p, p[-500:])
confere("diz para corrigir e que nada e gravado", "nada é gravado enquanto houver recusa" in p.replace("\n", " "), p[-300:])
confere("o botao de importar fica desligado", submit_desligado(), texto_do_submit())
confere("NADA foi gravado: 'Salários CT' nao existe", centro("Salários CT") is None)
confere("e o no de sistema do frete segue com o nome de fabrica", (centro(system_key="frete") or {}).get("code_label") is None, centro(system_key="frete"))

# --- A2 --------------------------------------------------------------------------------
passo("A2. Planilha boa: a previa e a gravacao")
confere("subiu a planilha boa (no mesmo painel)", escolher_arquivo(BOA) is True)
enviar_painel()
esperar(lambda: "a criar" in painel() and "recusadas" in painel(), 40)
p = painel()
confere("a previa: 8 a criar", "8 a criar" in p, p[:250])
confere("0 ja existem, 1 a reposicionar, 0 recusadas", "0 já existem" in p and "1 a reposicionar" in p and "0 recusadas" in p, p[:250])
confere("a linha do no de sistema aparece como 'Reposicionar'", "04.01.01" in p and "Reposicionar" in p, p[:600])
confere("e a previa avisa que ele fica com o nome dele", "Fica com o nome do sistema: Frete de entrega." in p, p[:900])
confere("o botao diz quantos entram (9) e esta ligado", texto_do_submit() == "Importar 9 centros" and not submit_desligado(), texto_do_submit())
fechou = enviar_e_esperar_fechar()
confere("a importacao gravou (o painel fechou)", fechou, (erro_global() or painel())[:240])

# --- A3 --------------------------------------------------------------------------------
passo("A3. A arvore: lugar, codigo, no de sistema reposicionado, natureza nova")
abrir_arvore()
nomes = nomes_da_arvore()
print("   ", [n for n in nomes if "CT" in n or "Frete" in n])
confere("a arvore mostra o codigo na frente: '01.01 Salários CT'", any(n.endswith("01.01 Salários CT") or "01.01" in n and n.endswith("Salários CT") for n in nomes), [n for n in nomes if "Salários" in n])
confere("'04.01.01 Frete de entrega' esta na arvore, e 'Fretes e carretos CT' nao", any("04.01.01" in n and n.endswith("Frete de entrega") for n in nomes) and not any("carretos" in n for n in nomes), [n for n in nomes if "Frete" in n or "carretos" in n])
logistica = centro("Logística CT")
frete = centro(system_key="frete")
confere("o no do frete e o MESMO no de sistema (system_key), com o codigo da planilha e o nome de fabrica", bool(frete) and frete.get("name") == "Frete de entrega" and frete.get("code_label") == "04.01.01", frete)
confere("e ele mora DENTRO de 'Logística CT'", bool(frete) and bool(logistica) and frete.get("parent_id") == logistica.get("id"), (frete or {}).get("parent_id"))
pessoal = centro("Pessoal CT")
sal = centro("Salários CT")
confere("'Salários CT' mora dentro de 'Pessoal CT'", bool(sal) and bool(pessoal) and sal.get("parent_id") == pessoal.get("id"), sal)
despesas = next((c for c in centros_da_api() if c.get("parent_id") is None and c.get("type") == "despesa"), None)
confere("'Pessoal CT' (pai vazio na planilha) nasceu dentro da raiz Despesas", bool(pessoal) and bool(despesas) and pessoal.get("parent_id") == despesas.get("id"), pessoal)
confere("'Pessoal CT' nao aceita lancamento (e grupo) e 'Salários CT' e folha", pessoal.get("children_count") == 3 and sal.get("is_leaf") is True, (pessoal.get("children_count"), sal.get("is_leaf")))
confere("selecionou o IRPJ CT", selecionar("IRPJ CT") is True)
confere("abriu 'Classificação' do IRPJ", abrir_painel("Classificação"))
p = painel()
confere("a natureza do IRPJ e 'Tributária sobre resultado'", "Tributária sobre resultado" in p, p[:300])
fechar_painel()
confere("selecionou 'Provisão CT'", selecionar("Provisão CT") is True)
confere("abriu 'Classificação' da Provisão (todas as colunas 'A validar')", abrir_painel("Classificação"))
p = painel()
confere("a Provisao ficou sem comportamento nem natureza (em branco, 'Não definido')", p.count("Não definido") >= 2, p[:300])
fechar_painel()

# --- A4 --------------------------------------------------------------------------------
# Antes de editar um codigo: reimportar procura o centro PELO codigo (C69), e editar 01.03 para 01.03A faria a linha
# 01.03 da planilha voltar a ser "a criar".
passo("A4. Reimportar a mesma planilha nao cria nada")
total_antes = len(centros_da_api())
abrir_arvore()
confere("abriu o painel", abrir_painel("Importar planilha"))
escolher_arquivo(BOA)
enviar_painel()
esperar(lambda: "já existem" in painel() and "recusadas" in painel(), 40)
p = painel()
confere("a previa: 0 a criar e 9 ja existem (o no de sistema ja reposicionado conta como existente)", "0 a criar" in p and "9 já existem" in p and "0 a reposicionar" in p, p[:250])
confere("diz que todos ja existem", "todos os centros da planilha já existem" in p.replace("\n", " "), p[:400])
confere("o botao fica desligado", submit_desligado(), texto_do_submit())
fechar_painel()
confere("a conta segue com o mesmo numero de centros", total_antes == len(centros_da_api()), (total_antes, len(centros_da_api())))

# --- A5 --------------------------------------------------------------------------------
passo("A5. O codigo se edita, e o repetido recusa embaixo do campo")
abrir_arvore()
selecionar("Provisão CT")
confere("abriu 'Editar'", abrir_painel("Editar"))
preencher("Código", "01.03A")
fechou = enviar_e_esperar_fechar()
confere("trocar o codigo para 01.03A gravou", fechou, (erro_global() or painel())[:240])
abrir_arvore()
confere("a arvore mostra '01.03A'", any("01.03A" in n for n in nomes_da_arvore()), [n for n in nomes_da_arvore() if "Provisão" in n])
selecionar("Provisão CT")
confere("abriu 'Editar' de novo", abrir_painel("Editar"))
preencher("Código", "01.01")
enviar_painel()
esperar(lambda: erro_do_campo("Código"), 20)
recusa = erro_do_campo("Código")
confere("o codigo repetido recusa EMBAIXO do campo Codigo", recusa != "" and "invalido sem texto" not in recusa, recusa)
confere("a recusa nao caiu no rodape", erro_global() == "", erro_global())
fechar_painel()
if painel_aberto():
    fechar_painel()

# --- B1 --------------------------------------------------------------------------------
passo("B1. A receber: a vista padrao e por titulo, quatro titulos, cada um uma vez")
ir(RECEBER)
esperar(lambda: tem("Buscar título"), 90)
time.sleep(2)
pg = pagina()
linhas = linhas_da_tabela()
print("   ", linhas)
confere("a aba Fiado abre por titulo (a busca de titulo esta na tela)", "Buscar título" in pg, pg[:200])
confere("a tabela tem 4 linhas", len(linhas) == 4, len(linhas))
confere("a venda ANTIGA (R$ 50,00) aparece uma vez", len(linhas_com("50,00", "CT Cliente")) == 1, linhas_com("50,00"))
confere("a venda NOVA (R$ 30,00) aparece uma vez", len(linhas_com("30,00", "CT Cliente")) == 1, linhas_com("30,00"))
confere("a conta avulsa DO CLIENTE (R$ 40,00) aparece UMA vez so", len(linhas_com("CT Aluguel do cliente")) == 1, linhas_com("CT Aluguel do cliente"))
confere("a conta avulsa SEM cliente (R$ 25,00) aparece", len(linhas_com("CT Avulso sem cliente", "25,00")) == 1, linhas_com("CT Avulso sem cliente"))
tot = hoje_br_abertos()
confere("o total em aberto da tabela e R$ 145,00 em 4 titulos", tot == ["145,00", "4"], tot)
confere("o padrao e o vencimento mais antigo primeiro: a venda antiga abre a lista", len(linhas) == 4 and "50,00" in linhas[0] and "Vencido" in linhas[0], linhas[:1])
confere("ha o link 'Por cliente'", js("Array.from(document.querySelectorAll('main a')).some(a => a.innerText.trim() === 'Por cliente')"))

# --- B2 --------------------------------------------------------------------------------
passo("B2. Marcar SO a venda mais nova e receber: a antiga continua em aberto")
print("   marcou a nova:", marcar_linha("30,00", "CT Cliente"))
time.sleep(0.8)
pg = pagina()
confere("o rodape diz 'Marcado: R$ 30,00 em 1 título'", re.search(r"Marcado: R\$ 30,00 em 1 título", pg) is not None, pg[-300:])
confere("abriu 'Receber os marcados (1)'", abrir_painel("Receber os marcados (1)"))
p = painel()
confere("o painel lista a venda nova com R$ 30,00 em aberto e NAO a antiga", "30,00" in p and "50,00" not in p, p[:400])
fechou = enviar_e_esperar_fechar()
confere("receber os marcados gravou (o painel fechou)", fechou, (erro_global() or painel())[:300])
esperar(lambda: len(linhas_da_tabela()) == 3, 40)
time.sleep(1)
linhas = linhas_da_tabela()
print("   ", linhas)
confere("a venda NOVA saiu da lista (quitou)", len(linhas_com("30,00", "CT Cliente")) == 0 , linhas_com("30,00"))
antiga = linhas_com("50,00", "CT Cliente")
confere("a venda ANTIGA continua em aberto: R$ 0,00 recebido, R$ 50,00 em aberto, vencida", len(antiga) == 1 and "Vencido" in antiga[0] and "R$ 50,00	R$ 0,00	R$ 50,00" in antiga[0], antiga)
tot = hoje_br_abertos()
confere("o total em aberto caiu para R$ 115,00 em 3 titulos", tot == ["115,00", "3"], tot)

# --- B3 --------------------------------------------------------------------------------
passo("B3. Parcial deixa o titulo parcial; acima do aberto recusa embaixo do campo")
print("   marcou o aluguel:", marcar_linha("CT Aluguel do cliente"))
time.sleep(0.5)
confere("abriu 'Receber os marcados (1)'", abrir_painel("Receber os marcados (1)"))
preencher_aria("Valor a receber de CT Aluguel do cliente (CT Cliente)", "15,00")
time.sleep(0.5)
fechou = enviar_e_esperar_fechar()
confere("receber R$ 15,00 de R$ 40,00 gravou", fechou, (erro_global() or painel())[:300])
esperar(lambda: any("25,00" in l for l in linhas_com("CT Aluguel do cliente")), 40)
time.sleep(1)
alug = linhas_com("CT Aluguel do cliente")
print("   ", alug)
confere("o titulo ficou PARCIAL: continua na lista, R$ 15,00 recebido e R$ 25,00 em aberto", len(alug) == 1 and "15,00" in alug[0] and "25,00" in alug[0], alug)
tot = hoje_br_abertos()
confere("o total em aberto caiu para R$ 100,00 em 3 titulos", tot == ["100,00", "3"], tot)
print("   marcou a antiga:", marcar_linha("50,00", "CT Cliente"))
time.sleep(0.5)
confere("abriu 'Receber os marcados (1)'", abrir_painel("Receber os marcados (1)"))
preencher_aria("Valor a receber de " + (re.search(r"(venda nº [0-9]+|Venda nº [0-9]+)", antiga[0]) or [""])[0] + " (CT Cliente)", "60,00")
enviar_painel()
esperar(lambda: erro_do_campo("Valor a receber por título"), 15)
recusa = erro_do_campo("Valor a receber por título")
confere("acima do aberto recusa EMBAIXO do campo, citando o que falta", "passa do que falta" in recusa and "50,00" in recusa, recusa)
confere("a recusa nao caiu no rodape", erro_global() == "", erro_global())
confere("o painel segue aberto", painel_aberto())
fechar_painel()
tot = hoje_br_abertos()
confere("nada mudou: R$ 100,00 em 3 titulos", tot == ["100,00", "3"], tot)

# --- B4 --------------------------------------------------------------------------------
passo("B4. A vista por cliente concorda e volta com ?modo=cliente")
confere("clicou 'Por cliente'", bool(js("(() => { const a = Array.from(document.querySelectorAll('main a')).find(x => x.innerText.trim() === 'Por cliente'); if (!a) return false; a.click(); return true; })()")))
esperar(lambda: "modo=cliente" in (js("location.search") or ""), 30)
esperar(lambda: tem("CT Cliente") and not tem("Buscar título"), 60)
time.sleep(2)
pg = pagina()
confere("a URL ficou com ?modo=cliente", "modo=cliente" in (js("location.search") or ""), js("location.search"))
confere("a vista por titulo saiu (sem a busca de titulo)", "Buscar título" not in pg, pg[:200])
confere("o cliente aparece com o aberto dele: R$ 50,00 + R$ 25,00 = R$ 75,00", "75,00" in pg, pg[:500])
confere("a conta avulsa sem cliente segue na tela (R$ 25,00, 'CT Avulso sem cliente')", "CT Avulso sem cliente" in pg or "CT Fulano" in pg, pg[:500])
confere("a venda de R$ 30,00 ja recebida nao esta mais em aberto na vista por cliente", "R$ 30,00" not in pg, pg[:500])
confere("o link 'Por título' leva de volta", bool(js("Array.from(document.querySelectorAll('main a')).some(a => a.innerText.trim() === 'Por título')")))

shutil.rmtree(PASTA, ignore_errors=True)
