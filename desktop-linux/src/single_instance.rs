//! Uma instância por usuário: a segunda execução acorda a primeira e sai
//! (espelha `desktop/Concord.Desktop/Shell/SingleInstance.cs`).
//!
//! O `flock` num arquivo de lock decide quem é a primeira de forma atômica; o
//! socket Unix ao lado só leva o pedido "activate". Tudo fica numa pasta 0700
//! do próprio usuário (`$XDG_RUNTIME_DIR/dispeak`).

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::Path;

pub const ACTIVATE: &[u8] = b"activate\n";

pub enum Instance {
    /// Esta é a primeira. Segure o `File` até o fim: soltar o lock libera a vaga.
    Primary { lock: File, listener: UnixListener },
    Secondary,
}

pub fn acquire(dir: &Path) -> io::Result<Instance> {
    fs::DirBuilder::new().recursive(true).mode(0o700).create(dir)?;
    fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    let socket_path = dir.join("instance.sock");

    let lock = OpenOptions::new().create(true).truncate(false).write(true).mode(0o600).open(dir.join("instance.lock"))?;
    // SAFETY: descritor válido, pertence a `lock` durante a chamada.
    if unsafe { libc::flock(lock.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
        let error = io::Error::last_os_error();
        if error.raw_os_error() != Some(libc::EWOULDBLOCK) {
            return Err(error);
        }
        // Já existe uma rodando. Se o pedido falhar, ela continua aberta; só não vem à frente.
        if let Ok(mut stream) = UnixStream::connect(&socket_path) {
            let _ = stream.write_all(ACTIVATE);
        }
        return Ok(Instance::Secondary);
    }

    // Com o lock na mão, qualquer socket que sobrou é de uma execução que morreu.
    match fs::remove_file(&socket_path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
        _ => {}
    }
    let listener = UnixListener::bind(&socket_path)?;
    fs::set_permissions(&socket_path, fs::Permissions::from_mode(0o600))?;
    Ok(Instance::Primary { lock, listener })
}

/// Chama `on_activate` a cada pedido válido. Roda numa thread própria.
pub fn serve(listener: UnixListener, on_activate: impl Fn()) {
    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        // Um cliente parado não pode travar os próximos pedidos.
        let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(1)));
        let mut request = Vec::with_capacity(ACTIVATE.len());
        if stream.take(ACTIVATE.len() as u64).read_to_end(&mut request).is_ok() && request == ACTIVATE {
            on_activate();
        }
    }
}
