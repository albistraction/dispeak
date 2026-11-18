//! Escolha do Chromium e linha de comando dele.
//!
//! Ordem: `DISPEAK_CHROMIUM` → Chromium empacotado ao lado do executável
//! (`chromium/chrome`, o AppImage da F3) → Chrome/Chromium no `PATH`.
//! Precisa ser Chromium: a E2EE do SFU (ADR 0004) depende da transformação de
//! quadros codificados, que o WebKitGTK não tem (ADR 0007).

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

pub const PATH_CANDIDATES: &[&str] = &["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"];

pub fn locate(override_path: Option<&Path>, exe_dir: Option<&Path>, path_var: Option<&OsStr>, is_executable: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    if let Some(path) = override_path {
        return is_executable(path).then(|| path.to_path_buf());
    }
    if let Some(bundled) = exe_dir.map(|dir| dir.join("chromium").join("chrome")) {
        if is_executable(&bundled) {
            return Some(bundled);
        }
    }
    let dirs: Vec<PathBuf> = path_var.map(|value| std::env::split_paths(value).collect()).unwrap_or_default();
    PATH_CANDIDATES
        .iter()
        .flat_map(|name| dirs.iter().map(move |dir| dir.join(name)))
        .find(|candidate| is_executable(candidate))
}

#[cfg(unix)]
pub fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path).map(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0).unwrap_or(false)
}

/// Recursos ligados num único `--enable-features` (o Chromium só lê o último).
/// Captura de tela pelo portal no Wayland e codificação/decodificação por
/// hardware (VA-API; o driver NVIDIA entra pelo mesmo caminho via nvidia-vaapi).
/// Nome desconhecido numa versão do Chromium é ignorado por ele.
pub const ENABLED_FEATURES: &[&str] = &[
    "WebRTCPipeWireCapturer",
    "AcceleratedVideoEncoder",
    "AcceleratedVideoDecodeLinuxGL",
    "AcceleratedVideoDecodeLinuxZeroCopyGL",
    "VaapiVideoEncoder",
    "VaapiVideoDecoder",
    "VaapiVideoDecodeLinuxGL",
];

pub fn launch_args(web_url: &str, profile_dir: &Path) -> Vec<String> {
    vec![
        // DevTools por pipe nos descritores 3/4 herdados: nenhuma porta de rede aberta.
        "--remote-debugging-pipe".into(),
        format!("--user-data-dir={}", profile_dir.display()),
        format!("--app={web_url}"),
        "--class=Dispeak".into(),
        "--no-first-run".into(),
        "--no-default-browser-check".into(),
        "--ozone-platform-hint=auto".into(),
        format!("--enable-features={}", ENABLED_FEATURES.join(",")),
        // Como no Windows (WebViewProcessPriority): janela escondida ou coberta
        // não pode frear timers nem o renderer da chamada.
        "--disable-background-timer-throttling".into(),
        "--disable-renderer-backgrounding".into(),
        "--disable-backgrounding-occluded-windows".into(),
        // O Windows concede autoplay à origem confiável; aqui é por flag.
        "--autoplay-policy=no-user-gesture-required".into(),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn exists(set: &[&str]) -> impl Fn(&Path) -> bool {
        let set: HashSet<PathBuf> = set.iter().map(PathBuf::from).collect();
        move |path| set.contains(path)
    }

    #[test]
    fn override_wins_even_if_others_exist() {
        let found = locate(Some(Path::new("/opt/c/chrome")), None, Some(OsStr::new("/usr/bin")), exists(&["/opt/c/chrome", "/usr/bin/chromium"]));
        assert_eq!(found, Some(PathBuf::from("/opt/c/chrome")));
    }

    #[test]
    fn missing_override_does_not_fall_back() {
        let found = locate(Some(Path::new("/nao/existe")), None, Some(OsStr::new("/usr/bin")), exists(&["/usr/bin/chromium"]));
        assert_eq!(found, None);
    }

    #[test]
    fn bundled_before_path() {
        let found = locate(None, Some(Path::new("/app")), Some(OsStr::new("/usr/bin")), exists(&["/app/chromium/chrome", "/usr/bin/chromium"]));
        assert_eq!(found, Some(PathBuf::from("/app/chromium/chrome")));
    }

    #[test]
    fn prefers_chrome_then_chromium_on_path() {
        let found = locate(None, None, Some(OsStr::new("/usr/local/bin:/usr/bin")), exists(&["/usr/bin/chromium", "/usr/bin/google-chrome-stable"]));
        assert_eq!(found, Some(PathBuf::from("/usr/bin/google-chrome-stable")));
    }

    #[test]
    fn none_when_nothing_installed() {
        assert_eq!(locate(None, None, Some(OsStr::new("/usr/bin")), exists(&[])), None);
    }

    #[test]
    fn args_open_app_with_own_profile_and_single_feature_flag() {
        let args = launch_args("https://x.example/", Path::new("/data/dispeak/chromium-profile"));
        assert!(args.contains(&"--remote-debugging-pipe".to_string()));
        assert!(args.contains(&"--app=https://x.example/".to_string()));
        assert!(args.contains(&"--user-data-dir=/data/dispeak/chromium-profile".to_string()));
        assert_eq!(args.iter().filter(|a| a.starts_with("--enable-features=")).count(), 1);
        assert!(!args.iter().any(|a| a.starts_with("--remote-debugging-port")));
    }
}
