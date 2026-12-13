---
type: flow
id: convite-e-entrada-no-servidor
title: Convidar e entrar por convite
module: comunidades
entrypoints: ["botão copiar convite (servidor ou sala de voz)", "convidar amigo (envia o link por mensagem direta)", "POST /api/servers/{serverId}/invites", "link #invite=", "GET /api/invites/{token}/preview", "POST /api/invites/{token}/accept"]
tables: [server_invites, server_members, community_servers, community_channels]
confidence: alta
---
# Convidar e entrar por convite

## Em uma frase

Um membro do servidor gera um link de convite válido por 7 dias; quem abre o link vê uma prévia do servidor, confirma e vira membro, e, se o convite for de uma sala de voz, já entra na chamada.

**Entrada:** o servidor (e, opcionalmente, a sala de voz) · **Saída:** a pessoa convidada passa a ser membro; os demais membros veem a lista atualizada
**Dispara por:** "copiar convite" no servidor ou na sala de voz, ou "convidar amigo"; do outro lado, abrir o link

## Visão geral

```mermaid
sequenceDiagram
  actor Membro
  actor Convidado
  Membro->>App: copiar convite
  App->>API: POST /api/servers/{id}/invites
  API->>Banco: é membro? grava server_invites (7 dias)
  API-->>App: código de 8 caracteres
  App-->>Membro: link …#invite=CODIGO[&channel=SALA] na área de transferência
  Convidado->>App: abre o link (logado)
  App->>API: GET /api/invites/{codigo}/preview
  API->>Banco: convite válido? dados do servidor e da sala
  API-->>App: prévia (nome, ícone, membros, quem está na sala)
  Convidado->>App: confirma
  App->>API: POST /api/invites/{codigo}/accept
  API->>Banco: grava server_members
  API->>Membros: members_changed (tempo real)
  App->>App: abre o servidor (e entra na sala de voz)
```

## Linha do tempo

### 1. Gerar o convite

Qualquer **membro** do servidor pode gerar convites, não só o dono. Cada clique gera um código novo de 8 caracteres num alfabeto sem letras e números parecidos (sem 0/O, 1/l/I), escolhido para o link ficar curto; o banco guarda só o hash. O link leva o código depois do `#` e, no convite de sala de voz, também a sala.

Há duas formas: **copiar o link** (vai para a área de transferência, com o aviso "Convite do servidor copiado" ou "Convite da sala de voz copiado") ou **convidar um amigo**, que abre (ou reaproveita) a conversa direta com ele e manda o link como mensagem.

- **Entra:** servidor · **Lê:** [server_members](../database/principal/comunidades/server_members.md) (quem pede é membro?)
- **Grava:** [server_invites](../database/principal/comunidades/server_invites.md) (`expires_at` = agora + 7 dias)
- **Sai:** código e validade; o link montado no navegador
- **Dá errado quando:** quem pede não é membro → 404; falha ao copiar → "Não foi possível copiar o link automaticamente."
- <details><summary>Código</summary>

  `backend/Endpoints/ServerEndpoints.cs:57-63` · `AppDatabase.CreateServerInviteAsync` em `backend/Data/Database.Social.cs:188-200` · código em `backend/Services/PasswordHasher.cs:27-34` · tela `frontend/app/workspace-client.tsx:1380-1389` (copiar), `:1419-1429` (convidar amigo)
  </details>

### 2. Abrir o link e ver a prévia

Quando o app carrega com `#invite=` no endereço, ele pede a prévia antes de qualquer coisa: nome, descrição, ícone, banner e número de membros do servidor e, se o convite for de sala de voz, o nome da sala e quem está nela agora. A pessoa precisa estar logada.

- **Entra:** código (8 a 200 caracteres) e sala opcional · **Lê:** [server_invites](../database/principal/comunidades/server_invites.md), [community_servers](../database/principal/comunidades/community_servers.md), [server_members](../database/principal/comunidades/server_members.md) (contagem), [community_channels](../database/principal/comunidades/community_channels.md) (só sala de voz do mesmo servidor); quem está na sala vem da presença em memória da sinalização
- **Sai:** prévia do servidor
- **Dá errado quando:** convite vencido ou inexistente → 404 "Convite inválido ou expirado." e o código sai do endereço; sala que não é de voz ou de outro servidor → prévia sem a sala
- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:461-474` · `backend/Endpoints/ServerEndpoints.cs:77-90` · `AppDatabase.PreviewServerInviteAsync` em `backend/Data/Database.Social.cs:202-233`
  </details>

### 3. Aceitar

Ao confirmar, a pessoa vira membro. Se já era, nada muda (a entrada é ignorada sem erro). O convite **não é consumido**: continua valendo para outras pessoas até vencer. Os membros do servidor recebem o aviso `members_changed` pelo canal de tempo real e recarregam a lista de membros.

- **Lê:** [server_invites](../database/principal/comunidades/server_invites.md) · **Grava:** [server_members](../database/principal/comunidades/server_members.md)
- **Sai:** `{serverId}`; evento `members_changed` aos membros ([canal do workspace](canal-de-tempo-real-do-workspace.md))
- **Dá errado quando:** convite venceu entre a prévia e o aceite → 404 e a mensagem "Este convite não é mais válido."
- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:426-445` · `backend/Endpoints/ServerEndpoints.cs:65-75` · `AppDatabase.AcceptServerInviteAsync` em `backend/Data/Database.Social.cs:235-248` · recarga em `frontend/app/workspace-client.tsx:712`
  </details>

### 4. Abrir o servidor (e a sala)

O app recarrega a lista de servidores e, se o convite era de sala de voz, abre o servidor e já pede a entrada na chamada ([entrar na chamada](entrar-na-chamada-de-voz.md)). Cancelar a prévia só limpa o código do endereço.

- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:434-440`, `:447-450`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Convidado já é membro | Aceite funciona sem erro; nada muda no banco |
| Link aberto por quem não está logado | Suposição: o `#invite=` fica no endereço durante o login e a prévia aparece depois de entrar (a página inicial é pulada quando há `#invite=`, `frontend/app/landing/landing-route.ts:3`); não confirmado de ponta a ponta |
| Link com mais de 7 dias | 404 "Convite inválido ou expirado." |
| Servidor apagado | Os convites somem junto (cascata) e o link dá 404 |
| Mesmo link usado por várias pessoas | Todas entram até o link vencer |

## Efeitos colaterais

Grava `server_invites` e `server_members`; envia `members_changed` pelo canal do workspace; no "convidar amigo", também cria a conversa direta e uma [mensagem](enviar-mensagem.md) com o link.

## Perguntas em aberto

- Convite reutilizável e gerável por qualquer membro é intencional? Não há como revogar um convite antes de 7 dias (não achei rota de exclusão em `ServerEndpoints.cs`). Isso já é apontado em [unresolved.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/unresolved.md).
- Convites vencidos ficam na tabela; não achei limpeza (busquei `DELETE FROM server_invites` em `backend/`).
