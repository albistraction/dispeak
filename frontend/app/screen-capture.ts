export type DisplayAudioSupportedConstraints = {
  restrictOwnAudio?: boolean;
  suppressLocalAudioPlayback?: boolean;
};

export type ConcordDisplayAudioConstraints = MediaTrackConstraints & {
  restrictOwnAudio?: boolean;
  suppressLocalAudioPlayback?: boolean;
};

export type BrowserCaptureFps = 30 | 60;

export function displayVideoConstraints(fps: BrowserCaptureFps, game: boolean): MediaTrackConstraints & { displaySurface?: "window" } {
  return {
    width: { ideal: 1920, max: 1920 },
    height: { ideal: 1080, max: 1080 },
    frameRate: { ideal: fps, max: fps },
    ...(game ? { displaySurface: "window" } : {}),
  };
}

export function captureFpsCeiling(requested: BrowserCaptureFps, reported?: number): number {
  return reported && Number.isFinite(reported) && reported > 0 ? Math.min(requested, Math.round(reported)) : requested;
}

export function displayAudioConstraints(supported: DisplayAudioSupportedConstraints): ConcordDisplayAudioConstraints {
  return {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    // Desligado de propósito (decisão do dono, 2026-11-10): no Windows o Chromium/Brave aplica restrictOwnAudio
    // excluindo o processo de áudio do navegador INTEIRO da captura de janela/tela — o som de qualquer outra aba
    // ou janela do mesmo navegador chegava mudo, sem erro. Sem ele, janela/tela inteira levam também as vozes da
    // chamada (o aviso e o diálogo dizem para usar fone); compartilhar uma aba continua levando só a aba.
    ...(supported.restrictOwnAudio ? { restrictOwnAudio: false } : {}),
    // O áudio do filme/jogo continua audível para o transmissor.
    ...(supported.suppressLocalAudioPlayback ? { suppressLocalAudioPlayback: false } : {}),
  };
}

/** A captura leva também o som que o próprio navegador toca (vozes da chamada inclusive): tudo menos uma aba. */
export function shareAudioIncludesCallVoices(displaySurface: string | undefined): boolean {
  return displaySurface !== "browser";
}

export function shouldAcceptRemoteScreenStop(currentOwnerSessionId: string | null, senderSessionId: string): boolean {
  return currentOwnerSessionId === senderSessionId;
}
