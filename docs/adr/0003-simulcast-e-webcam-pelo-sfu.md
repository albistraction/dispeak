# 0003 — Simulcast no SFU, webcam pelo SFU e TURN na sessão do SFU

- Status: aceita (aprovada pelo dono em 2026-11-09; implementada na mesma data)
- Data: 2026-11-09
- Regras afetadas: ARQ-02 (topologia), ARQ-06 (TURN em runtime)

## Contexto

Auditoria de transmissão de 2026-11-09 (resumo em
[`docs/transmissao.md`](../transmissao.md#auditoria-de-2026-11-09)):

1. **A sessão do SFU não recebia TURN.** `CloudflareSfuSession.create` recebia
   só `stunServersOf(...)` (`frontend/app/room-client.tsx`, três pontos).
   Quem está atrás de firewall que bloqueia UDP não alcançava o PoP da
   Cloudflare: a tela caía na ponte P2P e o upload de quem transmite se
   multiplicava pelo número de espectadores. O TURN da Cloudflare não é cobrado
   quando relaya para o próprio Realtime SFU.
2. **Uma camada só para todos os espectadores.** `publish()` mandava um único
   `sendEncodings` (`frontend/app/cloudflare-sfu.ts`). O SFU repassa a mesma
   cópia a todo mundo: quem tem download fraco perde pacote, pede
   retransmissão e congela, e não há nada mais leve para entregar a ele. É a
   origem de "a qualidade é diferente entre participantes". O Realtime SFU
   suporta simulcast com troca automática de camada por espectador
   (`simulcast.preferredRid`/`priorityOrdering`/`ridNotAvailable` em
   `tracks/new`, [docs](https://developers.cloudflare.com/realtime/sfu/simulcast/)).
3. **Webcam em malha sem limite.** Cada `RTCPeerConnection` tem o próprio
   encoder: com N pessoas, quem liga a câmera codifica e envia N−1 cópias
   (`toggleCamera`), sem teto de bitrate nem prioridade. CPU e upload crescem
   linearmente; não há limite de participantes por sala.

## Alternativas

1. **Não mudar.** Mantém os três problemas.
2. **SFU próprio (mediasoup, Janus, Pion, LiveKit self-hosted).** Mais
   controle, mas um serviço de mídia para operar, portas UDP públicas (que o
   Railway, onde o backend roda, não oferece como produto padrão) e uma reescrita do que já funciona. Rejeitada.
3. **LiveKit Cloud.** Simulcast e E2EE prontos, mas troca de provedor,
   dependência estrutural nova e reescrita de sinalização e recuperação.
   Rejeitada (a decisão de 2026-08-23 contra o LiveKit continua valendo).
4. **Mover também a voz para o SFU.** Unifica o caminho e o lip-sync, mas a voz
   em malha é a de menor latência e já é ponta a ponta sem nenhum trabalho; com
   grupos pequenos o upload da voz (96 kbps por par) não é gargalo. Rejeitada
   por enquanto.
5. **Escolhida: continuar no Cloudflare Realtime SFU e usar o que ele já
   oferece.**

## Decisão

- **TURN na sessão do SFU**: `sfuIceServers(config)` (`frontend/app/room-client/rtc-config.ts`)
  entrega o STUN e o TURN da malha; a renovação do TURN (`scheduleTurnRefresh`)
  também atualiza a sessão (`CloudflareSfuSession.updateIceServers`).
- **Simulcast de duas camadas** nas faixas de vídeo publicadas no SFU (tela e
  webcam): `f` (resolução cheia, o mesmo teto de antes) e `h`, a reserva, que
  depende do conteúdo (`simulcastLowLayer`, revisão de 2026-11-09): **texto**
  (perfil Nitidez) mantém a resolução cheia a 8 fps, porque texto em metade da
  resolução fica ilegível e menos quadros nítidos continuam legíveis;
  **movimento** (Jogo, captura nativa, webcam) usa metade da resolução e a mesma
  cadência. A reserva é barata (20–25 % do teto, até 1,5/2,5 Mbps): o WebRTC
  enche primeiro as camadas de baixo, e uma reserva cara roubaria upload da cheia
  (medido no banco de testes). Quem assiste pede `preferredRid: "f"` com
  `priorityOrdering`/`ridNotAvailable: "asciibetical"`: o SFU entrega a cheia e
  só desce para `h` quando o download **daquele** espectador não aguenta, por
  estimativa de banda dele. A qualidade de quem transmite **não** diminui (a
  camada cheia é a mesma de antes, regra de desempenho do `CLAUDE.md`); a
  camada extra só existe para quem não aguentaria a cheia.
  O descritor anunciado ganha `simulcast: true`; espectador só pede o campo
  `simulcast` a quem anunciou (publicador antigo continua funcionando).
  O navegador que não aceitar duas camadas publica uma, sem erro.
- **Webcam pelo SFU** quando o deploy tem SFU: uma cópia sobe, a Cloudflare
  distribui. Sem SFU, falha de publicação ou queda da sessão, a webcam volta
  para a malha (o comportamento antigo), sem desligar a câmera. Quem assiste a
  webcam não usa o buffer de 1 s da tela (`SFU_SCREEN_JITTER_BUFFER_MS`): é
  conversa, não live.
- O backend passa a aceitar `kind: "camera"` em `sfu_media_state`
  (`backend/Realtime/VoiceSignaling.cs`) e repassa os campos `simulcast` e
  `e2ee` (ADR 0004). Nenhuma mídia passa pelo backend (ARQ-01 intacta).

## Consequências

- **Privacidade**: a webcam passa a atravessar a Cloudflare. Isso só é aceito
  junto com o ADR 0004 (mídia cifrada ponta a ponta antes de chegar ao SFU).
- **Lip-sync da webcam**: a voz vai pela malha e o vídeo da webcam pelo SFU;
  são conexões diferentes e o navegador não sincroniza áudio e vídeo entre
  elas. A diferença é o atraso extra do PoP (tipicamente dezenas de ms). Se
  incomodar, a alternativa 4 resolve.
- **Encoder**: simulcast de H.264 no Chromium usa um encoder por camada. Em
  movimento a camada `h` tem ¼ dos pixels; em texto, os mesmos pixels a ~¼ da
  cadência. Medições publicadas (Hopp, LiveKit) mostram simulcast custando CPU
  no encoder de software (H.264 no Windows: 105 % → 153 % em 1440p); com o
  encoder da placa o custo vai para a GPU. Placas NVIDIA de consumo aceitam ≥ 8 sessões
  simultâneas de NVENC; o painel de estatísticas (`dispeak-screen-debug`)
  mostra `encoderImplementation` por camada. Se a placa recusar a segunda
  sessão, o Chromium cai para software só na camada pequena.
- **Custo**: o Realtime SFU cobra por GB de saída; webcam pelo SFU aumenta o
  tráfego cobrado. O TURN usado com o SFU é gratuito.
- **Reverter**: `SFU_SIMULCAST_LAYERS` (`frontend/app/screen-quality.ts`) com uma camada desliga
  o simulcast; `CAMERA_VIA_SFU = false` (`frontend/app/room-client.tsx`) devolve a
  webcam à malha.
- Atualizados: `CLAUDE.md` (resumo da stack), ARQ-02 em
  `docs/architecture/rules.md`, `docs/agent-index/media-and-webrtc.md`,
  `docs/transmissao.md`.
