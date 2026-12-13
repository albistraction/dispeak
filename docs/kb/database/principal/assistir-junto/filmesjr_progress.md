---
type: table
id: filmesjr_progress
database: principal
module: assistir-junto
---
# filmesjr_progress

## Em uma frase

Uma linha por título do catálogo FilmesJr assistido numa sala (canal de voz ou conversa direta), com temporada, episódio e minuto em que pararam. É o "continuar de onde parou"; nunca guarda o vídeo.

<!-- kb:gen:begin -->
**Chave:** `room_id`, `title_id` · **Módulo:** [Assistir junto](README.md) · **Banco:** [principal](../README.md)

## Ligações

```mermaid
flowchart LR
  filmesjr_progress["filmesjr_progress"]
  users["users"]
  filmesjr_progress -->|"updated_by"| users
  classDef focus stroke-width:3px
  class filmesjr_progress focus
```

| Ligação | Tabela | Pelo campo | Em palavras |
|---|---|---|---|
| pode pertencer a | [users](../contas/users.md) | `updated_by` | Cada registro de filmesjr_progress pode apontar para um registro de users. Um registro de users pode ter vários de filmesjr_progress. |

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Obrigatória | Detalhes |
|---|---|---|---|
| `room_id` | uuid | sim | 🔑 chave primária |
| `title_id` | varchar(160) | sim | 🔑 chave primária |
| `season_number` | integer | não |  |
| `episode_number` | integer | não |  |
| `position_seconds` | double precision | sim | padrão `0` |
| `duration_seconds` | double precision | não |  |
| `updated_by` | uuid | não | liga com [users](../contas/users.md) |
| `updated_at` | timestamptz | sim | padrão `now()` |

_Origem:_ `backend/Data/Database.cs:336`
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Sessão sincronizada de vídeo (assistir junto)](../../../flows/sessao-sincronizada-de-video.md) | grava (passo 5) |
