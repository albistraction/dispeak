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
| [`screen-capture.test.mjs`](../../tests/screen-capture.test.mjs) | comportamento real | constraints de áudio da tela, confirmação de isolamento, autorização de encerrar tela remota |
| [`screen-quality.test.mjs`](../../tests/screen-quality.test.mjs) | comportamento real | orçamento de upload: divisão por par, ponto de virada orçamento-vs-piso, penalidade por perda de pacote, monotonicidade, perfis `clarity`/`game`, robustez a `getStats` inválido — o mais exaustivo (13 casos) |
| [`voice-settings.test.mjs`](../../tests/voice-settings.test.mjs) | comportamento real | thresholds do gate, timbre (highpass/proximity-cut/presence), faixa do bitrate de voz |
| [`ui-sounds.test.mjs`](../../tests/ui-sounds.test.mjs) | comportamento real | assinatura sonora ascendente (entrada) vs. descendente (saída), toque privado com duas batidas |
| [`media-url.test.mjs`](../../tests/media-url.test.mjs) | comportamento real, técnica própria (`esbuild.transform` + `data:` URL em vez de import direto do `.ts`) | resolução de URL exibível (CDN direto, remapeamento de URL antiga, proxy autenticado) |
| [`connection-recovery.test.mjs`](../../tests/connection-recovery.test.mjs) | comportamento real | politeness determinística (perfect negotiation), backoff exponencial com jitter, janela de estabilidade ICE antes de zerar tentativas, agregação de status da chamada (nunca "connected" com um par ruim), status por participante, teardown só após esgotar a janela de tolerância de sinalização |
| [`sfu-recovery.test.mjs`](../../tests/sfu-recovery.test.mjs) | comportamento real | classificação de estado de transporte SFU, decisão de promover `disconnected`→`failed` após a janela de tolerância, avaliação de amostra de congelamento de vídeo (baseline, avanço, trava, notificação única) |
| [`cloudflare-sfu.test.mjs`](../../tests/cloudflare-sfu.test.mjs) | regex sobre código-fonte para a classe (não é possível importar `CloudflareSfuSession` dinamicamente — transitivamente importa `api-client.ts`, que usa uma sintaxe TS que o "type-stripping" do Node não executa) + import real dos módulos puros que ela usa | proxy/sigilo do backend, respeito a `maxFramerate` real, ligação dos listeners de `connectionstatechange`/`iceconnectionstatechange`, watchdog de congelamento por `getStats()` |

## Backend (`tests/backend/`, xunit)

| Arquivo | Cobre |
|---|---|
| [`PasswordHasherTests.cs`](../../tests/backend/PasswordHasherTests.cs) | hash/verify, salt novo por chamada, rejeição por senha/salt/iteração errada, custo travado em 310k, formato/unicidade/determinismo de tokens — boa cobertura |
| [`CloudflareTurnServiceTests.cs`](../../tests/backend/CloudflareTurnServiceTests.cs) | sem credencial não chama a API; troca token por credenciais sem vazar segredo na resposta pública; filtra servidor não-Cloudflare — usa `HttpMessageHandler` fake, sem rede real |
| [`FilmesJrCatalogServiceTests.cs`](../../tests/backend/FilmesJrCatalogServiceTests.cs) | sem configuração não chama a API; login e Bearer ficam no backend; abre destaques; normaliza filme, backdrop, gêneros, provedores, fonte alternativa e episódios de série com `HttpMessageHandler` fake |
| [`VoiceSignalingTests.cs`](../../tests/backend/VoiceSignalingTests.cs) | `CreateTicket`: entropia/formato do token, unicidade em volume, sessão por ticket, isolamento por sala, token não vaza dado, emissão em massa não lança, `resumeSessionId` de outra sessão (nunca de uma vaga adormecida real) é ignorado; `IsDraining`/`PrepareForShutdownAsync` sem clientes conectados |

## Lacunas de cobertura (confirmadas, não hipotéticas)

- **`AppDatabase` inteiro** (`backend/Database*.cs`) — nenhum teste de
  integração contra Postgres real.
- **`Program.cs`** — nenhum endpoint HTTP testado fim-a-fim.
- `CloudflareR2Service`, `GiphyGifService`, `YouTubeSearchService`,
  `EmailSender`, `MediaProxyService`, `ChatTypingRegistry` — sem teste.
- `VoiceSignalingRegistry.AcceptAsync`/`RunAsync` de ponta a ponta (retomada
  de sessão real com socket/HttpContext fakes, `BeginLingerOrRemove`,
  `PrepareForShutdownAsync` com clientes conectados), roteamento de mensagens
  WS, `CloseRoomAsync`, `ListPresence` — sem teste de integração (exigiria uma
  fake de `WebSocket`/`HttpContext`; só a lógica de `CreateTicket` e o flag
  `IsDraining` são cobertos diretamente). Cenário que ainda precisa de teste
  manual/real entre duas redes: uma queda de Wi-Fi de verdade reconectando na
  mesma réplica dentro da janela de 15s.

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
