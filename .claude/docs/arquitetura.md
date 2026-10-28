# Arquitetura — Concord

## Visão geral

Três processos, dois deploys hoje (Railway) e três containers em `docker-compose`.

```
┌────────────────────────────┐        ┌──────────────────────────────┐
│ Frontend (porta 3000)      │        │ Backend (porta 8080)         │
│ React 19 + vinext (Vite/RSC)│  HTTP  │ ASP.NET Core 10 minimal API  │
│ roda como Cloudflare Worker │◄──────►│ namespace Circulo.Api        │
│ worker/index.ts (headers)   │  WS    │ Npgsql cru, sem EF           │
└────────────┬───────────────┘        └──────────────┬───────────────┘
             │                                       │
             │  WebRTC P2P (mesh) — mídia nunca      │ SQL
             │  passa pelo backend                   ▼
             │                          ┌──────────────────────────┐
        ┌────▼────┐  ◄──────────────►   │ PostgreSQL 17            │
        │ outro   │      voz + tela     │ db: circulo              │
        │ browser │      + datachannel  └──────────────────────────┘
        └─────────┘
```

Princípio central: **o backend nunca vê mídia de vídeo, tela ou webcam.** Ele
guarda contas, servidores, salas e chat, e serve apenas como *signaling
server* (troca de SDP/ICE via WebSocket, nada persistido). Vídeo de tela e
mensagens de controle (votação, playback) trafegam por WebRTC direto entre
navegadores. Exceção pontual e documentada: o perfil de supressão de ruído
"Forte" podia passar o áudio do próprio microfone do usuário por um round-trip de
aprimoramento no backend antes dele entrar na malha (desligado por padrão
desde 2026-10-28; a supressão hoje roda no navegador) — ver
[Aprimoramento de voz no backend (perfil "Forte")](#aprimoramento-de-voz-no-backend-perfil-forte).
A malha continua 100% P2P para distribuir voz/webcam entre participantes.

## Camadas e arquivos

### Frontend — `app/`

| Arquivo | Papel |
|---|---|
| `app/layout.tsx` | Único **server component**. Metadata/OG dinâmico a partir dos headers. `lang="pt-BR"`. |
| `app/page.tsx` | `"use client"`. Portão de conta: login, pedido de cadastro, estado pendente, `AdminPanel` de aprovação. Decide entre gate e `WorkspaceClient`. |
| `app/workspace-client.tsx` | Casca da comunidade: lista de servidores, salas de texto/voz, hub WebSocket resiliente de workspace, presença e dock de microfone. Guarda o `RoomClientHandle` via ref. |
| `app/room-client.tsx` | O núcleo. Sinalização WS, malha WebRTC de voz/webcam, SFU de tela com fallback, microfone + medidor, datachannel, chat, player e modais. **É o arquivo mais sensível do projeto.** |
| `app/api-client.ts` | `API_URL` + `api<T>()`. Todo acesso HTTP ao backend passa por aqui. |
| `app/globals.css` | Tokens Tailwind (`@theme`), variant de tema escuro e utilitários pontuais. O estilo em si é Tailwind no JSX — ver `design-system.md`. |
| `app/ui/` | Primitivos Tailwind compartilhados (`Button`, `IconButton`, `Avatar`, `Badge`, `Dialog`, `TextInput`/`TextArea`/`Select`/`FormError`, `Toast`). |
| `app/chatgpt-auth.ts` | Resíduo do template. Não usado pelo app. |

### Borda — `worker/index.ts`

Entrada Cloudflare Worker. Otimização de imagem + **todos os headers de
segurança**, incluindo a CSP. Qualquer origem nova (WebSocket, API, mídia)
precisa entrar na CSP aqui, senão quebra em produção e o teste falha.

### Backend — `backend/`

| Arquivo | Papel |
|---|---|
| `Program.cs` | Todos os endpoints inline, CORS, rate limiter (`auth`: 12/min por IP), forwarded headers, exception handler com TraceId, helpers `CurrentUser` / `PublicUser` / `SetSessionCookie`. |
| `Database.cs` | Conexão Npgsql, `InitializeAsync()` com a lista de `CREATE TABLE IF NOT EXISTS` (migração idempotente), usuários, sessões, tokens de aprovação. |
| `Database.Communities.cs` | Servidores, salas, mensagens, presença de voz. |
| `VoiceSignaling.cs` | `VoiceSignalingRegistry`: tickets de uso único (45 s), salas em memória (`ConcurrentDictionary`), roteamento de `offer`/`answer`/`ice_candidate` para o `targetSessionId`, eventos `signal_ready`/`peer_joined`/`peer_left`. Nada vai ao Postgres. |
| `Models.cs` | Todos os `record` de request/response. |
| `PasswordHasher.cs` | PBKDF2-SHA256. |
| `EmailSender.cs` | Resend; desativado se `RESEND_API_KEY` vazio. |

### Banco — Postgres

Schema criado em código (`Database.InitializeAsync`), **não** por migrations em
arquivo. Tabelas: `users`, `sessions`, `approval_tokens`, `community_servers`,
`community_channels`, `channel_messages`, `voice_presence`.

> `db/`, `drizzle/`, `drizzle.config.ts` e `examples/` são resíduo do template
> vinext (Cloudflare D1). **Não são usados.** Não construir nada em cima deles.

## Contratos de API (estado atual)

Autenticação por cookie `circulo_session` (`HttpOnly`, `SameSite=None` em HTTPS).
Erro sempre como `{ "message": "texto em pt-BR" }`.

```
GET    /health
POST   /api/auth/register        → 201 (1º admin) | 202 pending | 409
POST   /api/auth/login           → 200 | 401 | 403
POST   /api/auth/logout          → 204
GET    /api/auth/me              → 200 | 401
GET    /api/admin/pending        → 200 | 403
POST   /api/admin/approve        → 200 | 403 | 404
GET    /api/admin/approve-token  → HTML
GET    /api/servers              → 200 | 401
POST   /api/servers              → 201 | 400
GET    /api/servers/{id}/members → 200 | 401 | 404 (lista quem já está no servidor)
POST   /api/servers/{id}/channels→ 201 | 400 | 404 | 409
GET    /api/channels/{id}/messages
POST   /api/channels/{id}/messages
GET    /api/voice/presence
POST   /api/voice/{channelId}/presence
DELETE /api/voice/presence
POST   /api/voice/presence/leave
POST   /api/calls/{roomId}/signal-ticket → { ticket, sessionId, turnConfigured, iceServers, turnExpiresAt }
GET    /api/calls/{roomId}/ice-servers
GET    /ws/calls/{roomId}?ticket=…       → WebSocket
POST   /api/workspace/signal-ticket      → { ticket }  (ver "Hub de tempo real de workspace" abaixo)
GET    /ws/workspace?ticket=…            → WebSocket
```

> ⚠️ Correção (2026-09-04): a sinalização de voz e de chamada privada usa
> `/api/calls/{roomId}/...` e `/ws/calls/{roomId}` — confirmado por leitura
> direta de `app/room-client.tsx`. As rotas `/api/voice/{channelId}/signal-ticket`,
> `/api/voice/{channelId}/ice-servers` e `/ws/voice/{channelId}` ainda existem
> em `backend/Program.cs` mas não têm consumidor confirmado no frontend
> atual — ver [`docs/agent-index/unresolved.md`](../../docs/agent-index/unresolved.md).
> Muitas outras áreas do sistema (amizades, DMs, chamada privada,
> notificações, reações, digitação, GIF/YouTube search, R2, TURN) não estão
> documentadas neste arquivo — ver o índice completo em
> [`docs/agent-index/README.md`](../../docs/agent-index/README.md).

## Protocolo de sinalização (WebSocket)

Servidor → cliente: `signal_ready { sessionId, peers[] }`, `peer_joined`, `peer_left`,
`heartbeat_ack` (resposta ao `heartbeat` do cliente — ver liveness abaixo),
`server_draining` (aviso de graceful shutdown, ver abaixo).
Cliente → servidor → par alvo: `offer` / `answer` (`description`), `ice_candidate`
(`candidate`), sempre com `targetSessionId`. Payload máximo 256 KB; qualquer
outro `type` é descartado silenciosamente.

### Máquina de conexão por época (cliente)

`app/room-client/voice-signal-connection.ts` (`VoiceSignalConnection`)
concentra a decisão de QUANDO reconectar e QUANDO a chamada está de verdade
"conectada" — extraído do componente para ser testável com fakes
(`tests/voice-signal-connection.test.mjs`). Corrige três bugs reais
("chamada desconecta e volta sozinha", participante piscando na sidebar):

1. **Tentativas concorrentes**: `connect()` é idempotente com uma trava
   (`connecting`) setada SINCRONAMENTE antes de qualquer `await` — `online`,
   `visibilitychange`, `pageshow` e o timer de backoff podem chamar `connect()`
   ao mesmo tempo sem nunca produzir mais de um fetch de ticket ou mais de um
   socket. Uma época (`epoch`) monotônica identifica cada tentativa aceita;
   todo callback interno confere socket+época antes de agir, então uma
   tentativa vencida nunca processa mensagem nem altera estado.
2. **Sessão candidata ≠ confirmada**: o `sessionId` devolvido pelo ticket
   nunca é gravado como "sessão atual" diretamente — só serve de candidato.
   Só depois de um `signal_ready` da época vigente, `decideSessionResumption`
   (`app/room-client/connection-recovery.ts`) compara esse `sessionId` contra
   o último CONFIRMADO (de uma tentativa anterior) para decidir
   retomada-vs-sessão-nova; só então o novo id é gravado como confirmado.
3. **`onopen` não é "conectado"**: confirma só o upgrade HTTP. A fase só
   avança para `ready` (e só aí a UI mostra "conectado", o backoff zera e o
   timer de teardown da malha é cancelado) quando `handleSignalMessage`
   valida um `signal_ready` de verdade e chama `confirmReady(epoch)`. Um
   timeout dedicado (`SIGNAL_READY_TIMEOUT_MS`, 8s) fecha só a tentativa se o
   socket abriu mas o backend nunca confirmou; um watchdog de liveness pós-
   `ready` (`SIGNAL_LIVENESS_STALE_MS`, 35s, usando `heartbeat_ack` como sinal
   de vida) fecha um socket meio-aberto sem esperar o timeout nativo do
   navegador/proxy.

### Retomada de sessão sem derrubar a malha

Uma queda de WebSocket (troca de Wi-Fi, aba suspensa) **não** derruba mais a
malha WebRTC na hora. `POST .../signal-ticket` aceita `?resumeSessionId=`; se
o backend ainda estiver segurando a vaga (`VoiceSignalingRegistry`, "vaga
adormecida" por até 75s depois de uma queda não intencional — código de
fechamento diferente de 1000), o mesmo `sessionId` é reaproveitado e nenhum
`peer_left`/`peer_joined` é emitido: os outros participantes nunca sabem que
algo caiu, e o `RTCPeerConnection` deles nunca é tocado. O cliente
(`room-client.tsx`) espelha isso: só faz teardown completo
(`closeVoiceMesh`/parar tela/câmera) depois de 60s sem reconectar
(`SIGNALING_RECONNECT_GRACE_MS`), e reconcilia o roster no `signal_ready`
seguinte em vez de reconstruir tudo do zero a cada blip. Detalhe completo,
incluindo o graceful shutdown (`server_draining`, código de fechamento 4009,
`GET /health/ready`) em
[`docs/agent-index/realtime.md`](../../docs/agent-index/realtime.md).

### Backplane de sinalização multi-instância (`IVoiceRealtimeBackplane`)

Cada objeto `WebSocket` continua pertencendo ao processo que o aceitou, mas o
estado necessário para localizar e retomar uma sessão é compartilhado por
`IVoiceRealtimeBackplane` (`backend/VoiceRealtimeBackplane.cs`). Assim,
participantes conectados a réplicas diferentes trocam sinalização e uma
reconexão pode ser atendida por outra réplica sem criar sessão duplicada. Há
duas implementações:

- **`InMemoryVoiceRealtimeBackplane`** — padrão sem `REDIS_URL` configurada
  (dev e produção de instância única). Zero mudança de comportamento.
- **`RedisVoiceRealtimeBackplane`** (`StackExchange.Redis`) — usada quando
  `REDIS_URL` está definida. Pub/Sub transporta eventos efêmeros; chaves com
  TTL guardam roster, tickets, leases e o snapshot sincronizado. Aceita URI
  de provedor (`redis://`/`rediss://`) e o formato nativo do cliente .NET.

O que passa pelo backplane hoje:

| Responsabilidade | Onde |
|---|---|
| Relay de `offer`/`answer`/`ice_candidate` quando o `targetSessionId` não está nesta instância | `RouteSignalAsync` publica; `HandleBackplaneRelayAsync` (assinado uma vez por instância) entrega se a sessão estiver aqui |
| Roster global e presença de voz | Cada sessão tem lease de 30s, renovado por heartbeat dedicado; mutações usam compare-and-set por `InstanceId` + `Generation` |
| Tickets distribuídos de uso único | Ticket é guardado no backplane e consumido atomicamente (`GETDEL` no Redis), podendo ser emitido e usado em réplicas diferentes |
| Retomada entre réplicas | A vaga passa por `active` → `lingering` → `claimed` → `active`; claim e transferência são atômicos, incrementam `Generation` e não estendem os 75s originais de tolerância |
| Snapshot da sessão sincronizada | `TryApplySyncStateAsync` é a fonte única de verdade; `signal_ready` lê o snapshot compartilhado mesmo se o condutor está em outra réplica |
| Fechamento e transferência | `room_closed` e `session_transfer_away` removem sockets/estado da réplica antiga sem apagar uma geração mais nova |

**Nunca trafega mídia.** Áudio, vídeo, webcam e tela continuam exclusivamente
WebRTC P2P/TURN ou Cloudflare Realtime SFU — o backplane só move o mesmo tipo
de envelope de sinalização que já trafegava dentro de uma única instância.

O objeto `WebSocket` não é transferido: a nova réplica assume atomicamente a
mesma `sessionId` e abre seu próprio socket. A antiga recebe
`session_transfer_away`, encerra o socket velho e suas rotinas atrasadas só
podem remover a geração que ainda possuem. Sticky sessions reduzem
movimentações, mas não são requisito de correção.
O indicador de digitação (`ChatTypingRegistry`) e o cache REST de presença
continuam locais por processo. O roster usado pela sinalização e seus
broadcasts é global quando Redis está ativo. O teste contra Redis real é
opt-in por `REDIS_URL_TEST`; execute-o no mesmo Redis/Valkey de produção antes
de escalar e valide também o roteamento de WebSocket do provedor.

Variáveis de ambiente: `REDIS_URL` (vazio = backplane em memória),
`REDIS_REQUIRED` (`/health/ready` fica `degraded` sem o Redis quando `true`)
— ver `backend/.env.example` e a seção de deploy do `README.md`.

## Hub de tempo real de workspace (sessão de usuário)

Além da sinalização de voz, `backend/WorkspaceRealtime.cs`
(`WorkspaceRealtimeRegistry`) expõe um segundo WebSocket — **um por
sessão de usuário logado (aba/dispositivo), não por sala** — que substitui
o polling REST periódico que existia em `app/workspace-client.tsx` para
chamada privada, amizades/DMs, membros de servidor, menções e presença de
voz global (quem está em qual sala de voz fora da que o próprio usuário
está). Mensagens/histórico de chat e digitação continuam por polling HTTP,
como já documentado — só o **gatilho de refetch** dessas outras fatias virou
push.

Segue o mesmo padrão de ticket curto já usado pela sinalização de voz (POST
autenticado → token opaco de 256 bits, uso único, 45s de TTL → upgrade
WebSocket), mas **deliberadamente sem vaga "adormecida"/retomada**: ao
contrário da malha de voz, uma queda deste socket não tem nenhum efeito
colateral visível a outros usuários (não existe par remoto assistindo esta
conexão), então não há nada a preservar — o cliente reabre com um ticket
novo e resincroniza cada fatia por REST uma vez (`resyncAll`), só numa
reconexão de verdade (não na primeira conexão da montagem). Ticket e abertura
do socket têm timeouts de 8s/10s. O cliente manda `heartbeat` a cada 15s, o
backend responde `heartbeat_ack`, e 45s sem atividade encerram um socket
meio-aberto; eventos de rede/retomada da página antecipam a reconexão.

A maioria dos eventos (`call_changed`, `social_changed`, `members_changed`,
`mention_changed`) carrega só o tipo — o cliente decide qual GET já
existente refazer. Só `voice_roster_changed` carrega o dado
(`{kind, revision, member}`, com `member.sessionId` identificando a CONEXÃO,
não só a conta), porque a origem (`VoiceSignalingRegistry.RosterChanged`) já
tem o snapshot em mãos e o cliente já tinha `upsertRealtimePresence`/
`removeRealtimePresence` prontos para aplicá-lo incrementalmente — o mesmo
caminho já usado pela presença P2P da sala ativa. Esse evento nasce em
`VoiceSignalingRegistry` só em transições que a sidebar realmente mostra
(entrar/sair/mudo/surdo/tela/sessão sincronizada/começar-parar de falar),
nunca a cada amostra de nível de 80ms — `TryClaimGlobalBroadcast` faz essa
coalescência no servidor. `backend/VoiceRosterBridge.cs` entrega esses
eventos ao hub por um **único consumidor** (`Channel<VoiceRosterChange>`),
não mais um `Task.Run` independente por evento — a versão anterior não tinha
nenhuma relação de ordem entre eventos do mesmo canal, e uma consulta de
membros mais lenta para um "Joined" podia ser ultrapassada por um "Left" mais
rápido, entregando a sequência errada ao cliente (sessão "sumindo" da sidebar
até o próximo evento corrigir sozinho). `revision` (monotônica por canal) é
uma segunda linha de defesa no cliente contra um evento entregue fora de
ordem por qualquer outro motivo.

No cliente, `app/workspace-client/voice-roster.ts` reconcilia essa presença
POR SESSÃO, não só por usuário (`Map<userId, Map<sessionId, ...>>`) — duas
abas/dispositivos do mesmo usuário não se apagam mutuamente, e
`refreshVoiceRoster` faz reconciliação autoritativa de verdade a partir do
snapshot REST (remove fantasma, nunca apaga uma sessão mais nova que o
próprio snapshot). Ver
[`docs/agent-index/realtime.md`](../../docs/agent-index/realtime.md#hub-de-workspace-sessão-de-usuário).

**Decisão de arquitetura**: o hub não passa pelo `IVoiceRealtimeBackplane`
(Redis) — é local ao processo, como o roster de `VoiceSignalingRegistry`
sem backplane configurado. Numa implantação multi-instância, um usuário
conectado a uma réplica diferente da que originou o evento não o recebe até
a próxima ação própria dele reabrir a conexão contra a réplica certa (mesma
lacuna já aceita hoje para a rota REST legada de presença de voz). Escolha
deliberada para manter este primeiro corte simples; estender o hub para
publicar/assinar pelo mesmo Redis do backplane de voz é o próximo passo
natural caso vire necessário. Detalhe completo, incluindo o protocolo de
eventos e os testes, em [`docs/agent-index/realtime.md`](../../docs/agent-index/realtime.md#hub-de-workspace-sessão-de-usuário).

## Cronômetro da chamada (`callStartedAt`)

O tempo mostrado é o DA CHAMADA, não o de quem está conectado: começa quando
a sala de voz (ou a ligação privada) passa de 0 para 1 participante, não zera
quando alguém sai e outro continua e só zera quando a sala esvazia — igual
para todos que olham. `VoiceSignalingRegistry` guarda esse instante por canal
(`_callStartedAt`): numa entrada nova, roster global do backplane vazio (sem
contar a própria sessão, contando vagas em linger) = chamada nova; caso
contrário preserva o registro ou, sem registro, adota o menor `JoinedAt` do
roster global. O registro some quando a última sessão LOCAL do canal sai.

Exposto como `callStartedAt` em todo payload de presença que o cliente já
consome: membro do REST `/api/voice/presence` e de `voice_roster_changed`
(`VoiceRosterBridge.BuildVoiceMemberPayload`), `signal_ready` (topo e cada
par), `peer_joined` e `presence_state` — esses três últimos são a única fonte
na ligação privada, que não passa pelo hub de workspace. O REST completa por
canal com `VoiceRosterBridge.WithCallStartedAt` (menor `CallStartedAt`
conhecido; sem nenhum, menor `JoinedAt` — linha fria do Postgres).

No cliente, `callStartedAtByChannel` (`app/workspace-client/voice-roster.ts`)
faz o mesmo cálculo sobre os membros visíveis (com o mesmo fallback para
servidor antigo) e `<CallTimer>` (`app/workspace-client/call-timer.tsx`)
mostra `m:ss`/`h:mm:ss` à direita do nome da sala ocupada e, na ligação
privada, ao lado do nome na seção "Voz conectada". Um único `setInterval` de
1s é compartilhado por todos os cronômetros (liga com o primeiro montado,
desliga com o último) e só eles re-renderizam a cada segundo.

**Limitação conhecida (multi-instância)**: o registro é por processo. Uma
réplica que não viu a sala nascer infere o início pelo menor `JoinedAt` do
roster global no momento da entrada — se quem abriu a chamada já saiu, o
cronômetro dessa réplica fica mais tarde que o real (o cliente usa o menor
valor que receber, o que atenua). Instância única não tem essa lacuna.
Resolver de vez exige uma chave por sala no backplane mantida atomicamente
com registro/remoção de sessão. O relógio do cliente não é corrigido contra o
do servidor; diferença negativa aparece como `0:00`.

## Exclusividade de chamada entre plataformas (web ↔ desktop)

Uma conta só deveria estar numa chamada de voz por vez — igual ao "você está
em uma chamada em outro lugar" do Discord. `/api/calls/{roomId}/signal-ticket`
recebe `platform` (`"web"`/`"desktop"`, de `isConcordDesktop()`) no corpo do
pedido; `VoiceSignalingRegistry.Client` guarda esse valor (default `"web"`
para compatibilidade com clientes que não mandam corpo). Ao registrar uma
sessão genuinamente NOVA (nunca numa retomada — é a mesma sessão/plataforma
continuando), `EvictOtherPlatformSessionsAsync` procura outra sessão ATIVA do
MESMO usuário com plataforma DIFERENTE, em qualquer sala, e a expulsa: envia
`{"type":"evicted_by_other_platform"}`, fecha o socket com o código 4011 e
remove a sessão do roster pelo mesmo caminho de uma saída definitiva (`peer_left`
incluído). O cliente, ao ver o código 4011, não tenta reconectar (seria um
cabo de guerra com a sessão que acabou de assumir) — mostra um aviso e sai da
chamada como num hangup normal (`onVoiceChannelUnavailable`). **Só entre
plataformas diferentes**: múltiplas abas/dispositivos da MESMA plataforma
continuam coexistindo (decisão deliberada, ver "Hub de tempo real de
workspace" acima e `app/workspace-client/voice-roster.ts`).

**Limitação conhecida (aceita deliberadamente):** a expulsão só alcança
sessões conectadas à MESMA instância do processo (`VoiceSignalingRegistry._rooms`,
por-processo). `IVoiceRealtimeBackplane` hoje só sabe listar sessões por SALA
(`GetRoomSessionsAsync`); não existe um índice "todas as sessões de um
usuário, em qualquer sala, em qualquer instância" para alcançar uma sessão
antiga hospedada numa réplica DIFERENTE (só possível com `REDIS_URL`
configurada). Resolver isso de verdade exigiria um novo índice reverso por
usuário mantido atomicamente ao lado de registro/remoção/transferência de
sessão em `VoiceRealtimeBackplane.cs` (scripts Lua do Redis inclusos) — não
foi feito para não arriscar o fluxo de retomada/roster multi-instância já
testado. Em produção de instância única (sem `REDIS_URL`, o padrão hoje) isso
não é uma lacuna real.

## Protocolo de aplicação (RTCDataChannel)

Definido em `room-client.tsx` como `WireMessage`:
`vote_request`, `vote`, `vote_result`, `playback_state`, `screen_state`,
`soundboard_play`.

### Soundboard como evento, não como áudio no microfone (2026-10-28)

Antes, o som do MyInstants era misturado no destino do supressor de ruído e
saía pela mesma track de voz. Isso impedia o que se pede de um soundboard:
cada um ajustar o volume ou silenciar os efeitos só para si, e a grade saber
quem tocou. Agora quem clica busca e decodifica o MP3 (pelo
`/api/media/proxy` de sempre), manda `soundboard_play { mp3Url, durationMs }`
pelo datachannel da malha e toca localmente. Cada receptor descobre o
remetente pela sessão do datachannel (nunca pelo payload), aceita só URL
`https://(www.)myinstants.com`, acende o anel azul do remetente
(`onSoundboardActivity`) e, se não silenciou os efeitos nem está com o fone
mutado, busca o mesmo MP3 pelo proxy e toca no próprio `AudioContext` com
`volume dos efeitos × volume das vozes × volume do participante`.
Preferências locais em `localStorage["concord-soundboard"]`
(`{ volume, muted }`). O que muda em custo: cada participante faz a própria
busca do MP3 ao proxy (cacheada por URL no cliente). Nenhum áudio da chamada
passa pelo backend; o mute do microfone continua sendo o `micMuteGain`.

## Controle de qualidade da malha (`room-client.tsx`)

A malha multiplica o upload de quem transmite pelo número de pares. Quatro
mecanismos contêm isso, todos no cliente e sem servidor de mídia:

| Constante / campo | Papel |
|---|---|
| `SCREEN_UPLOAD_BUDGET_KBPS` (6000) | Teto total de upload, **dividido pelo número de pares**. Entrar mais gente reduz cada fluxo em vez de saturar a conexão |
| `SCREEN_MIN_KBPS` / `SCREEN_MAX_KBPS` | Piso (600) e teto (2500) por fluxo, para o orçamento não gerar valores absurdos |
| `contentHint = "motion"` / `"music"` | Captura de tela é otimizada para detalhe/texto por padrão — errado para vídeo. Corrige imagem e áudio |
| `degradationPreference = "maintain-framerate"` | Sob pressão, cai resolução em vez de travar o movimento |
| `tuneScreenSenders()` a cada 4 s | Lê `fractionLost` de `remote-inbound-rtp` por par e **penaliza só quem está perdendo pacote** (−40%), para que uma conexão ruim não arraste os demais |

`startScreenTuning()` liga o ciclo ao começar a transmitir; `stopScreenTuning()`
é chamado em `stopCurrentScreen` e no desmonte. Quem entra na sala durante uma
transmissão é absorvido no ciclo seguinte, porque o orçamento é recalculado a
partir do tamanho de `screenMeshSendersRef`.

## Recuperação de conexão da malha (`room-client.tsx`)

Cada par da malha reage a `oniceconnectionstatechange`
(`handleIceConnectionState`): em `failed`/`disconnected`, agenda
`restartIcePeer` com um pequeno atraso e um "quem restart primeiro"
determinístico (`localSessionIdRef` vs. `targetSessionId` via `localeCompare`),
para os dois lados não colidirem reiniciando ao mesmo tempo.

`baseRtcConfig` sempre começa com `iceTransportPolicy: "all"` — permite
candidatos diretos (host/srflx) e relay ao mesmo tempo. Numa rede que nunca
consegue estabelecer direto (NAT simétrico, firewall corporativo), reiniciar o
ICE nesse modo repete os mesmos candidatos que já falharam, e a chamada nunca
estabiliza. Depois de `ICE_RELAY_FALLBACK_ATTEMPTS` (2) tentativas de restart
sem sucesso **para aquele par específico**, `restartIcePeer` chama
`peer.setConfiguration({ ..., iceTransportPolicy: "relay" })` antes do
próximo restart — força esse par a usar só o TURN da Cloudflare já
provisionado, em vez de continuar tentando candidatos que não atravessam essa
rede. O contador (`iceRestartAttemptsRef`) só zera depois que o par fica
`connected`/`completed` por `ICE_STABILITY_WINDOW_MS` (30s) seguidos —
`iceRouteIsStable`/`shouldForceRelay` em `app/room-client/connection-recovery.ts`,
testados isoladamente em `tests/connection-recovery.test.mjs`. Sem essa
janela, uma rota que oscila `connected`/`disconnected` a cada poucos segundos
nunca acumulava tentativas suficientes para acionar o relay. A config forçada
é por `RTCPeerConnection`, não global (`rtcConfigRef`) — um par novo (nova
sessão de chamada, novo participante) sempre começa em `"all"` de novo. A
renovação periódica de credenciais TURN (`installIceConfiguration`, chamada
por `refreshTurnConfiguration`) preserva o `"relay"` forçado de um par que
ainda não estabilizou, para não desfazer o fallback no meio da recuperação.
Se um par não voltar a `connected` dentro do prazo depois de uma oferta
inicial ou de um ICE restart (`armConnectivityWatchdog`), o
`RTCPeerConnection` inteiro é recriado em vez de ficar preso. Essa recriação
conta como mais uma tentativa fracassada no MESMO `iceRestartAttemptsRef` que
`handleIceConnectionState`/`restartIcePeer` usam — `removeVoicePeer` aceita
`{ preserveIceRestartState: true }` para essa chamada específica, e o par
recém-criado já nasce com `iceTransportPolicy: "relay"` se o contador
combinado já ultrapassou `ICE_RELAY_FALLBACK_ATTEMPTS`. Sem isso, uma rota que
precisa de relay nunca chegava a acumular tentativas suficientes: o watchdog
recriava o par (zerando o contador) antes do ICE restart normal ter chance de
declarar `failed`, e a negociação ficava presa recriando o `RTCPeerConnection`
indefinidamente sem nunca escalar para o fallback.

O indicador visível (sidebar/roster, `peerStatus`/`perPeerStatus`) reage a
`connectionState` por `onconnectionstatechange`, mas não instantaneamente
quando o par PIORA: `scheduleUpdatePeerStatus`/`PEER_STATUS_SETTLE_MS` dão
2,5s de folga antes de refletir `disconnected`/`failed` na UI — o mesmo
espírito da folga de ~4s que `handleIceConnectionState` já dava antes de
sequer tentar um ICE restart, porque esse estado costuma se autorresolver
sozinho. Uma melhora (`connected`) continua imediata, sem folga.

Ofertas simultâneas (glare) usam um "perfect negotiation" mínimo:
`isPolitePeer(localSessionId, remoteSessionId)` decide deterministicamente
quem cede (rollback da oferta própria) e quem ignora a oferta recebida,
usando a mesma comparação já usada para o restart assimétrico —
`makingOfferRef` marca oferta local em voo, `pendingRenegotiationRef`
enfileira uma `renegotiatePeer` pedida fora de `"stable"` em vez de
descartá-la.

O canal de controle (`RTCDataChannel` `"concord-control"`, usado por chat de
controle, votação e sincronia de reprodução) roda sobre o mesmo DTLS/SCTP do
ICE: quando o ICE cai por completo, o navegador fecha esse canal junto, e ele
não reabre sozinho só porque o ICE reconectou depois. `restartIcePeer` verifica
isso e recria o canal (`peer.createDataChannel` + `bindControlChannel`) sempre
que o canal existente estiver ausente, `"closed"` ou `"closing"` antes de
recriar a oferta — sem isso, chat/voto/sessão sincronizada ficavam mudos
silenciosamente mesmo depois do áudio voltar, e o próximo `sync_start` a
chegar (só quando alguém reabria a chamada do zero) carregava uma posição bem
mais adiantada que a do último estado conhecido, aparecendo como o vídeo
"pulando" segundos.

## Timbre e bitrate da voz (`voice-chain.ts` + `voice-settings.ts`)

A cadeia Web Audio do microfone é montada por `buildVoiceChain`
(`app/room-client/voice-chain.ts`), uma função pura que recebe o contexto e o
nó de origem. `createVoiceSuppressor` (`room-client.tsx`) chama ela num
`AudioContext` fixo em 48 kHz e liga a saída em [`monitorDestination`] e
`micMuteGain` → `destination`; `scripts/voice-bench.mjs` chama a **mesma**
função num `OfflineAudioContext` para medir (ver "Bancada" abaixo).

- "Desligado" (`light`): `inputGain` → `limiter`. Nada mais — o supressor e o
  AGC são os nativos do navegador (`nativeMicProcessing`).
- "Padrão"/"Forte": `inputGain` → [nivelador] → `highPass` → RNNoise
  (`voice-rnnoise-worklet.ts`: limite de atenuação + gate por VAD) →
  `DynamicsCompressor` → compensação do makeup → `limiter`.

Desde 2026-10-28 ("voz robotizada e abafada") não há EQ fixo: o `highPass` é
um Butterworth de 2ª ordem em `MIC_HIGHPASS_HZ` (75 Hz, Q 0,707, 12 dB/oitava)
e só. Os antigos `proximityCut` (220 Hz −3 dB), `clickCut` (3 kHz −6 dB),
`clickCut2` (1,7 kHz −4 dB), `presenceBoost` (4 kHz +2,5 dB) e `deEss`
(6,5 kHz −3,5 dB) saíram — dois cortes de 4-6 dB bem na faixa de
inteligibilidade eram boa parte do "abafado", e empilhavam com o supressor.
Compressor (`MIC_COMPRESSOR`): −24 dB, ratio 2,5, knee 18, ataque 6 ms,
release 250 ms. O `DynamicsCompressorNode` aplica um **makeup automático**
de +4,93 dB em todo o sinal (medido pela bancada; não dá para desligar pela
API) — um `GainNode` logo depois desfaz isso (`MIC_COMPRESSOR_MAKEUP_DB`),
senão o ruído que sobrou subia junto. Limitador (`softLimiterCurve`): linear
**exato** até `MIC_LIMITER_THRESHOLD` (0,5 = −6 dBFS) e tanh só acima.
Nivelador: alvo −18 dBFS, reforço máximo `MIC_LEVELER_MAX_BOOST_DB` (10 dB),
constante de tempo de 2,5 s, e **só mede enquanto o VAD do RNNoise diz que há
voz** (`levelerTick`; o app chama por `setInterval`, a bancada por
`OfflineAudioContext.suspend`) — nunca persegue o ruído das pausas.

`getUserMedia` pede `channelCount: 1`, `sampleRate: { ideal: 48000 }` e
`sampleSize: { ideal: 16 }`; se o driver só der 44,1 kHz o navegador
reamostra uma vez na entrada do contexto — nada no caminho roda a 16 kHz.
Do lado de quem ouve, a voz remota toca direto num `<audio>` (volume por
membro via `audio.volume`), sem Web Audio nem reamostragem extra.

Bitrate: `tuneMicEncoding()` fixa `maxBitrate` (`MIC_MAX_BITRATE_BPS`,
96 kbps) no `RTCRtpSender` do microfone assim que ele é criado em
`createVoiceMeshPeer` e após cada `replaceTrack` em `enableMic`. Isso é só
**teto**: quem decide o bitrate do Opus é o `maxaveragebitrate` que o par
remoto anunciou no SDP, e sem ele o Chrome codifica voz mono a 32 kbps. Por
isso `tuneOpusSdp` (antes `enableOpusFec`), aplicado a toda oferta/resposta da
malha, ajusta **toda** linha `a=fmtp` de Opus: `useinbandfec=1`,
`maxaveragebitrate=64000` (`MIC_OPUS_AVERAGE_BITRATE_BPS`, Opus em banda cheia
transparente para fala), `stereo=0;sprop-stereo=0` se ausentes,
`maxplaybackrate`/`sprop-maxcapturerate` abaixo de 48000 viram 48000 e
`usedtx=1` vira `usedtx=0`.

## Supressão de ruído no cliente (2026-10-28)

Decisão: para chamada navegador↔navegador (malha P2P), a supressão roda **no
cliente, num AudioWorklet, sobre o áudio cru e antes do encoder Opus** — nunca
num Encoded Transform e nunca num round-trip pelo servidor (referência:
Fora Soft, "Real-time noise suppression: Krisp, RNNoise, DeepFilterNet
integration"). Supressão no servidor é para SIP/agente de IA, onde o servidor
já recebe o áudio de qualquer jeito.

**Um supressor só** (`nativeMicProcessing`). Com o RNNoise ligado,
`getUserMedia` pede `noiseSuppression: false` e `autoGainControl: false` (o
nivelador próprio faz isso); no "Desligado" (e no fallback, se o RNNoise não
carregar) o supressor nativo é o único, e o AGC nativo segue a escolha do
usuário. `echoCancellation` é sempre a escolha do usuário (ligado por padrão).
Dois supressores em série deixam a voz robótica e picotada.

| Perfil | Supressor | Limite de atenuação | Gate por VAD (`voiceVadGateParams`) | Nativo |
|---|---|---|---|---|
| Desligado (`light`) | nativo do navegador | — | nenhum | `noiseSuppression: true`, AGC do usuário |
| Padrão (`balanced`, padrão) | RNNoise (WASM, SIMD se houver) | 18 dB | piso −10 dB | desligado |
| Forte (`strong`) | RNNoise | 40 dB | piso pela sensibilidade guardada: −15/−20/−30 dB (`aggressive` por padrão) | desligado |

**Pacote**: `@sapphi-red/web-noise-suppressor` **0.4.1** (MIT, versão exata
no `package.json`) — usado **só pelo WASM do RNNoise** (`rnnoise.wasm` 153 KB
/ `rnnoise_simd.wasm` 157 KB, só um dos dois é baixado, importados com `?url`
em `loadRnnoiseWasm`: o Vite emite com hash em `/assets/` da **própria
origem**, sob demanda; nada de CDN) e pelo `loadRnnoise` (escolhe SIMD). O
processador do pacote (`RnnoiseWorkletNode`) **não é mais usado**. CSP: nada
novo — `script-src 'self' 'wasm-unsafe-eval' blob:` e `connect-src 'self'`
cobrem o `fetch` do WASM e o worklet próprio carregado por Blob.

**GTCRN saiu (2026-10-28, "voz robotizada e abafada").** O "Forte" chegou a
rodar o GTCRN do mesmo pacote, que trabalha a 16 kHz por dentro: a voz saía
limitada a ~8 kHz de banda. Os dois perfis neurais são o RNNoise (48 kHz,
banda cheia); o "Forte" só difere no limite de atenuação e no piso do gate.

### Processador do RNNoise (`app/room-client/voice-rnnoise-worklet.ts`)

Processador **nosso** (string JS carregada por Blob, mesmo padrão dos outros
worklets), que instancia o WASM do RNNoise dentro do worklet e chama
`rnnoise_process_frame` direto, por quadro de 10 ms (480 amostras). Substituiu
o processador do pacote + os worklets `concord-voice-dry-mix` e
`concord-voice-gate` (removidos) porque a bancada mostrou dois problemas que
nenhum ajuste de fora resolvia:

1. o processador do pacote **descarta a probabilidade de voz (VAD)** que o
   RNNoise devolve. Sem ela, o único jeito de fechar o som entre as falas era
   um gate de **energia** depois do supressor — e ele cortava sílaba fraca no
   meio da frase e abria para qualquer clique de teclado ou TV (redução de
   ruído ≈ 0 dB nesses dois casos);
2. a latência dele (buffer circular de 512 + 480 amostras) obrigava o seco do
   limite de atenuação a ser realinhado de fora, num segundo worklet.

Por quadro:

- **Limite de atenuação** (o `atten_lim_db` do DeepFilterNet): saída =
  `molhado·(1 − g) + seco·g`, `g = 10^(−lim/20)` (`dryMixGain`,
  `NOISE_SUPPRESSION_ATTENUATION_LIMIT_DB`). RNNoise 100% molhado zera bandas
  quadro a quadro e soa robótico (musical noise); com o seco por baixo,
  nenhuma banda cai mais que `lim` dB. O seco é **alinhado por construção**:
  o RNNoise devolve o quadro anterior limpo, então o seco usado é o quadro
  anterior, com o mesmo passa-altas de DC que o `denoise.c` aplica na entrada
  (resíduo molhado×seco em vogal sintética: −35,6 dB).
- **Detector de voz** (`VOICE_ACTIVITY`): voz se o VAD ≥ 0,5; com voz, VAD ≥
  0,2 renova o hold de 300 ms. Fricativa/começo de palavra tem VAD baixo
  (0,05-0,3): conta como voz se o VAD passar de 0,01 **e** o quadro estiver
  12 dB acima do piso de ruído (mínimo móvel, sobe 5 dB/s) por 3 quadros
  seguidos — clique de teclado é curto, fricativa não —, segurando só 80 ms.
- **Gate por VAD** (`voiceVadGateParams`): sem voz, desce até o piso do
  perfil (release linear de 150 ms; nunca mudo total); com voz, sobe em 5 ms.
  O áudio sai `VOICE_VAD_LOOKAHEAD_FRAMES` (1) quadro atrasado e a decisão já
  enxerga 1 quadro à frente: o gate abre ~20 ms **antes** do começo da sílaba.
- Posta `true`/`false` nas transições do VAD (o nivelador só mede com voz).
- Latência total: `voiceRnnoiseLatencySamples(lookahead)` = 448 (pré-enchimento
  da fila de saída, o pior resto de 128·k mod 480) + 480 (RNNoise) + 480 ×
  lookahead = **1408 amostras (29,3 ms)**; a cadeia inteira mede 38 ms na
  bancada (era 49 ms com o processador do pacote + dry-mix + gate).
- Nada é alocado por quadro na thread de áudio (buffers em pool).

`tests/voice-rnnoise-worklet.test.mjs` executa a string real do processador
em `node:vm` com o WASM real do pacote: latência exata para lookahead 0/1/2,
molhado e seco alinhados, ganho unitário com voz contínua, começo de sílaba
intacto e pausa no piso, atenuação do Forte ≥ Padrão + 10 dB em ruído sem
voz, `destroy`, e WASM inválido avisando a thread principal.

**Falha nunca é silenciosa.** `loadRnnoiseWasm` roda
`WebAssembly.validate(wasmBinary)` na thread principal antes de montar a
cadeia (pega "asset devolvido como HTML"): RNNoise falhou → filtro nativo do
navegador (aviso "Não foi possível carregar a supressão de ruído…", modo
`browser`). Se o WASM não instanciar dentro do worklet, o processador posta
`{ error }`; se lançar já montado, `onprocessorerror`. Nos dois casos o
supressor entra em `brokenNeuralSuppressorsRef` e a cadeia é reconstruída no
mesmo microfone sem ele.

### Bancada (`scripts/voice-bench.mjs`, `npm run voice-bench`)

Nada de afinar às cegas: a bancada abre o Edge/Chrome do sistema em headless
(DevTools Protocol pelo `WebSocket` global do Node, sem dependência nova), serve `app/` com os tipos removidos
(`stripTypeScriptTypes` do Node) e roda `buildVoiceChain` num
`OfflineAudioContext` com fala real (TTS do Windows em pt-BR, gerado uma vez
em `tests/fixtures/voice/`, fora do git) + chiado de microfone a −75 dBFS +
ruído sintético determinístico: ventilador (rosa + zumbido, −45 dBFS),
teclado (rajadas de cliques ressonantes, pico −26 dBFS) e TV (4 vozes
abafadas, −42 dBFS), com a fala a −12, −24 e −36 dBFS de pico. Métricas
(`scripts/voice-bench-metrics.mjs`, testadas em
`tests/voice-bench-metrics.test.mjs`): atraso por correlação, **cortes**
(fala audível que sai > 10 dB abaixo da referência por ≥ 30 ms), redução de
ruído nos silêncios (absoluta e relativa à fala), distância log-espectral e
balanço acima de 4 kHz. `--native` mede o filtro nativo via
`--use-file-for-fake-audio-capture`; `--app-root` mede outra cópia de `app/`
(o "antes"); `--wav` grava os WAVs para ouvir. Não roda no `npm test`
(precisa de navegador).

Resultado (Edge 156, 2026-10-28; "antes" = cadeia do commit 663a4ba):

| Cenário | Antes (Padrão / Forte agressivo) | Depois (Padrão / Forte agressivo) |
|---|---|---|
| Ventilador, fala −24: redução rel. à fala, cortes | 17,1 / 28,2 dB, 0 / 0 | 21,7 / 31,6 dB, 0 / 0 |
| Teclado, fala −24: redução rel. à fala, cortes | 0,5 / 0,6 dB, 0 / 0 | 6,9 / 9,4 dB, 1 (40 ms) / 2 (70 ms) |
| Limpo, fala −24: cortes | 0 / 4 (140 ms) | 1 (30 ms) / 1 (30 ms) |
| Limpo, fala −36: cortes | 5 (380 ms) / 8 (730 ms) | 4 (280 ms) / 6 (390 ms) |
| TV, qualquer nível: redução rel. à fala | 0 dB | 0 dB |
| Desligado, ventilador −24: ruído de saída (só a cadeia própria) | 9 dB acima da entrada | igual à entrada |
| Atraso da cadeia | 49,3 ms | 38,0 ms |

Limites conhecidos, medidos: falatório/TV não é reduzido (o RNNoise
classifica voz de fundo como voz); o "s" fraco no começo de palavra de quem
fala muito baixo (−36 dBFS de pico) ainda perde parte (o próprio RNNoise o
trata como ruído — baixar o limiar de energia do detector para 6 dB tirou
só 50-80 ms em 40 s); e com SNR negativa (fala a −36 com ventilador a −45) o
VAD quase não reconhece voz, o nivelador não sobe e a saída fica ~17 dB mais
baixa que a da cadeia antiga, com a mesma relação fala/ruído. O filtro
nativo do Chromium (o "Desligado"), medido em tempo real no ventilador a
−24: 15 dB de redução relativa à fala, 1 corte de 30 ms em 44 s.

**Opus**: ver `tuneOpusSdp` na seção anterior. DTX (`usedtx=1`) saiu: com
supressor + gate, toda pausa vira quase silêncio digital, o Opus para de
mandar pacote e o começo baixo da fala seguinte pode ser classificado como
silêncio. O navegador não liga DTX por conta própria.

**Preferência salva**: `VoiceSettings.version` (`VOICE_SETTINGS_VERSION = 2`).
`normalizeVoiceSettings` migra uma vez `"strong"` salvo **sem** versão para
`"balanced"` — quase todo mundo tinha o "Forte" só porque era o padrão
antigo (e o "Forte" antigo era o GTCRN). Depois de salvo na v2, um "Forte"
escolhido de propósito é respeitado. O atalho rápido do microfone liga em
"Padrão".

**Diagnóstico de "voz cortando e não suprime nada" (2026-10-28, terceira
rodada, medido na bancada)**:

1. O gate de **energia** depois do RNNoise era quem cortava: 13 cortes / 1 s
   em 40 s de fala baixa com ventilador no "Forte"; com teclado e TV ele
   abria e a redução era 0 dB. Trocado pelo gate por VAD dentro do
   processador do RNNoise.
2. Makeup automático do compressor (+4,93 dB) e nivelador medindo o ruído
   das pausas: no "Desligado" o ruído saía 9-10 dB **mais alto** do que
   entrava. Makeup compensado; "Desligado" sem cadeia própria além do
   limitador; nivelador só com voz.

**Diagnóstico de "voz robotizada e abafada" (2026-10-28, segunda rodada)**,
causas encontradas no código:

1. Abafada: GTCRN a 16 kHz no "Forte", que era o padrão de fábrica.
2. Abafada: EQ fixo com −4 dB em 1,7 kHz e −6 dB em 3 kHz ("cortes de
   clique"), −3 dB em 220 Hz, de-esser −3,5 dB em 6,5 kHz, passa-altas em
   90 Hz.
3. Robótica: RNNoise 100% molhado (sem limite de atenuação) — musical noise.
4. Fina/comprimida no fio: sem `maxaveragebitrate` no SDP o Chrome manda voz
   a 32 kbps; o `maxBitrate` de 96 kbps do sender era só teto.
5. Menores: limitador tanh atuando no sinal inteiro, nivelador com até +9 dB.

**Diagnóstico de "voz cortando e não suprime nada" (2026-10-28, primeira
rodada)**, causas encontradas no código:

1. Gate antigo (perfil Forte, padrão de fábrica): `AnalyserNode` com
   `fftSize = 256` (5 ms de áudio) amostrado a cada 40 ms na thread
   principal, limiar −42 dBFS, **fechava no primeiro tick abaixo do limiar,
   sem hold nem histerese**, e só reabria depois de **70 ms contínuos**
   acima. Rodando em `setInterval`, ainda sujeito a throttling de aba em
   segundo plano.
2. Round-trip do Forte no servidor: o worklet de playback não pré-enche o
   jitter buffer (começa a tocar com 1 quadro), então qualquer jitter de
   rede acima de 20 ms vira underrun; e o VAD do backend devolve o hop
   **cru** sempre que a probabilidade de fala é < 0,3
   (`ProcessHopWithGate`) — o ruído nos silêncios nunca era suprimido.
3. `noiseSuppression` nativo ligado junto do supressor neural no Forte.
4. DTX ligado (ver acima).

## Aprimoramento de voz no backend (perfil "Forte")

> **Desligado por padrão desde 2026-10-28** (`CLOUD_VOICE_ENHANCE_ENABLED = false`
> em `app/room-client.tsx`): o "Forte" passou a rodar no navegador (hoje RNNoise com limite de atenuação) — ver
> [Supressão de ruído no cliente](#supressão-de-ruído-no-cliente-2026-10-28). O
> código abaixo (cliente e `backend/VoiceEnhance*.cs`) continua intacto para
> reavaliação; antes de religar, pré-encher o jitter buffer do playback e
> parar de devolver o áudio cru quando o VAD diz "não é fala".

Exceção explícita e deliberada (2026-10-14) ao princípio "o backend nunca vê
mídia", registrada também em `CLAUDE.md`. O backend **não** se torna relay/SFU
da chamada — a malha P2P continua carregando a voz entre participantes
exatamente como nos outros perfis. O backend entra só como um serviço de
aprimoramento em loop fechado: o cliente manda o áudio do PRÓPRIO microfone,
o backend aplica DeepFilterNet3 (supressão de ruído neural) + Silero VAD
(detecção de atividade de voz), devolve pro MESMO cliente, que usa esse áudio
já aprimorado como a track real enviada à malha (`backend/VoiceEnhance.cs`,
`backend/VoiceEnhanceOnnx.cs`, `backend/VoiceEnhanceDsp.cs`;
`app/room-client/voice-enhance-connection.ts` + os dois worklets de
captura/playback).

**Fluxo**: `POST /api/calls/{roomId}/voice-enhance/ticket` (autenticado, exige
`sessionId` de sinalização de voz já ativo naquela sala, reserva uma vaga em
`VoiceEnhanceCapacityLimiter` — no teto, `503` e o cliente nem tenta) → ticket
de uso único (TTL curto) → `GET /ws/calls/{roomId}/voice-enhance?ticket=...`
(WebSocket **binário**, fora do backplane Redis — é um pipe privado 1:1 local
à instância que aceitou o socket, sem necessidade de estado compartilhado
entre réplicas). Cada mensagem é um frame de 20ms: cabeçalho de 8 bytes
(`sequence`+`timestampMs`) + 1920 bytes PCM16LE mono 48kHz; o servidor separa
em 2 hops de 10ms, roda o VAD (pula a inferência cara do DF3 em silêncio) e o
DeepFilterNet3, devolve o áudio aprimorado com o mesmo cabeçalho ecoado (o
cliente mede RTT com isso). `sequence = 0xFFFFFFFF` é o sinal de controle de
drenagem graciosa do servidor.

**Nunca logado, gravado ou persistido** — nem o payload de áudio, nem em
`catch`/mensagens de erro, em nenhum ponto do pipeline.

**Fallback automático**: se o ticket/WebSocket falhar ao conectar, o cliente
cai de imediato pro processamento local (RNNoise + gate, o mesmo do perfil
forte de antes dessa feature), sem retry. Se a conexão cair ou degradar
(RTT alto, underruns) DURANTE a chamada, há até 1 tentativa de reconexão; se
falhar de novo, degrada permanentemente pro resto daquela chamada (nunca
oscila entre servidor/local) — `shouldDegradeToLocal` em
`app/room-client/voice-enhance-connection.ts` é a decisão pura por trás disso.

**Modelos**: `deepfilter.onnx` (DeepFilterNet3, checkpoint público
`Rikorose/DeepFilterNet` v0.5.6) + `deepfilter-auxiliary.bin` (matrizes ERB e
janela de análise/síntese, carregadas do arquivo, não re-derivadas) +
`silero_vad.onnx`, todos em `backend/VoiceEnhanceModels/`. O grafo do DF3 só
contém a rede (máscara ERB + coeficientes de deep filter); o STFT/ISTFT e a
normalização de features são implementados em `VoiceEnhanceDsp.cs`/
`VoiceEnhanceOnnx.cs` a partir dos parâmetros públicos do modelo — a
normalização e o lookahead de 2 frames ainda não foram validados bit-a-bit
contra o checkpoint PyTorch original (lacuna conhecida, não assumir
equivalência perceptual perfeita sem medir).

**Desempenho (corrigido em 2026-10-14, histórico de incidente)**: a primeira
versão desta feature processava cada hop de 10ms em ~32ms (MathNet.Numerics
não cacheia o setup do Bluestein pra FFT de tamanho não-potência-de-2 —
recalculava do zero a cada chamada, e intercalado com a inferência ONNX real
isso subia pra ~7ms só na FFT), caindo pra trás do tempo real durante fala e
cortando a voz em produção — por isso o kill switch
`CLOUD_VOICE_ENHANCE_ENABLED` existiu temporariamente. Corrigido substituindo
a FFT por uma implementação própria com setup precomputado estaticamente
(`backend/VoiceEnhanceFft.cs`, Bluestein, verificada contra DFT de força
bruta em `tests/backend/VoiceEnhanceFftTests.cs`) e forçando `SessionOptions`
de thread único nas duas `InferenceSession`s (`SingleThreadedSessionOptions`
em `VoiceEnhanceOnnx.cs` — o paralelismo automático do ONNX Runtime piora a
cauda de latência pra um modelo deste tamanho, medido empiricamente). Com as
duas correções, `ProcessHop` completo mede p50≈2,1ms p99≈3,8ms numa única
sessão (antes: p50≈5-12ms, max observado de até 121ms) — margem confortável
contra o orçamento de ~10ms/hop.

**Limite de capacidade**: `VOICE_ENHANCE_MAX_SESSIONS` (env var, padrão **4**,
reduzido de 8 em 2026-10-14) limita sessões simultâneas — Railway hoje é vCPU
compartilhada, sem GPU, e a inferência é CPU-bound. Medido empiricamente que 8
sessões concorrentes numa máquina de 4 núcleos já degradam a cauda (p99≈11ms/
hop, passando do orçamento de 20ms/frame) por oversubscription; sem saber o
número real de vCPUs do container no Railway, o padrão foi reduzido por
segurança — calibrar com os logs de p50/p95 reais (`VoiceEnhanceSession.
RecordLatency`) antes de aumentar. Sob sobrecarga a saída é sempre degradar
sessões pro processamento local, nunca deixar fila de frames crescer. Rodar
no mesmo processo que a API (não um serviço separado) é uma decisão revisável
se a telemetria mostrar o backend sufocando — ver "Limites conhecidos".

**Fora de escopo**: remoção de outra voz ao fundo (o "Background Voice
Removal"/BVC da Krisp) — não há modelo aberto maduro e leve equivalente hoje.

## Sessão sincronizada de arquivo local (`playback-sync.ts` + `room-client.tsx`)

Alternativa à transmissão: **nenhum vídeo trafega**. Cada participante abre a
própria cópia do arquivo (`URL.createObjectURL`) e só a posição de reprodução
circula pelo datachannel que já existia. Custo de banda zero, qualidade original,
sem limite de participantes.

**Papéis.** Quem inicia vira **condutor** — só ele tem `controls` no player e só
ele emite `sync_state`. Os demais são seguidores e nunca viram fonte.

**Protocolo** (novas `WireMessage`): `sync_start` (abre a sessão e anuncia o
arquivo), `sync_state` (posição + pausado, a cada `SYNC_HEARTBEAT_MS` = 2 s e
imediatamente em play/pause/seek do condutor), `sync_ready` (participante abriu
seu arquivo), `sync_stop`.

**Plano de controle confiável (WebSocket), não só datachannel.** O
datachannel acima é só o caminho rápido — nunca a única fonte de verdade. Em
paralelo, o mesmo início/fim/pausa/troca de mídia e uma amostra periódica da
posição (a cada `SYNC_WS_HEARTBEAT_EVERY` ticks) também viajam por
`SignalMessage["sync_state"]` (WebSocket), que o backend
(`VoiceSignalingRegistry`) cacheia por sala e replica em `signal_ready` para
quem entra/retoma depois, sem esperar a malha WebRTC se formar. Esse
`sync_state` carrega `epoch` (reaproveita o próprio `session.id`, gerado uma
vez por `crypto.randomUUID()` no início da sessão/troca de condutor — nunca
reaproveitado) e `revision` (monotônica dentro do mesmo epoch). O backend só
aceita: (a) do condutor ATUAL desse epoch, com `revision` maior ou igual à
já aplicada — mensagem atrasada é descartada; (b) um epoch **novo** (troca de
condutor/sessão nova) só numa mensagem de início — uma de fim com epoch
diferente do vigente é sempre uma sobra atrasada de uma geração anterior e é
ignorada. Um epoch que já foi substituído ou encerrado nunca "volta a valer"
mesmo que uma mensagem atrasada dele chegue depois (`_retiredSyncEpochs`).

**Correção de deriva** — a matemática está em `app/playback-sync.ts`, testada em
`tests/playback-sync.test.mjs`:

| Diferença | Ação |
|---|---|
| ≤ 0,3 s (`SYNC_SOFT_DRIFT_SECONDS`) | nada — zona morta, evita oscilação |
| 0,3 s a 2 s | ajusta `playbackRate`, no máximo ±10% (acima disso o áudio distorce) |
| > 2 s (`SYNC_HARD_DRIFT_SECONDS`) | `currentTime` direto, nunca negativo |

`expectedPosition` conta o tempo decorrido **pelo relógio local** de propósito:
relógios de máquinas diferentes não são confiáveis entre si, e o trânsito pelo
datachannel é pequeno demais para justificar sincronizar relógios. A correção roda
no `timeupdate` do vídeo (~4×/s), não só quando chega heartbeat.

**Conferência de arquivo.** `sameFile` compara nome e tamanho — não prova que é o
mesmo conteúdo, mas pega o engano comum de abrir outro episódio ou outra cópia. A
divergência aparece no `.stream-spec`.

### Watch Together do YouTube — segundo "kind" da mesma sessão

`SyncSession` ganhou um campo `kind: "video" | "youtube"` e `sync_start` carrega
esse `kind` na mensagem. **O protocolo é o mesmo** (`sync_start`/`sync_state`,
condutor/seguidor, `expectedPosition`/`correctionFor` de `playback-sync.ts`) —
só o *player* por trás muda:

- `kind: "video"` — inalterado: `<video ref={videoRef}>` tocando a URL direta.
- `kind: "youtube"` — carrega a **IFrame Player API oficial** do YouTube
  (`https://www.youtube.com/iframe_api`, uma vez por sessão de navegador) e
  instancia `new YT.Player(...)` dentro de `youtubeContainerRef`. O condutor
  recebe `controls:1` (usa a barra do próprio YouTube — com anúncio normal,
  sem bloqueio); o seguidor recebe `controls:0` (nunca vira fonte, mesma regra
  do `<video>`). Como iframe não emite `timeupdate`, o seguidor corrige deriva
  por `setInterval` de 500 ms (`correctYoutubeDrift`) em vez do evento do vídeo.
  `extractYouTubeVideoId` (em `playback-sync.ts`, testado) reconhece
  `watch?v=`, `youtu.be/`, `/embed/`, `/shorts/`, `/live/`.

Os dois `kind` coexistem no mesmo componente e nunca se misturam numa sessão —
trocar de um vídeo direto para um link do YouTube (ou vice-versa) limpa o
player anterior (`destroyYoutubePlayer()` / limpar `videoRef.current.src`)
antes de abrir o novo. **O backend não participa em nenhum dos dois casos** —
tudo viaja pelo datachannel P2P que já existia.

CSP: `frame-src` e `script-src` em `worker/index.ts` liberam
`https://www.youtube.com` (e `https://www.youtube-nocookie.com` no `frame-src`)
especificamente para isso.

## Fluxos-chave

**Entrar na voz:** `enterVoice` → `prepareMicrophone` (getUserMedia) → `POST
/presence` → efeito dispara `POST /signal-ticket` → abre WS → `signal_ready` →
cria `RTCPeerConnection` para cada par → mesh formada.

**Transmitir tela:** exige estar na sala de voz **e** WS aberto → `getDisplayMedia`
(1080p/30) → `addTrack` em cada peer → `renegotiatePeer` em todos → `screen_state:true`
pelo datachannel.

**Pausar:** `requestVote` → maioria simples entre pares com datachannel aberto →
`playback_state` → todos pausam.

## Concord Desktop (cliente Windows nativo)

`desktop/Concord.Desktop` (C#/.NET 8, WPF, WebView2, Velopack — totalmente self-contained) hospeda a
mesma interface do Railway dentro de um WebView2 — não é um frontend
separado — e acrescenta captura de jogo isolada por processo (WASAPI process
loopback para áudio, Windows Graphics Capture para vídeo de uma janela),
algo que nenhum navegador oferece de forma confiável hoje. Backend e
protocolo WebRTC/sinalização continuam exatamente os mesmos; o desktop só
troca a origem da captura de mídia quando o usuário escolhe "Capturar jogo"
no modal de transmissão. Detalhes completos, protocolo de mensagens,
modelagem de ameaça e riscos conhecidos: [`docs/agent-index/desktop.md`](../../docs/agent-index/desktop.md).

## Deploy

- **Frontend:** Railway root `/`, `Dockerfile.frontend`, build arg `NEXT_PUBLIC_API_URL`
  (entra no bundle — mudar a URL da API exige rebuild).
- **Backend:** Railway root `/backend`, `backend/Dockerfile`, liveness em `/health`,
  readiness em `/health/ready` (503 durante o graceful shutdown — ver abaixo).
  `HostOptions.ShutdownTimeout` = 15s para dar tempo real ao encerramento gracioso.
- **Encerramento gracioso do backend:** `VoiceSignalingHostedService` (hosted
  service, `StopAsync`) avisa `server_draining` a todos os clientes de voz
  conectados, espera ~3s e só então fecha os sockets (código 4009, diferente
  de 4004) — o cliente reconecta quase na hora contra a réplica nova em vez
  de simplesmente cair. Detalhe completo em
  [`docs/agent-index/realtime.md`](../../docs/agent-index/realtime.md).
- Cookie cross-domain exige **HTTPS nos dois** e `FRONTEND_URL` idêntico à origem.

## Limites conhecidos (assumidos pelo projeto)

- Mesh: upload cresce linearmente com participantes. Bom só para grupos pequenos.
- STUN público (Cloudflare + Google) **e TURN da Cloudflare** (`CloudflareTurnService`
  no backend, `/api/calls/{roomId}/ice-servers`) — NAT simétrico/CGNAT tem fallback
  via relay, não quebra o P2P por completo. Ver "Recuperação de conexão da malha"
  acima.
- DRM de serviços de streaming pode gerar tela preta ou remover áudio. **O projeto
  não contorna DRM e não deve passar a contornar.**
- P2P revela IP entre participantes.
- Aprimoramento de voz no backend (perfil "Forte") roda hoje no mesmo
  processo da API, limitado por `VOICE_ENHANCE_MAX_SESSIONS` — CPU
  compartilhada do Railway, sem GPU, então cada sessão simultânea tem custo
  real. Se a telemetria mostrar o backend sufocando sob carga, separar esse
  serviço em um segundo deploy Railway é o próximo passo natural (decisão
  revisável, não definitiva). Normalização de features e lookahead do
  DeepFilterNet3 não foram validados bit-a-bit contra o checkpoint PyTorch
  original — qualidade percebida pode divergir da referência.
