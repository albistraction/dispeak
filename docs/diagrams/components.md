# Componentes (C4 nível 3)

## Frontend (`frontend/app/`)

```mermaid
flowchart TB
  layout["layout.tsx<br/>(único server component)"] --> page["page.tsx<br/>login, cadastro, sessão"]
  page --> admin["features/account/admin-panel.tsx"]
  page --> ws["workspace-client.tsx<br/>shell, servidores, hub /ws/workspace, presença"]
  ws --> wsmods["workspace-client/*<br/>server-rail, member-list, roles,<br/>perfil, configurações, voice-roster"]
  ws -- "RoomClientHandle (ref imperativa)" --> room["room-client.tsx<br/>chat, malha WebRTC, SFU,<br/>datachannel, player"]
  room --> roommods["room-client/*<br/>conexão, recuperação, voice-chain,<br/>grade, saúde da transmissão"]
  room --> sfu["cloudflare-sfu.ts"]
  room --> desk["concord-desktop.ts<br/>desktop-capture-*.ts"]
  room --> sync["playback-sync.ts"]
  ws --> ui["ui/<br/>Button, Dialog, Field, Toast…"]
  room --> ui
  page --> api["api-client.ts<br/>api&lt;T&gt;()"]
  ws --> api
  room --> api
```

## Backend (`backend/`)

```mermaid
flowchart TB
  program["Program.cs + Endpoints/<br/>91 rotas em 15 módulos, CORS,<br/>rate limit, exception handler"]
  db["AppDatabase (partial)<br/>Database.cs + Communities, Direct,<br/>Social, Notifications, Reactions, Roles"]
  sig["VoiceSignalingRegistry<br/>VoiceSignaling.cs"]
  wsr["WorkspaceRealtimeRegistry<br/>WorkspaceRealtime.cs"]
  bridge["VoiceRosterBridge"]
  bp["IVoiceRealtimeBackplane<br/>memória | Redis"]
  sfureg["SfuSessionRegistry"]
  typing["ChatTypingRegistry"]
  ext["Integrações<br/>CloudflareSfu/Turn/R2, MediaProxy,<br/>Giphy, YouTube, FilmesJr, MyInstants,<br/>EmailSender, DesktopFeed"]
  hosted["Hosted services<br/>VoiceSignalingHostedService,<br/>SessionCleanupService"]

  program --> db
  program --> sig
  program --> wsr
  program --> sfureg
  program --> typing
  program --> ext
  sig --> bp
  bridge -- "RosterChanged" --> sig
  bridge -- "push voice_roster_changed" --> wsr
  hosted --> sig
  hosted --> db
```

**Fontes**: imports de `frontend/app/page.tsx`, `frontend/app/workspace-client.tsx:14`;
`backend/Configuration/ServiceRegistration.cs`; `backend/Realtime/VoiceRosterBridge.cs:9-32`;
`backend/Realtime/VoiceSignaling.cs:34`.
