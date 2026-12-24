---
type: flow
id: canal-de-tempo-real-do-workspace
title: Canal de tempo real do workspace
module: plataforma
entrypoints: ["abertura do app logado (cada aba)", "POST /api/workspace/signal-ticket", "WebSocket /ws/workspace", "eventos empurrados pelas rotas do backend"]
tables: []
confidence: alta
---
# Canal de tempo real do workspace

## Em uma frase

Cada aba logada mantém uma conexão permanente com o backend, por onde chegam avisos curtos de "algo mudou" (chamada privada, amizades, membros, cargos, menções, mensagem direta, quem está em cada sala de voz), para a tela se atualizar sem ficar perguntando ao servidor.

**Entrada:** a sessão logada · **Saída:** eventos em tempo real para todas as abas e aparelhos da pessoa
**Dispara por:** abrir o app logado; reconecta sozinho quando a rede volta ou a aba fica visível

## Visão geral

```mermaid
sequenceDiagram
  participant App as App (cada aba)
  participant API
  participant Hub as Hub do workspace (memória)
  App->>API: POST /api/workspace/signal-ticket
  API-->>App: ingresso de uso único (45 s)
  App->>Hub: WebSocket /ws/workspace?ticket=…
  loop a cada 15 s
    App->>Hub: heartbeat
    Hub-->>App: heartbeat_ack
  end
  Note over API,Hub: outra pessoa faz algo (ex.: aceita amizade)
  API->>Hub: push social_changed para os envolvidos
  Hub-->>App: {type: social_changed}
  App->>API: refaz o GET da parte que mudou
```

## Linha do tempo

### 1. Pedir o ingresso

O navegador não pode mandar o cookie de sessão numa conexão WebSocket de outro domínio com segurança, então primeiro pede, com o cookie, um ingresso aleatório de uso único que vale 45 segundos.

- **Entra:** cookie de sessão · **Lê:** [sessions](../database/principal/contas/sessions.md) (quem é)
- **Sai:** ingresso (guardado só em memória do backend)
- **Dá errado quando:** sem sessão → 401; excesso de pedidos → 429; demora mais de 8 s → a aba desiste e tenta de novo
- <details><summary>Código</summary>

  `backend/Endpoints/WorkspaceEndpoints.cs:13-18` · `WorkspaceRealtimeRegistry.CreateTicket` em `backend/Realtime/WorkspaceRealtime.cs:45-51` · `frontend/app/workspace-client.tsx:775`
  </details>

### 2. Abrir a conexão

O ingresso é trocado pela conexão e descartado na hora. A conexão fica registrada para a pessoa; uma mesma pessoa pode ter várias (uma por aba ou aparelho) e **todas** recebem os eventos.

- **Dá errado quando:** ingresso vencido, desconhecido ou já usado → 401; conexão não abre em 10 s → fecha e tenta de novo
- <details><summary>Código</summary>

  `backend/Endpoints/WorkspaceEndpoints.cs:20-24` · `backend/Realtime/WorkspaceRealtime.cs:60-109` · `frontend/app/workspace-client.tsx:778-786`
  </details>

### 3. Manter viva

A cada 15 segundos a aba manda `heartbeat` e o backend responde `heartbeat_ack`. Se passarem 45 segundos sem notícia do backend, a aba fecha a conexão e reconecta: alguns proxies deixam conexões "meio abertas" sem avisar.

- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:65-68`, `:788-797` · resposta em `backend/Realtime/WorkspaceRealtime.cs:95-96`
  </details>

### 4. Receber avisos e atualizar a tela

Quando uma rota do backend muda algo que interessa a outras pessoas, ela empurra um evento curto para elas. Quase todos dizem só "refaça o GET"; a presença de voz, a mensagem direta e as mudanças de perfil trazem o dado.

| Evento | Quem recebe | O que a tela faz | Emitido em |
|---|---|---|---|
| `call_changed` | as duas pontas de uma [chamada privada](chamada-privada.md) | recarrega a chamada ativa | `DirectEndpoints.cs:40`, `:51`, `:65` |
| `social_changed` | envolvidos num pedido de amizade ou conversa direta nova; amigos de quem mudou o status | recarrega amigos e conversas | `FriendEndpoints.cs:21`, `:32`, `:41`; `DirectEndpoints.cs:22` |
| `members_changed` | membros do servidor | recarrega a lista de membros | `ServerEndpoints.cs:73`, `:123`; `ProfileEndpoints.cs:50` |
| `channels_changed` | membros do servidor | recarrega as salas daquele servidor | `ServerEndpoints.cs`, `ChannelEndpoints.cs` |
| `server_removed` | quem foi removido do servidor | sai da voz e tira o servidor da barra | `ServerEndpoints.cs` |
| `roles_changed` | membros do servidor | recarrega membros e cargos, se for o servidor aberto | `ServerRoleEndpoints.cs:84`, `:93` |
| `profile_changed` | colegas de servidor, amigos, pedidos pendentes e as outras abas da pessoa | troca nome, foto, banner, bio e cor onde a pessoa aparece | `ProfileEndpoints.cs` (`PATCH /api/profile`) |
| `server_changed` | membros do servidor e quem editou | troca nome, ícone, banner, descrição e cor do servidor | `ServerEndpoints.cs` (`PATCH /api/servers/{serverId}`) |
| `mention_changed` | quem foi mencionado | recarrega notificações, toca som e mostra notificação do sistema | `ChannelEndpoints.cs:35`, `:58`; `DirectEndpoints.cs:86`, `:112` |
| `direct_message` | os dois participantes da conversa | sobe a conversa para o topo; toca som se não for a conversa aberta | `DirectEndpoints.cs:88` |
| `voice_roster_changed` | membros do servidor da sala | aplica quem entrou, saiu ou mudou de estado na sala de voz | `backend/Realtime/VoiceRosterBridge.cs:56` |

- **Sai:** atualização da parte da tela afetada
- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:708-726` · envio em `backend/Realtime/WorkspaceRealtime.cs:111-131`
  </details>

### 5. Reconectar

Uma queda deste canal não afeta outras pessoas, então não há nada a preservar: a aba pede um ingresso novo, reconecta com espera crescente e, ao voltar, **recarrega tudo por REST** (servidores, amigos, conversas, menções, presença de voz), porque eventos podem ter se perdido. Voltar a rede ou a aba ficar visível força a tentativa na hora.

- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:727-735` (resync), `:760-768` (tentativa imediata), `:797` (resync só em reconexão)
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Pessoa com várias abas | Todas recebem os mesmos eventos |
| Backend reinicia | As conexões caem, as abas reconectam e recarregam tudo |
| Mensagem desconhecida ou maior que 1 KB vinda do navegador | Ignorada |
| Mensagem nova de canal | Não passa por aqui: o chat aberto busca a cada 3 s ([enviar mensagem](enviar-mensagem.md)) |

## Efeitos colaterais

Nenhuma tabela é gravada. Guarda em memória do backend os ingressos e as conexões abertas. Este canal substituiu, em 2026-09-14, perguntas periódicas ao servidor (chamada privada a cada 1 s, amizades a cada 4 s, menções e presença de voz a cada 3 s), conforme o comentário em `frontend/app/workspace-client.tsx:694-700` e [unresolved.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/unresolved.md).

## Perguntas em aberto

- Com mais de uma réplica do backend, as conexões ficam na memória de cada uma e o envio não passa pelo Redis (o `WorkspaceRealtimeRegistry` não usa o backplane; procurei em `VoiceRealtimeBackplane.cs` e `ServiceRegistration.cs`). Suposição: um evento só chega a quem está conectado na mesma réplica que atendeu a ação. Confirmar se o deploy roda com uma réplica só.
