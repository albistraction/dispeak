// Verdade local de "estou transmitindo" e o retrato de mídia que vai no heartbeat da sinalização (2026-12-02, selo
// "Ao vivo" fantasma ao lado do nome). Antes o selo dependia de transições: o `ended` da faixa da tela só era ligado
// depois da publicação no SFU (segundos), a captura nativa do desktop nem ligava, e a sessão sincronizada só saía pelo
// medidor do microfone. Qualquer transição perdida deixava `screenSharing: true` no backend para sempre. Agora o
// heartbeat (a cada 5 s) leva o estado VERDADEIRO e o backend corrige a divergência. Puro: tests/media-presence.test.mjs.

/** `readyState` da faixa de vídeo da tela capturada (null = não há faixa). */
export type ScreenTrackState = "live" | "ended" | null;

/** "Transmitindo tela" = a intenção local está ligada E a faixa de vídeo capturada ainda está viva. */
export function screenIsLive(input: { sharing: boolean; videoTrack: ScreenTrackState }): boolean {
  return input.sharing && input.videoTrack === "live";
}

/** O que fazer com a transmissão local: "parar" quando a intenção diz que transmite mas a faixa já acabou (o navegador
 *  encerrou pelo botão dele, a janela fechou, a captura nativa caiu) — inclusive se isso aconteceu enquanto a publicação
 *  no SFU ainda estava em andamento e o evento `ended` se perdeu. */
export function screenLivenessAction(input: { sharing: boolean; videoTrack: ScreenTrackState }): "manter" | "parar" {
  return input.sharing && input.videoTrack !== "live" ? "parar" : "manter";
}

export type MediaPresence = { screenSharing: boolean; syncSession: boolean; syncSessionConductor: boolean };

/** Os três booleanos de mídia, sempre presentes (o backend ignora `media` incompleto). */
export function mediaPresence(input: { sharing: boolean; videoTrack: ScreenTrackState; syncSession: { conductor: boolean } | null }): MediaPresence {
  return { screenSharing: screenIsLive(input), syncSession: Boolean(input.syncSession), syncSessionConductor: Boolean(input.syncSession?.conductor) };
}

/** Mensagem `heartbeat` da sinalização de voz com o retrato de mídia (RT-02: ver docs/agent-index/realtime.md). */
export function buildSignalHeartbeat(media: MediaPresence): { type: "heartbeat"; media: MediaPresence } {
  return { type: "heartbeat", media: { screenSharing: media.screenSharing === true, syncSession: media.syncSession === true, syncSessionConductor: media.syncSession === true && media.syncSessionConductor === true } };
}
