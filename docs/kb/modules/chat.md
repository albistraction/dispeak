---
type: module
id: chat
title: Chat
covers:
  - backend/Endpoints/NotificationEndpoints.cs
  - backend/Endpoints/StickerEndpoints.cs
  - backend/Data/Database.Notifications.cs
  - backend/Data/Database.Reactions.cs
  - backend/Domain/ChatAttachmentRules.cs
  - backend/Realtime/ChatTypingRegistry.cs
  - frontend/app/room-client.tsx
  - frontend/app/chat-voice-note.tsx
  - frontend/app/complete-emoji-picker.tsx
  - frontend/app/room-client/composer-attachments.ts
  - frontend/app/room-client/message-*.ts
  - frontend/app/room-client/message-*.tsx
  - frontend/app/room-client/text-attachment.tsx
  - frontend/app/room-client/media-viewer.tsx
  - frontend/app/room-client/emoji-picker-logic.ts
  - frontend/app/room-client/async-message-queue.ts
  - tests/chat-layout.test.mjs
  - tests/composer-attachments.test.mjs
  - tests/async-message-queue.test.mjs
owners: [albistraction]
---
# Chat

## O que faz

Permite escrever, editar e responder mensagens num canal de texto ou numa conversa direta.

O mesmo chat serve aos dois lugares: muda só onde a mensagem é guardada. Mensagens aceitam anexos (imagem colada ou arrastada, GIF, figurinha, nota de voz, texto longo convertido em `mensagem.txt`), reações com emoji ou figurinha, e menções, que viram notificação para quem foi citado. Também mostra quem está digitando.

## Regras de negócio

- Texto de mensagem de canal com até 1000 caracteres; texto maior vira o anexo `mensagem.txt` com prévia e download (README do repositório).
- Uma pessoa só pode dar a mesma reação uma vez na mesma mensagem; clicar de novo tira a reação.
- Uma menção aponta para exatamente uma mensagem (de canal ou direta) e gera no máximo uma notificação por pessoa e mensagem.
- Anexos podem passar pelo backend rumo ao R2; mídia ao vivo da chamada não ([ADR 0001](https://github.com/albistraction/dispeak/blob/main/docs/adr/0001-audio-fora-da-chamada.md)).
- O aviso de "digitando" é opcional e não é gravado no banco.

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Enviar mensagem (com anexo e menção) | Campo de mensagem | [enviar mensagem](../flows/enviar-mensagem.md) |
| Editar ou responder mensagem | Menu da mensagem | pendente (ver o [inventário](../_inventario.md)) |
| Reagir | Menu da mensagem | pendente (ver o [inventário](../_inventario.md)) |
| Ler notificações de menção | Ícone de notificações | pendente (ver o [inventário](../_inventario.md)) |

## Dados

[channel_messages](../database/principal/chat/channel_messages.md), [direct_messages](../database/principal/social/direct_messages.md), [message_reactions](../database/principal/chat/message_reactions.md), [chat_mentions](../database/principal/chat/chat_mentions.md), [user_stickers](../database/principal/chat/user_stickers.md).

## Integrações

Anexos no Cloudflare R2 e GIFs pelo Giphy (ver [midia](midia.md)); mensagens novas chegam em tempo real pelo canal do workspace (ver [plataforma](plataforma.md)).
