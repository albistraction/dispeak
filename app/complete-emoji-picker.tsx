"use client";

import EmojiPicker, { EmojiStyle, Theme, type EmojiClickData } from "emoji-picker-react";
import emojiData from "emoji-picker-react/dist/data/emojis-pt";

export type CompleteEmojiPickerProps = {
  height?: number | string;
  onSelect(emoji: EmojiClickData): void;
};

export default function CompleteEmojiPicker({ height = "100%", onSelect }: CompleteEmojiPickerProps) {
  return <EmojiPicker
    width="100%"
    height={height}
    theme={Theme.AUTO}
    emojiStyle={EmojiStyle.NATIVE}
    emojiData={emojiData}
    lazyLoadEmojis
    searchPlaceHolder="Buscar emoji"
    previewConfig={{ showPreview: false }}
    onEmojiClick={onSelect}
  />;
}
