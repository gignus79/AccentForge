//! Lifecycle of the local Python engine (PRD §2.2).
//!
//! The shell starts `uv run engine --port 0 --parent-pid <pid>`, reads the
//! `ENGINE_READY port=<n> token=<t>` line from its stdout and hands port and token to the
//! WebView. The engine also exits on its own when this process dies (it watches `--parent-pid`).

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;

/// The first launch may run `uv sync`, so the engine gets generous time to come up.
const READY_TIMEOUT: Duration = Duration::from_secs(120);
const ENGINE_DIR_ENV: &str = "ACCENTFORGE_ENGINE_DIR";
const UV_ENV: &str = "ACCENTFORGE_UV";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum EngineStatus {
    Starting,
    Ready { port: u16, token: String },
    Failed { message: String },
}

pub struct Engine {
    status: Mutex<EngineStatus>,
    changed: Condvar,
    child: Mutex<Option<Child>>,
    generation: Mutex<u64>,
}

/// Parses `ENGINE_READY port=<n> token=<t>`.
pub fn parse_ready_line(line: &str) -> Option<(u16, String)> {
    let rest = line.trim().strip_prefix("ENGINE_READY ")?;
    let mut port = None;
    let mut token = None;
    for part in rest.split_whitespace() {
        if let Some(v) = part.strip_prefix("port=") {
            port = v.parse::<u16>().ok();
        } else if let Some(v) = part.strip_prefix("token=") {
            token = Some(v.to_string()).filter(|t| !t.is_empty());
        }
    }
    Some((port?, token?))
}

fn engine_dir() -> PathBuf {
    match std::env::var_os(ENGINE_DIR_ENV) {
        Some(dir) => PathBuf::from(dir),
        // Development layout: apps/desktop/src-tauri -> services/engine.
        None => Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../services/engine"),
    }
}

fn find_uv() -> Option<PathBuf> {
    if let Some(uv) = std::env::var_os(UV_ENV) {
        return Some(PathBuf::from(uv));
    }
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_default();
    // Apps started from Finder do not get the shell's PATH: try the usual install places too.
    let from_path = std::env::var_os("PATH")
        .map(|p| {
            std::env::split_paths(&p)
                .map(|d| d.join("uv"))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    from_path
        .into_iter()
        .chain([
            home.join(".local/bin/uv"),
            home.join(".cargo/bin/uv"),
            PathBuf::from("/opt/homebrew/bin/uv"),
            PathBuf::from("/usr/local/bin/uv"),
        ])
        .find(|p| p.is_file())
}

fn forward<R: Read + Send + 'static>(stream: R, prefix: &'static str) {
    thread::spawn(move || {
        for line in BufReader::new(stream).lines().map_while(Result::ok) {
            eprintln!("[{prefix}] {line}");
        }
    });
}

impl Engine {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            status: Mutex::new(EngineStatus::Starting),
            changed: Condvar::new(),
            child: Mutex::new(None),
            generation: Mutex::new(0),
        })
    }

    fn set_status(&self, generation: u64, status: EngineStatus) {
        // A stale reader thread (from before a restart) must not overwrite the new state.
        if *self.generation.lock().unwrap() != generation {
            return;
        }
        *self.status.lock().unwrap() = status;
        self.changed.notify_all();
    }

    /// Starts (or restarts) the engine process. Never blocks on the engine itself.
    pub fn start(self: &Arc<Self>) {
        self.stop();
        let generation = {
            let mut g = self.generation.lock().unwrap();
            *g += 1;
            *g
        };
        *self.status.lock().unwrap() = EngineStatus::Starting;
        self.changed.notify_all();

        let Some(uv) = find_uv() else {
            self.set_status(
                generation,
                EngineStatus::Failed {
                    message: "uv non trovato: installalo o imposta ACCENTFORGE_UV".into(),
                },
            );
            return;
        };
        let dir = engine_dir();
        let spawned = Command::new(uv)
            .args(["run", "engine", "--port", "0", "--parent-pid"])
            .arg(std::process::id().to_string())
            .current_dir(&dir)
            .env_remove("VIRTUAL_ENV") // an active Anaconda env would confuse uv
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn();
        let mut child = match spawned {
            Ok(child) => child,
            Err(err) => {
                let message = format!("avvio del motore fallito ({}): {err}", dir.display());
                self.set_status(generation, EngineStatus::Failed { message });
                return;
            }
        };
        let stdout = child.stdout.take().expect("piped stdout");
        if let Some(stderr) = child.stderr.take() {
            forward(stderr, "engine");
        }
        *self.child.lock().unwrap() = Some(child);

        let me = Arc::clone(self);
        thread::spawn(move || {
            let mut ready = false;
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if !ready && let Some((port, token)) = parse_ready_line(&line) {
                    ready = true;
                    me.set_status(generation, EngineStatus::Ready { port, token });
                    continue;
                }
                println!("[engine] {line}");
            }
            let message = if ready {
                "il motore si è chiuso inaspettatamente"
            } else {
                "il motore si è chiuso prima di essere pronto"
            };
            me.set_status(
                generation,
                EngineStatus::Failed {
                    message: message.into(),
                },
            );
        });

        let me = Arc::clone(self);
        thread::spawn(move || {
            thread::sleep(READY_TIMEOUT);
            let still_starting = *me.status.lock().unwrap() == EngineStatus::Starting;
            if still_starting {
                me.set_status(
                    generation,
                    EngineStatus::Failed {
                        message: "il motore non risponde".into(),
                    },
                );
            }
        });
    }

    /// The current status, waiting up to `wait` while the engine is still starting.
    pub fn status(&self, wait: Duration) -> EngineStatus {
        let deadline = Instant::now() + wait;
        let mut status = self.status.lock().unwrap();
        while *status == EngineStatus::Starting {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                break;
            }
            status = self.changed.wait_timeout(status, left).unwrap().0;
        }
        status.clone()
    }

    pub fn stop(&self) {
        if let Some(mut child) = self.child.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ready_line() {
        assert_eq!(
            parse_ready_line("ENGINE_READY port=51234 token=abc_DEF-1\n"),
            Some((51234, "abc_DEF-1".to_string()))
        );
        assert_eq!(
            parse_ready_line("ENGINE_READY token=t port=1"),
            Some((1, "t".to_string()))
        );
    }

    #[test]
    fn rejects_other_lines() {
        assert_eq!(parse_ready_line("INFO: started"), None);
        assert_eq!(parse_ready_line("ENGINE_READY port=x token=t"), None);
        assert_eq!(parse_ready_line("ENGINE_READY port=1 token="), None);
        assert_eq!(parse_ready_line("ENGINE_READY port=70000 token=t"), None);
    }

    #[test]
    fn status_wait_times_out_while_starting() {
        let engine = Engine::new();
        let t0 = Instant::now();
        assert_eq!(
            engine.status(Duration::from_millis(30)),
            EngineStatus::Starting
        );
        assert!(t0.elapsed() >= Duration::from_millis(30));
    }
}
