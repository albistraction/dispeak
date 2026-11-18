# Containers (C4 nível 2)

Unidades que executam ou guardam dados, e o protocolo entre elas. A linha
tracejada é **plano de mídia**: não passa pelo backend (ARQ-01).

```mermaid
flowchart TB
  subgraph client["Dispositivo do participante"]
    spa["SPA React 19 / vinext<br/>app/"]
    desk["Dispeak Desktop<br/>WPF + WebView2<br/>desktop/"]
    deskl["Dispeak Desktop Linux<br/>Rust + Chromium (DevTools)<br/>desktop-linux/"]
  end
  edge["Cloudflare Worker<br/>worker/index.ts<br/>(HTML, assets, CSP)"]
  api["Backend ASP.NET Core 10<br/>backend/ (Circulo.Api)<br/>Railway"]
  pg[("PostgreSQL 17")]
  redis[("Redis<br/>opcional: REDIS_URL")]
  r2[("Cloudflare R2")]
  sfu["Cloudflare Realtime SFU"]
  turn["Cloudflare TURN"]
  peer["Outros participantes"]

  edge -- "HTTPS: página e bundle" --> spa
  desk -- "hospeda a SPA;<br/>ponte chrome.webview" --- spa
  deskl -- "abre a SPA num Chromium;<br/>sem ponte na F1" --- spa
  spa -- "HTTPS JSON + cookie circulo_session" --> api
  spa -- "WSS /ws/calls/{roomId}<br/>WSS /ws/workspace (ticket)" --> api
  api -- "Npgsql (SQL cru)" --> pg
  api -- "backplane de sinalização" --> redis
  api -- "S3: upload de imagem/figurinha/nota de voz" --> r2
  api -- "HTTPS: negocia sessões e faixas" --> sfu
  api -- "HTTPS: credenciais efêmeras" --> turn
  spa -. "WebRTC P2P: voz, webcam, datachannel" .-> peer
  spa -. "WebRTC: tela (publica/assina)" .-> sfu
  spa -. "relay quando o P2P falha" .-> turn
```

**Fontes**: `docker-compose.yml`, `railway.toml`, `backend/Configuration/ServiceRegistration.cs`
(serviços), `backend/Endpoints/VoiceEndpoints.cs` (sinalização e SFU),
`frontend/app/cloudflare-sfu.ts`, `frontend/app/concord-desktop.ts`.
**Nota**: o download de mídia do chat é servido pelo CDN público do R2
(`NEXT_PUBLIC_MEDIA_CDN_URL`) ou pelo `/api/media/proxy` (com defesa SSRF).
