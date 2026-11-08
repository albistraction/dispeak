import { apiUrl } from "../api-client";
import { displayedMediaUrl as resolveDisplayedMediaUrl } from "../media-url";
import { getRuntimeConfig } from "../runtime-config";

export const mediaCdnUrl = () => getRuntimeConfig().mediaCdnUrl;
export const profileMediaUrl = (url?: string | null) => url ? resolveDisplayedMediaUrl(url, mediaCdnUrl(), apiUrl()) : "";
