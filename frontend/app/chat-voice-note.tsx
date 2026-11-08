"use client";

import { useEffect, useState } from "react";

export default function ChatVoiceNote({ url, label }: { url: string; label: string }) {
  // Áudio pelo proxy autenticado vira blob local (o <audio> não manda cookie cross-site); o resto toca direto.
  // O blob fica preso à URL de origem: trocou a URL, a fonte volta a ser a própria URL até o novo blob chegar.
  const proxied = url.includes("/api/media/proxy?");
  const [blob, setBlob] = useState<{ url: string; objectUrl: string } | null>(null);
  const source = proxied && blob?.url === url ? blob.objectUrl : url;

  useEffect(() => {
    if (!proxied) return;
    let active = true;
    let objectUrl = "";
    void fetch(url, { credentials: "include" }).then((response) => {
      if (!response.ok) throw new Error("Áudio indisponível");
      return response.blob();
    }).then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setBlob({ url, objectUrl });
    }).catch(() => undefined);
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [url, proxied]);

  return <audio controls preload="metadata" src={source} aria-label={label}><track kind="captions" label="Sem transcrição disponível" /></audio>;
}
