---
type: module
id: comunidades
title: Comunidades (servidores, canais e cargos)
covers:
  - backend/Endpoints/ServerEndpoints.cs
  - backend/Endpoints/ChannelEndpoints.cs
  - backend/Endpoints/ServerRoleEndpoints.cs
  - backend/Data/Database.Communities.cs
  - backend/Data/Database.Roles.cs
  - backend/Domain/ServerProfile.cs
  - backend/Domain/ServerRoles.cs
  - frontend/app/workspace-client.tsx
  - frontend/app/workspace-client/server-*.tsx
  - frontend/app/workspace-client/server-*.ts
  - frontend/app/workspace-client/create-server-dialog.tsx
  - frontend/app/workspace-client/member-*.tsx
  - frontend/app/room-client/invite-message-embed.tsx
  - tests/create-server.test.mjs
  - tests/server-membership.test.mjs
  - tests/server-roles.test.mjs
  - tests/backend/ServerProfileRulesTests.cs
  - tests/backend/ServerRoleRulesTests.cs
owners: [albistraction]
---
# Comunidades (servidores, canais e cargos)

## O que faz

Organiza os grupos: cada servidor reúne membros, canais de texto e de voz e cargos.

Quem cria um servidor é o dono. O dono convida pessoas por link, cria e apaga canais (não há como renomear), edita o perfil do servidor (nome, descrição, ícone, banner, cor) e define cargos para os membros. Os membros veem a barra de servidores, a lista de canais e a lista de membros lado a lado (layout de comunidade permitido desde 2026-10-26, CLAUDE.md).

## Regras de negócio

- Num mesmo servidor não podem existir dois canais com o mesmo nome e o mesmo tipo (índice único `server_id, name, kind`).
- Convite vale 7 dias e pode ser reutilizado até expirar ([docs/agent-index/database.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/database.md)); se isso é intencional está em "Perguntas em aberto" do índice técnico ([unresolved.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/unresolved.md)).
- Nome de cargo com até 32 caracteres; cor em `#rrggbb` ou sem cor; cargos ordenados por posição. Sair do servidor remove os cargos da pessoa; apagar o servidor apaga os cargos (cargos de servidor, 2026-10-30).
- Membro pode sair do servidor (SF-1002).

## Fluxos

| Fluxo | Gatilho | Link |
|---|---|---|
| Criar servidor | Botão "+" na barra de servidores | pendente (ver o [inventário](../_inventario.md)) |
| Convidar e entrar por convite | Gerar link; abrir o link | [convite e entrada](../flows/convite-e-entrada-no-servidor.md) |
| Criar e gerenciar canais | Configurações do servidor | pendente (ver o [inventário](../_inventario.md)) |
| Cargos | Configurações do servidor → cargos | pendente (ver o [inventário](../_inventario.md)) |
| Sair do servidor | Menu do servidor | pendente (ver o [inventário](../_inventario.md)) |

## Dados

[community_servers](../database/principal/comunidades/community_servers.md), [server_members](../database/principal/comunidades/server_members.md), [server_invites](../database/principal/comunidades/server_invites.md), [community_channels](../database/principal/comunidades/community_channels.md), [server_roles](../database/principal/comunidades/server_roles.md), [server_member_roles](../database/principal/comunidades/server_member_roles.md).

## Integrações

Ícone e banner do servidor no Cloudflare R2 (ver [midia](midia.md)). Mudanças são avisadas em tempo real pelo canal do workspace (ver [plataforma](plataforma.md)).

## Histórico

| Quando | O quê | Origem |
|---|---|---|
| 2026-10-26 | Layout de comunidade permitido | CLAUDE.md |
| 2026-10-30 | Cargos de servidor | [arquitetura.md › Cargos](https://github.com/albistraction/dispeak/blob/main/.claude/docs/arquitetura.md) |
| 2026-12-06 | Botão de sair de comunidade | SF-1002 / PR #5 |
