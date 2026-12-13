---
type: table
id: voice_presence
database: principal
module: voz
---
# voice_presence

## Em uma frase

Uma linha por pessoa conectada a um canal de voz agora (no máximo um por vez): mudo, som desligado, transmitindo a tela, em sessão sincronizada. É a cópia de segurança da presença de voz que vive em memória no backend; linha sem sinal há mais de 10 segundos é apagada.

<!-- kb:gen:begin -->
**Chave:** `user_id` · **Módulo:** [Voz](README.md) · **Banco:** [principal](../README.md)

## Colunas
<!-- kb:audience technical -->

| Coluna | Tipo | Significado | Regras |
|---|---|---|---|
| user_id | uuid, obrigatório |  | chave · → [users](../contas/users.md) |
| channel_id | uuid, obrigatório |  | → [community_channels](../comunidades/community_channels.md) |
| level | smallint, obrigatório |  | padrão `0` |
| muted | boolean, obrigatório |  | padrão `false` |
| output_muted | boolean, obrigatório |  | padrão `false` |
| screen_sharing | boolean, obrigatório |  | padrão `false` |
| sync_session | boolean, obrigatório |  | padrão `false` |
| sync_session_conductor | boolean, obrigatório |  | padrão `false` |
| joined_at | timestamptz, obrigatório |  | padrão `now()` |
| last_seen | timestamptz, obrigatório |  | padrão `now()` |

## Relacionamentos

- → [users](../contas/users.md) por `user_id`
- → [community_channels](../comunidades/community_channels.md) por `channel_id`

## Índices
<!-- kb:audience technical -->

- `idx_voice_presence_channel` (channel_id, last_seen DESC)

<details><summary>Origem</summary>

`backend/Data/Database.cs:236`
</details>
<!-- kb:gen:end -->

## Quem usa

| Fluxo | Operação |
|---|---|
| [Entrar na chamada e conectar a voz](../../../flows/entrar-na-chamada-de-voz.md) | grava (passo 5); grava (passo 6) |
| [Reconexão da chamada e reinício do backend](../../../flows/reconexao-da-chamada.md) | apagada após 10 s sem atualização durante a queda; regravada na retomada (caminhos alternativos) |
