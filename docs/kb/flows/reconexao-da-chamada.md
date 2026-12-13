---
type: flow
id: reconexao-da-chamada
title: Reconexão da chamada e reinício do backend
module: voz
entrypoints: ["queda do WebSocket /ws/calls/{roomId}", "mensagem server_draining", "POST /api/calls/{roomId}/signal-ticket?resumeSessionId=", "vigia de chamada presa (navegador)", "job VoiceSignalingHostedService"]
tables: [voice_presence, stream_quality_reports]
confidence: media
---
# Reconexão da chamada e reinício do backend

## Em uma frase

Quando a sinalização cai (rede oscilou, aba dormiu, backend reiniciando), o navegador tenta voltar **com a mesma sessão** enquanto o backend guarda a vaga por até 75 s sem avisar os outros. Assim a voz, que corre direto entre os navegadores, continua tocando, e ninguém vê a pessoa "sair e entrar".

**Entrada:** a sessão de voz confirmada antes da queda · **Saída:** a mesma sessão retomada, ou uma sessão nova com a malha refeita
**Dispara por:** queda do WebSocket de sinalização, aviso `server_draining` num deploy, vigia de "chamada presa" no navegador

## Visão geral

```mermaid
sequenceDiagram
  participant N as Navegador
  participant API
  participant Sinal as Sinalização
  participant P as Outros participantes
  Note over N,Sinal: o WebSocket cai (ou o backend manda server_draining e fecha com 4009)
  Sinal->>Sinal: guarda a vaga "adormecida" por 75 s, sem peer_left
  N-->>P: a voz P2P continua tocando
  N->>API: POST signal-ticket?resumeSessionId=<sessão>
  alt vaga ainda guardada
    API-->>N: ingresso com a MESMA sessão
    N->>Sinal: reabre o WebSocket
    Sinal-->>N: signal_ready (retomada)
    N->>N: mantém os pares vivos, descarta só os mortos
  else sessão antiga ainda fechando
    API-->>N: 409, tente de novo em 1 s
  else vaga expirou (4010) ou sessão perdida (4012)
    N->>API: novo ingresso, sessão nova
    Sinal-->>P: peer_left (antiga) + peer_joined (nova)
    N->>N: refaz a malha e republica a tela
  end
```

## Linha do tempo

### 1. A sinalização cai

O WebSocket da chamada fecha. A voz e a tela **não** dependem dele depois de conectadas: ele é só o canal de controle para entrar e sair. Por isso o navegador **não** derruba as conexões com os outros participantes. Ele mostra "Reconectando…" e só desmonta a malha se ficar **um minuto** sem conseguir reabrir a sinalização ("Sem conexão com a chamada há mais de um minuto."). Do lado do backend, a sessão vira **adormecida**: a vaga fica guardada por 75 s e os outros **não** recebem `peer_left`.

- **Entra:** código de fechamento do WebSocket · **Sai:** estado "Reconectando…" na UI
- <details><summary>Código</summary>

  prazo de 75 s `LingerGraceSeconds` em `backend/Realtime/VoiceSignaling.cs:55` · desmontagem após 60 s `SIGNALING_RECONNECT_GRACE_MS` em `frontend/app/room-client.tsx:119` e `:1514-1523` · `shouldTeardownAfterSignalingLoss` em `frontend/app/room-client/connection-recovery.ts:99`
  </details>

### 2. Tentar de novo, retomando a mesma sessão

O navegador pede um ingresso novo informando a sessão anterior (`resumeSessionId`), com espera crescente entre tentativas e uma variação aleatória para que todos não voltem no mesmo instante. O backend **reivindica a vaga** de forma atômica, valendo mesmo com várias réplicas (pelo Redis). Assim, dois pedidos simultâneos nunca ganham a mesma sessão. Se a sessão antiga ainda consta como ativa (o navegador percebeu a queda antes do backend), a resposta é 409 com "tente de novo em 1 s", e o navegador tenta a **mesma** sessão outra vez em vez de criar uma paralela.

- **Entra:** sala, `resumeSessionId`, plataforma · **Sai:** ingresso com a mesma sessão, ou 409 (tentar de novo), ou ingresso de sessão nova se a vaga sumiu
- **Dá errado quando:** mais de 30 ingressos por minuto → 429 (espera 5 s); sem acesso à sala → 404 e a pessoa sai da chamada
- <details><summary>Código</summary>

  `CreateTicketAsync` em `backend/Realtime/VoiceSignaling.cs:343-395` · `backend/Endpoints/VoiceEndpoints.cs:48-73` · espera `computeBackoffDelayMs` em `frontend/app/room-client/connection-recovery.ts:67` · decisão sobre a falha do ingresso `classifyTicketFailure` (`:255-264`)
  </details>

### 3. Reabrir a sinalização

Com o ingresso, o navegador reabre o WebSocket. Se a vaga ainda está na **mesma réplica**, o backend troca o socket velho pelo novo. Se está em **outra réplica**, transfere a posse da sessão para a réplica nova e avisa a antiga para esquecer a vaga sem anunciar saída. Em ambos os casos responde `signal_ready`. O navegador compara a sessão recebida com a última **confirmada**: se é a mesma, é uma retomada, e ele mantém os pares vivos e descarta só os que morreram.

- **Sai:** `signal_ready` de retomada; nenhum `peer_left`/`peer_joined` para os outros
- **Dá errado quando:** a vaga expirou entre o ingresso e a abertura → fecha com **4010** "Retomada expirada"
- <details><summary>Código</summary>

  retomada na mesma réplica `backend/Realtime/VoiceSignaling.cs:700-717`, entre réplicas `:735-760` · `decideSessionResumption` em `frontend/app/room-client/connection-recovery.ts:169` · `signal_ready` no navegador `frontend/app/room-client.tsx:2321-2380`
  </details>

### 4. Quando não dá para retomar: sessão nova

Os códigos **4010** (retomada expirada) e **4012** (a sessão sumiu do registro global, por exemplo depois de uma oscilação do Redis) obrigam a começar uma sessão nova. O navegador fecha as conexões antigas (guardando a intenção de reconectar), pede um ingresso sem `resumeSessionId` e entra de novo. Os outros veem `peer_left` e `peer_joined`, e a malha é renegociada. Se a pessoa estava transmitindo a tela, a transmissão é **republicada** para a sessão nova.

- **Sai:** sessão nova; malha refeita; tela republicada
- <details><summary>Código</summary>

  `FRESH_SESSION_CLOSE_CODES` e `closeCodeForcesFreshSession` em `frontend/app/room-client/connection-recovery.ts` · `SessionLostCloseCode = 4012` em `backend/Realtime/VoiceSignaling.cs:88` · `republishScreenForNewSession` em `frontend/app/room-client.tsx:4110` (chamado em `:2377`)
  </details>

### 5. Reinício gracioso do backend (deploy)

Quando o backend vai parar, ele deixa de aceitar sinalizações novas (responde 503), envia `server_draining` a todos os conectados, espera 3 s e fecha cada socket com o código **4009**. O navegador recebe o 4009 e volta pelo caminho de retomada (passo 2), normalmente em outra instância que já subiu. Para quem está na chamada, o deploy aparece no máximo como um "Reconectando…" curto.

- **Sai:** `server_draining`, depois fechamento 4009
- <details><summary>Código</summary>

  `PrepareForShutdownAsync` em `backend/Realtime/VoiceSignaling.cs:562-580` · registrado como `VoiceSignalingHostedService` em `backend/Configuration/ServiceRegistration.cs:75` · navegador `frontend/app/room-client.tsx:2445-2452`
  </details>

### 6. Vigia de "chamada presa"

A cada poucos segundos, o navegador confere se a chamada está presa e, se estiver, **recomeça do zero** (sessão nova). Ele age quando:
- a sinalização está fora há mais de 90 s;
- uma tentativa está parada na mesma fase há mais de 30 s;
- o socket está aberto, mas o backend não confirma a sessão há mais de 60 s.

Ele não age sem rede (espera o evento "online") nem mais de uma vez a cada 90 s, para não entrar em laço.

- <details><summary>Código</summary>

  `shouldHardResetVoice` e prazos `HARD_RESET_*` em `frontend/app/room-client/connection-recovery.ts:266-310` · chamada em `frontend/app/room-client.tsx:1912`
  </details>

### 7. Mostrar o estado e relatar a chamada presa

O estado geral da chamada combina a sinalização e as conexões com cada pessoa: offline, aguardando, conectando, reconectando, conectada, instável ("Conexão instável", quando parte dos pares falha) ou falhou. Cada participante também tem o próprio estado. Durante o problema, o navegador registra uma **linha do tempo da reconexão**: só fases, códigos e contagens, nunca IP, candidato ICE, SDP ou token. Se a chamada ficou presa por **45 s ou mais** ou precisou do reinício do vigia, ao voltar ela vira um [relatório automático de conexão](relatorio-automatico-de-qualidade.md), com o mesmo aviso e opt-out.

- **Grava:** [stream_quality_reports](../database/principal/transmissao/stream_quality_reports.md) (tipo `connection`, via o fluxo de relatório)
- <details><summary>Código</summary>

  `aggregateCallStatus` e `perPeerStatus` em `frontend/app/room-client/connection-recovery.ts` · rótulos em `frontend/app/room-client/call-connection-state.ts:108-110` · episódio e envio `observeConnectionEpisode` em `frontend/app/room-client.tsx:3376-3402` · limiar `CONNECTION_REPORT_MIN_SECONDS = 45` em `frontend/app/room-client/connection-report.ts:10,91-94`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Mesma conta entra pela outra plataforma (web ↔ desktop) | Fecha com 4011; **não** reconecta, a sessão passou para a outra plataforma |
| A pessoa saiu de propósito durante o problema | O episódio é descartado e não vira relatório |
| Sem rede no computador | O vigia espera o evento "online"; a malha cai depois de 1 min sem sinalização |
| A presença na lista de membros | [voice_presence](../database/principal/voz/voice_presence.md) é apagada se a pessoa ficar 10 s sem atualizar; volta na retomada |

## Efeitos colaterais

Contadores de sinalização no backend (retomada local, retomada expirada, 409 de retomada), visíveis ao administrador; registro nos logs do servidor. Nenhum dado de mídia é gravado.

## Perguntas em aberto

- A sessão adormecida guarda a vaga por 75 s, mas o navegador desmonta a malha só aos 60 s sem sinalização e o vigia recomeça aos 90 s. Os três prazos foram escolhidos juntos? Não achei documento que explique a combinação (procurei em `docs/adr/` e nos comentários de `connection-recovery.ts`).
