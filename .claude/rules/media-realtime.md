---
paths:
  - "frontend/app/room-client.tsx"
  - "frontend/app/room-client/**"
  - "frontend/app/cloudflare-sfu.ts"
  - "frontend/app/voice-*.ts"
  - "frontend/app/screen-*.ts"
  - "frontend/app/desktop-capture-*.ts"
  - "frontend/app/playback-sync.ts"
  - "backend/Realtime/Voice*.cs"
  - "backend/Endpoints/VoiceEndpoints.cs"
  - "backend/Realtime/WorkspaceRealtime.cs"
  - "backend/Realtime/SfuSessionRegistry.cs"
  - "backend/Integrations/CloudflareSfuService.cs"
  - "backend/Integrations/CloudflareTurnService.cs"
  - "backend/Realtime/ChatTypingRegistry.cs"
---

# Mídia, WebRTC e tempo real

Área de maior risco do projeto. Leia antes:
`docs/agent-index/media-and-webrtc.md` (mídia) ou `docs/agent-index/realtime.md`
(WS, presença, corridas conhecidas), só a seção do sintoma. Para diagnóstico de
"sem áudio / tela preta / reconexão em loop", use o agente `midia-webrtc`.

- **ARQ-01** o backend não recebe áudio/vídeo da chamada; processamento de voz roda no navegador.
- **ARQ-02** voz/webcam em malha P2P, tela no Cloudflare SFU com fallback mesh; trocar a topologia exige ADR.
- **ARQ-06** TURN e tickets vêm de `/api/calls/{roomId}/ice-servers` e `/signal-ticket`.
- **ARQ-08** estado quente em memória; entre instâncias, só pelo `IVoiceRealtimeBackplane`.
- **FE-07** reconexão por época monotônica + trava síncrona; "conectado" só depois do `signal_ready`.
- **RT-01** presença por `sessionId`; uma saída remove só a própria sessão.
- **RT-02** tipo novo de mensagem WS/datachannel entra em `realtime.md` e `index.json`.

Problema de qualidade ou desempenho: corrija a causa (encoder por hardware,
codec, bug no pipeline). Não reduza resolução, fps nem bitrate como solução.
