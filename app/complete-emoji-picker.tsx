"use client";

import { useEffect, useState } from "react";
import EmojiPicker, { EmojiStyle, Theme, type EmojiClickData } from "emoji-picker-react";
import emojiData from "emoji-picker-react/dist/data/emojis-pt";

export type CompleteEmojiPickerProps = {
  height?: number | string;
  onSelect(emoji: EmojiClickData): void;
};

function readAppTheme(): Theme { return document.querySelector(".community-shell")?.getAttribute("data-theme") === "dark" ? Theme.DARK : Theme.LIGHT; }

export default function CompleteEmojiPicker({ height = "100%", onSelect }: CompleteEmojiPickerProps) {
  const [theme, setTheme] = useState<Theme>(() => readAppTheme());
  useEffect(() => {
    const shell = document.querySelector(".community-shell");
    if (!shell) return;
    const observer = new MutationObserver(() => setTheme(readAppTheme()));
    observer.observe(shell, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return <EmojiPicker
    width="100%"
    height={height}
    theme={theme}
    emojiStyle={EmojiStyle.NATIVE}
    emojiData={emojiData}
    lazyLoadEmojis
    searchPlaceHolder="Buscar emoji"
    previewConfig={{ showPreview: false }}
    onEmojiClick={onSelect}
  />;
}
