---
type: table
id: direct_participants
database: principal
module: social
---
# direct_participants

## Em uma frase

Uma linha por participante de uma conversa direta; cada conversa tem exatamente duas.

<!-- kb:gen:begin -->
**Chave:** `conversation_id`, `user_id` · **Módulo:** [Social](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  direct_participants["direct_participants"]
  direct_conversations["direct_conversations"]
  users["users"]
  direct_participants -->|"conversation_id"| direct_conversations
  direct_participants -->|"user_id"| users
  classDef focus stroke-width:3px
  class direct_participants focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pertence a | [direct_conversations](direct_conversations.md) | `conversation_id` | Cada registro de direct_participants aponta para um registro de direct_conversations. Um registro de direct_conversations pode ter vários de direct_participants. |
| pertence a | [users](../contas/users.md) | `user_id` | Cada registro de direct_participants aponta para um registro de users. Um registro de users pode ter vários de direct_participants. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `conversation_id` | uuid | sim | 🔑 chave primária · liga com [direct_conversations](direct_conversations.md) |
| `user_id` | uuid | sim | 🔑 chave primária · liga com [users](../contas/users.md) |
| `joined_at` | timestamptz | sim | padrão `now()` |

## Índices
<!-- kb:audience technical -->

- `idx_direct_participant_user` (user_id, joined_at)

_Origem:_ `backend/Data/Database.cs:157`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Chamada privada](../../../flows/chamada-privada.md) | lê (passo 1) |
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | lê (passo 2) |
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | lê (passo 1); lê (passo 3) |
