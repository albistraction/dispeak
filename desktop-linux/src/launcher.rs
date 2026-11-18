//! Abre o Chromium com o DevTools nos descritores 3 (comandos) e 4 (eventos).

use std::fs::File;
use std::io;
use std::os::fd::{FromRawFd, RawFd};
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};

pub struct Browser {
    pub child: Child,
    /// Escrevemos aqui; o Chromium lê no descritor 3.
    pub commands: File,
    /// Lemos daqui; o Chromium escreve no descritor 4.
    pub events: File,
}

fn pipe() -> io::Result<(RawFd, RawFd)> {
    let mut fds = [0 as RawFd; 2];
    // SAFETY: `fds` tem espaço para os dois descritores. O_CLOEXEC: nenhum outro
    // processo filho (xdg-open, por exemplo) herda as pontas.
    if unsafe { libc::pipe2(fds.as_mut_ptr(), libc::O_CLOEXEC) } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok((fds[0], fds[1]))
}

fn close(fd: RawFd) {
    // SAFETY: descritor nosso, fechado uma única vez.
    unsafe { libc::close(fd) };
}

pub fn spawn(executable: &Path, args: &[String]) -> io::Result<Browser> {
    let (command_read, command_write) = pipe()?;
    let (event_read, event_write) = match pipe() {
        Ok(fds) => fds,
        Err(error) => {
            close(command_read);
            close(command_write);
            return Err(error);
        }
    };

    let mut command = Command::new(executable);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::inherit());
    // SAFETY: entre fork e exec só chamamos fcntl/dup2, que são async-signal-safe.
    // As pontas vão primeiro para descritores >= 10 (com CLOEXEC) e só então para
    // 3 e 4: se o pipe tivesse nascido justamente no 3 ou no 4, um dup2 direto
    // apagaria a outra ponta ou manteria o CLOEXEC, e o Chromium não veria o pipe.
    unsafe {
        command.pre_exec(move || {
            let high_read = libc::fcntl(command_read, libc::F_DUPFD_CLOEXEC, 10);
            let high_write = libc::fcntl(event_write, libc::F_DUPFD_CLOEXEC, 10);
            if high_read < 0 || high_write < 0 || libc::dup2(high_read, 3) < 0 || libc::dup2(high_write, 4) < 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }

    let spawned = command.spawn();
    close(command_read);
    close(event_write);
    match spawned {
        // SAFETY: descritores abertos por `pipe()` acima, agora com um único dono cada.
        Ok(child) => Ok(Browser { child, commands: unsafe { File::from_raw_fd(command_write) }, events: unsafe { File::from_raw_fd(event_read) } }),
        Err(error) => {
            close(command_write);
            close(event_read);
            Err(error)
        }
    }
}

/// Link externo no navegador padrão. A URL já passou por `policy::external_url`
/// (só http/https) e vai como argumento, nunca por shell.
pub fn open_externally(url: &str) {
    match Command::new("xdg-open").arg(url).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() {
        // Espera numa thread para não deixar processo zumbi.
        Ok(mut child) => {
            std::thread::spawn(move || child.wait());
        }
        Err(error) => eprintln!("dispeak: não foi possível abrir o link no navegador padrão: {error}"),
    }
}
