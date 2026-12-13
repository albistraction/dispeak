---
type: flow
id: entrar-na-chamada-de-voz
title: Entrar na chamada e conectar a voz
module: voz
entrypoints: ["clique num canal de voz", "atender chamada privada", "convite de sala de voz", "POST /api/calls/{roomId}/signal-ticket", "GET /api/calls/{roomId}/ice-servers", "WebSocket /ws/calls/{roomId}", "POST /api/voice/{channelId}/presence"]
tables: [community_channels, server_members, direct_participants, friend_requests, voice_presence]
confidence: media
---
# Entrar na chamada e conectar a voz

## Em uma frase

Ao entrar num canal de voz (ou numa chamada privada), o navegador liga o microfone, pede ao backend um ingresso e os servidores de apoio de rede, abre a sinalização e conecta o áudio **direto** com cada participante; o backend só apresenta as pessoas umas às outras e nunca recebe o som.

**Entrada:** a sala (canal de voz ou conversa direta) e o microfone · **Saída:** voz conectada com todos da sala, presença visível para os membros
**Dispara por:** clique no canal de voz, atender uma chamada privada, abrir um convite de sala de voz

## Visão geral

```mermaid
sequenceDiagram
  actor Pessoa
  participant N as Navegador
  participant API
  participant Sinal as Sinalização (WebSocket)
  participant P as Outros participantes
  Pessoa->>N: entra no canal de voz
  N->>N: liga o microfone + supressão de ruído (local)
  N->>API: POST /api/calls/{sala}/signal-ticket
  API-->>N: ingresso (45 s), sessão, STUN/TURN temporário
  N->>Sinal: abre /ws/calls/{sala}?ticket=…
  Sinal-->>N: signal_ready (quem já está na sala)
  Sinal-->>P: peer_joined
  N->>Sinal: offer / ice_candidate (para cada par)
  Sinal->>P: repassa
  P->>Sinal: answer / ice_candidate
  Sinal->>N: repassa
  N-->>P: áudio direto (WebRTC P2P), sem passar pelo backend
```

## Linha do tempo

### 1. Ligar o microfone

O navegador pede o microfone e monta, **dentro do próprio navegador**, o tratamento escolhido (supressão de ruído RNNoise/GTCRN, gate de voz ou o filtro do navegador). Se o tratamento não carregar, usa o áudio cru com o filtro do navegador. Nada disso passa pelo backend (regra não negociável desde 2026-10-29).

- **Entra:** dispositivo e preferências de voz · **Sai:** faixa de áudio pronta para enviar
- **Dá errado quando:** permissão negada ou sem HTTPS → sem voz, com aviso; o navegador bloqueia o áudio → "O navegador bloqueou a voz. Clique novamente em Ativar voz."
- <details><summary>Código</summary>

  `enableMic` em `frontend/app/room-client.tsx:4885-4915` · cadeia de tratamento `frontend/app/room-client/voice-chain.ts`
  </details>

### 2. Pedir o ingresso e a configuração de rede

Só entra quem tem acesso à sala: **membro do servidor** de um canal de **voz**, ou participante de uma conversa direta com quem é **amigo**. O backend devolve um ingresso de uso único (45 s), o identificador da sessão de voz e a lista de servidores STUN e TURN. O TURN é uma credencial **temporária** da Cloudflare, para quando a conexão direta falha (rede corporativa, CGNAT). Nada disso fica fixo no frontend ([ADR 0002](https://github.com/albistraction/dispeak/blob/main/docs/adr/0002-configuracao-de-conexao-em-runtime.md)). Quem entra pelo app desktop derruba a sessão de voz da mesma conta aberta no navegador, e vice-versa (nunca entre abas da mesma plataforma).

- **Entra:** sala, plataforma (`web`/`desktop`), sessão anterior (numa retomada)
- **Lê:** [community_channels](../database/principal/comunidades/community_channels.md) + [server_members](../database/principal/comunidades/server_members.md), ou [direct_participants](../database/principal/social/direct_participants.md) + [friend_requests](../database/principal/social/friend_requests.md)
- **Sai:** `{ticket, sessionId, iceServers, turnConfigured, turnExpiresAt}`
- **Dá errado quando:** sem acesso → 404 "Chamada não encontrada."; a sessão anterior ainda está fechando → 409 com "tente de novo em 1 s"; mais de 30 pedidos por minuto → 429; TURN não configurado → só STUN (funciona na maioria das redes)
- <details><summary>Código</summary>

  `backend/Endpoints/VoiceEndpoints.cs:48-73` · acesso `AppDatabase.CanAccessCallAsync` em `backend/Data/Database.Direct.cs:92-103` · `frontend/app/room-client.tsx:1650-1666` · TURN `backend/Integrations/CloudflareTurnService.cs`
  </details>

### 3. Abrir a sinalização

O navegador abre o WebSocket com o ingresso. O backend confere o ingresso (sala certa, não vencido, não usado), registra a sessão e responde `signal_ready` com **quem já está na sala** (nome, mudo, transmitindo, o que está anunciado) e o estado da sessão sincronizada de vídeo, se houver. Só aqui a chamada aparece como "conectada". Os outros recebem `peer_joined`. Com mais de uma réplica do backend, a sessão e as mensagens passam pelo Redis para pessoas em réplicas diferentes se encontrarem.

- **Entra:** ingresso · **Sai:** `signal_ready` para quem entra; `peer_joined` para os demais
- **Dá errado quando:** ingresso inválido → 401; backend encerrando → 503 (ver [reconexão](reconexao-da-chamada.md))
- <details><summary>Código</summary>

  `VoiceSignalingRegistry.AcceptAsync` em `backend/Realtime/VoiceSignaling.cs:582-598`, entrada e `signal_ready` em `:753-835` · tratamento no navegador `frontend/app/room-client.tsx:2321-2380`
  </details>

### 4. Conectar o áudio com cada participante

Para cada pessoa da sala, os navegadores trocam pela sinalização a descrição da conexão (offer/answer) e os caminhos de rede possíveis (ICE). O backend só **repassa** essas mensagens ao destinatário, acrescentando quem enviou; não as grava. Os dois lados combinam quem cede em caso de oferta simultânea. Cada par abre também um canal de dados `concord-control` por onde passam votação de pausa, sincronia de vídeo, chave de cifra da transmissão e pedidos de relatório, sem passar pelo backend. O áudio vai em Opus direto entre os navegadores (malha P2P): cada pessoa envia uma cópia para cada outra, por isso a malha é pensada para grupos pequenos.

- **Sai:** conexões WebRTC P2P com cada participante
- **Dá errado quando:** nenhum caminho de rede funciona e não há TURN → sem áudio com aquela pessoa; a reconexão tenta de novo
- <details><summary>Código</summary>

  repasse `backend/Realtime/VoiceSignaling.cs:1457-1480` · `offerToPeer` em `frontend/app/room-client.tsx:2638`, canal de dados `:2717`, `:2957`, papel educado/impolido `:2581`
  </details>

### 5. Mostrar a presença na sala

Quem está em cada sala, mudo, com o som desligado, transmitindo ou falando aparece na lista de membros de todos do servidor pelo evento `voice_roster_changed` ([canal do workspace](canal-de-tempo-real-do-workspace.md)). A fonte de verdade é a memória da sinalização; uma cópia vai à tabela `voice_presence` (em canais de servidor, não em chamadas privadas), apagada quando a pessoa sai ou fica 10 s sem atualizar.

- **Grava:** [voice_presence](../database/principal/voz/voice_presence.md) (uma linha por pessoa, uma sala por vez)
- **Sai:** `voice_roster_changed` aos membros do servidor
- <details><summary>Código</summary>

  `frontend/app/workspace-client.tsx:1231` · `backend/Endpoints/VoiceEndpoints.cs:173-220` · `AppDatabase.UpsertVoicePresenceAsync` em `backend/Data/Database.Communities.cs:254-300` · `backend/Realtime/VoiceRosterBridge.cs:56`
  </details>

### 6. Sair

Sair da sala (ou fechar a aba) fecha as conexões, avisa os outros (`peer_left`) e apaga a presença. Uma **queda** de rede é diferente: o backend segura a vaga por até 75 s para a mesma sessão voltar sem os outros perceberem ([reconexão](reconexao-da-chamada.md)).

- **Grava:** apaga de [voice_presence](../database/principal/voz/voice_presence.md) · **Sai:** `peer_left`
- <details><summary>Código</summary>

  `backend/Realtime/VoiceSignaling.cs:1138-1139` (peer_left), `:55` (75 s) · saída por beacon `frontend/app/workspace-client.tsx:924`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Chamada privada | A "sala" é a conversa direta; exige que os dois sejam amigos ([chamada privada](chamada-privada.md)) |
| Mesma conta entra pelo app desktop | A sessão do navegador é derrubada (código 4011) |
| Rede restritiva sem TURN configurado | A conexão direta pode falhar; com TURN, o tráfego é repassado pela Cloudflare, ainda cifrado |
| Backend reiniciando | Avisa `server_draining` e a chamada reconecta sozinha |
| Canal apagado durante a chamada | O backend fecha a sala para todos |

## Efeitos colaterais

Grava `voice_presence`; guarda em memória (ou no Redis, com várias réplicas) ingressos, sessões e a sala; eventos `peer_joined`, `peer_left` e `voice_roster_changed`; contadores de sinalização. **Nunca** grava SDP, ICE, áudio ou IP. Na voz P2P os participantes podem ver o IP uns dos outros (limite documentado no README do repositório).

## Perguntas em aberto

- A linha do tempo do navegador (passos 1 e 4) foi resumida dos pontos de entrada de `frontend/app/room-client.tsx` (8 mil linhas), não lida de ponta a ponta; por isso a confiança é média. O detalhe técnico está em [media-and-webrtc.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/media-and-webrtc.md).
- Não há limite de participantes por sala no backend (procurei limite de sala em `VoiceSignaling.cs`, sem achar). Qual é o tamanho de grupo esperado antes de a malha P2P pesar demais?
