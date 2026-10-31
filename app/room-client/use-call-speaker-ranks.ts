"use client";

import { useEffect, useRef, useState } from "react";
import { EMPTY_SPEAKER_RANKS, nextSpeakerExpiry, rankSpeakers, type CallGridParticipant, type SpeakerRanks } from "./call-grid-layout";

/** Ordem de promoção do "Priorizar quem está falando" e quem falou por último (destaque padrão do Foco).
 *  Lê a fala do próprio `callParticipants` (já sem quem está mudo). Desligado não faz setState nenhum: só guarda quem falou por último, em ref.
 *  Ligado re-renderiza só quando a ordem muda e quando alguém sai da janela de 4,5 s (`nextSpeakerExpiry`). */
export function useCallSpeakerRanks(participants: readonly CallGridParticipant[], streamingUserIds: readonly string[], enabled: boolean) {
  const [ranks, setRanks] = useState<SpeakerRanks>(EMPTY_SPEAKER_RANKS);
  const lastSpokeAtRef = useRef(new Map<string, number>());
  const speakingRef = useRef(new Set<string>());
  const lastSpeakerRef = useRef<string | null>(null);
  const userKey = participants.map((participant) => participant.userId).join("\n");
  const speakingKey = participants.filter((participant) => participant.speaking).map((participant) => participant.userId).join("\n");
  const streamingKey = streamingUserIds.join("\n");
  useEffect(() => {
    const now = performance.now();
    const userIds = userKey ? userKey.split("\n") : [];
    const speaking = new Set(speakingKey ? speakingKey.split("\n") : []);
    const lastSpokeAt = lastSpokeAtRef.current;
    for (const userId of speakingRef.current) if (!speaking.has(userId)) lastSpokeAt.set(userId, now);
    for (const userId of speaking) { if (!speakingRef.current.has(userId)) lastSpeakerRef.current = userId; lastSpokeAt.set(userId, now); }
    speakingRef.current = speaking;
    for (const userId of [...lastSpokeAt.keys()]) if (!userIds.includes(userId)) lastSpokeAt.delete(userId);
    if (lastSpeakerRef.current && !userIds.includes(lastSpeakerRef.current)) lastSpeakerRef.current = null;
    if (!enabled) return;
    let active = true;
    let timer = 0;
    const streaming = new Set(streamingKey ? streamingKey.split("\n") : []);
    const apply = () => {
      if (!active) return;
      const at = performance.now();
      setRanks((previous) => rankSpeakers(previous, userIds, { speaking, streaming, lastSpokeAt }, at));
      const wait = nextSpeakerExpiry(speaking, lastSpokeAt, at);
      if (wait !== null) timer = window.setTimeout(apply, wait + 20);
    };
    // fora do corpo do efeito: o setState síncrono aqui dispararia render em cascata
    timer = window.setTimeout(apply, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [userKey, speakingKey, streamingKey, enabled]);
  return { ranks: enabled ? ranks : null, lastSpeakerRef };
}
