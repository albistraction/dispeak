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
    ...(supported.restrictOwnAudio ? { restrictOwnAudio: true } : {}),
    // O áudio do filme/jogo continua audível para o transmissor. Esta opção é
    // diferente de restrictOwnAudio, que remove da captura o som do Concord.
    ...(supported.suppressLocalAudioPlayback ? { suppressLocalAudioPlayback: false } : {}),
  };
}

export function ownCallAudioIsolationConfirmed(settings: MediaTrackSettings): boolean {
  return (settings as MediaTrackSettings & { restrictOwnAudio?: boolean }).restrictOwnAudio === true;
}

export function shouldAcceptRemoteScreenStop(currentOwnerSessionId: string | null, senderSessionId: string): boolean {
  return currentOwnerSessionId === senderSessionId;
}
