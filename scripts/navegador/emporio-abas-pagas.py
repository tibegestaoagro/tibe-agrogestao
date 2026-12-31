# Validacao viva das abas Pagas (A pagar) e Recebidas (A receber) do Meu Emporio (Q498, spec
# docs/superpowers/specs/2026-12-14-emporio-abas-pagas-e-recebidas-design.md), pela tela, como Dono:
#
#   1. A pagar: a aba Pagas existe, na ordem Contas, Pagas, Despesas fixas, Vendeu, Pagou, e fica a vista sem rolar
#      a tela (computador 1280 px e celular 360 px)
#   2. clicar em Pagas lista as contas pagas do cenario com o valor e quem pagou; some o bloco "Contas a pagar"
#   3. trocar o periodo mantem a aba e o filtro de quem (a busca por nome)
#   4. o cartao "Pago no periodo" leva a aba (aba=pagas) e ela fica marcada; o link antigo ?ver=pago abre a lista
#   5. A receber: o mesmo com Recebidas (por ultimo), "Recebido no periodo" e ?ver=recebido
#   6. as outras abas e os outros cartoes do A receber nao levam ver=recebido
#
# cenario: scripts/_cenario-emporio-abas-pagas.ts
# sessao: dono ap-dono@teste.local
import re
import urllib.parse

NBSP = chr(160)
PAGAR = "/emporio/financeiro/pagar"
RECEBER = "/emporio/financeiro/receber"

_confere_da_lib = confere


def confere(nome, condicao, detalhe=""):
    _confere_da_lib(nome, condicao, (str(detalhe)[:300].replace("\n", " | ")) if detalhe != "" else "")


def texto_do_main():
    return (js("(document.querySelector('main') || document.body || { innerText: '' }).innerText") or "").replace(NBSP, " ")


def linhas_da_tabela():
    """As linhas de pagamento, sem as de bloco: desde a Q525 (21/12), com Loja: Todas a tabela tem o
    cabecalho de cada loja ("AP Loja · 1 pagamento") e o Total geral, e nenhum dos dois tem data."""
    todas = js("Array.from(document.querySelectorAll('main tbody tr')).map(r => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())") or []
    return [l for l in todas if re.search(r"\d{2}/\d{2}/\d{4}", l) or not (l.startswith("Total geral") or re.search(r" · \d+ (pagamentos?|contas?|títulos?)\b", l))]


def linhas_com(trecho):
    return [l for l in linhas_da_tabela() if trecho in l]


def caminho_e_busca():
    return js("location.pathname + location.search")


def parametros():
    return dict(urllib.parse.parse_qsl(js("location.search").lstrip("?")))


def abas(rotulo_nav):
    """[(rotulo, href, marcada)] das abas da tela, na ordem em que aparecem."""
    return js("Array.from(document.querySelectorAll('main nav[aria-label=' + JSON.stringify(" + repr(rotulo_nav) + ") + '] a')).map(a => [a.innerText.trim(), a.getAttribute('href'), a.getAttribute('aria-current') === 'page'])") or []


def aba_marcada(rotulo_nav):
    return [a[0] for a in abas(rotulo_nav) if a[2]]


def aba_a_vista(rotulo_nav, aba):
    """A aba existe e esta inteira dentro da janela, sem rolar a tela."""
    return js("(() => { const n = document.querySelector('main nav[aria-label=' + JSON.stringify(" + repr(rotulo_nav) + ") + ']'); const a = n && Array.from(n.querySelectorAll('a')).find(x => x.innerText.trim() === " + repr(aba) + "); if (!a) return null; const r = a.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth && window.scrollY === 0; })()")


def clicar_aba(rotulo_nav, aba):
    ok = js("(() => { const n = document.querySelector('main nav[aria-label=' + JSON.stringify(" + repr(rotulo_nav) + ") + ']'); const a = n && Array.from(n.querySelectorAll('a')).find(x => x.innerText.trim() === " + repr(aba) + "); if (!a) return false; a.click(); return true; })()")
    if ok:
        esperar(lambda: aba in aba_marcada(rotulo_nav), 40)
        time.sleep(2)
    return ok


def clicar_cartao(rotulo):
    ok = js("(() => { const a = Array.from(document.querySelectorAll('main section[aria-label=Resumo] a')).find(x => x.innerText.split('\\n')[0].trim() === " + repr(rotulo) + "); if (!a) return false; a.click(); return true; })()")
    time.sleep(3)
    return ok


def hrefs_dos_cartoes():
    return js("Array.from(document.querySelectorAll('main section[aria-label=Resumo] a')).map(a => [a.innerText.split('\\n')[0].trim(), a.getAttribute('href')])") or []


def hrefs_dos_chips():
    return js("Array.from(document.querySelectorAll('main [role=group][aria-label=Período] a')).map(a => a.getAttribute('href'))") or []


def chip(rotulo):
    ok = js("(() => { const a = Array.from(document.querySelectorAll('main [role=group][aria-label=Período] a')).find(x => x.innerText.trim() === " + repr(rotulo) + "); if (!a) return false; a.click(); return true; })()")
    time.sleep(3)
    return ok


def buscar_quem(id_do_campo, termo):
    fim_em = time.time() + 60
    while time.time() < fim_em:
        ok = js("(() => { const el = document.getElementById(" + repr(id_do_campo) + "); if (!el) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + repr(termo) + "); el.dispatchEvent(new Event('input', { bubbles: true })); const b = el.form && Array.from(el.form.querySelectorAll('button')).find(x => x.innerText.trim() === 'Buscar'); if (!b) return false; b.click(); return true; })()")
        if ok and esperar(lambda: "quem=" in caminho_e_busca(), 20):
            break
        time.sleep(1.5)
    time.sleep(3)
    return caminho_e_busca()


def tem_bloco_contas():
    return "Contas a pagar" in texto_do_main()


cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
entrar("dono")

# --- 1. A aba Pagas aparece, sem rolar ------------------------------------------------------------------------------
passo("1. A pagar: a aba Pagas existe, na ordem certa, e fica a vista sem rolar (1280 e 360 px)")
ir(PAGAR)
esperar(lambda: len(abas("Abas do A pagar")) > 0, 60)
ab = abas("Abas do A pagar")
print("   abas:", ab)
confere("as abas sao Contas, Pagas, Despesas fixas, Vendeu, Pagou (nessa ordem)", [a[0] for a in ab] == ["Contas", "Pagas", "Despesas fixas", "Vendeu, Pagou"], ab)
confere("a aba marcada ao abrir e Contas", aba_marcada("Abas do A pagar") == ["Contas"], ab)
confere("1280 px: a aba Pagas esta a vista sem rolar a tela", aba_a_vista("Abas do A pagar", "Pagas") is True, aba_a_vista("Abas do A pagar", "Pagas"))
cdp("Emulation.setDeviceMetricsOverride", width=360, height=740, deviceScaleFactor=2, mobile=True)
ir(PAGAR)
esperar(lambda: len(abas("Abas do A pagar")) > 0, 60)
confere("360 px: a aba Pagas esta a vista sem rolar a tela", aba_a_vista("Abas do A pagar", "Pagas") is True, aba_a_vista("Abas do A pagar", "Pagas"))
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
ir(PAGAR)

# --- 2. Clicar em Pagas ----------------------------------------------------------------------------------------------
passo("2. Clicar em Pagas lista as contas pagas, com valor e quem pagou")
confere("a tela de Contas mostra o bloco 'Contas a pagar'", tem_bloco_contas(), texto_do_main()[:200])
confere("clica na aba Pagas", clicar_aba("Abas do A pagar", "Pagas"))
esperar(lambda: len(linhas_com("AP Cimento")) > 0, 90)
print("   url:", caminho_e_busca(), "| linhas:", linhas_da_tabela())
confere("a URL leva aba=pagas", parametros().get("aba") == "pagas", caminho_e_busca())
confere("a aba Pagas fica marcada", aba_marcada("Abas do A pagar") == ["Pagas"], abas("Abas do A pagar"))
cim = linhas_com("AP Cimento")
fol = linhas_com("AP Folha")
confere("a conta paga mostra o valor e o fornecedor (AP Cimento, R$ 120,00, José Álvaro Materiais)", len(cim) == 1 and "R$ 120,00" in cim[0] and "José Álvaro Materiais" in cim[0], cim)
confere("a folha mostra R$ 800,00 e Maria da Conceição", len(fol) == 1 and "R$ 800,00" in fol[0] and "Maria da Conceição" in fol[0], fol)
confere("a conta ainda aberta (AP Conta aberta) NAO esta na lista de pagas", not linhas_com("AP Conta aberta"), linhas_da_tabela())
confere("some o bloco 'Contas a pagar' (e o Arquivadas) na aba Pagas", not tem_bloco_contas() and "Arquivadas" not in texto_do_main(), texto_do_main()[:300])
confere("a busca 'Fornecedor ou pessoa' existe na aba", bool(js("!!document.getElementById('busca-quem-pago')")))

# --- 3. Trocar o periodo mantem a aba e o filtro de quem ---------------------------------------------------------------
passo("3. Trocar o periodo mantem a aba e o filtro de quem")
buscar_quem("busca-quem-pago", "jose alvaro")
esperar(lambda: not linhas_com("AP Folha") and len(linhas_com("AP Cimento")) > 0, 40)
confere("a busca filtra: so o Cimento do Jose Alvaro", len(linhas_da_tabela()) == 1 and "AP Cimento" in linhas_da_tabela()[0], linhas_da_tabela())
confere("a busca mantem aba=pagas na URL", parametros().get("aba") == "pagas" and parametros().get("quem") == "jose alvaro", caminho_e_busca())
confere("clica no chip Hoje", chip("Hoje"))
esperar(lambda: parametros().get("de") is not None and parametros().get("de") == parametros().get("ate"), 30)
p = parametros()
print("   depois do Hoje:", caminho_e_busca())
confere("trocar o periodo mantem aba=pagas e o quem", p.get("aba") == "pagas" and p.get("quem") == "jose alvaro" and p.get("de") == p.get("ate"), p)
confere("a aba Pagas segue marcada e a lista segue filtrada", aba_marcada("Abas do A pagar") == ["Pagas"] and len(linhas_da_tabela()) == 1 and "AP Cimento" in linhas_da_tabela()[0], [abas("Abas do A pagar"), linhas_da_tabela()])
confere("o campo de busca guarda o nome", js("document.getElementById('busca-quem-pago').value") == "jose alvaro")
confere("clica no chip Este mês", chip("Este mês"))
esperar(lambda: parametros().get("de") is not None and parametros().get("de") != parametros().get("ate"), 30)
p = parametros()
confere("outro chip tambem mantem aba e quem", p.get("aba") == "pagas" and p.get("quem") == "jose alvaro", p)

# --- 4. O cartao e o link antigo --------------------------------------------------------------------------------------
passo("4. O cartao 'Pago no periodo' leva a aba; ?ver=pago antigo abre a lista")
ir(PAGAR)
cartoes = hrefs_dos_cartoes()
print("   cartoes:", cartoes)
href_pago = [h for (r, h) in cartoes if r == "Pago no período"]
confere("o href do cartao Pago no periodo leva aba=pagas e nao ver=pago", len(href_pago) == 1 and "aba=pagas" in href_pago[0] and "ver=pago" not in href_pago[0], href_pago)
confere("clica no cartao Pago no periodo", clicar_cartao("Pago no período"))
esperar(lambda: len(linhas_com("AP Cimento")) > 0, 60)
confere("o cartao levou a aba=pagas, e a aba Pagas fica marcada", parametros().get("aba") == "pagas" and "ver" not in parametros() and aba_marcada("Abas do A pagar") == ["Pagas"], [caminho_e_busca(), abas("Abas do A pagar")])
confere("a lista das pagas esta na tela", len(linhas_com("AP Cimento")) == 1 and len(linhas_com("AP Folha")) == 1, linhas_da_tabela())
confere("o cartao Pago no periodo aparece marcado (aria-current)", js("!!document.querySelector('main section[aria-label=Resumo] a[aria-current=true]')"))
ir(PAGAR + "?ver=pago")
esperar(lambda: len(linhas_com("AP Cimento")) > 0, 60)
confere("?ver=pago antigo abre a lista das pagas (as duas contas)", len(linhas_com("AP Cimento")) == 1 and len(linhas_com("AP Folha")) == 1, [caminho_e_busca(), linhas_da_tabela()])
confere("e marca a aba Pagas", aba_marcada("Abas do A pagar") == ["Pagas"], abas("Abas do A pagar"))
ir(PAGAR + "?ver=pago&quem=maria")
esperar(lambda: len(linhas_da_tabela()) > 0, 60)
confere("?ver=pago&quem=maria (link salvo com busca) filtra a Maria", len(linhas_da_tabela()) == 1 and "AP Folha" in linhas_da_tabela()[0], linhas_da_tabela())
ir(PAGAR + "?ver=vencida")
confere("?ver=vencida continua nas Contas (nao vira Pagas)", aba_marcada("Abas do A pagar") == ["Contas"], abas("Abas do A pagar"))

# --- 5. A receber: Recebidas ------------------------------------------------------------------------------------------
passo("5. A receber: a aba Recebidas, por ultimo, a vista sem rolar")
ir(RECEBER)
esperar(lambda: len(abas("Abas de A receber")) > 0, 60)
ab = abas("Abas de A receber")
print("   abas:", ab)
confere("Recebidas e a ultima aba do A receber", len(ab) > 0 and ab[-1][0] == "Recebidas", ab)
confere("a aba marcada ao abrir e a do Fiado, nao Recebidas", "Recebidas" not in aba_marcada("Abas de A receber") and len(aba_marcada("Abas de A receber")) == 1, ab)
confere("1280 px: a aba Recebidas esta a vista sem rolar a tela", aba_a_vista("Abas de A receber", "Recebidas") is True, aba_a_vista("Abas de A receber", "Recebidas"))
cdp("Emulation.setDeviceMetricsOverride", width=360, height=740, deviceScaleFactor=2, mobile=True)
ir(RECEBER)
esperar(lambda: len(abas("Abas de A receber")) > 0, 60)
ret = js("(() => { const n = document.querySelector('main nav[aria-label=' + JSON.stringify('Abas de A receber') + ']'); const a = n && Array.from(n.querySelectorAll('a')).find(x => x.innerText.trim() === 'Recebidas'); if (!a) return null; const r = a.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), window.innerHeight, Math.round(r.right), window.innerWidth, document.documentElement.scrollWidth]; })()")
print("   360 px, Recebidas [top, bottom, altura da janela, right, largura, scrollWidth]:", ret)
confere("360 px: a aba Recebidas existe, cabe na largura e a pagina nao estoura (a spec so exige 'sem rolar' para a Pagas)", bool(ret) and ret[3] <= ret[4] and ret[5] <= ret[4] + 1, ret)
# C28 (Q663): as abas sobem para logo abaixo do título, antes dos cartões, e a última fica à vista no celular.
confere("360 px: a aba Recebidas esta a vista sem rolar a tela", aba_a_vista("Abas de A receber", "Recebidas") is True, aba_a_vista("Abas de A receber", "Recebidas"))
ORDEM_NA_TELA = js("(() => { const n = document.querySelector('main nav[aria-label=' + JSON.stringify('Abas de A receber') + ']'); const c = document.querySelector('main section[aria-label=Resumo]'); if (!n || !c) return null; return { antes: !!(n.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING), abas_base: Math.round(n.getBoundingClientRect().bottom), cartoes_topo: Math.round(c.getBoundingClientRect().top) }; })()")
confere("360 px: as abas vem antes dos cartoes", bool(ORDEM_NA_TELA) and ORDEM_NA_TELA["antes"] and ORDEM_NA_TELA["abas_base"] <= ORDEM_NA_TELA["cartoes_topo"], ORDEM_NA_TELA)
cdp("Emulation.setDeviceMetricsOverride", width=1280, height=900, deviceScaleFactor=1, mobile=False)
ir(RECEBER)
confere("clica na aba Recebidas", clicar_aba("Abas de A receber", "Recebidas"))
esperar(lambda: len(linhas_com("Clara Açúcar")) > 0, 90)
print("   url:", caminho_e_busca(), "| linhas:", linhas_da_tabela())
confere("a URL leva aba=recebidas e a aba fica marcada", parametros().get("aba") == "recebidas" and aba_marcada("Abas de A receber") == ["Recebidas"], [caminho_e_busca(), abas("Abas de A receber")])
cl = linhas_com("Clara Açúcar")
ze = linhas_com("Zé da Padaria")
confere("a lista mostra a Clara (R$ 200,00 recebidos de R$ 500,00) e o Zé da Padaria (R$ 120,00)", len(cl) == 1 and "R$ 200,00" in cl[0] and "R$ 500,00" in cl[0] and len(ze) == 1 and "R$ 120,00" in ze[0], [cl, ze])
confere("o titulo aberto (AP Titulo aberto) nao esta nos recebidos", not linhas_com("AP Titulo aberto"), linhas_da_tabela())
buscar_quem("busca-quem-recebido", "clara acucar")
esperar(lambda: len(linhas_da_tabela()) == 1, 40)
confere("a busca 'clara acucar' filtra e mantem aba=recebidas", len(linhas_da_tabela()) == 1 and parametros().get("aba") == "recebidas" and parametros().get("quem") == "clara acucar", [caminho_e_busca(), linhas_da_tabela()])
confere("clica no chip Hoje", chip("Hoje"))
esperar(lambda: parametros().get("de") is not None and parametros().get("de") == parametros().get("ate"), 30)
p = parametros()
print("   depois do Hoje:", caminho_e_busca())
confere("trocar o periodo mantem aba=recebidas e o quem", p.get("aba") == "recebidas" and p.get("quem") == "clara acucar" and p.get("de") == p.get("ate"), p)
confere("a aba Recebidas segue marcada e a lista filtrada", aba_marcada("Abas de A receber") == ["Recebidas"] and len(linhas_da_tabela()) == 1 and "Clara Açúcar" in linhas_da_tabela()[0], [abas("Abas de A receber"), linhas_da_tabela()])

passo("5b. O cartao 'Recebido no periodo' e o link antigo ?ver=recebido")
ir(RECEBER)
cartoes = hrefs_dos_cartoes()
print("   cartoes:", cartoes)
href_rec = [h for (r, h) in cartoes if r == "Recebido no período"]
confere("o href do cartao Recebido no periodo leva aba=recebidas e nao ver=recebido", len(href_rec) == 1 and "aba=recebidas" in href_rec[0] and "ver=recebido" not in href_rec[0], href_rec)
confere("clica no cartao Recebido no periodo", clicar_cartao("Recebido no período"))
esperar(lambda: len(linhas_com("Clara Açúcar")) > 0, 60)
confere("o cartao levou a aba=recebidas, ela fica marcada, sem ver=", parametros().get("aba") == "recebidas" and "ver" not in parametros() and aba_marcada("Abas de A receber") == ["Recebidas"], [caminho_e_busca(), abas("Abas de A receber")])
confere("a lista dos recebidos esta na tela", len(linhas_com("Clara Açúcar")) == 1 and len(linhas_com("Zé da Padaria")) == 1, linhas_da_tabela())
ir(RECEBER + "?ver=recebido")
esperar(lambda: len(linhas_com("Clara Açúcar")) > 0, 60)
confere("?ver=recebido antigo abre a lista dos recebidos", len(linhas_com("Clara Açúcar")) == 1 and len(linhas_com("Zé da Padaria")) == 1, [caminho_e_busca(), linhas_da_tabela()])
confere("e marca a aba Recebidas", aba_marcada("Abas de A receber") == ["Recebidas"], abas("Abas de A receber"))

# --- 6. As outras abas e cartoes nao levam ver=recebido -------------------------------------------------------------------
passo("6. As outras abas, cartoes e chips do A receber nao levam ver=recebido")
for destino in (RECEBER, RECEBER + "?ver=recebido", RECEBER + "?aba=recebidas", RECEBER + "?aba=cheques", RECEBER + "?aba=cartoes"):
    ir(destino)
    esperar(lambda: len(abas("Abas de A receber")) > 0, 60)
    hr = [a[1] for a in abas("Abas de A receber")]
    hc = [h for (r, h) in hrefs_dos_cartoes() if r != "Recebido no período"]
    hp = hrefs_dos_chips()
    ruim = [h for h in hr + hc + hp if h and "ver=recebido" in h]
    confere("em " + destino + ": nenhuma aba, cartao (fora o Recebido) ou chip leva ver=recebido", len(ruim) == 0 and len(hr) > 0 and len(hc) > 0, ruim or [hr, hc])
ir(RECEBER + "?aba=cheques")
confere("a aba Cheques abre marcada (nao e jogada em Recebidas)", len(aba_marcada("Abas de A receber")) == 1 and aba_marcada("Abas de A receber")[0].startswith("Cheques"), abas("Abas de A receber"))
ir(PAGAR + "?aba=fixas")
confere("no A pagar, a aba Despesas fixas abre marcada e sem a lista das pagas", aba_marcada("Abas do A pagar") == ["Despesas fixas"] and not linhas_com("AP Cimento"), [abas("Abas do A pagar"), linhas_da_tabela()])
confere("nenhuma aba do A pagar leva ver=pago", all("ver=pago" not in (a[1] or "") for a in abas("Abas do A pagar")), abas("Abas do A pagar"))
