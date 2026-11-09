# Status dos planos

> **Obsoleto em parte (auditoria de 2026-11-01).** A decisão abaixo de ficar em
> "P2P puro, sem SFU" foi superada: a tela hoje usa o Cloudflare Realtime SFU
> com fallback mesh (`frontend/app/cloudflare-sfu.ts`, `backend/Integrations/CloudflareSfuService.cs`).
> A topologia vigente está em `docs/architecture/rules.md` (ARQ-02). Este
> arquivo fica como histórico.

| Plano | Status |
|---|---|
| **Otimização da malha** | ✅ **implementado** em 2026-08-23 — ver `arquitetura.md`, seção "Controle de qualidade da malha" |
| [`transmissao-unica-sfu.md`](transmissao-unica-sfu.md) | ❌ **rejeitado** — o projeto permanece em WebRTC P2P puro. Código da Fase 1 revertido integralmente. Mantido como registro da análise, não como roteiro. |
| [`webparty.md`](webparty.md) | ⏸️ **parado** — navegador no servidor; depende de um alvo próprio (§2.1 de lá) |

## Decisão de arquitetura vigente (2026-08-23)

**O Dispeak fica em malha P2P.** Sem SFU, sem servidor de mídia, sem LiveKit.
O fluxo é: ticket HTTPS → sinalização WebSocket → STUN do Google → WebRTC direto
entre navegadores, em malha para 3+ pessoas.

Consequência aceita: o upload de quem transmite cresce com o número de
espectadores. Isso é contido — não eliminado — pelo orçamento de upload
implementado na malha.

`tests/rendered-html.test.mjs` trava essa decisão com
`assert.doesNotMatch(packageJson, /livekit/i)`. Não remova essa asserção sem uma
decisão explícita de arquitetura.
