/* Regras do controlador de mídia único de cada transmissão (room-client/media-controller.tsx): quando ele
   aparece, quando some sozinho e quais botões cada fonte ganha. */

export const MEDIA_CONTROLLER_IDLE_MS = 2800;

/** Motivos para o controlador não sumir: foco de teclado dentro dele, popover de volume aberto, ponteiro sobre a
 *  barra ou um menu do workspace aberto no host da tela cheia. */
export type ControllerPins = { focusVisibleInside: boolean; popoverOpen: boolean; pointerOnControls: boolean; externalPin: boolean };
export const controllerPinned = (pins: ControllerPins) => pins.focusVisibleInside || pins.popoverOpen || pins.pointerOnControls || pins.externalPin;

/** Sem auto-hide (o condutor da sessão, fora da tela cheia) fica sempre visível; com auto-hide, só depois de mexer o
 *  mouse/tocar/focar e enquanto algo o prende. */
export const controllerVisible = (state: { autoHide: boolean; active: boolean; pinned: boolean }) => !state.autoHide || state.active || state.pinned;

export type ControllerSource = {
  kind: "screen" | "camera" | "sync";
  local: boolean;
  hasStream: boolean;
  /** tela assinada no SFU: "Parar de assistir" solta a assinatura e volta à capa */
  stoppable?: boolean;
  /** sessão do YouTube: o iframe tem a própria barra só para quem conduz; quem assiste usa o volume local do Dispeak */
  youtube?: boolean;
  /** quem conduz a sessão (no YouTube, já tem a barra e o volume do próprio player) */
  conductor?: boolean;
};

export type ControllerActions = { volume: boolean; popOut: boolean; stopWatching: boolean; pictureInPicture: boolean };

/** Volume: tela de outra pessoa e o vídeo da sessão — no YouTube, só para quem não conduz (o condutor tem a barra do
 *  próprio YouTube; quem assiste fica sem barra para não pausar/pular sozinho, mas o volume é local e sempre seu). A webcam é
 *  muda (a voz vem pela malha) e a própria prévia não toca.
 *  Outra janela: qualquer fonte com MediaStream. PiP: só no player ampliado, com suporte do navegador e fora do YouTube. */
export function controllerActions(source: ControllerSource, env: { variant: "player" | "tile" | "popout" | "mini"; popoutSupported: boolean; pictureInPictureSupported: boolean }): ControllerActions {
  return {
    volume: source.kind === "sync" ? !source.youtube || !source.conductor : source.kind === "screen" && !source.local && source.hasStream,
    popOut: env.popoutSupported && env.variant !== "popout" && source.kind !== "sync" && source.hasStream,
    stopWatching: Boolean(source.stoppable) && source.kind === "screen" && !source.local,
    pictureInPicture: env.variant === "player" && env.pictureInPictureSupported && !source.youtube,
  };
}

/** Telas remotas que tocam áudio agora: as de outra janela e a do Picture-in-Picture sempre (o PiP segue à vista com o
 *  palco fechado e o vídeo dele é mudo — o som só pode vir do <audio> da tela); minimizado, a do miniplayer; com o palco
 *  aberto, a ampliada, a fixada no Foco (quadradinho em destaque, sem player) e todas as assistidas na grade. */
export function audibleScreenIdsFor(state: {
  screenIds: readonly string[];
  poppedOutIds: ReadonlySet<string>;
  minimized: boolean;
  miniplayerSourceId: string;
  stageActive: boolean;
  selectedId: string;
  pinnedId: string;
  gridActive: boolean;
  pictureInPictureId?: string;
}): string[] {
  return state.screenIds.filter((id) => state.poppedOutIds.has(id)
    || (Boolean(state.pictureInPictureId) && id === state.pictureInPictureId)
    // minimizado (sala de texto): a do miniplayer e a que estava ampliada — no log de 2026-11-11 a fonte gravada do
    // miniplayer não batia com a tela assistida e ela calava ao ir para a sala de texto, com o miniplayer à vista
    || (state.minimized ? id === state.miniplayerSourceId || id === state.selectedId
      : state.stageActive && (id === state.selectedId || id === state.pinnedId || state.gridActive)));
}
