---
name: fix-bug
description: Corrige um bug do Dispeak pela causa raiz, com teste de regressão. Use quando o pedido descrever algo quebrado, errado, travando, "não funciona", erro, regressão, tela preta, sem áudio, reconexão em loop, teste falhando. Não use para funcionalidade nova nem para trocar qualidade por desempenho.
---

# Corrigir bug

**Objetivo**: eliminar a causa do defeito e travar a regressão com teste.

**Quando usar**: comportamento observado diferente do esperado.
**Quando não usar**: pedido de comportamento novo (`implement-feature`).

**Pré-requisitos**: sintoma concreto (passos, mensagem, log, quem vê). Sem
isso, pergunte o mínimo necessário.

**Contexto mínimo**: o módulo do sintoma em `docs/modules/index.md`; para
mídia/tempo real, a seção do sintoma em `media-and-webrtc.md` ou
`realtime.md` (há corridas conhecidas listadas lá). Considere o agente
`midia-webrtc` quando o diagnóstico exigir varrer o caminho de conexão inteiro.

## Procedimento

1. **Reproduzir**: transforme o sintoma em um teste que falha (preferível) ou
   em passos manuais determinísticos. Registre o resultado.
2. **Causa raiz**: siga o dado do sintoma até a origem (Grep do símbolo →
   chamadores → estado). Escreva a causa em uma frase: "X acontece porque Y".
   Se a explicação não cobre todos os sintomas, não terminou.
3. **Responsabilidade**: corrija na camada dona do defeito, não onde o sintoma
   aparece (ex.: estado de presença errado se corrige no registry, não na UI).
4. **Corrigir** com a menor mudança que remove a causa. Sem `try/catch` que
   esconde o erro, sem timeout maior "para garantir", sem reduzir resolução,
   fps ou bitrate.
5. **Regressão**: o teste do passo 1 passa agora; ele falharia sem a correção.
6. **Vizinhança**: procure o mesmo padrão defeituoso em outros lugares (Grep);
   corrija ou liste.

## Restrições

TST-01; FE-07 e RT-01 em bugs de reconexão/presença; não afrouxar asserção
existente para fazer passar.

## Validações

`npm run lint`, `npm test` (e `npm run test:backend` se backend) sem falha nova
em relação ao baseline. Bug de UI: inspecione os dois temas.

## Resultado esperado

Causa raiz em uma frase, arquivo:linha da correção, teste de regressão, e
contagens antes/depois.
