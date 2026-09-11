# Concord

Sala privada para um grupo pequeno assistir algo junto, com voz, chat e votação
de pausa. Frontend React 19 + vinext, backend ASP.NET Core 10 (`Circulo.Api`),
PostgreSQL, mídia por WebRTC P2P em malha.

## Antes de escrever código, leia

- [.claude/docs/arquitetura.md](.claude/docs/arquitetura.md) — camadas, contratos, protocolos, fluxos
- [.claude/docs/convencoes.md](.claude/docs/convencoes.md) — regras de código obrigatórias
- [.claude/docs/design-system.md](.claude/docs/design-system.md) — a identidade visual e os padrões Tailwind

Para implementar features, use o agente [`dev-concord`](.claude/agents/dev-concord.md).

## Não negociável

- **O backend não vê mídia.** Ele guarda contas/salas/chat e faz só sinalização.
- **UI em pt-BR acentuado**, identificadores em inglês.
- **Tailwind CSS no JSX** é o padrão de estilo do frontend (decisão de 2026-09-10,
  substitui o antigo sistema de classes semânticas retrô). Componentes de UI
  compartilhados vivem em `app/ui/`; evite CSS solto fora do Tailwind.
- **Nenhum parâmetro de conexão (URL de sinalização, ICE/STUN/TURN, tickets)
  fica hardcoded ou em env do frontend** — sempre resolvido em runtime a partir
  do backend, como já é o caso de `/api/calls/{roomId}/ice-servers`.
- **Origem nova (API, `wss:`, mídia) precisa entrar na CSP em `worker/index.ts`.**
- Sem analytics, sem dependência supérflua, **sem contornar DRM**.
- **Não copie o layout do Discord** (barra de servidores + lista de canais +
  chat com lista de membros lado a lado) — a interface deve ter identidade
  visual própria.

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
