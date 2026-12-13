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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| room_id | uuid, obrigatório |  | chave |
| title_id | varchar(160), obrigatório |  | chave |
| season_number | integer |  |  |
| episode_number | integer |  |  |
| position_seconds | double precision, obrigatório |  | padrão `0` |
| duration_seconds | double precision |  |  |
| updated_by | uuid |  | → [users](../contas/users.md) |
| updated_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [users](../contas/users.md) por `updated_by`

<details><summary>Origem</summary>

`backend/Data/Database.cs:336`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Sessão sincronizada de vídeo (assistir junto)](../../../flows/sessao-sincronizada-de-video.md) | grava (passo 5) |
