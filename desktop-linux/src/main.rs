//! Dispeak Desktop para Linux (ADR 0007). Casca em volta do frontend web:
//! abre a página num Chromium em modo app e aplica as regras da janela pelo
//! DevTools. Não vê mídia, não fala com o backend e não abre porta de rede.

// Fora do Linux só os módulos puros compilam (para `cargo test` em qualquer máquina).
#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

mod browser;
mod cdp;
mod config;
mod policy;
mod session;

#[cfg(target_os = "linux")]
mod launcher;
#[cfg(target_os = "linux")]
mod single_instance;

use std::process::ExitCode;

fn main() -> ExitCode {
    match app::run() {
        Ok(code) => code,
        Err(error) => {
            eprintln!("dispeak: {error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(not(target_os = "linux"))]
mod app {
    pub fn run() -> Result<std::process::ExitCode, String> {
        Err("este executável é só para Linux; no Windows use o Dispeak Desktop (desktop/)".into())
    }
}

#[cfg(target_os = "linux")]
mod app {
    use crate::cdp::{Commander, Framer};
    use crate::config::Config;
    use crate::launcher;
    use crate::policy::TrustedOrigin;
    use crate::session::{Action, Session};
    use crate::single_instance::{self, Instance};
    use crate::browser;
    use serde_json::Value;
    use std::fs::File;
    use std::io::Read;
    use std::process::ExitCode;
    use std::sync::mpsc::{self, Sender};
    use std::time::Instant;

    enum Incoming {
        Cdp(Value),
        /// O Chromium fechou o pipe (saiu).
        Closed,
        /// Outra execução pediu para trazer a janela à frente.
        Activate,
    }

    pub fn run() -> Result<ExitCode, String> {
        let config = Config::from_env()?;

        let (lock, listener) = match single_instance::acquire(&config.runtime_dir).map_err(|e| format!("instância única: {e}"))? {
            Instance::Secondary => return Ok(ExitCode::SUCCESS),
            Instance::Primary { lock, listener } => (lock, listener),
        };

        let exe_dir = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|dir| dir.to_path_buf()));
        let path_var = std::env::var_os("PATH");
        let chromium = browser::locate(config.chromium_override.as_deref(), exe_dir.as_deref(), path_var.as_deref(), browser::is_executable)
            .ok_or("nenhum Chrome ou Chromium encontrado. Instale o Google Chrome ou o Chromium (pacote deb/rpm), ou aponte DISPEAK_CHROMIUM para o executável")?;

        std::fs::create_dir_all(config.profile_dir()).map_err(|e| format!("pasta do perfil: {e}"))?;
        let args = browser::launch_args(config.web_url.as_str(), &config.profile_dir());
        let mut chrome = launcher::spawn(&chromium, &args).map_err(|e| format!("não foi possível abrir {}: {e}", chromium.display()))?;

        let (tx, rx) = mpsc::channel();
        spawn_reader(chrome.events, tx.clone());
        let activate_tx = tx.clone();
        std::thread::spawn(move || single_instance::serve(listener, move || {
            let _ = activate_tx.send(Incoming::Activate);
        }));
        drop(tx);

        let mut session = Session::new(TrustedOrigin::new(&config.web_url));
        let mut commander = Commander::new(chrome.commands);
        let start = session.start();
        let mut quit = execute(&mut commander, &mut session, start);

        while !quit {
            let actions = match rx.recv() {
                Ok(Incoming::Cdp(message)) => session.handle(&message, Instant::now()),
                Ok(Incoming::Activate) => session.activate(),
                Ok(Incoming::Closed) | Err(_) => break,
            };
            quit = execute(&mut commander, &mut session, actions);
        }

        // Fechar o pipe de comandos faz o Chromium encerrar, se ainda estiver aberto.
        drop(commander);
        let status = chrome.child.wait().map_err(|e| e.to_string())?;
        drop(lock);
        Ok(if status.success() { ExitCode::SUCCESS } else { ExitCode::FAILURE })
    }

    /// Executa as ações. Devolve `true` quando é hora de sair.
    fn execute(commander: &mut Commander<File>, session: &mut Session, actions: Vec<Action>) -> bool {
        let mut quit = false;
        for action in actions {
            match action {
                Action::Send { method, params, session: target_session, expect } => match commander.send(method, params, target_session.as_deref()) {
                    Ok(id) => {
                        if let Some(pending) = expect {
                            session.expect(id, pending);
                        }
                    }
                    Err(error) => {
                        eprintln!("dispeak: pipe do DevTools fechado ({method}): {error}");
                        return true;
                    }
                },
                Action::OpenExternally(url) => launcher::open_externally(&url),
                Action::Quit => quit = true,
            }
        }
        quit
    }

    fn spawn_reader(mut events: File, tx: Sender<Incoming>) {
        std::thread::spawn(move || {
            let mut framer = Framer::default();
            let mut chunk = vec![0u8; 64 * 1024];
            loop {
                let read = match events.read(&mut chunk) {
                    Ok(0) => break,
                    Ok(read) => read,
                    Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                };
                match framer.push(&chunk[..read]) {
                    Ok(messages) => {
                        for message in messages {
                            if tx.send(Incoming::Cdp(message)).is_err() {
                                return;
                            }
                        }
                    }
                    Err(error) => {
                        eprintln!("dispeak: {error}");
                        break;
                    }
                }
            }
            let _ = tx.send(Incoming::Closed);
        });
    }
}
