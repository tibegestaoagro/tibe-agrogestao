# Validacao viva do aviso "O Meu Empório mudou de endereço" (recurso `emporio_mudou`).
# O master admin liga pelo cartao da conta; a equipe e o Dono veem o aviso em toda
# porta do Empório, a API recusa, e desligar devolve tudo.
#
# cenario: scripts/_cenario-emporio-f6b.ts
# sessao: owner owner@example.com
# sessao: gestor1 f6b-gestor1@teste.local
# sessao: vendedor1 f6b-vendedor1@teste.local
# sessao-plataforma: plat

DETALHE = "/plataforma/tenants/" + tenant("owner")
NOVO = "https://emporio.tibeassistente.com.br"
NOME = "Empório no sistema próprio"


def linha():
    return (js("(() => { const p = Array.from(document.querySelectorAll('section p')).find(x => x.innerText.trim() === '" + NOME + "'); return p ? p.closest('div.py-3').innerText : 'SEM LINHA'; })()") or "").replace("\n", " | ")


def botao(rotulo):
    return js("(() => { const p = Array.from(document.querySelectorAll('section p')).find(x => x.innerText.trim() === '" + NOME + "'); const b = p && Array.from(p.closest('div.py-3').querySelectorAll('button')).find(x => x.innerText.trim() === '" + rotulo + "'); if (!b) return false; b.click(); return true; })()")


def mudar(ligar):
    entrar("plat")
    ir(DETALHE)
    alvo = "Fechado no Tibé" if ligar else "Aberto no Tibé"
    if alvo in linha():
        return
    botao("Ligar" if ligar else "Desligar")
    time.sleep(0.5)
    botao("Ligar" if ligar else "Sim, desligar")
    esperar(lambda: alvo in linha())


def aviso():
    titulo = js("(document.querySelector('h1') || {innerText: ''}).innerText") or ""
    links = js("Array.from(document.querySelectorAll('main a')).map(a => a.getAttribute('href'))") or []
    return js("location.pathname") == "/emporio-mudou" and titulo.strip() == "O Meu Empório mudou de endereço" and NOVO in links


passo("0. Aberto: nada muda para quem usa")
mudar(False)
confere("o cartao mostra Aberto no Tibé", "Aberto no Tibé" in linha(), linha()[:160])
entrar("vendedor1")
confere("o Vendedor abre o Empório", ir("/emporio") == "/emporio" and not eh_404())
confere("a pagina do aviso nao existe para ele: volta ao Empório", ir("/emporio-mudou") == "/emporio")

passo("1. Ligar pelo cartao da Plataforma")
mudar(True)
confere("o cartao mostra Fechado no Tibé", "Fechado no Tibé" in linha(), linha()[:160])

passo("2. Toda porta do Empório leva ao aviso")
for quem, portas in [
    ("vendedor1", ["/meu-dia", "/emporio", "/emporio/vender", "/emporio/caixa", "/dashboard", "/emporio/imprimir/estoque", "/calculadoras"]),
    ("gestor1", ["/meu-dia", "/emporio", "/emporio/estoque", "/emporio/vendas"]),
    ("owner", ["/emporio", "/emporio/financeiro", "/emporio/equipe"]),
]:
    entrar(quem)
    for p in portas:
        ir(p)
        esperar(aviso)
        confere(quem + " em " + p + " ve o aviso", aviso(), js("location.pathname"))
    confere(quem + ": a API recusa", status_api("/api/v1/emporio/establishments") == 403, status_api("/api/v1/emporio/establishments"))

passo("3. O Dono continua no resto do Tibé")
confere("o aviso oferece continuar no Tibé", "/dashboard" in (js("Array.from(document.querySelectorAll('main a')).map(a => a.getAttribute('href'))") or []))
confere("o Painel abre", ir("/dashboard") == "/dashboard" and not eh_404())
ir("/meu-dia")
confere("o Meu Dia mostra ao Dono o endereço novo", js("location.pathname") == "/meu-dia" and NOVO in (js("Array.from(document.querySelectorAll('main a')).map(a => a.getAttribute('href'))") or []))
abrir_grupo("Meu Empório")
confere("o menu nao tem o Empório", "/emporio" not in menu(), menu())

passo("4. Desligar reabre")
mudar(False)
entrar("vendedor1")
confere("o Vendedor volta a abrir o Vender", ir("/emporio/vender") == "/emporio/vender" and not eh_404())
confere("a API volta", status_api("/api/v1/emporio/establishments") == 200)
