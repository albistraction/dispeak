---
type: table
id: users
database: principal
module: contas
---
# users

## Em uma frase

Uma linha por pessoa cadastrada no Dispeak. Nasce no cadastro como pendente (a primeira conta do sistema já nasce administradora e aprovada) e passa a valer quando um administrador aprova; uma conta desativada continua no banco. Apagar a linha apaga em cascata quase tudo o que a pessoa criou.

<!-- kb:gen:begin -->
**Chave:** `id` · **Módulo:** [Contas e acesso](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| id | uuid, obrigatório |  | chave |
| display_name | varchar(80), obrigatório |  |  |
| email | varchar(320), obrigatório | 🔒  |  |
| password_hash | bytea, obrigatório | 🔒  |  |
| password_salt | bytea, obrigatório | 🔒  |  |
| password_iterations | integer, obrigatório |  |  |
| role | varchar(20), obrigatório |  | `admin` Administrador: aprova cadastros e administra o sistema · `member` Membro comum |
| status | varchar(20), obrigatório |  | `approved` Aprovada: pode entrar · `pending` Pendente: esperando aprovação de um administrador · `disabled` Desativada: não pode entrar |
| created_at | timestamptz, obrigatório |  | padrão `now()` |
| approved_at | timestamptz |  |  |
| avatar_url | varchar(2048) |  |  |
| banner_url | varchar(2048) |  |  |
| bio | varchar(280) |  |  |
| accent_color | varchar(7), obrigatório |  | padrão `'#68806e'` |
| username | varchar(32), obrigatório |  |  |
| presence_status | varchar(20), obrigatório |  | padrão `'online'` · `online` Online · `away` Ausente · `busy` Ocupado · `do_not_disturb` Não incomodar · `invisible` Invisível (aparece offline) |

## Relacionamentos

- ← [sessions](sessions.md) aponta para esta tabela por `user_id`
- ← [approval_tokens](approval_tokens.md) aponta para esta tabela por `user_id`
- ← [community_servers](../comunidades/community_servers.md) aponta para esta tabela por `owner_id`
- ← [server_members](../comunidades/server_members.md) aponta para esta tabela por `user_id`
- ← [server_invites](../comunidades/server_invites.md) aponta para esta tabela por `created_by`
- ← [community_channels](../comunidades/community_channels.md) aponta para esta tabela por `created_by`
- ← [channel_messages](../chat/channel_messages.md) aponta para esta tabela por `user_id`
- ← [friend_requests](../social/friend_requests.md) aponta para esta tabela por `sender_id`
- ← [friend_requests](../social/friend_requests.md) aponta para esta tabela por `receiver_id`
- ← [direct_participants](../social/direct_participants.md) aponta para esta tabela por `user_id`
- ← [direct_messages](../social/direct_messages.md) aponta para esta tabela por `user_id`
- ← [chat_mentions](../chat/chat_mentions.md) aponta para esta tabela por `recipient_user_id`
- ← [chat_mentions](../chat/chat_mentions.md) aponta para esta tabela por `sender_user_id`
- ← [private_calls](../social/private_calls.md) aponta para esta tabela por `caller_id`
- ← [private_calls](../social/private_calls.md) aponta para esta tabela por `callee_id`
- ← [user_stickers](../chat/user_stickers.md) aponta para esta tabela por `user_id`
- ← [message_reactions](../chat/message_reactions.md) aponta para esta tabela por `user_id`
- ← [voice_presence](../voz/voice_presence.md) aponta para esta tabela por `user_id`
- ← [user_presence_sessions](user_presence_sessions.md) aponta para esta tabela por `user_id`
- ← [password_reset_tokens](password_reset_tokens.md) aponta para esta tabela por `user_id`
- ← [filmesjr_progress](../assistir-junto/filmesjr_progress.md) aponta para esta tabela por `updated_by`
- ← [stream_quality_reports](../transmissao/stream_quality_reports.md) aponta para esta tabela por `broadcaster_id`
- ← [stream_quality_report_parts](../transmissao/stream_quality_report_parts.md) aponta para esta tabela por `author_id`

## Índices
<!-- kb:audience technical -->

- `users_email_key` (email) · único
- `idx_users_username_unique` (lower(username)) · único
- `idx_users_status` (status)

<details><summary>Origem</summary>

`backend/Data/Database.cs:22`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Abrir o app (página inicial ou app, configuração de conexão)](../../../flows/abrir-o-app.md) | lê (passo 4) |
| [Cadastro e aprovação da conta](../../../flows/cadastro-e-aprovacao.md) | lê (passo 1); lê (passo 2); grava (passo 2); lê (passo 3b); lê/grava (passo 4) |
| [Enviar mensagem (canal ou direta) com anexo, resposta e menção](../../../flows/enviar-mensagem.md) | lê (passo 1); lê (passo 4) |
| [Login, sessão e saída](../../../flows/login-e-sessao.md) | lê (passo 1); lê (passo 2); lê (passo 4) |
| [Recuperação de senha](../../../flows/recuperacao-de-senha.md) | lê (passo 1); grava (passo 3) |
| [Relatório automático de problema (transmissão ruim, transmissão que não abriu, chamada presa)](../../../flows/relatorio-automatico-de-qualidade.md) | lê (passo 4) |
