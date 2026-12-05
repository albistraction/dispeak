/* Notificações do sistema (Configurações → Notificações): menção, mensagem direta, pedido de amizade e ligação
   recebida viram uma notificação do navegador/Windows quando a janela não está em uso. Nada sai do aparelho: é a API
   Notification local, alimentada pelos mesmos dados que já chegam ao workspace. Só tipos importados (node --test). */
import type { FriendRequestSummary, MentionNotification, PrivateCall } from "./types";

export type SystemNotificationContent = { title: string; body: string; tag: string };
export type NotificationPermissionState = NotificationPermission | "unsupported";

/** Só notifica com a preferência ligada, permissão concedida e a janela fora de uso (oculta ou sem foco). */
export function shouldShowSystemNotification({ enabled, permission, visible, focused }: { enabled: boolean; permission: NotificationPermissionState; visible: boolean; focused: boolean }): boolean {
  return enabled && permission === "granted" && !(visible && focused);
}

const clip = (text: string, max = 140) => text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

export function mentionNotificationContent(item: MentionNotification, showPreview: boolean): SystemNotificationContent {
  const direct = item.sourceKind === "direct";
  return {
    title: direct ? item.senderDisplayName : `${item.senderDisplayName} em #${item.sourceName}`,
    body: showPreview && item.body.trim() ? clip(item.body.trim()) : direct ? "Nova mensagem direta" : "Mencionou você",
    tag: `dispeak-mention-${item.id}`,
  };
}

export function friendRequestNotificationContent(request: FriendRequestSummary): SystemNotificationContent {
  return { title: "Pedido de amizade", body: `${request.displayName} (@${request.username}) quer ser seu amigo.`, tag: `dispeak-friend-${request.id}` };
}

export function incomingCallNotificationContent(call: PrivateCall): SystemNotificationContent {
  return { title: "Ligação recebida", body: `${call.callerDisplayName} está ligando para você.`, tag: `dispeak-call-${call.id}` };
}

export function readNotificationPermission(): NotificationPermissionState {
  try { return typeof Notification === "undefined" ? "unsupported" : Notification.permission; } catch { return "unsupported"; /* contexto sem a API (WebView antigo) */ }
}

/** Mostra a notificação; clicar traz a janela de volta e roda `onClick`. Falha silenciosa: é um extra, não o aviso principal. */
export function showSystemNotification(content: SystemNotificationContent, onClick?: () => void): void {
  try {
    const notification = new Notification(content.title, { body: content.body, tag: content.tag, icon: "/apple-touch-icon.png?v=12" });
    notification.onclick = () => { window.focus(); notification.close(); onClick?.(); };
  } catch { /* navegador recusou (ex.: exige service worker no Android): o som e o sino continuam avisando */ }
}
