# Validacao viva dos anexos das maquinas usadas, com o ARMAZENAMENTO DE VERDADE:
# `docs/superpowers/specs/2026-12-22-emporio-maquinas-usadas-design.md`
#
# O next dev precisa subir com BLOB_READ_WRITE_TOKEN do Blob de TESTE (no .env.local ou inline, nunca o de producao).
# Sem ele a ficha diz que os anexos estao desligados, e este roteiro reprova no passo 1.
#   1. A ficha com os anexos ligados
#   2. Foto pequena enviada pela tela: miniatura carrega e o conteudo volta byte a byte igual
#   3. Foto de 6 MB (acima dos 4,5 MB que uma funcao da Vercel aceita) e PDF, de uma vez
#   4. Arquivo de tipo errado recusado, sem gravar nada
#   5. Sem sessao ninguem abre o arquivo
#   6. Ficha com anexos a 390 px sem rolagem lateral
#   7. Apagar pela tela, os tres: saem da ficha e o endereco deixa de abrir
# Que o arquivo saiu tambem do armazenamento se confere por fora, listando o Blob de teste.
#
# cenario: scripts/_cenario-emporio-maquinas-usadas.ts
# sessao: dono mq-dono@teste.local
import hashlib
import os
import struct
import tempfile
import uuid
import zlib

MAQUINAS = "/emporio/maquinas-usadas"
API = "/api/v1/emporio/used-machines"
PASTA = os.environ.get("TIBE_CAPTURAS") or os.path.join(tempfile.gettempdir(), "tibe-maquinas-anexos")
os.makedirs(PASTA, exist_ok=True)


def png(largura, altura, linha):
    """Um PNG valido, RGB, sem depender de biblioteca de imagem. `linha(y)` devolve os bytes da linha."""
    def bloco(tipo, dados):
        return struct.pack(">I", len(dados)) + tipo + dados + struct.pack(">I", zlib.crc32(tipo + dados))
    cru = b"".join(bytes([0]) + linha(y) for y in range(altura))
    assinatura = bytes([137, 80, 78, 71, 13, 10, 26, 10])
    return assinatura + bloco(b"IHDR", struct.pack(">IIBBBBB", largura, altura, 8, 2, 0, 0, 0)) + bloco(b"IDAT", zlib.compress(cru, 1)) + bloco(b"IEND", b"")


def gravar(nome, conteudo):
    caminho = os.path.join(PASTA, nome)
    with open(caminho, "wb") as f:
        f.write(conteudo)
    return {"nome": nome, "caminho": caminho, "sha": hashlib.sha256(conteudo).hexdigest(), "tamanho": len(conteudo)}


PEQUENA = gravar("trator frente.png", png(320, 240, lambda y: bytes([40, 120 + y // 4, 60]) * 320))
GRANDE = gravar("motor-6mb.png", png(1500, 1400, lambda y: os.urandom(4500)))
PDF = gravar("laudo ção.pdf", b"%PDF-1.4 1 0 obj<</Type/Catalog>>endobj trailer<</Root 1 0 R>> %%EOF")
ERRADO = gravar("anotacao.txt", b"isto nao e foto")


def texto():
    return js("(document.querySelector('main') || { innerText: '' }).innerText") or ""


def tem(trecho):
    return trecho in texto()


def foto(nome):
    try:
        capture_screenshot(PASTA + "/" + nome + ".png", full=True, max_dim=1900)
    except Exception as e:
        print("   (sem captura " + nome + ": " + str(e)[:120] + ")")


def anexos():
    return ((api("GET", API + "/" + MID).get("body") or {}).get("data") or {}).get("attachments") or []


def anexo(arquivo):
    return next((a for a in anexos() if a["file_name"] == arquivo["nome"]), None)


def escolher_arquivos(*arquivos):
    raiz = cdp("DOM.getDocument", depth=0)["root"]["nodeId"]
    no = cdp("DOM.querySelector", nodeId=raiz, selector="main input[type=file]")["nodeId"]
    if not no:
        return False
    cdp("DOM.setFileInputFiles", files=[a["caminho"] for a in arquivos], nodeId=no)
    return True


def baixar(url, credenciais="same-origin"):
    """Baixa pelo navegador e devolve status, tipo, cache e a impressao digital do conteudo."""
    return js("fetch(" + repr(url) + ", { credentials: " + repr(credenciais) + ", redirect: 'manual' }).then(async r => { const b = await r.arrayBuffer(); const h = await crypto.subtle.digest('SHA-256', b); return { status: r.status, tipo: r.headers.get('content-type'), cache: r.headers.get('cache-control'), nome: r.headers.get('content-disposition'), tamanho: b.byteLength, sha: Array.from(new Uint8Array(h)).map(x => x.toString(16).padStart(2, '0')).join('') }; })") or {}


def confere_conteudo(arquivo, tipo):
    a = anexo(arquivo)
    confere(arquivo["nome"] + ": gravado na ficha com o tamanho certo", bool(a) and a["size_bytes"] == arquivo["tamanho"] and a["mime_type"] == tipo, a)
    if not a:
        return ""
    url = API + "/" + MID + "/attachments/" + a["id"]
    r = baixar(url)
    confere(arquivo["nome"] + ": abre pelo Tibe e o conteudo e o mesmo, byte a byte", r.get("status") == 200 and r.get("sha") == arquivo["sha"] and r.get("tipo") == tipo, r)
    confere(arquivo["nome"] + ": nao fica guardado em cache", r.get("cache") == "private, no-store", r)
    return url


def miniatura(arquivo):
    """A largura real da foto que a miniatura mostra: 0 ainda nao carregou, -1 nao esta na tela."""
    return js("(() => { const i = Array.from(document.querySelectorAll('main img')).find(x => x.alt === " + repr(arquivo["nome"]) + "); if (!i) return -1; i.scrollIntoView({ block: 'center' }); return i.complete ? i.naturalWidth : 0; })()")


passo("1. A ficha com os anexos ligados")
# A miniatura e preguicosa (loading=lazy): com a janela minimizada o Chrome nao desenha, e ela nem e pedida.
cdp("Browser.setWindowBounds", windowId=cdp("Browser.getWindowForTarget")["windowId"], bounds={"windowState": "normal"})
entrar("dono")
ir(MAQUINAS)
lojas = (api("GET", "/api/v1/emporio/establishments").get("body") or {}).get("data") or []
lojas = lojas if isinstance(lojas, list) else (lojas.get("establishments") or [])
loja = next((l["id"] for l in lojas if l.get("name") == "MQ Loja"), "")
confere("achou a MQ Loja", bool(loja), str(lojas)[:300])
nova = api("POST", API, {"operation_key": str(uuid.uuid4()), "establishment_id": loja, "machine_type": "trator", "brand": "Valtra", "model": "Anexo", "stage": "em_reforma", "entry_mode": "awaiting_invoice"})
MID = ((nova.get("body") or {}).get("data") or {}).get("id") or ""
confere("a maquina nasce", nova.get("status") == 201 and bool(MID), str(nova)[:400])
ir(MAQUINAS + "/" + MID)
confere("o botao de enviar aparece, sem o aviso de desligado", bool(esperar(lambda: tem("Enviar fotos ou PDF"), 90)) and not tem("Os anexos estão desligados"), texto()[-500:])

passo("2. Foto pequena")
time.sleep(3)
confere("escolhe a foto", escolher_arquivos(PEQUENA))
confere("a tela avisa que enviou", bool(esperar(lambda: "Arquivo enviado." in (js("document.body.innerText") or ""), 90)), (js("document.body.innerText") or "")[-500:])
url_pequena = confere_conteudo(PEQUENA, "image/png")
confere("a miniatura carrega de verdade", bool(esperar(lambda: miniatura(PEQUENA) == 320, 30)), str(js("document.visibilityState")) + ", largura " + str(miniatura(PEQUENA)))

passo("3. Foto de 6 MB e PDF, de uma vez")
confere("a foto grande passa dos 4,5 MB e cabe nos 10 MB", 4.5 * 1024 * 1024 < GRANDE["tamanho"] < 10 * 1024 * 1024, GRANDE["tamanho"])
confere("escolhe os dois", escolher_arquivos(GRANDE, PDF))
confere("a tela avisa os dois envios", bool(esperar(lambda: "2 arquivos enviados." in (js("document.body.innerText") or ""), 180)), (js("document.body.innerText") or "")[-500:])
url_grande = confere_conteudo(GRANDE, "image/png")
url_pdf = confere_conteudo(PDF, "application/pdf")
confere("o PDF aparece na lista de documentos", bool(esperar(lambda: js("Array.from(document.querySelectorAll('main a')).some(a => a.innerText.trim() === " + repr(PDF["nome"]) + ")"), 60)))
confere("a lista mostra a foto grande reduzida, com 320 px (Q569)", bool(esperar(lambda: miniatura(GRANDE) == 320, 40)), miniatura(GRANDE))
r = baixar(url_grande + "?size=thumb")
confere("a miniatura e WebP e fica no cache so do navegador", r.get("status") == 200 and r.get("tipo") == "image/webp" and r.get("cache") == "private, max-age=86400", r)
r = baixar(url_pdf + "?size=thumb")
confere("PDF pedido como miniatura vem inteiro", r.get("tipo") == "application/pdf" and r.get("sha") == PDF["sha"] and r.get("cache") == "private, no-store", r)
foto("ficha-com-anexos")

passo("4. Tipo errado")
confere("escolhe o txt", escolher_arquivos(ERRADO))
confere("recusa dizendo o que serve", bool(esperar(lambda: tem("Envie uma foto (JPEG, PNG ou WEBP) ou um PDF."), 30)), texto()[-500:])
confere("nada foi gravado", len(anexos()) == 3, anexos())

passo("5. Sem sessao")
r = baixar(url_pequena, "omit")
confere("sem sessao o arquivo nao abre (401)", r.get("status") == 401 and r.get("sha") != PEQUENA["sha"], r)

passo("6. Celular")
cdp("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
ir(MAQUINAS + "/" + MID)
confere("a ficha abre a 390 px com os anexos", bool(esperar(lambda: tem(GRANDE["nome"]), 60)))
confere("sem rolagem lateral", js("document.documentElement.scrollWidth <= 390"), js("document.documentElement.scrollWidth"))
foto("ficha-com-anexos-390")
cdp("Emulation.clearDeviceMetricsOverride")

passo("7. Apagar")
ir(MAQUINAS + "/" + MID)
for arquivo, url in ((PEQUENA, url_pequena), (GRANDE, url_grande), (PDF, url_pdf)):
    alvo = "Array.from(document.querySelectorAll('main button')).find(b => b.getAttribute('aria-label') === " + repr("Apagar " + arquivo["nome"]) + ")"
    aberto = esperar(lambda: js("(() => { const b = " + alvo + "; if (b && !document.querySelector('[role=alertdialog],[role=dialog]')) b.click(); return !!document.querySelector('[role=alertdialog],[role=dialog]'); })()"), 60)
    confere(arquivo["nome"] + ": pede confirmacao", bool(aberto))
    time.sleep(0.8)
    clicar("Apagar arquivo")
    confere(arquivo["nome"] + ": sai da ficha", bool(esperar(lambda: anexo(arquivo) is None and not js("!!(" + alvo + ")"), 60)), str(anexos())[:300])
    r = baixar(url)
    confere(arquivo["nome"] + ": o endereco deixa de abrir (404)", r.get("status") == 404 and r.get("sha") != arquivo["sha"], r)
confere("a ficha volta ao vazio", bool(esperar(lambda: tem("Nenhuma foto ou documento ainda"), 30)), texto()[-300:])

fim()
