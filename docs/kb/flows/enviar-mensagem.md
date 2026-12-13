---
type: flow
id: enviar-mensagem
title: Enviar mensagem (canal ou direta) com anexo, resposta e menção
module: chat
entrypoints: ["campo de mensagem do chat", "POST /api/channels/{channelId}/messages", "POST /api/direct/{conversationId}/messages", "GET .../mentions (sugestões de @)", "GET .../messages (atualização a cada 3 s)"]
tables: [channel_messages, direct_messages, chat_mentions, community_channels, server_members, direct_participants, users]
confidence: alta
---
# Enviar mensagem (canal ou direta) com anexo, resposta e menção

## Em uma frase

A pessoa escreve no chat de um canal de texto ou de uma conversa direta, com anexos opcionais, resposta a outra mensagem e menções com @; a mensagem é gravada, quem foi mencionado recebe notificação e os demais a veem na próxima atualização do chat.

**Entrada:** texto (até 1000 caracteres), anexos já enviados ao R2, mensagem respondida · **Saída:** uma ou mais mensagens gravadas, notificações de menção e avisos em tempo real
**Dispara por:** Enter ou botão de enviar no campo de mensagem

## Visão geral

```mermaid
sequenceDiagram
  actor Pessoa
  participant Chat as Chat (navegador)
  participant API
  participant R2 as Cloudflare R2
  participant Banco
  participant WS as Canal do workspace
  Pessoa->>Chat: anexa imagem (opcional)
  Chat->>API: POST /api/media/upload
  API->>R2: grava o arquivo
  Pessoa->>Chat: escreve e envia
  Chat->>API: POST .../messages (uma por anexo)
  API->>Banco: é membro/participante? grava a mensagem
  API->>Banco: grava chat_mentions dos @ citados
  API->>WS: mention_changed (mencionados), direct_message (conversa direta)
  API-->>Chat: mensagem criada
  loop a cada 3 s
    Outros->>API: GET .../messages
  end
```

## Linha do tempo

### 1. Preparar anexos e menções (no navegador)

Imagens coladas (Ctrl+V), arrastadas ou escolhidas sobem ao R2 **na hora em que entram** na fila, com prévia acima do campo; o envio espera terminarem ("Espere os anexos terminarem de carregar…"). Ao digitar `@`, o chat sugere até 8 pessoas daquele canal ou conversa cujo @usuário começa com o que foi digitado. Emoticons de texto podem virar emoji, se a preferência estiver ligada.

- **Entra:** arquivos e texto · **Lê:** [server_members](../database/principal/comunidades/server_members.md) ou [direct_participants](../database/principal/social/direct_participants.md) com [users](../database/principal/contas/users.md) (sugestões de @)
- **Sai:** URLs dos anexos no R2 ([enviar arquivo ao R2](enviar-arquivo-ao-r2.md))
- **Dá errado quando:** texto acima de 1 MB → "O texto passa de 1 MB."; anexos demais na fila → aviso com o limite; upload falha → o anexo fica marcado como falho
- <details><summary>Código</summary>

  `frontend/app/room-client.tsx:7350-7374` · sugestões em `backend/Data/Database.Notifications.cs:7-49`
  </details>

### 2. Montar o que será enviado

Texto acima de 1000 caracteres não é recusado: vira o anexo `mensagem.txt` (decisão de 2026-11-12), enviado ao R2 antes. Cada anexo vira **uma mensagem separada**; o texto vai junto da primeira, e só a primeira leva a resposta.

- **Sai:** lista de mensagens a enviar
- <details><summary>Código</summary>

  `frontend/app/room-client.tsx:7317-7331` · regra do `.txt` em `backend/Domain/ChatAttachmentRules.cs:5-11`
  </details>

### 3. Validar e gravar

O backend confere: texto até 1000 caracteres; anexo só com URL HTTPS válida e tipo `image`, `gif`, `sticker`, `audio` ou `file` (este só para o `.txt` do upload); texto ou anexo obrigatório. A gravação só acontece se quem envia é **membro do servidor** do canal (ou **participante** da conversa direta) e se a mensagem respondida é do mesmo canal ou conversa.

- **Entra:** texto, `mediaUrl`, `mediaKind`, `replyToMessageId`
- **Lê:** [community_channels](../database/principal/comunidades/community_channels.md) + [server_members](../database/principal/comunidades/server_members.md), ou [direct_participants](../database/principal/social/direct_participants.md)
- **Grava:** [channel_messages](../database/principal/chat/channel_messages.md) ou [direct_messages](../database/principal/social/direct_messages.md)
- **Dá errado quando:** texto longo → 400 "A mensagem pode ter no máximo 1000 caracteres."; anexo inválido → 400 "Mídia inválida…"; vazio → 400 "Digite uma mensagem ou escolha uma mídia."; não é membro/participante, canal inexistente ou resposta de outro lugar → 404
- <details><summary>Código</summary>

  `backend/Endpoints/ChannelEndpoints.cs:28-37`, `backend/Endpoints/DirectEndpoints.cs:77-91` · validação `backend/Endpoints/EndpointSupport.cs:25-38` · gravação `backend/Data/Database.Communities.cs:205-228`, `backend/Data/Database.Direct.cs:127-149`
  </details>

### 4. Registrar as menções

O backend procura no texto até 20 `@usuário` distintos (3 a 32 caracteres). Cada um que for **membro do servidor** (ou participante da conversa), diferente de quem escreveu, ganha uma notificação; a mesma pessoa não é notificada duas vezes pela mesma mensagem. Os notificados recebem `mention_changed` pelo canal de tempo real, e o app deles toca o som de menção e, se permitido, mostra notificação do sistema.

- **Lê:** [users](../database/principal/contas/users.md), membros ou participantes · **Grava:** [chat_mentions](../database/principal/chat/chat_mentions.md)
- **Sai:** evento `mention_changed` aos mencionados
- **Dá errado quando:** @ de quem não é membro → ignorado, sem erro
- <details><summary>Código</summary>

  `EndpointSupport.ExtractMentionUsernames` em `backend/Endpoints/EndpointSupport.cs:22-23` · `backend/Data/Database.Notifications.cs:54-99` · reação no app `frontend/app/workspace-client.tsx:409-417`
  </details>

### 5. Avisar e mostrar aos outros

Na **conversa direta**, os dois participantes (inclusive outras abas de quem enviou) recebem `direct_message` com só os ids e a hora, nunca o texto, e a conversa sobe para o topo da lista. Em **canal e conversa**, quem está com o chat aberto busca as mensagens a cada 3 segundos (até 30 s com falhas seguidas) e toca o som de mensagem quando chega uma nova de outra pessoa que não o menciona.

- **Lê:** [channel_messages](../database/principal/chat/channel_messages.md) / [direct_messages](../database/principal/social/direct_messages.md) · **Sai:** evento `direct_message`; lista de mensagens atualizada
- <details><summary>Código</summary>

  `backend/Endpoints/DirectEndpoints.cs:85-88` · atualização `frontend/app/room-client.tsx:903-932` (intervalo em `:206-207`)
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Vários anexos | Vira uma mensagem por anexo; se uma falhar no meio, as já enviadas saem da fila e o resto fica para tentar de novo |
| Texto com mais de 1000 caracteres | Vira `mensagem.txt` com prévia e download |
| Pessoa saiu do servidor | Não consegue mais enviar (404); as mensagens antigas ficam |
| Falha de rede ao buscar mensagens | A tela mantém o que tem e tenta de novo com espera crescente até 30 s |
| Editar mensagem com menção | Suposição: as menções são refeitas (há `ClearMessageMentionsAsync` em `backend/Data/Database.Notifications.cs:101`); ver o fluxo de edição, ainda não documentado |

## Efeitos colaterais

Grava `channel_messages` ou `direct_messages` e `chat_mentions`; anexos no R2 (antes do envio); eventos `mention_changed` e `direct_message` no canal do workspace; apaga o aviso de "digitando" de quem enviou.

## Perguntas em aberto

- Mensagens de canal chegam aos outros só pela busca a cada 3 segundos, sem aviso em tempo real (diferente da conversa direta). É uma decisão ou algo ainda não feito? Procurei eventos de mensagem de canal em `ChannelEndpoints.cs` e `WorkspaceRealtime.cs`, sem achar.
- Não existe apagar mensagem (nenhuma rota `DELETE` de mensagem). É intencional?
