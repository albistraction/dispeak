---
type: module
id: voz
title: Voz
covers:
  - backend/Endpoints/VoiceEndpoints.cs
  - backend/Realtime/VoiceSignaling.cs
  - backend/Realtime/VoiceRosterBridge.cs
  - backend/Realtime/VoiceRealtimeBackplane.cs
  - backend/Realtime/SignalingMetrics.cs
  - backend/Realtime/IceStunServers.cs
  - backend/Integrations/CloudflareTurnService.cs
  - frontend/app/room-client.tsx
  - frontend/app/voice-*.ts
  - frontend/app/audio-output.ts
  - frontend/app/ui-sounds.ts
  - frontend/app/room-client/voice-*.ts
  - frontend/app/room-client/call-*.ts
  - frontend/app/room-client/call-grid.tsx
  - frontend/app/room-client/connection-*.ts
  - frontend/app/room-client/network-diagnostics.ts
  - frontend/app/room-client/diagnostics-report.ts
  - frontend/app/room-client/rtc-config.ts
  - frontend/app/room-client/signal-intent-queue.ts
  - frontend/app/room-client/media-presence.ts
  - frontend/app/room-client/use-call-speaker-ranks.ts
  - frontend/app/workspace-client/voice-roster.ts
  - frontend/app/workspace-client/call-timer.tsx
  - frontend/app/workspace-client/connection-stats-popover.tsx
  - tests/voice-*.test.mjs
  - tests/call-*.test.mjs
  - tests/connection-*.test.mjs
  - tests/network-diagnostics.test.mjs
  - tests/media-presence.test.mjs
  - tests/rtc-config.test.mjs
  - tests/backend/VoiceSignaling*Tests.cs
  - tests/backend/VoiceRosterBridgeTests.cs
  - tests/backend/SignalingMetricsTests.cs
owners: [albistraction]
---
# Voz

## O que faz

Conecta as pessoas de um canal de voz (ou de uma chamada privada) para conversarem ao vivo.

O áudio vai direto entre os participantes (malha WebRTC P2P); o backend só entrega o ingresso de entrada, faz a troca de mensagens que conecta as pessoas (sinalização) e informa o servidor de apoio (STUN/TURN). O microfone é tratado no navegador, com supressão de ruído escolhível. A lista de membros mostra quem está em cada canal, quem está mudo e quem está falando. Quando a conexão cai, o estado fica visível ("Reconectando…") e a reconexão continua sozinha.

## Regras de negócio

- O backend nunca vê nem grava o áudio da chamada; a supressão de ruído, inclusive a "Forte", roda só no navegador (CLAUDE.md; exceção antiga removida em 2026-10-29).
- O ingresso para abrir a sinalização é de uso único e vale 45 segundos ([glossário técnico](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/glossary.md)).
- Uma pessoa está em no máximo um canal de voz por vez; presença de voz parada há mais de 10 segundos é descartada.
- STUN, TURN e endereço do backend vêm do backend em runtime, nunca fixos no frontend ([ADR 0002](https://github.com/albistraction/dispeak/blob/main/docs/adr/0002-configuracao-de-conexao-em-runtime.md)).
- A voz tem prioridade: se o ping sobe, quem cede é a taxa da transmissão de tela, nunca resolução ou fps (README do repositório).
- Desde 2026-12-02, uma chamada presa reconectando pode gerar relatório automático (ver [transmissao](transmissao.md)).

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Entrar num canal de voz | Clique no canal de voz | [entrar na chamada de voz](../flows/entrar-na-chamada-de-voz.md) |
| Reconexão da chamada | Queda de rede ou do WebSocket | [reconexão da chamada](../flows/reconexao-da-chamada.md) |
| Trocar supressão de ruído | Configurações → Voz e vídeo | pendente (ver o [inventário](../_inventario.md)) |

## Dados

[voice_presence](../database/principal/voz/voice_presence.md) (cópia de segurança da presença de voz; a presença ao vivo fica em memória no backend). Nada de áudio, SDP ou ICE é gravado.

## Integrações

- Cloudflare TURN (credenciais temporárias) e STUN configurável (`ICE_STUN_URLS`).
- Redis/Valkey opcional para coordenar a sinalização entre réplicas.

Detalhe técnico: [media-and-webrtc.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/media-and-webrtc.md), [realtime.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/realtime.md).
