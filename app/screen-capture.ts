export type DisplayAudioSupportedConstraints = {
  restrictOwnAudio?: boolean;
  suppressLocalAudioPlayback?: boolean;
};

export type ConcordDisplayAudioConstraints = MediaTrackConstraints & {
  restrictOwnAudio?: boolean;
  suppressLocalAudioPlayback?: boolean;
};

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
