---
type: database
id: principal
---
# Banco principal

Banco único do Dispeak (PostgreSQL 17). Criado e evoluído por AppDatabase.InitializeAsync na subida do backend, só acrescentando comandos (append-only).

<!-- kb:gen:begin -->
**SGBD:** postgres · **Tabelas:** 24

## Módulos

| Módulo | Tabelas |
|---|---|
| [Assistir junto](assistir-junto/README.md) | 1 |
| [Chat](chat/README.md) | 4 |
| [Comunidades](comunidades/README.md) | 6 |
| [Contas e acesso](contas/README.md) | 5 |
| [Social](social/README.md) | 5 |
| [Transmissão](transmissao/README.md) | 2 |
| [Voz](voz/README.md) | 1 |

## Domínios de valores

| Domínio | Valores |
|---|---|
| users.role (`users.role`) | `admin` Administrador: aprova cadastros e administra o sistema · `member` Membro comum |
| users.status (`users.status`) | `approved` Aprovada: pode entrar · `pending` Pendente: esperando aprovação de um administrador · `disabled` Desativada: não pode entrar |
| community_channels.kind (`community_channels.kind`) | `text` Canal de texto (chat) · `voice` Canal de voz (chamada) |
| friend_requests.status (`friend_requests.status`) | `pending` Pedido enviado, sem resposta · `accepted` Aceito: as duas pessoas são amigas · `rejected` Recusado |
| private_calls.status (`private_calls.status`) | `ringing` Tocando, esperando resposta · `accepted` Atendida · `rejected` Recusada · `ended` Encerrada |
| message_reactions.kind (`message_reactions.kind`) | `emoji` Reação com emoji (value = o emoji) · `sticker` Reação com figurinha (value = URL da figurinha) |
| stream_quality_report_parts.role (`stream_quality_report_parts.role`) | `viewer` Parte enviada por quem assistia · `sender` Parte enviada por quem transmitia (ou pela própria pessoa, no caso connection) |
| users.presence_status (`users.presence_status`) | `online` Online · `away` Ausente · `busy` Ocupado · `do_not_disturb` Não incomodar · `invisible` Invisível (aparece offline) |
| Tipo de anexo da mensagem (`message.media_kind`) | `image` Imagem · `gif` GIF · `sticker` Figurinha · `audio` Nota de voz · `file` Texto longo enviado como mensagem.txt |
| stream_quality_reports.kind (`stream_quality_reports.kind`) | `quality` Transmissão travou de forma sustentada · `watch_failed` Clicou em Assistir e a transmissão nunca abriu (desde 2026-11-12) · `connection` A chamada da própria pessoa ficou presa sem conexão (desde 2026-12-02) |

## Views e rotinas
<!-- kb:audience technical -->

- view [effective_user_presence](contas/effective_user_presence.md)
<!-- kb:gen:end -->
