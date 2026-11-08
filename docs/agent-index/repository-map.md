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
│   ├── complete-emoji-picker.tsx      # wrapper pt-BR do emoji-picker-react (code-split via lazy)
│   ├── ui/
│   │   ├── image-crop-dialog.tsx       # enquadramento local de avatar, ícone e capas antes do upload
│   │   └── tooltip-provider.tsx        # hints globais customizados, fixos acima de overlays
│   └── globals.css                    # design system inteiro (classes semânticas, ~2983 linhas)
├── backend/                          # ASP.NET Core 10 minimal API, namespace Circulo.Api
│   ├── Program.cs                     # todos os endpoints HTTP/WS, CORS, rate limiting, exception handler
│   ├── Database.cs                    # conexão Npgsql, InitializeAsync (schema), autenticação
│   ├── Database.Communities.cs        # servidores, canais, mensagens de canal, convites
│   ├── Database.Direct.cs             # conversas diretas, mensagens diretas, chamadas privadas
│   ├── Database.Social.cs             # amizades, busca de usuário, perfil público/próprio
│   ├── Database.Notifications.cs      # menções / notificações
│   ├── Database.Reactions.cs          # reações a mensagem (emoji ou figurinha)
│   ├── VoiceSignaling.cs              # tickets + WebSocket de sinalização WebRTC + presença "quente"
│   ├── WorkspaceRealtime.cs           # hub WebSocket por sessão de usuário (chamada/amizades/membros/menções/presença de voz global)
│   ├── ChatTypingRegistry.cs          # indicador de digitação (em memória, TTL de 4s)
│   ├── CloudflareTurnService.cs       # credenciais TURN efêmeras
│   ├── CloudflareSfuService.cs        # proxy autenticado da negociação SFU
│   ├── SfuSessionRegistry.cs          # autorização de sessões/tracks SFU por sala
│   ├── CloudflareR2Service.cs         # upload de mídia (S3-compatível), valida bytes reais
│   ├── MediaProxyService.cs           # proxy de download de mídia com defesa SSRF
│   ├── GiphyGifService.cs             # busca de GIFs (Giphy)
│   ├── YouTubeSearchService.cs        # busca de vídeos (YouTube Data API)
│   ├── FilmesJrCatalogService.cs       # login Bearer + catálogo privado normalizado
│   ├── EmailSender.cs                 # e-mail de aprovação via Resend
│   ├── PasswordHasher.cs              # PBKDF2-SHA256
│   ├── Models.cs                      # DTOs (record) de request/response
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
    ├── agents/dev-concord.md           # agente de desenvolvimento do Concord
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
