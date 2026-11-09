# Índice de agentes — Dispeak

Porta de entrada para navegar a documentação técnica gerada em
`docs/agent-index/`. Cada arquivo cobre um recorte do sistema com
responsabilidade, símbolos, endpoints, eventos, variáveis de ambiente,
testes e riscos — o objetivo é reduzir quanto código um agente precisa abrir
para entender uma área antes de mexer nela. Não substitui a leitura do
código para a mudança em si, só o reconhecimento inicial.

## Navegação por tarefa

| Se você precisa alterar... | Leia primeiro | Arquivos principais |
|---|---|---|
| autenticação, sessão, aprovação de conta | [authentication.md](authentication.md) | [`backend/Endpoints/AuthEndpoints.cs`](../../backend/Endpoints/AuthEndpoints.cs), [`backend/Data/Database.cs`](../../backend/Data/Database.cs), [`backend/Services/PasswordHasher.cs`](../../backend/Services/PasswordHasher.cs), [`backend/Integrations/EmailSender.cs`](../../backend/Integrations/EmailSender.cs), [`frontend/app/page.tsx`](../../frontend/app/page.tsx), [`frontend/app/api-client.ts`](../../frontend/app/api-client.ts) |
| chamada de voz, WebRTC, microfone, tela, webcam | [media-and-webrtc.md](media-and-webrtc.md) | [`frontend/app/room-client.tsx`](../../frontend/app/room-client.tsx), [`frontend/app/voice-settings.ts`](../../frontend/app/voice-settings.ts), [`frontend/app/screen-capture.ts`](../../frontend/app/screen-capture.ts), [`frontend/app/screen-quality.ts`](../../frontend/app/screen-quality.ts), [`backend/Realtime/VoiceSignaling.cs`](../../backend/Realtime/VoiceSignaling.cs), [`backend/Integrations/CloudflareTurnService.cs`](../../backend/Integrations/CloudflareTurnService.cs) |
| presença online/em voz, WebSocket, digitação | [realtime.md](realtime.md) | [`backend/Realtime/VoiceSignaling.cs`](../../backend/Realtime/VoiceSignaling.cs), [`backend/Realtime/ChatTypingRegistry.cs`](../../backend/Realtime/ChatTypingRegistry.cs), [`frontend/app/room-client.tsx`](../../frontend/app/room-client.tsx), [`frontend/app/workspace-client.tsx`](../../frontend/app/workspace-client.tsx) |
| chat de sala, amigos, DMs, notificações, reações | [frontend.md](frontend.md), [api.md](api.md) | [`frontend/app/workspace-client.tsx`](../../frontend/app/workspace-client.tsx), [`frontend/app/room-client.tsx`](../../frontend/app/room-client.tsx), [`backend/Data/Database.Direct.cs`](../../backend/Data/Database.Direct.cs), [`backend/Data/Database.Social.cs`](../../backend/Data/Database.Social.cs), [`backend/Data/Database.Notifications.cs`](../../backend/Data/Database.Notifications.cs), [`backend/Data/Database.Reactions.cs`](../../backend/Data/Database.Reactions.cs) |
| servidores e salas | [frontend.md](frontend.md), [api.md](api.md) | [`frontend/app/workspace-client.tsx`](../../frontend/app/workspace-client.tsx), [`backend/Data/Database.Communities.cs`](../../backend/Data/Database.Communities.cs) |
| banco de dados / schema | [database.md](database.md) | [`backend/Data/Database.cs`](../../backend/Data/Database.cs), `backend/Database.*.cs` |
| deploy, Docker, Railway, CSP | [deployment.md](deployment.md) | [`frontend/worker/index.ts`](../../frontend/worker/index.ts), [`frontend/Dockerfile`](../../frontend/Dockerfile), [`backend/Dockerfile`](../../backend/Dockerfile), [`docker-compose.yml`](../../docker-compose.yml), [`railway.toml`](../../railway.toml), [`backend/railway.toml`](../../backend/railway.toml) |
| testes | [testing.md](testing.md) | `tests/*.test.mjs`, `tests/backend/*.cs` |
| entender um fluxo ponta a ponta | [workflows.md](workflows.md) | — |
| avaliar o impacto de uma mudança antes de fazê-la | [change-impact-map.md](change-impact-map.md) | — |
| terminologia do projeto | [glossary.md](glossary.md) | — |
| dúvidas/inconsistências conhecidas | [unresolved.md](unresolved.md) | — |
| Dispeak Desktop (Windows, WPF/WebView2, captura de jogo) | [desktop.md](desktop.md) | [`desktop/Concord.Desktop`](../../desktop/Concord.Desktop), [`frontend/app/concord-desktop.ts`](../../frontend/app/concord-desktop.ts) |

## Arquivos deste índice

- [repository-map.md](repository-map.md) — árvore do repositório comentada até o nível dos módulos.
- [frontend.md](frontend.md) — componentes React, hooks, estado, módulos de apoio.
- [backend.md](backend.md) — camadas (`Endpoints/`, `Data/`, `Integrations/`, `Realtime/`…) e serviços externos.
- [database.md](database.md) — schema Postgres completo, tabela por tabela.
- [api.md](api.md) — todos os endpoints HTTP/WS com auth, request, response, arquivo e consumidor.
- [realtime.md](realtime.md) — WebSocket, presença, digitação, reconexão, condições de corrida conhecidas.
- [authentication.md](authentication.md) — sessão, cadastro, aprovação, papel de admin.
- [media-and-webrtc.md](media-and-webrtc.md) — microfone, tela, webcam, mesh, STUN/TURN, sync de player.
- [deployment.md](deployment.md) — Docker, Railway, variáveis de ambiente, CSP.
- [testing.md](testing.md) — o que cada suíte cobre e o que não cobre.
- [workflows.md](workflows.md) — fluxos críticos passo a passo.
- [glossary.md](glossary.md) — termos e siglas do projeto.
- [change-impact-map.md](change-impact-map.md) — relações de impacto entre módulos.
- [unresolved.md](unresolved.md) — dúvidas reais, código morto, inconsistências, comportamento não confirmado.
- [desktop.md](desktop.md) — Dispeak Desktop (WPF/WebView2), protocolo nativo, WASAPI/Windows Graphics Capture, atualização.
- [index.json](index.json) — o mesmo índice em formato carregável por agente.

## Convenções de marcação

Estes identificadores aparecem nos arquivos deste índice e em `index.json`,
pensados para busca literal (`grep`/full-text) por outro agente:

```text
[MODULE:AUTH]  [MODULE:VOICE]  [MODULE:SCREEN_SHARE]  [MODULE:PRESENCE]
[MODULE:CHAT]  [MODULE:FRIENDS]  [MODULE:SERVERS]  [MODULE:MEDIA]  [MODULE:DEPLOY]
[MODULE:DIRECT]  [MODULE:NOTIFICATIONS]  [MODULE:REACTIONS]  [MODULE:PLAYBACK_SYNC]

[SYMBOL:NomeDaFuncaoOuClasse]
[ENDPOINT:METODO:/rota]
[EVENT:tipo-de-mensagem]
[ENV:NOME_DA_VARIAVEL]
[TABLE:nome_da_tabela]
```

`DIRECT`, `NOTIFICATIONS`, `REACTIONS` e `PLAYBACK_SYNC` estendem a lista
mínima pedida porque o código tem áreas reais nesse tamanho que não cabem
limpamente nos 9 módulos originais (amizade ≠ mensagem direta ≠ notificação
≠ reação ≠ sincronia de player, cada uma com arquivos e riscos próprios).

## Como este índice foi construído

Gerado por leitura direta do código-fonte atual (backend `.cs` inteiro,
`frontend/app/room-client.tsx` e `frontend/app/workspace-client.tsx` inteiros, todos os módulos
de apoio, `frontend/worker/index.ts`, configs de build e todos os testes) em
2026-09-04 — não por suposição a partir de nomes de arquivo. Onde a
documentação antiga (`.claude/docs/arquitetura.md`) divergia do código, o
código venceu e a divergência foi registrada em [unresolved.md](unresolved.md).
Toda afirmação sem qualificação foi confirmada lendo o arquivo citado;
qualquer inferência está rotulada como tal no texto ("provável",
"não confirmado", etc.).

**Limitação conhecida**: o corpo JSX de renderização de `frontend/app/room-client.tsx`
(apresentação pura, não lógica) não foi varrido linha a linha — símbolos e
fluxos de dados foram todos confirmados, nomes exatos de classe CSS em
trechos muito específicos do JSX podem exigir leitura direta do arquivo.
