---
type: module
id: social
title: Social (amigos, conversas diretas e chamada privada)
covers:
  - backend/Endpoints/FriendEndpoints.cs
  - backend/Endpoints/DirectEndpoints.cs
  - backend/Data/Database.Social.cs
  - backend/Data/Database.Direct.cs
  - frontend/app/workspace-client/direct-order.ts
  - tests/direct-order.test.mjs
owners: [albistraction]
---
# Social (amigos, conversas diretas e chamada privada)

## O que faz

Liga pessoas fora dos servidores: pedidos de amizade, conversas privadas e chamada de voz entre duas pessoas.

Um pedido de amizade fica pendente até ser aceito ou recusado. Uma conversa direta tem sempre dois participantes e sobe para o topo da lista a cada mensagem nova. Dentro dela, uma pessoa pode ligar para a outra: a chamada toca, e a outra aceita ou recusa.

## Regras de negócio

- Ninguém manda pedido de amizade para si mesmo; entre duas pessoas só existe um pedido pendente ou aceito, em qualquer direção (índice único do par).
- A amizade é o pedido aceito: não há tabela separada de amigos.
- Conversa direta tem exatamente dois participantes; a criação é protegida contra duplicar a mesma conversa (transação serializável).
- Ninguém liga para si mesmo; uma chamada que ficou tocando só expira quando alguém consulta ([unresolved.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/unresolved.md)).

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Pedido de amizade | Buscar usuário → adicionar | pendente (ver o [inventário](../_inventario.md)) |
| Abrir conversa direta | Perfil ou lista de amigos | pendente (ver o [inventário](../_inventario.md)) |
| Chamada privada | Botão de ligar na conversa direta | [chamada privada](../flows/chamada-privada.md) |

## Dados

[friend_requests](../database/principal/social/friend_requests.md), [direct_conversations](../database/principal/social/direct_conversations.md), [direct_participants](../database/principal/social/direct_participants.md), [direct_messages](../database/principal/social/direct_messages.md), [private_calls](../database/principal/social/private_calls.md).

## Integrações

A chamada privada usa a mesma conexão de voz dos canais (ver [voz](voz.md)); as mensagens usam o [chat](chat.md).
