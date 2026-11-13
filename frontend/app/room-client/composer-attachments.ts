/* Anexos do campo de mensagem (2026-11-12). Colar (Ctrl+V), arrastar ou escolher imagens junta prévias em fila acima do
   campo, cada uma com X para remover, até enviar. Texto acima do limite vira um `mensagem.txt` anexado em vez de ser
   recusado (como no Discord/Fluxer). Tudo sobe pelo mesmo upload de sempre (/api/media/upload → R2, ADR 0001). Puro, para
   o teste executar (tests/composer-attachments.test.mjs); o estado e as URLs de prévia ficam no room-client.tsx. */

/** Igual a ChatAttachmentRules.MaxMessageChars no backend. */
export const MAX_MESSAGE_CHARS = 1000;
/** Igual a ChatAttachmentRules.MaxTextBytes no backend. */
export const MAX_TEXT_ATTACHMENT_BYTES = 1024 * 1024;
export const LONG_MESSAGE_FILE_NAME = "mensagem.txt";
export const ATTACHABLE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"] as const;
/** Mensagens por envio: cada anexo vira uma mensagem (o modelo guarda uma mídia por mensagem). */
export const MAX_PENDING_ATTACHMENTS = 10;

export type PendingAttachmentKind = "image" | "text";
export type OutgoingMedia = { url: string; mediaKind: "image" | "gif" | "file" };
export type OutgoingMessage = { body: string; mediaUrl: string | null; mediaKind: OutgoingMedia["mediaKind"] | null };

export function isAttachableImage(file: { type: string }): boolean {
  return (ATTACHABLE_IMAGE_TYPES as readonly string[]).includes(file.type);
}

export function isTextFile(file: { type: string; name: string }): boolean {
  return file.type.split(";")[0].trim() === "text/plain" || file.name.toLowerCase().endsWith(".txt");
}

/** Colar este texto no campo passaria do limite? Então ele vira `mensagem.txt` em vez de ser cortado pelo campo. */
export function pasteBecomesFile(current: string, pasted: string): boolean {
  return pasted.length > 0 && current.length + pasted.length > MAX_MESSAGE_CHARS;
}

/** Texto digitado acima do limite: enviado como `mensagem.txt` no lugar do corpo. */
export function messageBecomesFile(text: string): boolean {
  return text.length > MAX_MESSAGE_CHARS;
}

/** Tamanho em bytes do texto em UTF-8 (o que o backend mede). */
export function textByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function textAttachmentFile(text: string): File {
  return new File([text], LONG_MESSAGE_FILE_NAME, { type: "text/plain;charset=utf-8" });
}

/** Tipo de mídia da mensagem para um anexo já enviado ao R2. */
export function outgoingMediaKind(kind: PendingAttachmentKind, url: string): OutgoingMedia["mediaKind"] {
  if (kind === "text") return "file";
  return /\.gif(?:$|\?)/i.test(url) ? "gif" : "image";
}

/** Um envio vira uma mensagem por anexo; o texto vai junto do primeiro (ou sozinho, sem anexo). */
export function planOutgoingMessages(text: string, media: readonly OutgoingMedia[]): OutgoingMessage[] {
  if (media.length === 0) return text ? [{ body: text, mediaUrl: null, mediaKind: null }] : [];
  return media.map((item, index) => ({ body: index === 0 ? text : "", mediaUrl: item.url, mediaKind: item.mediaKind }));
}

/** "1,2 KB" / "340 B" — tamanho curto para o cartão do anexo. */
export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

/** Rótulo curto da mídia de uma mensagem (resposta, notificação) quando não há texto. */
export function mediaKindLabel(kind: string | null | undefined): string {
  return kind === "sticker" ? "Figurinha" : kind === "file" ? "Arquivo de texto" : kind === "audio" ? "Mensagem de voz" : "Mídia";
}

/** Prévia local de uma imagem anexada (nunca sobe nada: é só a miniatura acima do campo). Quem cria revoga com
 *  revokeAttachmentPreview ao remover, enviar, trocar de conversa ou desmontar. */
export function createAttachmentPreview(file: Blob): string {
  return URL.createObjectURL(file);
}
export function revokeAttachmentPreview(url: string) {
  URL.revokeObjectURL(url);
}

/** Caracteres que restam (negativo = passou do limite e vai como arquivo); null enquanto está longe do limite. */
export function remainingChars(text: string): number | null {
  const remaining = MAX_MESSAGE_CHARS - text.length;
  return remaining <= 100 ? remaining : null;
}
