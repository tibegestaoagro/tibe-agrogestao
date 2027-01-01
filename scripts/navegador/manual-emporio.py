# Os prints do manual do Meu Empório (Q138): 59 figuras, em computador (1280 px)
# e em celular (390 px, escala 2), com as marcações numeradas desenhadas sobre a
# própria tela. Sai em public/manual/emporio/<id>.png e <id>-celular.png.
# docs/specs/module-39-meu-emporio.md, "Cenário de demonstração e manual (Q137, Q138)".
#
# A lista de figuras, com as marcas, vive em
# src/app/(dashboard)/manual/_conteudo/figuras.ts. Este roteiro acha cada
# elemento pelo texto que está na tela: se um alvo não é achado, a figura
# reprova, porque o texto do manual não bate com a tela.
#
# Precisa do cenário de demonstração montado na conta do seed:
#   npm run cenario:emporio-demo -- --conta <id do tenant> --confirmar
# (com a URL do Docker inline, ver CLAUDE.md). Nada aqui grava dado que mude o
# cenário, exceto o preparo da seção 0 (o que o cenário não traz e as figuras
# exigem: uma compra pendente, um mínimo de estoque, uma transferência em
# trânsito para a Loja Centro, o Caixa 2 fechado na Rodovia, um logo e um
# orçamento com aviso na Rodovia) e o orçamento salvo de 'orcamento-salvo'.
# Toda escrita tem chave fixa ou confere antes: rodar de novo não duplica.
# Filtre com FIGURAS=id1,id2 e veja o texto da tela com DUMP=1. No fim, o
# roteiro confere que o guia para imprimir sai em uma folha A4 (com filtro,
# so se a lista tiver guia-a4).
#
# Os cenarios da F6b e do turno desativam a equipe da demonstracao (assentos);
# o cenario abaixo a reativa antes das sessoes. A sessao 'caixa' e a Juliana,
# Caixa da Loja da Rodovia (antes Vendedora): o Caixa nao abre estoque,
# transferencias nem a lista de orcamentos.
#
# cenario: scripts/_cenario-manual-emporio.ts
# sessao: dono owner@example.com
# sessao: mm mm-dono@teste.local
# cenario: scripts/_cenario-emporio-entre-empresas.ts --nomes-do-manual
# sessao: grupoee ee-grupo@teste.local
# sessao: gestor gestor.demo.emporio@example.com
# sessao: vendedor_centro vendedor.centro.demo.emporio@example.com
# sessao: caixa vendedor.rodovia.demo.emporio@example.com
# cenario: scripts/_cenario-emporio-centros-e-titulos.ts --nomes-do-manual
# sessao: ct ct-dono@teste.local
# sessao: mudono mu-dono@teste.local
# sessao: mugestor mu-gestor@teste.local
# cenario: scripts/_cenario-emporio-encontro-de-contas.ts --nomes-do-manual
# sessao: ec ec-dono@teste.local
# cenario: scripts/_cenario-emporio-juros-e-multa.ts --nomes-do-manual
# sessao: jm jm-dono@teste.local
# cenario: scripts/_cenario-emporio-fechamento.ts --nomes-do-manual
# sessao: fe fe-dono@teste.local
# cenario: scripts/_cenario-emporio-dre.ts --nomes-do-manual
# sessao: dre dr-dono@teste.local
# cenario: scripts/_cenario-emporio-itens.ts --nomes-do-manual
# sessao: it it-dono@teste.local
# cenario: scripts/_cenario-emporio-7c.ts --nomes-do-manual
# sessao: e7 e7-dono@teste.local
# cenario: scripts/_cenario-emporio-custo-empresa.ts --nomes-do-manual
# sessao: ce ce-dono@teste.local
# cenario: scripts/_cenario-emporio-notas-b3.ts --nomes-do-manual
# sessao: nb3dono nb3-dono@teste.local
# sessao: nb3vend nb3-vend@teste.local
import base64
import datetime
import json
import os
import shutil
import subprocess
import tempfile

SAIDA = os.path.join(os.getcwd(), "public", "manual", "emporio")
FILTRO = [x for x in os.environ.get("FIGURAS", "").split(",") if x]
DUMP = os.environ.get("DUMP") == "1"
os.makedirs(SAIDA, exist_ok=True)

AJUDA_JS = r"""
(() => {
  const norm = s => (s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const vis = e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const raiz = () => document.querySelector('[role=dialog]') || document.querySelector('main') || document.body;
  const todos = (sel, r) => Array.from((r || raiz()).querySelectorAll(sel)).filter(vis);
  const M = {
    norm, vis, raiz, todos,
    B(t) { const n = norm(t); return todos('button, a, [role=button]').find(e => norm(e.innerText) === n) || null; },
    Bs(t) { const n = norm(t); return todos('button, a, [role=button]').filter(e => norm(e.innerText) === n); },
    L(t) { const n = norm(t); const l = todos('label').find(x => norm(x.innerText).replace(/\*$/, '').trim() === n); return l ? l.parentElement : null; },
    A(aria) { return todos('[aria-label]').find(e => e.getAttribute('aria-label') === aria) || null; },
    T(t) { const n = norm(t); let melhor = null; for (const e of todos('*')) { const x = norm(e.innerText); if (x.startsWith(n) && (!melhor || x.length < norm(melhor.innerText).length)) melhor = e; } return melhor; },
    // o menor elemento que CONTEM o texto (quando o comeco muda com o dado)
    C(t) { const n = norm(t); let melhor = null; for (const e of todos('*')) { const x = norm(e.innerText); if (x.includes(n) && (!melhor || x.length < norm(melhor.innerText).length)) melhor = e; } return melhor; },
    S(t) { const n = norm(t); const h = todos('h1,h2,h3,h4').find(x => norm(x.innerText).startsWith(n)); return h ? (h.closest('section') || h.closest('div.rounded-lg') || h.parentElement) : null; },
    H(t) { const n = norm(t); return todos('h1,h2,h3,h4,legend').find(x => norm(x.innerText).startsWith(n)) || null; },
    TH(t) { const n = norm(t); return todos('th').find(x => norm(x.innerText).startsWith(n)) || null; },
    TR(t) { const n = norm(t); return todos('tr').find(x => norm(x.innerText).includes(n)) || null; },
    // o rotulo e o controle de uma linha de checkbox
    CK(t) { const n = norm(t); return todos('label').find(x => norm(x.innerText).includes(n) && x.querySelector('input[type=checkbox]')) || null; },
    trazer(els) {
      const a = [].concat(els || []).filter(Boolean); if (!a.length) return;
      const e = a[a.length - 1]; let p = e.parentElement;
      while (p && p !== document.body) {
        const ox = getComputedStyle(p).overflowX;
        if (p.scrollWidth > p.clientWidth + 2 && (ox === 'auto' || ox === 'scroll')) {
          const r = e.getBoundingClientRect(); const pr = p.getBoundingClientRect();
          if (r.right > pr.right - 8) p.scrollLeft += r.right - pr.right + 16;
          break;
        }
        p = p.parentElement;
      }
    },
    // texto exato, de um elemento sem filhos (selos e valores)
    X(t) { const n = norm(t); return todos('*').find(e => e.children.length === 0 && norm(e.innerText) === n) || null; },
    // a linha da tabela com o texto (a primeira celula, se a linha nao cabe na tela)
    LIN(t) { const tr = M.TR(t); if (!tr) return null; return tr.getBoundingClientRect().right > innerWidth ? tr.querySelector('td') : tr; },
    // a linha de valor do Resultado (Linha de resultado-mes)
    LN(t) { const e = M.T(t); return e ? e.closest('div[class*="py-2"]') : null; },
    R(els) {
      const a = [].concat(els || []).flat(Infinity).filter(Boolean);
      if (!a.length) return null;
      let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
      for (const e of a) { const r = e.getBoundingClientRect(); x1 = Math.min(x1, r.left); y1 = Math.min(y1, r.top); x2 = Math.max(x2, r.right); y2 = Math.max(y2, r.bottom); }
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, vw: innerWidth, vh: innerHeight };
    },
  };
  window.__m = M;
  return true;
})()
"""

CSS_LIMPEZA = """
nextjs-portal, [data-nextjs-toast], [data-nextjs-dev-tools-button], [data-next-badge-root], #__next-build-watcher { display: none !important; }
::-webkit-scrollbar { display: none !important; }
html { scrollbar-width: none !important; }
"""


def inicializar_pagina():
    js(AJUDA_JS)
    js("(() => { const s = document.createElement('style'); s.textContent = " + json.dumps(CSS_LIMPEZA) + "; document.head.appendChild(s); })()")


def ocultar_fixtures():
    """Esconde, so na captura, o que sobrou de roteiros de teste antigos na conta
    (lojas e produtos F1.., F2a.., F6b.., Orc Loja, Turno Loja, Vend Loja).
    Nao grava nada."""
    js(r"""(() => {
      const f = s => /^(f\d|orc loja|orc cliente|orc vencido|turno loja|vend loja|cli |escolha |t6 |t6r |cliente antigo|cliente balcao|empresa nova|cc |tmp |ia |dd |et |dl |u[0-9]+ |tela[0-9]+ )/i.test((s || '').trim());
      // A primeira celula basta, salvo na lista A pagar: la a primeira e a caixinha de marcar e o nome vem na segunda.
      document.querySelectorAll('tbody tr').forEach(tr => { const cs = Array.from(tr.querySelectorAll(':scope > td')).slice(0, 2); if (cs.some(c => f(c.innerText))) tr.style.display = 'none'; });
      document.querySelectorAll('main h3').forEach(h => {
        if (!f(h.innerText)) return;
        let e = h;
        while (e.parentElement && e.parentElement.tagName !== 'MAIN' && e.parentElement.querySelectorAll('h3').length === 1) e = e.parentElement;
        e.style.display = 'none';
      });
      document.querySelectorAll('main ul > li').forEach(li => { if (/(^|\s)F\d[a-z]?(\s|$)/.test(li.innerText)) li.style.display = 'none'; });
      // A arvore dos centros de custo: o que o roteiro dos centros deixou ("CC Grupo" e filhos).
      // A arvore e uma lista plana: o nivel de cada linha esta no paddingLeft do <li> (depth * 20). Esconder um
      // centro de fixture esconde tambem as linhas seguintes de nivel mais fundo, ate voltar ao nivel dele
      // (os descendentes), senao o filho ficaria solto, parecendo filho de outro centro.
      (() => {
        const lis = Array.from(document.querySelectorAll('li')).filter(li => li.querySelector(':scope > div [data-centro-nome]'));
        const nivel = li => parseInt(li.style.paddingLeft || '0', 10) || 0;
        let corte = null;
        for (const li of lis) {
          if (corte !== null && nivel(li) > corte) { li.style.display = 'none'; continue; }
          corte = null;
          const nome = li.querySelector('[data-centro-nome]').innerText.replace(/ /g, ' ');
          if (/(^|\s)(CC|Tela\d+) /.test(nome)) { li.style.display = 'none'; corte = nivel(li); }
        }
      })();
      // A lista de empresas: a empresa arquivada de outro roteiro.
      document.querySelectorAll('#empresas li').forEach(li => { if (/segunda empresa/i.test(li.innerText)) li.style.display = 'none'; });
      document.querySelectorAll('[role=dialog] label').forEach(l => { if (f(l.innerText)) l.style.display = 'none'; });
      document.querySelectorAll('main a, main button').forEach(b => { if (f(b.innerText)) b.style.display = 'none'; });
      document.querySelectorAll('[data-escolha] [data-opcao]:not([data-fixo])').forEach(b => { if (f(b.dataset.nome)) b.style.display = 'none'; });
      document.querySelectorAll('main option, [role=option]').forEach(o => { if (f(o.innerText)) o.style.display = 'none'; });
    })()""")


def manter_so_o_primeiro_bloco():
    """No cartao Primeiros passos, mostra so a primeira loja (recorte da figura)."""
    js(r"""(() => {
      const hs = Array.from(document.querySelectorAll('main h3')).filter(h => h.parentElement && h.getBoundingClientRect().width > 0);
      hs.slice(1).forEach(h => { let e = h; while (e.parentElement && e.parentElement.tagName !== 'MAIN' && e.parentElement.querySelectorAll('h3').length === 1) e = e.parentElement; e.style.display = 'none'; });
    })()""")


def esconder_primeiros_passos():
    """O Inicio completo (figura 'inicio') nao leva o cartao Primeiros passos,
    que tem figura propria e cresce com o numero de lojas pendentes."""
    js("(() => { const M = window.__m; const s = M.S('Primeiros passos'); if (s) s.style.display = 'none'; })()")


def recortar_primeiros_passos():
    """So o cartao Primeiros passos, da primeira loja: o recorte comeca 40 px acima
    dele, e a borda dos Atalhos aparecia ali."""
    manter_so_o_primeiro_bloco()
    js("(() => { const M = window.__m; const s = M.S('Atalhos'); if (s) s.style.display = 'none'; })()")


def esperar_a_loja_do_topo():
    """Um endereco com ?loja= vira a loja do topo: o seletor grava o cookie, faz
    router.replace (a URL perde o loja) e router.refresh (a pagina volta com os
    dados da loja). O ir() nao espera isso, e o refresh desfaz o que a pagina
    ja tinha recebido (ocultar_fixtures, limitar_linhas). Local deste roteiro de
    proposito: o _lib.py serve a todos os roteiros."""
    perdeu = esperar(lambda: "loja=" not in (js("location.search") or ""), 60)
    time.sleep(3)
    return bool(perdeu)


def tabelas_sem_rolagem():
    """No celular a tabela rola para o lado; o print quebra o texto das celulas
    para a tabela caber na largura, senao as marcas ficam fora da tela."""
    js("(() => { const s = document.createElement('style'); s.textContent = 'td, th { white-space: normal !important; padding-left: 6px !important; padding-right: 6px !important; } td .flex { flex-wrap: wrap !important; } table { min-width: 0 !important; width: 100% !important; }'; document.head.appendChild(s); })()")
    # O que ainda passar da largura encolhe (zoom) em vez de rolar para o lado.
    js(r"""(() => {
      document.querySelectorAll('table').forEach(t => {
        let w = t.parentElement;
        while (w && w !== document.body && !/(auto|scroll)/.test(getComputedStyle(w).overflowX)) w = w.parentElement;
        if (!w || w === document.body) return;
        if (w.scrollWidth > w.clientWidth + 2) t.style.zoom = String(Math.max(0.5, (w.clientWidth - 2) / w.scrollWidth));
      });
    })()""")


def limitar_linhas(n, ignorar_primeira_tabela=False):
    """Recorta cada tabela da pagina em n linhas visiveis, para a figura mostrar
    a secao inteira sem uma rolagem de 40 linhas."""
    js("""(() => { document.querySelectorAll('tbody').forEach(tb => { let k = 0; Array.from(tb.querySelectorAll(':scope > tr')).forEach(tr => { if (tr.style.display === 'none') return; k++; if (k > %d) tr.style.display = 'none'; }); }); })()""" % n)


def viewport(largura, altura, escala):
    cdp("Emulation.setDeviceMetricsOverride", width=largura, height=altura, deviceScaleFactor=escala, mobile=False)
    time.sleep(1)


def achar(expr):
    # Um alvo que nao existe pode lancar no meio da expressao (null.parentElement):
    # vira marca nao achada, e a figura reprova sem derrubar o roteiro inteiro.
    return js("(() => { const M = window.__m; try { return M.R(" + expr + "); } catch (e) { return null; } })()")


def desenhar(marcas):
    js("""((marcas) => {
      const velho = document.getElementById('__marcas'); if (velho) velho.remove();
      const cor = getComputedStyle(document.documentElement).getPropertyValue('--acento-hover').trim() || '#ce6c0b';
      const claro = getComputedStyle(document.documentElement).getPropertyValue('--texto-invertido').trim() || '#ffffff';
      const c = document.createElement('div');
      c.id = '__marcas';
      c.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none;';
      // Onde o numero cai: o canto de fora que menos cobre texto, campo, botao e
      // outro numero. O texto vem de cada no de texto, e nao so dos elementos sem
      // filhos: o texto solto de uma celula com um <span> dentro ("Sangria do
      // Caixa 1, Loja da Rodovia") ficava de fora, e o numero caia em cima dele.
      const naTela = r => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
      const obst = [];
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (!n.textContent.trim() || !n.parentElement || n.parentElement.closest('#__marcas')) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const r of rg.getClientRects()) if (naTela(r)) obst.push({ r, peso: 3 });
      }
      // Cobrir a borda vazia de um botao pesa menos que cobrir um valor escrito
      // ou um campo preenchido.
      document.querySelectorAll('input, textarea, select').forEach(e => { const r = e.getBoundingClientRect(); if (naTela(r)) obst.push({ r, peso: 3 }); });
      document.querySelectorAll('button, [role=combobox]').forEach(e => { const r = e.getBoundingClientRect(); if (naTela(r)) obst.push({ r, peso: 1 }); });
      const colocados = [];
      const sobra = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
      for (const m of marcas) {
        const pad = 4;
        const o = document.createElement('div');
        o.style.cssText = 'position:absolute;box-sizing:border-box;border:3px solid ' + cor + ';border-radius:10px;left:' + (m.x - pad) + 'px;top:' + (m.y - pad) + 'px;width:' + (m.w + 2 * pad) + 'px;height:' + (m.h + 2 * pad) + 'px;';
        c.appendChild(o);
        const d = 28;
        const bx = m.x - pad, by = m.y - pad, bw = m.w + 2 * pad, bh = m.h + 2 * pad;
        const candidatos = [
          [bx - d + 4, by - d + 6],
          [bx, by - d - 1],
          [bx + bw - d, by - d - 1],
          [bx - d - 2, by + bh / 2 - d / 2],
          [bx + bw + 2, by + bh / 2 - d / 2],
          [bx, by + bh + 1],
          [bx + bw - d, by + bh + 1],
        ];
        let melhor = null, pior = Infinity;
        const fixo = Number.isInteger(m.canto) ? [candidatos[m.canto]] : candidatos;
        for (const [px, py] of fixo) {
          // Nunca abaixo do fim da janela: o numero sairia cortado na captura
          // (o 3 de 'caixa-sangria' no celular, embaixo do botao do painel).
          const cxx = Math.max(3, Math.min(innerWidth - d - 3, px)), cyy = Math.max(3, Math.min(innerHeight - d - 3, py));
          const r = { l: cxx, t: cyy, r: cxx + d, b: cyy + d };
          let custo = 0;
          for (const o of obst) custo += o.peso * sobra(r, { l: o.r.left, t: o.r.top, r: o.r.right, b: o.r.bottom });
          for (const p of colocados) custo += 1e6 * (sobra(r, p) > 0 ? 1 : 0);
          // O numero em cima da borda de OUTRA marca parece ser dela. Conta so a
          // faixa da borda: dentro de um quadro grande (a secao inteira) todo
          // canto custaria o mesmo, e o texto deixava de pesar na escolha.
          for (const q of marcas) {
            if (q === m) continue;
            const fora = { l: q.x - pad - 3, t: q.y - pad - 3, r: q.x + q.w + pad + 3, b: q.y + q.h + pad + 3 };
            const dentro = { l: q.x - pad + 6, t: q.y - pad + 6, r: q.x + q.w + pad - 6, b: q.y + q.h + pad - 6 };
            custo += 50 * (sobra(r, fora) - (dentro.r > dentro.l && dentro.b > dentro.t ? sobra(r, dentro) : 0));
          }
          if (custo < pior) { pior = custo; melhor = [cxx, cyy]; }
        }
        const cx = melhor[0], cy = melhor[1];
        colocados.push({ l: cx, t: cy, r: cx + d, b: cy + d });
        const n = document.createElement('div');
        n.textContent = String(m.numero);
        n.style.cssText = 'position:absolute;box-sizing:border-box;width:' + d + 'px;height:' + d + 'px;border-radius:50%;background:' + cor + ';color:' + claro + ';font:700 16px/' + d + 'px Inter,system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff;left:' + cx + 'px;top:' + cy + 'px;';
        c.appendChild(n);
      }
      document.body.appendChild(c);
    })(""" + json.dumps(marcas) + ")")


def capturar(arquivo, recorte=None):
    if recorte:
        r = cdp("Page.captureScreenshot", format="png", captureBeyondViewport=False, clip={"x": 0, "y": recorte[1], "width": recorte[0], "height": recorte[2], "scale": 1})
    else:
        r = cdp("Page.captureScreenshot", format="png")
    dados = base64.b64decode(r["data"])
    caminho_arquivo = os.path.join(SAIDA, arquivo)
    with open(caminho_arquivo, "wb") as f:
        f.write(dados)
    return len(dados)


def dump_tela():
    print("   TELA: " + (js("(() => { const r = document.querySelector('[role=dialog]') || document.querySelector('main') || document.body; return r.innerText.replace(/\\u00a0/g, ' ').replace(/\\n+/g, ' | ').slice(0, 1800); })()") or ""))
    print("   BOTOES: " + str(js("Array.from((document.querySelector('[role=dialog]') || document.querySelector('main') || document).querySelectorAll('button, a')).filter(e => e.getBoundingClientRect().width > 0).map(e => (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\\n/g, ' ')).filter(x => x).slice(0, 40)")))
    print("   ROTULOS: " + str(js("Array.from((document.querySelector('[role=dialog]') || document).querySelectorAll('label, [aria-label]')).filter(e => e.getBoundingClientRect().width > 0).map(e => (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\\n/g, ' ')).filter(x => x).slice(0, 40)")))


def id_do_produto(nome):
    r = api("GET", "/api/v1/emporio/products?q=" + nome.replace(" ", "%20"))
    for p in r["body"]["data"]:
        if p["name"] == nome:
            return p["id"]
    return None


def id_da_loja(nome):
    for l in api("GET", "/api/v1/emporio/establishments")["body"]["data"]:
        if l["name"] == nome:
            return l["id"]
    return None


def id_da_venda_com_cliente():
    """Uma venda concluida, com cliente, que nao nasceu de troca (a venda da troca
    nao tem Cancelar venda). De preferencia registrada pelo Caixa em nome de
    outro vendedor, para a tela mostrar 'Registrada por'."""
    r = api("GET", "/api/v1/emporio/sales")
    boas = [v for v in r["body"]["data"] if v.get("status") == "concluida" and v.get("customer_id") and not v.get("exchange_return_id") and not v.get("quote") and all(not i.get("returned_qty") for i in v.get("items", []))]
    pelo_caixa = [v for v in boas if v.get("sold_by_user_id") != v.get("seller_user_id")]
    escolhida = (pelo_caixa or boas or r["body"]["data"])[0]
    return escolhida["id"]


def tem_na_tela(texto):
    return texto.lower() in (js("(document.querySelector('main') || document.body).innerText.replace(/\\u00a0/g, ' ')") or "").lower()


def preencher_aria(aria, valor):
    """Preenche o campo pelo aria-label (o MoneyInput e a quantidade nao tem <label> proprio)."""
    sel = '[aria-label="' + aria + '"]'
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const el = raiz.querySelector(" + json.dumps(sel) + "); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + json.dumps(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def preencher_ph(prefixo, valor):
    """Preenche o campo pelo placeholder (a busca do balcao)."""
    return js("(() => { const el = Array.from(document.querySelectorAll('input')).find(i => (i.placeholder || '').startsWith(" + json.dumps(prefixo) + ")); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + json.dumps(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()")


def escolher_aria(aria, opcao):
    """Abre o Select (Radix) pelo aria-label do gatilho e escolhe a opcao."""
    sel = '[aria-label="' + aria + '"]'
    xy = _centro("(document.querySelector('[role=dialog]') || document).querySelector(" + json.dumps(sel) + ")")
    if not xy:
        return "SEM CAMPO"
    click_at_xy(xy[0], xy[1])
    time.sleep(1)
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.trim().startsWith(" + json.dumps(opcao) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def clicar_no_texto(trecho, seletor="button"):
    return bool(js("(() => { const b = Array.from(document.querySelectorAll(" + json.dumps(seletor) + ")).filter(e => e.getBoundingClientRect().width > 0).find(x => x.innerText.replace(/\\u00a0/g, ' ').includes(" + json.dumps(trecho) + ")); if (!b) return false; b.click(); return true; })()"))


def clicar_na_linha(texto_da_linha, rotulo):
    return bool(js("(() => { const tr = Array.from(document.querySelectorAll('tbody tr')).find(x => x.innerText.includes(" + json.dumps(texto_da_linha) + ") && x.style.display !== 'none'); if (!tr) return false; const b = Array.from(tr.querySelectorAll('button, a')).find(x => x.innerText.trim() === " + json.dumps(rotulo) + "); if (!b) return false; b.click(); return true; })()"))


def fechar_painel():
    cdp("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    cdp("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    time.sleep(0.8)


# ---------------------------------------------------------------------------
# 0. Preparo: o que o cenario nao traz e as figuras exigem.
# ---------------------------------------------------------------------------

def preparar():
    if FILTRO and all(f in FIGURAS_DA_4C1B + FIGURAS_DA_4C2 + FIGURAS_DA_4C3 + FIGURAS_DA_6A + FIGURAS_DA_7C + FIGURAS_DA_7D + FIGURAS_DA_B3 + FIGURAS_DA_MAQ + FIGURAS_DA_MAT for f in FILTRO):
        # So as figuras da 4c-1b, da 4c-2, da 4c-3, da 6a, da 7c e da B3: a conta propria delas nao precisa do preparo da demonstracao. Dispensa os convites do PWA.
        passo("0. Preparo: so os convites do PWA (figuras da 4c-1b, da 4c-2, da 4c-3, da 6a, da 7c e da B3)")
        entrar("mudono" if all(f in FIGURAS_DA_MAT for f in FILTRO) else "mm" if all(f in FIGURAS_DA_MAQ for f in FILTRO) else "nb3dono" if all(f in FIGURAS_DA_B3 for f in FILTRO) else "ce" if all(f in FIGURAS_DA_7D for f in FILTRO) else "e7" if all(f in FIGURAS_DA_7C for f in FILTRO) else "fe" if all(f in FIGURAS_DA_6A for f in FILTRO) else "jm" if all(f in FIGURAS_DA_4C3 for f in FILTRO) else "ec" if all(f in FIGURAS_DA_4C2 for f in FILTRO) else "ct")
        ir("/emporio")
        js("localStorage.setItem('tibe.pwa.convite-dispensado', '1'); localStorage.setItem('tibe.push.convite-dispensado', '1')")
        if all(f in FIGURAS_DA_B3 for f in FILTRO):
            preparar_b3()
        return
    passo("0. Preparo: uma compra pendente e um minimo de estoque")
    entrar("gestor")
    ir("/emporio")
    # Os convites de instalar o app e de ligar avisos cobrem o rodape de toda
    # figura num perfil de Chrome novo. Dispensados como a pessoa faria (a
    # escolha mora no localStorage), e a pagina relida sem eles.
    js("localStorage.setItem('tibe.pwa.convite-dispensado', '1'); localStorage.setItem('tibe.push.convite-dispensado', '1')")
    ir("/emporio")
    esperar(lambda: api("GET", "/api/v1/emporio/purchases")["status"] == 200, 90)
    lojas = api("GET", "/api/v1/emporio/establishments")["body"]["data"]
    centro = next(l for l in lojas if l["name"] == "Loja Centro")
    compras = api("GET", "/api/v1/emporio/purchases")["body"]["data"]
    print("   compras pendentes hoje: " + str([(c.get("establishment_name"), c["items"][0].get("product_name") if c.get("items") else None) for c in compras if c.get("status") == "pendente"]))
    if not any(c.get("status") == "pendente" for c in compras):
        milho = api("GET", "/api/v1/emporio/products/" + id_do_produto("Milho em Grão"))["body"]["data"]
        apr = next(a for a in milho["presentations"] if not a.get("archived_at"))
        r = api("POST", "/api/v1/emporio/purchases", {
            "operation_key": "manual-emporio-compra-pendente",
            "establishment_id": centro["id"],
            "purchased_at": time.strftime("%Y-%m-%d"),
            "received": False,
            "freight": 0,
            "items": [{"emporio_product_id": milho["id"], "presentation_id": apr["id"], "quantity": 20, "item_total": 1200}],
            "payment": {"kind": "a_prazo", "due_date": "2026-11-15"},
        })
        print("   compra pendente: " + str(r["status"]) + " " + json.dumps(r["body"], ensure_ascii=False)[:300])
    # Fiado vencido: as figuras da Cobranca (A receber, aba Vencidos), do Fiado e da ficha do
    # cliente precisam dele, e outros roteiros da mesma conta (receber, acordo) o quitam. So grava
    # se o cliente nao esta na cobranca; chave fixa, entao rodar de novo nao duplica.
    cobranca = api("GET", "/api/v1/emporio/finance/collections")
    em_atraso = [c.get("customer_name") for c in ((cobranca["body"] or {}).get("data") or {}).get("customers", [])]
    print("   fiado vencido hoje: " + str(em_atraso))
    if "Chácara Três Irmãos" not in em_atraso:
        milho = api("GET", "/api/v1/emporio/products/" + id_do_produto("Milho em Grão"))["body"]["data"]
        apr = next(a for a in milho["presentations"] if a["name"] == "Saca 50 kg" and not a.get("archived_at"))
        # 4 sacas a R$ 84,90 (o preco do cadastro): a soma dos pagamentos tem de fechar o total.
        r = api("POST", "/api/v1/emporio/sales", {
            "operation_key": "manual-emporio-fiado-vencido",
            "establishment_id": centro["id"],
            "customer_id": id_do_cliente("Chácara Três Irmãos"),
            "items": [{"emporio_product_id": milho["id"], "presentation_id": apr["id"], "quantity": 4}],
            "payments": [{"kind": "fiado", "amount": 339.6, "due_date": "2026-10-19"}],
        })
        print("   fiado vencido da Chacara: " + str(r["status"]) + " " + json.dumps(r["body"], ensure_ascii=False)[:300])
    # Dois produtos abaixo do minimo na Loja Centro, para a lista Precisa repor.
    # So grava se ainda nao esta assim: cada gravacao vira uma linha no Historico.
    repor = api("GET", "/api/v1/emporio/stock/restock?establishment_id=" + centro["id"])["body"]["data"]
    ja = {x["product_name"] for x in repor}
    for nome, minimo, maximo in (("Arame Liso Galvanizado 1000 m", 8, 20), ("Carrapaticida Pour-on 1 L", 10, 24)):
        if nome in ja:
            print("   limites de " + nome + ": ja estavam")
            continue
        r = api("PUT", "/api/v1/emporio/stock/limits", {"establishment_id": centro["id"], "emporio_product_id": id_do_produto(nome), "min_qty": minimo, "max_qty": maximo})
        print("   limites de " + nome + ": " + str(r["status"]))
    rodovia = next(l for l in lojas if l["name"] == "Loja da Rodovia")
    # Uma transferencia em transito PARA a Loja Centro: o Vendedor dela recebe
    # ('transferencia-receber'). A do cenario vai para a Rodovia, onde so o
    # Caixa e o Gestor trabalham, e o Caixa nao recebe transferencia.
    r = api("POST", "/api/v1/emporio/transfers", {
        "operation_key": "manual-emporio-transferencia-centro",
        "origin_establishment_id": rodovia["id"],
        "destination_establishment_id": centro["id"],
        "items": [
            {"emporio_product_id": id_do_produto("Ferradura nº 4"), "quantity": 6},
            {"emporio_product_id": id_do_produto("Carrapaticida Pour-on 1 L"), "quantity": 4},
        ],
        "notes": None,
    })
    print("   transferencia para a Centro: " + str(r["status"]) + " " + str((r["body"] or {}).get("data", {}).get("status", (r["body"] or {}).get("error"))))
    # O Caixa 2 da Rodovia, fechado: o Caixa abre o painel Abrir ('caixa-abrir').
    caixas = api("GET", "/api/v1/emporio/cash/registers?establishment_id=" + rodovia["id"])["body"]["data"]
    if len(caixas) < 2:
        r = api("POST", "/api/v1/emporio/cash/registers", {"establishment_id": rodovia["id"]})
        print("   Caixa 2 da Rodovia: " + str(r["status"]))
    else:
        print("   caixas da Rodovia: " + str([c["nome"] for c in caixas]))
    # O orcamento da Rodovia com aviso na faixa ('orcamento-faturar').
    global NUMERO_ORCAMENTO_FATURAR
    NUMERO_ORCAMENTO_FATURAR = orcamento_com_aviso(rodovia)
    print("   orcamento para faturar: " + str(NUMERO_ORCAMENTO_FATURAR))
    # O logo da conta: o papel A4 e Configuracoes mostram onde ele aparece.
    entrar("dono")
    ir("/emporio")
    cfg = api("GET", "/api/v1/emporio/settings")["body"]["data"]
    if not cfg.get("has_logo"):
        r = api("PUT", "/api/v1/emporio/settings/logo", {"data_base64": base64.b64encode(logo_png()).decode(), "mime": "image/png"})
        print("   logo: " + str(r["status"]))
    else:
        print("   logo: ja estava")
    preparar_centros()


def preparar_centros():
    """Os centros de custo das figuras novas (Documento Mestre, Entrega 1): sob
    Despesas, 'Pessoal' (Salarios) e 'Instalacoes' (Aluguel, Energia eletrica,
    Internet), e duas contas em 'Energia eletrica', uma delas cancelada. Cada
    escrita confere antes: rodar de novo nao duplica."""
    entrar("dono")
    ir("/emporio")
    lista = api("GET", "/api/v1/emporio/cost-centers")["body"]["data"]
    raiz = next(c for c in lista if c["name"] == "Despesas" and c["parent_id"] is None)

    def garantir(nome, pai_id):
        achado = next((c for c in lista if c["name"] == nome and c["parent_id"] == pai_id), None)
        if achado:
            return achado["id"]
        r = api("POST", "/api/v1/emporio/cost-centers", {"name": nome, "parent_id": pai_id})
        confere("preparo: subcentro " + nome + " criado", r["status"] == 201, json.dumps(r["body"], ensure_ascii=False)[:200])
        novo = r["body"]["data"]
        lista.append(novo)
        return novo["id"]

    pessoal = garantir("Pessoal", raiz["id"])
    garantir("Salários", pessoal)
    instalacoes = garantir("Instalações", raiz["id"])
    garantir("Aluguel", instalacoes)
    energia = garantir("Energia elétrica", instalacoes)
    garantir("Internet", instalacoes)
    atual = api("GET", "/api/v1/emporio/cost-centers")["body"]["data"]
    energia_view = next(c for c in atual if c["id"] == energia)
    if energia_view["entries_count"] == 0:
        import datetime
        centro = next(l for l in api("GET", "/api/v1/emporio/establishments")["body"]["data"] if l["name"] == "Loja Centro")
        hoje = datetime.date.today()
        for descricao, valor, dias, cancelar in (("Energia elétrica de outubro", 420.0, 20, False), ("Energia elétrica de setembro (em duplicidade)", 395.5, 50, True)):
            venc = (hoje - datetime.timedelta(days=dias)).isoformat()
            r = api("POST", "/api/v1/emporio/payables", {
                "establishment_id": centro["id"],
                "description": descricao, "emporio_other_name": "Companhia de Energia Exemplo",
                "cost_center_id": energia,
                "amount": valor,
                "due_date": venc + "T12:00:00-03:00",
                "status": "pending",
            })
            confere("preparo: conta " + descricao + " criada", r["status"] == 201, json.dumps(r["body"], ensure_ascii=False)[:200])
            if cancelar and r["status"] == 201:
                c = api("POST", "/api/v1/emporio/payables/" + r["body"]["data"]["entry"]["entry_id"] + "/cancel", {"reason": "Lançada duas vezes"})
                confere("preparo: conta duplicada cancelada", c["status"] == 200, json.dumps(c["body"], ensure_ascii=False)[:200])
    print("   centros de custo prontos (Energia elétrica com " + str(energia_view["entries_count"]) + " lançamentos antes)")
    global ID_ENERGIA
    ID_ENERGIA = energia


ID_ENERGIA = None


def logo_png(lado=160):
    """Um logo fictício (folha branca num círculo verde), gerado aqui: nada de
    marca de verdade no repositório público."""
    import math
    import struct
    import zlib
    c = lado / 2
    linhas = []
    for y in range(lado):
        px = bytearray([0])
        for x in range(lado):
            dx, dy = x + 0.5 - c, y + 0.5 - c
            if dx * dx + dy * dy > (c - 2) ** 2:
                px += bytes((0, 0, 0, 0))
                continue
            # a folha: elipse girada 45 graus, com a nervura no meio
            u = (dx + dy) / math.sqrt(2)
            v = (dx - dy) / math.sqrt(2)
            folha = (u / (c * 0.62)) ** 2 + (v / (c * 0.3)) ** 2 <= 1
            nervura = abs(v) < lado * 0.012 and abs(u) < c * 0.55
            px += bytes((255, 255, 255, 255)) if folha and not nervura else bytes((47, 107, 58, 255))
        linhas.append(bytes(px))

    def bloco(tipo, dados):
        return struct.pack(">I", len(dados)) + tipo + dados + struct.pack(">I", zlib.crc32(tipo + dados) & 0xFFFFFFFF)

    return b"\x89PNG\r\n\x1a\n" + bloco(b"IHDR", struct.pack(">IIBBBBB", lado, lado, 8, 6, 0, 0, 0)) + bloco(b"IDAT", zlib.compress(b"".join(linhas), 9)) + bloco(b"IEND", b"")


NUMERO_ORCAMENTO_FATURAR = None


def orcamento_com_aviso(rodovia):
    """O numero do orcamento aberto da Rodovia que o Caixa fatura. Feito pelo
    roteiro (chave fixa), com mais do que a loja tem de um produto: a faixa
    sempre mostra 'Falta estoque', em qualquer mes. Vencido, mostra tambem
    'Orcamento vencido'."""
    do_cenario = [o for o in api("GET", "/api/v1/emporio/quotes?situacao=todos&q=Haras")["body"]["data"] if o["loja"] == "Loja da Rodovia"]
    if not do_cenario:
        print("   nenhum orcamento do Haras Santa Clara na Rodovia: rode o cenario de demonstracao")
        return None
    contato = api("GET", "/api/v1/emporio/quotes/" + do_cenario[-1]["id"])["body"]["data"]["customer"]["id"]
    ferradura = api("GET", "/api/v1/emporio/products/" + id_do_produto("Ferradura nº 4"))["body"]["data"]
    apr = next(a for a in ferradura["presentations"] if not a.get("archived_at"))
    saldo = api("GET", "/api/v1/emporio/products/" + ferradura["id"] + "/stock")["body"]["data"]
    na_loja = next((s["total_qty"] for s in saldo["stores"] if s["establishment_id"] == rodovia["id"]), 0)
    # A chave fixa faz o POST repetido devolver o MESMO orcamento: a quantidade
    # so vale na primeira vez, e o saldo da loja so cai depois disso.
    r = api("POST", "/api/v1/emporio/quotes", {
        "operation_key": "manual-emporio-orcamento-faturar",
        "establishment_id": rodovia["id"],
        "customer_id": contato,
        "items": [{"emporio_product_id": ferradura["id"], "presentation_id": apr["id"], "quantity": int(na_loja) + 40}],
        "notes": "Ferraduras para a tropa inteira.",
    })
    if r["status"] not in (200, 201):
        print("   orcamento para faturar: " + str(r["status"]) + " " + json.dumps(r["body"], ensure_ascii=False)[:300])
        return None
    return r["body"]["data"]["numero"]


# ---------------------------------------------------------------------------
# As figuras: o estado da tela, e as marcas (numero, expressao, alvo).
# ---------------------------------------------------------------------------
F = {}


def figura(id, papel, pagina, marcas, estado=None, rolar=None, hd=800, hc=900, limite=None, antes=None, depois=None, lc=390, cantos=None):
    """lc: a largura do celular. 390 em quase todas; a folha A4 pede mais.
    cantos: {(modo, numero): indice} fixa o canto da bolinha (0 a 6, a ordem de `candidatos` em `desenhar`) quando a escolha
    automatica cai em cima de um rotulo. Sem entrada, vale a escolha automatica."""
    F[id] = dict(id=id, papel=papel, pagina=pagina, marcas=marcas, estado=estado, rolar=rolar, hd=hd, hc=hc, limite=limite, antes=antes, depois=depois, lc=lc, cantos=cantos or {})


SELETOR_DA_LOJA = "Array.from(document.querySelectorAll('button[aria-haspopup=menu]')).find(b => /^Loja:/.test(b.innerText.trim()))"
LISTA_DO_SELETOR = "document.querySelector('button[aria-haspopup=menu][aria-expanded=true]').nextElementSibling"


def estado_loja_do_topo():
    # O seletor mora no cabecalho, fora do <main>: o clique e direto, sem o ajudante.
    ok = esperar(lambda: js("(() => { const b = " + SELETOR_DA_LOJA + "; if (!b) return false; b.click(); return true; })()"), 60)
    confere("loja-do-topo: abriu o seletor Loja", bool(ok))
    esperar(lambda: js("!!document.querySelector('button[aria-haspopup=menu][aria-expanded=true]')"), 10)
    time.sleep(0.6)


figura("loja-do-topo", "dono", "/emporio", [
    (1, SELETOR_DA_LOJA, "o seletor Loja, no topo"),
    (2, "Array.from(" + LISTA_DO_SELETOR + ".querySelectorAll('button')).find(b => b.innerText.trim().startsWith('Todas as lojas'))", "a opcao Todas as lojas"),
    (3, "Array.from(" + LISTA_DO_SELETOR + ".querySelectorAll('button')).find(b => b.innerText.trim().startsWith('Loja Centro'))", "uma loja da lista"),
], estado=estado_loja_do_topo, hd=600, hc=720)

figura("inicio", "dono", "/emporio", [
    (1, "M.S('Precisa de você')", "a lista Precisa de você"),
    (2, "document.querySelector('section[aria-label=\"Números do dia\"]')", "os numeros do dia"),
    (3, "M.S('Atalhos')", "os Atalhos"),
], antes=esconder_primeiros_passos, hd=800, hc=1500)

figura("inicio-primeiros-passos", "dono", "/emporio", [
    (1, "M.S('Primeiros passos')", "o cartao Primeiros passos"),
    (2, "M.X('Pendente')", "a marca Pendente de um item"),
    (3, "M.X('Essenciais').parentElement", "a lista Essenciais"),
], antes=recortar_primeiros_passos, rolar="M.S('Primeiros passos')", hd=800, hc=1100)

figura("equipe-lista", "dono", "/emporio/equipe", [
    (1, "M.B('Cadastrar pessoa')", "o botao Cadastrar pessoa"),
    (2, "M.TH('Função')", "a coluna Função na lista"),
    (3, "M.TH('Lojas')", "a coluna das lojas"),
    # O numero muda com a equipe: acha pelo fim da frase. Desde a Q190 a
    # equipe tem 50 vagas proprias, e o Cadastrar nao depende mais de liberar
    # assento do plano antes da captura.
    (4, "M.C('na equipe do Empório')", "o aviso de quantas pessoas estao na equipe"),
], hd=800, hc=740)


def estado_equipe_cadastrar():
    clicar("Cadastrar pessoa")
    time.sleep(1.5)
    preencher("Nome", "Paulo Ferreira")
    preencher("Email", "paulo.ferreira@example.com")
    escolher("Função", "Vendedor")
    marcar("Loja Centro")


figura("equipe-cadastrar", "dono", "/emporio/equipe", [
    (1, "M.L('Função')", "o campo Função"),
    (2, "M.T('Lojas').parentElement", "a lista de lojas"),
    (3, "M.T('Chaves').parentElement", "as chaves de permissão"),
    (4, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Cadastrar"),
], estado=estado_equipe_cadastrar, hd=1000, hc=1400)


def estado_equipe_caixa():
    clicar("Cadastrar pessoa")
    time.sleep(1.5)
    preencher("Nome", "Carla Mendes")
    preencher("Email", "carla.mendes@example.com")
    escolher("Função", "Caixa")
    marcar("Loja da Rodovia")


figura("equipe-caixa", "dono", "/emporio/equipe", [
    (1, "M.L('Função')", "o campo Funcao, com Caixa escolhido"),
    (2, "M.T('Lojas').parentElement", "o campo Lojas"),
    (3, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Cadastrar"),
], estado=estado_equipe_caixa, hd=900, hc=1200)

figura("estabelecimentos-lista", "dono", "/emporio/estabelecimentos", [
    (1, "M.B('Nova loja')", "o botao Nova loja"),
    (2, "M.TR('Loja Centro').querySelector('td')", "o nome de uma loja"),
    (3, "Array.from(M.TR('Loja Centro').querySelectorAll('button')).find(b => b.innerText.trim() === 'Quem trabalha aqui')", "o botao Quem trabalha aqui"),
], hd=700, hc=900)

SECAO_IMPRESSAO = "M.H('Impressão e orçamento').closest('section')"
figura("configuracoes-impressao", "dono", "/emporio/configuracoes", [
    (1, SECAO_IMPRESSAO + ".querySelector('dl')", "a secao Impressao e orcamento, com a validade, a bobina e os rodapes"),
    (2, "Array.from(" + SECAO_IMPRESSAO + ".querySelectorAll('button')).find(b => b.innerText.trim() === 'Editar')", "o botao Editar da secao"),
    (3, "M.H('Logo').parentElement", "o logo e o botao Trocar logo"),
], hd=760, hc=1250)

CARTAO_RODOVIA = "M.H('Loja da Rodovia').closest('article')"
figura("configuracoes-loja", "dono", "/emporio/configuracoes", [
    (1, CARTAO_RODOVIA + ".querySelector('dl')", "o cartao da loja, com CNPJ, Endereco, Telefone e WhatsApp"),
    (2, "Array.from(" + CARTAO_RODOVIA + ".querySelectorAll('button')).find(b => b.innerText.trim() === 'Editar')", "o botao Editar do cartao"),
    (3, CARTAO_RODOVIA + ".querySelector('ul')", "a lista Caixas"),
    (4, "Array.from(" + CARTAO_RODOVIA + ".querySelectorAll('button')).find(b => b.innerText.trim() === 'Novo caixa')", "o botao Novo caixa"),
], rolar="M.H('Loja da Rodovia')", hd=520, hc=760)


def estado_produto_novo():
    clicar("Novo produto")
    time.sleep(1.5)
    preencher("Nome", "Ração Postura Premium")
    escolher("Categoria", "Alimentação animal")
    escolher("Unidade-base", "Saca")
    preencher("Quanto pesa ou quanto cabe em uma saca", "25")
    clicar("Mais dados")
    time.sleep(0.8)
    preencher("Marca", "Safra Cheia")
    preencher("Código interno", "RP-0025")
    time.sleep(0.5)


figura("produto-novo", "gestor", "/emporio/produtos", [
    (1, "M.L('Nome')", "o campo Nome"),
    (2, "M.L('Unidade-base')", "o campo Unidade-base"),
    (3, "M.L('Quanto pesa ou quanto cabe em uma saca')", "o campo de conteudo da saca"),
    (4, "[M.L('Marca'), M.L('Código interno'), M.L('Espécie')]", "Marca, Codigo interno e Especie"),
], estado=estado_produto_novo, hd=1100, hc=1500, cantos={("celular", 2): 2, ("celular", 3): 2})

figura("produto-apresentacoes", "gestor", lambda: "/emporio/produtos/" + id_do_produto("Milho em Grão"), [
    (1, "M.S('Apresentações')", "a secao Apresentacoes"),
    (2, "M.LIN('Saca 50 kg')", "a apresentacao da saca fechada"),
    (3, "M.LIN('Quilo')", "a apresentacao a granel (1 kg)"),
    (4, "M.B('Nova apresentação')", "o botao Nova apresentação"),
], rolar="M.H('Apresentações')", hd=400, hc=520)

# O Custo e o Sugerido saem do custo de referencia do produto, que o cenario de
# demonstracao grava em todos. Sem ele, a coluna Custo diria "sem custo".
def custo_preenchido():
    confere("produto-preco-por-loja: a coluna Custo tem valor (o cenario grava o custo de referencia)", not tem_na_tela("sem custo"))


figura("produto-preco-por-loja", "gestor", lambda: "/emporio/produtos/" + id_do_produto("Ração Bovinos Engorda"), [
    (1, "M.S('Preço por loja')", "a secao Preço por loja"),
    (2, "M.TH('Sugerido')", "a coluna Sugerido"),
    (3, "M.TH('Preço')", "a coluna Preço"),
], rolar="M.H('Preço por loja')", limite=6, antes=custo_preenchido, hd=400, hc=500)

def estado_compra_nova():
    clicar("Compra sem nota")
    time.sleep(1.5)
    escolher("Loja", "Loja Centro")
    confere("compra-nova: fornecedor da demonstracao escolhido", escolher_fornecedor("Nutrisul Rações e Suplementos", "Nutrisul") is True)
    # O produto e EscolhaComBusca: fora das 50 primeiras linhas a opcao so aparece digitando o nome.
    confere("compra-nova: produto escolhido", _escolher_na_busca("document.querySelector('[role=dialog] [aria-label=\"Produto do item 1\"]')", "Milho em Grão") is True)
    time.sleep(0.8)
    preencher_aria("Quantidade do item 1", "20")
    preencher_aria("Valor total do item 1", "1.200,00")
    preencher("Frete (R$)", "80,00")
    time.sleep(0.5)


figura("compra-nova", "gestor", "/emporio/compras", [
    (1, "M.L('Fornecedor')", "o campo Fornecedor"),
    (2, "M.L('Itens')", "a lista de itens"),
    (3, "M.L('Frete (R$)')", "o campo Frete"),
    (4, "M.T('Já recebi a mercadoria')", "a escolha entre ja recebi e vai chegar"),
    (5, "M.L('De onde saiu o dinheiro')", "o campo De onde saiu o dinheiro"),
], estado=estado_compra_nova, hd=1300, hc=1700)

figura("compra-receber", "vendedor_centro", "/emporio/compras", [
    (1, "M.TR('Pendente').children[6]", "a situacao Pendente da compra"),
    (2, "M.B('Receber')", "o botao Receber"),
], hd=600, hc=800)

figura("financeiro-hoje", "dono", lambda: "/emporio/financeiro?loja=" + id_da_loja("Loja Centro"), [
    (1, "M.S('Posição de caixa')", "o cartao Posição de caixa"),
    (2, "M.S('Vence hoje a pagar')", "o cartao Vence hoje a pagar"),
    (3, "M.S('Vence hoje a receber')", "o cartao Vence hoje a receber"),
], hd=1200, hc=2100)

figura("financeiro-pagar", "dono", "/emporio/financeiro/pagar", [
    (1, "M.TH('Conta')", "a lista de contas a pagar"),
    (2, "M.T('Pagar selecionadas')", "o botao Pagar selecionadas"),
    (3, "document.querySelector('section[aria-label=\"Resumo\"]')", "os cartoes de resumo"),
    (4, "M.TH('Saldo')", "a coluna Saldo, com o que falta e a situacao"),
], limite=4, hd=1000, hc=1500)

figura("fornecedores-lista", "gestor", "/emporio/fornecedores", [
    (1, "M.B('Novo fornecedor')", "o botao Novo fornecedor"),
    (2, "M.A('Buscar fornecedor')", "a busca por nome, documento ou telefone"),
    (3, "M.TH('Tipo')", "a coluna Tipo (Propriedade ou De fora)"),
    (4, "M.LIN('Nutrisul')", "um fornecedor da lista"),
], limite=6, hd=640, hc=900)

figura("clientes-lista", "gestor", "/emporio/clientes", [
    (1, "M.B('Cadastrar novo cliente')", "o botao Cadastrar novo cliente"),
    (2, "M.A('Buscar cliente')", "a busca por nome, documento ou telefone"),
    (3, "M.TH('Situação')", "a coluna Situacao (Cliente padrao, Cadastro incompleto, Arquivado)"),
    (4, "M.LIN('Maria das Dores')", "um cliente da lista"),
], limite=7, hd=700, hc=1000)

BLOCO_LOJA = "M.H('Loja Centro').closest('div.rounded-lg')"
figura("estoque-por-loja", "gestor", lambda: "/emporio/produtos/" + id_do_produto("Milho em Grão"), [
    (1, BLOCO_LOJA, "o cartao da Loja Centro, com o saldo"),
    (2, "Array.from(" + BLOCO_LOJA + ".querySelector('dl').children).slice(0, 2)", "Lacrado e Avulso"),
    (3, "Array.from(" + BLOCO_LOJA + ".querySelectorAll('button')).find(b => b.innerText.trim() === 'Contar estoque')", "o botao Contar estoque"),
    (4, "Array.from(" + BLOCO_LOJA + ".querySelectorAll('button')).find(b => b.innerText.trim() === 'Registrar perda')", "o botao Registrar perda"),
], rolar=BLOCO_LOJA, hd=340, hc=520)

figura("estoque-precisa-repor", "dono", lambda: "/emporio/estoque?loja=" + id_da_loja("Loja Centro"), [
    (1, "M.S('Precisa repor')", "a lista Precisa repor"),
    (2, "M.TH('Sugestão')", "a coluna Sugestão"),
    (3, "M.B('Encaminhar à Lista')", "o botao Encaminhar à Lista"),
], limite=5, hd=700, hc=900)


def estado_transferencia_nova():
    clicar("Nova transferência")
    time.sleep(1.5)
    escolher("Loja de origem", "Loja Centro")
    escolher("Loja de destino", "Loja da Rodovia")
    escolher_aria("Produto do item 1", "Ferradura nº 4")
    time.sleep(0.8)
    preencher_aria("Quantidade do item 1", "5")
    time.sleep(0.5)


figura("transferencia-nova", "gestor", "/emporio/transferencias", [
    (1, "M.L('Loja de destino')", "o campo Loja de destino"),
    (2, "M.L('Itens')", "a lista de itens"),
    (3, "document.querySelector('[role=dialog] button[type=submit]')", "o botao de enviar"),
], estado=estado_transferencia_nova, hd=900, hc=1300)


def estado_transferencia_receber():
    # A transferencia que o preparo manda da Rodovia para a Centro.
    clicar_na_linha("Em trânsito", "Receber")
    time.sleep(1.5)
    preencher_aria("Chegou de Ferradura nº 4", "6")
    preencher_aria("Chegou de Carrapaticida Pour-on 1 L", "3")


figura("transferencia-receber", "vendedor_centro", "/emporio/transferencias", [
    (1, "M.T('Veio de')", "a origem da transferencia, no alto do painel"),
    (2, "M.todos('input[aria-label^=\"Chegou de\"]')", "o campo Chegou, em cada item"),
    (3, "M.B('Confirmar recebimento')", "o botao Confirmar recebimento"),
], estado=estado_transferencia_receber, hd=700, hc=900)


def estado_aguardando():
    clicar("Resolver diferença")
    time.sleep(1.5)
    escolher("O que aconteceu?", "Perda no caminho")
    preencher("Motivo", "Caixa molhada no caminhão")
    time.sleep(0.5)


figura("transferencia-aguardando-gestor", "gestor", "/emporio/transferencias", [
    (1, "M.T('Milho em Grão: enviados')", "o resumo do que saiu e do que chegou"),
    (2, "M.L('O que aconteceu?')", "o campo O que aconteceu?"),
    (3, "M.L('Motivo')", "o campo Motivo"),
], estado=estado_aguardando, hd=800, hc=1000)

def adicionar_ao_balcao(busca, produto, quantidade):
    preencher_ph("Buscar por nome", busca)
    time.sleep(1.2)
    clicar_no_texto(produto)
    time.sleep(1)
    n = js("document.querySelectorAll('[aria-label^=\"Quantidade do item\"]').length")
    preencher_aria("Quantidade do item " + str(n), quantidade)
    time.sleep(0.5)


def estado_balcao():
    adicionar_ao_balcao("Milho", "Milho em Grão", "2")
    escolher_aria("Apresentação do item 1", "Saca 50 kg")
    adicionar_ao_balcao("Sal Mineral Bovinos Cria", "Sal Mineral Bovinos Cria", "1")
    # O preco vem do cadastro e e texto; o desconto do item e por % (Q327, Q329). 5% fica dentro do limite
    # da loja, sem o pedido de autorizacao do gestor na figura.
    preco = js("(() => { const t = Array.from(document.querySelectorAll('span')).find(s => s.innerText.startsWith('Preço')); return t ? t.innerText : ''; })()") or ""
    print("   " + preco)
    preencher_aria("Desconto do item 1 (%)", "5")
    time.sleep(0.8)


CARTOES_DO_ITEM = "M.todos('div.rounded-lg').filter(e => e.querySelector('[aria-label^=\"Quantidade do item\"]') && !e.querySelector('div.rounded-lg'))"

figura("balcao-venda", "vendedor_centro", "/emporio/vender", [
    (1, "M.A('Buscar produto')", "o campo de busca de produto"),
    (2, CARTOES_DO_ITEM, "a lista de itens da venda"),
    (3, "M.A('Desconto do item 1 (%)')", "o campo Desconto (%) do item"),
    (4, "M.T('Total da venda').parentElement", "o total da venda"),
], estado=estado_balcao, hd=1100, hc=1500)


def estado_pagamento():
    adicionar_ao_balcao("Milho", "Milho em Grão", "2")
    escolher_aria("Apresentação do item 1", "Saca 50 kg")
    clicar("+ Dinheiro")
    time.sleep(0.5)
    clicar("+ PIX")
    time.sleep(0.5)
    preencher_aria("Valor em Dinheiro (R$)", "100,00")
    time.sleep(0.8)


figura("balcao-pagamento", "vendedor_centro", "/emporio/vender", [
    (1, "M.L('Cliente')", "o campo Cliente"),
    (2, "M.todos('button').filter(b => /^\\+ /.test(b.innerText.trim()))", "os botoes de forma de pagamento"),
    (3, "[M.todos('[aria-label^=\"Valor em\"]'), M.C('Falta') || M.C('Troco') || M.C('Pagamento fechado')]", "o valor em cada forma e a linha Falta, Troco ou Pagamento fechado"),
    (4, "M.B('Fechar a venda')", "o botao Fechar a venda"),
], estado=estado_pagamento, hd=2000, hc=2350)


def estado_campos_a_vista():
    adicionar_ao_balcao("Milho", "Milho em Grão", "2")
    escolher_aria("Apresentação do item 1", "Saca 50 kg")
    time.sleep(0.8)


figura("balcao-campos-a-vista", "vendedor_centro", "/emporio/vender", [
    (1, "M.L('Desconto no total (R$, opcional)')", "o campo Desconto no total (R$, opcional)"),
    (2, "M.L('Frete cobrado do cliente (opcional)')", "o campo Frete cobrado do cliente (opcional)"),
    (3, "M.L('Entrega')", "o campo Entrega, com a caixa Pedido para entrega"),
    (4, "M.L('Franqueado (opcional)')", "o campo Franqueado (opcional)"),
    (5, "M.L('Orçamento nº')", "o campo Orçamento nº, com o botao Carregar"),
], estado=estado_campos_a_vista, hd=1600, hc=2200)


def estado_balcao_caixa():
    adicionar_ao_balcao("Ferradura", "Ferradura nº 4", "4")
    time.sleep(0.5)
    # O repositorio e publico e o banco de dev guarda vendedores de roteiros de teste: so a captura
    # mostra "Sem vendedor" e os vendedores da demonstracao. Nao grava nada.
    js(r"""(() => {
      const ok = /^(\d+\s+)?(Sem vendedor|Fernanda Souza|Marcos Oliveira|Rafael Almeida)$/i;
      const campo = Array.from(document.querySelectorAll('main label')).find(l => /^Vendedor/i.test(l.innerText.trim()));
      if (!campo) return;
      campo.parentElement.querySelectorAll('button').forEach(b => { if (!ok.test(b.innerText.trim().replace(/\s+/g, ' '))) b.style.display = 'none'; });
    })()""")
    time.sleep(0.3)


figura("balcao-cliente-vendedor", "caixa", "/emporio/vender", [
    (1, "M.L('Cliente')", "o campo Cliente"),
    (2, "M.A('Trocar cliente')", "o botao Trocar"),
    (3, "M.L('Vendedor (opcional)')", "os botoes de vendedor"),
    (4, "M.B('Fechar a venda')", "o botao Fechar a venda"),
], estado=estado_balcao_caixa, hd=1300, hc=1500)


def abrir_janela_do_cliente():
    """Abre a janela de busca do cliente. O cliente ja comeca como Consumidor
    final, e o botao e o Trocar (aria-label 'Trocar cliente'); sem cliente, e o
    Escolher cliente. Antes da hidratacao o clique nao abre nada: repete."""
    clique = "(() => { const b = Array.from((document.querySelector('main') || document).querySelectorAll('button')).find(x => x.getAttribute('aria-label') === 'Trocar cliente' || x.innerText.trim() === 'Escolher cliente'); if (!b) return false; b.click(); return true; })()"
    fim_em = time.time() + 60
    while time.time() < fim_em:
        js(clique)
        if esperar(lambda: js("!!document.querySelector('[data-escolha=cliente]')"), 5):
            return True
    return False


def estado_escolher_cliente():
    confere("balcao-escolher-cliente: abriu a janela pelo Trocar", abrir_janela_do_cliente())
    preencher_aria("Buscar cliente", "maria")
    # O Buscando... some e a lista do termo digitado aparece.
    esperar(lambda: js("document.querySelectorAll('[data-escolha=cliente] [data-opcao]:not([data-fixo])').length > 0"), 30)
    time.sleep(1)


figura("balcao-escolher-cliente", "vendedor_centro", "/emporio/vender", [
    (1, "M.A('Buscar cliente')", "o campo de busca"),
    (2, "M.todos('[data-fixo]')[0]", "o Consumidor final, no alto da janela"),
    (3, "M.todos('[data-opcao]:not([data-fixo])')[0]", "um cliente achado"),
    (4, "M.B('Não achou? Cadastrar novo')", "o botao Nao achou? Cadastrar novo"),
], estado=estado_escolher_cliente, hd=800, hc=1000)


def estado_orcamento(cliente="Haras Santa Clara"):
    clicar("Orçamento")
    time.sleep(1)
    adicionar_ao_balcao("Arame", "Arame Liso Galvanizado 1000 m", "3")
    adicionar_ao_balcao("Ferradura", "Ferradura nº 4", "10")
    escolher_cliente(cliente)
    preencher("Observação", "Entrega na fazenda, na sexta de manhã.")
    time.sleep(0.6)


figura("orcamento-balcao", "vendedor_centro", "/emporio/vender", [
    (1, "M.B('Orçamento')", "o botao Orcamento, no alto da tela"),
    (2, "M.L('Cliente')", "o campo Cliente"),
    (3, "M.L('Observação')", "o campo Observacao"),
    (4, "M.A('Desconto do item 1 (%)')", "o campo Desconto (%) de um item"),
    (5, "M.L('Desconto no total (R$, opcional)')", "o campo Desconto no total (R$)"),
    (6, "M.todos('p').find(p => M.norm(p.innerText) === 'total do orçamento').parentElement", "o Total do orcamento"),
    (7, "[M.B('Faturar'), M.B('Salvar orçamento')]", "os botoes Faturar e Salvar orcamento"),
], estado=estado_orcamento, hd=2100, hc=1900)


def estado_orcamento_salvo():
    # Maria das Dores Ferreira tem so nome e telefone (Q336): o orcamento salva
    # e o alerta de pendencias aparece.
    # Com Pedido para entrega marcado e sem escolher o endereco (opcional no orcamento),
    # a venda ainda pede o CPF e o endereco: o alerta lista as duas pendencias.
    estado_orcamento("Maria das Dores Ferreira")
    confere("orcamento-salvo: marcou Pedido para entrega", marcar("Pedido para entrega") is True)
    time.sleep(1)
    # Chave fixa: na primeira vez salva, nas seguintes o servidor devolve o
    # MESMO orcamento (repeticao pela chave de operacao), e o roteiro nao enche
    # a lista de orcamentos a cada rodada.
    js("crypto.randomUUID = () => 'manual-emporio-orcamento-salvo-entrega'")
    clicar("Salvar orçamento")
    esperar(lambda: tem_na_tela("salvo, válido até"), 60)
    time.sleep(1)
    # O balcao limpo embaixo do quadro verde nao e o assunto da figura (e a barra do total grudava nele).
    js("(() => { const f = document.querySelector('main form'); if (f) f.style.display = 'none'; })()")


figura("orcamento-salvo", "vendedor_centro", "/emporio/vender", [
    (1, "M.T('Orçamento nº')", "a linha Orcamento no ... salvo, valido ate ..."),
    (2, "M.T('Finalize os dados de entrega antes de fechar a venda').parentElement", "o alerta Finalize os dados de entrega antes de fechar a venda, com o que falta"),
    (3, "[M.B('Imprimir A4'), M.B('Imprimir cupom')]", "Imprimir A4 e Imprimir cupom"),
    (4, "M.B('Faturar agora')", "o botao Faturar agora"),
    (5, "M.B('Novo atendimento')", "o botao Novo atendimento"),
], estado=estado_orcamento_salvo, hd=560, hc=900)

figura("orcamentos-lista", "gestor", "/emporio/orcamentos", [
    (1, "M.A('Filtrar por situação')", "o filtro de situacao"),
    (2, "[M.A('Buscar orçamento'), M.B('Buscar')]", "a busca e o botao Buscar"),
    (3, "M.TH('Situação')", "a coluna Situacao"),
    (4, "M.B('Ver')", "o botao Ver de uma linha"),
], limite=6, hd=760, hc=1100)


def estado_orcamento_faturar():
    time.sleep(0.6)
    preencher("Orçamento nº", str(NUMERO_ORCAMENTO_FATURAR))
    clicar("Carregar")
    esperar(lambda: tem_na_tela("Faturando o orçamento nº"), 60)
    time.sleep(1)


FAIXA = "M.T('Faturando o orçamento nº').closest('[tabindex]')"
figura("orcamento-faturar", "caixa", "/emporio/vender", [
    (1, "M.T('Faturando o orçamento nº').parentElement", "a faixa Faturando o orcamento no ..., com o cliente, o vendedor e Valido ate"),
    (2, "Array.from(" + FAIXA + ".querySelectorAll('p.rounded-md, ul.rounded-md'))", "os avisos da faixa"),
    (3, "M.L('Vendedor (opcional)')", "o campo Vendedor, com O vendedor do orcamento."),
    (4, "M.B('Tirar orçamento')", "o botao Tirar orcamento"),
], estado=estado_orcamento_faturar, hd=1750, hc=2100)

def estado_balcao_entrega():
    adicionar_ao_balcao("Arame", "Arame Liso Galvanizado 1000 m", "2")
    escolher_cliente("Fazenda Pedra Branca")
    time.sleep(0.6)
    confere("balcao-entrega: marcou Pedido para entrega", marcar("Pedido para entrega") is True)
    # As opcoes do cadastro vem de uma leitura: espera o grupo aparecer.
    confere("balcao-entrega: o grupo Endereco de entrega apareceu", bool(esperar(lambda: M_ACHOU("M.L('Endereço de entrega')"), 30)))
    confere("balcao-entrega: escolheu o endereco principal", esperar(lambda: marcar("Endereço principal") is True, 30) is True)
    time.sleep(0.8)


def M_ACHOU(expr):
    return js("(() => { const M = window.__m; try { return !!" + expr + "; } catch (e) { return false; } })()")


figura("balcao-entrega", "vendedor_centro", "/emporio/vender", [
    (1, "M.L('Cliente')", "o campo Cliente"),
    (2, "M.CK('Pedido para entrega')", "a caixa Pedido para entrega"),
    (3, "M.L('Endereço de entrega')", "as escolhas do Endereço de entrega"),
    (4, "M.B('Fechar a venda')", "o botao Fechar a venda"),
], estado=estado_balcao_entrega, hd=1650, hc=2100)


def id_da_venda_para_entrega():
    """Uma venda concluida para entrega em 'Outro endereco' (a do orcamento da demonstracao)."""
    r = api("GET", "/api/v1/emporio/sales")
    boas = [v for v in r["body"]["data"] if v.get("status") == "concluida" and v.get("for_delivery") and v.get("delivery_address_kind") == "outro"]
    return boas[0]["id"]


figura("romaneio-impresso", "vendedor_centro", lambda: "/emporio/imprimir/romaneio/" + id_da_venda_para_entrega() + "?formato=a4", [
    (1, "document.querySelector('.a4 .faixa')", "a faixa ENTREGA"),
    (2, "document.querySelector('.a4 .bloco')", "o cliente e o Endereco de entrega"),
    (3, "document.querySelector('.a4 table')", "a tabela de itens, sem preco, com a caixa de marcar"),
    (4, "document.querySelector('.a4 .assinaturas')", "as assinaturas Separado por, Conferido por e Recebido por"),
    (5, "M.B('Imprimir')", "o botao Imprimir"),
], hd=1000, hc=1500, lc=600)

figura("venda-detalhe", "gestor", lambda: "/emporio/vendas/" + id_da_venda_com_cliente(), [
    (1, "[M.H('Venda nº'), M.T('Vendedor:')]", "o titulo Venda no e a linha Vendedor"),
    (2, "[M.B('Imprimir A4'), M.B('Imprimir cupom')]", "os botoes Imprimir A4 e Imprimir cupom"),
    (3, "[M.S('Itens'), M.S('Pagamentos')]", "as secoes Itens e Pagamentos"),
    (4, "M.B('Devolver')", "o botao Devolver"),
    (5, "M.B('Trocar')", "o botao Trocar"),
    (6, "M.B('Cancelar venda')", "o botao Cancelar venda"),
], hd=900, hc=1200)

figura("venda-impressa", "vendedor_centro", lambda: "/emporio/imprimir/venda/" + id_da_venda_com_cliente() + "?formato=a4", [
    (1, "document.querySelector('.a4 .marca')", "o logo e os dados da loja, no alto a esquerda"),
    (2, "document.querySelector('.a4 .doc')", "o titulo VENDA, com o numero e a data"),
    (3, "document.querySelector('.a4 .rodape')", "o rodape, com Vendedor e Documento sem valor fiscal."),
    (4, "M.B('Imprimir')", "o botao Imprimir"),
# Celular com 600 px: em 390 a folha A4 quebra o dinheiro ("R$ 159,9 / 0").
], hd=900, hc=1300, lc=600)

figura("fiado-lista", "vendedor_centro", "/emporio/fiado", [
    (1, "M.LIN('Chácara Três Irmãos')", "a linha de um cliente"),
    # A marca Vencido depende do dia: a coluna Vencimento esta sempre la.
    # Abaixo do breakpoint md a coluna se chama "Vence" ('vencimento' nao comeca por 'vence').
    (2, "(M.TH('Vencimento') || M.TH('Vence') || M.T('vence '))", "o vencimento (coluna; no celular, a linha vence)"),
    (3, "M.B('Receber')", "o botao Receber"),
], hd=600, hc=800)

figura("fiado-receber", "vendedor_centro", "/emporio/fiado", [
    (1, "M.L('Valor recebido (R$)')", "o campo Valor"),
    (2, "M.L('Como o cliente pagou')", "a forma de pagamento"),
    (3, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Registrar recebimento"),
], estado=lambda: (clicar_na_linha("Chácara Três Irmãos", "Receber"), time.sleep(1.5), preencher("Valor recebido (R$)", "500,00"), time.sleep(0.5)), hd=700, hc=900)

def id_do_cliente(nome):
    r = api("GET", "/api/v1/emporio/customers?q=" + nome.replace(" ", "%20"))
    for c in r["body"]["data"]:
        if c["name"] == nome:
            return c["id"]
    return None


figura("fiado-credito", "dono", lambda: "/emporio/clientes/" + id_do_cliente("Chácara Três Irmãos"), [
    (1, "M.C('Bloqueado: fiado vencido')", "o selo de situacao do fiado"),
    (2, "M.B('Limite e prazo')", "o botao Limite e prazo"),
    (3, "M.B('Liberar fiado hoje')", "o botao Liberar fiado hoje"),
], hd=900, hc=1400)

figura("financeiro-cobranca", "dono", "/emporio/financeiro/receber?aba=vencidos", [
    (1, "M.T('Vencido:')", "o total vencido"),
    (2, "M.C('Chácara Três Irmãos').closest('li').firstElementChild", "o cliente, o valor e os dias"),
    (3, "M.Bs('Cobrar no WhatsApp')[0]", "o botao Cobrar no WhatsApp"),
], limite=4, hd=800, hc=1100)

LINHA_DO_CAIXA_ABERTO = "M.B('Conferir').closest('li')"
figura("caixa-gaveta", "vendedor_centro", "/emporio/caixa?aba=gavetas", [
    # Q153: a gaveta virou os caixas numerados de cada loja.
    (1, LINHA_DO_CAIXA_ABERTO + ".firstElementChild", "a linha de um caixa, com o saldo e a marca Aberto ou Fechado"),
    (2, "Array.from(" + LINHA_DO_CAIXA_ABERTO + ".querySelectorAll('button')).filter(b => ['Sangria', 'Conferir', 'Encerrar'].includes(b.innerText.trim()))", "os botoes da linha do caixa aberto (Sangria, Conferir e Encerrar)"),
    (3, "document.querySelector('nav[aria-label=\"Abas do Caixa\"]')", "a barra de abas do Caixa"),
], limite=4, hd=700, hc=1000)  # Onda 6: sem a secao Movimentos (foi para a aba Movimentos), a tela e curta


def estado_abrir():
    # O Caixa 2 da Rodovia, que o preparo cria fechado: o Abrir da linha dele, e
    # nao o primeiro Abrir da tela.
    ok = js(r"""(() => {
      const li = Array.from(document.querySelectorAll('main li')).find(l => /^Caixa 2\b/.test(l.innerText.trim()));
      const b = li && Array.from(li.querySelectorAll('button')).find(x => x.innerText.trim() === 'Abrir');
      if (!b) return false; b.click(); return true;
    })()""")
    confere("caixa-abrir: achei o Abrir na linha do Caixa 2", bool(ok))
    time.sleep(1.5)
    preencher("Reforço da gerência (R$)", "100,00")
    preencher("Troco contado (R$)", "100,00")
    time.sleep(0.6)


figura("caixa-abrir", "caixa", "/emporio/caixa?aba=gavetas", [
    (1, "M.L('Reforço da gerência (R$)')", "o campo Reforco da gerencia (R$)"),
    (2, "M.T('O sistema espera')", "a frase O sistema espera R$ ... no caixa"),
    (3, "M.L('Troco contado (R$)')", "o campo Troco contado (R$)"),
    (4, "M.L('Motivo da diferença')", "o campo Motivo da diferenca"),
], estado=estado_abrir, hd=700, hc=900)


def estado_sangria():
    clicar("Sangria")
    time.sleep(1.5)
    preencher("Valor retirado (R$)", "200,00")
    preencher("Observação", "Notas de 50 e de 100")
    time.sleep(0.6)


figura("caixa-sangria", "caixa", "/emporio/caixa?aba=gavetas", [
    (1, "M.L('Valor retirado (R$)')", "o campo Valor retirado (R$)"),
    (2, "M.L('Para onde vai')", "o campo Para onde vai"),
    (3, "M.L('Observação')", "o campo Observacao"),
    (4, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Registrar sangria"),
], estado=estado_sangria, hd=700, hc=900)


def estado_encerrar():
    clicar("Encerrar")
    time.sleep(1.5)
    # Contado igual ao esperado; o malote leva tudo menos R$ 300 de troco.
    centavos = esperado_do_painel()
    malote = max(0, centavos - 30000)
    preencher("Valor contado (R$)", reais(centavos))
    time.sleep(0.5)
    preencher("Malote (R$)", reais(malote))
    time.sleep(0.6)


figura("caixa-encerrar", "caixa", "/emporio/caixa?aba=gavetas", [
    (1, "M.L('Valor contado (R$)')", "o campo Valor contado (R$)"),
    (2, "M.L('Malote (R$)')", "o campo Malote (R$)"),
    (3, "M.T('Troco que fica no caixa')", "a frase Troco que fica no caixa"),
    (4, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Encerrar o turno"),
], estado=estado_encerrar, hd=800, hc=1000)


def so_caixas_e_entregas():
    """Esconde, so na captura, as secoes entre os caixas e Aguardando o gerente:
    a figura mostra as entregas junto da linha Com a gerencia."""
    js(r"""(() => {
      const M = window.__m;
      for (const t of ['Contas bancárias', 'A receber do cartão', 'Cheques', 'Transferir dinheiro', 'Transferências do período', 'Taxas de cartão', 'Movimentos']) {
        const h = M.H(t); const s = h && h.closest('section'); if (s) s.style.display = 'none';
      }
      const c = M.H('Loja Centro'); const d = c && c.closest('div.rounded-lg'); if (d && d.parentElement && d.parentElement.children.length > 1) d.style.display = 'none';
    })()""")


ENTREGA = "M.S('Aguardando o gerente').querySelector('tbody tr')"
figura("caixa-entregas", "gestor", "/emporio/caixa?aba=gavetas", [
    (1, ENTREGA + ".querySelector('td')", "uma linha da secao Aguardando o gerente"),
    (2, "Array.from(" + ENTREGA + ".querySelectorAll('button')).find(b => b.innerText.trim() === 'Confirmar')", "o botao Confirmar"),
    (3, "Array.from(" + ENTREGA + ".querySelectorAll('a')).find(b => b.innerText.trim() === 'Relatório do turno')", "o botao Relatorio do turno"),
    (4, "Array.from(M.H('Loja da Rodovia').closest('div.rounded-lg').querySelectorAll('p')).find(p => p.innerText.startsWith('Com a gerência'))", "a linha Com a gerencia, no cartao da loja"),
    (5, "Array.from(M.S('Aguardando o gerente').querySelectorAll('th')).find(h => h.innerText.trim().toUpperCase() === 'DESTINO')", "a coluna Destino"),
], antes=so_caixas_e_entregas, limite=4, hd=1320, hc=1700)


def esperado_do_painel():
    """O valor da frase 'O sistema espera R$ ...' do painel aberto, em centavos."""
    t = js("(() => { const p = Array.from(document.querySelectorAll('[role=dialog] p')).find(x => x.innerText.startsWith('O sistema espera')); return p ? p.querySelector('strong').innerText : ''; })()") or ""
    return int("".join(ch for ch in t if ch.isdigit()) or "0")


def reais(c):
    return "{:,}".format(c // 100).replace(",", ".") + "," + "{:02d}".format(c % 100)


def estado_conferir():
    clicar("Conferir")
    time.sleep(1.5)
    # Uma falta pequena, qualquer que seja o saldo do dia: o Motivo fica obrigatorio.
    preencher("Valor contado (R$)", reais(max(0, esperado_do_painel() - 1250)))
    preencher("Motivo da diferença", "Troco dado a maior")
    time.sleep(0.6)


figura("caixa-conferir", "vendedor_centro", "/emporio/caixa?aba=gavetas", [
    (1, "M.T('O sistema espera')", "o valor esperado"),
    (2, "M.L('Valor contado (R$)')", "o campo Valor contado"),
    (3, "M.L('Motivo da diferença')", "o campo Motivo da diferença"),
    (4, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Registrar conferencia"),
], estado=estado_conferir, hd=700, hc=900)

figura("caixa-cartao-cheques", "gestor", "/emporio/caixa?aba=receber", [
    (1, "M.S('A receber do cartão')", "a secao A receber do cartao"),
    (2, "M.S('Cheques')", "a secao Cheques"),
    # Onda 6: o botao Transferir dinheiro foi para a aba Transferencias; a marca 3 passou a ser a secao Boletos.
    (3, "M.S('Boletos')", "a secao Boletos"),
], limite=3, hd=1100, hc=1500)  # Onda 6: sem rolar, para a barra de abas aparecer inteira

figura("despesas-fixas", "gestor", "/emporio/financeiro/pagar?aba=fixas", [
    (1, "M.B('Nova despesa fixa')", "o botao Nova despesa fixa"),
    (2, "M.TH('Rateio')", "a coluna Rateio"),
    (3, "document.querySelector('nav[aria-label=\"Abas do A pagar\"]')", "a barra de abas (Contas, Despesas fixas e Vendeu, Pagou)"),
    (4, "M.Bs('Mudar valor')[0]", "o botao Mudar valor"),
], limite=4, hd=1100, hc=1700)


def id_da_loja_centro():
    return id_da_loja("Loja Centro")


figura("estatisticas-visao-geral", "dono", "/emporio/estatisticas", [
    (1, "document.querySelector('[role=group][aria-label=\"Período\"]')", "o filtro de periodo"),
    (2, "document.querySelector('nav[aria-label=\"Abas das Estatísticas\"]')", "a barra de abas"),
    (3, "M.C('no mesmo período')", "a frase que compara com o mes passado"),
    (4, "M.S('Financeiro')", "o cartao Financeiro"),
    (5, "M.S('Resultado')", "o cartao Resultado"),
], hd=1000, hc=2300)

# O dono, com a loja escolhida no topo (?loja=, que o seletor adota): o gestor do
# cenario so ve a soma em "Todas", sem o detalhe do mes.
figura("resultado-loja", "dono", lambda: "/emporio/estatisticas?aba=resultado&loja=" + id_da_loja_centro(), [
    (1, "document.querySelector('[role=group][aria-label=\"Período\"]')", "o filtro de periodo"),
    (2, "[M.LN('Vendas'), M.LN('(-) Custo das mercadorias'), M.LN('= Margem')]", "as linhas de vendas, custo e margem"),
    (3, "M.LN('(-) Perdas e quebras')", "a linha de perdas e quebras"),
    # O aviso "Este resultado e uma estimativa" so aparece quando falta custo ou ha conta fixa
    # sem pagar, e isso muda com o estado da conta: o alvo estavel e a linha das despesas fixas.
    (4, "M.LN('(-) Despesas fixas')", "a linha Despesas fixas"),
], hd=900, hc=1200)


def esconder_acompanhamento():
    js("(() => { const M = window.__m; const s = M.S('Acompanhamento do mês'); if (s) s.style.display = 'none'; })()")


figura("resultado-equilibrio", "dono", lambda: "/emporio/estatisticas?aba=resultado&loja=" + id_da_loja_centro(), [
    (1, "M.S('Ponto de equilíbrio')", "o ponto de equilibrio"),
    # Batido ou nao depende do mes: serve uma das duas frases de resultado-mes.tsx,
    # e so dentro da secao (um "Faltam" de outra parte da tela nao conta).
    (2, "Array.from(M.S('Ponto de equilíbrio').querySelectorAll('p')).find(p => { const t = M.norm(p.innerText); return t === 'o ponto de equilíbrio do mês já foi batido.' || (t.startsWith('faltam r$') && t.endsWith(' em vendas.')); })", "a frase que diz se o ponto foi batido ou quanto falta"),
    (3, "M.H('Mais dão margem').parentElement", "a lista Mais dão margem"),
    (4, "M.S('Vendas com margem negativa')", "a lista Vendas com margem negativa"),
], antes=esconder_acompanhamento, rolar="M.H('Ponto de equilíbrio')", limite=4, hd=1250, hc=1900)


def periodo_do_relatorio():
    """Os ultimos 30 dias, para o print ter as vendas do cenario em qualquer
    dia do mes (o padrao da tela comeca no dia 1)."""
    import datetime
    hoje = datetime.date.today()
    return "/emporio/estatisticas?aba=vendas&de=" + (hoje - datetime.timedelta(days=30)).isoformat() + "&ate=" + hoje.isoformat()


figura("relatorios-periodo", "gestor", periodo_do_relatorio, [
    (1, "document.querySelector('[role=group][aria-label=\"Período\"]')", "o filtro de periodo, com os campos De e Ate"),
    (2, "document.querySelector('nav[aria-label=\"Abas das Estatísticas\"]')", "a barra de abas, com Vendas escolhida"),
    (3, "M.S('Por origem')", "o bloco Por origem"),
    (4, "M.S('Vendas por vendedor')", "o bloco Vendas por vendedor"),
], limite=5, hd=2400, hc=3000)


def estado_historico():
    # O filtro de verdade: escolhe uma acao, filtra e abre o "O que mudou".
    js(r"""(() => {
      const s = document.getElementById('hist-action');
      const o = Array.from(s.options).find(x => x.text.trim() === 'Mudou um preço');
      if (!o) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value);
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()""")
    js("Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Filtrar').click()")
    time.sleep(2)
    esperar(lambda: js("document.readyState === 'complete' && location.search.includes('action=')"), 60)
    time.sleep(3)
    inicializar_pagina()
    ocultar_fixtures()
    js("(() => { const d = document.querySelector('main ul details'); if (d) d.open = true; })()")
    time.sleep(0.5)


figura("historico-filtros", "dono", "/emporio/historico", [
    (1, "M.B('Filtrar').closest('form')", "os filtros de pessoa, loja, periodo e acao"),
    (2, "Array.from(document.querySelectorAll('main ul > li')).find(l => l.getBoundingClientRect().height > 0 && l.style.display !== 'none')", "uma linha da lista"),
    (3, "document.querySelector('main ul details[open] ul')", "o antes e o depois de uma edicao"),
], estado=estado_historico, hd=900, hc=1300)

def estado_acordo():
    """Abre o painel Fazer acordo da ficha e monta as parcelas (3 de 30 dias)."""
    for _ in range(10):
        clicar("Fazer acordo")
        time.sleep(1.5)
        if js("!!document.querySelector('[role=dialog]')"):
            break
    preencher("Parcelas", "3")
    clicar("Montar parcelas")
    time.sleep(1)


figura("fiado-acordo", "dono", lambda: "/emporio/clientes/" + id_do_cliente("Chácara Três Irmãos"), [
    (1, "M.L('Fiados do acordo')", "os fiados do acordo"),
    (2, "M.B('Montar parcelas')", "o botao Montar parcelas"),
    (3, "M.L('Parcelas do acordo')", "as parcelas do acordo"),
    (4, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Fechar o acordo"),
], estado=estado_acordo, hd=1100, hc=1700)

figura("financeiro-aprovacoes", "dono", "/emporio/financeiro/aprovacoes", [
    (1, "document.querySelector('nav[aria-label=\"Filtrar pedidos\"]')", "o filtro Esperando e Decididos"),
    (2, "M.C('pediu em').parentElement", "o valor do pedido, quem pediu e de onde sai"),
    (3, "M.B('Aprovar')", "o botao Aprovar"),
    (4, "M.B('Recusar')", "o botao Recusar"),
], limite=3, hd=800, hc=1100)


def id_da_conta_bancaria():
    pos = api("GET", "/api/v1/emporio/finance/today")["body"]["data"]["positions"]
    return next(p["id"] for p in pos if p["kind"] == "conta")


figura("financeiro-extrato", "dono", lambda: "/emporio/caixa/extrato?lugar=conta:" + id_da_conta_bancaria(), [
    (1, "M.C('Não conferidas')", "o filtro Não conferidas"),
    (2, "M.C('A conferir no período')", "o total a conferir"),
    (3, "M.TH('Conferência')", "a coluna Conferência"),
    (4, "M.Bs('Conferir com o banco')[0]", "o botao Conferir com o banco"),
    (5, "M.B('Marcar como conferidas')", "o botao Marcar como conferidas"),
], rolar="M.H('Extrato')", limite=8, hd=900, hc=1300)


def preparar_conciliacao():
    """A conciliacao (Entrega 5): importa, pela API, um OFX ficticio MONTADO a partir dos movimentos sem carimbo da conta
    (mesmo valor e mesma data), mais uma tarifa que o Tibe nao tem. Assim a tela mostra sugestoes fortes sem depender do
    valor do cenario. Idempotente: o mesmo arquivo na segunda passada (o celular) volta 409 e nada duplica."""
    conta = id_da_conta_bancaria()
    hoje = datetime.date.today()
    de = (hoje - datetime.timedelta(days=80)).isoformat()
    ex = api("GET", "/api/v1/emporio/finance/statement?kind=conta&id=" + conta + "&de=" + de + "&ate=" + hoje.isoformat())["body"]["data"]
    vistos = set()
    escolhidos = []
    for l in ex.get("lines") or []:
        chave = (l["direction"], round(float(l["amount"]), 2))
        if l["kind"] == "movimento" and not l.get("reconciled_at") and chave not in vistos and l["occurred_on"] <= hoje.isoformat():
            vistos.add(chave)
            escolhidos.append(l)
        if len(escolhidos) == 3:
            break
    confere("conciliacao-banco: a conta tem movimentos sem carimbo para o OFX", len(escolhidos) >= 2, len(escolhidos))
    if len(escolhidos) < 2:
        return "/emporio/caixa/conciliacao?conta=" + conta
    transacoes = []
    for i, l in enumerate(escolhidos):
        sinal = 1 if l["direction"] == "entrada" else -1
        transacoes.append("<STMTTRN>\n<TRNTYPE>" + ("CREDIT" if sinal > 0 else "DEBIT") + "\n<DTPOSTED>" + l["occurred_on"].replace("-", "") + "120000[-3:BRT]\n<TRNAMT>" + ("%.2f" % (sinal * float(l["amount"]))) + "\n<FITID>MANUAL" + l["occurred_on"].replace("-", "") + str(i) + "\n<MEMO>" + ("PIX RECEBIDO CLIENTE EXEMPLO" if sinal > 0 else "PAGTO FORNECEDOR EXEMPLO") + " " + str(i + 1) + "\n</STMTTRN>")
    ultimo = max(l["occurred_on"] for l in escolhidos)
    transacoes.append("<STMTTRN>\n<TRNTYPE>SRVCHG\n<DTPOSTED>" + ultimo.replace("-", "") + "120000[-3:BRT]\n<TRNAMT>-14.90\n<FITID>MANUALTARIFA\n<MEMO>TARIFA PACOTE DE SERVICOS\n</STMTTRN>")
    ofx = "\n".join([
        "OFXHEADER:100", "DATA:OFXSGML", "VERSION:102", "SECURITY:NONE", "ENCODING:USASCII", "CHARSET:1252", "COMPRESSION:NONE", "OLDFILEUID:NONE", "NEWFILEUID:NONE", "",
        "<OFX>", "<BANKMSGSRSV1>", "<STMTTRNRS>", "<TRNUID>1", "<STMTRS>", "<CURDEF>BRL", "<BANKACCTFROM>", "<BANKID>237", "<BRANCHID>0001", "<ACCTID>0001234-5", "<ACCTTYPE>CHECKING", "</BANKACCTFROM>",
        "<BANKTRANLIST>", "<DTSTART>" + min(l["occurred_on"] for l in escolhidos).replace("-", ""), "<DTEND>" + ultimo.replace("-", ""),
    ] + transacoes + ["</BANKTRANLIST>", "</STMTRS>", "</STMTTRNRS>", "</BANKMSGSRSV1>", "</OFX>", ""])
    r = api("POST", "/api/v1/emporio/bank-accounts/" + conta + "/statement-imports", {"file_name": "extrato-exemplo.ofx", "content": ofx})
    confere("conciliacao-banco: o OFX de exemplo entra (ou ja tinha entrado)", r["status"] in (200, 201, 409), r)
    return "/emporio/caixa/conciliacao?conta=" + conta


figura("conciliacao-banco", "dono", preparar_conciliacao, [
    (1, "M.B('Importar extrato (OFX)')", "o botao Importar extrato (OFX)"),
    (2, "M.C('Forte')", "a marca Forte"),
    (3, "M.T('Confirmar as fortes')", "o botao Confirmar as fortes"),
    (4, "M.Bs('Ignorar')[0]", "o botao Ignorar"),
], limite=4, hd=900, hc=1500)

# ---- Documento Mestre, Entrega 4c-1: o dinheiro entre empresas ----
# A conta de demonstracao tem UMA empresa, e uma segunda mudaria outras telas do manual (o filtro de empresa aparece
# em todo o Caixa). Estas tres figuras saem de uma conta propria, montada por scripts/_cenario-emporio-entre-empresas.ts
# (--nomes-do-manual): duas empresas, uma loja e uma conta bancaria em cada. A sessao se chama 'grupoee'.
ENTRE_EMPRESAS = "/emporio/caixa/entre-empresas"


def escolher_pelo_inicio(rotulo, inicio):
    """Escolhe, no Select do campo `rotulo` do painel, a opcao cujo texto COMECA com `inicio` (o saldo no fim muda)."""
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]') || document; const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + json.dumps(rotulo) + "); return l && document.getElementById(l.htmlFor); })()"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + json.dumps(inicio) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def preencher_pelo_aria(aria, valor):
    return js("(() => { const raiz = document.querySelector('[role=dialog]') || document; const el = raiz.querySelector('input[aria-label=' + JSON.stringify(" + json.dumps(aria) + ") + ']'); if (!el) return 'SEM CAMPO'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + json.dumps(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")


def dia_do_manual(delta):
    return (datetime.date.today() + datetime.timedelta(days=delta)).isoformat()


def preparar_entre_empresas():
    """Deixa na conta do grupo UMA transferencia com obrigacao (R$ 5.000,00 em duas parcelas) e uma devolucao em parte
    (R$ 1.000,00 da parcela 1), para a posicao ter o que mostrar. Chaves fixas: a segunda passada (celular) repete e nada duplica."""
    ids = {c["name"]: c["id"] for c in (api("GET", "/api/v1/emporio/bank-accounts")["body"]["data"] or [])}
    matriz, filial = ids.get("Banco Matriz"), ids.get("Banco Filial")
    confere("entre-empresas: achei as duas contas do grupo", bool(matriz) and bool(filial), str(list(ids)[:6]))
    if not (matriz and filial):
        return ENTRE_EMPRESAS
    r = api("POST", "/api/v1/emporio/finance/intercompany/transfers", {
        "operation_key": "manual-entre-empresas-transferencia",
        "from_bank_account_id": matriz,
        "to_bank_account_id": filial,
        "amount": 5000,
        "obrigacao_de_devolver": True,
        "parcelas": [{"due_date": dia_do_manual(30), "amount": 2500}, {"due_date": dia_do_manual(60), "amount": 2500}],
        "notes": "Empréstimo para a safra",
    })
    confere("entre-empresas: a transferencia de exemplo entra (ou ja tinha entrado)", r["status"] in (200, 201, 409), r)
    pares = (api("GET", "/api/v1/emporio/finance/intercompany/position")["body"]["data"] or {}).get("pairs") or []
    filial_frente = next((p for p in pares if p["company"]["name"] == "Insumos Filial"), None)
    parcela = next((t for t in (filial_frente or {}).get("titles", []) if t["direction"] == "pagar" and t["installment_no"] == 1), None)
    if parcela:
        r = api("POST", "/api/v1/emporio/finance/intercompany/repayments", {
            "operation_key": "manual-entre-empresas-devolucao",
            "payable_entry_id": parcela["entry_id"],
            "amount": 1000,
            "from_bank_account_id": filial,
            "to_bank_account_id": matriz,
            "occurred_on": dia_do_manual(0),
        })
        confere("entre-empresas: a devolucao em parte de exemplo entra (ou ja tinha entrado)", r["status"] in (200, 201, 409), r)
    return ENTRE_EMPRESAS


def estado_entre_empresas_transferir():
    clicar("Transferir entre empresas")
    esperar(painel_aberto, 20)
    # O painel abre antes de o formulario montar: espera os campos.
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)
    confere("entre-empresas-transferir: conta de saida escolhida", escolher_pelo_inicio("Conta de saída", "Sementes Matriz: Banco Matriz") is True)
    confere("entre-empresas-transferir: conta de entrada escolhida", escolher_pelo_inicio("Conta de entrada", "Insumos Filial: Banco Filial") is True)
    preencher("Valor (R$)", "3000,00")
    confere("entre-empresas-transferir: obrigacao escolhida", escolher_pelo_inicio("Tem obrigação de devolver?", "Sim, é um empréstimo") is True)
    time.sleep(0.6)
    clicar("Adicionar parcela")
    time.sleep(0.4)
    preencher_pelo_aria("Vencimento da parcela 1", dia_do_manual(30))
    preencher_pelo_aria("Valor da parcela 1", "1000,00")
    preencher_pelo_aria("Vencimento da parcela 2", dia_do_manual(60))
    preencher_pelo_aria("Valor da parcela 2", "2000,00")
    preencher("Tarifa do banco (R$)", "9,90")
    time.sleep(0.5)


def estado_entre_empresas_devolver():
    confere("entre-empresas-devolver: abri o Devolver da parcela 2", clicar_na_linha("A pagar, parcela 2", "Devolver"))
    esperar(painel_aberto, 20)
    time.sleep(0.8)


figura("entre-empresas-posicao", "grupoee", preparar_entre_empresas, [
    (1, "M.B('Transferir entre empresas')", "o botao Transferir entre empresas"),
    (2, "M.B('Baixar CSV')", "o botao Baixar CSV"),
    # A do SEGUNDO par: e o lado de quem emprestou, o que tem direitos em aberto (no primeiro par ela e zero).
    (3, "M.todos('td').filter(x => M.norm(x.innerText) === 'direitos (a receber)')[1]", "a linha Direitos (a receber)"),
    (4, "M.C('Posição líquida')", "a frase Posicao liquida"),
    (5, "M.B('Devolver')", "o botao Devolver"),
], hd=1000, hc=1700)

figura("entre-empresas-transferir", "grupoee", preparar_entre_empresas, [
    (1, "M.L('Conta de entrada')", "o campo Conta de entrada"),
    (2, "M.L('Tem obrigação de devolver?')", "o campo Tem obrigacao de devolver?"),
    (3, "M.L('Parcelas da devolução')", "o campo Parcelas da devolucao"),
    (4, "M.L('Tarifa do banco (R$)')", "o campo Tarifa do banco"),
], estado=estado_entre_empresas_transferir, hd=1000, hc=1500)

figura("entre-empresas-devolver", "grupoee", preparar_entre_empresas, [
    (1, "M.L('Conta de saída (de quem deve)')", "o campo Conta de saida (de quem deve)"),
    (2, "M.L('Valor (R$)')", "o campo Valor"),
    (3, "M.L('Data da devolução')", "o campo Data da devolucao"),
    (4, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Devolver"),
], estado=estado_entre_empresas_devolver, hd=700, hc=1000)

# As figuras da Entrega 4c-1b (importar a planilha de centros e receber por titulo) saem de uma conta propria, montada por
# scripts/_cenario-emporio-centros-e-titulos.ts (--nomes-do-manual): a sessao se chama 'ct'. Rodam sozinhas, sem o preparo
# da demonstracao: FIGURAS=centros-importar-previa,receber-por-titulo,receber-titulos-marcados.
FIGURAS_DA_4C1B = ["centros-importar-previa", "receber-por-titulo", "receber-titulos-marcados"]


def estado_centros_importar_previa():
    pasta = tempfile.mkdtemp(prefix="tibe-planilha-manual-")
    r = subprocess.run([shutil.which("python") or "python", os.path.join(os.getcwd(), "scripts", "navegador", "_planilha-de-centros.py"), pasta, "--nomes-do-manual"], capture_output=True, text=True, encoding="utf-8")
    confere("centros-importar-previa: gerei a planilha de exemplo", r.returncode == 0, r.stderr[-200:])
    esperar(lambda: js("!!Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Importar planilha')"), 60)
    fim_em = time.time() + 90
    while time.time() < fim_em and not painel_aberto():
        clicar("Importar planilha")
        esperar(painel_aberto, 4)
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)
    raiz = cdp("DOM.getDocument", depth=0)["root"]["nodeId"]
    no = cdp("DOM.querySelector", nodeId=raiz, selector="[role=dialog] input[type=file]")["nodeId"]
    cdp("DOM.setFileInputFiles", files=[os.path.join(pasta, "planilha-de-centros.xlsx")], nodeId=no)
    time.sleep(0.8)
    enviar_painel()
    confere("centros-importar-previa: a previa chegou", bool(esperar(lambda: "a reposicionar" in (js("(document.querySelector('[role=dialog]') || {innerText: ''}).innerText") or ""), 60)))
    time.sleep(0.8)
    shutil.rmtree(pasta, ignore_errors=True)


def marcar_titulo(trecho):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(x => x.innerText.includes(" + json.dumps(trecho) + ")); const i = tr && tr.querySelector('input[type=checkbox]'); if (!i) return false; if (!i.checked) i.click(); return i.checked; })()")


def estado_receber_por_titulo():
    esperar(lambda: js("!!document.querySelector('main tbody input[type=checkbox]')"), 90)
    time.sleep(1.5)
    confere("receber-por-titulo: marquei a venda nova", bool(esperar(lambda: marcar_titulo("30,00"), 30)))
    time.sleep(0.8)


def estado_receber_titulos_marcados():
    estado_receber_por_titulo()
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        clicar("Receber os marcados (1)")
        esperar(painel_aberto, 4)
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)


figura("centros-importar-previa", "ct", "/emporio/centros-de-custo", [
    (1, "M.L('Arquivo da planilha')", "o campo Arquivo da planilha"),
    (2, "M.L('Vale a partir de')", "o campo Vale a partir de"),
    (3, "M.C('a criar').parentElement", "os totais da previa"),
    (4, "M.X('Reposicionar')", "a marca Reposicionar"),
    (5, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Importar centros"),
], estado=estado_centros_importar_previa, hd=1000, hc=1500)

figura("receber-por-titulo", "ct", "/emporio/financeiro/receber", [
    (1, "M.L('Buscar título')", "o campo Buscar titulo"),
    (2, "M.B('Receber os marcados (1)')", "o botao Receber os marcados"),
    (3, "document.querySelector('main tbody tr input[type=checkbox]:checked')", "a caixa de marcar de um titulo"),
    (4, "M.TH('Vencimento')", "o cabecalho Vencimento"),
    (5, "M.TH('Em aberto')", "a coluna Em aberto"),
    (6, "(M.C('Total geral:') || M.C('Total em aberto')).parentElement", "o rodape com o total geral e o marcado"),
], estado=estado_receber_por_titulo, hd=1400, hc=1900, cantos={("celular", 1): 0})

figura("receber-titulos-marcados", "ct", "/emporio/financeiro/receber", [
    (1, "M.A('Valor a receber de Venda nº 2 (Maria Souza)')", "o valor do titulo"),
    (2, "M.X('Total').parentElement", "a linha Total"),
    (3, "M.L('Como pagaram')", "o campo Como pagaram"),
    (4, "M.L('Loja que recebe')", "o campo Loja que recebe"),
], estado=estado_receber_titulos_marcados, hd=900, hc=1300)

# As figuras da Entrega 4c-2 (o encontro de contas) saem de uma conta propria, montada por
# scripts/_cenario-emporio-encontro-de-contas.ts (--nomes-do-manual): a sessao se chama 'ec'. Rodam sozinhas, sem o preparo da
# demonstracao: FIGURAS=encontro-de-contas-titulos,encontro-de-contas-resumo. Misturar com as da 4c-1b nao funciona (sessoes
# diferentes): rode em duas passadas.
FIGURAS_DA_4C2 = ["encontro-de-contas-titulos", "encontro-de-contas-resumo"]


def pagina_do_encontro():
    """O endereco do encontro da Matriz com o par cliente e fornecedor, ja escolhido (a figura mostra os dois quadros)."""
    empresas = {c["name"]: c["id"] for c in (api("GET", "/api/v1/emporio/companies")["body"]["data"] or [])}
    matriz = empresas.get("Sementes Matriz", "")
    pares = ((api("GET", "/api/v1/emporio/finance/offsets/candidates?company_id=" + matriz)["body"] or {}).get("data") or {}).get("pairs") or []
    confere("encontro: achei o par cliente e fornecedor", len(pares) == 1, str(pares)[:200])
    if not pares:
        return "/emporio/financeiro/encontro-de-contas"
    return "/emporio/financeiro/encontro-de-contas?empresa=" + matriz + "&cliente=" + pares[0]["customer"]["id"] + "&fornecedor=" + pares[0]["supplier"]["id"]


def estado_encontro_titulos():
    esperar(lambda: js("document.querySelectorAll('main input[aria-label=\"Marcar todos os títulos da lista\"]').length") == 2, 90)
    time.sleep(1.5)
    js("Array.from(document.querySelectorAll('main input[aria-label=\"Marcar todos os títulos da lista\"]')).forEach(i => { if (!i.checked) i.click(); })")
    confere("encontro-de-contas-titulos: os dois lados marcados, os dois lados somam o mesmo valor", bool(esperar(lambda: "Os dois lados somam o mesmo valor" in (js("document.querySelector('main').innerText") or ""), 30)))
    time.sleep(0.8)


def estado_encontro_resumo():
    estado_encontro_titulos()
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        clicar("Conferir e confirmar o encontro")
        esperar(painel_aberto, 4)
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)


figura("encontro-de-contas-titulos", "ec", pagina_do_encontro, [
    (1, "M.TH('Parte')", "a coluna Parte"),
    (2, "M.L('Valor do encontro')", "o campo Valor do encontro"),
    (3, "M.C('Os dois lados somam o mesmo valor').parentElement", "a soma dos dois lados"),
    (4, "M.B('Conferir e confirmar o encontro')", "o botao Conferir e confirmar o encontro"),
], estado=estado_encontro_titulos, hd=1500, hc=2300)

figura("encontro-de-contas-resumo", "ec", pagina_do_encontro, [
    (1, "M.L('A receber de cliente, compensado')", "o lado a receber"),
    (2, "M.L('A pagar a fornecedor, compensado')", "o lado a pagar"),
    (3, "M.L('Data do encontro')", "o campo Data do encontro"),
    (4, "M.L('Termo ou referência')", "o campo Termo ou referencia"),
    (5, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Confirmar"),
], estado=estado_encontro_resumo, hd=1000, hc=1300)

# As figuras da Entrega 4c-3 (juros e multa) saem de uma conta propria, montada por
# scripts/_cenario-emporio-juros-e-multa.ts (--nomes-do-manual): a sessao se chama 'jm'. Rodam sozinhas:
# FIGURAS=juros-e-multa-configuracoes,juros-e-multa-receber
FIGURAS_DA_4C3 = ["juros-e-multa-configuracoes", "juros-e-multa-receber"]


def estado_juros_configuracoes():
    """Abre o Mudar do bloco 'Ao receber' e o deixa como a pessoa deixaria antes de salvar: ligado, 2, 1 e 0 (nada e gravado)."""
    rotulo = "Mudar juros e multa de Sementes Matriz, ao receber"
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        js("(() => { const b = document.querySelector('button[aria-label=' + " + json.dumps(json.dumps(rotulo)) + " + ']'); if (b) b.click(); })()")
        esperar(painel_aberto, 4)
    esperar(lambda: js("document.querySelectorAll('[role=dialog] label').length") or 0, 20)
    time.sleep(0.8)
    marcar("Cobrar juros e multa automaticamente", True)
    preencher("Multa (%)", "2")
    preencher("Juros (% ao mês)", "1")
    preencher("Carência (dias)", "0")
    time.sleep(0.6)


def estado_juros_receber():
    """Liga a regra da empresa ao receber (2%, 1% ao mes, sem carencia), marca o titulo vencido e abre o painel de receber."""
    empresas = {c["name"]: c["id"] for c in (api("GET", "/api/v1/emporio/companies")["body"]["data"] or [])}
    resposta = api("PUT", "/api/v1/emporio/finance/charge-rules", {"company_id": empresas.get("Sementes Matriz", ""), "side": "receber", "active": True, "fine_pct": 2, "interest_month_pct": 1, "grace_days": 0})
    confere("juros-e-multa-receber: a regra da empresa ao receber esta ligada", resposta["status"] == 200, str(resposta)[:200])
    esperar(lambda: js("!!document.querySelector('main tbody input[type=checkbox]')"), 90)
    time.sleep(1.5)
    confere("juros-e-multa-receber: marquei o titulo da Ana", bool(esperar(lambda: marcar_titulo("Ana Souza"), 30)))
    time.sleep(0.8)
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        clicar("Receber os marcados (1)")
        esperar(painel_aberto, 4)
    confere("juros-e-multa-receber: a previa chegou (campo Juros)", bool(esperar(lambda: js("!!Array.from(document.querySelectorAll('[role=dialog] input[aria-label]')).find(e => e.getAttribute('aria-label').startsWith('Juros (R$) de'))"), 60)))
    time.sleep(1.2)


figura("juros-e-multa-configuracoes", "jm", "/emporio/configuracoes", [
    (1, "M.CK('Cobrar juros e multa')", "a caixa Ligado"),
    (2, "M.L('Multa (%)')", "o campo Multa"),
    (3, "M.L('Juros (% ao mês)')", "o campo Juros"),
    (4, "M.L('Carência (dias)')", "o campo Carencia"),
], estado=estado_juros_configuracoes, hd=900, hc=1300)

figura("juros-e-multa-receber", "jm", "/emporio/financeiro/receber", [
    (1, "M.A('Valor a receber de Venda nº 1 (Ana Souza)')", "o valor a receber do titulo"),
    (2, "M.A('Juros (R$) de Venda nº 1 (Ana Souza)')", "o campo Juros"),
    (3, "M.A('Multa (R$) de Venda nº 1 (Ana Souza)')", "o campo Multa"),
    (4, "M.C('Calculado:')", "a linha Calculado"),
], estado=estado_juros_receber, hd=1000, hc=1500, cantos={("celular", 1): 6})

# As figuras da Entrega 6a (fechamento do mes) saem de uma conta propria, montada por
# scripts/_cenario-emporio-fechamento.ts (--nomes-do-manual): a sessao se chama 'fe'. Rodam sozinhas:
# FIGURAS=fechamento-lista,fechamento-previa
FIGURAS_DA_6A = ["fechamento-lista", "fechamento-previa", "fechamento-resultado"]


def estado_fechamento_lista():
    """Fecha o financeiro de dois meses atras (pela API, 409 se ja esta fechado) para a lista mostrar os dois estados."""
    hoje = datetime.date.today()
    mes_atras = (hoje.replace(day=1) - datetime.timedelta(days=1)).replace(day=1)
    dois_atras = (mes_atras - datetime.timedelta(days=1)).strftime("%Y-%m")
    empresas = {c["name"]: c["id"] for c in (api("GET", "/api/v1/emporio/companies")["body"]["data"] or [])}
    r = api("POST", "/api/v1/emporio/finance/period-closes", {"company_id": empresas.get("Sementes Matriz", ""), "month": dois_atras})
    confere("fechamento-lista: o mes de dois meses atras esta fechado", r["status"] in (201, 409), str(r)[:200])
    ir("/emporio/financeiro/fechamentos")
    esperar(lambda: js("!!document.querySelector('main tr[data-mes]')"), 90)
    time.sleep(1.5)


def estado_fechamento_previa():
    """Abre a previa do mes passado (nada e gravado: a figura sai antes de confirmar)."""
    esperar(lambda: js("!!document.querySelector('main tr[data-mes]')"), 90)
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        js("(() => { const b = Array.from(document.querySelectorAll('main tbody button')).find(x => x.innerText.trim() === 'Fechar o financeiro'); if (b) b.click(); })()")
        esperar(painel_aberto, 4)
    confere("fechamento-previa: a previa chegou (Resumo do mes)", bool(esperar(lambda: "Resumo do mês" in (js("document.querySelector('[role=dialog]').innerText") or ""), 90)))
    time.sleep(1.2)


def estado_fechamento_resultado():
    """Abre a previa do resultado do mes passado (nada e gravado: a figura sai antes de confirmar)."""
    esperar(lambda: js("!!document.querySelector('main tr[data-mes]')"), 90)
    fim_em = time.time() + 60
    while time.time() < fim_em and not painel_aberto():
        js("(() => { const b = Array.from(document.querySelectorAll('main tbody button')).find(x => x.innerText.trim() === 'Fechar o resultado'); if (b) b.click(); })()")
        esperar(painel_aberto, 4)
    confere("fechamento-resultado: a previa chegou (Resumo do mes)", bool(esperar(lambda: "Resumo do mês" in (js("document.querySelector('[role=dialog]').innerText") or ""), 90)))
    time.sleep(1.2)


figura("fechamento-lista", "fe", "/emporio/financeiro/fechamentos", [
    (1, "M.TH('Financeiro')", "a coluna Financeiro"),
    (2, "M.B('Fechar o financeiro')", "o botao Fechar o financeiro"),
    (3, "M.B('Reabrir')", "o botao Reabrir"),
    (4, "M.C('Histórico (1)')", "o Historico do mes"),
], estado=estado_fechamento_lista, hd=700, hc=1100)

figura("fechamento-previa", "fe", "/emporio/financeiro/fechamentos", [
    (1, "M.S('Resumo do mês')", "o resumo do mes"),
    (2, "M.S('Pendências')", "as pendencias"),
    (3, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Fechar o mes"),
], estado=estado_fechamento_previa, hd=1000, hc=1500)

figura("fechamento-resultado", "fe", "/emporio/financeiro/fechamentos", [
    (1, "M.S('Resumo do mês')", "o resumo do mes"),
    (2, "M.S('Pendências')", "as pendencias"),
    (3, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Fechar o resultado"),
], estado=estado_fechamento_resultado, hd=1000, hc=1500)

FIGURAS_DA_7A = ["dre-quadro", "dre-origem", "configuracoes-resultados"]


def estado_dre_quadro():
    """Espera a DRE e abre as despesas fixas nos subcentros (nada e gravado)."""
    confere("dre-quadro: a DRE carregou", bool(esperar(lambda: js("!!document.querySelector('main tr[data-linha=\"despesas_fixas\"] summary')"), 120)))
    js("(() => { const s = document.querySelector('main tr[data-linha=\"despesas_fixas\"] summary'); const d = s && s.parentElement; if (d && !d.open) s.click(); })()")
    time.sleep(0.8)


figura("dre-quadro", "dre", "/emporio/estatisticas?aba=dre", [
    (1, "document.querySelector('[aria-label=\"Filtros da DRE\"]')", "o filtro da DRE"),
    (2, "document.querySelector('main [data-dre-lacunas]')", "o bloco de lacunas"),
    (3, "document.querySelector('main tr[data-linha=\"deducoes\"] [data-valor]')", "o valor da deducao"),
    (4, "document.querySelector('main tr[data-linha=\"despesas_fixas\"] summary')", "as despesas fixas, abertas"),
], estado=estado_dre_quadro, hd=1850, hc=2900)

figura("dre-origem", "dre", "/emporio/estatisticas?aba=dre&origem=despesas_fixas", [
    (1, "M.H('Origem')", "o titulo da origem"),
    (2, "document.querySelector('main [data-dre-origem] table')", "a lista de itens"),
    (3, "document.querySelector('main [data-dre-origem] tbody a')", "o link Abrir"),
], rolar="M.H('Origem')", hd=500, hc=800)

figura("configuracoes-resultados", "dre", "/emporio/configuracoes", [
    (1, "document.querySelector('#resultados [aria-label=\"Regime de Sementes Matriz\"]')", "o cartao da empresa"),
    (2, "Array.from(document.querySelectorAll('#resultados [aria-label=\"Regime de Sementes Matriz\"] button')).find(b => b.innerText.trim() === 'Definir')", "o botao Definir"),
    (3, "document.querySelector('#resultados [data-calendario]')", "os dias comerciais e a curva ABC"),
    (4, "M.H('Feriados')", "os feriados"),
], rolar="M.H('Resultados')", hd=1100, hc=1700)

FIGURAS_DA_7B = ["itens-resultado", "curva-abc-contribuicao", "dre-comparada"]

# A conta da 7b (cenario _cenario-emporio-itens.ts) tem vendas neste mes e uma venda abaixo do custo no mes anterior:
# a curva precisa de um periodo que cubra os dois meses, e a DRE comparada tem o mes anterior como base de comparacao.
_hoje_7b = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).date()
_inicio_7b = (_hoje_7b.replace(day=1) - datetime.timedelta(days=1)).replace(day=1)

figura("itens-resultado", "it", "/emporio/estatisticas?aba=itens", [
    (1, "document.querySelector('[aria-label=\"Filtros dos itens\"]')", "os filtros dos itens"),
    (2, "document.querySelector('main [data-itens-lacunas]')", "o bloco do que falta"),
    (3, "document.querySelector('main section[aria-label=\"Itens do período\"] tbody tr [data-nome]')", "o nome do produto, no comeco da linha"),
    (4, "Array.from(document.querySelectorAll('main button')).find(b => b.innerText.trim() === 'Exportar planilha')", "o botao Exportar planilha"),
], hd=1300, hc=2300)

figura("curva-abc-contribuicao", "it", "/emporio/estatisticas?aba=vendas&medida=contribuicao&de=" + _inicio_7b.isoformat() + "&ate=" + _hoje_7b.isoformat(), [
    (1, "document.querySelector('[aria-label=\"Medida da curva\"]')", "a escolha da medida"),
    (2, "document.querySelector('main [data-curva-limites]')", "os limites das classes"),
    (3, "document.querySelector('main [data-curva-sem-deducao]')", "o aviso da deducao"),
    (4, "document.querySelector('main [data-curva-bloco-n]')", "o bloco Zero ou negativo"),
], rolar="document.querySelector('main [data-curva-limites]')", hd=1100, hc=1800)


def estado_dre_comparada():
    confere("dre-comparada: a DRE comparada carregou", bool(esperar(lambda: js("!!document.querySelector('main tr[data-linha=\"valor_vendido\"] [data-comparado]')"), 120)))
    time.sleep(0.8)


figura("dre-comparada", "it", "/emporio/estatisticas?aba=dre&comparar=periodo_anterior", [
    (1, "document.querySelector('#dre-comparar').parentElement", "o campo Comparar com"),
    (2, "document.querySelector('main [data-dre-avisos]')", "os avisos da comparacao"),
    (3, "Array.from(document.querySelectorAll('main thead th')).find(th => th.innerText.trim().toLowerCase() === 'comparado')", "as colunas da comparacao"),
    (4, "document.querySelector('main tr[data-linha=\"despesas_variaveis\"] [data-var-pct]')", "uma variacao sem base"),
], estado=estado_dre_comparada, hd=1900, hc=2900)

FIGURAS_DA_7C = ["equilibrio-quadro", "estoque-a-custo"]

# A conta da 7c (cenario _cenario-emporio-7c.ts --nomes-do-manual): uma loja, a Racao vendida neste mes, o Milho e a Aveia
# parados, o Sal em saldo negativo e o Farelo sem custo.
figura("equilibrio-quadro", "e7", "/emporio/estatisticas?aba=equilibrio&complemento=300&objetivo=600", [
    (1, "document.querySelector('[aria-label=\"Filtros do equilíbrio\"]')", "o filtro do equilibrio"),
    (2, "document.querySelector('main [data-eq=\"equilibrio\"]')", "a receita liquida de equilibrio"),
    (3, "document.querySelector('main [data-eq=\"falta\"]')", "o quanto falta vender"),
    (4, "document.querySelector('main [data-eq=\"diaria\"]')", "o quanto vender por dia"),
], hd=1450, hc=2100)


def estado_estoque_a_custo():
    confere("estoque-a-custo: a aba Estoque carregou", bool(esperar(lambda: js("!!document.querySelector('main [data-estoque-totais] tr[data-total=total]')"), 120)))
    time.sleep(0.8)


figura("estoque-a-custo", "e7", "/emporio/estatisticas?aba=estoque", [
    (1, "document.querySelector('main [data-estoque-totais]')", "os totais do estoque a custo"),
    (2, "document.querySelector('main [data-estoque-lacunas]')", "o bloco do que falta"),
    (3, "document.querySelector('main tr[data-estoque-linha=\"Sal mineral\"] [data-col=valor]')", "o selo saldo negativo no lugar do valor"),
    (4, "document.querySelector('main tr[data-estoque-linha=\"Ração\"] [data-col=cobertura]')", "a cobertura em dias"),
    (5, "document.querySelector('main [data-estoque-sem-vendas]')", "o bloco Sem vendas"),
], estado=estado_estoque_a_custo, hd=1900, hc=2900)

FIGURAS_DA_7D = ["custo-medio-empresa"]

# A conta da 7d (cenario _cenario-emporio-custo-empresa.ts --nomes-do-manual): duas empresas, a Racao com custo R$ 10,00 numa
# loja e R$ 20,00 na outra da mesma empresa (custo da empresa R$ 15,00), com a chave em "loja".
figura("custo-medio-empresa", "ce", "/emporio/configuracoes", [
    (1, "document.querySelector('main [data-custo-medio] [data-custo-modo]')", "o modo atual"),
    (2, "document.querySelector('main [data-custo-medio] tr[data-custo-loja] [data-col=custo-loja]')", "o custo de cada loja"),
    (3, "document.querySelector('main [data-custo-medio] [data-custo-da-empresa] [data-col=custo-empresa]')", "o custo da empresa"),
    (4, "Array.from(document.querySelectorAll('main [data-custo-medio] button')).find(b => b.innerText.trim() === 'Ligar custo por empresa')", "o botao de trocar"),
], rolar="document.querySelector('main [data-custo-medio] h3')", hd=900, hc=1500)

FIGURAS_DA_B3 = ["notas-recebidas", "nota-lancar", "compra-bipar", "nfse-digitada"]

# A conta da B3 (cenario _cenario-emporio-notas-b3.ts --nomes-do-manual): cinco notas INVENTADAS (certificado de teste,
# nenhuma nota real). A 7001 e a pendente de dois itens (a ração e um comedouro bonificado, R$ 1.234,56); a 7002 e uma nota
# lancada com a compra pendente na Loja Centro, onde o Vendedor bipa a chave.
CHAVE_DA_7002 = ""


def id_da_nota_b3(numero):
    return js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).find(r => r.innerText.includes(" + repr(str(numero)) + ")); const a = tr && tr.querySelector('a'); return a ? a.getAttribute('href').split('/').pop() : ''; })()") or ""


def preparar_b3():
    global CHAVE_DA_7002
    entrar("nb3dono")
    ir("/emporio/compras/notas")
    nid = id_da_nota_b3(7002)
    confere("B3: a nota 7002 esta na lista", bool(nid), nid)
    r = api("GET", "/api/v1/emporio/received-invoices/" + nid)
    CHAVE_DA_7002 = ((r or {}).get("body") or {}).get("data", {}).get("access_key", "")
    confere("B3: a chave da 7002 veio da rota", len(CHAVE_DA_7002) == 44, CHAVE_DA_7002)


def pagina_da_7001():
    ir("/emporio/compras/notas")
    nid = id_da_nota_b3(7001)
    return "/emporio/compras/notas/" + nid


def estado_nota_lancar():
    clicar("Lançar")
    esperar(lambda: painel_aberto() and js("!!document.querySelector('[role=dialog] [aria-label=\"Destino do item 1\"]')"), 40)
    time.sleep(0.8)
    escolher("Loja", "Loja Centro")
    escolher_aria("Destino do item 1", "Mercadoria")
    escolher_produto(1, "Ração Postura 25 kg")
    escolher_aria("Destino do item 2", "Bonificação")
    escolher_produto(2, "Comedouro Plástico 5 kg")
    time.sleep(0.8)
    confere("nota-lancar: o quadro de totais apareceu", tem_na_tela("Compra:") or js("document.querySelector('[role=dialog]').innerText.includes('A pagar:')"))


figura("notas-recebidas", "nb3dono", "/emporio/compras/notas", [
    (1, "M.B('Bipar')", "o botao Bipar"),
    (2, "M.B('Importar XML')", "o botao Importar XML"),
    (3, "M.TH('Situação')", "a coluna Situação"),
], hd=700, hc=900, cantos={("celular", 3): 1})

figura("nota-lancar", "nb3dono", pagina_da_7001, [
    (1, "document.querySelector('[role=dialog] [aria-label=\"Destino do item 1\"]')", "o destino de um item"),
    (2, "M.B('Criar produto')", "o botao Criar produto de um item"),
    (3, "Array.from(document.querySelectorAll('[role=dialog] div.rounded-lg')).find(d => d.innerText.includes('A pagar:') && d.innerText.includes('Compra:'))", "o quadro de totais"),
    (4, "M.L('Pagamento')", "o campo Pagamento"),
], estado=estado_nota_lancar, hd=1300, hc=2000)


def estado_compra_bipar():
    clicar("Bipar nota")
    esperar(lambda: painel_aberto() and js("!!document.querySelector('[role=dialog] input')"), 40)
    time.sleep(0.8)
    preencher("Chave de acesso", " ".join(CHAVE_DA_7002[i:i + 4] for i in range(0, 44, 4)))
    enviar_painel()
    confere("compra-bipar: a compra apareceu com Receber agora", bool(esperar(lambda: js("!!(document.querySelector('[role=dialog]') && Array.from(document.querySelectorAll('[role=dialog] button')).find(b => b.innerText.trim() === 'Receber agora'))"), 40)))
    time.sleep(0.5)


figura("compra-bipar", "nb3vend", "/emporio/compras", [
    (1, "M.L('Chave de acesso')", "o campo Chave de acesso"),
    (2, "Array.from(document.querySelectorAll('[role=dialog] p')).find(p => p.innerText.startsWith('Nota nº')).parentElement", "o quadro da compra achada"),
    (3, "Array.from(document.querySelectorAll('[role=dialog] button')).find(b => b.innerText.trim() === 'Receber agora')", "o botao Receber agora"),
], estado=estado_compra_bipar, hd=700, hc=1000, cantos={("computador", 3): 4})


# A nota de servico sem XML (Q689): a chave de 50 e INVENTADA (CNPJ, numero e codigo de fantasia, digito certo). O
# formulario abre em um SEGUNDO painel, sobre o do Bipar, e as marcas falam com ele (o `M` olha o primeiro dialogo).
CHAVE_DA_NFSE = "35503082224680135000103000000000148226111234567895"
PAINEL_DE_CIMA = "(() => { const ds = document.querySelectorAll('[role=dialog]'); return ds[ds.length - 1]; })()"


def campo_de_cima(rotulo):
    return "Array.from(" + PAINEL_DE_CIMA + ".querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + repr(rotulo) + ")"


def estado_nfse_digitada():
    clicar("Bipar")
    esperar(lambda: painel_aberto() and js("!!document.querySelector('[role=dialog] input')"), 40)
    time.sleep(0.8)
    preencher("Chave de acesso", CHAVE_DA_NFSE)
    enviar_painel()
    confere("nfse-digitada: o painel da nota de servico abriu", bool(esperar(lambda: js("document.querySelectorAll('[role=dialog]').length === 2"), 40)))
    time.sleep(1.0)
    for rotulo, valor in (("Nome do prestador", "Oficina Exemplo do Manual Ltda"), ("Data de emissão", "2026-11-15"), ("Descrição do serviço", "Conserto da balança da loja"), ("Valor do serviço (R$)", "480,00")):
        ok = js("(() => { const l = " + campo_de_cima(rotulo) + "; const el = l && document.getElementById(l.htmlFor); if (!el) return false; const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, " + repr(valor) + "); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()")
        confere("nfse-digitada: preencheu " + rotulo, bool(ok))
    js("(() => { const i = " + PAINEL_DE_CIMA + ".querySelector('textarea[readonly]'); if (i) i.setSelectionRange(0, 0); if (document.activeElement) document.activeElement.blur(); })()")
    time.sleep(0.8)


figura("nfse-digitada", "nb3dono", "/emporio/compras/notas", [
    (1, PAINEL_DE_CIMA + ".querySelector('dl')", "o que a chave diz"),
    (2, campo_de_cima("Empresa que recebeu") + ".parentElement", "o campo Empresa que recebeu"),
    (3, campo_de_cima("Nome do prestador") + ".parentElement", "o campo Nome do prestador"),
    (4, campo_de_cima("Valor do serviço (R$)") + ".parentElement", "o campo Valor do serviço"),
    (5, PAINEL_DE_CIMA + ".querySelector('button[type=submit]')", "o botao Guardar a nota"),
], estado=estado_nfse_digitada, hd=1300, hc=1500)

# O Fluxo de caixa (Entrega 4b) e o ultimo bloco da aba Dinheiro: a janela recorta a partir do titulo dele. Nao ha
# grafico: a tabela por grupo basta, e a espera e ela parar de descer (a aba monta quatro blocos em sequencia).
FLUXO = "M.S('Fluxo de caixa')"


def esperar_a_tabela_do_fluxo():
    """Espera a tabela do Fluxo de caixa existir e parar de descer."""
    topo = "(() => { const t = " + FLUXO.replace("M.", "window.__m.") + "; const th = t && t.querySelector('th'); return th ? Math.round(th.getBoundingClientRect().top + scrollY) : -1; })()"
    anterior = None
    for _ in range(20):
        atual = js(topo)
        if atual == anterior and atual != -1:
            break
        anterior = atual
        time.sleep(0.5)
    time.sleep(1)


figura("financeiro-projecao", "dono", "/emporio/estatisticas?aba=dinheiro&agrupar=mes", [
    (1, "document.querySelector('nav[aria-label=\"Agrupamento do fluxo de caixa\"]')", "os botoes de agrupamento"),
    (2, "M.C('Saldo inicial (antes de')", "o saldo inicial e o final"),
    (3, "Array.from(" + FLUXO + ".querySelectorAll('th')).find(th => M.norm(th.innerText).startsWith('menor saldo'))", "a coluna Menor saldo"),
    (4, "Array.from(" + FLUXO + ".querySelectorAll('a')).find(a => M.norm(a.innerText) === 'baixar planilha')", "o botao Baixar planilha"),
], rolar="M.H('Fluxo de caixa')", antes=esperar_a_tabela_do_fluxo, hd=900, hc=1300)

figura("financeiro-relatorios", "dono", "/emporio/estatisticas?aba=dinheiro", [
    (1, "document.querySelector('[role=\"group\"][aria-label=\"Período\"]')", "o filtro de periodo"),
    (2, "M.H('A receber por idade')", "o bloco A receber por idade"),
    (3, "M.H('A pagar por vencimento')", "o bloco A pagar por vencimento"),
    (4, "M.H('Posição de caixa por lugar')", "o bloco Posicao de caixa por lugar"),
], limite=3, hd=1700, hc=2400)


def estado_rateio_automatico():
    """Abre o painel Nova despesa fixa e escolhe a divisao por area: a frase da base aparece no lugar das partes."""
    for _ in range(10):
        clicar("Nova despesa fixa")
        time.sleep(1.5)
        if js("!!document.querySelector('[role=dialog]')"):
            break
    preencher("Nome", "Internet")
    preencher("Valor por mês", "300,00")
    preencher("Dia do vencimento", "10")
    escolher("Dividir entre as lojas", "Por área (m²)")
    time.sleep(0.8)


figura("despesa-rateio-automatico", "dono", "/emporio/financeiro/pagar?aba=fixas", [
    (1, "M.L('Dividir entre as lojas')", "o campo Dividir entre as lojas, com Por area escolhido"),
    (2, "M.C('Dividida entre todas as lojas ativas')", "a frase que diz a base do rateio"),
    (3, "document.querySelector('[role=dialog] button[type=submit]')", "o botao Cadastrar despesa"),
], estado=estado_rateio_automatico, hd=1000, hc=1400)

# ---------------------------------------------------------------------------
# Documento Mestre, Entrega 1: os centros de custo, a conta avulsa e as empresas.
# ---------------------------------------------------------------------------
def arvore_hidratada():
    """A arvore ja ligou os eventos: antes disso o clique cai num botao morto."""
    return js("document.readyState === 'complete' && (() => { const b = document.querySelector('[data-centro-nome]'); return !!b && Object.keys(b).some(k => k.startsWith('__reactProps')); })()")


def esconder_voltar_ao_topo():
    """Com a arvore longa surge o botao fixo 'Voltar ao topo', que nao faz parte da figura."""
    js("(() => { Array.from(document.querySelectorAll('button')).forEach(b => { if (b.innerText.trim() === 'Voltar ao topo') b.style.display = 'none'; }); })()")


def estado_arvore_aberta():
    confere("centros-arvore: a arvore ligou os eventos", bool(esperar(arvore_hidratada, 90)))
    time.sleep(1)
    clicar("Expandir tudo")
    time.sleep(1.5)
    esconder_voltar_ao_topo()


def escolher_na_arvore(nome):
    """Pesquisa `nome` (a arvore abre o caminho ate o achado) e toca na linha que termina com ele."""
    confere("centros: a arvore ligou os eventos", bool(esperar(arvore_hidratada, 90)))
    time.sleep(1)
    preencher("Pesquisar", nome)
    time.sleep(1.2)
    ok = js("(() => { const b = Array.from(document.querySelectorAll('[data-centro-nome]')).find(x => x.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim().endsWith(" + json.dumps(nome) + ")); if (!b) return false; if (b.getAttribute('aria-pressed') !== 'true') b.click(); return true; })()")
    confere("centros: linha " + nome + " escolhida", bool(ok))
    time.sleep(1)


def estado_centro_escolhido():
    escolher_na_arvore("Internet")


def estado_novo_subcentro():
    escolher_na_arvore("Instalações")
    clicar("Novo subcentro")
    time.sleep(1.5)
    preencher("Nome", "Telefone")
    preencher("Descrição", "Telefone fixo e celular da loja")
    time.sleep(0.5)


def estado_classificacao():
    escolher_na_arvore("Internet")
    clicar("Classificação")
    time.sleep(1.5)
    escolher("Comportamento", "Fixo")
    escolher("Natureza", "Operacional")
    escolher("Recorrente", "Sim")
    escolher("Com desembolso", "Sim")
    time.sleep(0.5)


def escolher_subcentro_no_painel(nome):
    """Abre o campo Subcentro do painel, pesquisa e toca na opcao (a lista le a arvore da API ao montar)."""
    abrir = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = raiz && Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'Subcentro'); const b = l && document.getElementById(l.htmlFor); if (!b || b.disabled) return false; if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()"
    if not esperar(lambda: js(abrir), 40):
        return "SEM SELETOR"
    if not esperar(lambda: js("!!document.querySelector('[role=dialog] input[type=search]')"), 10):
        return "LISTA NAO ABRIU"
    js("(() => { const el = document.querySelector('[role=dialog] input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + json.dumps(nome) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)
    linha = "Array.from(document.querySelectorAll('[role=dialog] [role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().includes(" + json.dumps(nome) + "))"
    if not esperar(lambda: js("!!(" + linha + ")"), 10):
        return "SEM OPCAO"
    js("(" + linha + ").click()")
    time.sleep(0.8)
    return True


def estado_conta_avulsa():
    clicar("Adicionar conta")
    time.sleep(1.5)
    confere("conta-avulsa-nova: loja escolhida", escolher("Loja", "Loja Centro") is True)
    preencher("Descrição", "Energia elétrica de novembro")
    confere("conta-avulsa-nova: subcentro escolhido", escolher_subcentro_no_painel("Energia elétrica") is True)
    preencher("Valor", "420,00")
    time.sleep(0.5)


SUBMIT_DO_PAINEL = "document.querySelector('[role=dialog] button[type=submit]')"
LINHA_DA_EMPRESA = "M.todos('#empresas li')[0]"

figura("centros-arvore", "dono", "/emporio/centros-de-custo", [
    (1, "document.querySelector('#controles-da-arvore > div')", "a busca Pesquisar e o filtro de situacao"),
    (2, "M.B('Expandir tudo')", "o botao Expandir tudo"),
    (3, "document.querySelector('[data-centro-nome]').closest('div.rounded-lg')", "a raiz Despesas"),
    (4, "Array.from(Array.from(M.todos('[data-centro-nome]')).find(b => b.innerText.includes('Tarifas bancárias')).closest('div.rounded-lg').querySelectorAll('span')).find(s => s.innerText.trim() === 'Do sistema')", "a marca Do sistema"),
    (5, "M.B('Salvar ordem')", "o botao Salvar ordem"),
], estado=estado_arvore_aberta, hd=1300, hc=1800)

figura("centros-acoes", "dono", "/emporio/centros-de-custo", [
    (1, "M.todos('[data-centro-nome][aria-pressed=true]')[0]", "a linha do subcentro escolhido"),
    (2, "M.B('Ver lançamentos')", "o botao Ver lançamentos"),
    (3, "M.B('Novo subcentro')", "o botao Novo subcentro"),
    (4, "[M.B('Editar'), M.B('Mover'), M.B('Classificação')]", "os botoes Editar, Mover e Classificação"),
    (5, "M.B('Inativar')", "o botao Inativar"),
], estado=estado_centro_escolhido, hd=700, hc=1080)

figura("centros-novo-subcentro", "dono", "/emporio/centros-de-custo", [
    (1, "M.L('Nome')", "o campo Nome"),
    (2, "M.L('Descrição')", "o campo Descrição"),
    (3, "M.L('Fica dentro de')", "o campo Fica dentro de"),
    (4, SUBMIT_DO_PAINEL, "o botao Criar subcentro"),
], estado=estado_novo_subcentro, hd=700, hc=900)

figura("centros-classificacao", "dono", "/emporio/centros-de-custo", [
    (1, "M.L('Vale a partir de')", "o campo Vale a partir de"),
    (2, "M.L('Comportamento')", "o campo Comportamento"),
    (3, "M.L('Natureza')", "o campo Natureza"),
    (4, "[M.L('Recorrente'), M.L('Com desembolso')]", "os campos Recorrente e Com desembolso"),
    (5, SUBMIT_DO_PAINEL, "o botao Salvar classificação"),
], estado=estado_classificacao, hd=900, hc=1200)

figura("centros-lancamentos", "dono", lambda: "/emporio/centros-de-custo/" + ID_ENERGIA, [
    (1, "M.todos('h1')[0]", "o titulo do subcentro, com o codigo"),
    (2, "M.TH('Lançamento')", "a coluna Lançamento"),
    (3, "M.TH('Situação')", "a coluna Situação"),
    (4, "M.X('Cancelado')", "a marca Cancelado"),
], hd=520, hc=800)

figura("conta-avulsa-nova", "dono", "/emporio/financeiro/pagar", [
    (1, "M.L('Loja')", "o campo Loja"),
    (2, "M.L('Descrição')", "o campo Descrição"),
    (3, "M.L('Subcentro')", "o campo Subcentro"),
    (4, "M.L('Valor')", "o campo Valor"),
    (5, SUBMIT_DO_PAINEL, "o botao Adicionar conta"),
], estado=estado_conta_avulsa, hd=1000, hc=1400)

figura("empresas-configuracoes", "dono", "/emporio/configuracoes", [
    (1, "M.B('Nova empresa')", "o botao Nova empresa"),
    (2, LINHA_DA_EMPRESA, "uma empresa da lista"),
    (3, "M.X('Ativa')", "a marca Ativa"),
    (4, "Array.from(" + LINHA_DA_EMPRESA + ".querySelectorAll('button')).find(b => b.innerText.trim() === 'Editar')", "o botao Editar"),
], rolar="M.H('Empresas')", hd=420, hc=700)

# ---- Documento Mestre, Entrega 2a: pagar uma parte, o aviso de saldo negativo e o estorno ----
# Nenhuma destas figuras grava dado que mude o cenario: o painel e preenchido e a figura sai antes de enviar.
# Excecao: a conta de reserva (saldo zero) que o aviso de saldo negativo pede, criada e arquivada na propria figura.
PAGAR_DA_LOJA = "/emporio/financeiro/pagar"
CONTA_DE_RESERVA = "Conta de reserva"


def marcar_conta_visivel(trecho):
    """Marca a caixinha da conta (linha visivel que traz o trecho) e espera o botao de pagar liberar."""
    def tentar():
        js("(() => { const tr = Array.from(document.querySelectorAll('tbody tr')).find(x => x.style.display !== 'none' && x.innerText.replace(/\\u00a0/g, ' ').includes(" + json.dumps(trecho) + ")); const i = tr && tr.querySelector('input[type=checkbox]'); if (i && !i.checked) i.click(); })()")
        time.sleep(1)
        return bool(js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim() === 'Pagar selecionadas (1)'); return !!b && !b.disabled; })()"))
    return bool(esperar(tentar, 60))


def abrir_o_painel_de_pagar():
    clicar_no_texto("Pagar selecionadas (1)")
    esperar(painel_aberto, 20)
    time.sleep(1)
    return painel_aberto()


def escolher_a_origem(nome_da_conta):
    """'De onde sai o dinheiro': a opcao 'Conta: <nome> (...)' (o rotulo traz o saldo, que muda)."""
    gatilho = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === 'De onde sai o dinheiro'); return l && document.getElementById(l.htmlFor); })()"
    if _abrir_select(gatilho) != "ABERTO":
        return "NAO ABRIU"
    xy = _centro("Array.from(document.querySelectorAll('[role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().startsWith(" + json.dumps("Conta: " + nome_da_conta) + "))")
    if not xy:
        return "SEM OPCAO"
    click_at_xy(xy[0], xy[1])
    time.sleep(0.8)
    return True


def estado_pagar_parcial():
    confere("pagar-parcial: marcou a conta de energia de outubro", marcar_conta_visivel(CONTA_DA_FIGURA))
    confere("pagar-parcial: abriu o painel Pagar contas", abrir_o_painel_de_pagar())
    confere("pagar-parcial: digitou o valor parcial", preencher_aria("Valor a pagar de " + CONTA_DA_FIGURA, "200,00") == "200,00")
    confere("pagar-parcial: escolheu a conta de origem", escolher_a_origem("Conta da loja") is True)


def lista_de_contas_bancarias():
    d = (api("GET", "/api/v1/emporio/bank-accounts?incluir_arquivados=1")["body"] or {}).get("data") or []
    return d.get("items", []) if isinstance(d, dict) else d


def garantir_a_conta_de_reserva():
    """Uma conta bancaria sem nenhum dinheiro: pagar dela e o que dispara o aviso de saldo negativo.
    Se ja existe (arquivada por uma rodada anterior), volta a ficar ativa."""
    existente = next((c for c in lista_de_contas_bancarias() if c.get("name") == CONTA_DE_RESERVA), None)
    if existente:
        r = api("PATCH", "/api/v1/emporio/bank-accounts/" + str(existente["id"]), {"archived": False})
    else:
        r = api("POST", "/api/v1/emporio/bank-accounts", {"name": CONTA_DE_RESERVA})
    confere("saldo-negativo: a conta de reserva esta ativa", r["status"] in (200, 201), r)


def arquivar_a_conta_de_reserva():
    for c in lista_de_contas_bancarias():
        if c.get("name") == CONTA_DE_RESERVA:
            api("PATCH", "/api/v1/emporio/bank-accounts/" + str(c["id"]), {"archived": True})


CONTA_DA_FIGURA = "Energia elétrica de outubro"


def id_do_lancamento_da_lista(nome):
    href = js("(() => { const tr = Array.from(document.querySelectorAll('tbody tr')).find(x => x.innerText.includes(" + json.dumps(nome) + ")); const a = tr && tr.querySelector('a[href*=\"/emporio/financeiro/lancamentos/\"]'); return a ? a.getAttribute('href') : null; })()")
    return href.split("?")[0].rsplit("/", 1)[1] if href else None


def garantir_um_pagamento_para_estornar():
    """O estorno precisa de um pagamento que tirou dinheiro de um lugar. A conta de energia de outubro (R$ 420,00)
    recebe uma baixa parcial de R$ 150,00, da Conta da loja, uma vez so (se ja tem baixa, nao paga de novo)."""
    ir(PAGAR_DA_LOJA)
    entry_id = id_do_lancamento_da_lista(CONTA_DA_FIGURA)
    confere("estornar-baixa: achou a conta de energia de outubro na lista", bool(entry_id))
    banco = next((c for c in lista_de_contas_bancarias() if c.get("name") == "Conta da loja"), None)
    if not entry_id or not banco:
        return None
    # A chave da operacao repete a mesma baixa em vez de pagar de novo, nas rodadas seguintes.
    r = api("POST", "/api/v1/emporio/payables/pay", {"entry_ids": [entry_id], "valores": [{"entry_id": entry_id, "amount": 150}], "from": {"bank_account_id": banco["id"]}, "operation_key": "manual-2a-baixa-da-energia-" + entry_id})
    confere("estornar-baixa: a baixa de R$ 150,00 da conta de energia existe", r["status"] in (200, 201), r)
    return entry_id


def estado_saldo_negativo():
    garantir_a_conta_de_reserva()
    ir(PAGAR_DA_LOJA)
    inicializar_pagina()
    ocultar_fixtures()
    confere("saldo-negativo: marcou a conta de energia de outubro", marcar_conta_visivel(CONTA_DA_FIGURA))
    confere("saldo-negativo: abriu o painel Pagar contas", abrir_o_painel_de_pagar())
    confere("saldo-negativo: escolheu a conta sem dinheiro", escolher_a_origem(CONTA_DE_RESERVA) is True)
    enviar_painel()
    esperar(lambda: "confirmar mesmo assim" in (js("(() => { const b = document.querySelector('[role=dialog] button[type=submit]'); return b ? b.innerText.toLowerCase() : ''; })()") or ""), 40)
    confere("saldo-negativo: o aviso apareceu e o botao virou Confirmar mesmo assim", bool(js("!!document.querySelector('[role=dialog] [role=alert]')")))


def estado_estornar_baixa():
    entry_id = garantir_um_pagamento_para_estornar()
    if entry_id:
        ir("/emporio/financeiro/lancamentos/" + str(entry_id))
    confere("estornar-baixa: o detalhe oferece o botao Estornar", bool(esperar(lambda: js("Array.from(document.querySelectorAll('main button')).some(b => b.innerText.trim() === 'Estornar')"), 30)))
    inicializar_pagina()
    ocultar_fixtures()
    js("(() => { const b = Array.from(document.querySelectorAll('main button')).find(x => x.innerText.trim() === 'Estornar'); if (b) b.click(); })()")
    esperar(painel_aberto, 20)
    time.sleep(1)
    preencher("Motivo", "Valor lançado a mais")
    time.sleep(0.5)


figura("pagar-parcial", "dono", PAGAR_DA_LOJA, [
    (1, "M.L('Valor a pagar por conta')", "o campo Valor a pagar por conta"),
    (2, "M.L('De onde sai o dinheiro')", "o campo De onde sai o dinheiro"),
    (3, SUBMIT_DO_PAINEL, "o botao com o total"),
], estado=estado_pagar_parcial, hd=900, hc=1200)

figura("saldo-negativo-aviso", "dono", PAGAR_DA_LOJA, [
    (1, "document.querySelector('[role=dialog] [role=alert]')", "o aviso de saldo negativo"),
    (2, SUBMIT_DO_PAINEL, "o botao Confirmar mesmo assim"),
], estado=estado_saldo_negativo, depois=arquivar_a_conta_de_reserva, hd=900, hc=1200)

figura("estornar-baixa", "dono", "/emporio/financeiro", [
    (1, "M.L('Valor a estornar')", "o campo Valor a estornar"),
    (2, "M.L('Motivo')", "o campo Motivo"),
    (3, "M.L('Data do estorno')", "o campo Data do estorno"),
    (4, SUBMIT_DO_PAINEL, "o botao Estornar"),
], estado=estado_estornar_baixa, hd=900, hc=1200)

def estado_fiado_desconto():
    clicar_na_linha("Chácara Três Irmãos", "Receber")
    esperar(painel_aberto, 20)
    time.sleep(1.5)
    confere("fiado-desconto: abriu o botao do desconto", bool(clicar_no_texto("Dar desconto ou cobrar juros e multa")))
    time.sleep(1)
    preencher("Desconto (R$)", "50,00")
    preencher("Motivo do desconto", "Cliente antigo")
    time.sleep(0.8)
    confere("fiado-desconto: a linha Dinheiro apareceu", "Dinheiro:" in (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or ""))


# O desconto e do Gestor para cima: o Vendedor nao tem o botao.
figura("fiado-desconto", "gestor", "/emporio/fiado", [
    (1, "M.L('Desconto (R$)')", "o campo Desconto"),
    (2, "M.L('Valor recebido (R$)')", "o campo Valor recebido"),
    (3, "M.B('Acrescentar outro meio')", "o botao Acrescentar outro meio"),
    (4, "document.querySelector('[role=dialog] [role=status]')", "a linha Dinheiro"),
], estado=estado_fiado_desconto, hd=1100, hc=1700)


def estado_pagar_encargos():
    confere("pagar-encargos: marcou a conta de energia de outubro", marcar_conta_visivel(CONTA_DA_FIGURA))
    confere("pagar-encargos: abriu o painel Pagar contas", abrir_o_painel_de_pagar())
    confere("pagar-encargos: abriu o botao de desconto e multa", bool(clicar_no_texto("Dar desconto ou lançar juros e multa")))
    time.sleep(1)
    preencher("Multa (R$)", "8,40")
    time.sleep(0.8)
    confere("pagar-encargos: a linha Dinheiro apareceu", "Dinheiro:" in (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or ""))


figura("pagar-encargos", "dono", PAGAR_DA_LOJA, [
    (1, "M.L('Multa (R$)')", "o campo Multa"),
    (2, "M.L('Dinheiro desta conta')", "a linha Dinheiro"),
    (3, "M.B('Acrescentar outra saída')", "o botao Acrescentar outra saída"),
], estado=estado_pagar_encargos, hd=1300, hc=2000)


def estado_receber_lote():
    ir("/emporio/financeiro/receber?modo=cliente")
    inicializar_pagina()
    ocultar_fixtures()
    for nome in ("Chácara Três Irmãos",):
        js("(() => { const i = document.querySelector('input[aria-label=' + JSON.stringify(" + json.dumps("Marcar " + nome) + ") + ']'); if (i && !i.checked) i.click(); })()")
        time.sleep(0.6)
    # Um segundo cliente com fiado: o primeiro que nao e o ja marcado e nao esta escondido.
    js("(() => { const tr = Array.from(document.querySelectorAll('main tbody tr')).filter(x => x.style.display !== 'none' && !x.innerText.includes('Chácara Três Irmãos') && x.querySelector('input[type=checkbox]'))[0]; const i = tr && tr.querySelector('input[type=checkbox]'); if (i && !i.checked) i.click(); })()")
    time.sleep(1)
    js("(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.innerText.trim().startsWith('Receber dos marcados')); if (b) b.click(); })()")
    esperar(painel_aberto, 20)
    time.sleep(1.5)
    confere("receber-lote: o painel do lote abriu", painel_aberto())


figura("receber-lote", "dono", "/emporio/financeiro/receber?modo=cliente", [
    (1, "M.L('Valor a receber por cliente')", "o valor de cada cliente"),
    (2, "M.L('Como pagaram')", "o campo Como pagaram"),
    (3, SUBMIT_DO_PAINEL, "o botao com o total"),
], estado=estado_receber_lote, hd=1000, hc=1500)

# --- Entrega 2b-2: conta a receber manual, previsao e lancamento direto ----------------------------------

def escolher_subcentro_de(rotulo, nome):
    """Como escolher_subcentro_no_painel, para o campo cujo rotulo e `rotulo` ('Subcentro de receita' e 'Subcentro de despesa')."""
    abrir = "(() => { const raiz = document.querySelector('[role=dialog]'); const l = raiz && Array.from(raiz.querySelectorAll('label')).find(x => x.innerText.replace('*','').trim() === " + json.dumps(rotulo) + "); const b = l && document.getElementById(l.htmlFor); if (!b || b.disabled) return false; if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()"
    if not esperar(lambda: js(abrir), 40):
        return "SEM SELETOR"
    if not esperar(lambda: js("!!document.querySelector('[role=dialog] input[type=search]')"), 10):
        return "LISTA NAO ABRIU"
    js("(() => { const el = document.querySelector('[role=dialog] input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, " + json.dumps(nome) + "); el.dispatchEvent(new Event('input', { bubbles: true })); })()")
    time.sleep(0.8)
    linha = "Array.from(document.querySelectorAll('[role=dialog] [role=option]')).find(o => o.innerText.replace(/\\u00a0/g, ' ').trim().includes(" + json.dumps(nome) + "))"
    if not esperar(lambda: js("!!(" + linha + ")"), 10):
        return "SEM OPCAO"
    js("(" + linha + ").click()")
    time.sleep(0.8)
    return True


def estado_conta_a_receber_nova():
    clicar("Nova conta a receber")
    esperar(painel_aberto, 20)
    time.sleep(1.5)
    confere("conta-a-receber-nova: loja escolhida", escolher("Loja", "Loja Centro") is True)
    confere("conta-a-receber-nova: devedor Outro", escolher("Quem vai pagar", "Outro (nome livre)") is True)
    preencher("Nome de quem deve", "Sítio Boa Esperança")
    preencher("Descrição", "Venda de uma égua")
    confere("conta-a-receber-nova: subcentro de receita", escolher_subcentro_de("Subcentro de receita", "Receitas a classificar") is True)
    preencher("Valor total (R$)", "3.000,00")
    preencher("Documento", "NF 123")
    time.sleep(0.5)
    preencher("Dividir em", "3")
    confere("conta-a-receber-nova: dividiu em 3", bool(clicar_no_texto("Dividir em N parcelas")))
    time.sleep(1)
    confere("conta-a-receber-nova: a soma fecha", "Fecha." in (js("(() => { const d = document.querySelector('[role=dialog]'); return d ? d.innerText : ''; })()") or ""))


figura("conta-a-receber-nova", "dono", "/emporio/financeiro/receber", [
    (1, "M.L('Quem vai pagar')", "o campo Quem vai pagar"),
    (2, "M.L('Subcentro de receita')", "o campo Subcentro de receita"),
    (3, "M.B('Dividir em N parcelas')", "o botao Dividir em N parcelas"),
    (4, "document.querySelector('[role=dialog] [role=status]')", "a linha Soma das parcelas"),
], estado=estado_conta_a_receber_nova, hd=1700, hc=2300)


def estado_prever_titulo():
    clicar_na_linha("Chácara Três Irmãos", "Prever")
    esperar(painel_aberto, 20)
    time.sleep(1.5)
    preencher("Data prevista", (datetime.date.today() + datetime.timedelta(days=10)).isoformat())
    preencher("Motivo", "O cliente combinou o pagamento")
    time.sleep(0.8)


figura("prever-titulo", "dono", "/emporio/financeiro/receber?modo=cliente", [
    (1, "M.L('Data prevista')", "o campo Data prevista"),
    (2, "M.L('Motivo')", "o campo Motivo"),
    (3, SUBMIT_DO_PAINEL, "o botao Salvar previsao"),
], estado=estado_prever_titulo, hd=700, hc=900)


def estado_lancamento_direto():
    clicar("Lançamento direto")
    esperar(painel_aberto, 20)
    time.sleep(1.5)
    confere("lancamento-direto: loja escolhida", escolher("Loja", "Loja Centro") is True)
    preencher("Valor (R$)", "420,00")
    preencher("Descrição", "Compra de lenha paga na hora")
    confere("lancamento-direto: subcentro de despesa", escolher_subcentro_de("Subcentro de despesa", "A classificar") is True)
    time.sleep(0.5)


figura("lancamento-direto", "dono", "/emporio/financeiro", [
    (1, "M.L('Tipo')", "o campo Tipo"),
    (2, "M.L('Valor (R$)')", "o campo Valor"),
    (3, "M.L('Subcentro de despesa')", "o campo Subcentro"),
    (4, "M.L('De onde sai o dinheiro')", "o campo De onde sai o dinheiro"),
    (5, SUBMIT_DO_PAINEL, "o botao Lancar"),
], estado=estado_lancamento_direto, hd=1400, hc=1900)

# Maquinas usadas: conta propria (mm-dono), montada por _cenario-manual-emporio.ts.
FIGURAS_DA_MAQ = ["maquinas-lista", "maquina-ficha", "maquina-cadastrar"]
FIGURAS_DA_MAT = ["material-ficha", "estoque-uso-e-consumo", "nota-lancar-material"]


def url_do_trator():
    maquinas = api("GET", "/api/v1/emporio/used-machines")["body"]["data"]["machines"]
    return "/emporio/maquinas-usadas/" + next(m["id"] for m in maquinas if "MF 275" in m["name"])


figura("maquinas-lista", "mm", "/emporio/maquinas-usadas", [
    (1, "M.B('Nova máquina')", "o botao Nova maquina"),
    (2, "M.T('Máquinas em estoque').closest('dl')", "os totais"),
    (3, "document.querySelector('main nav[aria-label=\"Filtrar por situação\"]')", "o filtro por situacao"),
    (4, "M.LIN('MF 275') || M.todos('ul li a').find(e => e.innerText.includes('MF 275'))", "a lista de maquinas"),
], hd=800, hc=1100)

figura("maquina-ficha", "mm", url_do_trator, [
    (1, "[M.B('Peça do estoque'), M.B('Custo com conta a pagar'), M.B('Ligar conta já lançada')]", "os tres botoes de custo"),
    (2, "M.H('Custos da reforma').closest('section').querySelector('ul')", "a lista de custos"),
    (3, "M.T('Custo total').closest('dl')", "o quadro do custo total"),
], rolar="M.H('Custos da reforma')", hd=900, hc=1200)


def estado_maquina_nova():
    clicar("Nova máquina")
    esperar(painel_aberto, 20)
    time.sleep(1.5)
    confere("maquina-cadastrar: tipo escolhido", escolher("Tipo", "Trator") is True)
    preencher("Marca", "Massey")
    preencher("Modelo", "MF 275")
    time.sleep(0.5)


def opcao_de_entrada(rotulo):
    return "M.todos('[role=radiogroup] label').find(e => e.innerText.trim().startsWith('" + rotulo + "'))"


figura("maquina-cadastrar", "mm", "/emporio/maquinas-usadas", [
    (1, opcao_de_entrada("Comprei agora"), "a opcao Comprei agora"),
    (2, opcao_de_entrada("Aguardando a nota"), "a opcao Aguardando a nota"),
    (3, opcao_de_entrada("Já era nossa"), "a opcao Ja era nossa"),
], estado=estado_maquina_nova, hd=1300, hc=1700)

# Material de uso e consumo: conta propria (mu-dono e mu-gestor), montada por _cenario-manual-emporio.ts.
MATERIAL_DO_MANUAL = "Papel toalha"

CARTAO_DO_MATERIAL = "M.H('Estoque por loja').closest('section').querySelector('.grid > div')"
figura("material-ficha", "mugestor", lambda: "/emporio/produtos/" + id_do_produto(MATERIAL_DO_MANUAL), [
    (1, CARTAO_DO_MATERIAL, "o cartao da loja, na secao Estoque por loja"),
    (2, "M.B('Registrar uso')", "o botao Registrar uso"),
    (3, "M.B('Contar estoque')", "o botao Contar estoque"),
    (4, "M.S('Compras deste material')", "o quadro Compras deste material"),
], hd=1100, hc=1600, cantos={("celular", 2): 5})

figura("estoque-uso-e-consumo", "mugestor", "/emporio/estoque?aba=uso-e-consumo", [
    (1, "M.B('Uso e consumo')", "a aba Uso e consumo"),
    (2, "M.TH('Saldo')", "a coluna Saldo"),
    (3, "M.X('Abaixo do mínimo')", "a marca Abaixo do minimo"),
], hd=700, hc=900)


def pagina_da_9001():
    ir("/emporio/compras/notas")
    return "/emporio/compras/notas/" + id_da_nota_b3(9001)


def estado_nota_lancar_material():
    clicar("Lançar")
    esperar(lambda: painel_aberto() and js("!!document.querySelector('[role=dialog] [aria-label=\"Destino do item 1\"]')"), 40)
    time.sleep(0.8)
    escolher_aria("Destino do item 1", "Uso e consumo")
    js("(() => { const r = document.querySelector('[role=dialog] input[name=item-1-classe][value=tributado]'); if (r && !r.checked) r.click(); })()")
    time.sleep(0.6)
    # O vinculo aprendido na NF 9002 ja traz o material escolhido.
    confere("nota-lancar-material: o material veio escolhido", js("!!document.querySelector('[role=dialog] [aria-label=\"Material do item 1: " + MATERIAL_DO_MANUAL + "\"]')"))
    escolher_aria("Embalagem do item 1", "Fardo com 12")
    time.sleep(0.8)
    confere("nota-lancar-material: a entrada no estoque aparece", js("document.querySelector('[role=dialog]').innerText.includes('Entra no estoque: 36 un.')"))


figura("nota-lancar-material", "mudono", pagina_da_9001, [
    (1, "document.querySelector('[role=dialog] [aria-label=\"Destino do item 1\"]')", "o destino Uso e consumo de um item"),
    (2, "document.querySelector('[role=dialog] button[data-produto-do-item=\"1\"]').parentElement", "o campo Material"),
    (3, "document.querySelector('[role=dialog] [aria-label=\"Embalagem do item 1\"]')", "a lista Embalagem do item"),
], estado=estado_nota_lancar_material, hd=1300, hc=2000)

fim_das_figuras = None


FIM_DO_CONTEUDO_JS = r"""(() => {
  // O fundo do que a pagina desenha, sem contar o que so se estica ate o fim da
  // janela (a casca do painel tem altura minima de tela cheia). Se algum texto
  // ou campo passa do fim da janela, a pagina enche a janela: devolve a altura dela.
  const H = innerHeight;
  let fundo = 0;
  for (const e of document.body.querySelectorAll('*')) {
    if (e.closest('#__marcas')) continue;
    const r = e.getBoundingClientRect();
    // Fora da janela pelo lado: o menu do celular fica recolhido a esquerda, e
    // a lista dele, mais alta que a janela, impedia o recorte.
    if (r.width === 0 || r.height === 0 || r.right <= 0 || r.left >= innerWidth) continue;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    const folha = e.children.length === 0 || /^(INPUT|TEXTAREA|SELECT|BUTTON|IMG|svg)$/.test(e.tagName);
    if (folha) { if (r.bottom > H - 2) return H; fundo = Math.max(fundo, r.bottom); }
    else if (r.bottom < H - 2) fundo = Math.max(fundo, r.bottom);
  }
  return Math.ceil(fundo);
})()"""


def executar(fig):
    for modo, largura, altura, escala, sufixo in (
        ("computador", 1280, fig["hd"], 1, ""),
        ("celular", fig["lc"], fig["hc"], 2, "-celular"),
    ):
        try:
            executar_modo(fig, modo, largura, altura, escala, sufixo)
        finally:
            if fig["depois"]:
                fig["depois"]()


def executar_modo(fig, modo, largura, altura, escala, sufixo):
    r_altura = altura
    viewport(largura, 3200 if fig["rolar"] else altura, escala)
    entrar(fig["papel"])
    pagina = fig["pagina"]() if callable(fig["pagina"]) else fig["pagina"]
    r = ir(pagina)
    if r == "TIMEOUT":
        confere(fig["id"] + " (" + modo + "): a pagina abriu", False, pagina)
        return
    if "loja=" in pagina:
        confere(fig["id"] + " (" + modo + "): a URL perdeu o loja (o seletor do topo adotou a loja)", esperar_a_loja_do_topo(), pagina)
    inicializar_pagina()
    if modo == "celular":
        tabelas_sem_rolagem()
    ocultar_fixtures()
    if fig["limite"]:
        limitar_linhas(fig["limite"])
    if fig["antes"]:
        fig["antes"]()
    if fig["estado"]:
        fig["estado"]()
        time.sleep(1)
        inicializar_pagina()
        ocultar_fixtures()
    if DUMP:
        print("== " + fig["id"] + " (" + modo + ")")
        dump_tela()
    # Painel aberto: a janela tem a altura do conteudo do painel (cabecalho,
    # corpo inteiro e rodape), senao o celular sai com um vazio embaixo. Paineis empilhados: vale o de cima.
    if js("!!document.querySelector('[role=dialog] form')"):
        necessario = js("(() => { const fs = document.querySelectorAll('[role=dialog] form'); const f = fs[fs.length - 1]; const corpo = f.children[1]; const ultimo = corpo.lastElementChild; return f.children[0].offsetHeight + (ultimo.getBoundingClientRect().bottom - corpo.getBoundingClientRect().top) + 16 + f.children[2].offsetHeight; })()") or r_altura
        r_altura = int(max(necessario + 8, 560 if modo == "computador" else 0))
        viewport(largura, r_altura, escala)
        time.sleep(0.6)
    # Figura de uma secao no meio da pagina: a janela fica alta (a pagina
    # nao rola) e a captura recorta a partir do titulo da secao.
    y0, janela = 0, r_altura
    if fig["rolar"]:
        ro = achar(fig["rolar"])
        if ro:
            y0 = max(0, int(ro["y"]) - 40)
        # Secao abaixo da janela de 3200 px (a aba Dinheiro no celular): o
        # recorte cairia fora do que foi desenhado e a foto sairia em branco.
        if y0 + janela > 3200:
            viewport(largura, y0 + janela + 200, escala)
            time.sleep(1)
            ro = achar(fig["rolar"])
            if ro:
                y0 = max(0, int(ro["y"]) - 40)
        # O recorte nao passa do fim da pagina: abaixo dele a captura sai
        # em branco (era o vazio do celular de 'produto-preco-por-loja').
        fim_da_pagina = js("Math.max(...Array.from(document.body.children).filter(e => e.id !== '__marcas').map(e => e.getBoundingClientRect().bottom))") or (y0 + janela)
        janela = max(200, min(janela, int(fim_da_pagina) - y0))
    marcas = []
    tudo_certo = True
    for numero, expr, alvo in fig["marcas"]:
        js("(() => { const M = window.__m; try { M.trazer(" + expr + "); } catch (e) {} })()")
    # Preencher um campo rola a pagina ate ele, e o alto da tela saia cortado
    # ('balcao-venda', uns 30 px). Volta ao topo quando todas as marcas cabem la.
    if not fig["rolar"] and js("scrollY") > 0:
        antes_y = js("scrollY")
        js("scrollTo(0, 0)")
        time.sleep(0.4)
        cabem = True
        for numero, expr, alvo in fig["marcas"]:
            r = achar(expr)
            if r and (r["y"] < 0 or r["y"] + r["h"] > r["vh"]):
                cabem = False
        if not cabem:
            js("scrollTo(0, " + str(antes_y) + ")")
            time.sleep(0.4)
    for numero, expr, alvo in fig["marcas"]:
        r = achar(expr)
        if not r:
            confere(fig["id"] + " (" + modo + "), marca " + str(numero) + ": achei " + alvo, False)
            tudo_certo = False
            continue
        dentro = r["y"] >= y0 and r["y"] + r["h"] <= y0 + janela and r["x"] >= 0 and r["x"] + r["w"] <= r["vw"] + 1
        if not dentro:
            confere(fig["id"] + " (" + modo + "), marca " + str(numero) + " (" + alvo + ") dentro da tela", False, str(r))
            tudo_certo = False
        r["numero"] = numero
        if (modo, numero) in fig["cantos"]:
            r["canto"] = fig["cantos"][(modo, numero)]
        marcas.append(r)
    if not marcas:
        return
    # Secao no fim da pagina: o recorte termina logo abaixo da ultima marca,
    # sem a faixa vazia que sobra embaixo.
    if fig["rolar"] and tudo_certo:
        janela = max(200, min(janela, int(max(m["y"] + m["h"] for m in marcas)) - y0 + 40))
    # Pagina inteira mais baixa que a janela: o recorte termina no fim do
    # conteudo, e nao no fim da janela (o vazio embaixo de 'orcamento-faturar',
    # 'venda-impressa' e 'caixa-entregas' no celular). Com a pagina rolada ou
    # com painel aberto, a pagina ja enche a janela: sem recorte.
    recorte = (largura, y0, janela) if fig["rolar"] else None
    if not fig["rolar"] and js("scrollY") == 0 and not js("!!document.querySelector('[role=dialog]')"):
        fundo = js(FIM_DO_CONTEUDO_JS) or r_altura
        # O numero pode cair logo abaixo do quadro da ultima marca.
        fundo = max(fundo + 16, max(m["y"] + m["h"] for m in marcas) + 40)
        if fundo < r_altura - 8:
            recorte = (largura, 0, int(fundo))
    desenhar(marcas)
    time.sleep(0.4)
    tamanho = capturar(fig["id"] + sufixo + ".png", recorte)
    confere(fig["id"] + " (" + modo + "): imagem gravada", tamanho > 5000, str(tamanho // 1024) + " KB")
    if modo == "celular" or True:
        js("(() => { const m = document.getElementById('__marcas'); if (m) m.remove(); })()")
    if js("!!document.querySelector('[role=dialog]')"):
        fechar_painel()


preparar()
passo("1. As figuras")
for fid, fig in F.items():
    if FILTRO and fid not in FILTRO:
        continue
    print("-- " + fid)
    executar(fig)


def guia_em_uma_folha():
    """O guia do Vendedor diz "O essencial do balcao, em uma folha." O PDF da
    impressao, em A4, tem de sair com uma folha so: com o @page da pagina e com
    o A4 forcado (o dialogo de impressao pode usar qualquer um dos dois)."""
    import re
    passo("2. O guia para imprimir cabe em uma folha A4")
    viewport(1280, 900, 1)
    entrar("dono")
    ir("/manual/emporio/vendedor-imprimir")
    for nome, opcoes in (
        ("com o @page da pagina", dict(preferCSSPageSize=True, printBackground=True)),
        ("em A4 forcado", dict(paperWidth=8.27, paperHeight=11.69, printBackground=True)),
    ):
        pdf = base64.b64decode(cdp("Page.printToPDF", **opcoes)["data"])
        folhas = len(re.findall(rb"/Type\s*/Page(?![a-zA-Z])", pdf))
        confere("guia do Vendedor, " + nome + ": uma folha", folhas == 1, str(folhas) + " folha(s)")


if not FILTRO or "guia-a4" in FILTRO:
    guia_em_uma_folha()
