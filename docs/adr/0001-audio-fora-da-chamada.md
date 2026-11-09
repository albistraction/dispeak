# 0001 — "Nenhuma mídia no backend" vale para a mídia da chamada

- Status: aceita
- Data: 2026-11-01
- Decidido por: dono do projeto
- Regras afetadas: ARQ-01

## Contexto

O `CLAUDE.md` dizia que o backend "nunca vê nem persiste mídia nenhuma — nem
vídeo, tela ou webcam, nem áudio, sem exceções". O código tem dois fluxos de
áudio que passam pelo backend e que não são a chamada:

- **Nota de voz do chat**: o navegador grava, envia por `POST /api/media/upload`
  e o backend grava no R2 (`backend/Integrations/CloudflareR2Service.cs:75-76` reconhece
  `audio/webm` e `audio/ogg`).
- **Clipes do soundboard (MyInstants)**: servidos por `GET /api/media/proxy`
  (`backend/Integrations/MediaProxyService.cs:23` aceita `audio/mpeg`).

A regra, lida ao pé da letra, mandaria remover os dois (auditoria P-08).

## Alternativas

1. Remover os dois fluxos: cumpre o texto e perde as notas de voz e o soundboard.
2. Manter o texto e registrar exceção por exceção: a regra fica dizendo "sem
   exceções" e tendo exceções.
3. Restringir a regra ao que ela protege: o áudio e o vídeo **da chamada em
   tempo real**.

## Decisão

Opção 3. O backend nunca recebe, processa nem retransmite a mídia da chamada
(microfone, webcam, tela, áudio da tela), sem exceções, e a supressão de ruído
continua só no navegador. Anexos que a pessoa decide publicar no chat
(imagem, GIF, figurinha, nota de voz gravada) e clipes do soundboard podem
passar pelo backend para o R2 ou pelo proxy com defesa SSRF.

## Consequências

- `CLAUDE.md` e ARQ-01 reescritos com esta data.
- `tests/noise-suppression-ui.test.mjs` continua impedindo a volta do
  round-trip de aprimoramento de voz da chamada.
- Um fluxo novo que envie áudio ou vídeo **ao vivo** ao backend (gravação de
  chamada, transcrição no servidor, mixagem) continua exigindo um ADR novo.
