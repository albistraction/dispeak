---
name: implement-feature
description: Implementa uma funcionalidade nova ou uma mudança de comportamento no Dispeak que atravessa camadas (banco, endpoint, contrato, cliente React, UI, CSP, testes, docs). Use quando o pedido for "adicionar", "criar", "permitir", "mostrar", "nova tela/opção/rota". Não use para bug (fix-bug), refatoração (refactor-code) ou só schema (database-migration).
---

# Implementar funcionalidade

**Objetivo**: entregar a funcionalidade em todas as camadas afetadas, com
teste e documentação, sem violar `docs/architecture/rules.md`.

**Quando usar**: comportamento novo visível ao usuário ou contrato novo.
**Quando não usar**: ajuste de uma linha (faça direto), bug, refatoração, ou
mudança de topologia/fronteira (use `architecture-change` antes).

**Pré-requisitos**: baseline de `npm run lint` e `npm test` anotado (números),
para comparar no fim. O baseline é verde: a entrega não pode ter falha.

**Contexto mínimo**: `docs/modules/index.md` → linha do módulo → seção do
documento do módulo → o código por Grep. Não carregue os outros módulos.

## Procedimento

1. **Requisito**: escreva em 2–4 linhas o que muda para o usuário e o que não
   muda. Ambiguidade que altera o desenho = pergunte antes.
2. **Localizar**: identifique módulo(s) e arquivos em `index.json`; consulte
   `docs/agent-index/change-impact-map.md` para efeitos colaterais.
3. **Contratos**: liste rota, DTO, mensagem WS/datachannel ou chave de
   `localStorage` que muda. Contrato já consumido (frontend, desktop) não quebra:
   acrescente campo, não renomeie.
4. **Plano por camada**, nesta ordem, marcando as que não se aplicam:
   schema (`database-migration`) → `backend/Endpoints/<Área>Endpoints.cs` + `backend/Data/Database.<Área>.cs` →
   `Models.cs` → `frontend/app/api-client.ts`/módulo puro → componente → UI (`frontend/app/ui/`,
   tokens) → CSP (`frontend/worker/index.ts`) → `frontend/.env.example` → testes → docs.
   Mudança em mais de 3 camadas ou em mídia: mostre o plano ao usuário antes.
5. **Implementar** de baixo para cima, imitando o arquivo vizinho (estilo
   denso, pt-BR na UI, autorização primeiro no handler).
6. **Testar**: lógica pura nova → `tests/<modulo>.test.mjs` executável;
   endpoint → xunit em `tests/backend/` quando houver regra de domínio;
   invariante → regex em `tests/rendered-html.test.mjs`.
7. **UI**: cumpra o "Checklist para UI nova" de `design-system.md` nos dois
   temas. Se não conseguir inspecionar visualmente, diga.
8. **Documentar**: skill `update-documentation`; funcionalidade visível entra
   em "Funcionalidades" do `README.md`.

## Restrições

ARQ-01 (sem mídia no backend), ARQ-06 (conexão vem do backend), ARQ-07 (CSP),
FE-01/04, UI-01..08, BE-01..04, SEC-03. Sem dependência nova sem justificativa
escrita.

## Validações

```bash
npm run lint && npm test
npm run test:backend        # se tocou backend
```
Compare com o baseline: zero falha nova. `npm test` inclui
`tests/governance.test.mjs` (catálogo, links, regras automáticas).

## Resultado esperado

Diff coeso; lista das camadas tocadas; contagens de lint/test antes e depois;
o que não foi verificado (ex.: inspeção visual, desktop).
