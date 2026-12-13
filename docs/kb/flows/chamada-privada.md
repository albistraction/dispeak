---
type: flow
id: chamada-privada
title: Chamada privada
module: social
entrypoints: ["botão de ligar na conversa direta", "POST /api/direct/{conversationId}/calls", "POST /api/private-calls/{callId}/accept|reject|end", "GET /api/private-calls/active", "fechar a aba (pagehide)", "expiração em 61 s"]
tables: [private_calls, direct_participants, friend_requests]
confidence: alta
---
# Chamada privada

## Em uma frase

Numa conversa direta entre **amigos**, uma pessoa liga para a outra; o telefone toca por até 60 segundos, a outra atende ou recusa, e a conversa de voz usa a mesma conexão das salas de voz, com a conversa direta como "sala".

**Entrada:** a conversa direta · **Saída:** chamada atendida (voz conectada), recusada, encerrada ou expirada
**Dispara por:** botão de ligar; atender, recusar ou desligar; fechar a aba; o relógio de 60 s

## Visão geral

```mermaid
sequenceDiagram
  actor A as Quem liga
  actor B as Quem recebe
  participant API
  participant Banco
  participant WS as Canal do workspace
  A->>API: POST /api/direct/{conversa}/calls
  API->>Banco: são amigos? encerra chamada anterior de A, grava ringing
  API->>WS: call_changed (A e B)
  WS-->>B: toca "call-ring" + notificação do sistema
  A->>A: já conecta a voz na sala da conversa
  alt B atende
    B->>API: POST /api/private-calls/{id}/accept
    API->>Banco: accepted
    B->>B: conecta a voz na mesma sala
  else B recusa
    B->>API: .../reject
  else ninguém atende em 60 s
    API->>Banco: ended (expirada)
  end
  API->>WS: call_changed (A e B)
```

## Linha do tempo

### 1. Ligar

Só dá para ligar para alguém que é **amigo** (pedido de amizade aceito) e participa da conversa. Ligar encerra qualquer chamada anterior de quem liga que ainda esteja tocando ou em andamento, para cada pessoa ter uma chamada ativa por vez. Quem liga já entra na voz da conversa enquanto espera.

- **Entra:** conversa · **Lê:** [direct_participants](../database/principal/social/direct_participants.md), [friend_requests](../database/principal/social/friend_requests.md)
- **Grava:** [private_calls](../database/principal/social/private_calls.md) (chamadas anteriores de quem liga → `ended`; nova → `ringing`)
- **Sai:** 201 com a chamada; `call_changed` para os dois ([canal do workspace](canal-de-tempo-real-do-workspace.md))
- **Dá errado quando:** não são amigos, conversa inexistente ou de outras pessoas → 404 "Conversa privada não encontrada."
- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:1682-1694` · `backend/Endpoints/DirectEndpoints.cs:34-56` · `AppDatabase.CreatePrivateCallAsync` em `backend/Data/Database.Direct.cs:175-208`
  </details>

### 2. Tocar

Ao receber `call_changed`, as duas pontas buscam a chamada ativa. Quem recebe ouve o toque `call-ring` e, se permitido, vê uma notificação do sistema; quem liga ouve `call-outgoing`.

- **Lê:** [private_calls](../database/principal/social/private_calls.md) (chamada `ringing` ou `accepted` mais recente da pessoa)
- <details><summary>Código</summary>

  `backend/Endpoints/DirectEndpoints.cs:26-32` · `backend/Data/Database.Direct.cs:210-219` · sons e notificação `frontend/app/workspace-client.tsx:841-842`
  </details>

### 3. Atender ou recusar

Só quem **recebe** pode atender ou recusar, e só enquanto toca. Ao atender, a voz conecta na mesma sala da conversa ([entrar na chamada](entrar-na-chamada-de-voz.md)); ao recusar, a chamada termina para os dois.

- **Grava:** [private_calls](../database/principal/social/private_calls.md) (`accepted` + `answered_at`, ou `rejected` + `ended_at`)
- **Sai:** `call_changed` para os dois
- **Dá errado quando:** a chamada já foi respondida, expirou ou foi cancelada → 409 "Esta chamada já foi respondida ou encerrada."
- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:1696-1715` · `backend/Endpoints/DirectEndpoints.cs:58-67` · `AppDatabase.UpdatePrivateCallAsync` em `backend/Data/Database.Direct.cs:253-272`
  </details>

### 4. Expirar sem resposta

Ao criar a chamada, o backend agenda uma checagem para 61 segundos depois: se ainda estiver tocando, vira `ended` e os dois são avisados. A mesma limpeza acontece sempre que alguém consulta a chamada ativa. Esse agendamento substituiu, em 2026-09-14, o efeito colateral das consultas periódicas que existiam antes.

- **Grava:** [private_calls](../database/principal/social/private_calls.md) (`ringing` com mais de 60 s → `ended`)
- **Dá errado quando:** o backend reinicia nesses 61 s → a checagem agendada se perde; a chamada só expira na próxima consulta
- <details><summary>Código</summary>

  `backend/Endpoints/DirectEndpoints.cs:41-54` · `backend/Data/Database.Direct.cs:231-251`
  </details>

### 5. Desligar

Qualquer uma das duas pontas encerra. Fechar a aba também encerra (por um envio de última hora do navegador), exceto quando o navegador só "congela" a página para voltar depois.

- **Grava:** [private_calls](../database/principal/social/private_calls.md) (`ended` + `ended_at`) · **Sai:** `call_changed`
- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:1717-1720`, `:845-860` · `backend/Data/Database.Direct.cs:253-272`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Quem liga liga de novo para outra pessoa | A primeira chamada é encerrada antes |
| Ninguém atende | Encerrada em cerca de 61 s |
| As duas pessoas deixam de ser amigas | Novas ligações dão 404; uma chamada em andamento continua |
| Aba fechada no meio da chamada | Encerra para os dois |

## Efeitos colaterais

Grava e atualiza `private_calls`; envia `call_changed`; a voz em si passa direto entre os dois navegadores, nunca pelo backend. A "sala" da chamada é a própria conversa direta: o progresso do catálogo e os relatórios de qualidade dessa chamada usam o id da conversa como `room_id`.

## Perguntas em aberto

- Ao ligar, só as chamadas anteriores de **quem liga** são encerradas; se quem recebe já estiver em outra chamada privada, ele recebe a nova tocando mesmo assim. É o comportamento desejado?
