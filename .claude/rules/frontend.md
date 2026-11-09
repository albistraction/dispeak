---
paths:
  - "frontend/app/**/*.ts"
  - "frontend/app/**/*.tsx"
---

# Frontend (`frontend/app/`)

Responsabilidade: toda a UI web e o cliente de tempo real/WebRTC. Mapa de
arquivos por módulo: `docs/agent-index/frontend.md` e `index.json`.

Regras (detalhe em `docs/architecture/rules.md`):

- **FE-01** HTTP só por `api<T>()` de `frontend/app/api-client.ts`.
- **FE-02** `.tsx` com hook começa com `"use client"`; `frontend/app/layout.tsx` é o único server component.
- **FE-03** sockets/peers/streams/timers em `useRef`; efeito que abre recurso tem cleanup + `let active = true`.
- **FE-04** sem Context/Redux/Zustand/React Query; pai→filho por `forwardRef` + `useImperativeHandle` (`XHandle`).
- **FE-05** polling por `setTimeout` recursivo com backoff; nada volta a polling se já está em `/ws/workspace`.
- **FE-06** chave de `localStorage` nova usa `dispeak-`; renomear chave existente só com migração antes da primeira leitura (modelo: `frontend/app/legacy-storage.ts`).
- **FE-09** erro de ação do usuário → toast `kind: "error"` ou `<FormError>`; falha transitória em fundo → mantém o estado, sem toast, `catch { /* por quê */ }`; `.catch(() => undefined)` só em melhor esforço (`play()`, beacon, limpeza).
- **OBS-02** diagnóstico com `console.debug`/`console.warn` prefixado `Concord:`; nada de `console.log`.
- **FE-08** lógica pura vai para `frontend/app/room-client/*.ts` ou `frontend/app/workspace-client/*.ts` com teste em `tests/`.
- **ARQ-03** `frontend/app/ui/` não importa coordenadores; módulos puros só importam tipos deles.
- **ARQ-05** sem ORM nem resíduo de template (`db/`, `drizzle`, `chatgpt-auth`, `.openai/`): dados só pelo backend.
- **ARQ-06** TURN, tickets e URLs de sinalização vêm do backend em runtime.

Antes de editar `frontend/app/room-client.tsx` (5,8 mil linhas) ou `frontend/app/workspace-client.tsx`,
localize a função com Grep e leia só o trecho e os chamadores. Exceção: mudança
na conexão de voz/tela exige ler o caminho de conexão completo de
`room-client.tsx` (efeito de `activeVoiceChannelId`, `handleSignalMessage`,
peers, renegociação, datachannel).
