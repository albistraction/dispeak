function trimTrailingSlash(value: string) {
  return value.replace(/\/$/, "");
}

export function displayedMediaUrl(rawUrl: string, mediaCdnUrl: string, apiUrl: string) {
  const url = rawUrl.trim();
  const cdn = trimTrailingSlash(mediaCdnUrl.trim());
  if (cdn && url.startsWith(`${cdn}/`)) return url;

  // Versões antigas podiam salvar por engano o endpoint privado da API S3 do
  // R2. O caminho do objeto continua válido; ao configurar o domínio público,
  // reapontamos essas mensagens sem alterar o registro no banco.
  if (cdn) {
    try {
      const parsed = new URL(url);
      const concordPathIndex = parsed.pathname.indexOf("/concord/");
      if (parsed.protocol === "https:" && parsed.hostname.endsWith(".r2.cloudflarestorage.com") && concordPathIndex >= 0)
        return `${cdn}${parsed.pathname.slice(concordPathIndex)}`;
    } catch { /* a API validará endereços externos inválidos */ }
  }

  return `${trimTrailingSlash(apiUrl)}/api/media/proxy?url=${encodeURIComponent(url)}`;
}
