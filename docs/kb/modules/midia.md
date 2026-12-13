---
type: module
id: midia
title: Mídia e anexos
covers:
  - backend/Endpoints/MediaEndpoints.cs
  - backend/Integrations/CloudflareR2Service.cs
  - backend/Integrations/MediaProxyService.cs
  - backend/Integrations/GiphyGifService.cs
  - backend/Integrations/MyInstantsService.cs
  - frontend/app/media-url.ts
  - frontend/app/room-client/media-cdn.ts
  - frontend/app/room-client/soundboard.ts
  - frontend/app/workspace-client/media-cdn.ts
  - frontend/app/workspace-client/soundboard-*.ts
  - frontend/app/workspace-client/soundboard-popover.tsx
  - tests/media-url.test.mjs
  - tests/soundboard.test.mjs
  - tests/backend/MyInstantsServiceTests.cs
owners: [albistraction]
---
# Mídia e anexos

## O que faz

Guarda e entrega os arquivos que as pessoas publicam: avatares, banners, anexos do chat, figurinhas e sons do soundboard.

Os arquivos vão para o Cloudflare R2 e são servidos por uma CDN. O backend também oferece um proxy para mídia externa, a busca de GIFs e de sons para o soundboard. É a única porta por onde mídia passa pelo backend, e só mídia publicada, nunca a da chamada ao vivo.

## Regras de negócio

- Só anexos publicados (imagem, GIF, figurinha, nota de voz gravada, `mensagem.txt`) e clipes do soundboard podem passar pelo backend (decisão de 2026-11-01, [ADR 0001](https://github.com/albistraction/dispeak/blob/main/docs/adr/0001-audio-fora-da-chamada.md)).
- O token do R2 é limitado ao bucket do Dispeak.
- Origem nova de mídia precisa entrar na CSP do frontend (ver [plataforma](plataforma.md)).
- Sem a chave do Giphy, a busca de GIF avisa que está indisponível e o resto funciona.

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Publicar anexo no chat | Colar, arrastar ou escolher arquivo | [enviar arquivo ao R2](../flows/enviar-arquivo-ao-r2.md) |
| Tocar som do soundboard | Painel de sons na chamada | pendente (ver o [inventário](../_inventario.md)) |

## Integrações

Cloudflare R2 e CDN (`CLOUDFLARE_R2_*`, `MEDIA_CDN_URL`), Giphy (`GIPHY_API_KEY`), MyInstants (fonte dos sons do soundboard; o som é tocado como evento por cada participante, não misturado no microfone — `frontend/app/room-client/soundboard.ts:1`).
