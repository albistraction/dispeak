---
type: module
id: assistir-junto
title: Assistir junto
covers:
  - frontend/app/playback-sync.ts
  - frontend/app/room-client/catalog.tsx
  - frontend/app/room-client/catalog-progress.ts
  - frontend/app/room-client/media-controller*.ts
  - frontend/app/room-client/media-controller.tsx
  - frontend/app/room-client/youtube-volume.ts
  - frontend/app/room-client/concord-events.ts
  - backend/Integrations/FilmesJrCatalogService.cs
  - backend/Integrations/YouTubeSearchService.cs
  - backend/Data/Database.FilmesJr.cs
  - backend/Domain/FilmesJrProgress.cs
  - tests/playback-sync.test.mjs
  - tests/watch-on-demand.test.mjs
  - tests/catalog-progress.test.mjs
  - tests/youtube-volume.test.mjs
  - tests/player-fullscreen.test.mjs
  - tests/concord-events.test.mjs
  - tests/backend/FilmesJrCatalogServiceTests.cs
owners: [albistraction]
---
# Assistir junto

## O que faz

Faz todo mundo da chamada assistir ao mesmo vídeo no mesmo ponto.

Alguém inicia uma sessão com uma URL direta de vídeo, um vídeo do YouTube ou um título do catálogo FilmesJr e vira o condutor; os demais seguem. Cada pessoa carrega o vídeo da própria origem (nada passa pelo backend) e controla o próprio volume. O catálogo lembra o episódio e o minuto em que a sala parou. Durante a sessão, o grupo pode votar para pausar.

## Regras de negócio

- O condutor controla; os seguidores só recebem o estado e corrigem o atraso, nunca viram fonte ([glossário técnico](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/glossary.md)).
- O progresso do catálogo é guardado por sala (canal de voz ou conversa direta) e por título; é metadado de reprodução, nunca mídia.
- O acesso ao catálogo FilmesJr usa credencial que fica só no backend.

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Iniciar sessão sincronizada | Abrir vídeo, YouTube ou título do catálogo na chamada | [sessão sincronizada de vídeo](../flows/sessao-sincronizada-de-video.md) |
| Continuar de onde parou | Abrir um título do catálogo | passo 5 de [sessão sincronizada](../flows/sessao-sincronizada-de-video.md) |
| Votação de pausa | Pedido de pausa durante a sessão | pendente (ver o [inventário](../_inventario.md)) |

## Dados

[filmesjr_progress](../database/principal/assistir-junto/filmesjr_progress.md).

## Integrações

- Catálogo FilmesJr (`FILMESJR_API_URL` e credenciais no backend).
- YouTube: player oficial embutido e busca pela YouTube Data API (`YOUTUBE_API_KEY`, opcional).
- A sincronia trafega pelo canal de dados direto entre participantes, não pelo backend.
