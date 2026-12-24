# Testes — o que cada suíte cobre e o que não cobre

## Responsabilidade

Duas suítes independentes: frontend (`tests/*.test.mjs`, Node test runner
nativo, `npm test` = `npm run build && node --test`) e backend
(`tests/backend/`, xunit, `npm run test:backend`, projeto separado **fora**
do contexto do `backend/Dockerfile` de produção para não inflar a imagem).

## Frontend (`tests/*.test.mjs`)

| Arquivo | Estilo | Cobre |
|---|---|---|
| [`rendered-html.test.mjs`](../../tests/rendered-html.test.mjs) | render real do worker (1º teste) + **regex sobre código-fonte** (o resto) | A suíte mais importante do repo — trava dezenas de invariantes contra remoção acidental: CSP, recuperação de senha com token opaco e revogação de sessão, cadeia de áudio do microfone, orçamento de tela, presença geral por sessão/atividade, amizades/convites, DMs/chamada privada, notificações/menções, reações, edição/reply, digitação, upload R2, busca e remontagem do player YouTube para quem entra depois, TURN, webcam, perfil público, tema e camadas `z-index`. |
| [`playback-sync.test.mjs`](../../tests/playback-sync.test.mjs) | comportamento real | zona morta de correção, teto de ±10% de `playbackRate`, todos os formatos de link do YouTube, formatação de tempo, robustez a `NaN`/`Infinity`/`null` |
| [`player-fullscreen.test.mjs`](../../tests/player-fullscreen.test.mjs) | invariantes de integração DOM | o botão usa o contêiner real compartilhado pelos players, sai do fullscreen e cobre API padrão, WebKit e vídeo iOS sem voltar a depender da classe removida `.retro-player` |
| [`screen-capture.test.mjs`](../../tests/screen-capture.test.mjs) | comportamento real | constraints de áudio da tela, confirmação de isolamento, autorização de encerrar tela remota |
| [`screen-quality.test.mjs`](../../tests/screen-quality.test.mjs) | comportamento real | orçamento de upload: divisão por par, ponto de virada orçamento-vs-piso, penalidade por perda de pacote, monotonicidade, perfis `clarity`/`game`, robustez a `getStats` inválido — o mais exaustivo (13 casos) |
| [`voice-settings.test.mjs`](../../tests/voice-settings.test.mjs) | comportamento real | thresholds do gate, timbre (highpass/proximity-cut/presence), faixa do bitrate de voz |
| [`ui-sounds.test.mjs`](../../tests/ui-sounds.test.mjs) | comportamento real | assinatura sonora ascendente (entrada) vs. descendente (saída), toque privado com duas batidas |
| [`media-url.test.mjs`](../../tests/media-url.test.mjs) | comportamento real, técnica própria (`esbuild.transform` + `data:` URL em vez de import direto do `.ts`) | resolução de URL exibível (CDN direto, remapeamento de URL antiga, proxy autenticado) |
| [`connection-recovery.test.mjs`](../../tests/connection-recovery.test.mjs) | comportamento real | politeness determinística (perfect negotiation), backoff exponencial com jitter, filtragem de candidato ICE obsoleto por ufrag, janela de estabilidade ICE antes de zerar tentativas, agregação de status da chamada, status por participante, teardown após a tolerância de sinalização e `decideSessionResumption` (retomada compara sempre contra o último `sessionId` CONFIRMADO, nunca contra o candidato do ticket da própria tentativa); desde 2026-12-02, tabelas de `classifyTicketFailure` (401/403/404/409/429/rede) e `shouldHardResetVoice` (vigia de chamada presa) e o 4010 forçando sessão nova |
| [`voice-signal-connection.test.mjs`](../../tests/voice-signal-connection.test.mjs) | comportamento real com fakes (fetch/socket/timers controláveis manualmente) | máquina de conexão de sinalização por época em `frontend/app/room-client/voice-signal-connection.ts`: dez `connect()` concorrentes geram um único ticket, resultado de época antiga é descartado (inclusive durante `dispose()`), socket antigo nunca processa mensagem depois de substituído, `onopen` nunca marca pronto, só `confirmReady()` marca, timeout de `signal_ready` fecha só a tentativa, `dispose()` limpa timers/aborta fetch/fecha o socket certo; desde 2026-12-02: `onTicket`/`createSocket` que lançam não deixam `connecting` preso, socket que fica `CLOSING` sem `onclose` é abandonado (código 4900+) e `connect()` cria outro, `signal_ready` confirmado na chegada não sofre o prazo de 8 s |
| [`voice-roster.test.mjs`](../../tests/voice-roster.test.mjs) | comportamento real | reconciliação de presença de voz POR SESSÃO em `frontend/app/workspace-client/voice-roster.ts`: duas sessões do mesmo usuário (abas/dispositivos) não se apagam mutuamente, snapshot autoritativo remove fantasma sem apagar sessão mais nova que o próprio fetch, revisão por canal descarta evento atrasado, usuário recém-saído não é ressuscitado por um snapshot atrasado; push `screenSharing:false` que chegou durante o GET não é sobrescrito pelo snapshot (selo "Ao vivo" fantasma) |
| [`media-presence.test.mjs`](../../tests/media-presence.test.mjs) | comportamento real + invariante de ligação | `frontend/app/room-client/media-presence.ts`: faixa da tela encerrada antes de a publicação terminar vira "parar", transmitindo = intenção + faixa viva, `heartbeat` sempre com os três booleanos de `media`; o room-client liga o `ended` antes do `await` da publicação e manda a presença sem tela antes dos `await` da parada |
| [`connection-report.test.mjs`](../../tests/connection-report.test.mjs) | comportamento real | `frontend/app/room-client/connection-report.ts`: episódio curto não reporta, ≥ 45 s ou reinício do zero reporta, opt-out e envio único, nenhuma linha com IP/candidato/SDP/URL/token, teto de linhas e corpo abaixo de 512 KB |
| [`realtime-resilience.test.mjs`](../../tests/realtime-resilience.test.mjs) | invariantes de integração (regex sobre código-fonte) | timeouts/heartbeat do hub de workspace, preservação da malha durante indisponibilidade do backend, rejeição de sessões/candidatos obsoletos, polling single-flight com backoff durante 502, uso real de `VoiceSignalConnection`/`decideSessionResumption` em `room-client.tsx`, `pagehide` de voz/ligação privada respeitando `event.persisted` (BFCache) e reconciliação por sessão em `workspace-client.tsx` |
| [`sfu-recovery.test.mjs`](../../tests/sfu-recovery.test.mjs) | comportamento real | classificação de estado de transporte SFU, decisão de promover `disconnected`→`failed` após a janela de tolerância, avaliação de amostra de congelamento de vídeo (baseline, avanço, trava, notificação única) |
| [`cloudflare-sfu.test.mjs`](../../tests/cloudflare-sfu.test.mjs) | regex sobre código-fonte para a classe (não é possível importar `CloudflareSfuSession` dinamicamente — transitivamente importa `api-client.ts`, que usa uma sintaxe TS que o "type-stripping" do Node não executa) + import real dos módulos puros que ela usa | proxy/sigilo do backend, respeito a `maxFramerate` real, ligação dos listeners de `connectionstatechange`/`iceconnectionstatechange`, watchdog de congelamento por `getStats()` |
| [`signal-intent-queue.test.mjs`](../../tests/signal-intent-queue.test.mjs) | comportamento real | coalescing por chave (só a intenção mais recente sobrevive), reenvio no flush sempre recalculado a partir do estado atual (nunca replay cego de um payload congelado), `rebuild()` devolvendo `null` descarta em silêncio, expiração por idade máxima, teto de chaves simultâneas, isolamento total via `clear()` |
| [`perfect-negotiation-e2e.test.mjs`](../../tests/perfect-negotiation-e2e.test.mjs) | ponta a ponta com dois `RTCPeerConnection` falsos (`FakePeer`) trocando offer/answer/ICE de verdade, usando `decideOfferCollision`/`isPolitePeer` reais de `connection-recovery.ts` | duas ofertas simultâneas (glare) convergindo para uma negociação final; candidato ICE legítimo depois da colisão não é descartado (`ignoreOffer` não fica travado); isolamento entre negociações independentes |
| [`sfu-single-session.test.mjs`](../../tests/sfu-single-session.test.mjs) | modelo simplificado da coordenação `ensureSfuSession`/`beginSfuRecovery` (promise compartilhada + sessão provisória) | recuperação de SFU nunca cria uma segunda sessão simultânea; prova que o padrão anterior (sem sessão provisória) de fato falhava a mesma asserção |

## Backend (`tests/backend/`, xunit)

| Arquivo | Cobre |
|---|---|
| [`PasswordHasherTests.cs`](../../tests/backend/PasswordHasherTests.cs) | hash/verify, salt novo por chamada, rejeição por senha/salt/iteração errada, custo travado em 310k, formato/unicidade/determinismo de tokens — boa cobertura |
| [`CloudflareTurnServiceTests.cs`](../../tests/backend/CloudflareTurnServiceTests.cs) | sem credencial não chama a API; troca token por credenciais sem vazar segredo na resposta pública; filtra servidor não-Cloudflare — usa `HttpMessageHandler` fake, sem rede real |
| [`SecureMediaResolverTests.cs`](../../tests/backend/SecureMediaResolverTests.cs) | segue redirecionamento, usa o nome do certificado só no mesmo servidor, bloqueia rede interna, recusa HTML e laço |
| [`FilmesJrCatalogServiceTests.cs`](../../tests/backend/FilmesJrCatalogServiceTests.cs) | sem configuração não chama a API; login e Bearer ficam no backend; abre destaques; normaliza filme, backdrop, gêneros, provedores, fonte alternativa e episódios de série com `HttpMessageHandler` fake |
| [`VoiceSignalingTests.cs`](../../tests/backend/VoiceSignalingTests.cs) | `CreateTicketAsync`: entropia/formato, unicidade, isolamento por sala, consumo único, emissão em massa e `resumeSessionId` não confiável; `IsDraining`/`PrepareForShutdownAsync` sem clientes |
| [`VoiceSignalingConcurrencyTests.cs`](../../tests/backend/VoiceSignalingConcurrencyTests.cs) | vinte claims concorrentes com um vencedor e os demais marcados para retry sem IDs paralelos; corrida em que o browser já viu `1006` mas o backend ainda mantém a sessão `active` substitui o binding antigo, preserva ID e não deixa o `finally` velho derrubar a retomada; retomada na mesma instância sem `peer_left`; transferência de posse entre duas registries; snapshot sincronizado entregue entre instâncias, usando `WebSocket` falso controlável; `heartbeat` renova `Client.LastSeen` local e responde `heartbeat_ack` sem publicar `presence_state`; `Snapshot()` de uma sessão viva sempre carrega `SessionId` (nunca `Guid.Empty`) |
| [`VoiceRosterBridgeTests.cs`](../../tests/backend/VoiceRosterBridgeTests.cs) | ponte `RosterChanged` → hub de workspace: entrega preserva a ORDEM de produção mesmo quando o evento mais antigo resolve mais devagar (regressão do `Task.Run` independente por evento); uma falha na resolução de membros não trava os próximos eventos da fila; `BuildVoiceMemberPayload` carrega `sessionId` e oculta `Guid.Empty`; `revision` empurrada ao hub é monotônica por canal |
| [`VoiceRealtimeBackplaneTests.cs`](../../tests/backend/VoiceRealtimeBackplaneTests.cs) | contrato em memória: eventos, roster, isolamento, claim atômico sem extensão de TTL, ativação/renovação, compare-and-set contra presença atrasada, snapshot e geração; parsing de URI `redis://`/`rediss://`; integração Redis real explicitamente pulada sem ambiente provisionado |

## Lacunas de cobertura (confirmadas, não hipotéticas)

- **`AppDatabase` inteiro** (`backend/Data/Database*.cs`) — nenhum teste de
  integração contra Postgres real.
- **`backend/Endpoints/`** — nenhum endpoint HTTP testado fim-a-fim.
- `CloudflareR2Service`, `GiphyGifService`, `YouTubeSearchService`,
  `EmailSender`, `MediaProxyService`, `ChatTypingRegistry` — sem teste.
- `VoiceSignalingRegistry.AcceptAsync` com `HttpContext`/upgrade real,
  `PrepareForShutdownAsync` com clientes conectados, `CloseRoomAsync` e
  `ListPresence` não têm teste HTTP de integração. `RunAsync`, retomada e
  transferência já são exercitados com WebSockets falsos. Ainda falta um
  ensaio real com Redis/Valkey e duas réplicas, incluindo queda de Wi-Fi e
  deploy durante uma chamada.
- `GET /api/voice/presence` devolve um registro por USUÁRIO já agregado no
  backend (`GroupBy` + mais recente vence) — a reconciliação de snapshot no
  cliente (`reconcileVoiceRosterSnapshot`) só decide "este usuário deveria
  estar visível ou não", nunca reconstrói a lista completa de sessões dele a
  partir do snapshot (isso exigiria o endpoint devolver uma linha por sessão,
  não por usuário). Suficiente para nunca deixar fantasma nem apagar uma
  sessão mais nova, mas não é um roster por-sessão globalmente autoritativo —
  ver limitação equivalente já registrada para `ListPresence()` acima.

## Padrão de teste do projeto (de `.claude/docs/convencoes.md`, confirmado no código)

Dois estilos coexistem deliberadamente: (a) render real + asserção sobre
HTML/headers; (b) **regex sobre o código-fonte**, que garante que uma
invariante não sumiu (ex.: `assert.match(room, /getDisplayMedia/)`) — isso
protege contra *remoção* de feature, não contra bug de *comportamento*.
Regra prática do projeto: lógica pura deve sair do componente para um
módulo próprio (`playback-sync.ts`, `screen-quality.ts`, etc.) e ganhar
teste executável de comportamento real — por isso os módulos de apoio têm
testes mais fortes que o próprio `room-client.tsx`.

## Como rodar

```bash
npm run build && npm test    # frontend — precisa Node >=22.18.0
npm run test:backend         # backend — precisa .NET 10 SDK
npm run lint                 # eslint flat config, precisa passar limpo
```

## Riscos e efeitos colaterais

- Feature nova sem pelo menos uma asserção nova em
  `tests/rendered-html.test.mjs` (ou um teste dedicado) não tem rede de
  segurança contra remoção acidental futura.
- Extrair lógica de um componente para um módulo próprio **exige** revisar
  as asserções de regex existentes que apontavam para o código antigo —
  elas passam a falhar apontando para um símbolo que se moveu.
- `tests/media-url.test.mjs` usa uma técnica de import diferente de todos
  os outros (`esbuild.transform`) sem explicação documentada — motivo não
  confirmado, ver [unresolved.md](unresolved.md).
- Ausência total de teste de integração com Postgres real é o maior ponto
  cego do projeto — mudanças em `Database.*.cs` dependem só de revisão
  manual e teste manual da UI.
