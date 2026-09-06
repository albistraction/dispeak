"use client";

import EmojiPicker, { EmojiStyle, Theme, type EmojiClickData } from "emoji-picker-react";
import emojiData from "emoji-picker-react/dist/data/emojis-pt";

export type CompleteEmojiPickerProps = {
  height?: number | string;
  onSelect(emoji: EmojiClickData): void;
};

export default function CompleteEmojiPicker({ height = "100%", onSelect }: CompleteEmojiPickerProps) {
  // Sempre escuro, independente do tema do app: este picker só existe dentro
  // de .media-picker (aba "Emoji", ao lado de GIFs/Figurinhas), cujo shell é
  // fixo escuro nos dois temas — seguir o tema claro aqui deixava só esta aba
  // clara no meio de duas abas irmãs escuras, uma troca de fundo brusca ao
  // alternar de aba dentro do mesmo painel flutuante.
  return <EmojiPicker
    width="100%"
    height={height}
    theme={Theme.DARK}
    emojiStyle={EmojiStyle.NATIVE}
    emojiData={emojiData}
    lazyLoadEmojis
    searchPlaceHolder="Buscar emoji"
    previewConfig={{ showPreview: false }}
    onEmojiClick={onSelect}
  />;
}
