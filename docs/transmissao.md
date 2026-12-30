# Transmissão em tempo real — guia para desenvolvedores

Visão de conjunto da voz, da webcam e da tela do Dispeak: como a conexão se forma, por onde a mídia passa, como
ela se recupera, como diagnosticar e como testar. O detalhe de cada mecanismo (nomes de função, máquinas de
estado, casos de borda) está em [`docs/agent-index/media-and-webrtc.md`](agent-index/media-and-webrtc.md) e
[`docs/agent-index/realtime.md`](agent-index/realtime.md); este guia aponta para lá em vez de repetir.

## Arquitetura

| Mídia | Transporte | Por quê |
|---|---|---|
| Voz (microfone + soundboard) | malha P2P, uma `RTCPeerConnection` por par | menor latência; ponta a ponta sem trabalho extra; 96 kbps por par cabem em grupos pequenos |
| Tela (vídeo + áudio) | Cloudflare Realtime SFU, simulcast `f`/`h`, quadros cifrados ponta a ponta; malha como ponte/fallback | o upload de quem transmite não cresce com o número de espectadores |
| Webcam | SFU como a tela, quando o deploy tem SFU; malha como fallback | uma cópia sobe em vez de N−1 ([ADR 0003](adr/0003-simulcast-e-webcam-pelo-sfu.md)) |
| Player sincronizado | nenhum (cada um abre a própria cópia; só a posição trafega pelo datachannel) | — |

O backend (`Circulo.Api`) **nunca** recebe mídia da chamada (ARQ-01): autentica, emite tickets e credenciais TURN
efêmeras, retransmite a sinalização e autoriza o proxy de negociação do SFU. A Cloudflare encaminha a mídia do SFU
mas não consegue lê-la: os quadros são cifrados no navegador ([ADR 0004](adr/0004-criptografia-ponta-a-ponta-no-sfu.md)).

```
navegador A ──malha P2P (DTLS-SRTP, voz)──────────────── navegador B
     │  └──datachannel "concord-control" (estado, chaves E2EE)──┘
     │
     ├──WebSocket /ws/calls/{roomId}── backend ── (sinalização, presença; nunca mídia)
     │
     └──1 RTCPeerConnection── PoP Cloudflare SFU ──→ cada espectador
            (tela/webcam; quadros AES-GCM; TURN se UDP bloqueado)
```

## Estabelecimento da conexão

1. `POST /api/calls/{roomId}/signal-ticket` devolve o ticket de uso único do WebSocket, o STUN (`ICE_STUN_URLS`) e
   as credenciais TURN da Cloudflare (`CLOUDFLARE_TURN_*`). Nada disso fica no bundle ([ADR 0002](adr/0002-configuracao-de-conexao-em-runtime.md)).
2. WebSocket `/ws/calls/{roomId}` → `signal_ready` (sessão nova ou retomada; ver
   [realtime.md › Reconexão](agent-index/realtime.md#reconexão)).
3. Para cada par: oferta/resposta com *perfect negotiation*, ICE trickle, datachannel `concord-control`. Na
   abertura do datachannel cada lado manda suas chaves de E2EE e o estado da sua mídia (`media_state`).
4. Tela/webcam: `CloudflareSfuSession.create` (sessão no backend) → `publish` (oferta ao SFU) → anúncio por
   `sfu_media_state` (WebSocket) e `media_state` (datachannel) → cada espectador `subscribe` com a chave de quem
   transmite.

## STUN e TURN

- O cliente escolhe até três rotas TURN (`pickTurnUrls`, `frontend/app/room-client/rtc-config.ts`): UDP 3478, UDP 443 e TLS 443.
  A TLS 443 é a que atravessa firewall corporativo que só libera HTTPS.
- A malha e o SFU usam o mesmo TURN; a renovação (`scheduleTurnRefresh`, 5 min antes de expirar) atualiza os dois.
- Depois de duas tentativas de ICE restart sem sucesso, o par passa a `iceTransportPolicy: "relay"`
  (`ICE_RELAY_FALLBACK_ATTEMPTS`).
- Sem `CLOUDFLARE_TURN_KEY_ID`/`CLOUDFLARE_TURN_API_TOKEN` não há relay: redes com NAT simétrico ou UDP bloqueado
  **não conectam**. Em produção, configure o TURN.

Variáveis (backend, nunca no frontend): `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_API_TOKEN`,
`CLOUDFLARE_TURN_TTL_SECONDS` (padrão 3600), `ICE_STUN_URLS`, `CLOUDFLARE_SFU_APP_ID`, `CLOUDFLARE_SFU_APP_SECRET`.
O TURN da Cloudflare não é cobrado quando relaya para o próprio SFU.

## Fluxo de áudio e vídeo

- **Voz**: `getUserMedia` (cancelamento de eco nativo sempre; supressão e AGC conforme o perfil) → cadeia Web Audio
  (RNNoise próprio, compressor, limitador) → Opus mono, 96 kbps, FEC ligado, prioridade `high` (reaplicada quando
  o par conecta). Quando o ping da voz sobe, `stepVoicePriority` baixa o teto da tela: **a voz passa na frente**.
- **Tela**: `getDisplayMedia` (ou captura nativa DXGI no Dispeak Desktop) → H.264 por hardware (perfil Baseline
  trocado do nosso lado; ver `sfu-sdp.ts`) → camada `f` com o teto do perfil e uma camada `h` de reserva (texto: resolução cheia a 8 fps; jogo: metade da
  resolução) →
  cifra → SFU → cada espectador recebe a camada que o download dele aguenta, com 1 s de buffer (live).
- **Webcam**: 720p30, 2,5 Mbps, prioridade média; pelo SFU com simulcast, sem o buffer de live.

## Recuperação

Resumo; o desenho completo está em [media-and-webrtc.md](agent-index/media-and-webrtc.md#autorrecuperação-do-transporte-sfu)
e [realtime.md › Reconexão](agent-index/realtime.md#reconexão).

| Falha | Reação |
|---|---|
| WebSocket caiu | reconexão por época com backoff 1–8 s, sem limite; a malha continua; retomada da sessão se o backend ainda a tiver |
| Par ICE `disconnected`/`failed` | ICE restart com backoff; depois de 2, só relay; watchdog recria o par se não voltar |
| Troca de rede, suspensão | `online`/`visibilitychange` reavaliam; `AudioContext` é retomado; ICE restart |
| Sessão SFU `failed` ou imagem congelada | `SfuRecoveryController`: até 3 tentativas (0,8–6 s), republica a tela; a webcam vai para a malha na hora |
| SFU fora por mais tempo | ponte P2P da tela depois de 2 tentativas, republicação contínua 1–30 s, desistência explícita em 3 min |
| Alguém saiu | `peer_left` limpa o par; a chave E2EE gira (quem saiu não decifra o que vem depois) |

Não há laço infinito: toda repetição tem backoff, teto ou freio (`stepOutboundRecoveryGate`), e toda tentativa
assíncrona confere a sua época antes de agir.

## Métricas e diagnóstico

- **Popover "Conexão de voz"** (dock): ping, perda e jitter por pessoa, rota (direta, NAT, relay), RTT ao SFU,
  teto automático da tela, "Testar conexão" (upload real medido contra o SFU).
- **"Copiar diagnóstico técnico"** (mesmo popover): JSON de `buildDiagnosticsReport` com, por conexão, rota e
  protocolo do relay, codec, encoder/decoder (hardware ou software), resolução e fps reais, perda, jitter, buffer,
  congelamentos, quadros descartados, NACK/PLI/FIR, motivo de limitação do encoder e os contadores do E2EE, mais
  uma leitura automática do gargalo. Não inclui IP, nome nem conteúdo, e só sai da máquina se a pessoa colar.
- **Painel de depuração da tela** (`localStorage["dispeak-screen-debug"] = "1"`): estatísticas por segundo do
  vídeo focado.

### Como ler o relatório

| Sintoma no relatório | Onde está o problema |
|---|---|
| `qualityLimitation: "cpu"` ou `hardwareEncoder: false` em quem transmite | transmissor: encoder por software ou CPU saturada (veja `encoder`) |
| `qualityLimitation: "bandwidth"`, `availableOutgoingKbps` baixo | transmissor: upload |
| `framesDropped` alto, `hardwareDecoder: false` em quem assiste | receptor: decodificação |
| `lossPercent`/`remoteLossPercent` > 3 %, `concealedPercent` alto | rede |
| `localCandidate: "relay"` com `relayProtocol: "tls"` | rede restritiva (UDP bloqueado): funciona, mais latência |
| `e2eeStats.droppedNoKey` crescendo | a chave de quem transmite não chegou (datachannel com esse par fechado?) |
| `e2eeStats.droppedInvalid` > 0 | chave errada ou quadro adulterado |
| `aWinGlitch` > 0 no "Copiar log" de quem transmite | o Windows perdeu som antes do Dispeak: driver, fone USB/Bluetooth, efeitos de som ou PC sobrecarregado |
| `aGaps` > 0 com `aLate` > 0 | a página do app travou e a fila de som secou: CPU saturada |
| `aGaps` > 0 com `aLate` = 0 e `aCapMs` bem abaixo de 1000 | a captura nativa entregou menos som do que devia |
| `aSrcMs` bem abaixo de 1000 (navegador, `aNative: false`) | a captura do navegador entregou menos som do que devia |
| campos `a*` normais e som ruim para quem assiste | rede ou receptor (`aLossPct`; `aConcealPct` no log de quem assiste) — ou o som já chegou ruim à captura |
| transporte `failed` sem TURN configurado | infraestrutura: falta TURN |

## Troubleshooting

- **"Não conecta" numa rede de empresa/hotel**: o relatório mostra o transporte sem par escolhido. Confirme que o
  deploy tem TURN (`turnConfigured` em `/ice-servers`) e que a rota `turns:…:443` aparece em `iceServers`. Teste
  com `npm run test:webrtc` e `DISPEAK_ICE_SERVERS` (abaixo).
- **Tela preta para uma pessoa só**: `e2eeStats` dela. Sem chave, o datachannel com quem transmite não abriu
  (a voz com essa pessoa também estará ruim). Navegador sem Encoded Transform recebe a tela pela malha.
- **Tela travando para quem tem internet fraca**: deve descer para a camada `h` sozinho. Se não desce, confira
  `simulcast: true` nos `sfuTracks` do anúncio e `rid` nas faixas de saída de quem transmite.
- **Voz picotando durante a transmissão**: `stepVoicePriority` deveria baixar o teto da tela (popover mostra o
  motivo). `concealedPercent` alto na voz com perda baixa = jitter.
- **Som da tela pipocando depois de alguns minutos**: quem transmite liga o painel de depuração na própria tela, espera
  a falha e usa "Copiar log"; os campos `a*` (tabela acima) dizem se foi o Windows, a página, a fila ou a rede. Se
  Discord e outros programas também falham nesse PC, a causa é o PC.

## Testes

| Comando | O que cobre |
|---|---|
| `npm test` | lógica pura (escolha de TURN, simulcast, recuperação, negociação, E2EE com o WebCrypto real, relatório) e invariantes por regex |
| `npm run test:backend` | sinalização (inclusive o repasse de `sfu_media_state` de webcam com `e2ee`), TURN, SFU |
| `npm run test:webrtc` | navegador real (Chrome/Edge, sem janela): E2EE H.264 e VP8 (decifra com a chave; sem a chave a imagem não se parece com a fonte; rotação não congela quem ficou e corta quem saiu), oferta de simulcast, chamada de voz+vídeo |
| `npm run test:webrtc -- --netem` | Linux com `sudo -n tc`: a mesma chamada sob 150 ms ± 30 ms, 3 % e 10 % de perda, 1 Mbps e jitter alto com perda em rajada (tc/netem na loopback) |
| `DISPEAK_ICE_SERVERS=resposta.json npm run test:webrtc -- --only relay-tls` | com a resposta real de `/api/calls/{id}/ice-servers`: força o relay e só a rota TLS que `pickTurnUrls` escolhe — prova que o firewall "só HTTPS" conecta |

Opções: `--only e2ee-h264,call`, `--json relatorio.json`, `--snapshots pasta` (PNGs da fonte, do vídeo decifrado
e do recebido sem decifrar). `DISPEAK_BROWSER` escolhe o navegador.

Medido em 2026-11-09 (Edge 157, Windows, sem janela): E2EE H.264 com chave a 30 fps, diferença de imagem para a
fonte 0,7–1,9 (0–255) contra 69–98 sem decifrar; rotação sem perder quadros de quem ficou, quem saiu parou em ~10
quadros (os que estavam em trânsito); chamada local conectada em 100–180 ms, 0 congelamentos, ≤ 0,4 % de áudio
reconstruído. Os perfis `--netem` não rodaram nesta máquina (Windows, sem WSL).

## Como acrescentar funcionalidade sem quebrar a estabilidade

- Mídia nova pelo SFU: publique com `CloudflareSfuSession.publish` (a cifra e o simulcast já vêm), anuncie por
  `sfu_media_state` **e** `media_state`, e tenha um caminho de malha para quando o SFU não existir.
- Nunca chame `setParameters` em laço: compare com a última aplicada (`screenEncodingKey`). Cada chamada
  reconfigura o encoder.
- Toda operação assíncrona que publica ou assina confere a época depois de cada `await` e desfaz o que fez se ficou
  obsoleta (modelo: `screenPublishEpochRef`).
- Mensagem nova de datachannel ou WebSocket: `WireMessage`/`SignalMessage` em `frontend/app/room-client/types.ts`, o backend se passar
  por ele, `realtime.md` e `index.json` (RT-02). Mensagem com segredo só pelo datachannel.
- Desempenho ruim se corrige na causa (encoder, codec, bug), nunca baixando resolução, fps ou bitrate
  (`CLAUDE.md`). O simulcast acrescenta uma camada; não diminui a de cima.
- Antes de dar por concluído: `npm test`, `npm run test:backend`, `npm run test:webrtc`, e uma chamada real com
  SFU e TURN configurados (roteiro abaixo).

## Práticas de referência para transmissão de tela

Levantadas em 2026-11-09 entre engenheiros que mediram compartilhamento de tela em WebRTC. Onde o Dispeak segue e
onde diverge de propósito:

| Prática | Fonte | Dispeak |
|---|---|---|
| Texto: `contentHint "detail"` + `maintain-resolution`; movimento: `"motion"` + `maintain-framerate` | [Blink (degradationPreference)](https://groups.google.com/a/chromium.org/g/blink-dev/c/WPvxi5nUK2E/m/sGUnH8DdAgAJ), [LiveKit](https://docs.livekit.io/reference/client-sdk-flutter/livekit_client/getDefaultDegradationPreference.html) | perfis Nitidez e Jogo (`screenDegradationPreference`) |
| No Windows, H.264 tem a menor latência; com hardware, é o padrão equilibrado | [Hopp](https://gethopp.app/blog/screensharing-encoders-compared), [HackerNoon](https://hackernoon.com/how-good-is-webrtc-screen-sharing-really-i-put-4-codecs-to-the-test) | H.264 com o encoder da placa (`withHardwareH264`) |
| Texto não pode cair de resolução: menos quadros nítidos são melhores que camadas borradas | [Multi](https://multi.app/blog/making-illegible-slow-webrtc-screenshare-legible-and-fast) | reserva do simulcast em resolução cheia a 8 fps no perfil Nitidez (`simulcastLowLayer`) |
| Simulcast custa CPU e banda de quem transmite | [Hopp](https://gethopp.app/blog/screensharing-encoders-compared) | reserva barata (20–25 % da cheia); `SFU_SIMULCAST_LAYERS = 1` desliga |
| Piso e partida de bitrate para não começar borrado | discussões do discuss-webrtc e do Janus | `x-google-min/start-bitrate` (`sfu-sdp.ts`) |
| Sem buffer de reprodução para controle remoto (−90 ms de latência) | [Multi](https://multi.app/blog/making-illegible-slow-webrtc-screenshare-legible-and-fast) | **diverge**: assistir junto aceita 1 s de buffer em troca de não congelar (`SFU_SCREEN_JITTER_BUFFER_MS`); a voz vai pela malha, sem esse atraso |
| VP9/AV1 comprimem melhor texto (o AV1 tem ferramentas para conteúdo de tela) | [Chromium (AV1 screen content)](https://groups.google.com/a/chromium.org/g/blink-dev/c/BLAW7YO17jE/m/JTlF3HirBgAJ), [Jitsi](https://jitsi.org/blog/av1-and-more-how-does-jitsi-meet-pick-video-codecs/) | **não usado**: custam muita CPU sem encoder de hardware, e o caminho do SFU usa H.264; reavaliar quando houver AV1 por hardware |

## Auditoria de 2026-11-09

Problemas encontrados e situação. Gravidade: alta = impede a conexão de alguém; média = qualidade ou privacidade.

| # | Grav. | Problema | Situação |
|---|---|---|---|
| A | alta | `safeTurnServers` escolhia `turns:…:5349` (primeiro da lista da Cloudflare) e descartava `turns:…:443`: firewall que só libera HTTPS não conectava | corrigido (`pickTurnUrls`); regressão em `tests/rtc-config.test.mjs` com a resposta real |
| B | alta | a sessão do SFU não recebia TURN: com UDP bloqueado a tela caía na ponte P2P | corrigido (`sfuIceServers`, `updateIceServers`); [ADR 0003](adr/0003-simulcast-e-webcam-pelo-sfu.md) |
| C | média | uma camada só no SFU: espectador com download fraco congelava sem alternativa | simulcast `f`/`h` (ADR 0003) |
| D | média | webcam em malha sem teto nem prioridade, um encoder por par | webcam pelo SFU, malha como fallback, `tuneCameraEncoding` (ADR 0003) |
| E | média | o SFU da Cloudflare via a tela decifrada | E2EE dos quadros (ADR 0004) |
| F | baixa | o teto e a prioridade da voz eram aplicados antes da negociação e o erro era engolido; um navegador que recusasse a prioridade perdia também o teto | reaplicado ao conectar, com nova tentativa sem os campos de prioridade |
| G | baixa | nenhum teste em navegador real nem sob rede degradada | `npm run test:webrtc` (+ `--netem`) |
| H | baixa | sem relatório para dizer de que lado está o gargalo | "Copiar diagnóstico técnico" |

**Ainda não verificado de ponta a ponta** (exige uma sala real com `CLOUDFLARE_SFU_*` e `CLOUDFLARE_TURN_*`, que
não existem no ambiente local):

1. o SFU real com H.264 cifrado: troca de camada do simulcast e detecção de quadro-chave (dependem só do cabeçalho
   NAL, que fica em claro, mas não foi observado);
2. a troca de camada `f` → `h` para um espectador com banda limitada (no Chrome: DevTools › Network não limita
   WebRTC; use `--netem` num espectador Linux ou um limitador no roteador);
3. a rota TLS 443 contra a Cloudflare (`--only relay-tls` com `DISPEAK_ICE_SERVERS`);
4. a webcam pelo SFU com 3+ pessoas, inclusive a volta para a malha quando a sessão cai;
5. o consumo de sessões NVENC com simulcast (painel de depuração: `encoderImplementation` por camada);
6. os perfis `--netem`.

Roteiro: abra uma sala com três navegadores (um deles no Firefox ou Safari), transmita a tela e ligue a webcam,
confira em cada um o "Copiar diagnóstico técnico" (`e2ee: true`, `droppedInvalid: 0`, `rid` `f` e `h` em quem
transmite), limite a banda de um espectador e veja a resolução dele cair sem congelar enquanto os outros seguem
em `f`; tire uma pessoa da sala e confira que os demais continuam vendo.
