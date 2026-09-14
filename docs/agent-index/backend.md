# Backend — `Circulo.Api`

`[MODULE:SERVERS]` `[MODULE:DIRECT]` `[MODULE:FRIENDS]` `[MODULE:NOTIFICATIONS]`
`[MODULE:REACTIONS]` `[MODULE:AUTH]` `[MODULE:VOICE]` `[MODULE:MEDIA]`

## Responsabilidade

Backend único (ASP.NET Core 10 minimal API, namespace `Circulo.Api`) que
guarda contas, servidores/salas, chat (de canal e direto), amizades,
notificações, reações e presença; e faz **só sinalização** de WebRTC
(tickets + WebSocket) e emissão de credenciais TURN temporárias. Nunca
recebe nem retransmite mídia de voz/tela — a única mídia que toca o backend
é upload de imagem/figurinha/avatar/banner (via Cloudflare R2) e download
por proxy de URLs coladas no chat.

## Diretórios e arquivos

Tudo em [`backend/`](../../backend), endpoints inline em
[`Program.cs`](../../backend/Program.cs); um `Database.<Área>.cs` (partial
de `AppDatabase`) por domínio grande. Ver
[repository-map.md](repository-map.md) para a lista completa com uma frase
por arquivo.

## Componentes/classes principais

| Símbolo | Arquivo | Responsabilidade |
|---|---|---|
| `[SYMBOL:Program]` | [`Program.cs`](../../backend/Program.cs) | composição DI, CORS, rate limiting, exception handler com TraceId, todos os `app.MapX` — ver [api.md](api.md) |
| `[SYMBOL:AppDatabase]` | [`Database.cs`](../../backend/Database.cs) + `Database.*.cs` | toda a persistência SQL (Npgsql cru, sem EF/Dapper) — ver [database.md](database.md) |
| `[SYMBOL:VoiceSignalingRegistry]` | [`VoiceSignaling.cs`](../../backend/VoiceSignaling.cs) | tickets de uso único + WebSocket de sinalização + presença "quente" em memória — ver [realtime.md](realtime.md) e [media-and-webrtc.md](media-and-webrtc.md) |
| `[SYMBOL:WorkspaceRealtimeRegistry]` | [`WorkspaceRealtime.cs`](../../backend/WorkspaceRealtime.cs) | hub WebSocket por sessão de usuário (não por sala) que substitui o polling REST de chamada privada/amizades/DMs/membros/menções/presença de voz global — ver [realtime.md](realtime.md#hub-de-workspace-sessão-de-usuário) |
| `[SYMBOL:ChatTypingRegistry]` | [`ChatTypingRegistry.cs`](../../backend/ChatTypingRegistry.cs) | indicador de digitação em memória, TTL implícito de 4s |
| `[SYMBOL:CloudflareTurnService]` | [`CloudflareTurnService.cs`](../../backend/CloudflareTurnService.cs) | troca segredo TURN por credenciais efêmeras; filtra resposta para aceitar só host Cloudflare |
| `[SYMBOL:CloudflareR2Service]` | [`CloudflareR2Service.cs`](../../backend/CloudflareR2Service.cs) | upload de mídia, detecção real de tipo por magic number |
| `[SYMBOL:MediaProxyService]` | [`MediaProxyService.cs`](../../backend/MediaProxyService.cs) | download proxy com defesa SSRF (resolve DNS, rejeita IP privado/loopback/link-local) |
| `[SYMBOL:GiphyGifService]` / `[SYMBOL:YouTubeSearchService]` | respectivos | proxies de busca externa, degradação graciosa sem chave |
| `[SYMBOL:EmailSender]` | [`EmailSender.cs`](../../backend/EmailSender.cs) | e-mail de aprovação via Resend, não lança se falhar |
| `[SYMBOL:PasswordHasher]` | [`PasswordHasher.cs`](../../backend/PasswordHasher.cs) | PBKDF2-SHA256, 310 mil iterações, geração de tokens opacos |

## Pontos de entrada

`Program.cs` (top-level statements) — todo request HTTP e upgrade WebSocket
passa por aqui. Inventário completo em [api.md](api.md).

## Dependências internas

`Program.cs` chama `AppDatabase` para tudo que toca banco,
`VoiceSignalingRegistry`/`WorkspaceRealtimeRegistry`/`ChatTypingRegistry`
para estado em memória, e os serviços
`Cloudflare*`/`Giphy*`/`YouTube*`/`Email*`/`MediaProxy*` para integrações
externas — todos registrados via injeção de dependência.
`VoiceSignalingRegistry.RosterChanged` é assinado uma vez (perto de
`app.Run()`) para alimentar `WorkspaceRealtimeRegistry` — a única ponte
direta entre os dois registries em memória.

## Dependências externas

Npgsql (Postgres puro), `System.Net.WebSockets` (nativo),
`System.Security.Cryptography` (`RandomNumberGenerator`, PBKDF2, nativo) —
sem ORM, sem framework de fila, sem SignalR.

## Estado persistido

Postgres — ver [database.md](database.md) para o schema completo. Nunca
mídia, nem SDP/ICE (isso fica só em memória, ver [realtime.md](realtime.md)).

## Eventos emitidos/recebidos

Mensagens WebSocket: `signal_ready`, `peer_joined`, `peer_left`,
`presence_state`, `offer`, `answer`, `ice_candidate` — ver
[realtime.md](realtime.md).

## Endpoints relacionados

Todos — ver [api.md](api.md) para a tabela completa (mais de 55 rotas HTTP
+ 2 upgrades WebSocket).

## Variáveis de ambiente

`[ENV:DATABASE_URL]` `[ENV:FRONTEND_URL]` `[ENV:PUBLIC_API_URL]`
`[ENV:RESEND_API_KEY]` `[ENV:EMAIL_FROM]` `[ENV:CLOUDFLARE_TURN_KEY_ID]`
`[ENV:CLOUDFLARE_TURN_API_TOKEN]` `[ENV:CLOUDFLARE_TURN_TTL_SECONDS]`
`[ENV:CLOUDFLARE_SFU_APP_ID]` `[ENV:CLOUDFLARE_SFU_APP_SECRET]`
`[ENV:CLOUDFLARE_R2_ACCOUNT_ID]` `[ENV:CLOUDFLARE_R2_ACCESS_KEY_ID]`
`[ENV:CLOUDFLARE_R2_SECRET_ACCESS_KEY]` `[ENV:CLOUDFLARE_R2_BUCKET]`
`[ENV:CLOUDFLARE_R2_PUBLIC_URL]` `[ENV:GIPHY_API_KEY]`
`[ENV:YOUTUBE_API_KEY]` `[ENV:PORT]` — propósito de cada uma em
[deployment.md](deployment.md).

## Testes existentes

[`tests/backend/PasswordHasherTests.cs`](../../tests/backend/PasswordHasherTests.cs)
(boa cobertura), [`CloudflareTurnServiceTests.cs`](../../tests/backend/CloudflareTurnServiceTests.cs)
(boa cobertura), [`VoiceSignalingTests.cs`](../../tests/backend/VoiceSignalingTests.cs)
(só `CreateTicket` — não cobre `AcceptAsync`, roteamento de mensagens nem
`CloseRoomAsync`). **Sem nenhum teste**: `AppDatabase` inteiro (nenhum teste
de integração contra Postgres real), `Program.cs` (nenhum endpoint testado
fim-a-fim), `CloudflareR2Service`, `GiphyGifService`, `YouTubeSearchService`,
`EmailSender`, `MediaProxyService`, `ChatTypingRegistry`. Ver
[testing.md](testing.md).

## Riscos e efeitos colaterais

- Endpoint novo sem `CurrentUser(...)` no início do handler vaza dado — é
  convenção obrigatória, não reforçada por teste automatizado.
- Estado de sinalização/presença/digitação é 100% em memória de um processo
  único — deploy multi-réplica quebra silenciosamente (ver
  [realtime.md](realtime.md)).
- Toda leitura/escrita de `direct_*` reverifica amizade "accepted" via
  subquery — remover essa checagem reabre acesso indevido a conversas entre
  não-amigos.
- `MediaProxyService.IsPrivate` é a única barreira contra SSRF no proxy de
  mídia; `CloudflareR2Service` valida bytes reais, não a extensão enviada
  pelo navegador — remover qualquer uma das duas reabre uma classe de bug de
  segurança.
- Mudança de schema **precisa** ser aditiva (`CREATE ... IF NOT EXISTS` /
  `ALTER ... IF NOT EXISTS` no fim da lista) — editar um statement já
  publicado quebra deploys existentes.
- Rate limiting é só por IP (`auth`, `turn`, `media-search`, `user-search`),
  nunca por usuário autenticado.

## Caminhos de execução mais importantes

1. **Requisição HTTP autenticada**: `CurrentUser(context, db, ct)` lê o
   cookie `circulo_session` → resolve `sessions` → resolve `users` → handler
   prossegue ou devolve `401`.
2. **Entrar em voz/chamada**: `POST /api/calls/{roomId}/signal-ticket` →
   ticket de 45s guardado em memória → `GET /ws/calls/{roomId}?ticket=...` →
   upgrade WebSocket → `VoiceSignalingRegistry.RunAsync`.
3. **Upload de mídia**: `POST /api/media/upload` → `CloudflareR2Service`
   valida os bytes reais (magic number) → grava no bucket → grava a URL
   permanente no Postgres junto da mensagem/figurinha/perfil.
