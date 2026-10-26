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

- **O backend não vê mídia de vídeo, tela ou webcam, e nunca persiste áudio.**
  Ele guarda contas/salas/chat e faz sinalização. Exceção explícita e
  deliberada (2026-10-14): quando o perfil de supressão de ruído "Forte" está
  ativo, o áudio cru do PRÓPRIO microfone do usuário passa em round-trip por
  um serviço de aprimoramento no backend (DeepFilterNet3 + Silero VAD via
  ONNX Runtime, `backend/VoiceEnhance*.cs`) antes de entrar na malha P2P —
  nunca logado, gravado ou persistido, e nunca encaminhado a outro
  participante pelo backend (a malha de voz continua 100% P2P entre
  navegadores). Qualquer outra proposta de mover mídia para o backend fora
  dessa exceção pontual exige uma decisão explícita igual a esta, documentada
  aqui. Ver [arquitetura.md](.claude/docs/arquitetura.md#aprimoramento-de-voz-no-backend-perfil-forte).
- **UI em pt-BR acentuado**, identificadores em inglês.
- **Tailwind CSS no JSX** é o padrão de estilo do frontend (decisão de 2026-09-10,
  substitui o antigo sistema de classes semânticas retrô). Componentes de UI
  compartilhados vivem em `app/ui/`; evite CSS solto fora do Tailwind.
- **Nenhum parâmetro de conexão (URL de sinalização, ICE/STUN/TURN, tickets)
  fica hardcoded ou em env do frontend** — sempre resolvido em runtime a partir
  do backend, como já é o caso de `/api/calls/{roomId}/ice-servers`.
- **Origem nova (API, `wss:`, mídia) precisa entrar na CSP em `worker/index.ts`.**
- Sem analytics, sem dependência supérflua, **sem contornar DRM**.
- **Layout no estilo Discord é permitido** (decisão de 2026-10-26, substitui a
  antiga proibição): barra vertical de servidores + lista de canais + chat +
  lista de membros lado a lado. O limite continua sendo propriedade
  intelectual: **nunca** extrair/copiar código, CSS, ícones, logo, sons, a
  fonte gg sans ou a cor de marca "blurple" do Discord — a estrutura é
  inspirada, a implementação e os assets são do Concord (tokens próprios,
  `lucide-react`, tema claro/escuro).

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
