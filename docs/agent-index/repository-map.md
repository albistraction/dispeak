# Mapa do repositório

Árvore comentada até o nível necessário para localizar módulos — não lista
cada arquivo de configuração irrelevante nem diretórios gerados. Caminhos são
relativos à raiz do repositório e clicáveis.

```text
finneCall/
├── AGENTS.md                        # porta de entrada para agentes (este índice)
├── CLAUDE.md                        # porta de entrada para o agente Claude Code
├── README.md                        # doc de usuário/deploy (pt-BR)
├── frontend/package.json                     # scripts npm, dependências do frontend
├── docker-compose.yml               # stack local: postgres + backend + frontend
├── railway.toml                     # deploy Railway do serviço frontend
├── frontend/Dockerfile
├── frontend/worker/
│   └── index.ts                       # entrada Cloudflare Worker: CSP, headers de segurança, otimização de imagem
├── frontend/app/                              # frontend React 19 ("use client" exceto layout.tsx)
│   ├── layout.tsx                     # único server component (metadata/OG dinâmico)
│   ├── page.tsx                       # portão de conta: login/cadastro/aprovação + AdminPanel
│   ├── workspace-client.tsx           # casca da comunidade: servidores, amigos, DMs, notificações, presença
│   ├── room-client.tsx                # núcleo: WS de sinalização, mesh WebRTC, chat completo, sync de player
│   ├── cloudflare-sfu.ts               # publicação/assinatura WebRTC via Cloudflare Realtime SFU
│   ├── api-client.ts                  # api<T>() — único ponto de fetch para o backend
│   ├── voice-settings.ts              # perfis de supressão de ruído do microfone
│   ├── screen-capture.ts              # políticas de áudio da captura de tela
│   ├── screen-quality.ts              # orçamento de upload de tela compartilhada
│   ├── playback-sync.ts               # aritmética de sincronia de player (URL direta e YouTube)
│   ├── ui-sounds.ts                   # sons sintetizados (Web Audio, sem assets)
│   ├── media-url.ts                   # resolve URL exibível de mídia (CDN R2 / proxy autenticado)
│   ├── overlay-utils.ts               # fecha modal só ao clicar exatamente no backdrop
│   ├── chat-voice-note.tsx            # player de mensagem de voz gravada
│   ├── complete-emoji-picker.tsx      # seletor de emojis próprio com Twemoji (code-split via lazy)
│   ├── ui/
│   │   ├── image-crop-dialog.tsx       # enquadramento local de avatar, ícone e capas antes do upload
│   │   └── tooltip-provider.tsx        # hints globais customizados, fixos acima de overlays
│   └── globals.css                    # design system inteiro (classes semânticas, ~2983 linhas)
├── backend/                          # ASP.NET Core 10 minimal API, namespace Circulo.Api
│   ├── Program.cs                     # raiz de composição: pipeline + registro dos módulos de rota
│   ├── Configuration/
│   │   └── ServiceRegistration.cs     # AddDispeakServices: DI, CORS, rate limiting
│   ├── Endpoints/                     # um <Área>Endpoints.cs por área (Auth, Admin, Server, ServerRole, Channel,
│   │   │                              #   Direct, Friend, Profile, Notification, Sticker, Media, Voice, Workspace,
│   │   │                              #   BugReport, System)
│   │   └── EndpointSupport.cs         # CurrentUser, PublicUser/PublicProfile, validações, cookie de sessão
│   ├── Data/                          # AppDatabase (Npgsql cru), partial por domínio
│   │   ├── Database.cs                # conexão, InitializeAsync (schema), autenticação
│   │   └── Database.<Área>.cs         # Communities, Direct, Social, Notifications, Reactions, Roles
│   ├── Integrations/                  # HTTP de terceiros, sem banco
│   │   ├── CloudflareTurnService.cs   # credenciais TURN efêmeras
│   │   ├── CloudflareSfuService.cs    # proxy autenticado da negociação SFU
│   │   ├── CloudflareR2Service.cs     # upload de mídia (S3-compatível), valida bytes reais
│   │   ├── SecureMediaResolver.cs     # endereço HTTPS de vídeo que redireciona (só cabeçalhos)
│   │   ├── MediaProxyService.cs       # proxy de download de mídia com defesa SSRF
│   │   ├── GiphyGifService.cs         # busca de GIFs (Giphy)
│   │   ├── YouTubeSearchService.cs    # busca de vídeos (YouTube Data API)
│   │   ├── MyInstantsService.cs       # sons do soundboard (HTML do myinstants.com)
│   │   ├── FilmesJrCatalogService.cs  # login Bearer + catálogo privado normalizado
│   │   ├── DesktopFeedService.cs      # manifesto Velopack do app desktop
│   │   └── EmailSender.cs             # e-mails via Resend
│   ├── Realtime/                      # sinalização e estado em tempo real
│   │   ├── VoiceSignaling.cs          # tickets + WebSocket de sinalização WebRTC + presença "quente"
│   │   ├── VoiceRealtimeBackplane.cs  # backplane em memória/Redis
│   │   ├── VoiceRosterBridge.cs       # ponte ordenada roster de voz → hub de workspace
│   │   ├── WorkspaceRealtime.cs       # hub WebSocket por sessão de usuário
│   │   ├── SfuSessionRegistry.cs      # autorização de sessões/tracks SFU por sala
│   │   ├── ChatTypingRegistry.cs      # indicador de digitação (em memória, TTL de 4s)
│   │   └── IceStunServers.cs          # STUN de ICE_STUN_URLS
│   ├── Domain/                        # regras puras (ServerProfileRules, ServerRoleRules)
│   ├── Services/                      # SessionCleanupService, PresenceExpiryService, PasswordHasher (PBKDF2-SHA256)
│   ├── Contracts/
│   │   └── Models.cs                  # DTOs (record) de request/response
│   ├── Circulo.Api.csproj
│   ├── Dockerfile
│   └── railway.toml
├── tests/
│   ├── rendered-html.test.mjs         # maior suíte: render real do worker + regex sobre código-fonte
│   ├── playback-sync.test.mjs         # comportamento real
│   ├── player-fullscreen.test.mjs     # alvo e fallbacks de tela cheia dos players
│   ├── realtime-resilience.test.mjs   # WebSocket persistente, ICE obsoleto e backoff do chat
│   ├── screen-capture.test.mjs        # comportamento real
│   ├── screen-quality.test.mjs        # comportamento real
│   ├── voice-settings.test.mjs        # comportamento real
│   ├── ui-sounds.test.mjs             # comportamento real
│   ├── media-url.test.mjs             # comportamento real
│   └── backend/                       # projeto xunit separado (fora do contexto do Dockerfile de produção)
│       ├── Circulo.Api.Tests.csproj
│       ├── PasswordHasherTests.cs
│       ├── CloudflareTurnServiceTests.cs
│       └── VoiceSignalingTests.cs
├── frontend/public/                           # ícones e imagens OG estáticas
└── .claude/
    ├── README.md                       # índice de agentes/roadmap (documentação viva anterior)
    ├── agents/dev-dispeak.md           # agente de desenvolvimento do Dispeak
    ├── docs/
    │   ├── arquitetura.md                # mapa do sistema (parcialmente desatualizado — ver unresolved.md)
    │   ├── convencoes.md                 # regras de código obrigatórias
    │   └── design-system.md              # design system retrô
    ├── plans/                          # planos ativos/parados (SFU, webparty)
    └── docs/agent-index/                # ESTE ÍNDICE
```

## Resíduo do template

Removido em 2026-11-02: `db/`, `drizzle/`, `drizzle.config.ts`, `examples/`,
`frontend/app/chatgpt-auth.ts`, `next.config.ts`, `.openai/hosting.json`,
`build/sites-vite-plugin.ts`, `pnpm-lock.yaml` e imagens sem uso de `frontend/public/`.
O `frontend/vite.config.ts` ficou só com vinext + plugin da Cloudflare (ASSETS/IMAGES).

## Ignorado nesta árvore (gerado, dependências, cache)

`node_modules/`, `.next/`, `.wrangler/`, `.vinext/`, `.pnpm-store/`,
`.nuget-packages/`, `.appdata/`, `backend/bin/`, `backend/obj/`,
`tsconfig.tsbuildinfo`.
