# Contexto do sistema (C4 nível 1)

Quem usa o Dispeak e com quais sistemas externos ele conversa. Toda integração
opcional degrada sem configuração (ver `backend/.env.example`).

```mermaid
flowchart LR
  user(["Participante<br/>(navegador)"])
  desk(["Participante<br/>(Dispeak Desktop, Windows)"])
  admin(["Administrador<br/>(aprova contas)"])

  concord["Dispeak<br/>sala privada com voz, tela, chat<br/>e sessão sincronizada"]

  subgraph cf["Cloudflare"]
    worker["Workers<br/>(hospeda o frontend)"]
    sfu["Realtime SFU<br/>(tela)"]
    turn["TURN<br/>(relay)"]
    r2["R2<br/>(imagens, figurinhas, notas de voz)"]
  end
  stun["STUN público<br/>(Cloudflare, Google)"]
  resend["Resend<br/>(e-mail)"]
  giphy["Giphy"]
  yt["YouTube<br/>(Data API e player)"]
  filmes["FilmesJr<br/>(catálogo privado)"]
  myi["MyInstants<br/>(soundboard)"]
  gh["GitHub Releases<br/>(feed Velopack)"]

  user --> concord
  desk --> concord
  admin --> concord
  concord --> worker
  concord --> sfu
  concord --> turn
  concord --> r2
  concord --> stun
  concord --> resend
  concord --> giphy
  concord --> yt
  concord --> filmes
  concord --> myi
  concord --> gh
```

**Legenda**: retângulo arredondado = pessoa; retângulo = sistema. Seta = "usa".
**Fontes**: `backend/Cloudflare*Service.cs`, `EmailSender.cs`, `GiphyGifService.cs`,
`YouTubeSearchService.cs`, `FilmesJrCatalogService.cs`, `MyInstantsService.cs`,
`DesktopFeedService.cs`, `frontend/app/room-client/rtc-config.ts`, CSP em `frontend/worker/index.ts`.
