# B1, revisão: XML do FSist aceito por quem importa e nota emitida por CPF

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a B1 aceita, com aviso e confirmação, o XML cuja assinatura não fecha na ICP-Brasil (Q499), e aceita a NF-e emitida por CPF (Q500).

**Architecture:** o leitor da NF-e (`src/lib/emporio/nfe/`) passa a distinguir "cadeia não fecha" de "certificado ilegível" e a ler emitente CPF; a action de importar (`src/lib/actions/emporio-notas.ts`) aceita a marca de aceite e grava a nota marcada; a tela mostra o aviso e o botão.

**Tech Stack:** Next.js 16, Prisma 7, Zod 4, suítes `tsx` em `scripts/`, roteiros Python em `scripts/navegador/`.

**Spec:** `docs/superpowers/specs/2026-12-14-emporio-notas-e-saldo-projetado-design.md`, §6 (travas), §10 (Q496, Q497, **Q499, Q500**).

## Global Constraints

- Branch `emporio-notas-onda-b1` (rebaseada sobre a `main` `5988242a`). Migração nova: `20261214200000_nota_assinatura_nao_oficial`, só aditiva.
- Quem aceita: `pode(papel, "notas")` (Dono, Gerente geral, Financeiro), os mesmos que importam. Sem papel novo.
- Recusa nova: código `NFE_ASSINATURA_NAO_OFICIAL`, 422, campo `file`, `details: { emissor, pode_aceitar: true }`; mensagem diz que o XML não traz a assinatura original do fornecedor (cita quem assinou) e pede o XML ao fornecedor. Marca de aceite no corpo: `aceitar_assinatura_nao_oficial: true`.
- O aceite só existe quando a cadeia não fecha na ICP-Brasil. `NFE_CERTIFICADO_VENCIDO` e `NFE_CERTIFICADO_OUTRO` com cadeia oficial continuam recusas sem aceite. Certificado ilegível continua `NFE_CERTIFICADO` com "Avise o suporte".
- Com o aceite, caem só cadeia, validade e CNPJ/CPF do certificado. A assinatura tem de conferir com o certificado do próprio XML; protocolo, chave, valores, destinatário e nota repetida continuam.
- Emitente CPF: chave com o CPF nas posições do CNPJ, completado com zeros à esquerda; certificado e-CPF com o mesmo CPF, ou certificado da Secretaria da Fazenda (nota avulsa) fechando na ICP-Brasil; fornecedor criado com o CPF em `document`.
- Toda escrita registra no Histórico; o aceite tem rótulo próprio no Histórico.
- Testes só com XML, certificados e CNPJ/CPF inventados; nenhum XML real no git. Nunca travessão (U+2014). Nunca heredoc com escape. Subagente não commita. Banco local sempre com a URL do Docker inline.

## Review Focus

1. XML do FSist alterado depois de assinado (um valor trocado): tem de ser recusado mesmo com o aceite.
2. Aceite mandado por papel sem `notas` (Gestor, Vendedor, Caixa): 403, nada gravado.
3. Aceite mandado para um XML cuja cadeia fecha mas o certificado venceu ou é de outro CNPJ: continua recusado.
4. Nota CPF com a chave montada com o CPF sem os zeros, ou com outro CPF: recusada pela chave.
5. A mesma nota do FSist importada duas vezes, uma com aceite: a segunda é a recusa de nota repetida.

---

### Task 1: Banco (servidor-dados)

**Files:** `prisma/schema.prisma`, `prisma/migrations/20261214200000_nota_assinatura_nao_oficial/migration.sql`

**Produces:** em `EmporioReceivedInvoice`: `signature_official Boolean @default(true)`, `signature_issuer String?`, `signature_accepted_by_id String?` (relação com `User`, `onDelete: SetNull`).

- [ ] Schema e migração pelo fluxo do CLAUDE.md (`migrate diff` com a URL do Docker inline); o SQL só pode ter estes objetos (tirar os dois DROP INDEX de sempre).
- [ ] `db:deploy` no Docker; `npm run test:isolation`, `npx tsc --noEmit`.

### Task 2: Servidor (servidor-acao)

**Files:** `src/lib/emporio/nfe/certificado.ts`, `ler-nfe.ts`, `chave.ts`, `assinatura.ts` (se preciso), `src/lib/actions/emporio-notas.ts`, a rota de importar em `src/app/api/v1/emporio/received-invoices/`, `src/lib/emporio/historico.ts` (rótulo), `src/app/(public)/docs/api/endpoints.ts`; suítes `m225`, `m226`, `m227` e, se precisar, `m231` nova.

**Consumes:** Task 1.

- [ ] Suíte primeiro, vendo falhar: (a) XML com assinatura válida de certificado fora da ICP-Brasil: `NFE_ASSINATURA_NAO_OFICIAL` com `pode_aceitar`; com a marca: importa, `signature_official = false`, `signature_issuer`, `signature_accepted_by_id`, Histórico; (b) os cinco itens do Review Focus; (c) emitente CPF com e-CPF do mesmo CPF: importa e cria fornecedor com o CPF; com certificado de outro CPF: `NFE_CERTIFICADO_OUTRO`; nota avulsa assinada por certificado de Secretaria da Fazenda: importa.
- [ ] Implementar; a lista e o detalhe devolvem `signature_official`, `signature_issuer` e quem aceitou.
- [ ] `tsc`, `lint`, `check`, `m225` a `m227` (e a nova), `test:isolation`, `test:docs-api`.

### Task 3: Tela (tela-pagina)

**Files:** telas de Notas recebidas em `src/app/(dashboard)/emporio/` (importar, lista, detalhe) e o Manual da parte de notas.

**Consumes:** Task 2 (código, `details.pode_aceitar`, a marca, os campos novos).

- [ ] Ao receber `NFE_ASSINATURA_NAO_OFICIAL`: o aviso embaixo do campo do arquivo e o botão "Aceitar mesmo assim", que pede confirmação (diz que a nota fica marcada e quem aceitou fica no Histórico) e reenvia com a marca.
- [ ] Selo "Assinatura não oficial" na lista e no detalhe, com quem aceitou e o emissor no detalhe.
- [ ] Manual: o que fazer com XML baixado de site e com nota de produtor rural (impressa ou sem nota: Compras, Lançar compra).

### Task 4: Prova viva (prova-viva)

**Files:** `scripts/navegador/emporio-notas-b1.py` (o roteiro da B1) e o cenário dele; `scripts/_nfe-de-teste.ts` (gerador de XML de teste) se precisar.

- [ ] No roteiro: importar o XML de teste com certificado fora da ICP-Brasil, ver o aviso, aceitar, ver o selo na lista e no detalhe; importar nota CPF de teste.
- [ ] Prova nos dois sentidos: desfazer o botão faz o roteiro reprovar.
- [ ] Rodar o script de conferência da B1 (`scripts/_conferir-nfe-real.ts`) contra os dois XML reais da Agromax (fora do git, `docs/financeiro-emporio-14122026/xmls/`), só leitura, e relatar: o primeiro passa; o do FSist cai em `NFE_ASSINATURA_NAO_OFICIAL` com `pode_aceitar`.
