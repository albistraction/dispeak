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

Princípio central: **o backend nunca vê nem persiste mídia nenhuma** — nem
vídeo, tela ou webcam, nem áudio. Ele guarda contas, servidores, salas e
chat, e serve apenas como *signaling server* (troca de SDP/ICE via
WebSocket, nada persistido). Voz, vídeo de tela e mensagens de controle
(votação, playback) trafegam por WebRTC direto entre navegadores (a tela
pode passar pelo SFU da Cloudflare, nunca pelo backend). A antiga exceção
do perfil "Forte" (round-trip do áudio do microfone por DeepFilterNet3 no
backend, 2026-10-14) foi **removida por inteiro em 2026-10-29**: a
supressão de ruído roda só no navegador (ver
[Microfone, gate de voz e anel de fala](#microfone-gate-de-voz-e-anel-de-fala-v4-2026-10-30)).
Qualquer proposta de mover mídia para o backend exige uma decisão explícita,
documentada em `CLAUDE.md`.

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
| `app/ui/` | Primitivos Tailwind compartilhados (`Button`, `IconButton`, `Avatar`, `Badge`, `Dialog`, `TextInput`/`TextArea`/`Select`/`FormError`, `Toast` + `useNotice` — o aviso único do app). |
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
POST   /api/servers              → 201 | 400 (body: name + description/iconUrl/bannerUrl/accentColor opcionais, gravados na mesma transação — ServerProfileRules, a mesma validação do PATCH)
GET    /api/servers/{id}/members → 200 { members (com roleIds), roles } | 401 | 404 (lista quem já está no servidor)
GET    /api/servers/{id}/roles   → 200 { roles } | 404 (membro ou admin)
POST   /api/servers/{id}/roles   → 201 { role } | 400 | 403 | 404  (dono ou admin; ver "Cargos de servidor")
PUT    /api/servers/{id}/roles/order → 200 { roles } | 400 | 403 | 409 (body { roleIds } do mais alto ao mais baixo)
PATCH  /api/servers/{id}/roles/{roleId} → 200 { role } | 400 | 403 | 404
DELETE /api/servers/{id}/roles/{roleId} → 204 | 403 | 404
PUT    /api/servers/{id}/members/{userId}/roles/{roleId} → 204 | 403 | 404 (atribuir, idempotente)
DELETE /api/servers/{id}/members/{userId}/roles/{roleId} → 204 | 403 | 404 (tirar, idempotente)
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
`server_draining` (aviso de graceful shutdown, ver abaixo), `pong { id }` (eco do
`ping { id }` do cliente — RTT ao servidor, ver "Diagnóstico de rede e prioridade da voz").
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

## Cargos de servidor (tags de membro, 2026-10-30)

Estrutura dos cargos do Discord, implementação própria. Tabelas acrescentadas ao
fim de `Database.InitializeAsync`: `server_roles` (`id`, `server_id` → cascade,
`name` varchar(32), `color` `#rrggbb` ou nulo, `position` int — maior = mais
alto, `hoist` bool, `created_at`) e `server_member_roles` (`server_id`,
`user_id`, `role_id` → cascade; PK `(role_id, user_id)`; FK composta para
`server_members`, então sair/ser removido do servidor apaga as atribuições).

- **Regras puras** em `backend/ServerRoles.cs` (`ServerRoleRules`, testadas em
  `tests/backend/ServerRoleRulesTests.cs`): nome 1–32 sem caractere de
  controle, cor hex de 6 ou vazia (= sem cor), até 50 cargos por servidor, a
  nova ordem precisa conter exatamente os cargos existentes, posições `n…1`.
- **Autorização**: ler = membro (ou admin); gerenciar e atribuir = dono do
  servidor ou `role === "admin"` (`CanManage`, mesmo critério do PATCH do
  perfil do servidor), 403 com mensagem em pt-BR. SQL em `Database.Roles.cs`.
- Cargo novo entra **embaixo** de todos (posição mínima − 1); o PUT de ordem
  renumera tudo numa transação e devolve 409 se a lista ficou velha.
- **Contrato**: `GET .../members` passa a devolver `{ members, roles }`, com
  `roleIds` (do mais alto ao mais baixo) em cada membro — o mesmo GET que já
  alimentava a coluna e os avatares do chat.
- **Tempo real**: toda mudança empurra `roles_changed { serverId }` pelo hub
  de workspace para os membros do servidor; o cliente refaz o GET de membros do
  servidor aberto mesmo com a coluna fechada (`refreshMembers(true)`), porque a
  cor do cargo também pinta o nome do autor no chat.
- **Cliente**: lógica pura em `app/workspace-client/server-roles.ts`
  (`groupMembersForList`, `memberRoleColor`, reordenação — testada em
  `tests/server-roles.test.mjs`); lista em `member-list.tsx`, pílulas e busca
  no cartão de perfil em `member-roles.tsx`, gestão em
  `server-roles-settings.tsx` (seção "Cargos" das configurações do servidor).
  A cor do nome é a do cargo mais alto **que tem cor**; o `authorDirectory`
  do chat ganha `roleColor` (a conversa privada recebe o diretório sem ela).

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

## Abrir uma transmissão ("Ao vivo" → "Assistir", 2026-10-29)

`app/room-client/live-watch.ts` (puro, testado em `tests/live-watch.test.mjs`)
é a máquina do pedido: `idle → connecting (tentativa 1) → connecting
(tentativa 2) → failed`, 12 s por tentativa. O player abre **na hora** em
"Conectando…" (o painel conta `liveWatchActive` em `broadcastActive`) e
abre a fonte assim que ela existir (`fulfillPendingLiveWatch`, chamado no
pedido, em `upsertRemoteBroadcast` e no `sync_start`). Na segunda tentativa
pede a tela de novo por P2P a quem anunciou (`request_mesh_fallback`, o
mesmo fallback do SFU); no erro mostra "Tentar de novo"/"Fechar". Mídia que
chega depois do erro ainda abre.

Causas do "às vezes demora/às vezes não abre", corrigidas:

1. `closeVoiceMesh` apagava o pedido pendente. O workspace só pedia depois de
   `enterVoice` resolver; se o React aplicasse a troca de
   `activeVoiceChannelId` depois disso, o desmonte da malha antiga (efeito
   com `[activeVoiceChannelId]`) zerava o pedido — o player nunca abria. Hoje
   o pedido só morre em `leaveVoice`, ao fechar o painel, ao escolher outra
   fonte ou pelo próprio tempo.
2. O pedido expirava em 15 s em silêncio (sem erro, sem nova tentativa).
3. O pedido saía só depois de microfone + registro + sinalização; agora sai
   antes de `enterVoice` (o workspace cancela com `cancelLiveWatch` se não
   der para entrar na voz) e a sessão do SFU já é aberta enquanto a malha
   negocia (`prewarmLiveWatchSfu`), em vez de só depois do anúncio pelo
   DataChannel.
4. `streamVideoRef.play()` rejeitado logo depois de trocar o `srcObject`
   ficava em preto: `playStreamVideo` tenta de novo no `loadeddata`.

## Grade da chamada: Grade e Foco (2026-10-30)

Comportamento da grade do Fluxer (AGPL-3.0) **reimplementado** no Concord —
nenhum código ou CSS copiado. Lógica pura em
`app/room-client/call-grid-layout.ts` (testada em
`tests/call-grid-layout.test.mjs`), desenho em `room-client/call-grid.tsx`,
coordenação em `room-client.tsx`. Nenhuma mídia nova: os quadradinhos só
reaproveitam os `MediaStream` que já chegam pela malha/SFU.

- **Modos.** Grade (padrão, `callGridActive`) e Foco. O Foco tem dois
  destaques: fonte com player (`selectedBroadcastId`: tela, webcam, sessão
  — o player, controles, tela cheia, PiP, depuração e "travou" de sempre) e
  destaque sem player (`pinnedTileId`: participante sem webcam, ou tela não
  assistida entrando como capa). `selectCallTile` decide: clicar num
  quadradinho fixa; clicar de novo no destaque (o próprio quadradinho, ou
  a fonte no player, exceto no toque) solta e volta à grade; Enter/Espaço
  valem porque o quadradinho inteiro é um `<button>`. A capa "Assistir
  transmissão" começa a assistir (`requestLiveWatch`) e já fica no Foco.
  `setCallGrid` sempre zera `pinnedTileId`; o destaque sem player é
  derivado (`pinnedTile`), então se a pessoa sai ou a tela termina ele some e
  a grade volta sozinha. Fonte com player que termina cai em
  `selectFallbackSource` → grade (quando a visão da chamada estava aberta).
- **Foco sem nada fixado** (botão "Modo foco" no cabeçalho e o "+K"):
  `pickDefaultFocusTile` — primeira tela; senão quem falou por último
  (`lastSpeakerRef` do `useCallSpeakerRanks`); senão o primeiro
  participante. Tela não assistida entra só como capa: nada é assinado no SFU
  até o clique em Assistir.
- **Ordem** (`arrangeCallTiles`): sessão/telas/webcams sem dono primeiro,
  depois participantes, estável. Configurações → Voz e vídeo → "Grade da
  chamada": "Priorizar quem está falando" (desligado,
  `concord-call-prioritize-speakers`) e "Mostrar participantes sem vídeo"
  (ligado, `concord-call-show-non-video`), passados ao `RoomClient` como
  `prioritizeSpeakers`/`showNonVideoParticipants`. Prioridade:
  3 transmitindo tela, 2 falando, 1 falou há menos de 4,5 s, 0 o resto
  (`speakerPriority`); quem tem prioridade > 0 sobe na ordem em que foi
  promovido (`rankSpeakers`, número estável até voltar a 0 — não fica
  pulando). As telas mantêm a ordem normal. O hook lê a fala de
  `callParticipants` (já sem quem está mudo); desligado não faz setState,
  ligado só re-renderiza quando a ordem muda ou alguém sai da janela de 4,5 s
  (`nextSpeakerExpiry`).
- **Tamanho** (`fitCallGrid`, ResizeObserver): 16:9, espaço pela quantidade
  (≥40 → 4, ≥24 → 6, ≥12 → 8, ≥6 → 10, senão 12), margem lateral 12/8/6
  (≤759, ≤419) e vertical 14/10/8 (≤519, ≤359); testa 1..N colunas e fica
  com a maior área (`bestGridLayout`). Quadradinho nunca abaixo de 220 de
  largura: tenta N−1, N−2… vagas; com transbordo a última vaga vira "+K"
  (`visibleCount = slots − 1`), que abre o Foco com a fileira mostrando
  todos. Área minúscula: no mínimo duas vagas do tamanho que der.
- **Fileira de membros** (`CallMembersRow`): todos menos o destaque, na
  mesma ordem, rolando na horizontal. Altura padrão clamp(86, 13% do palco,
  112); divisor `role="separator"` (arrastar com pointer capture, setas 16,
  Shift 64, Home/End) entre 64 e 40% do palco; altura e "Esconder/Mostrar
  membros" lembrados (`concord-call-members-row-height`,
  `concord-call-members-row-hidden`, sempre com try/catch).
- **Fora de escopo**: participante com webcam fixado continua indo
  para o player (como antes), e o vídeo da webcam continua `cover` nos
  quadradinhos.

## Saída de áudio escolhida (`app/audio-output.ts`, 2026-10-29)

O workspace guarda a saída (`localStorage["concord-output-device"]`, "" =
padrão) e publica com `setOutputDeviceId`; cada dono de som aplica
`setSinkId`: os `<audio>` da malha (ao criar e ao trocar), o áudio da
transmissão, os `<video>` do player, o retorno do teste do microfone, o
soundboard e os sons da interface (`routedOutput`: `AudioContext.setSinkId`
no Chrome 110+, senão `MediaStreamDestination` → `<audio>` com
`setSinkId`). Módulo e não estado React porque quem aplica são elementos e
contextos criados fora do React (mesmo desenho do contexto de
`ui-sounds.ts`, que recebe a rota por `configureUiSoundsOutput`). Sem
`HTMLMediaElement.setSinkId` o seletor some e aparece "Seu navegador não
permite escolher a saída de áudio". `devicechange` atualiza a lista; saída
que sumiu volta à padrão com aviso. O player do YouTube (iframe de outra
origem) não deixa escolher a saída.

## Depuração da transmissão (só administradores, 2026-10-29)

`room-client/stream-stats.ts` (puro, `tests/stream-stats.test.mjs`) lê o
`getStats()` da faixa de vídeo ampliada — `outbound-rtp` para quem
transmite (taxa, fps, resolução da maior camada, codec,
`qualityLimitationReason`, RTT do `remote-inbound-rtp`) e `inbound-rtp`
para quem assiste (taxa, fps, resolução, codec, perdas, jitter, quadros
descartados, congelamentos) — e calcula taxa/fps entre duas leituras.
`getStreamTrackStats` acha a faixa na sessão do SFU
(`CloudflareSfuSession.getTrackStats`) ou num par da malha. O botão e o
painel só existem com `user.role === "admin"` (papel do objeto de usuário
que veio do servidor); nada é enviado a lugar nenhum.

## Saúde da transmissão com jogo pesado (2026-10-30)

Medição (Edge 156, SFU, CS2, i5-7400 de 4 núcleos, GTX 1650, NVENC): CPU em
100%, encoder folgado (9–16 ms por quadro, `qualityLimitationReason =
none`), mas a **captura** entregava 1–35 quadros/s com 60 pedidos (1–14 em
tela cheia exclusiva com resolução diferente da área de trabalho). O WebRTC
não aponta isso — o encoder não é o limite. Tudo no cliente, sem servidor.

`room-client/stream-health.ts` (puro, `tests/stream-health.test.mjs`):

- **Leituras**: `tuneScreenSenders` (a cada `SCREEN_TUNE_INTERVAL_MS`) lê o
  `getStats()` do sender de vídeo da tela — o do SFU ou, na malha, o
  primeiro par (a captura é a mesma para todos; o mesmo relatório dá o
  `fractionLost` daquele par) — e guarda ~4 s de leituras
  (`pushScreenSample`). `readVideoStats` passou a expor `sourceFrames`
  (`media-source.frames`), `totalEncodeTime` e `targetBitrate`.
- **Adaptação da captura** (`stepCaptureAdaptation`): pedido acima de 30 fps
  e captura (Δ`media-source.frames`/Δt na janela) abaixo de 60% do pedido
  por 5 s seguidos → `applyConstraints` na faixa com as restrições atuais e
  `frameRate` 30, `screenTargetFpsRef = 30` (o `maxFramerate` muda e o
  reajuste chama `setParameters` uma vez, porque a chave muda) e aviso. Uma
  vez só; **não sobe sozinho** (transmitir de novo volta a 60). Fora da
  captura de jogo do Concord Desktop (`desktopGameCaptureActiveRef`).
- **Gargalo** (`diagnoseScreenBottleneck`, nessa ordem): *captura* — a
  fonte entrega menos de 60% do pedido (só julgada quando se espera
  movimento: perfil Jogo, captura do Desktop ou mais de 30 fps; tela parada
  em Nitidez/30 não gera quadro e não é gargalo); *codificação* —
  (Δ`totalEncodeTime`/Δ`framesEncoded`) × fps pedido ≥ 1; *rede* —
  `targetBitrate` < 85% do `maxBitrate` pedido, envio > 65% do alvo e menos
  de 3 leituras com `qualityLimitationReason = cpu`. Critério inspirado no
  Fluxer (AGPL-3.0, nenhum código copiado).
- **Aviso** (`stepBottleneckNotice`): o diagnóstico só muda depois de 4 s
  igual; o toast (`warning`, título + o que fazer) sai quando muda para um
  gargalo não avisado no último minuto. O gargalo estável fica em estado
  React (`screenBottleneck`, muda raramente): bolinha âmbar no botão da
  transmissão da barra da chamada (frase no título), "gargalo: …" no rodapé
  do player na própria tela e linha "Gargalo" no painel de depuração.
- **Quem assiste** (`room-client/stream-stall.tsx`): `requestVideoFrameCallback`
  no vídeo da tela remota (tile da grade e tela em foco); sem quadro novo
  por mais de 700 ms → carregando por cima da imagem; mais de 4 s → "A
  transmissão travou — aguardando imagem de {nome}". Some no quadro
  seguinte. Só mede com a transmissão sendo assistida, aba visível e vídeo
  tocando; o estado fica no próprio indicador (a sala não re-renderiza).
  Giro só com `motion-safe`; com movimento reduzido aparece "Carregando…".
  Superfície de vídeo: escura nos dois temas, como o palco.
- **Custo do Concord na chamada**: o nível cru do medidor (a cada 80 ms)
  era `useState` e re-renderizava o `RoomClient` inteiro ~12×/s sem ninguém
  desenhá-lo — virou ref (`micLevelRef`). A função anônima `port.onmessage`
  do profiler é o handler do gate em `voice-chain.ts` (relatórios ~15/s
  que só gravam um ref); agora o gate nasce com `reportLevels: false` e
  `readVoiceGateLevel` liga os relatórios enquanto o medidor da
  sensibilidade lê (1 s sem leitura desliga). O workspace só chama
  `setVoiceMuted` quando o mudo muda. Os analisadores de fala (50 ms) já só
  avisavam nas transições — nada mudou neles nem na lógica de áudio.

Limites assumidos: a captura "baixa" numa cena parada de jogo (menu
estático) por 5 s também baixa para 30; o diagnóstico de rede na malha olha
só o primeiro par; a faixa pausada pela votação manda quadro preto devagar e
o tile da grade de quem assiste pode mostrar "carregando" durante a pausa.

## Diagnóstico de rede e prioridade da voz (2026-10-31)

Origem: numa chamada real o popover mostrou 469 ms de ping "para geral" e
ninguém sabia de onde vinha — o número era a média do RTT da malha de voz,
sem detalhe por pessoa e sem separar voz, SFU e servidor. Hipóteses: a
transmissão de tela enchendo o upload de quem transmitia (bufferbloat), CPU a
100% ou relay TURN. Tudo no cliente; o backend ganhou só um eco.

**Medidas** (`room-client/network-diagnostics.ts`, puro,
`tests/network-diagnostics.test.mjs`):

- **Por pessoa** (`getConnectionStats` → `perPeer`): RTT do par de candidatos
  selecionado (`transport.selectedCandidatePairId`, senão o nominado;
  `currentRoundTripTime`), perda da voz que chega dela **no intervalo** desde a
  leitura anterior (`audioCountersDelta` — a acumulada escondia o agora; o
  agregado do topo passou a usar o mesmo intervalo), jitter e rota
  (`classifyRoute`: relay > srflx/prflx > host → "Via relay (TURN)" / "Via
  NAT" / "Direta"). O popover ordena pior primeiro (`sortPeersByQuality`, a
  mesma régua 250/500 ms e 3/10 % do ícone, `linkQuality`) e
  `pingSpreadMessage` diz se o ping alto é com uma pessoa só ("provavelmente é
  do lado dessa pessoa") ou com todo mundo ("provavelmente é a sua conexão").
- **Voz (P2P) / Transmissão (SFU) / Servidor**: média e pior da malha; RTT do
  `RTCPeerConnection` do SFU (`CloudflareSfuSession.getConnectionReport`, só
  quando a sessão publica ou assina algo — `activity`); e RTT da sinalização:
  o cliente manda `{ type: "ping", id }` pelo WebSocket da chamada e o
  `VoiceSignalingRegistry` responde `{ type: "pong", id }` **antes** do
  `RenewSessionAsync` (o Redis não entra na medida; nada é repassado nem
  persistido; id de 1–64 caracteres, mensagem ≤ 160). No cliente o `pong` é
  tratado em `onMessage`, antes da fila serializada (uma oferta em
  processamento não infla o ping). Um ping por leitura do popover (5 s
  fechado, 2 s aberto), timeout de 1,5 s.
- **Sua transmissão**: envio (Δbytes da janela de saúde da tela), limitação
  do encoder (`qualityLimitationReason` traduzido), upload estimado, teto
  automático e o aviso "Sua transmissão pode estar saturando seu upload"
  (`uploadSaturationSuspected`: o controle abaixo está vendo o ping subir ou
  já baixou o teto).

**Testar conexão** (`runConnectionTest`, um de cada vez, ~10 s): mediana de 5
pings ao servidor; pior rota da malha; e o upload **por WebRTC, nunca pelo
backend** — uma sessão SFU descartável publica um vídeo de ruído 640×360 a 30
fps (o encoder não comprime ruído) com teto de 20 Mbps, ninguém assina, e por
7 s o cliente lê o par de candidatos a cada 500 ms (`summarizeUploadTest`):
upload = mediana do último terço de `availableOutgoingBitrate` (estimativa do
GoogCC; "pelo menos" se ainda subia ou encostou no teto do teste), ping ao SFU =
o menor, ping com upload cheio = mediana do último terço (e o mesmo para o
servidor, pingado no meio do envio) — a diferença é o bufferbloat. Depois,
`unpublish` (até 2 s) e `close`. Transmitindo pelo SFU, não envia nada a
mais: lê a própria publicação (upload vira "pelo menos", porque a estimativa
fica limitada a ~1,5× o que está indo); transmitindo pela malha, não mede o
upload. `connectionTestAdvice` vira a recomendação: `recommendScreenQuality`
(75 % do upload para a tela; 1080p60 ≥ 9 Mbps utilizáveis, 1080p30 ≥ 4,5,
720p30 ≥ 2,5, 480p30 ≥ 1,2), aviso de relay, de ping que sobe com o upload
cheio (≥ 100 ms instável, ≥ 250 ms ruim) e de servidor longe (> 250 ms — só
atrasa entrar/sair, a voz vai direto). Custo: a sessão de teste é criada pelo
mesmo `POST /api/calls/{roomId}/sfu/sessions` (rate limit "sfu"); sem
assinante, não há tráfego de saída do Cloudflare. Durante os 7 s o upload de
quem testa fica cheio de propósito (o texto do botão avisa).

**Prioridade da voz** (`room-client/voice-priority.ts`, puro,
`tests/voice-priority.test.mjs`), dentro do `tuneScreenSenders` com uma
leitura por segundo (`stepScreenPriority`):

- `stepVoicePriority`: sinais = o **menor** RTT entre os pares conectados da
  malha (só sobe junto quando o gargalo é a ponta em comum: o meu upload), o
  RTT do `remote-inbound-rtp` do envio ao SFU e o `fractionLost` dele. Linha
  de base = menor RTT dos últimos 3 min (mínimo deslizante). Congestionado =
  RTT > base + 150 ms ou perda > 5 % **por 4 s seguidos** → teto ×0,7 (piso
  1,5 Mbps, nunca acima do pedido), com pelo menos 5 s entre mudanças e outros
  4 s de congestionamento antes do degrau seguinte. Calmo = < base + 60 ms e
  perda < 2 % por 10 s → ×1,1 a cada 10 s até soltar. Entre os dois, o teto
  fica onde está (histerese).
- `stepUploadCeiling` (só SFU): o GoogCC não sobe a estimativa muito acima do
  que está sendo confirmado, então ela só vale como teto quando o envio encosta
  nela (≥ 80 %) ou o encoder diz `bandwidth` → teto = 75 % da estimativa (piso
  1,5 Mbps), 10 % abaixo do atual e ≥ 5 s depois da última mudança; com folga
  clara (envio < 80 % da estimativa), sobe ×1,1 a cada 10 s até soltar. Teto
  abaixo de 60 % do pedido → aviso único por transmissão
  (`lowUploadNotice`: "A internet está aguentando cerca de X de envio agora.
  Transmita em {qualidade que cabe}…").
- `effectiveScreenKbps`: o menor dos dois vence, em degraus de 50 kbps, e
  entra só em `outgoing.maxBitrate` em `applyScreenEncoding` — **nunca**
  resolução nem fps. Como o `screenEncodingKey` já deduplica, um teto parado não
  gera `setParameters`; ele só muda nos degraus (≥ 5 s), respeitando o que o
  4dc4c32 aprendeu (reconfiguração frequente congelava a imagem). Na malha só a
  prioridade da voz vale (o upload de cada par é estimado por conexões
  separadas); o piso é por fluxo.
- O teto em vigor e o motivo ficam em estado React (`screenCeiling`, muda no
  máximo a cada 5 s): linha "Teto auto" no painel de depuração e "Teto
  automático" no popover. Tudo reinicia a cada `startScreenTuning`.

Limites assumidos: a linha de base sobe depois de 3 min de congestionamento
contínuo (o teto já está no piso a essa altura); com uma pessoa só na malha,
o "menor RTT" é o dela, então o lado ruim dela também baixa a tela (o que
alivia o download dela); fechar o popover no meio do teste descarta só o
resultado na tela (a sessão de teste termina e fecha sozinha).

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

## Microfone, gate de voz e anel de fala (v4, 2026-10-30)

Motivo: voz "cortando/picotando" e anel de fala que não batia com o que se
ouvia. O comportamento do microfone e do anel foi reimplementado a partir da
especificação do Fluxer (AGPL-3.0 — **nenhum código copiado**, só constantes
e comportamento). Tudo continua no navegador: **nenhum áudio vai ao backend**.
As seções seguintes ("Timbre e bitrate", "Supressão de ruído no cliente",
"Forte") descrevem a cadeia v3 e ficam como histórico das medições; o que
vale hoje está aqui.

### Preferências (`app/voice-settings.ts`, `VOICE_SETTINGS_VERSION = 4`)

| Campo | Padrão | Notas |
|---|---|---|
| `processingMode` | `"voice"` | Voz: eco sempre ligado, AGC = `autoGainControl`, `contentHint = "speech"`. Estúdio: eco, AGC, supressor do navegador, worklet e gate desligados, `contentHint = "music"`. Personalizado: o usuário escolhe eco e AGC. |
| `suppressor` | `"gtcrn"` (desde a v5, 2026-10-31; a v4 com RNNoise migra para GTCRN) | `off`, `browser` (Padrão do navegador), `gate` (portão do pacote: abre −41,6 dB, fecha −47,6 dB, hold 180 ms), `speex`, `rnnoise` (processador nosso, limite de 50 dB, sem gate interno), `gtcrn` (16 kHz por dentro). A UI só mostra os suportados (`supportedSuppressors`: worklet exige AudioWorklet, GTCRN exige WASM SIMD, RNNoise exige 48 kHz). |
| `echoCancellation`/`autoGainControl` | `true`/`true` | Preservados na migração. |
| `autoSensitivity`/`sensitivity` | `true`/`50` | Sensibilidade automática do gate ou o controle 0–100. |

`micProcessing(settings, nativeFallback)` decide as restrições do
`getUserMedia` e a cadeia. **Um supressor por vez**: `noiseSuppression` nativo
só com o "Padrão do navegador" (ou quando o worklet escolhido falhou).
Migração v3 → v4 (`normalizeVoiceSettings`): "Desligado" → `off`;
"Moderado"/"Forte" → `rnnoise`; eco/AGC preservados (eco desligado → modo
Personalizado, porque o modo Voz força eco ligado). O volume de entrada
continua em `localStorage["concord-mic-gain"]` (0–2 = 0–200%), sem renomear.

### Cadeia (`buildVoiceChain`, `app/room-client/voice-chain.ts`)

- Voz/Personalizado: `source → supressor (slot) → gate de atividade de voz →
  volume de entrada → soft clip (WaveShaper)`.
- Estúdio: `source → volume de entrada → soft clip`.
- **Sem compressor, sem nivelador, sem passa-altas**: o compressor + makeup e
  o nivelador eram suspeitos do "bombeamento" e dos cortes.
- Volume de entrada: `setTargetAtTime(valor, agora, 0.01)`.
- **Troca de supressor ao vivo**: cada supressor vive num slot com um
  `GainNode` de crossfade; trocar monta o slot novo ao lado e cruza os dois
  linearmente em 20 ms (`SUPPRESSOR_CROSSFADE_MS`), manda `reset` ao gate e
  solta o antigo. Sem `getUserMedia` novo, sem `replaceTrack`, sem
  renegociar. `applyVoiceSettings` (`room-client.tsx`) usa esse caminho
  quando `sameCaptureProcessing` (mesmo modo/eco/AGC/dispositivo);
  senão reabre o microfone (`enableMic`, `replaceTrack` nos remetentes).
- **Falha de worklet** (montar, `onprocessorerror` ou `{ error }` do RNNoise):
  a cadeia cruza para o slot "Padrão do navegador", `room-client` liga
  `noiseSuppression` no track cru com `applyConstraints` e o supressor entra
  em `brokenNeuralSuppressorsRef` (não é tentado de novo na aba). Sem
  AudioWorklet nenhum (o gate não monta), a chamada segue com o track cru e o
  filtro do navegador, com aviso.
- Worklets e WASM do `@sapphi-red/web-noise-suppressor` (0.4.1, MIT) vêm da
  **própria origem** por `?url` do Vite (`loadSuppressorWasm`,
  `loadPackageWorklet`); os nomes dos processadores do pacote
  (`PACKAGE_WORKLET_NAMES`) são conferidos contra o `dist` em
  `tests/noise-suppression-ui.test.mjs`. CSP: nada novo
  (`script-src 'self' 'wasm-unsafe-eval' blob:`).

### Gate de atividade de voz (`app/room-client/voice-gate-worklet.ts`)

AudioWorklet próprio, blocos de 128 amostras: energia do bloco (média de x²);
`rms` = raiz da média das 4 últimas energias; piso de ruído = percentil 10 ×
1,5 de um histograma de 240 bins de 0,5 dB (−120 a 0 dB) numa janela móvel
de 2 s, limitado a [mínimo/3, máximo]; limiar automático = clamp(piso × 3,
0,000003, 0,04) ou o manual. Semente de 0,3 s aberta (e depois de `reset`).
Abre quando a raiz da energia do bloco atual passa do limiar; conta silêncio
só com `rms < 0,7 × limiar` e fecha com 180 ms; entre 0,7× e 1× o contador
zera. Lookahead de 10 ms; ataque linear de 5 ms; release exponencial de 20 ms
até mudo. Amostra não finita vira 0 e é avisada. Relata `{ rms, floorRms,
thresholdRms }` ~15×/s (medidor da sensibilidade nas configurações, via
`RoomClientHandle.getVoiceGateLevel`) — na chamada, só enquanto o medidor lê (`{ type: "report", enabled }`; ver "Saúde da transmissão"). As funções puras do piso
(`histogramBin`, `noiseFloorFromHistogram`, `autoGateThreshold`) são
embutidas na string do worklet pelo `toString()` — a mesma função testada; o
processador inteiro é executado em `tests/voice-gate-worklet.test.mjs`.

Sensibilidade manual (`app/voice-activity.ts`): controle `v` → limiar do gate
= `0,0003 × (0,008/0,0003)^(v/50)` até 50 e linear de 0,008 a 0,04 acima.

### Anel de quem está falando (dentro da chamada)

Calculado **em cada cliente, a partir do áudio** — não pelo nível que o
remetente manda:

- local: `AnalyserNode` no track que **sai** (saída da cadeia, depois do
  gate, antes do mudo): o anel acende exatamente quando a voz está sendo
  transmitida;
- remoto: `AnalyserNode` no track de voz recebido de cada sessão
  (`attachSpeakingProbe` em `attachRemoteTrack`).

`fftSize` 512, suavização 0,2, leitura a cada 50 ms (`setInterval`, com o
tempo real decorrido para a histerese não andar errado em aba de fundo), RMS
no domínio do tempo (contexto suspenso = 0). Limiar do anel = o mesmo
controle de sensibilidade (automático = posição 50): linear 0,002 → 0,006
até 50 e 0,006 → 0,035 acima. Histerese: acende com 30 ms seguidos acima e
apaga com 220 ms abaixo. Mutado/ensurdecido nunca acende. O `RoomClient`
avisa o workspace só nas transições (`onSpeakingChange`), que guarda
`speakingUserIds` e desenha o anel na grade da chamada e na lista de voz da
sidebar (anel de 3 px na cor de "disponível", `brand-500`/`brand-400`, com
`data-speaking` e transição de 0,2 s). **Fora** da minha chamada a sidebar
continua usando o `level` da presença (> 8): o nível que mando agora segue o
detector local (`≥ 9` falando, `≤ 8` calado), então quem está fora vê o
mesmo anel.

### Reforço de quem fala baixo (lado de quem ouve)

Por pessoa remota, com o mesmo RMS do anel (`stepPlaybackBoost`): só durante
fala (falando, rms ≥ 0,0025 e ≥ limiar do anel) o alvo é clamp(0,09/rms, 1,
3), aproximado com coeficiente 0,08 subindo e 0,35 descendo, aplicado só com
mudança relativa > 3%; depois de 3 s de silêncio solta com fator 0,99 por
leitura até encaixar em 1. Multiplica o volume por pessoa e o geral.

**Decisão (limitação assumida)**: a voz recebida continua tocando num
`<audio>` (não pelo Web Audio). No Chrome, o cancelamento de eco só usa como
referência o áudio WebRTC tocado por elemento de mídia; tocar a voz por um
`AudioContext` (que é o que deixaria o ganho passar de 100%) faria quem usa
caixa de som ouvir eco. Como `HTMLMediaElement.volume` vai só até 1, o
reforço só aparece quando o volume geral × o da pessoa está abaixo de 100%.
Ligar o reforço acima de 100% exige mover a reprodução para o Web Audio e
aceitar (ou contornar com loopback de `RTCPeerConnection`) o risco de eco —
decisão em aberto.

### Transporte do Opus

- **RED** (`audio/red`, RFC 2198) antes do Opus no transceiver do microfone
  (`preferOpusAudioCodec` → `orderVoiceCodecs`) quando o navegador oferece
  (Chrome/Edge): cada pacote leva o quadro anterior de carona, então uma
  perda isolada não vira buraco na voz. Só é usado se os dois lados
  negociarem (é a primeira opção do SDP de ambos na malha); navegador sem RED
  fica no Opus puro. Custo: ~o dobro de banda de áudio por par.
- `tuneOpusSdp` mexe só nas linhas `fmtp` do Opus (a do RED, `111/111`, fica
  intacta); DTX continua desligado; 96 kbps de teto, alvo de 64 kbps, mono.
- `tuneMicEncoding`: `priority`/`networkPriority` `"high"` no remetente do
  microfone.

## Timbre e bitrate da voz (cadeia v3, histórico — ver "Microfone, gate de voz e anel de fala")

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

## Supressão de ruído no cliente (2026-10-28, cadeia v3 — histórico)

Decisão: para chamada navegador↔navegador (malha P2P), a supressão roda **no
cliente, num AudioWorklet, sobre o áudio cru e antes do encoder Opus** — nunca
num Encoded Transform e nunca num round-trip pelo servidor (referência:
Fora Soft, artigo sobre supressão de ruído em tempo real). Supressão no
servidor é para SIP/agente de IA, onde o servidor já recebe o áudio de
qualquer jeito.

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
| Forte (`strong`) | RNNoise | 50 dB (era 40 até 2026-10-29) | piso pela sensibilidade guardada: −15/−20/−30 dB (`aggressive` por padrão) | desligado |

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

- **Limite de atenuação** (mistura do seco alinhado): saída =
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

### Forte: o melhor RNNoise (2026-10-29)

Com o DeepFilterNet removido, o "Forte" é só RNNoise, e a bancada ganhou
`--tune` (mescla JSON nos objetos exportados de `voice-settings.ts` sem editar
o código) e `--summary` (cortes por nível de fala e redução média por ruído).
Medido no "Forte agressivo" (12 cenários, Edge 156), contra a cadeia anterior
(limite de 40 dB): cortes na fala normal (−12/−24) / total, redução relativa
à fala (média dos 3 níveis) e LSD.

| Variante | Cortes −12/−24 · total | Ventilador | Teclado | Limpo | LSD |
|---|---|---|---|---|---|
| Antes (limite 40 dB) | 4 · 17 (1020 ms) | 25,9 dB | 8,0 dB | 28,9 dB | 6,92 |
| **Adotado: limite 50 dB** | **4 · 17 (1020 ms)** | **28,2 dB** | **8,0 dB** | **29,3 dB** | **7,13** |
| 2 RNNoise em série (+10 ms) | 8 · 17 (1220 ms) | 28,8 dB | 8,4 dB | 32,7 dB | 7,40 |
| Cauda do hold a −10 dB | 38 cortes no total | 30,8 dB | 15,2 dB | 38,9 dB | 7,16 |
| Cauda −6 dB depois de 150 ms | 7 · 21 | 27,0 dB | 10,8 dB | 30,9 dB | 7,02 |
| Hold 250 ms | 7 · 21 | 26,3 dB | 9,6 dB | 29,5 dB | 6,97 |
| Release 100 / 60 ms | 7 · 21 | 26,1 / 26,3 dB | 8,8 / 9,3 dB | 29,1 / 29,3 dB | 6,96 / 7,00 |
| Piso do gate −40 / −45 dB | 4 · 17 | 26,0 dB | 8,1 dB | 29,0 dB | 7,22 / 7,36 |
| Limite menor só na fala (18/24/30 dB) | 4 · 17 | 16–22 dB | 8,0 dB | 23–28 dB | ~7,0 |
| VAD: fecha em 0,1 / abre em 0,4 | 4 · 17 / 7 · 21 | 25,2 / 26,1 dB | 7,6 / 8,8 dB | 28,9 / 29,1 dB | 6,90 / 6,96 |

Só o limite de 50 dB melhorou sem custo em cortes (o "Padrão" não mudou:
13 cortes, ventilador 14,9 dB, teclado 5,8 dB, exatamente como antes). O que
sobra de ruído no "Forte" vem quase todo da janela de hold (300 ms depois da
última sílaba), onde o gate fica aberto de propósito; encurtar ou atenuar
essa janela tira mais teclado, mas corta fala normal — trade-off que a
bancada não sustenta. Nada disso muda a CPU (um RNNoise por microfone, como
antes).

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
2. Round-trip do Forte no servidor (já removido): sem pré-enchimento do
   jitter buffer, qualquer jitter de rede acima de 20 ms virava underrun, e
   o áudio voltava cru quando o VAD do servidor dizia "não é fala".
3. `noiseSuppression` nativo ligado junto do supressor neural no Forte.
4. DTX ligado (ver acima).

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
