# Status dos planos

| Plano | Status |
|---|---|
| **Otimização da malha** | ✅ **implementado** em 2026-08-23 — ver `arquitetura.md`, seção "Controle de qualidade da malha" |
| [`transmissao-unica-sfu.md`](transmissao-unica-sfu.md) | ❌ **rejeitado** — o projeto permanece em WebRTC P2P puro. Código da Fase 1 revertido integralmente. Mantido como registro da análise, não como roteiro. |
| [`webparty.md`](webparty.md) | ⏸️ **parado** — navegador no servidor; depende de um alvo próprio (§2.1 de lá) |

## Decisão de arquitetura vigente (2026-08-23)

**O Concord fica em malha P2P.** Sem SFU, sem servidor de mídia, sem LiveKit.
O fluxo é: ticket HTTPS → sinalização WebSocket → STUN do Google → WebRTC direto
entre navegadores, em malha para 3+ pessoas.

Consequência aceita: o upload de quem transmite cresce com o número de
espectadores. Isso é contido — não eliminado — pelo orçamento de upload
implementado na malha.

`tests/rendered-html.test.mjs` trava essa decisão com
`assert.doesNotMatch(packageJson, /livekit/i)`. Não remova essa asserção sem uma
decisão explícita de arquitetura.
