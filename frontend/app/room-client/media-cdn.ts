import { apiUrl } from "../api-client";
import { displayedMediaUrl as resolveDisplayedMediaUrl } from "../media-url";
import { getRuntimeConfig } from "../runtime-config";

export const mediaCdnUrl = () => getRuntimeConfig().mediaCdnUrl;
export const displayedMediaUrl = (url: string) => resolveDisplayedMediaUrl(url, mediaCdnUrl(), apiUrl());
