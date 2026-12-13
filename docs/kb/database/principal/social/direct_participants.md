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

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| conversation_id | uuid, obrigatório |  | chave · → [direct_conversations](direct_conversations.md) |
| user_id | uuid, obrigatório |  | chave · → [users](../contas/users.md) |
| joined_at | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [direct_conversations](direct_conversations.md) por `conversation_id`
- → [users](../contas/users.md) por `user_id`

## Índices
<!-- kb:audience technical -->

- `idx_direct_participant_user` (user_id, joined_at)

<details><summary>Origem</summary>

`backend/Data/Database.cs:157`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Chamada privada](../../../flows/chamada-privada.md) | lê (passo 1) |
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | lê (passo 2) |
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | lê (passo 1); lê (passo 3) |
