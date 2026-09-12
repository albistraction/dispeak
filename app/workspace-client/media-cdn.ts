import { API_URL } from "../api-client";
import { displayedMediaUrl as resolveDisplayedMediaUrl } from "../media-url";

export const MEDIA_CDN_URL = (process.env.NEXT_PUBLIC_MEDIA_CDN_URL ?? "").replace(/\/$/, "");
export const profileMediaUrl = (url?: string | null) => url ? resolveDisplayedMediaUrl(url, MEDIA_CDN_URL, API_URL) : "";
