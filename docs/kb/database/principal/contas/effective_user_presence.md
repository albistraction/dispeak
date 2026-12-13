---
type: db-object
id: effective_user_presence
database: principal
kind: function
object: view  # o modelo não tem "view" em kind; é uma VIEW do PostgreSQL
---
# effective_user_presence

## Em uma frase

Mostra, para cada usuário, a presença que os outros veem (online, ausente, ocupado, não incomodar ou invisível). É calculada na hora: quem escolheu invisível, ou não tem nenhuma aba com sinal de vida nos últimos 90 segundos, aparece offline; um status manual (ausente, ocupado, não incomodar) vence; com atividade nos últimos 5 minutos é online; senão, ausente. Amigos, busca, perfil e lista de membros leem esta view.

## Quando roda

A cada leitura: é uma view (consulta salva), sem gatilho nem horário. Quem consulta são as telas de amigos, busca de usuário, perfil público e membros do servidor, pelo backend.

## O que faz

1. Para cada linha de [users](users.md), se a pessoa escolheu **invisível**, devolve `invisible`.
2. Se nenhuma aba ou aparelho da pessoa ([user_presence_sessions](user_presence_sessions.md)) deu sinal de vida nos últimos 90 segundos, devolve `invisible` (aparece offline).
3. Se a pessoa escolheu **ausente**, **ocupado** ou **não incomodar**, devolve essa escolha.
4. Se alguma aba viva teve atividade nos últimos 5 minutos, devolve `online`; senão, `away` (ausente).

<!-- kb:gen:begin -->
**Tipo:** view

## Definição
<!-- kb:audience technical -->

<details><summary>SQL</summary>

```sql
SELECT u.id AS user_id,
  CASE
    WHEN u.presence_status='invisible' THEN 'invisible'
    WHEN NOT EXISTS (
      SELECT 1 FROM user_presence_sessions ps
      WHERE ps.user_id=u.id AND ps.last_seen >= now() - interval '90 seconds'
    ) THEN 'invisible'
    WHEN u.presence_status IN ('away','busy','do_not_disturb') THEN u.presence_status
    WHEN EXISTS (
      SELECT 1 FROM user_presence_sessions ps
      WHERE ps.user_id=u.id
        AND ps.last_seen >= now() - interval '90 seconds'
        AND ps.last_activity_at >= now() - interval '5 minutes'
    ) THEN 'online'
    ELSE 'away'
  END AS presence_status
FROM users u
```
</details>
<!-- kb:gen:end -->
