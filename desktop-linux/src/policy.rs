//! Decisões puras de origem e navegação (espelham
//! `desktop/Concord.Desktop/Security/TrustedOriginPolicy.cs` e
//! `WebViewHost/PopoutWindowPolicy.cs`).
//!
//! Ameaça modelada: uma navegação para outra origem dentro da janela do app,
//! que herdaria microfone e câmera já concedidos. Defesa: o frame principal só
//! carrega a origem confiável; o resto vai para o navegador padrão, e só se for
//! `http`/`https` (o sistema nunca interpreta um esquema arbitrário).

use url::{Origin, Url};

#[derive(Debug, Clone)]
pub struct TrustedOrigin {
    origin: Origin,
}

impl TrustedOrigin {
    pub fn new(url: &Url) -> Self {
        Self { origin: url.origin() }
    }

    /// Comparação estrita de origem (esquema + host + porta), como o navegador
    /// faz. Nunca troque por prefixo de string ou checagem de subdomínio.
    pub fn is_trusted(&self, candidate: &str) -> bool {
        match Url::parse(candidate) {
            Ok(url) => {
                let origin = url.origin();
                origin.is_tuple() && origin == self.origin
            }
            Err(_) => false,
        }
    }

    /// `https://host[:porta]`, o formato que o DevTools espera em `Browser.grantPermissions`.
    pub fn serialized(&self) -> String {
        self.origin.ascii_serialization()
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum MainFrameNavigation {
    Allow,
    /// Cancela e reabre no navegador padrão.
    OpenExternally(String),
    Block,
}

pub fn decide_main_frame(policy: &TrustedOrigin, target: &str) -> MainFrameNavigation {
    if is_blank(target) || policy.is_trusted(target) {
        MainFrameNavigation::Allow
    } else if let Some(url) = external_url(target) {
        MainFrameNavigation::OpenExternally(url)
    } else {
        MainFrameNavigation::Block
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum SecondaryWindow {
    /// `about:blank` (ou ainda sem endereço): o popout da transmissão, que a
    /// página desenha por portal. Também é como um link `_blank` nasce antes de
    /// navegar, por isso a decisão se repete a cada mudança de endereço.
    Keep,
    CloseAndOpenExternally(String),
    Close,
}

/// Qualquer janela além da principal. Como no Windows, todo `window.open`/`_blank`
/// com endereço de verdade vai para o navegador padrão, inclusive da própria origem.
pub fn decide_secondary_window(target: &str) -> SecondaryWindow {
    if target.is_empty() || is_blank(target) {
        SecondaryWindow::Keep
    } else if let Some(url) = external_url(target) {
        SecondaryWindow::CloseAndOpenExternally(url)
    } else {
        SecondaryWindow::Close
    }
}

fn is_blank(target: &str) -> bool {
    target.eq_ignore_ascii_case("about:blank") || target.to_ascii_lowercase().starts_with("about:blank#")
}

/// Só `http`/`https` saem para o navegador padrão, normalizados pelo parser.
pub fn external_url(raw: &str) -> Option<String> {
    let url = Url::parse(raw).ok()?;
    matches!(url.scheme(), "http" | "https").then(|| url.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy() -> TrustedOrigin {
        TrustedOrigin::new(&Url::parse("https://concordbeta.lucasmoreira.cc/sala/1").unwrap())
    }

    #[test]
    fn trusts_only_the_exact_origin() {
        let p = policy();
        assert!(p.is_trusted("https://concordbeta.lucasmoreira.cc/"));
        assert!(p.is_trusted("https://concordbeta.lucasmoreira.cc:443/x?y#z"));
        assert!(p.is_trusted("https://CONCORDBETA.lucasmoreira.cc/"));
        assert!(!p.is_trusted("http://concordbeta.lucasmoreira.cc/"));
        assert!(!p.is_trusted("https://concordbeta.lucasmoreira.cc:8443/"));
        assert!(!p.is_trusted("https://evil.concordbeta.lucasmoreira.cc/"));
        assert!(!p.is_trusted("https://concordbeta.lucasmoreira.cc.evil.com/"));
        assert!(!p.is_trusted("https://concordbeta.lucasmoreira.cc@evil.com/"));
        assert!(!p.is_trusted("data:text/html,oi"));
        assert!(!p.is_trusted(""));
    }

    #[test]
    fn serializes_origin_for_permissions() {
        assert_eq!(policy().serialized(), "https://concordbeta.lucasmoreira.cc");
    }

    #[test]
    fn main_frame_stays_on_trusted_origin() {
        let p = policy();
        assert_eq!(decide_main_frame(&p, "https://concordbeta.lucasmoreira.cc/c/2"), MainFrameNavigation::Allow);
        assert_eq!(decide_main_frame(&p, "about:blank"), MainFrameNavigation::Allow);
        assert_eq!(
            decide_main_frame(&p, "https://youtube.com/watch?v=1"),
            MainFrameNavigation::OpenExternally("https://youtube.com/watch?v=1".into())
        );
        assert_eq!(decide_main_frame(&p, "file:///etc/passwd"), MainFrameNavigation::Block);
        assert_eq!(decide_main_frame(&p, "javascript:alert(1)"), MainFrameNavigation::Block);
        assert_eq!(decide_main_frame(&p, "chrome://settings"), MainFrameNavigation::Block);
    }

    #[test]
    fn secondary_windows_only_stay_blank() {
        assert_eq!(decide_secondary_window("about:blank"), SecondaryWindow::Keep);
        assert_eq!(decide_secondary_window(""), SecondaryWindow::Keep);
        assert_eq!(
            decide_secondary_window("https://concordbeta.lucasmoreira.cc/convite/x"),
            SecondaryWindow::CloseAndOpenExternally("https://concordbeta.lucasmoreira.cc/convite/x".into())
        );
        assert_eq!(decide_secondary_window("chrome://newtab/"), SecondaryWindow::Close);
        assert_eq!(decide_secondary_window("steam://run/1"), SecondaryWindow::Close);
    }
}
