---
type: module
id: desktop
title: Apps desktop (Windows e Linux)
covers:
  - desktop/**
  - desktop-linux/**
  - frontend/app/concord-desktop.ts
  - frontend/app/desktop-capture-*.ts
  - frontend/app/workspace-client/desktop-*.ts
  - frontend/app/workspace-client/desktop-*.tsx
  - frontend/app/landing/landing-download.tsx
  - backend/Integrations/DesktopFeedService.cs
  - tests/desktop-*.test.mjs
  - tests/backend/DesktopFeedServiceTests.cs
owners: [albistraction]
---
# Apps desktop (Windows e Linux)

## O que faz

Oferece o Dispeak como programa instalado, com recursos que o navegador não dá.

O app de Windows (WPF + WebView2) abre a mesma página publicada e acrescenta captura nativa: áudio de um único jogo e a janela escolhida, codificados por hardware. Atualiza sozinho: a interface acompanha o deploy do frontend e o executável é atualizado a partir do manifesto do backend. Sem internet, mostra o motivo e tenta de novo. O app de Linux é escrito em Rust sobre Chromium ([ADR 0007](https://github.com/albistraction/dispeak/blob/main/docs/adr/0007-desktop-linux-em-rust.md)).

## Regras de negócio

- A descrição de cada commit vira a nota da versão que o usuário lê; deve ser em linguagem natural (CLAUDE.md).
- O áudio por processo exige Windows 10 build 20348 ou mais novo; jogos com tela cheia exclusiva ou anti-cheat que bloqueiam captura não são contornados.
- Captura e codificação nativas seguem o [ADR 0005](https://github.com/albistraction/dispeak/blob/main/docs/adr/0005-codificacao-nativa-da-tela-no-desktop.md).

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Instalar e atualizar o app | Download na página inicial; abrir o app | pendente (ver o [inventário](../_inventario.md)) |
| Compartilhar tela com captura nativa | Compartilhar tela dentro do app | pendente (ver o [inventário](../_inventario.md)) |

## Integrações

Feed do Velopack (`DESKTOP_FEED_URL`) servido pelo backend; workflow `desktop-release.yml` publica as versões. Detalhes: [desktop/README.md](https://github.com/albistraction/dispeak/blob/main/desktop/README.md), [desktop-linux/README.md](https://github.com/albistraction/dispeak/blob/main/desktop-linux/README.md), [desktop.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/desktop.md).
