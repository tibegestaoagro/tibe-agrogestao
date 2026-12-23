# Validacao viva do fluxo de caixa por dia e dos recorrentes do Meu Emporio (Documento Mestre, Entrega 4b;
# docs/superpowers/plans/2026-12-02-emporio-mestre-entrega-4b-fluxo-e-recorrentes.md, Task 5b). Review Focus pela tela:
#
#   1. O saldo de ontem no fluxo e as disponibilidades menos os movimentos de hoje; a transferencia entre as duas
#      contas da empresa (R$ 300,00 e R$ 50,00) nao aparece no fluxo da Alfa
#   2. Agrupar por semana, mes e trimestre: a soma dos grupos e a dos dias; o menor e o maior saldo (com as datas) e os
#      dias criticos batem com a serie diaria; dia sem movimento carrega o saldo
#   4. Mudar valor: lista as abertas e marca como "nao alterada" a que tem pagamento; Aplicar muda so a escolhida; o
#      mes que nasce depois (antecedencia maior) ja nasce com o valor novo
#   5. Recorrente a receber com devedor "outro": a conta aparece no A receber e no fluxo, e nenhuma venda nasce
#   3 (tela). Antecedencia 2 gera tres meses; voltar para 0 nao apaga
#   CSV do fluxo, Imprimir (A4 do fluxo) e o celular (390 px) no fluxo e nas despesas fixas
#
# Os numeros do cenario (Fx Alfa, no cabecalho do cenario): saldo 7.000,00 desde 6 dias atras; hoje entram R$ 120,00 e
# saem R$ 250,00 e R$ 200,00 (liquido de menos R$ 330,00; as duas transferencias internas ficam de fora).
#
# cenario: scripts/_cenario-emporio-fluxo-e-recorrentes.ts
# sessao: dono owner@example.com
import datetime
import re
import subprocess

NBSP = chr(160)
ALFA = "Fx Alfa"
LOJA = "Fx Alfa Loja"
HOJE = datetime.date.today()
DE = HOJE - datetime.timedelta(days=5)
ATE = HOJE + datetime.timedelta(days=60)
MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]

_api_da_lib = api
_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def api(metodo, caminho_api, corpo=None):
    """A primeira chamada de uma rota compila no next dev, e o HMR pode trocar o documento no meio do fetch."""
    for tentativa in range(5):
        try:
            return _api_da_lib(metodo, caminho_api, corpo)
        except RuntimeError as e:
            if "navigated" not in str(e) or tentativa == 4:
                raise
            time.sleep(8)


def iso(d):
    return d.isoformat()


def mais_meses(d, n):
    indice = d.year * 12 + (d.month - 1) + n
    return datetime.date(indice // 12, indice % 12 + 1, 1)


def rotulo_mes(d):
    return MESES[d.month - 1] + " de " + str(d.year)


def aaaa_mm(d):
    return d.strftime("%Y-%m")


def mm_aaaa(d):
    return d.strftime("%m/%Y")


def brl(v):
    s = format(abs(v), ",.2f").replace(",", "#").replace(".", ",").replace("#", ".")
    return ("-" if v < 0 else "") + "R$ " + s


def cent(v):
    return round(v * 100)


def texto_do_main(n=80000):
    return js("(document.querySelector('main') || document.body || { innerText: '' }).innerText.slice(0, " + str(n) + ").replace(/\\u00a0/g, ' ')") or ""


def tem(texto, n=80000):
    return texto.lower() in texto_do_main(n).lower()


def dados(caminho_api):
    return (api("GET", caminho_api)["body"] or {}).get("data")


def lista_da_api(caminho_api):
    d = dados(caminho_api)
    if isinstance(d, dict):
        return d.get("items") or []
    return d or []


def painel_texto():
    return (js("(document.querySelector('[role=dialog]') || { innerText: '' }).innerText.replace(/\\u00a0/g, ' ')") or "")


def abrir_painel_com(acao, segundos=90):
    """No next dev o clique antes da hidratacao nao abre nada: repete ate o painel abrir."""
    fim_em = time.time() + segundos
    while time.time() < fim_em:
        acao()
        if esperar(painel_aberto, 6):
            time.sleep(1)
            return True
        time.sleep(2)
    return False


def botao_da_linha(texto_da_linha, rotulo):
    return bool(js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(" + repr(texto_da_linha) + ") && Array.from(x.querySelectorAll('button')).some(y => y.innerText.trim() === " + repr(rotulo) + ")); const b = tr && Array.from(tr.querySelectorAll('button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def botao_do_main(rotulo):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def linha_da_despesa(nome):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.children[0] && x.children[0].innerText.replace(/\\u00a0/g, ' ').includes(" + repr(nome) + ")); return tr ? tr.innerText.replace(/\\u00a0/g, ' ') : ''; })()") or ""


def escolher_subcentro(rotulo, nome):
    abrir = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = raiz && Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const b = l && document.getElementById(l.htmlFor); if (!b || b.disabled) return false; if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()"
    if not esperar(lambda: bool(js(abrir)), 40):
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


def fechar_painel():
    """Fecha o painel aberto pelo botao de fechar (ou, na falta dele, pela tecla Escape)."""
    js("(() => { const d = document.querySelector('[role=dialog]'); const b = d && Array.from(d.querySelectorAll('button')).find(x => /fechar|close/i.test((x.getAttribute('aria-label') || '') + ' ' + x.innerText)); if (b) b.click(); })()")
    if esperar(lambda: not painel_aberto(), 4):
        return True
    cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    return bool(esperar(lambda: not painel_aberto(), 10))


def preenche_ok(rotulo, valor):
    return preencher(rotulo, valor) not in ("SEM ROTULO", "SEM CAMPO")


def fluxo(agrupar, de=None, ate=None, empresa=None):
    q = "de=" + iso(de or DE) + "&ate=" + iso(ate or ATE) + "&agrupar=" + agrupar
    if empresa:
        q += "&company_id=" + empresa
    return dados("/api/v1/emporio/finance/cash-flow?" + q) or {}


def baixar(caminho):
    expr = "fetch(" + repr(caminho) + ").then(async r => { const b = new Uint8Array(await r.arrayBuffer()); return { status: r.status, ct: r.headers.get('content-type'), cd: r.headers.get('content-disposition'), bom: Array.from(b.slice(0, 3)), texto: new TextDecoder('utf-8', { ignoreBOM: true }).decode(b) }; })"
    for tentativa in range(4):
        try:
            return js(expr)
        except RuntimeError as e:
            if ("navigated" not in str(e) and "timed out" not in str(e)) or tentativa == 3:
                raise
            time.sleep(10)


def modelo(nome):
    return next((d for d in lista_da_api("/api/v1/emporio/fixed-expenses") if d.get("name") == nome), None)


def secao_fluxo(expr_final):
    """Avalia `expr_final` com `s` = a <section> do Fluxo de caixa (a do h2 com esse texto)."""
    return js("(() => { const h = Array.from(document.querySelectorAll('main h2')).find(x => x.innerText.trim() === 'Fluxo de caixa'); const s = h && h.closest('section'); if (!s) return null; return " + expr_final + "; })()")


def linhas_do_fluxo():
    return secao_fluxo("Array.from(s.querySelectorAll('tbody tr')).map(tr => tr.innerText.replace(/\\u00a0/g, ' '))") or []


def url_do_fluxo(agrupar, empresa=None, de=None, ate=None):
    q = "aba=dinheiro&de=" + iso(de or DE) + "&ate=" + iso(ate or ATE) + "&agrupar=" + agrupar
    if empresa:
        q += "&empresa=" + empresa
    return "/emporio/estatisticas?" + q


def sem_rolagem(rotulo):
    largura = js("document.documentElement.scrollWidth")
    confere(rotulo + " sem rolagem horizontal da pagina", largura is not None and largura <= 390, largura)


# --- 0 ---------------------------------------------------------------------------------
passo("0. O cenario: a empresa Fx Alfa, a loja, as contas e a Internet")
entrar("dono")
ir("/emporio")
empresas = lista_da_api("/api/v1/emporio/companies")
alfa = next((e for e in empresas if e.get("name") == ALFA), None)
ALFA_ID = (alfa or {}).get("id", "")
confere("a API lista a empresa Fx Alfa", bool(ALFA_ID), [e.get("name") for e in empresas][-4:])
lojas = lista_da_api("/api/v1/emporio/establishments")
loja = next((l for l in lojas if l.get("name") == LOJA), None)
LOJA_ID = (loja or {}).get("id", "")
confere("a API lista a Fx Alfa Loja", bool(LOJA_ID), [l.get("name") for l in lojas][:3])
internet = modelo("Fx Internet")
INTERNET_ID = (internet or {}).get("id", "")
confere("a despesa fixa Fx Internet existe, com 12 meses gerados", bool(internet) and internet.get("months_ahead") == 12, (internet or {}).get("months_ahead"))

# --- 1 ---------------------------------------------------------------------------------
passo("1. Review Focus 1: o saldo de ontem fecha com as disponibilidades; a transferencia interna fica de fora")
base = fluxo("dia", empresa=ALFA_ID)
dias = base.get("days") or []
confere("o fluxo da Alfa tem um dia para cada dia do periodo (66)", len(dias) == 66, len(dias))
confere("o saldo inicial do periodo e R$ 7.000,00 (as duas contas, 6 dias atras)", base.get("opening_balance") == 7000, base.get("opening_balance"))
posicoes = (dados("/api/v1/emporio/finance/today") or {}).get("positions") or []
da_alfa = [p for p in posicoes if "Fx Alfa" in (p.get("name") or "")]
soma_pos = round(sum(float(p["balance"]) for p in da_alfa), 2)
confere("as disponibilidades da Alfa (duas contas) somam R$ 6.670,00 hoje", len(da_alfa) >= 2 and soma_pos == 6670, [soma_pos, [p.get("name") for p in da_alfa]])
por_data = {d["date"]: d for d in dias}
ontem = por_data.get(iso(HOJE - datetime.timedelta(days=1))) or {}
hoje_d = por_data.get(iso(HOJE)) or {}
confere("o saldo final de ontem e as disponibilidades de hoje menos o liquido de hoje (R$ 6.670,00 + R$ 330,00)", ontem.get("closing_balance") == round(soma_pos + 330, 2) == 7000, [ontem.get("closing_balance"), soma_pos])
confere("hoje: entrou R$ 120,00 e saiu R$ 450,00 (R$ 250,00 e R$ 200,00)", hoje_d.get("inflow") == 120 and hoje_d.get("outflow") == 450, hoje_d)
confere("a transferencia interna (R$ 300,00 e R$ 50,00) nao aparece em dia nenhum", all(d["inflow"] not in (300, 50, 470) and d["outflow"] not in (300, 50, 750, 500) for d in dias), [(d["date"], d["inflow"], d["outflow"]) for d in dias if d["inflow"] or d["outflow"]])
confere("o fecho de hoje e R$ 6.670,00 (realizado)", hoje_d.get("closing_balance") == 6670, hoje_d.get("closing_balance"))
sem_empresa = fluxo("dia")
confere("sem o recorte da empresa o saldo inicial inclui as outras contas (nao e R$ 7.000,00)", sem_empresa.get("opening_balance") != 7000, sem_empresa.get("opening_balance"))
dia_5 = por_data.get(iso(HOJE + datetime.timedelta(days=5))) or {}
confere("antes do recorrente a receber, em hoje+5 nao entra nada", dia_5.get("inflow") == 0, dia_5)

# --- 2 ---------------------------------------------------------------------------------
passo("2. Review Focus 2: semana, mes e trimestre somam o mesmo; o menor e o maior saldo e os dias criticos batem com a serie")
for i in range(1, len(dias)):
    esperado = cent(dias[i - 1]["closing_balance"]) + cent(dias[i]["inflow"]) - cent(dias[i]["outflow"])
    if cent(dias[i]["closing_balance"]) != esperado:
        confere("dia sem movimento carrega o saldo (" + dias[i]["date"] + ")", False, [dias[i - 1]["closing_balance"], dias[i]])
        break
else:
    confere("cada dia fecha em saldo anterior mais entradas menos saidas (65 dias)", True)
total_in = sum(cent(d["inflow"]) for d in dias)
total_out = sum(cent(d["outflow"]) for d in dias)
menor_dia = min(dias, key=lambda d: (cent(d["closing_balance"]), d["date"]))
maior_dia = max(dias, key=lambda d: (cent(d["closing_balance"]), -int(d["date"].replace("-", ""))))
criticos_dias = [d["date"] for d in dias if d["closing_balance"] < 0]
confere("o cenario tem mais de 12 dias criticos (R$ 9.000,00 em hoje+10)", len(criticos_dias) > 12, len(criticos_dias))
confere("os dias criticos da API sao os dias com saldo negativo", [c["date"] for c in base.get("critical_dates", [])] == criticos_dias, len(base.get("critical_dates", [])))
for agrupar in ("semana", "mes", "trimestre"):
    f = fluxo(agrupar, empresa=ALFA_ID)
    grupos = f.get("groups") or []
    confere(agrupar + ": ha grupos e eles cobrem o periodo inteiro", len(grupos) > 0 and grupos[0]["from"] == iso(DE) and grupos[-1]["to"] == iso(ATE), [len(grupos), grupos[0]["from"] if grupos else None])
    confere(agrupar + ": a soma das entradas dos grupos e a dos dias", sum(cent(g["inflow"]) for g in grupos) == total_in, [sum(cent(g["inflow"]) for g in grupos), total_in])
    confere(agrupar + ": a soma das saidas dos grupos e a dos dias", sum(cent(g["outflow"]) for g in grupos) == total_out, [sum(cent(g["outflow"]) for g in grupos), total_out])
    confere(agrupar + ": o saldo inicial do primeiro grupo e o do periodo e o final do ultimo e o do ultimo dia", grupos[0]["opening_balance"] == base["opening_balance"] and grupos[-1]["closing_balance"] == dias[-1]["closing_balance"], [grupos[0]["opening_balance"], grupos[-1]["closing_balance"]])
    ok_min = ok_max = ok_costura = True
    for i, g in enumerate(grupos):
        do_grupo = [d for d in dias if g["from"] <= d["date"] <= g["to"]]
        m = min(do_grupo, key=lambda d: (cent(d["closing_balance"]), d["date"]))
        x = max(do_grupo, key=lambda d: (cent(d["closing_balance"]), -int(d["date"].replace("-", ""))))
        ok_min = ok_min and g["min"]["balance"] == m["closing_balance"] and g["min"]["date"] == m["date"]
        ok_max = ok_max and g["max"]["balance"] == x["closing_balance"] and g["max"]["date"] == x["date"]
        if i > 0:
            ok_costura = ok_costura and g["opening_balance"] == grupos[i - 1]["closing_balance"]
    confere(agrupar + ": o menor saldo de cada grupo, com a data, e o da serie diaria", ok_min)
    confere(agrupar + ": o maior saldo de cada grupo, com a data, e o da serie diaria", ok_max)
    confere(agrupar + ": o saldo inicial de cada grupo e o final do anterior", ok_costura)
    if agrupar == "trimestre":
        todos_menor = min(grupos, key=lambda g: cent(g["min"]["balance"]))
        confere("trimestre: o menor saldo entre os grupos e o menor saldo dos dias (" + menor_dia["date"] + ")", todos_menor["min"]["balance"] == menor_dia["closing_balance"] and todos_menor["min"]["date"] == menor_dia["date"], [todos_menor["min"], menor_dia])

# A tela: o mes, depois a semana.
ir(url_do_fluxo("mes", ALFA_ID))
confere("a aba Dinheiro mostra o Fluxo de caixa", esperar(lambda: secao_fluxo("true"), 90) is True, texto_do_main(300))
f_mes = fluxo("mes", empresa=ALFA_ID)
linhas = linhas_do_fluxo()
confere("por mes: uma linha para cada grupo da API", len(linhas) == len(f_mes["groups"]), [len(linhas), len(f_mes["groups"])])
confere("a tela traz o saldo inicial e o final do periodo", tem("Saldo inicial (antes de " + DE.strftime("%d/%m/%Y") + "): " + brl(f_mes["opening_balance"])) and tem("Saldo final (em " + ATE.strftime("%d/%m/%Y") + "): " + brl(f_mes["closing_balance"])), texto_do_main(600))
g0 = f_mes["groups"][0]
confere("a primeira linha mostra entradas, saidas, saldo final, menor e maior saldo com as datas", all(t in (linhas[0] if linhas else "") for t in [brl(g0["inflow"]), brl(g0["outflow"]), brl(g0["closing_balance"]), brl(g0["min"]["balance"]), brl(g0["max"]["balance"]), g0["min"]["date"][8:10] + "/" + g0["min"]["date"][5:7] + "/" + g0["min"]["date"][:4]]), linhas[:1])
confere("a faixa de dias criticos aparece, com 'e mais N' (so 12 dias vao na lista)", secao_fluxo("true") is True and bool(js("(() => { const f = document.querySelector('[data-testid=dias-criticos]'); return !!f && /dias com saldo negativo/.test(f.innerText) && /e mais \\d+/.test(f.innerText) && f.querySelectorAll('li').length === 12; })()")), js("(document.querySelector('[data-testid=dias-criticos]') || { innerText: 'SEM FAIXA' }).innerText.slice(0, 200)"))
confere("os grupos com saldo negativo ganham selo, 'negativo' escrito e a marca da linha", bool(js("document.querySelectorAll('main tbody tr[data-critico=sim]').length > 0")) and "saldo negativo" in "\n".join(linhas).lower() and "(negativo)" in "\n".join(linhas), "\n".join(linhas)[:200])
confere("o botao do agrupamento Mes esta marcado", bool(js("(() => { const a = document.querySelector('nav[aria-label=\"Agrupamento do fluxo de caixa\"] a[aria-current=page]'); return !!a && a.innerText.trim() === 'Mês'; })()")))
confere("o seletor Empresa mostra a Fx Alfa", bool(js("(() => { const t = document.getElementById('filtro-empresa'); return !!t && t.innerText.includes('Fx Alfa'); })()")), js("(document.getElementById('filtro-empresa') || { innerText: 'SEM SELETOR' }).innerText"))
clicou = js("(() => { const a = Array.from(document.querySelectorAll('nav[aria-label=\"Agrupamento do fluxo de caixa\"] a')).find(x => x.innerText.trim() === 'Semana'); if (!a) return false; a.click(); return true; })()")
confere("clica em Semana", clicou is True)
f_sem = fluxo("semana", empresa=ALFA_ID)
confere("a tela de semanas mantem periodo e empresa e mostra uma linha por semana da API", bool(esperar(lambda: len(linhas_do_fluxo()) == len(f_sem["groups"]), 60)) and "agrupar=semana" in js("location.search") and ("empresa=" + ALFA_ID) in js("location.search") and ("de=" + iso(DE)) in js("location.search"), [len(linhas_do_fluxo()), len(f_sem["groups"]), js("location.search")])
confere("por semana: o saldo final da ultima linha e o da API", brl(f_sem["groups"][-1]["closing_balance"]) in (linhas_do_fluxo() or [""])[-1], (linhas_do_fluxo() or [""])[-1])
ir(url_do_fluxo("trimestre", ALFA_ID))
f_tri = fluxo("trimestre", empresa=ALFA_ID)
confere("por trimestre: uma linha por trimestre da API", bool(esperar(lambda: len(linhas_do_fluxo()) == len(f_tri["groups"]), 60)), [len(linhas_do_fluxo()), len(f_tri["groups"])])
ir(url_do_fluxo("mes"))
confere("sem empresa na URL a tela mostra o saldo inicial de todas as empresas, nao o da Alfa", esperar(lambda: secao_fluxo("true"), 60) is True and not tem("Saldo inicial (antes de " + DE.strftime("%d/%m/%Y") + "): R$ 7.000,00"), texto_do_main(500))

# --- 3 ---------------------------------------------------------------------------------
passo("3. Antecedencia: 2 gera tres meses, e voltar para 0 nao apaga")
M0 = HOJE.replace(day=1)
ir("/emporio/financeiro/pagar?aba=fixas")
confere("a aba Despesas fixas abre com a Fx Internet", esperar(lambda: "Fx Internet" in linha_da_despesa("Fx Internet"), 90), texto_do_main(300))
abre = abrir_painel_com(lambda: botao_do_main("Nova despesa fixa"))
confere("o painel Nova despesa fixa abre", abre)
confere("preenche o nome", preenche_ok("Nome", "Fx Condominio"))
confere("preenche o valor", preenche_ok("Valor por mês", "1000,00"))
confere("preenche o dia do vencimento (25)", preenche_ok("Dia do vencimento", "25"))
confere("antes do criterio automatico o campo de antecedencia nao existe", "Gerar com antecedência" not in painel_texto(), painel_texto()[-300:])
confere("escolhe Por area (m2)", escolher("Dividir entre as lojas", "Por área (m²)") is True)
confere("com o criterio automatico o campo de antecedencia aparece", "Gerar com antecedência (meses)" in painel_texto(), painel_texto()[-400:])
confere("preenche a antecedencia 2", preenche_ok("Gerar com antecedência (meses)", "2"))
# Onda 2 (C160): a despesa fixa a pagar exige o destinatario; aqui, um nome livre.
confere("escolhe o Destinatario Outros", escolher("Destinatário", "Outros") is True)
confere("preenche o nome de quem recebe", preenche_ok("Nome de quem recebe", "Fx Sindico"))
enviar_painel()
confere("o painel fechou (despesa gravada)", esperar(lambda: not painel_aberto(), 60), erro_do_campo("Nome") or erro_do_campo("Valor por mês") or erro_do_campo("Gerar com antecedência (meses)"))
cond = esperar(lambda: (lambda m: m if m and m.get("months_ahead") == 3 else None)(modelo("Fx Condominio")), 60)
confere("a API tem a Fx Condominio com 3 meses gerados (o do mes e os dois seguintes)", bool(cond) and cond.get("generated_until") == aaaa_mm(mais_meses(M0, 2)), [(cond or {}).get("months_ahead"), (cond or {}).get("generated_until")])
COND_ID = (cond or {}).get("id", "")
confere("a lista mostra 'Gerada com 2 meses de antecedencia'", esperar(lambda: "Gerada com 2 meses de antecedência" in linha_da_despesa("Fx Condominio"), 40), linha_da_despesa("Fx Condominio"))

abre = abrir_painel_com(lambda: botao_da_linha("Fx Condominio", "Editar"))
confere("o painel Editar abre", abre)
confere("a antecedencia vem preenchida com 2", js("(() => { const l = Array.from(document.querySelectorAll('[role=dialog] label')).find(x => x.innerText.replace('*','').trim() === 'Gerar com antecedência (meses)'); const el = l && document.getElementById(l.htmlFor); return el ? el.value : ''; })()") == "2")
confere("preenche a antecedencia 0", preenche_ok("Gerar com antecedência (meses)", "0"))
enviar_painel()
confere("o painel fechou (antecedencia salva)", esperar(lambda: not painel_aberto(), 60), erro_do_campo("Gerar com antecedência (meses)"))
confere("a lista deixa de falar de antecedencia", esperar(lambda: "antecedência" not in linha_da_despesa("Fx Condominio"), 40), linha_da_despesa("Fx Condominio"))
time.sleep(3)
cond = modelo("Fx Condominio")
confere("voltar para 0 nao apaga nada: continuam 3 meses gerados", (cond or {}).get("months_ahead") == 3 and (cond or {}).get("generated_until") == aaaa_mm(mais_meses(M0, 2)), [(cond or {}).get("months_ahead"), (cond or {}).get("generated_until")])

# --- 4 ---------------------------------------------------------------------------------
passo("4. Review Focus 4: Mudar valor lista as abertas, trava a paga, Aplicar muda so a escolhida")
ocorr_antes = lista_da_api("/api/v1/emporio/fixed-expenses/" + INTERNET_ID + "/amount-changes")
confere("a Fx Internet ainda nao tem mudanca de valor", ocorr_antes == [], ocorr_antes)
abre = abrir_painel_com(lambda: botao_da_linha("Fx Internet", "Mudar valor"))
confere("o painel Mudar valor abre", abre)
painel = painel_texto()
confere("o painel traz o valor de hoje (R$ 200,00) e o campo Vale a partir de", "Hoje: " + brl(200) in painel and "Vale a partir de" in painel and "Motivo" in painel, painel[:400])
enviar_painel()
confere("enviar vazio recusa o novo valor embaixo do campo", esperar(lambda: erro_do_campo("Novo valor por mês") != "", 20), erro_do_campo("Novo valor por mês"))
confere("e recusa o motivo no campo dele", erro_do_campo("Motivo") != "", erro_do_campo("Motivo"))
confere("preenche o novo valor", preenche_ok("Novo valor por mês", "250,00"))
confere("preenche o motivo", preenche_ok("Motivo", "Reajuste do contrato"))
enviar_painel()
confere("o painel de mudancas abre sozinho com a mudanca registrada", bool(esperar(lambda: "A partir de " + mm_aaaa(M0) + ": " + brl(250) in painel_texto(), 60)), painel_texto()[:300])
painel = painel_texto()
muds = lista_da_api("/api/v1/emporio/fixed-expenses/" + INTERNET_ID + "/amount-changes")
ocs = (muds[-1].get("occurrences") if muds else []) or []
travadas = [o for o in ocs if o.get("locked")]
abertas = [o for o in ocs if o.get("needs_apply")]
confere("a API: 12 ocorrencias, 1 travada (a do mes, paga) e 11 abertas a aplicar", len(ocs) == 12 and len(travadas) == 1 and len(abertas) == 11 and travadas[0]["period"][:7] == aaaa_mm(M0), [len(ocs), len(travadas), len(abertas)])
confere("a tela marca a do mes como 'nao alterada: ja tem pagamento'", "não alterada: já tem pagamento" in painel, painel[:600])
confere("a tela tem 11 botoes Aplicar", js("Array.from(document.querySelectorAll('[role=dialog] button')).filter(b => b.innerText.trim() === 'Aplicar').length") == 11, js("Array.from(document.querySelectorAll('[role=dialog] button')).filter(b => b.innerText.trim() === 'Aplicar').length"))
confere("a linha travada nao tem botao Aplicar", js("(() => { const li = Array.from(document.querySelectorAll('[role=dialog] li')).find(x => x.innerText.includes('não alterada') && !x.querySelector('li')); return !!li && !Array.from(li.querySelectorAll('button')).some(b => b.innerText.trim() === 'Aplicar'); })()") is True)
confere("a linha aberta mostra 'R$ 200,00 para R$ 250,00'", (brl(200) + " para " + brl(250)) in painel, painel[:600])
M1 = mais_meses(M0, 1)
clicou = js("(() => { const li = Array.from(document.querySelectorAll('[role=dialog] li')).find(x => x.innerText.includes(" + repr(LOJA + ", " + mm_aaaa(M1)) + ") && x.querySelector('button')); const b = li && Array.from(li.querySelectorAll('button')).find(x => x.innerText.trim() === 'Aplicar'); if (!b) return false; b.click(); return true; })()")
confere("clica em Aplicar na linha do mes seguinte", clicou is True)
def depois_do_aplicar():
    m = lista_da_api("/api/v1/emporio/fixed-expenses/" + INTERNET_ID + "/amount-changes")
    o = (m[-1].get("occurrences") if m else []) or []
    return o if len([x for x in o if x.get("needs_apply")]) == 10 else None
ocs = esperar(depois_do_aplicar, 60) or []
confere("a API: so a escolhida mudou (10 abertas, e a do mes seguinte em R$ 250,00)", len(ocs) == 12 and [o["current_amount"] for o in ocs if o["period"][:7] == aaaa_mm(M1)] == [250], [(o["period"][:7], o["current_amount"], o["needs_apply"]) for o in ocs][:4])
confere("as outras abertas seguem em R$ 200,00 e a paga tambem", all(o["current_amount"] == 200 for o in ocs if o["period"][:7] not in (aaaa_mm(M1),)), [(o["period"][:7], o["current_amount"]) for o in ocs])
confere("a tela passa a mostrar a escolhida 'ja esta com o valor novo' e 10 botoes Aplicar", bool(esperar(lambda: "já está com o valor novo" in painel_texto() and js("Array.from(document.querySelectorAll('[role=dialog] button')).filter(b => b.innerText.trim() === 'Aplicar').length") == 10, 40)), painel_texto()[:300])
travada_id = travadas[0]["occurrence_id"] if travadas else ""
r = api("POST", "/api/v1/emporio/fixed-expenses/" + INTERNET_ID + "/amount-changes/apply", {"occurrence_id": travada_id})
confere("aplicar na conta paga recusa 409 OCCURRENCE_HAS_PAYMENT (nada gravado)", r["status"] == 409 and ((r["body"] or {}).get("error") or {}).get("code") == "OCCURRENCE_HAS_PAYMENT", r)
fechar_painel()

# O mes que nasce depois ja nasce com o valor novo: a Fx Condominio (3 meses gerados) muda de valor a partir de M+2,
# e depois a antecedencia sobe para 5.
M2 = mais_meses(M0, 2)
M3 = mais_meses(M0, 3)
ir("/emporio/financeiro/pagar?aba=fixas")
esperar(lambda: "Fx Condominio" in linha_da_despesa("Fx Condominio"), 90)
abre = abrir_painel_com(lambda: botao_da_linha("Fx Condominio", "Mudar valor"))
confere("o painel Mudar valor da Fx Condominio abre", abre)
confere("preenche o novo valor (1.200,00)", preenche_ok("Novo valor por mês", "1200,00"))
confere("escolhe a vigencia M+2 (" + rotulo_mes(M2) + ")", escolher("Vale a partir de", rotulo_mes(M2)) is True)
confere("preenche o motivo", preenche_ok("Motivo", "Reajuste do condominio"))
enviar_painel()
confere("o painel de mudancas abre sozinho", bool(esperar(lambda: "A partir de " + mm_aaaa(M2) + ": " + brl(1200) in painel_texto(), 60)), painel_texto()[:300])
painel = painel_texto()
confere("a ocorrencia de M+2 (ja gerada) pede Aplicar ('X para Y'); M+3 ainda nao existe", (LOJA + ", " + mm_aaaa(M2)) in painel and " para R$ " in painel and "Aplicar" in painel and (", " + mm_aaaa(M3)) not in painel, painel[:500])
fechar_painel()
abre = abrir_painel_com(lambda: botao_da_linha("Fx Condominio", "Editar"))
confere("o painel Editar da Fx Condominio abre", abre)
confere("preenche a antecedencia 5", preenche_ok("Gerar com antecedência (meses)", "5"))
enviar_painel()
confere("o painel fechou (antecedencia 5)", esperar(lambda: not painel_aberto(), 60), erro_do_campo("Gerar com antecedência (meses)"))
cond = esperar(lambda: (lambda m: m if m and m.get("months_ahead") == 6 else None)(modelo("Fx Condominio")), 60)
confere("a API: 6 meses gerados (do mes ate M+5)", bool(cond) and cond.get("generated_until") == aaaa_mm(mais_meses(M0, 5)), [(cond or {}).get("months_ahead"), (cond or {}).get("generated_until")])
muds = lista_da_api("/api/v1/emporio/fixed-expenses/" + COND_ID + "/amount-changes")
ocs = (muds[-1].get("occurrences") if muds else []) or []
da_loja = {o["period"][:7]: o for o in ocs if o.get("establishment_name") == LOJA}
confere("a API: M+2 gerada antes pede Aplicar; M+3, M+4 e M+5 nasceram com o valor novo (nada a aplicar)", da_loja.get(aaaa_mm(M2), {}).get("needs_apply") is True and all(da_loja.get(aaaa_mm(mais_meses(M0, k)), {}).get("needs_apply") is False for k in (3, 4, 5)), {k: (v["current_amount"], v["new_amount"], v["needs_apply"]) for k, v in da_loja.items()})
abre = abrir_painel_com(lambda: botao_da_linha("Fx Condominio", "Mudanças de valor"))
confere("o painel das mudancas reabre pelo botao da linha", abre)
# Com varias lojas na conta (a area divide entre todas), cada loja tem as suas ocorrencias: contam-se pela API.
novas_api = len([o for o in ocs if o["period"][:7] >= aaaa_mm(M3) and o["needs_apply"] is False])
aplicar_api = len([o for o in ocs if o["needs_apply"] is True])
confere("a tela mostra tantos 'ja esta com o valor novo' quanto a API (M+3 a M+5, uma por loja) e o Aplicar so de M+2", novas_api >= 3 and aplicar_api >= 1 and esperar(lambda: painel_texto().count("já está com o valor novo") == novas_api and js("Array.from(document.querySelectorAll('[role=dialog] button')).filter(b => b.innerText.trim() === 'Aplicar').length") == aplicar_api, 40) is True, [novas_api, aplicar_api, painel_texto().count("já está com o valor novo")])
fechar_painel()
alvo = da_loja.get(aaaa_mm(M3), {})
dia_m3 = datetime.date(M3.year, M3.month, 25)
f_longe = dados("/api/v1/emporio/finance/cash-flow?de=" + iso(HOJE) + "&ate=" + iso(dia_m3) + "&agrupar=dia&company_id=" + ALFA_ID) or {}
d_m3 = next((d for d in f_longe.get("days", []) if d["date"] == iso(dia_m3)), {})
confere("o fluxo projetado de M+3 (dia 25) ja usa o valor novo da Condominio", alvo.get("new_amount") is not None and d_m3.get("outflow") == alvo.get("new_amount") and d_m3.get("outflow", 0) > 0, [d_m3, alvo.get("new_amount")])

# --- 5 ---------------------------------------------------------------------------------
passo("5. Review Focus 5: o recorrente a receber com devedor 'outro' aparece no A receber e no fluxo, e nunca como venda")
vencimento = HOJE + datetime.timedelta(days=5)
# A base do saldo e lida aqui, e nao no passo 1: a "Fx Condominio" (dia 25), criada no meio do roteiro, cai entre
# hoje e hoje+5 conforme o dia do mes e mudaria o saldo por conta propria.
base_dias = {d["date"]: d for d in fluxo("dia", de=HOJE, ate=HOJE + datetime.timedelta(days=10), empresa=ALFA_ID).get("days", [])}
saldo_antes = base_dias.get(iso(vencimento), {}).get("closing_balance")
vendas_antes = lista_da_api("/api/v1/emporio/sales?establishment_id=" + LOJA_ID)
ir("/emporio/financeiro/pagar?aba=fixas")
esperar(lambda: "Fx Internet" in linha_da_despesa("Fx Internet"), 90)
abre = abrir_painel_com(lambda: botao_do_main("Novo recorrente a receber"))
confere("o painel Novo recorrente a receber abre", abre)
painel = painel_texto()
confere("o painel traz o Tipo A receber, o subcentro de receita e a frase 'Nao gera venda'", "Tipo" in painel and "Subcentro de receita" in painel and "Não gera venda" in painel, painel[:500])
confere("o devedor padrao e Cliente do Emporio (campo Cliente aparece)", "Cliente" in painel and "Nome de quem deve" not in painel, painel[:600])
enviar_painel()
confere("enviar vazio recusa o cliente embaixo do campo dele", esperar(lambda: erro_do_campo("Cliente") != "", 20), erro_do_campo("Cliente"))
confere("e recusa o subcentro de receita no campo dele", erro_do_campo("Subcentro de receita") != "", erro_do_campo("Subcentro de receita"))
confere("preenche o nome", preenche_ok("Nome", "Fx Aluguel Barraca"))
confere("escolhe o devedor Outro", escolher("Quem vai pagar", "Outro (nome livre)") is True)
enviar_painel()
confere("sem o nome de quem deve a recusa cai no campo dele", esperar(lambda: erro_do_campo("Nome de quem deve") != "", 20), erro_do_campo("Nome de quem deve"))
confere("preenche o nome de quem deve", preenche_ok("Nome de quem deve", "Fx Barraca do Ze"))
confere("escolhe o subcentro de receita", escolher_subcentro("Subcentro de receita", "Receitas a classificar") is True, painel_texto()[:300])
confere("preenche o valor (900,00)", preenche_ok("Valor por mês", "900,00"))
confere("preenche o dia do vencimento (hoje+5)", preenche_ok("Dia do vencimento", str(vencimento.day)))
if vencimento.month != HOJE.month:
    confere("escolhe o mes de inicio " + rotulo_mes(vencimento), escolher("Começa em", rotulo_mes(vencimento)) is True)
confere("a loja Fx Alfa Loja recebe 100%", preenche_ok(LOJA, "100"))
enviar_painel()
confere("o painel fechou (recorrente gravado)", esperar(lambda: not painel_aberto(), 60), erro_do_campo("Nome") or erro_do_campo("Cliente") or erro_do_campo("Nome de quem deve") or erro_do_campo("Subcentro de receita") or erro_do_campo("Valor por mês") or erro_do_campo(LOJA))
rec = esperar(lambda: modelo("Fx Aluguel Barraca"), 40)
confere("a API tem o modelo a receber, devedor 'Fx Barraca do Ze', sem cliente", bool(rec) and rec.get("kind") == "receber" and rec.get("other_name") == "Fx Barraca do Ze" and not rec.get("customer_name"), rec)
confere("a lista traz o selo A receber e 'Quem paga: Fx Barraca do Ze'", esperar(lambda: "A receber" in linha_da_despesa("Fx Aluguel Barraca") and "Quem paga: Fx Barraca do Ze" in linha_da_despesa("Fx Aluguel Barraca"), 40), linha_da_despesa("Fx Aluguel Barraca"))
confere("o recorrente tem 12 meses gerados", (rec or {}).get("months_ahead") == 12, (rec or {}).get("months_ahead"))

abre = abrir_painel_com(lambda: botao_da_linha("Fx Aluguel Barraca", "Editar"))
confere("o painel Editar do recorrente abre", abre)
painel = painel_texto()
confere("o Tipo vira so leitura (A receber) e o devedor atual aparece em Manter", "A receber" in painel and "O tipo não muda depois de criado." in painel and "Manter: Fx Barraca do Ze" in painel, painel[:500])
fechar_painel()

ir("/emporio/financeiro/receber")
confere("o A receber lista a conta do recorrente com o devedor 'Fx Barraca do Ze'", bool(esperar(lambda: tem("Fx Barraca do Ze"), 90)), texto_do_main(500))
f_rec = fluxo("dia", de=HOJE, ate=HOJE + datetime.timedelta(days=10), empresa=ALFA_ID)
dias_rec = {d["date"]: d for d in f_rec.get("days", [])}
confere("o fluxo projetado mostra os R$ 900,00 a receber em hoje+5 (antes era zero)", dias_rec.get(iso(vencimento), {}).get("inflow") == 900, dias_rec.get(iso(vencimento)))
confere("o saldo de hoje+5 subiu R$ 900,00 sobre o de antes do recorrente", saldo_antes is not None and round(dias_rec.get(iso(vencimento), {}).get("closing_balance", 0) - saldo_antes, 2) == 900, [dias_rec.get(iso(vencimento), {}).get("closing_balance"), saldo_antes])
vendas_depois = lista_da_api("/api/v1/emporio/sales?establishment_id=" + LOJA_ID)
confere("nenhuma venda nasceu na Fx Alfa Loja (a lista de vendas nao mudou)", len(vendas_depois) == len(vendas_antes) == 0, [len(vendas_antes), len(vendas_depois)])
ir("/emporio/vendas")
confere("a tela de Vendas nao cita o recorrente", esperar(lambda: tem("Vendas") and not tem("Fx Barraca"), 60), texto_do_main(300))

# --- 6 ---------------------------------------------------------------------------------
passo("6. A planilha, a folha para imprimir e o celular")
ir(url_do_fluxo("mes", ALFA_ID))
esperar(lambda: secao_fluxo("true"), 90)
href_csv = secao_fluxo("(Array.from(s.querySelectorAll('a')).find(a => a.innerText.trim() === 'Baixar planilha') || { getAttribute: () => null }).getAttribute('href')")
href_pdf = secao_fluxo("(Array.from(s.querySelectorAll('a')).find(a => a.innerText.trim() === 'Imprimir ou salvar em PDF') || { getAttribute: () => null }).getAttribute('href')")
confere("o href da planilha leva periodo, agrupamento, empresa e format=csv", bool(href_csv) and href_csv.startswith("/api/v1/emporio/finance/cash-flow?") and "agrupar=mes" in href_csv and ("company_id=" + ALFA_ID) in href_csv and "format=csv" in href_csv and ("de=" + iso(DE)) in href_csv, href_csv)
arq = baixar(href_csv or "/api/v1/emporio/finance/cash-flow?format=csv")
f_mes = fluxo("mes", empresa=ALFA_ID)
linhas_csv = [l for l in arq["texto"].replace("﻿", "").split("\r\n") if l != ""]
confere("a planilha: text/csv com BOM e nome fluxo-*.csv", arq["status"] == 200 and (arq["ct"] or "").startswith("text/csv") and arq["bom"] == [239, 187, 191] and 'attachment; filename="' in (arq["cd"] or ""), [arq["status"], arq["ct"], arq["cd"], arq["bom"]])
confere("a planilha: cabecalho com ';' e uma linha por grupo (mais o cabecalho)", len(linhas_csv) >= len(f_mes["groups"]) + 1 and ";" in linhas_csv[0] and "Entradas" in linhas_csv[0], [len(linhas_csv), len(f_mes["groups"]), linhas_csv[:1]])
confere("a planilha: valores com virgula decimal (o saldo final do ultimo grupo)", any((format(abs(f_mes["groups"][-1]["closing_balance"]), ".2f").replace(".", ",")) in l for l in linhas_csv), linhas_csv[-2:])
confere("o href de imprimir leva o tipo fluxo, o periodo, o agrupamento e a empresa", bool(href_pdf) and href_pdf.startswith("/emporio/imprimir/relatorio/fluxo?") and ("de=" + iso(DE)) in href_pdf and "agrupar=mes" in href_pdf and ("empresa=" + ALFA_ID) in href_pdf, href_pdf)
ir(href_pdf)
folha = texto_do_main(6000)
confere("a folha A4: titulo, 'Fx Alfa', o periodo por mes e a data de emissao", "Fluxo de caixa" in folha and ALFA in folha and ("Fluxo de " + DE.strftime("%d/%m/%Y") + " a " + ATE.strftime("%d/%m/%Y") + ", por mês") in folha and "Emitido em" in folha, folha[:500])
folha_min = folha.lower()
confere("a folha A4 traz as colunas de saldo, o saldo final da primeira linha e o negativo escrito", "saldo inicial" in folha_min and "menor saldo" in folha_min and "maior saldo" in folha_min and brl(f_mes["groups"][0]["closing_balance"]) in folha and "(negativo)" in folha, folha[:1500])
n_crit = len(f_mes.get("critical_dates", []))
confere("a folha A4 lista os dias criticos (so 30 vao no texto) e diz 'e mais N'", n_crit > 30 and ("Dias com saldo negativo (" + str(n_crit) + ")") in folha and ("e mais " + str(n_crit - 30)) in folha, [n_crit, folha[300:900]])
confere("a folha tem o botao Imprimir (nada imprime sozinho)", bool(js("Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim() === 'Imprimir')")))

cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=3, mobile=True)
ir(url_do_fluxo("dia", ALFA_ID))
esperar(lambda: secao_fluxo("true"), 90)
sem_rolagem("O Fluxo de caixa (por dia, 66 linhas)")
confere("a tabela de 7 colunas rola dentro do proprio quadro, nao na pagina", secao_fluxo("(() => { const t = s.querySelector('table'); const c = t && t.parentElement; return !!c && c.scrollWidth > c.clientWidth; })()") is True)
confere("os botoes de agrupamento tem altura de toque (44 px)", bool(js("Array.from(document.querySelectorAll('nav[aria-label=\"Agrupamento do fluxo de caixa\"] a')).every(a => a.getBoundingClientRect().height >= 43)")))
ir("/emporio/financeiro/pagar?aba=fixas")
esperar(lambda: "Fx Internet" in linha_da_despesa("Fx Internet"), 90)
sem_rolagem("As Despesas fixas")
abre = abrir_painel_com(lambda: botao_da_linha("Fx Internet", "Mudar valor"))
confere("no celular o painel Mudar valor abre e cabe na tela", abre and (js("document.querySelector('[role=dialog]').getBoundingClientRect().width") or 999) <= 390, js("document.querySelector('[role=dialog]') && document.querySelector('[role=dialog]').getBoundingClientRect().width"))
fechar_painel()
abre = abrir_painel_com(lambda: botao_da_linha("Fx Internet", "Mudanças de valor"))
confere("no celular o painel das mudancas abre com o historico", abre and "A partir de " + mm_aaaa(M0) in painel_texto(), painel_texto()[:200])
sem_rolagem("O painel das mudancas")
cdp("Emulation.clearDeviceMetricsOverride")

# Com "Fx Alfa" e "Fx Beta" ativas a conta do owner fica com tres empresas, e os outros cenarios recusam a loja nova.
passo("Fim. Limpa o cenario: a conta do owner volta a ter uma empresa so")
limpeza = subprocess.run("npx tsx scripts/_cenario-emporio-fluxo-e-recorrentes.ts --limpar", shell=True, capture_output=True, text=True, timeout=180)
confere("o cenario do fluxo foi limpo (sem as empresas Fx ativas)", limpeza.returncode == 0, (limpeza.stdout or "")[-200:] + (limpeza.stderr or "")[-300:])

fim()
