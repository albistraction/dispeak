---
name: refactor-code
description: Reestrutura código do Concord sem mudar comportamento — extrair lógica pura de room-client.tsx/workspace-client.tsx para um módulo testável, dividir Database.<Área>.cs, renomear interno, remover duplicação ou código morto. Use quando o pedido for "refatorar", "extrair", "limpar", "separar", "simplificar". Não use se o comportamento visível deve mudar.
---

# Refatorar

**Objetivo**: melhorar a estrutura preservando exatamente o comportamento.

**Quando não usar**: se algum comportamento visível ou contrato muda (aí é
`implement-feature`), ou se mover fronteira entre módulos (`architecture-change`).

## Procedimento

1. **Comportamento a preservar**: liste entradas/saídas, efeitos (rede,
   `localStorage`, timers, eventos WS) e contratos públicos tocados.
2. **Dependências**: Grep de todos os usos dos símbolos; inclua testes que
   fazem regex sobre o fonte (`tests/*.test.mjs` com `assert.match(...source...)`),
   porque eles quebram com movimentação de código.
3. **Rede de segurança**: se o trecho não tem teste executável, escreva um
   antes (caracterização) e confirme que passa no código atual.
4. **Refatorar em passos pequenos**; rode os testes do módulo a cada passo.
   Extração de lógica pura vai para `frontend/app/room-client/*.ts` ou
   `frontend/app/workspace-client/*.ts`, sem importar o componente (ARQ-03).
5. **Atualizar as regex** que apontavam para o local antigo, apontando para o
   novo — não apague a asserção.
6. **Comparar**: mesmos testes, mesmo resultado; diff sem mudança de string de
   UI, rota, chave de storage ou nome de mensagem.
7. **Catálogo**: arquivo novo entra em `index.json` (o `catalog-coverage` falha
   se não entrar).

## Restrições

Não renomear `Circulo.Api`, `circulo_session`, chaves de `localStorage`, rotas
ou mensagens consumidas. Sem mudança de comportamento "de carona".

## Validações

`npm run lint`, `npm test`, `npm run test:backend` — mesmas contagens do
baseline ou melhores. `npm run check:governance` limpo.

## Resultado esperado

Diff só estrutural, testes de caracterização, e declaração explícita do que foi
preservado.
