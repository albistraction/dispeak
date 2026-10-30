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

/** A mesma descrição com o piso de banda do vídeo aplicado. */
export function withSfuVideoTuning(description: RTCSessionDescriptionInit): RTCSessionDescriptionInit {
  return description.sdp ? { ...description, sdp: withVideoBitrateFloor(description.sdp) } : description;
}
