# Fluxos críticos — passo a passo

Cada fluxo cita os endpoints (ver [api.md](api.md)) e arquivos envolvidos.
Passos marcados "confirmado" vêm de leitura direta do código; sem essa
marca, é o caminho principal tal como descrito pelos endpoints/tabelas
existentes.

## Criação e login de conta `[MODULE:AUTH]`

1. `frontend/app/page.tsx` renderiza o portão único de login, registro e recuperação.
2. Registro → `POST /api/auth/register`. Primeira conta do sistema vira
   `admin`+`approved` e já entra (recebe `{user}`); demais recebem
   `202 {status:"pending"}`.
3. Login → `POST /api/auth/login` → `{user}` + cookie `circulo_session`.
4. `Page()` guarda `user` em estado e monta `<WorkspaceClient>`.

## Recuperação de senha `[MODULE:AUTH]`

1. “Esqueci minha senha” envia o e-mail a `POST /api/auth/forgot-password`;
   a resposta é idêntica para conta existente e inexistente.
2. O backend salva apenas o hash do token por 30 minutos e o Resend envia um
   link para `FRONTEND_URL/#reset-password=...`.
3. `frontend/app/page.tsx` reconhece o fragmento e abre diretamente a criação da nova
   senha. `POST /api/auth/reset-password` consome o token uma vez, troca o hash
   PBKDF2 e encerra todas as sessões antigas.

## Aprovação de usuário `[MODULE:AUTH]`

1. Pendente aparece em `GET /api/admin/pending` (só admin).
2. Admin aprova pelo `AdminPanel` (`POST /api/admin/approve {userId}`) **ou**
   pelo link recebido por e-mail (`GET /api/admin/approve-token?token=...`,
   sem exigir sessão — segurança é o token de 256 bits, uso único).
3. Usuário aprovado consegue logar normalmente a partir daí.

## Criação e entrada em servidor `[MODULE:SERVERS]`

1. `POST /api/servers {Name}` → cria servidor, dono automaticamente vira
   membro.
2. `POST /api/servers/{serverId}/channels {Name,Kind}` cria sala de
   texto ou voz.
3. `frontend/app/workspace-client.tsx` (`load()`) busca `GET /api/servers` ao
   montar e resolve servidor/sala inicial pelo hash da URL ou primeiro
   item.

## Convite para servidor `[MODULE:SERVERS]`

1. Membro chama `POST /api/servers/{serverId}/invites` → token de convite
   (7 dias, **reutilizável até expirar** — sem campo de uso único, ver
   [unresolved.md](unresolved.md)).
2. Link compartilhado carrega `#invite={token}` no hash da URL.
3. `workspace-client.tsx` lê o hash ao montar → `POST
   /api/invites/{token}/accept` → adiciona o usuário a `server_members` →
   limpa o hash.

## Pedido de amizade `[MODULE:FRIENDS]`

1. `GET /api/users/search?q=@username` (rate limit `user-search`) localiza
   a pessoa.
2. `POST /api/friends/requests {userId}` cria linha `pending` em
   `friend_requests`.
3. Destinatário vê o pedido em `GET /api/friends` (`incoming`), aceita ou
   recusa via `POST /api/friends/requests/{id}/accept|reject`.
4. Amizade aceita é pré-requisito para: criar conversa direta, ver
   mensagens diretas, iniciar chamada privada.

## Mensagem privada (DM) `[MODULE:DIRECT]`

1. `POST /api/direct {userId}` (exige amizade aceita) cria/recupera a
   `direct_conversations` entre os dois.
2. `workspace-client.tsx` seleciona a conversa → monta um `Channel`
   sintético (`serverId:"direct"`) → passa para `<RoomClient
   messageScope="direct">`.
3. `room-client.tsx` (confirmado) usa `messageScope` para montar os
   endpoints certos: `GET/POST /api/direct/{conversationId}/messages`,
   reações, digitação e menções — tudo dentro do mesmo componente que
   renderiza o chat de canal.

## Entrada em sala de voz `[MODULE:VOICE]`

1. `workspace-client.tsx` chama `roomRef.current` para preparar o
   microfone (`prepareMicrophone`) e define `activeVoiceChannelId`.
2. `room-client.tsx`: efeito de `activeVoiceChannelId` → `POST
   /api/calls/{roomId}/signal-ticket` → abre `GET
   /ws/calls/{roomId}?ticket=...` → `signal_ready`/`peer_joined` → cria
   `RTCPeerConnection` para cada par existente → malha formada. Detalhe
   completo em [media-and-webrtc.md](media-and-webrtc.md) e
   [realtime.md](realtime.md).
3. Presença de voz: amostras WS do medidor a cada 80ms + heartbeat REST (`POST
   /api/voice/{channelId}/presence`) a cada 1500ms + poll de leitura a
   cada 3000ms em `workspace-client.tsx`.

Fora da chamada, cada página mantém sua própria sessão com `POST
/api/presence/heartbeat` a cada 20s. O backend agrega todas as sessões do
usuário para produzir disponível, ausente após 5 minutos sem interação e
offline após 90 segundos sem heartbeat.

## Chamada privada `[MODULE:DIRECT]` `[MODULE:VOICE]`

1. `POST /api/direct/{conversationId}/calls` cria `private_calls` com
   `status:"ringing"`.
2. Chamador e chamado fazem poll de `GET /api/private-calls/active` a cada
   1000ms; toque sonoro (`call-ring`/`call-outgoing`) enquanto `ringing`.
3. `POST /api/private-calls/{callId}/accept|reject|end` muda o status; ao
   aceitar, o mesmo caminho de sinalização de voz de sala é usado (rota
   `/api/calls/{roomId}/...`, onde `roomId` é o id da chamada/conversa).
4. Fechar a aba dispara `sendBeacon`/`fetch keepalive` para `POST
   /api/private-calls/{callId}/end` (`pagehide`).

## Compartilhamento de tela `[MODULE:SCREEN_SHARE]`

1. Exige estar em sala de voz com a sessão confirmada (a sinalização pode estar reconectando).
2. `getDisplayMedia` → `applyScreenContentHints` → `addTrack` em cada peer
   → `renegotiatePeer` em todos → anúncio `media_state{kind:"screen",
   active:true}` pelo datachannel.
3. Orçamento de bitrate se ajusta a cada ciclo (`tuneScreenSenders`) por
   número de pares e perda de pacote — ver [media-and-webrtc.md](media-and-webrtc.md).
4. Parar: remove tracks de cada peer, renegocia, anuncia `active:false`.

## Webcam `[MODULE:MEDIA]`

1. `toggleCamera` → `getUserMedia({video:true})` → `applyConstraints`
   (1280×720/30fps) → `addTrack` em cada peer → renegocia → anuncia
   `media_state{kind:"camera",active:true}`.
2. Sem processamento de imagem, sem controle de qualidade adaptativo (ao
   contrário da tela compartilhada).

## Votação de pausa `[MODULE:PLAYBACK_SYNC]`

Tudo pelo datachannel da malha (`broadcastWire`), sem backend:

1. `requestVote()` (`frontend/app/room-client.tsx:5091`) só funciona com sessão
   sincronizada ativa. `total` = pares com datachannel aberto + eu. Sozinho na
   chamada, pausa direto.
2. Envia `[EVENT:vote_request]` `{id,total}`; quem pede já conta como "sim".
3. Cada voto sai como `[EVENT:vote]` `{id,choice}`. Todo participante conta
   localmente: maioria simples (`floor(total/2)+1`) de "sim" aprova; "não"
   suficiente para impedir a maioria reprova.
4. Quem fecha primeiro manda `[EVENT:vote_result]` `{id,approved}`;
   `resolvedVotesRef` impede apuração dupla. Aprovado → `pauseSyncPlaybackFromVote()`
   → `[EVENT:playback_state]` `{paused}` para todos.

## Sessão sincronizada `[MODULE:PLAYBACK_SYNC]`

1. Quem cola a URL, escolhe um vídeo do YouTube ou seleciona filme/episódio
   no catálogo FilmesJr vira **condutor** (`sync_start` pelo datachannel,
   anuncia `mediaUrl`/`mediaTitle`/`kind`).
2. Para FilmesJr, o frontend consulta os endpoints internos
   `/api/filmesjr/*`; o backend faz login na API paga, guarda o Bearer em
   memória e devolve somente catálogo normalizado e a URL escolhida.
3. Cada participante abre a própria cópia (`<video src>` direto, ou
   `IFrame Player API` para YouTube) — **nenhum byte de vídeo trafega pela
   malha**.
4. Condutor emite `sync_state` a cada 2000ms e em toda ação; seguidores
   corrigem deriva conforme a tabela em [media-and-webrtc.md](media-and-webrtc.md).
5. Em uma série do FilmesJr, o condutor mantém a fila ordenada por temporada e
   episódio; `ended` abre o item seguinte com um novo `sync_start`, de modo que
   todos trocam juntos sem expor a conta do catálogo.
6. `sync_stop` encerra a sessão para todos.
7. A sessão pertence à chamada em que foi aberta: sair ou trocar de sala a encerra
   localmente (limpeza do efeito de `activeVoiceChannelId`), porque o `RoomClient`
   continua montado. Se quem saiu era o condutor, o backend apaga o snapshot e avisa
   quem ficou (`sync_state` com `active: false`).

## Upload e exibição de mídia `[MODULE:MEDIA]`

1. Anexo de chat, avatar/banner/ícone de servidor, ou figurinha →
   `POST /api/media/upload` (multipart) — `CloudflareR2Service` valida os
   bytes reais (magic number), grava no bucket, devolve `{media:{url}}`.
2. URL colada (não upload) → `POST /api/media/import {Url}` — backend
   baixa via `MediaProxyService` (defesa SSRF) e copia para o R2 antes de
   salvar, para não depender do servidor de origem continuar no ar.
3. Exibição: `frontend/app/media-url.ts` (`displayedMediaUrl`) decide entre servir
   direto do CDN R2 configurado, remapear uma URL antiga do endpoint
   privado, ou cair no proxy autenticado `GET /api/media/proxy?url=`.
