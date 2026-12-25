# Mapa de impacto de mudanças

Relações de impacto entre módulos — use antes de mexer numa área para saber
quem mais pode quebrar.

## Cadeias de impacto

```text
Alterar autenticação (cookie/sessão/CurrentUser)
→ toda rota autenticada (quase todos os 55+ endpoints checam CurrentUser)
→ WebSocket de sinalização (ticket só é emitido para sessão válida)
→ convites (aceitar convite exige sessão)
→ amizades (pedir/aceitar exige sessão)
→ mensagens diretas (exigem amizade aceita, que exige sessão)
→ uploads protegidos (POST /api/media/upload exige sessão)
→ AdminPanel (aprovação exige role=admin, que vem de CurrentUser)
```

```text
Alterar o protocolo de sinalização WebSocket (SignalMessage)
→ backend: VoiceSignaling.cs (RunAsync, roteamento offer/answer/ice_candidate)
→ frontend: frontend/app/room-client.tsx (handleSignalMessage)
→ presença "quente" (presence_update/presence_state usam o mesmo socket)
→ toda entrada/saída de sala de voz e chamada privada
```

```text
Alterar o schema de mensagem WireMessage (datachannel)
→ votação de pausa (vote_request/vote/vote_result)
→ anúncio de tela/webcam (media_state, screen_state legado)
→ sessão de player sincronizado (sync_start/sync_state/sync_ready/sync_stop)
→ qualquer cliente com versão antiga do WireMessage passa a ignorar mensagens silenciosamente
```

```text
Alterar CloudflareR2Service (upload de mídia)
→ avatar/banner de perfil (workspace-client.tsx)
→ ícone/banner de servidor (mesma função uploadProfileAsset)
→ anexos de chat (room-client.tsx)
→ figurinhas (user_stickers)
→ media-url.ts (resolução de URL exibível depende do domínio configurado)
```

```text
Alterar friend_requests / regra de amizade
→ criação de conversa direta (POST /api/direct exige amizade accepted)
→ leitura/escrita de mensagens diretas (IsDirectParticipantAsync reverifica)
→ chamada privada (CanAccessCallAsync reverifica)
→ painel de notificações (FriendOverview compartilhado com o modal de amigos)
```

```text
Alterar voice_presence / heartbeats de presença
→ workspace-client.tsx (mescla REST + WS + timer de graça de 12s, agora por
  SESSÃO — ver frontend/app/workspace-client/voice-roster.ts)
→ indicador "quem está em voz" em toda a UI de servidores/salas
→ risco de flicker/fantasma se os três intervalos (80ms/heartbeat 10s/3000ms)
  saírem de sincronia, ou se sessionId parar de chegar no payload
→ VoiceRosterBridge.cs (ordem de entrega ao hub) e Client.Touch()/heartbeat_ack
  em VoiceSignaling.cs (LastSeen local usado por ListPresence)
```

```text
Alterar a máquina de conexão de sinalização de voz (época/fases/single-flight)
→ frontend/app/room-client/voice-signal-connection.ts (VoiceSignalConnection)
→ frontend/app/room-client.tsx (connectSocket/handleSignalMessage, wiring de deps/callbacks)
→ frontend/app/room-client/connection-recovery.ts (decideSessionResumption)
→ tests/voice-signal-connection.test.mjs, tests/connection-recovery.test.mjs,
  tests/realtime-resilience.test.mjs (regex de uso real em room-client.tsx)
→ risco: mudar a ordem "onopen só avança fase, só signal_ready confirma"
  reintroduz a classe de bug corrigida (chamada desconectando sozinha)
```

```text
Alterar presença geral / user_presence_sessions / effective_user_presence
→ workspace-client.tsx (atividade local, heartbeat de 20s e pagehide)
→ PresenceExpiryService.cs (avisa a mudança que vem só do tempo: 90 s sem sinal, 5 min parado)
→ Database.Social.cs + Database.Communities.cs (status efetivo em amigos, perfis e membros)
→ status manual em users.presence_status continua sendo preferência, não prova de conexão
→ preservar agregação por sessão para uma aba inativa não esconder outra ainda ativa
```

```text
Alterar a CSP em frontend/worker/index.ts
→ toda origem externa usada pelo app (backend wss, YouTube, R2/CDN via media-url.ts)
→ quebra em produção sem sintoma em dev local, até rodar npm test
```

## Tabela de impacto

| Alteração desejada | Arquivos provavelmente afetados | Testes necessários | Riscos |
|---|---|---|---|
| Novo endpoint autenticado | `backend/Endpoints/<Área>Endpoints.cs`, `backend/Contracts/Models.cs`, `backend/Data/Database.<Área>.cs` | novo teste de regex/comportamento em `tests/rendered-html.test.mjs` ou suíte dedicada; considerar teste xunit se lógica pura | esquecer `CurrentUser(...)` vaza dado; esquecer `RequireRateLimiting` em rota sensível |
| Nova tabela/coluna | `backend/Data/Database.cs` (ou `Database.<Área>.cs`) — `CREATE TABLE IF NOT EXISTS`/`ALTER TABLE IF NOT EXISTS` **acrescentado ao fim** | nenhum teste de integração existe hoje — validar manualmente contra Postgres local | editar um statement já publicado quebra deploys existentes |
| Novo tipo de mensagem WireMessage | `frontend/app/room-client.tsx` (emissor e `handleWireMessage`) | asserção de regex nova em `tests/rendered-html.test.mjs` | mensagem desconhecida é ignorada silenciosamente nos dois lados — sem erro visível |
| Novo tipo de mensagem de sinalização WS | `backend/Realtime/VoiceSignaling.cs`, `frontend/app/room-client.tsx` (`handleSignalMessage`) | `tests/backend/VoiceSignalingTests.cs` (hoje só cobre `CreateTicket` — expandir) | mesma classe de risco acima, mais grave por afetar conexão da malha inteira |
| Mudar perfil de supressão de ruído / EQ do mic | `frontend/app/voice-settings.ts`, `frontend/app/room-client.tsx` (`createVoiceSuppressor`) | `tests/voice-settings.test.mjs`, regex em `tests/rendered-html.test.mjs` | degradação de qualidade de áudio silenciosa (try/catch amplo) — testar de ouvido |
| Mudar orçamento de bitrate de tela | `frontend/app/screen-quality.ts` | `tests/screen-quality.test.mjs` (vai travar mudanças de constante — intencional) | reduzir teto/piso sem testar monotonicidade pode gerar oscilação de qualidade |
| Mudar CSP / origem externa nova | `frontend/worker/index.ts` | teste de regex específico da diretiva em `tests/rendered-html.test.mjs` (criar se não existir) | quebra silenciosa em produção, não em dev |
| Mudar cookie de sessão / TTL | `backend/Endpoints/EndpointSupport.cs` (`SetSessionCookie`), `backend/Data/Database.cs` | nenhum teste hoje — criar teste de integração | derruba todos os usuários logados se malfeito; cross-domain exige HTTPS nos dois serviços |
| Adicionar variável de ambiente nova | `frontend/.env.example`, `backend/.env.example`, `README.md`, `docker-compose.yml`, `deployment.md` deste índice | nenhum teste automatizado cobre presença de env var | esquecer de documentar quebra deploy de quem não sabe que a variável existe |
| Alterar integração FilmesJr | `backend/Integrations/FilmesJrCatalogService.cs`, endpoints `/api/filmesjr/*` em `backend/Endpoints/MediaEndpoints.cs`, seletor em `frontend/app/room-client.tsx` | `FilmesJrCatalogServiceTests.cs`, `rendered-html.test.mjs`, build frontend | vazar conta/Bearer ao browser; depender de shape não descrito no Swagger; URL de vídeo exigir header e não tocar no `<video>` |
