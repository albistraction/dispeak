# Concord

Sala privada para um grupo pequeno assistir algo junto, com voz, chat e votação
de pausa. Frontend React 19 + vinext, backend ASP.NET Core 10 (`Circulo.Api`),
PostgreSQL, mídia por WebRTC P2P em malha.

## Antes de escrever código, leia

- [.claude/docs/arquitetura.md](.claude/docs/arquitetura.md) — camadas, contratos, protocolos, fluxos
- [.claude/docs/convencoes.md](.claude/docs/convencoes.md) — regras de código obrigatórias
- [.claude/docs/design-system.md](.claude/docs/design-system.md) — o layout retrô e as classes CSS

Para implementar features, use o agente [`dev-concord`](.claude/agents/dev-concord.md).
Bug ou feature só de WebRTC/sinalização/sessão sincronizada, use
[`webrtc-media`](.claude/agents/webrtc-media.md). Só de backend ASP.NET Core,
use [`backend-dotnet`](.claude/agents/backend-dotnet.md).

## Não negociável

- **O backend não vê mídia.** Ele guarda contas/salas/chat e faz só sinalização.
- **UI em pt-BR acentuado**, identificadores em inglês.
- **Classes semânticas do `app/globals.css`**, nunca utilitário Tailwind no JSX.
- **Origem nova (API, `wss:`, mídia) precisa entrar na CSP em `worker/index.ts`.**
- Sem analytics, sem dependência supérflua, **sem contornar DRM**.

## Comandos

```bash
npm run dev              # frontend em :3000
dotnet run --project backend   # backend em :8080
docker compose up --build      # stack completa
npm run lint
npm test                 # builda e roda node --test
```

## Resíduo do template (não usar)

`db/`, `drizzle/`, `drizzle.config.ts`, `examples/`, `app/chatgpt-auth.ts`,
`next.config.ts`.
