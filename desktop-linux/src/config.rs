//! Único ponto de leitura de variáveis de ambiente do app (espelha
//! `desktop/Concord.Desktop/Configuration/DesktopEnvironment.cs`).

use std::path::PathBuf;
use url::Url;

/// Domínio de produção que o backend libera no CORS. Mesmo valor do cliente
/// Windows (`DesktopEnvironment.DefaultWebUrl`): o subdomínio do Railway carrega
/// a página, mas o login falha com "Failed to fetch" fora desta origem.
pub const DEFAULT_WEB_URL: &str = "https://concordbeta.lucasmoreira.cc";

#[derive(Debug, Clone)]
pub struct Config {
    /// Página aberta na janela; a origem dela é a única confiável.
    pub web_url: Url,
    /// Pasta de dados do app (perfil do Chromium, lock da instância única).
    pub data_dir: PathBuf,
    /// Onde fica o socket da instância única (`$XDG_RUNTIME_DIR/dispeak` se houver).
    pub runtime_dir: PathBuf,
    /// Executável do Chromium escolhido à mão (`DISPEAK_CHROMIUM`).
    pub chromium_override: Option<PathBuf>,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        Self::from_lookup(|key| std::env::var(key).ok().filter(|value| !value.is_empty()))
    }

    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Result<Self, String> {
        let raw = get("CONCORD_WEB_URL").unwrap_or_else(|| DEFAULT_WEB_URL.to_string());
        let web_url = Url::parse(&raw).map_err(|error| format!("CONCORD_WEB_URL inválida ({raw}): {error}"))?;
        if web_url.scheme() != "https" && !is_loopback_http(&web_url) {
            return Err(format!("CONCORD_WEB_URL precisa ser https (ou http em localhost): {raw}"));
        }

        let data_home = absolute(get("XDG_DATA_HOME"))
            .or_else(|| absolute(get("HOME")).map(|home| home.join(".local").join("share")))
            .ok_or("sem XDG_DATA_HOME nem HOME para guardar os dados do app")?;
        let data_dir = data_home.join("dispeak");
        let runtime_dir = absolute(get("XDG_RUNTIME_DIR")).map(|dir| dir.join("dispeak")).unwrap_or_else(|| data_dir.clone());

        Ok(Self { web_url, data_dir, runtime_dir, chromium_override: get("DISPEAK_CHROMIUM").map(PathBuf::from) })
    }

    pub fn profile_dir(&self) -> PathBuf {
        self.data_dir.join("chromium-profile")
    }
}

fn is_loopback_http(url: &Url) -> bool {
    url.scheme() == "http" && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

/// A especificação XDG manda ignorar caminho relativo nessas variáveis.
fn absolute(value: Option<String>) -> Option<PathBuf> {
    value.map(PathBuf::from).filter(|path| path.is_absolute())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn config(vars: &[(&str, &str)]) -> Result<Config, String> {
        let map: HashMap<String, String> = vars.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        Config::from_lookup(|key| map.get(key).cloned())
    }

    #[test]
    fn uses_production_url_by_default() {
        let cfg = config(&[("HOME", "/home/ana")]).unwrap();
        assert_eq!(cfg.web_url.as_str(), "https://concordbeta.lucasmoreira.cc/");
        assert_eq!(cfg.data_dir, PathBuf::from("/home/ana/.local/share/dispeak"));
        assert_eq!(cfg.runtime_dir, cfg.data_dir);
    }

    #[test]
    fn prefers_xdg_dirs() {
        let cfg = config(&[("HOME", "/home/ana"), ("XDG_DATA_HOME", "/data"), ("XDG_RUNTIME_DIR", "/run/user/1000")]).unwrap();
        assert_eq!(cfg.data_dir, PathBuf::from("/data/dispeak"));
        assert_eq!(cfg.runtime_dir, PathBuf::from("/run/user/1000/dispeak"));
    }

    #[test]
    fn ignores_relative_xdg_dirs() {
        let cfg = config(&[("HOME", "/home/ana"), ("XDG_DATA_HOME", "relativo")]).unwrap();
        assert_eq!(cfg.data_dir, PathBuf::from("/home/ana/.local/share/dispeak"));
    }

    #[test]
    fn rejects_plain_http_outside_localhost() {
        assert!(config(&[("HOME", "/h"), ("CONCORD_WEB_URL", "http://example.com")]).is_err());
        assert!(config(&[("HOME", "/h"), ("CONCORD_WEB_URL", "http://localhost:3000")]).is_ok());
        assert!(config(&[("HOME", "/h"), ("CONCORD_WEB_URL", "não é url")]).is_err());
    }

    #[test]
    fn needs_somewhere_to_store_data() {
        assert!(config(&[]).is_err());
    }
}
