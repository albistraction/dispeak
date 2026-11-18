//! Chrome DevTools Protocol pelo `--remote-debugging-pipe`: mensagens JSON
//! separadas por um byte nulo, comandos no descritor 3 do Chromium, respostas e
//! eventos no 4.

use serde_json::{json, Value};
use std::io::{self, Write};

/// Junta os pedaços lidos do pipe e devolve cada mensagem completa.
#[derive(Default)]
pub struct Framer {
    buffer: Vec<u8>,
}

/// Teto de uma mensagem: um evento do DevTools nunca chega perto disto; acima,
/// é lixo no pipe e a conexão é dada como perdida.
pub const MAX_MESSAGE_BYTES: usize = 64 * 1024 * 1024;

impl Framer {
    pub fn push(&mut self, chunk: &[u8]) -> io::Result<Vec<Value>> {
        self.buffer.extend_from_slice(chunk);
        let mut messages = Vec::new();
        while let Some(end) = self.buffer.iter().position(|&byte| byte == 0) {
            let frame: Vec<u8> = self.buffer.drain(..=end).collect();
            let body = &frame[..frame.len() - 1];
            if body.is_empty() {
                continue;
            }
            match serde_json::from_slice::<Value>(body) {
                Ok(value) => messages.push(value),
                Err(error) => eprintln!("dispeak: mensagem do DevTools ilegível, ignorada: {error}"),
            }
        }
        if self.buffer.len() > MAX_MESSAGE_BYTES {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "mensagem do DevTools grande demais"));
        }
        Ok(messages)
    }
}

pub fn encode(id: u64, method: &str, params: Value, session_id: Option<&str>) -> Vec<u8> {
    let mut message = json!({ "id": id, "method": method, "params": params });
    if let Some(session) = session_id {
        message["sessionId"] = Value::String(session.to_string());
    }
    let mut bytes = serde_json::to_vec(&message).expect("Value sempre serializa");
    bytes.push(0);
    bytes
}

/// Lado de escrita. Só a thread principal escreve; a leitura fica numa thread
/// própria (`main.rs`) e chega como `Incoming`.
pub struct Commander<W: Write> {
    writer: W,
    next_id: u64,
}

impl<W: Write> Commander<W> {
    pub fn new(writer: W) -> Self {
        Self { writer, next_id: 1 }
    }

    pub fn send(&mut self, method: &str, params: Value, session_id: Option<&str>) -> io::Result<u64> {
        let id = self.next_id;
        self.next_id += 1;
        self.writer.write_all(&encode(id, method, params, session_id))?;
        self.writer.flush()?;
        Ok(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_on_nul_across_chunks() {
        let mut framer = Framer::default();
        assert!(framer.push(br#"{"id":1,"res"#).unwrap().is_empty());
        let messages = framer.push(b"ult\":{}}\0{\"method\":\"X\"}\0{\"id\"").unwrap();
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[0]["id"], 1);
        assert_eq!(messages[1]["method"], "X");
        let rest = framer.push(b":3}\0").unwrap();
        assert_eq!(rest[0]["id"], 3);
    }

    #[test]
    fn skips_garbage_and_empty_frames() {
        let mut framer = Framer::default();
        let messages = framer.push(b"\0nao-json\0{\"id\":2}\0").unwrap();
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0]["id"], 2);
    }

    #[test]
    fn encodes_with_session_and_terminator() {
        let bytes = encode(7, "Page.enable", json!({}), Some("S1"));
        assert_eq!(*bytes.last().unwrap(), 0);
        let value: Value = serde_json::from_slice(&bytes[..bytes.len() - 1]).unwrap();
        assert_eq!(value["id"], 7);
        assert_eq!(value["method"], "Page.enable");
        assert_eq!(value["sessionId"], "S1");
    }

    #[test]
    fn commander_numbers_commands() {
        let mut commander = Commander::new(Vec::new());
        assert_eq!(commander.send("A", json!({}), None).unwrap(), 1);
        assert_eq!(commander.send("B", json!({}), None).unwrap(), 2);
        assert_eq!(commander.writer.iter().filter(|&&b| b == 0).count(), 2);
    }
}
