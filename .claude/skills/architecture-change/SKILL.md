---
name: architecture-change
description: Conduz uma mudança arquitetural do Dispeak — mover mídia, trocar topologia (mesh/SFU/TURN), novo serviço ou processo, nova dependência estrutural, mover fronteira entre módulos, mudar uma regra "Não negociável" do CLAUDE.md. Exige ADR e aprovação do dono antes de qualquer código de produção.
---

# Mudança arquitetural

**Objetivo**: decidir de forma explícita e registrada antes de implementar.

**Quando usar**: qualquer item de ARQ-01, ARQ-02, ARQ-06, ARQ-08; dependência
nova em `frontend/package.json`/`.csproj` que define arquitetura (ORM, estado global,
framework); dividir/fundir módulos; resolver um conflito aberto de
`current-state.md` (P-08, P-09, P-10).

## Procedimento

1. **Impacto**: módulos, contratos, custo (banda, Cloudflare), privacidade,
   operação (Railway, instâncias), desktop. Use `change-impact-map.md` e os
   diagramas em `docs/diagrams/`.
2. **Alternativas**: pelo menos duas, incluindo "não mudar". Para cada uma:
   o que resolve, o que custa, o que quebra.
3. **Registrar**: crie `docs/adr/NNNN-titulo.md` com o modelo de
   `docs/adr/README.md`, status `proposta`.
4. **Aprovação**: apresente o ADR ao usuário e **pare**. Não escreva código de
   produção antes de uma resposta explícita. Mudança de "Não negociável" só
   vale depois de entrar no `CLAUDE.md` com data.
5. **Implementar** (após aprovação) com `implement-feature`.
6. **Validar dependências**: `npm run check:governance`; atualize as regras
   ARQ afetadas em `docs/architecture/rules.md` e, se automáticas, o
   `tools/check-governance.mjs`.
7. **Atualizar** diagramas (`docs/diagrams/`), `current-state.md` e o ADR
   (status `aceita`, data).

## Resultado esperado

ADR aprovado, regras e diagramas coerentes com o código, e a decisão datada no
`CLAUDE.md` quando ela altera um "Não negociável".
