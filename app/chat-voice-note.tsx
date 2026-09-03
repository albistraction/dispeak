"use client";

import { useEffect, useState } from "react";

export default function ChatVoiceNote({ url, label }: { url: string; label: string }) {
  const [source, setSource] = useState(url);

  useEffect(() => {
    if (!url.includes("/api/media/proxy?")) { setSource(url); return; }
    let active = true;
    let objectUrl = "";
    void fetch(url, { credentials: "include" }).then((response) => {
      if (!response.ok) throw new Error("Áudio indisponível");
      return response.blob();
    }).then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setSource(objectUrl);
    }).catch(() => undefined);
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [url]);

  return <audio controls preload="metadata" src={source} aria-label={label}><track kind="captions" label="Sem transcrição disponível" /></audio>;
}
