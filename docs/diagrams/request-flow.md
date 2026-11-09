# Fluxo representativo: entrar numa sala de voz

Operação que mais cruza camadas: HTTP, WebSocket com ticket, WebRTC P2P e
presença. Passo a passo em texto: `docs/agent-index/workflows.md` → "Entrada
em sala de voz".

```mermaid
sequenceDiagram
  autonumber
  participant W as workspace-client.tsx
  participant R as room-client.tsx
  participant B as Backend (Endpoints/)
  participant S as VoiceSignalingRegistry
  participant P as Outro participante

  W->>R: prepareMicrophone() e activeVoiceChannelId
  R->>B: POST /api/calls/{roomId}/signal-ticket
  B-->>R: ticket (45 s, uso único) + sessionId + TURN
  R->>B: GET /ws/calls/{roomId}?ticket=…
  B->>S: valida ticket, registra sessão
  S-->>R: signal_ready (época confirmada)
  S-->>P: peer_joined
  R->>S: offer / ice_candidate
  S->>P: retransmite (sem tocar na mídia)
  P->>S: answer / ice_candidate
  S->>R: retransmite
  R--)P: WebRTC P2P: áudio + datachannel
  loop a cada 5 s
    R->>S: heartbeat (renova o lease)
  end
  R->>B: GET /api/calls/{roomId}/ice-servers (renova o TURN antes de expirar)
```

**Legenda**: seta cheia = mensagem pela rede de controle; `--)` = mídia direta
entre navegadores.
**Fontes**: `frontend/app/room-client.tsx:1088-1092` (renovação do TURN),
`:1172` (ticket), `:1184` (WebSocket), `:1684` (`signal_ready`),
`SIGNAL_HEARTBEAT_MS = 5_000` em `frontend/app/room-client.tsx`;
`backend/Endpoints/VoiceEndpoints.cs`.
