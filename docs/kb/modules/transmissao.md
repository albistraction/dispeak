---
type: module
id: transmissao
title: Transmissão de tela e webcam
covers:
  - backend/Integrations/CloudflareSfuService.cs
  - backend/Realtime/SfuSessionRegistry.cs
  - backend/Endpoints/QualityReportEndpoints.cs
  - backend/Services/QualityReportService.cs
  - backend/Data/Database.QualityReports.cs
  - backend/Domain/QualityReportRules.cs
  - frontend/app/cloudflare-sfu.ts
  - frontend/app/screen-*.ts
  - frontend/app/room-client/sfu-*.ts
  - frontend/app/room-client/stream-*.ts
  - frontend/app/room-client/stream-*.tsx
  - frontend/app/room-client/e2ee.ts
  - frontend/app/room-client/keyframe-rescue.ts
  - frontend/app/room-client/live-watch.ts
  - frontend/app/room-client/screen-*.ts
  - frontend/app/room-client/screen-share-dialog.tsx
  - frontend/app/room-client/media-tile.tsx
  - frontend/app/room-client/source-tile.tsx
  - frontend/app/room-client/stage-menu.tsx
  - frontend/app/room-client/miniplayer*.ts
  - frontend/app/room-client/miniplayer.tsx
  - frontend/app/room-client/quality-report.ts
  - frontend/app/room-client/watch-report.ts
  - tests/sfu-*.test.mjs
  - tests/stream-*.test.mjs
  - tests/screen-*.test.mjs
  - tests/e2ee.test.mjs
  - tests/live-watch.test.mjs
  - tests/keyframe-rescue.test.mjs
  - tests/quality-report.test.mjs
  - tests/watch-report.test.mjs
  - tests/backend/CloudflareSfuServiceTests.cs
  - tests/backend/QualityReportRulesTests.cs
owners: [albistraction]
---
# Transmissão de tela e webcam

## O que faz

Permite mostrar a tela ou a webcam para quem está na chamada, e escolher qual transmissão assistir.

A transmissão sobe uma única vez para o SFU da Cloudflare, que repassa a cada pessoa que clica em Assistir, em várias qualidades (simulcast). Os quadros são cifrados no navegador e o SFU nunca os vê em claro. Se o SFU não estiver configurado, a transmissão vai direto entre as pessoas. Várias telas podem tocar lado a lado, cada uma com volume próprio, abrir em outra janela ou seguir num miniplayer. Quem transmite vê quem está assistindo. Quando a transmissão trava de verdade, não abre ao clicar em Assistir, ou a chamada fica presa reconectando, um relatório técnico vai por e-mail ao dono.

## Regras de negócio

- Nunca publicar nem assistir pelo SFU sem cifra; a chave é trocada direto entre os participantes (2026-11-09, [ADR 0004](https://github.com/albistraction/dispeak/blob/main/docs/adr/0004-criptografia-ponta-a-ponta-no-sfu.md)).
- Webcam também vai pelo SFU com simulcast ([ADR 0003](https://github.com/albistraction/dispeak/blob/main/docs/adr/0003-simulcast-e-webcam-pelo-sfu.md)).
- Desempenho ruim se corrige na causa (encoder, codec, bug), nunca reduzindo resolução, fps ou bitrate (CLAUDE.md); a única exceção é a voz ter prioridade sobre a taxa da tela.
- Relatório automático ([ADR 0006](https://github.com/albistraction/dispeak/blob/main/docs/adr/0006-relatorio-automatico-de-qualidade.md)): só estatísticas (nunca imagem, som, IP ou candidato ICE), só com problema sustentado, com aviso e opção de desligar, um por transmissão, no máximo 5 por dia. Desde 2026-11-12 cobre também a falha ao abrir uma transmissão; desde 2026-12-02 a chamada presa reconectando, com limite próprio de 5 por dia.
- O projeto não contorna DRM: serviço protegido pode aparecer como tela preta.

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Compartilhar a tela ou a webcam | Botão de compartilhar na chamada | [compartilhar e assistir](../flows/compartilhar-e-assistir-transmissao.md) |
| Assistir a uma transmissão | Botão Assistir na grade | passo 4 de [compartilhar e assistir](../flows/compartilhar-e-assistir-transmissao.md) |
| Recuperar transmissão que caiu | Queda do SFU ou da rede | pendente (ver o [inventário](../_inventario.md)) |
| Relatório automático de qualidade | Travamento sustentado, falha ao abrir, chamada presa | [relatório automático](../flows/relatorio-automatico-de-qualidade.md) |

## Dados

[stream_quality_reports](../database/principal/transmissao/stream_quality_reports.md), [stream_quality_report_parts](../database/principal/transmissao/stream_quality_report_parts.md). A transmissão em si não é gravada.

## Integrações

- Cloudflare Realtime SFU (`CLOUDFLARE_SFU_APP_ID`/`SECRET`).
- E-mail do relatório pelo Resend (`QUALITY_REPORT_EMAIL`; sem caixa configurada, os relatórios esperam no banco).
- Captura nativa no app desktop (ver [desktop](desktop.md)).

Guia de transmissão: [docs/transmissao.md](https://github.com/albistraction/dispeak/blob/main/docs/transmissao.md).
