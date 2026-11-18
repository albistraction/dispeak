//! Regras da janela aplicadas pelo DevTools. Lógica pura: recebe mensagens do
//! Chromium e devolve `Action`s, que `main.rs` executa. Assim dá para testar
//! sem um navegador.
//!
//! - A primeira página sem opener é a janela principal; o frame principal dela
//!   tem o mesmo id do alvo.
//! - Navegação de documento do frame principal passa por `Fetch`: só a origem
//!   confiável carrega, o resto é cancelado e (se `http`/`https`) reaberto fora.
//! - Outras janelas: só `about:blank` fica (popout da transmissão).
//! - Microfone e câmera concedidos só à origem confiável.

use crate::policy::{decide_main_frame, decide_secondary_window, MainFrameNavigation, SecondaryWindow, TrustedOrigin};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pending {
    AttachMain,
    WindowForActivate,
}

#[derive(Debug, PartialEq)]
pub enum Action {
    Send { method: &'static str, params: Value, session: Option<String>, expect: Option<Pending> },
    OpenExternally(String),
    Quit,
}

fn send(method: &'static str, params: Value) -> Action {
    Action::Send { method, params, session: None, expect: None }
}

/// Um redirecionamento em loop para fora não pode abrir uma aba atrás da outra.
const EXTERNAL_OPEN_INTERVAL: Duration = Duration::from_secs(1);

pub struct Session {
    policy: TrustedOrigin,
    main_target: Option<String>,
    main_session: Option<String>,
    pending: HashMap<u64, Pending>,
    last_external_open: Option<Instant>,
    closing: bool,
}

impl Session {
    pub fn new(policy: TrustedOrigin) -> Self {
        Self { policy, main_target: None, main_session: None, pending: HashMap::new(), last_external_open: None, closing: false }
    }

    pub fn start(&self) -> Vec<Action> {
        vec![
            send("Target.setDiscoverTargets", json!({ "discover": true })),
            send("Browser.grantPermissions", json!({ "origin": self.policy.serialized(), "permissions": ["audioCapture", "videoCapture"] })),
        ]
    }

    pub fn expect(&mut self, id: u64, pending: Pending) {
        self.pending.insert(id, pending);
    }

    /// Outra execução do app pediu para trazer a janela à frente.
    pub fn activate(&self) -> Vec<Action> {
        match &self.main_target {
            Some(target) => vec![
                send("Target.activateTarget", json!({ "targetId": target })),
                Action::Send { method: "Browser.getWindowForTarget", params: json!({ "targetId": target }), session: None, expect: Some(Pending::WindowForActivate) },
            ],
            None => Vec::new(),
        }
    }

    pub fn handle(&mut self, message: &Value, now: Instant) -> Vec<Action> {
        if let Some(id) = message.get("id").and_then(Value::as_u64) {
            return self.handle_response(id, message);
        }
        let params = &message["params"];
        match message.get("method").and_then(Value::as_str) {
            Some("Target.targetCreated") => self.on_target(&params["targetInfo"], true, now),
            Some("Target.targetInfoChanged") => self.on_target(&params["targetInfo"], false, now),
            Some("Target.targetDestroyed") => self.on_target_destroyed(params["targetId"].as_str().unwrap_or_default()),
            Some("Fetch.requestPaused") if self.main_session.is_some() && message["sessionId"].as_str() == self.main_session.as_deref() => self.on_request_paused(params, now),
            _ => Vec::new(),
        }
    }

    fn handle_response(&mut self, id: u64, message: &Value) -> Vec<Action> {
        let pending = self.pending.remove(&id);
        if let Some(error) = message.get("error") {
            eprintln!("dispeak: comando {id} ({pending:?}) recusado pelo Chromium: {error}");
            return Vec::new();
        }
        let result = &message["result"];
        match pending {
            Some(Pending::AttachMain) => {
                let Some(session) = result["sessionId"].as_str() else { return Vec::new() };
                self.main_session = Some(session.to_string());
                let on_main = |method: &'static str, params: Value| Action::Send { method, params, session: Some(session.to_string()), expect: None };
                vec![
                    on_main("Page.enable", json!({})),
                    on_main("Fetch.enable", json!({ "patterns": [{ "urlPattern": "*", "resourceType": "Document", "requestStage": "Request" }] })),
                ]
            }
            Some(Pending::WindowForActivate) => {
                let minimized = result["bounds"]["windowState"].as_str() == Some("minimized");
                match result["windowId"].as_u64() {
                    Some(window_id) if minimized => vec![send("Browser.setWindowBounds", json!({ "windowId": window_id, "bounds": { "windowState": "normal" } }))],
                    _ => Vec::new(),
                }
            }
            None => Vec::new(),
        }
    }

    fn on_target(&mut self, info: &Value, created: bool, now: Instant) -> Vec<Action> {
        if info["type"].as_str() != Some("page") {
            return Vec::new();
        }
        let Some(target_id) = info["targetId"].as_str() else { return Vec::new() };
        let url = info["url"].as_str().unwrap_or_default();

        if self.main_target.is_none() {
            if created && info.get("openerId").map_or(true, Value::is_null) {
                self.main_target = Some(target_id.to_string());
                return vec![Action::Send { method: "Target.attachToTarget", params: json!({ "targetId": target_id, "flatten": true }), session: None, expect: Some(Pending::AttachMain) }];
            }
            return Vec::new();
        }
        if self.main_target.as_deref() == Some(target_id) {
            return Vec::new();
        }

        let close = send("Target.closeTarget", json!({ "targetId": target_id }));
        match decide_secondary_window(url) {
            SecondaryWindow::Keep => Vec::new(),
            SecondaryWindow::Close => vec![close],
            SecondaryWindow::CloseAndOpenExternally(external) => {
                let mut actions = vec![close];
                actions.extend(self.open_externally(external, now));
                actions
            }
        }
    }

    fn on_target_destroyed(&mut self, target_id: &str) -> Vec<Action> {
        if self.main_target.as_deref() != Some(target_id) || self.closing {
            return Vec::new();
        }
        // Fechou a janela principal: fecha o resto (popouts) e encerra.
        self.closing = true;
        vec![send("Browser.close", json!({})), Action::Quit]
    }

    fn on_request_paused(&mut self, params: &Value, now: Instant) -> Vec<Action> {
        let Some(request_id) = params["requestId"].as_str() else { return Vec::new() };
        let session = self.main_session.clone();
        let reply = |method: &'static str, params: Value| Action::Send { method, params, session: session.clone(), expect: None };
        let resume = reply("Fetch.continueRequest", json!({ "requestId": request_id }));

        let is_main_document = params["resourceType"].as_str() == Some("Document") && params["frameId"].as_str().is_some() && params["frameId"].as_str() == self.main_target.as_deref();
        if !is_main_document {
            return vec![resume];
        }
        let abort = reply("Fetch.failRequest", json!({ "requestId": request_id, "errorReason": "Aborted" }));
        match decide_main_frame(&self.policy, params["request"]["url"].as_str().unwrap_or_default()) {
            MainFrameNavigation::Allow => vec![resume],
            MainFrameNavigation::Block => vec![abort],
            MainFrameNavigation::OpenExternally(url) => {
                let mut actions = vec![abort];
                actions.extend(self.open_externally(url, now));
                actions
            }
        }
    }

    fn open_externally(&mut self, url: String, now: Instant) -> Option<Action> {
        if self.last_external_open.is_some_and(|last| now.duration_since(last) < EXTERNAL_OPEN_INTERVAL) {
            eprintln!("dispeak: link externo ignorado (outro aberto há menos de 1 s)");
            return None;
        }
        self.last_external_open = Some(now);
        Some(Action::OpenExternally(url))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use url::Url;

    const ORIGIN: &str = "https://app.example";

    fn session() -> Session {
        Session::new(TrustedOrigin::new(&Url::parse(ORIGIN).unwrap()))
    }

    fn created(id: &str, url: &str, opener: Option<&str>) -> Value {
        let mut info = json!({ "targetId": id, "type": "page", "url": url });
        if let Some(opener) = opener {
            info["openerId"] = json!(opener);
        }
        json!({ "method": "Target.targetCreated", "params": { "targetInfo": info } })
    }

    fn methods(actions: &[Action]) -> Vec<&str> {
        actions.iter().filter_map(|a| if let Action::Send { method, .. } = a { Some(*method) } else { None }).collect()
    }

    /// Janela principal "M" anexada com a sessão "S".
    fn attached() -> Session {
        let mut s = session();
        let now = Instant::now();
        let actions = s.handle(&created("M", ORIGIN, None), now);
        assert_eq!(methods(&actions), ["Target.attachToTarget"]);
        s.expect(10, Pending::AttachMain);
        let actions = s.handle(&json!({ "id": 10, "result": { "sessionId": "S" } }), now);
        assert_eq!(methods(&actions), ["Page.enable", "Fetch.enable"]);
        s
    }

    fn paused(url: &str, frame: &str, kind: &str) -> Value {
        json!({ "method": "Fetch.requestPaused", "sessionId": "S", "params": { "requestId": "R", "frameId": frame, "resourceType": kind, "request": { "url": url } } })
    }

    #[test]
    fn start_grants_media_to_trusted_origin_only() {
        let actions = session().start();
        let Action::Send { params, .. } = &actions[1] else { panic!() };
        assert_eq!(params["origin"], ORIGIN);
        assert_eq!(params["permissions"], json!(["audioCapture", "videoCapture"]));
    }

    #[test]
    fn trusted_navigation_continues() {
        let mut s = attached();
        let actions = s.handle(&paused("https://app.example/sala", "M", "Document"), Instant::now());
        assert_eq!(methods(&actions), ["Fetch.continueRequest"]);
    }

    #[test]
    fn foreign_navigation_is_cancelled_and_opened_outside() {
        let mut s = attached();
        let actions = s.handle(&paused("https://youtube.com/x", "M", "Document"), Instant::now());
        assert_eq!(methods(&actions), ["Fetch.failRequest"]);
        assert_eq!(actions[1], Action::OpenExternally("https://youtube.com/x".into()));
    }

    #[test]
    fn iframes_and_subresources_are_not_touched() {
        let mut s = attached();
        assert_eq!(methods(&s.handle(&paused("https://youtube.com/embed", "IFRAME", "Document"), Instant::now())), ["Fetch.continueRequest"]);
        assert_eq!(methods(&s.handle(&paused("https://cdn.example/a.js", "M", "Script"), Instant::now())), ["Fetch.continueRequest"]);
    }

    #[test]
    fn pauses_from_other_sessions_are_ignored() {
        let mut s = attached();
        let mut message = paused("https://youtube.com/x", "M", "Document");
        message["sessionId"] = json!("OUTRA");
        assert!(s.handle(&message, Instant::now()).is_empty());
    }

    #[test]
    fn external_opens_are_rate_limited() {
        let mut s = attached();
        let now = Instant::now();
        assert_eq!(s.handle(&paused("https://a.com/", "M", "Document"), now).len(), 2);
        assert_eq!(s.handle(&paused("https://b.com/", "M", "Document"), now + Duration::from_millis(200)).len(), 1);
        assert_eq!(s.handle(&paused("https://c.com/", "M", "Document"), now + Duration::from_secs(2)).len(), 2);
    }

    #[test]
    fn blank_popout_stays_but_navigating_it_closes_it() {
        let mut s = attached();
        let now = Instant::now();
        assert!(s.handle(&created("P", "about:blank", Some("M")), now).is_empty());
        let changed = json!({ "method": "Target.targetInfoChanged", "params": { "targetInfo": { "targetId": "P", "type": "page", "url": "https://app.example/convite" } } });
        let actions = s.handle(&changed, now);
        assert_eq!(methods(&actions), ["Target.closeTarget"]);
        assert_eq!(actions[1], Action::OpenExternally("https://app.example/convite".into()));
    }

    #[test]
    fn browser_pages_are_closed() {
        let mut s = attached();
        assert_eq!(methods(&s.handle(&created("N", "chrome://newtab/", None), Instant::now())), ["Target.closeTarget"]);
    }

    #[test]
    fn closing_main_window_quits_once() {
        let mut s = attached();
        let destroyed = json!({ "method": "Target.targetDestroyed", "params": { "targetId": "M" } });
        let actions = s.handle(&destroyed, Instant::now());
        assert_eq!(methods(&actions), ["Browser.close"]);
        assert_eq!(actions[1], Action::Quit);
        assert!(s.handle(&destroyed, Instant::now()).is_empty());
    }

    #[test]
    fn activate_restores_minimized_window() {
        let mut s = attached();
        assert_eq!(methods(&s.activate()), ["Target.activateTarget", "Browser.getWindowForTarget"]);
        s.expect(20, Pending::WindowForActivate);
        let actions = s.handle(&json!({ "id": 20, "result": { "windowId": 3, "bounds": { "windowState": "minimized" } } }), Instant::now());
        assert_eq!(methods(&actions), ["Browser.setWindowBounds"]);
        s.expect(21, Pending::WindowForActivate);
        assert!(s.handle(&json!({ "id": 21, "result": { "windowId": 3, "bounds": { "windowState": "maximized" } } }), Instant::now()).is_empty());
    }

    #[test]
    fn non_page_targets_never_become_main() {
        let mut s = session();
        let worker = json!({ "method": "Target.targetCreated", "params": { "targetInfo": { "targetId": "W", "type": "service_worker", "url": ORIGIN } } });
        assert!(s.handle(&worker, Instant::now()).is_empty());
        assert_eq!(methods(&s.handle(&created("M", ORIGIN, None), Instant::now())), ["Target.attachToTarget"]);
    }
}
