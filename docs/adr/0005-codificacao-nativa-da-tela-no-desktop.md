# 0005 — Codificação de vídeo nativa e sem cópia no Dispeak Desktop

- Status: aceita (aprovada pelo dono em 2026-11-09; implementação em fases: F0 implementada em 2026-11-09, aguardando validação em GPU AMD/Intel e com jogo pesado; F1 a fazer)
- Data: 2026-11-09
- Regras afetadas: DSK-01, ARQ-01 (sem mudança: nada vai ao backend), ADR 0003 (simulcast), ADR 0004 (E2EE)

## Contexto

Hoje cada quadro da transmissão nativa faz este caminho:

1. WGC (janela) ou duplicação DXGI (tela) entrega uma textura BGRA na GPU
   (`desktop/Concord.Desktop/Capture/WgcWindowVideoCaptureEngine.cs`).
2. O `ID3D11VideoProcessor` converte para NV12 na própria GPU (`GpuFrameProcessor.cs`).
3. A textura é copiada para um anel de staging e **lida pela CPU** (`Map`,
   `StagingRing.cs`): em 1080p NV12 são ~3,1 MB por quadro, ~187 MB/s a 60 fps.
4. Os bytes vão para um `CoreWebView2SharedBuffer` (`desktop/Concord.Desktop/Bridge/NativeVideoBridge.cs`),
   a página monta um `VideoFrame` em memória de CPU e o entrega a um
   `MediaStreamTrackGenerator` (`frontend/app/desktop-capture-video.ts`).
5. O Chromium **sobe o quadro de novo para a GPU** e codifica (H.264/VP8) no
   processo de GPU do WebView2.

Com o jogo saturando a GPU, o passo 3 espera a cópia na fila do escalonador
(mesmo com a prioridade de `CapturePriority.cs`) e os passos 3 a 5 somam duas
viagens pelo barramento e duas ou três cópias de CPU por quadro. A regra do
projeto proíbe compensar isso reduzindo resolução, fps ou bitrate: a correção é
na causa.

**Referência observada** (análise estática do Discord 1.0.9267 instalado,
`modules/discord_voice-1`, com REA/Ghidra 12.1.4, 2026-11-09):
- `gpu_encoder_helper.exe` cria o device D3D11 do encoder, liga
  `ID3D10Multithread::SetMultithreadProtected`, reaproveita o device da captura
  quando ele já é multithread ("Encode reusing capture device"), eleva
  `D3DKMTSetProcessSchedulingPriorityClass` e `IDXGIDevice::SetGPUThreadPriority`.
  É um processo separado que sonda os codecs de cada fabricante.
- `discord_voice.node` tem codificadores NVENC, AMF, QSV e Media Foundation
  (H.264/H.265/AV1), filtro por LUID do adaptador, `h264_mf_zero_copy`, e um
  wrapper de fallback para software (OpenH264/libvpx). O quadro capturado é
  codificado na GPU sem passar pela CPU.

Essa é a única diferença de desempenho relevante que sobrou entre os dois
pipelines; captura, prioridades e NV12 na GPU o Dispeak já faz.

## Alternativas

1. **Não mudar.** Custo zero; o gargalo dos passos 3 a 5 continua sob carga de GPU.
2. **Entregar a textura ao Chromium sem cópia.** Inviável: o WebView2 não tem API
   para importar uma textura D3D11 compartilhada como `VideoFrame`; o
   `CoreWebView2SharedBuffer` é só memória de CPU.
3. **Pilha WebRTC nativa para a tela** (libwebrtc ou similar no processo do
   desktop). Resolve tudo, mas duplica em C# a sessão do Cloudflare SFU, o
   simulcast, a E2EE do ADR 0004, a malha de fallback e a sinalização. Contraria
   DSK-01 por inteiro (funcionalidade de produto nasceria no nativo) e dobra a
   superfície de manutenção.
4. **Proposta: codificar no nativo e trocar o conteúdo dos quadros na Encoded
   Transform da página.** O nativo codifica H.264 no mesmo device da captura e
   manda só o bitstream (kB por quadro) à página. A página continua dona do
   WebRTC, do SFU, do simulcast e da E2EE.

## Decisão

Opção 4, em fases, atrás de uma opção que liga e desliga, com volta automática
ao caminho atual em qualquer falha.

**Nativo (desktop)**
- Encoder H.264 por hardware via **Media Foundation** (MFT de hardware
  entregue pelo driver da NVIDIA, AMD ou Intel): `MFTEnumEx` com
  `MFT_ENUM_FLAG_HARDWARE`, filtrado por `MFT_ENUM_ADAPTER_LUID` do adaptador da
  captura; `IMFDXGIDeviceManager` com **o mesmo device da captura**, com
  multithread protegido; MFT assíncrono. A entrada é a textura NV12 que o
  `GpuFrameProcessor` já produz, de um pool de texturas para o encoder nunca ler
  uma textura sendo reescrita. Nenhum `Map`, nenhuma cópia para a CPU.
- Configuração de baixa latência: `CODECAPI_AVLowLatencyMode`, CBR com bitrate
  vindo da estimativa de banda da página, buffer de VBV curto, sem quadros B,
  GOP longo com IDR **sob pedido** (`CODECAPI_AVEncVideoForceKeyFrame`), perfil
  e nível iguais aos negociados no SDP.
- **Sonda isolada**: na primeira vez (e a cada versão de driver), o próprio
  executável roda em modo `--probe-encoder` num processo filho para ativar o
  MFT e codificar alguns quadros. Uma falha do driver derruba só o filho; o
  resultado fica em cache.
- Nova ponte de bitstream: um anel de unidades de acesso Annex B com
  metadados (número de sequência, timestamp de captura, se é IDR, largura e
  altura) num `CoreWebView2SharedBuffer` próprio, e mensagens novas na ponte
  JSON (`encoder_force_keyframe`, `encoder_set_bitrate`), com validador e teste
  (SEC-06).
- Dependência nova: `Vortice.MediaFoundation`, da mesma família do
  `Vortice.Direct3D11` que o projeto já usa.

**Página (frontend)**
- Publica uma **faixa-isca**: um `MediaStreamTrackGenerator` que recebe o mesmo
  `VideoFrame` já criado (tamanho real, conteúdo liso, sem upload por quadro),
  um por unidade de acesso que chega do nativo. O sender usa H.264
  (`setCodecPreferences`).
- No worker da Encoded Transform (o mesmo do ADR 0004), antes da cifra: cada
  quadro da isca tem o `data` trocado pela unidade de acesso nativa
  correspondente. Quando o WebRTC pede quadro-chave (a isca sai como chave),
  a página pede IDR ao nativo e descarta quadros até ele chegar, para o tipo
  do quadro bater com o conteúdo. Quadro perdido no caminho também pede IDR.
- O bitrate alvo (`outbound-rtp.targetBitrate`) vai ao nativo a cada segundo.
- A E2EE do ADR 0004 continua igual, cifrando o bitstream nativo.

**Fases**
- F0: encoder nativo e sonda, validados offline (grava `.h264` e confere num
  player). Sem mudança na transmissão. Feita em `desktop/Concord.Desktop/Encoding/`
  (como testar: `desktop/README.md`, "Encoder H.264 de hardware nativo"). Achado
  na GTX 1650: o MFT da NVIDIA recusa `CODECAPI_AVEncMPVDefaultBPictureCount`
  (E_INVALIDARG), mas em baixa latência já não gera quadros B — o teste em GPU
  real confere a saída em ordem de captura.
- F1: ponte de bitstream e troca na Encoded Transform, **camada única**, atrás
  da opção.
- F2: simulcast (ADR 0003): três encoders nativos, com o `VideoProcessor`
  escalando cada camada na GPU.
- F3: encoders diretos dos fabricantes (NVENC/AMF/QSV) se o MF limitar algum
  ajuste, como intra-refresh.

## Consequências

- **DSK-01 muda** para: "o código nativo faz captura, **codificação de vídeo da
  transmissão**, ponte, bandeja e atualização; WebRTC, sinalização, SFU e E2EE
  continuam na web."
- **Privacidade**: nada muda para o backend nem para a Cloudflare. O bitstream
  sai do nativo para a página na mesma máquina e é cifrado pela E2EE antes do RTP.
- **Riscos**:
  - O tipo de quadro e o descritor de dependência do WebRTC vêm do encoder da
    isca. Se divergirem do bitstream real, quem assiste recebe quadros que não
    decodifica até o próximo IDR. A mitigação é a regra "isca chave = IDR nativo"
    mais IDR a cada descarte.
  - Perfil H.264 diferente do negociado faz o decodificador de quem assiste
    recusar o fluxo.
  - Na F1 a transmissão nativa é de camada única até a F2, sem a troca de
    camada do SFU para quem tem rede fraca. É uma regressão temporária, só
    com a opção ligada.
  - Nada disso é verificável no CI: exige GPU real (pelo menos NVIDIA e AMD) e
    teste com jogo pesado pelo dono.
- **Custo**: alguns dias de trabalho por fase. O encoder da isca continua
  rodando no Chromium, mas sobre um quadro liso e reaproveitado.
- **Reverter**: desligar a opção. O caminho atual (passos 1 a 5) fica intacto
  e é o fallback automático.
- **A atualizar na implementação**: `docs/architecture/rules.md` (DSK-01),
  `CLAUDE.md` (tabela de regras do desktop), `docs/agent-index/desktop.md`,
  `docs/agent-index/media-and-webrtc.md`, `docs/diagrams/`, contrato da ponte
  (`desktop/Concord.Desktop/Bridge/NativeMessage.cs` ↔ `frontend/app/concord-desktop.ts`) e
  `docs/adr/README.md`.
