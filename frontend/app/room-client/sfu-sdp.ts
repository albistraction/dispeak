// Ajustes na descrição SDP que o SFU da Cloudflare devolve, antes do
// setRemoteDescription. Puro — sem import de api-client.ts — para o teste
// executar (tests/sfu-sdp.test.mjs).

// Piso e ponto de partida da estimativa de banda de quem envia vídeo pelo SFU.
// Medido numa transmissão real (2026-10-30, Edge 156, upload de 300 Mbps): um
// pico de atraso derrubou a estimativa, o encoder encolheu a imagem (366×174
// a 24 fps com 60 fps pedidos) e passou a mandar menos que o alvo. O
// controle de congestionamento do WebRTC não sobe a estimativa acima de ~1,5×
// o que está sendo confirmado, então ela ficou presa em ~300–400 kbps por
// minutos. Com o piso, o alvo nunca desce a ponto de a imagem desabar, e o
// valor de partida evita os primeiros segundos em 320–640 px.
export const SFU_VIDEO_MIN_BITRATE_KBPS = 1500;
export const SFU_VIDEO_START_BITRATE_KBPS = 3000;

const VIDEO_CODEC = /^a=rtpmap:(\d+) (H264|VP8|VP9|AV1)\//i;

/** Acrescenta x-google-min-bitrate/x-google-start-bitrate aos codecs de vídeo da descrição (ofertas e respostas do SFU). Idempotente. */
export function withVideoBitrateFloor(sdp: string, minKbps = SFU_VIDEO_MIN_BITRATE_KBPS, startKbps = SFU_VIDEO_START_BITRATE_KBPS): string {
  const eol = sdp.includes("\r\n") ? "\r\n" : "\n";
  const params = `x-google-min-bitrate=${minKbps};x-google-start-bitrate=${startKbps}`;
  const lines = sdp.split(eol);
  const output: string[] = [];
  let inVideo = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line.startsWith("m=")) inVideo = line.startsWith("m=video");
    const codec = inVideo ? line.match(VIDEO_CODEC) : null;
    if (!codec) {
      if (inVideo && /^a=fmtp:\d+ /.test(line) && !line.includes("x-google-min-bitrate")) {
        const payload = line.slice("a=fmtp:".length, line.indexOf(" "));
        const isVideoCodec = lines.some((other) => other.match(VIDEO_CODEC)?.[1] === payload);
        output.push(isVideoCodec ? `${line};${params}` : line);
      } else output.push(line);
      continue;
    }
    output.push(line);
    // Codec sem linha fmtp própria (o VP8 costuma vir assim): cria uma.
    const payload = codec[1];
    const hasFmtp = lines.some((other) => other.startsWith(`a=fmtp:${payload} `));
    if (!hasFmtp) output.push(`a=fmtp:${payload} ${params}`);
  }
  return output.join(eol);
}

// O SFU da Cloudflare só aceita H.264 Constrained Baseline (42e01f), e o Chromium no Windows
// só usa o codificador da placa de vídeo para Baseline (42001f) ou High: com 42e01f cai no
// OpenH264, por software. Medido no Edge 156 com NVIDIA (2026-10-30), 1080p60 pelo SFU real:
// OpenH264 29 fps e 13 quadros-chave em 10 s, limitado por CPU (derrubava para 720p);
// com o perfil trocado só do nosso lado, NVIDIA 46 fps e 1 quadro-chave, e quem assiste
// (negociado em 42e01f) decodifica normalmente. Só nas seções que o SFU recebe (o que nós
// enviamos) — o que chega dos outros continua como veio.
const CONSTRAINED_BASELINE = "profile-level-id=42e01f";
const BASELINE = "profile-level-id=42001f";

/** Troca 42e01f por 42001f nas seções de vídeo `recvonly` do SFU (a mídia que este navegador envia). */
export function withHardwareH264(sdp: string): string {
  const eol = sdp.includes("\r\n") ? "\r\n" : "\n";
  const sections = sdp.split(`${eol}m=`);
  return sections.map((section, index) => {
    const isVideo = index > 0 && section.startsWith("video ");
    const sfuReceives = section.split(eol).includes("a=recvonly");
    return isVideo && sfuReceives ? section.replaceAll(CONSTRAINED_BASELINE, BASELINE) : section;
  }).join(`${eol}m=`);
}

/** Este navegador oferece H.264 Baseline (Chromium oferece; Firefox e Safari, não) — sem ele a troca de perfil não casaria com a oferta. */
export function offersBaselineH264(codecs: readonly { mimeType: string; sdpFmtpLine?: string }[] | undefined): boolean {
  return Boolean(codecs?.some((codec) => /^video\/h264$/i.test(codec.mimeType) && codec.sdpFmtpLine?.includes(BASELINE)));
}

/** A mesma descrição com o piso de banda do vídeo aplicado, sem a extensão de espaço de cor e, quando o navegador oferece Baseline, o perfil que usa a placa de vídeo. */
// Extensão RTP de espaço de cor. No Edge e no WebView2 (o app desktop), negociá-la derruba o decodificador de
// vídeo por hardware para o FFmpeg, por software, pelo resto da chamada: o primeiro quadro-chave que a traz
// reinicializa o decodificador híbrido, que perde a lista de configurações aceitas (WebView2Feedback #5755,
// aberto). Medido em 2026-11-10 no Edge 156: 1080p60 decodificado a 16–22 ms por quadro (acima dos 16,7 ms de
// 60 fps), buffer subindo de 1 s para 1,9 s e descarte em bloco. O Chrome não tem o bug. Sem a extensão nada
// muda na imagem (ela só repete o espaço de cor que o próprio fluxo H.264 já informa).
const COLOR_SPACE_EXTENSION = "http://www.webrtc.org/experiments/rtp-hdrext/color-space";

/** Tira a extensão de espaço de cor da descrição remota: quem responde sem ela, ou recebe uma oferta sem ela, não a negocia. */
export function withoutColorSpaceExtension(sdp: string): string {
  if (!sdp.includes(COLOR_SPACE_EXTENSION)) return sdp;
  const eol = sdp.includes("\r\n") ? "\r\n" : "\n";
  return sdp.split(eol).filter((line) => !(line.startsWith("a=extmap:") && line.includes(COLOR_SPACE_EXTENSION))).join(eol);
}

/** A mesma descrição sem a extensão de espaço de cor (malha P2P: as duas pontas aplicam na descrição remota). */
export function withoutColorSpace(description: RTCSessionDescriptionInit): RTCSessionDescriptionInit {
  return description.sdp ? { ...description, sdp: withoutColorSpaceExtension(description.sdp) } : description;
}

export function withSfuVideoTuning(description: RTCSessionDescriptionInit, hardwareH264 = false): RTCSessionDescriptionInit {
  if (!description.sdp) return description;
  const floored = withoutColorSpaceExtension(withVideoBitrateFloor(description.sdp));
  return { ...description, sdp: hardwareH264 ? withHardwareH264(floored) : floored };
}
