import { SignedXml } from "xml-crypto";
import { fail, ok, type ActionResult } from "@/lib/actions/types";
import { NS_DSIG } from "./ler-nfe";

/**
 * A assinatura XMLDSig do `infNFe`, do `infCte` e do `infNFSe`. O certificado vem do próprio
 * arquivo (é assim nos três) e é entregue ao `SignedXml` como `publicCert`: quem o confere é o certificado.ts.
 * Os dados da nota saem do trecho que a biblioteca devolve como assinado, nunca do
 * documento de fora.
 */

const ALG_ENVELOPED = "http://www.w3.org/2000/09/xmldsig#enveloped-signature";
export const C14N_10 = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
export const C14N_EXC = "http://www.w3.org/2001/10/xml-exc-c14n#";
export const C14N_EXC_COMENTARIOS = "http://www.w3.org/2001/10/xml-exc-c14n#WithComments";
/** O que a NF-e e o CT-e aceitam. Só a NFS-e passa um conjunto maior (Q573). */
const SO_C14N_10: ReadonlySet<string> = new Set([C14N_10]);
const ALG_ASSINATURA = new Set([
  "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
  "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
]);
const ALG_DIGEST = new Set(["http://www.w3.org/2000/09/xmldsig#sha1", "http://www.w3.org/2001/04/xmlenc#sha256"]);

const recusa = () => fail("NFE_ASSINATURA", "A assinatura da nota não confere: o arquivo foi alterado depois de emitido.", 422, "file");

function filhosDs(el: Element, nome: string): Element[] {
  const out: Element[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).localName === nome && (n as Element).namespaceURI === NS_DSIG) out.push(n as Element);
  }
  return out;
}

export function conferirAssinatura(
  xml: string,
  signature: Element,
  idDoElementoAssinado: string,
  canonicalizacoes: ReadonlySet<string> = SO_C14N_10,
): ActionResult<{ digest: string; certPem: string; assinado: string }> {
  const signedInfo = filhosDs(signature, "SignedInfo");
  if (signedInfo.length !== 1) return recusa();
  const [si] = signedInfo;

  const canon = filhosDs(si, "CanonicalizationMethod");
  if (canon.length !== 1 || !canonicalizacoes.has(canon[0].getAttribute("Algorithm") ?? "")) return recusa();
  const metodo = filhosDs(si, "SignatureMethod");
  if (metodo.length !== 1 || !ALG_ASSINATURA.has(metodo[0].getAttribute("Algorithm") ?? "")) return recusa();

  const refs = filhosDs(si, "Reference");
  if (refs.length !== 1) return recusa();
  const [ref] = refs;
  if (!idDoElementoAssinado || ref.getAttribute("URI") !== `#${idDoElementoAssinado}`) return recusa();

  const transforms = filhosDs(ref, "Transforms");
  if (transforms.length !== 1) return recusa();
  const algs = filhosDs(transforms[0], "Transform").map((t) => t.getAttribute("Algorithm") ?? "");
  if (algs.length !== 2 || !algs.includes(ALG_ENVELOPED) || !algs.some((a) => canonicalizacoes.has(a))) return recusa();

  const dm = filhosDs(ref, "DigestMethod");
  if (dm.length !== 1 || !ALG_DIGEST.has(dm[0].getAttribute("Algorithm") ?? "")) return recusa();
  const dv = filhosDs(ref, "DigestValue");
  if (dv.length !== 1) return recusa();
  const digest = (dv[0].textContent ?? "").trim();
  if (!digest) return recusa();

  // Exatamente um certificado em todo o KeyInfo.
  const keyInfos = filhosDs(signature, "KeyInfo");
  if (keyInfos.length !== 1) return recusa();
  const certs = Array.from(keyInfos[0].getElementsByTagNameNS(NS_DSIG, "X509Certificate"));
  if (certs.length !== 1) return recusa();
  const b64 = (certs[0].textContent ?? "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return recusa();
  const certPem = `-----BEGIN CERTIFICATE-----\n${b64.match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----\n`;

  try {
    const sx = new SignedXml({ publicCert: certPem });
    sx.loadSignature(signature);
    if (!sx.checkSignature(xml)) return recusa();
    const assinados = sx.getSignedReferences();
    if (assinados.length !== 1) return recusa();
    return ok({ digest, certPem, assinado: assinados[0] });
  } catch {
    return recusa();
  }
}
