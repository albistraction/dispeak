# 0004 — Criptografia ponta a ponta da mídia que passa pelo SFU

- Status: aceita (aprovada pelo dono em 2026-11-09; implementada na mesma data)
- Data: 2026-11-09
- Regras afetadas: ARQ-01, ARQ-02, RT-02

## Contexto

O backend nunca vê mídia (ARQ-01), mas o Cloudflare Realtime SFU **termina** o
SRTP: a tela (e, desde o ADR 0003, a webcam) fica decifrada dentro da
Cloudflare antes de ser recifrada para cada espectador. A proposta do produto é
uma sala privada em que nenhum servidor tem acesso ao conteúdo. A voz e a mídia
em malha já são ponta a ponta: o DTLS-SRTP é negociado entre os navegadores, e
o TURN, quando usado, só repassa pacotes cifrados.

## Alternativas

1. **Não mudar.** A Cloudflare continua tecnicamente capaz de ver a tela.
2. **Tudo em malha.** Ponta a ponta, mas volta o problema que levou ao SFU
   (upload de quem transmite multiplicado por espectador).
3. **Escolhida: cifrar cada quadro codificado no navegador antes do
   empacotamento RTP** (Encoded Transform: `RTCRtpScriptTransform`, com
   `createEncodedStreams` como alternativa no Chromium antigo), no espírito do
   SFrame. O SFU encaminha bytes que não consegue ler.

## Decisão

- **Escopo**: toda faixa publicada ou assinada pelo SFU (vídeo e áudio da tela,
  webcam). Faixas da malha não passam pela transformação (já são ponta a ponta).
- **Cifra**: AES-GCM de 128 bits (WebCrypto), IV aleatório de 12 bytes por
  quadro, tag de 16 bytes. Os bytes deixados em claro entram como dado
  autenticado (AAD).
- **O que fica em claro (necessário para o RTP e o SFU funcionarem)**:
  - H.264: para cada unidade NAL, o byte de cabeçalho; nas fatias (tipos 1 a 5),
    também os 4 primeiros bytes do RBSP (início do slice header, de onde o
    depacketizador do Chromium lê `first_mb_in_slice`, `slice_type` e `pps_id`
    antes de decifrar). SPS, PPS e AUD (tipos 7, 8 e 9) ficam inteiros em
    claro: são parâmetros do codificador (perfil, resolução), sem imagem. O
    trecho cifrado passa por *emulation prevention* para nunca formar um
    código de início, senão o empacotador quebraria o quadro.
  - VP8: 10 bytes no quadro-chave, 3 nos demais (cabeçalho do payload).
  - Opus: 1 byte (TOC).
  - Outros codecs de vídeo (VP9): quadro inteiro cifrado. AV1 não é usado no SFU.
- **Formato**: `[corpo transformado][IV 12][keyId 1][0xD1 0x5E]`. No H.264 o
  trailer vai no RBSP da última NAL cifrada, antes do escape.
- **Chaves**: quem transmite gera uma chave aleatória por sessão de chamada e
  a entrega a cada participante pelo **datachannel P2P** que já existe
  (`concord-control`, DTLS entre navegadores). Ela nunca passa pelo backend nem
  pela Cloudflare. Mensagens novas: `e2ee_key` e `e2ee_key_request`
  (`docs/agent-index/realtime.md`). Quando alguém sai da chamada, quem
  transmite gera chave nova (keyId seguinte), entrega aos que ficaram e só
  passa a cifrar com ela depois de `E2EE_ROTATION_DELAY_MS`: quem saiu não
  decifra o que vem depois. Quem recebe guarda as últimas
  `E2EE_KEYS_PER_SENDER` chaves de cada pessoa.
- **Falhas nunca vazam conteúdo**: quadro sem chave conhecida é descartado
  (e a chave é pedida de novo); quadro que não autentica é descartado. Depois do
  primeiro quadro cifrado de uma faixa, um quadro em claro nessa faixa também é
  descartado (impede o SFU de injetar imagem). Navegador sem Encoded Transform
  não publica pelo SFU (a tela e a webcam vão pela malha, que já é ponta a
  ponta) e, como espectador, pede a transmissão por P2P
  (`request_mesh_fallback`).
- **Compatibilidade na implantação**: o anúncio de mídia leva `e2ee: true`.
  Quadro sem trailer de quem não anunciou E2EE (cliente antigo) passa em claro,
  como antes. Desde 2026-11-12 só um `e2ee: false` **explícito** conta como "não
  anunciou": anúncio sem o campo (ou que o perdeu no caminho, como a conversão
  do `sfu_media_state` do WebSocket fazia) exige quadro cifrado.

## Consequências

- **O que a Cloudflare ainda vê**: tamanho e cadência dos quadros, quais são
  quadros-chave, resolução e perfil (SPS/PPS), o TOC do Opus, endereços IP e
  horários. Não vê a imagem nem o som.
- **Confiança na sinalização**: a chave viaja num DTLS cujas impressões
  digitais passam pela sinalização do backend. Um backend comprometido poderia,
  em tese, fazer *man-in-the-middle* na malha. Esse risco já existia para a voz;
  verificação de impressão digital fora de banda fica como trabalho futuro.
- **Custo**: AES-GCM por quadro num worker; medido no banco de testes
  (`npm run test:webrtc`). Overhead de 31 bytes por quadro mais a tag de 16
  bytes por NAL cifrada.
- **Risco não verificável localmente**: o comportamento do SFU real da
  Cloudflare com H.264 cifrado (troca de camada, detecção de quadro-chave).
  Quadro-chave e camadas dependem do cabeçalho NAL, que fica em claro.
  Validar numa sala real antes de considerar concluído (`docs/transmissao.md`,
  roteiro de validação).
- **Reverter**: `SFU_E2EE_ENABLED = false` (`frontend/app/room-client/e2ee.ts`).
- Atualizados: `CLAUDE.md` (não negociável da mídia),
  `docs/agent-index/media-and-webrtc.md`, `docs/agent-index/realtime.md`,
  `docs/transmissao.md`.
