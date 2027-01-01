# Validacao viva do cliente editado na venda (Q701, Q702), D19 do plano
# docs/superpowers/plans/2026-12-31-emporio-reuniao-29-12.md.
#
# cenario: scripts/_cenario-emporio-cliente-editado.ts
# sessao: dono ce-dono@teste.local
import json
import os
import tempfile

with open(os.path.join(tempfile.gettempdir(), "tibe-cliente-editado", "dados.json"), encoding="utf-8") as f:
    D = json.load(f)

MARIA, CORRIGIDA = "CE Maria Compradora", "CE Maria Corrigida"


def t(expr):
    return (js(expr) or "").replace(chr(160), " ")


def pagina():
    return t("(document.querySelector('main') || document.body).innerText")


def painel():
    return t("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()")


def quadro():
    return escolhido()


def tem_editar():
    return bool(js("!!document.querySelector('main button[aria-label=\"Editar cliente\"]')"))


def tem_trocar():
    return bool(js("!!document.querySelector('main button[aria-label=\"Trocar cliente\"]')"))


def abrir_editar():
    """Clica em 'Editar cliente' ate o painel vir preenchido."""
    fim_em = time.time() + 60
    while time.time() < fim_em:
        if not painel_aberto():
            if not js("(() => { const b = document.querySelector('main button[aria-label=\"Editar cliente\"]'); if (!b) return false; b.click(); return true; })()"):
                return False
        if esperar(lambda: "Salvar cliente" in painel() and (valor("Nome") or "") != "", 8):
            time.sleep(0.8)
            return True
    return False


def valor(rotulo):
    return js("(() => { const raiz = document.querySelector('[role=dialog]'); if (!raiz) return null; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); const el = l && document.getElementById(l.htmlFor); return el ? el.value : null; })()")


def foco_em(rotulo):
    return bool(js("(() => { const raiz = document.querySelector('[role=dialog]'); if (!raiz) return false; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + "); return !!l && document.activeElement === document.getElementById(l.htmlFor); })()"))


def valor_aria(aria):
    return js("(() => { const i = document.querySelector('input[aria-label=\"" + aria + "\"]'); return i ? i.value : null; })()")


def preencher_aria(aria, v):
    return js("(() => { const el = document.querySelector('input[aria-label=\"" + aria + "\"]'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(v) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def vendedor_marcado():
    # Para o dono o campo e uma busca (o grupo de radios e do Caixa): o texto do gatilho e o escolhido.
    return t("(() => { const g = " + _gatilho_do_campo("Vendedor (opcional)") + "; return g ? g.innerText : ''; })()").strip()


def entrega():
    """[pedido para entrega marcado, rotulo do radio de endereco marcado]"""
    return js("(() => { const c = Array.from(document.querySelectorAll('main label')).find(x => x.innerText.trim() === 'Pedido para entrega'); const r = document.querySelector('main input[type=radio][value=principal]'); return [!!(c && c.querySelector('input').checked), r && r.checked ? r.closest('label').innerText.replace(/\\u00a0/g, ' ') : '']; })()")


def estado_da_venda():
    return {
        "quantidade": valor_aria("Quantidade do item 1"),
        "dinheiro": valor_aria("Valor em Dinheiro (R$)"),
        "vendedor": vendedor_marcado(),
        "entrega": entrega()[0],
        "endereco_principal_marcado": entrega()[1] != "",
    }


def largura(px, altura=900):
    cdp("Emulation.setDeviceMetricsOverride", width=px, height=altura, deviceScaleFactor=1, mobile=px < 700)
    time.sleep(1.2)


largura(1280)
entrar("dono")

passo("1. Vender: cliente, item, pagamento, vendedor e pedido para entrega")
ir("/emporio/vender")
confere("o balcao abre", "Fechar a venda" in pagina(), pagina()[:200])
confere("escolhe a cliente Maria", escolher_cliente(MARIA) is True, quadro())
confere("busca o produto", preencher_aria("Buscar produto", "CE") != "SEM CAMPO")
confere("adiciona o produto", esperar(lambda: js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.includes('CE Ração') && x.innerText.includes('Adicionar')); if (!b) return false; b.click(); return true; })()"), 20))
confere("quantidade 2", esperar(lambda: preencher_aria("Quantidade do item 1", "2") == "2", 15))
confere("pagamento em dinheiro", clicar("+ Dinheiro"))
confere("valor 40", esperar(lambda: preencher_aria("Valor em Dinheiro (R$)", "40") != "SEM CAMPO", 15))
confere("escolhe o vendedor", escolher("Vendedor (opcional)", "CE Vendedor") is True, vendedor_marcado())
confere("marca Pedido para entrega", marcar("Pedido para entrega") is True)
confere("o endereco principal aparece com a rua do cadastro", esperar(lambda: "Rua Velha" in pagina(), 30), pagina()[:300])
confere("marca o endereco principal", marcar("Endereço principal:") is True)
time.sleep(1)
antes = estado_da_venda()
print("   estado antes de editar:", antes)
confere("a venda esta montada", antes["quantidade"] == "2" and antes["entrega"] and antes["endereco_principal_marcado"] and "CE Vendedor" in antes["vendedor"] and (antes["dinheiro"] or "").startswith("40"), antes)

passo("2. Editar o cliente: o painel, as recusas e o Enter")
confere("o quadro tem Editar, ao lado de Trocar", tem_editar() and tem_trocar(), quadro())
confere("abre o painel preenchido", abrir_editar(), painel()[:200])
confere("titulo Editar cliente e botao Salvar cliente", "Editar cliente" in painel() and "Salvar cliente" in painel(), painel()[:200])
confere("traz nome, telefone e rua do cadastro", valor("Nome") == MARIA and "".join(c for c in (valor("Telefone") or "") if c.isdigit()) == "38999990001" and valor("Rua") == "Rua Velha", [valor("Nome"), valor("Telefone"), valor("Rua")])
preencher("Telefone", "")
enviar_painel()
confere("telefone apagado: recusa no campo, com foco", bool(esperar(lambda: erro_do_campo("Telefone") != "" and foco_em("Telefone"), 30)), [erro_do_campo("Telefone"), foco_em("Telefone")])
print("   frase do telefone:", erro_do_campo("Telefone"))
preencher("Telefone", "38988887777")
preencher("CPF", "111.444.777-35")
enviar_painel()
confere("CPF de outro cliente: a recusa do servidor cai no campo CPF", bool(esperar(lambda: "CE Pedro Vizinho" in erro_do_campo("CPF"), 30)), [erro_do_campo("CPF"), painel()[:300]])
print("   frase do CPF:", erro_do_campo("CPF"))
preencher("CPF", "529.982.247-25")
preencher("Nome", CORRIGIDA)
preencher("Rua", "Rua Nova")
js("(() => { const d = document.querySelector('[role=dialog]'); const l = Array.from(d.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Rua'); document.getElementById(l.htmlFor).focus(); })()")
confere("o foco esta na Rua", foco_em("Rua"))
press_key("Enter")
confere_quando("Enter salva o cliente: o painel fecha", lambda: not painel_aberto(), 60, lambda: painel()[:300])
time.sleep(2)
confere("o Enter nao fechou a venda", "Venda registrada" not in pagina() and "Fechar a venda" in pagina(), pagina()[:300])

passo("3. A venda continua como estava, com o cadastro novo")
confere_quando("o quadro mostra o nome e o telefone novos", lambda: CORRIGIDA in quadro() and "(38) 98888-7777" in quadro(), 30, quadro)
confere_quando("a escolha do endereco mostra a rua nova", lambda: "Rua Nova" in entrega()[1] and "Rua Velha" not in pagina(), 30, lambda: entrega())
depois = estado_da_venda()
confere("item, pagamento, vendedor e entrega continuam iguais", depois == antes, [antes, depois])
js("(() => { const b = Array.from(document.querySelectorAll('button[type=submit]')).find(x => x.innerText.includes('Fechar a venda')); if (b) b.click(); })()")
confere_quando("a venda fecha", lambda: "Venda registrada" in pagina(), 90, lambda: pagina()[:600])
confere("o resumo cita a cliente com o nome novo", CORRIGIDA in pagina(), pagina()[:600])
vendas = api("GET", "/api/v1/emporio/sales")["body"]["data"]
vendas = vendas if isinstance(vendas, list) else vendas.get("items", [])
venda = api("GET", "/api/v1/emporio/sales/" + vendas[0]["id"])["body"]["data"] if vendas else {}
texto_da_venda = json.dumps(venda, ensure_ascii=False)
confere("a venda gravada e da cliente editada, com a rua nova na entrega", CORRIGIDA in texto_da_venda and "Rua Nova" in texto_da_venda and D["maria"] in texto_da_venda, texto_da_venda[:600])

passo("4. Consumidor final: sem Editar")
ir("/emporio/vender")
confere("o balcao abre no Consumidor final", bool(esperar(lambda: "Consumidor final" in quadro(), 30)), quadro())
confere("Consumidor final: tem Trocar e nao tem Editar", tem_trocar() and not tem_editar(), quadro())

passo("5. Orcamento na Venda: cliente travado, com Editar")
ir("/emporio/vender?orcamento=" + D["orcamentoDaOlga"])
confere_quando("a faixa do orcamento e o cliente aparecem", lambda: "Faturando o orçamento" in pagina() and "Cliente do orçamento" in pagina(), 60, lambda: pagina()[:400])
confere("travado: tem Editar e nao tem Trocar", tem_editar() and not tem_trocar(), quadro())
confere("abre o painel", abrir_editar(), painel()[:200])
preencher("Nome", "CE Olga Corrigida")
enviar_painel()
confere_quando("salvar: o painel fecha e o quadro mostra o nome novo", lambda: not painel_aberto() and "CE Olga Corrigida" in quadro(), 60, lambda: [painel()[:200], quadro()])
confere("a faixa 'Faturando o orçamento' mostra o nome novo", "Cliente CE Olga Corrigida" in pagina() and "CE Olga Orçada" not in pagina(), pagina()[:600])
confere("o cliente segue travado depois de editar", "Cliente do orçamento" in pagina() and not tem_trocar() and tem_editar())

passo("6. Orcamento de cliente arquivado: sem Editar")
ir("/emporio/vender?orcamento=" + D["orcamentoDoSaulo"])
confere_quando("o orcamento carrega com o cliente", lambda: "Cliente do orçamento" in pagina() and "CE Saulo Arquivado" in quadro(), 60, lambda: pagina()[:400])
confere("arquivado: nao tem Editar", not tem_editar(), quadro())

passo("7. Ficha do cliente: Editar abre 'Editar cliente'")
ir("/emporio/clientes/" + D["maria"])
fim_em = time.time() + 60
while time.time() < fim_em and not painel_aberto():
    js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === 'Editar'); if (b) b.click(); })()")
    esperar(painel_aberto, 5)
confere_quando("painel Editar cliente com Salvar cliente", lambda: "Editar cliente" in painel() and "Salvar cliente" in painel(), 30, lambda: painel()[:200])
press_key("Escape")

passo("8. 360 px: o quadro do cliente com Editar e Trocar")
largura(360, 800)
ir("/emporio/vender")
confere("escolhe a cliente", escolher_cliente(CORRIGIDA) is True, quadro())
m = js("[document.documentElement.scrollWidth, window.innerWidth]")
confere("360 px: a pagina nao rola de lado", m[0] <= 360, m)
alvos = js("Array.from(document.querySelectorAll('main button[aria-label=\"Editar cliente\"], main button[aria-label=\"Trocar cliente\"]')).map(b => { const r = b.getBoundingClientRect(); return [b.getAttribute('aria-label'), Math.round(r.width), Math.round(r.height), Math.round(r.left), Math.round(r.right)]; })") or []
print("   alvos [rotulo, larg, alt, esq, dir]:", alvos)
confere("360 px: Editar e Trocar cabem na tela", len(alvos) == 2 and all(a[3] >= 0 and a[4] <= 360 for a in alvos), alvos)
js("document.querySelector('[data-escolhido=cliente]').scrollIntoView({ block: 'center' })")
time.sleep(0.8)
capture_screenshot(os.path.join(tempfile.gettempdir(), "tibe-cliente-editado", "quadro-360.png"))
largura(1280)

fim()
