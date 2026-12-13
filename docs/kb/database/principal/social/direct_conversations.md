---
type: table
id: direct_conversations
database: principal
module: social
---
# direct_conversations

## Em uma frase

Uma linha por conversa direta entre duas pessoas. Nasce na primeira vez que uma abre conversa com a outra e é reaproveitada depois.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Social](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  direct_conversations["direct_conversations"]
  direct_participants["direct_participants"]
  direct_messages["direct_messages"]
  private_calls["private_calls"]
  direct_participants -->|"conversation_id"| direct_conversations
  direct_messages -->|"conversation_id"| direct_conversations
  private_calls -->|"conversation_id"| direct_conversations
  classDef focus stroke-width:3px
  class direct_conversations focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| tem vários | [direct_participants](direct_participants.md) | `conversation_id` | Um registro de direct_conversations pode ter vários registros de direct_participants ligados a ele. |
| tem vários | [direct_messages](direct_messages.md) | `conversation_id` | Um registro de direct_conversations pode ter vários registros de direct_messages ligados a ele. |
| tem vários | [private_calls](private_calls.md) | `conversation_id` | Um registro de direct_conversations pode ter vários registros de private_calls ligados a ele. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `id` | uuid | sim | 🔑 chave primária |
| `created_at` | timestamptz | sim | padrão `now()` |

_Origem:_ `backend/Data/Database.cs:139`
<!-- kb:gen:end -->

## Quem usa

_Nenhum fluxo documentado nesta base toca esta tabela ainda. Veja os pendentes no [inventário](../../../_inventario.md)._
