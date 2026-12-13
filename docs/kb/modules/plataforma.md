---
type: module
id: plataforma
title: Plataforma (página, configuração, tempo real e preferências)
covers:
  - frontend/worker/**
  - frontend/app/layout.tsx
  - frontend/app/runtime-config.ts
  - frontend/app/api-client.ts
  - frontend/app/legacy-storage.ts
  - frontend/app/overlay-utils.ts
  - frontend/app/bug-report.tsx
  - frontend/app/landing/**
  - frontend/app/ui/**
  - frontend/app/globals.css
  - frontend/app/workspace-client/app-*.ts
  - frontend/app/workspace-client/app-settings-sections.tsx
  - frontend/app/workspace-client/local-preferences.ts
  - frontend/app/workspace-client/use-app-preferences.ts
  - frontend/app/workspace-client/settings-layer.tsx
  - frontend/app/workspace-client/system-notifications.ts
  - backend/Program.cs
  - backend/Configuration/**
  - backend/Contracts/**
  - backend/Endpoints/EndpointSupport.cs
  - backend/Endpoints/SystemEndpoints.cs
  - backend/Endpoints/WorkspaceEndpoints.cs
  - backend/Endpoints/BugReportEndpoints.cs
  - backend/Realtime/WorkspaceRealtime.cs
  - backend/Integrations/EmailSender.cs
  - backend/Data/Database.cs
  - docker-compose.yml
  - railway.toml
  - backend/railway.toml
  - tests/runtime-config.test.mjs
  - tests/rendered-html.test.mjs
  - tests/realtime-resilience.test.mjs
  - tests/bug-report.test.mjs
  - tests/landing-route.test.mjs
  - tests/worker-version.test.mjs
  - tests/app-preferences.test.mjs
  - tests/local-preferences.test.mjs
  - tests/governance.test.mjs
owners: [albistraction]
---
# Plataforma (página, configuração, tempo real e preferências)

## O que faz

Sustenta o resto do app: publica a página, diz a ela onde está o backend, mantém o canal de avisos em tempo real e guarda as preferências de cada aparelho.

A página é servida pelo servidor do frontend (entrada em `frontend/worker/index.ts`; se roda no Railway ou como Cloudflare Worker está em aberto, ver [abrir o app](../flows/abrir-o-app.md)), que monta a política de segurança (CSP) e entrega a configuração de conexão a cada requisição. Cada aba aberta mantém um WebSocket com o backend por onde chegam mensagens novas, mudanças de servidor e presença. As preferências (tema, fonte, relógio, sons, atalhos, notificações do sistema) ficam só no navegador. Aqui também ficam a página inicial com download do app, os componentes visuais compartilhados, o botão "Reportar um bug" e a criação do banco na subida do backend.

## Regras de negócio

- Nenhum parâmetro de conexão fica fixo no frontend; a URL do backend é a variável de runtime `API_URL` ([ADR 0002](https://github.com/albistraction/dispeak/blob/main/docs/adr/0002-configuracao-de-conexao-em-runtime.md)).
- Toda origem nova (API, WebSocket, mídia) entra na CSP do servidor do frontend (`frontend/worker/index.ts`).
- Sem analytics nem dependência supérflua; a única exceção é o relatório de qualidade ([ADR 0006](https://github.com/albistraction/dispeak/blob/main/docs/adr/0006-relatorio-automatico-de-qualidade.md)).
- Interface em pt-BR acentuado, tema claro e escuro, ícones Remix Icon; nada copiado de outro produto (UI-08 em [rules.md](https://github.com/albistraction/dispeak/blob/main/docs/architecture/rules.md)).
- O schema do banco só cresce: comandos novos são acrescentados ao fim e nunca se edita um já publicado (DB-01).

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Abrir o app (configuração em runtime e canal do workspace) | Acessar a página | [abrir o app](../flows/abrir-o-app.md) · [canal de tempo real do workspace](../flows/canal-de-tempo-real-do-workspace.md) |
| Reportar um bug | Botão "Reportar um bug" | pendente (ver o [inventário](../_inventario.md)) |
| Subida do backend e criação do schema | Deploy ou reinício do backend | pendente (ver o [inventário](../_inventario.md)) |

## Dados

Todas as tabelas são criadas em `AppDatabase.InitializeAsync`. Preferências pessoais não vão ao banco.

## Integrações

Railway (dois serviços + PostgreSQL), Cloudflare Workers, Resend para e-mails, Redis/Valkey opcional. Detalhes: [deployment.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/deployment.md), [diagramas](https://github.com/albistraction/dispeak/blob/main/docs/diagrams/README.md).
