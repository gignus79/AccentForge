//! Lifecycle of the local Python engine (PRD §2.2).
//!
//! The shell starts `uv run engine --port 0 --parent-pid <pid>`, reads the
//! `ENGINE_READY port=<n> token=<t>` line from its stdout and hands port and token to the
//! WebView. The engine also exits on its own when this process dies (it watches `--parent-pid`).
//!
//! The engine project is either a source checkout (development) or the copy shipped inside the
//! app bundle. The bundled copy is never written to: uv builds its environment in the app's
//! data folder, which on the first launch means downloading Python and the dependencies.

use std::ffi::OsStr;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde::Serialize;

/// An existing environment only has to start Python and bind the port.
const READY_TIMEOUT: Duration = Duration::from_secs(120);
/// The first launch of the packaged app installs Python and every dependency first.
const FIRST_RUN_TIMEOUT: Duration = Duration::from_secs(30 * 60);
/// How often the watchdog looks at the engine while it is starting.
const WATCHDOG_POLL: Duration = Duration::from_millis(500);
/// Longest piece of engine output quoted in a failure message.
const MAX_DETAIL_CHARS: usize = 300;

pub const ENGINE_DIR_ENV: &str = "ACCENTFORGE_ENGINE_DIR";
const UV_ENV: &str = "ACCENTFORGE_UV";
/// Folder of the engine project inside the bundle's resources (see `tauri.bundle.conf.json`).
const BUNDLED_ENGINE_DIR: &str = "engine";
const PROJECT_FILE: &str = "pyproject.toml";
/// Sub-folders of the bundled engine's state folder.
const STATE_VENV_DIR: &str = "venv";
const STATE_PYCACHE_DIR: &str = "pycache";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum EngineStatus {
    /// `first_run`: the engine's environment is being installed, which takes minutes.
    Starting {
        first_run: bool,
    },
    Ready {
        port: u16,
        token: String,
    },
    Failed {
        message: String,
    },
}

impl EngineStatus {
    fn is_starting(&self) -> bool {
        matches!(self, EngineStatus::Starting { .. })
    }
}

/// Where the engine project is, which decides how uv has to run it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EngineLocation {
    /// A source checkout: uv keeps its `.venv` next to the sources.
    Checkout(PathBuf),
    /// The copy inside the app bundle. It stays untouched: the virtual environment and the
    /// bytecode cache live in `state`.
    Bundled { project: PathBuf, state: PathBuf },
}

impl EngineLocation {
    fn project(&self) -> &Path {
        match self {
            EngineLocation::Checkout(dir) => dir,
            EngineLocation::Bundled { project, .. } => project,
        }
    }

    /// True when starting the engine has to install its environment first.
    fn needs_install(&self) -> bool {
        match self {
            EngineLocation::Checkout(_) => false,
            EngineLocation::Bundled { state, .. } => !state.join(STATE_VENV_DIR).exists(),
        }
    }
}

/// The engine project shipped in the app's resources, if this build has one.
pub fn bundled_project(resource_dir: &Path) -> Option<PathBuf> {
    let project = resource_dir.join(BUNDLED_ENGINE_DIR);
    project.join(PROJECT_FILE).is_file().then_some(project)
}

/// The checkout this binary was built from (apps/desktop/src-tauri -> services/engine).
/// Development builds only: a release binary must not carry the build machine's paths.
pub fn development_project() -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    return Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../services/engine"));
    #[cfg(not(debug_assertions))]
    return None;
}

/// Picks the engine to run: an explicit override wins, then the bundled copy, then the checkout.
pub fn locate(
    override_dir: Option<PathBuf>,
    bundled: Option<PathBuf>,
    state_root: Option<PathBuf>,
    development: Option<PathBuf>,
) -> Option<EngineLocation> {
    if let Some(dir) = override_dir {
        return Some(EngineLocation::Checkout(dir));
    }
    match (bundled, state_root) {
        (Some(project), Some(root)) => Some(EngineLocation::Bundled {
            project,
            state: root.join(BUNDLED_ENGINE_DIR),
        }),
        _ => development.map(EngineLocation::Checkout),
    }
}

pub struct Engine {
    /// `None`: a release build without the bundled engine and without an override.
    location: Option<EngineLocation>,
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

/// The uv invocation for an engine location.
fn engine_command(uv: &OsStr, location: &EngineLocation, parent_pid: u32) -> Command {
    let mut cmd = Command::new(uv);
    cmd.arg("run");
    if let EngineLocation::Bundled { state, .. } = location {
        // The lockfile shipped with the app is the truth, and the bundle must not change:
        // no re-locking, no development tools, nothing written next to the sources.
        cmd.args(["--frozen", "--no-dev"])
            .env("UV_PROJECT_ENVIRONMENT", state.join(STATE_VENV_DIR))
            .env("PYTHONPYCACHEPREFIX", state.join(STATE_PYCACHE_DIR));
    }
    cmd.args(["engine", "--port", "0", "--parent-pid"])
        .arg(parent_pid.to_string())
        .current_dir(location.project())
        .env_remove("VIRTUAL_ENV"); // an active Anaconda env would confuse uv
    cmd
}

/// Removes anything that looks like the session token and caps the length.
fn printable_detail(line: &str) -> String {
    let redacted: Vec<String> = line
        .split_whitespace()
        .map(|word| match word.find("token=") {
            Some(at) => format!("{}token=…", &word[..at]),
            None => word.to_string(),
        })
        .collect();
    redacted.join(" ").chars().take(MAX_DETAIL_CHARS).collect()
}

/// Copies the engine's stderr to ours and returns its last non-empty line.
fn forward_stderr<R: Read + Send + 'static>(stream: R) -> JoinHandle<Option<String>> {
    thread::spawn(move || {
        let mut last = None;
        for line in BufReader::new(stream).lines().map_while(Result::ok) {
            eprintln!("[engine] {line}");
            if !line.trim().is_empty() {
                last = Some(line);
            }
        }
        last
    })
}

fn exit_message(ready: bool, last_stderr: Option<String>) -> String {
    let what = if ready {
        "il motore si è chiuso inaspettatamente"
    } else {
        "il motore si è chiuso prima di essere pronto"
    };
    match last_stderr {
        Some(line) => format!("{what}: {}", printable_detail(&line)),
        None => what.to_string(),
    }
}

impl Engine {
    pub fn new(location: Option<EngineLocation>) -> Arc<Self> {
        Arc::new(Self {
            location,
            status: Mutex::new(EngineStatus::Starting { first_run: false }),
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

    fn fail(&self, generation: u64, message: String) {
        self.set_status(generation, EngineStatus::Failed { message });
    }

    /// Starts (or restarts) the engine process. Never blocks on the engine itself.
    pub fn start(self: &Arc<Self>) {
        self.stop();
        let generation = {
            let mut g = self.generation.lock().unwrap();
            *g += 1;
            *g
        };
        let first_run = self
            .location
            .as_ref()
            .is_some_and(EngineLocation::needs_install);
        *self.status.lock().unwrap() = EngineStatus::Starting { first_run };
        self.changed.notify_all();

        let Some(location) = &self.location else {
            let message = format!(
                "questa build non contiene il motore: ricreala con `make build` \
                 oppure imposta {ENGINE_DIR_ENV}"
            );
            self.fail(generation, message);
            return;
        };
        let Some(uv) = find_uv() else {
            let message = "uv non trovato: installalo (brew install uv) e riapri AccentForge, \
                           oppure imposta ACCENTFORGE_UV";
            self.fail(generation, message.into());
            return;
        };
        let dir = location.project();
        let spawned = engine_command(uv.as_os_str(), location, std::process::id())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn();
        let mut child = match spawned {
            Ok(child) => child,
            Err(err) => {
                let message = format!("avvio del motore fallito ({}): {err}", dir.display());
                self.fail(generation, message);
                return;
            }
        };
        let stdout = child.stdout.take().expect("piped stdout");
        let stderr = child.stderr.take().map(forward_stderr);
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
            // The process is gone: its stderr ends too, and its last line says why.
            let last_stderr = stderr.and_then(|reader| reader.join().ok().flatten());
            me.fail(generation, exit_message(ready, last_stderr));
        });

        let me = Arc::clone(self);
        let timeout = if first_run {
            FIRST_RUN_TIMEOUT
        } else {
            READY_TIMEOUT
        };
        thread::spawn(move || {
            let deadline = Instant::now() + timeout;
            // Polling keeps a restarted or finished start from holding a thread for the
            // whole timeout.
            while Instant::now() < deadline {
                thread::sleep(WATCHDOG_POLL);
                let superseded = *me.generation.lock().unwrap() != generation;
                if superseded || !me.status.lock().unwrap().is_starting() {
                    return;
                }
            }
            me.fail(generation, "il motore non risponde".into());
        });
    }

    /// The current status, waiting up to `wait` while the engine is still starting.
    pub fn status(&self, wait: Duration) -> EngineStatus {
        let deadline = Instant::now() + wait;
        let mut status = self.status.lock().unwrap();
        while status.is_starting() {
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

    fn checkout() -> EngineLocation {
        EngineLocation::Checkout(PathBuf::from("/src/engine"))
    }

    fn bundled(state: &Path) -> EngineLocation {
        EngineLocation::Bundled {
            project: PathBuf::from("/App.app/Contents/Resources/engine"),
            state: state.to_path_buf(),
        }
    }

    fn args(cmd: &Command) -> Vec<String> {
        cmd.get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect()
    }

    fn env_of(cmd: &Command, name: &str) -> Option<Option<PathBuf>> {
        cmd.get_envs()
            .find(|(key, _)| *key == OsStr::new(name))
            .map(|(_, value)| value.map(PathBuf::from))
    }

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
        let engine = Engine::new(Some(checkout()));
        let t0 = Instant::now();
        assert_eq!(
            engine.status(Duration::from_millis(30)),
            EngineStatus::Starting { first_run: false }
        );
        assert!(t0.elapsed() >= Duration::from_millis(30));
    }

    #[test]
    fn starting_status_tells_the_ui_about_a_first_run() {
        let json = serde_json::to_string(&EngineStatus::Starting { first_run: true }).unwrap();
        assert_eq!(json, r#"{"state":"starting","first_run":true}"#);
    }

    #[test]
    fn an_explicit_engine_folder_wins() {
        let location = locate(
            Some(PathBuf::from("/custom")),
            Some(PathBuf::from("/res/engine")),
            Some(PathBuf::from("/data")),
            Some(PathBuf::from("/dev")),
        );
        assert_eq!(
            location,
            Some(EngineLocation::Checkout(PathBuf::from("/custom")))
        );
    }

    #[test]
    fn the_bundled_engine_keeps_its_state_in_the_data_folder() {
        let location = locate(
            None,
            Some(PathBuf::from("/res/engine")),
            Some(PathBuf::from("/data")),
            None,
        );
        assert_eq!(
            location,
            Some(EngineLocation::Bundled {
                project: PathBuf::from("/res/engine"),
                state: PathBuf::from("/data/engine"),
            })
        );
    }

    #[test]
    fn without_a_bundled_engine_the_checkout_is_used() {
        let dev = PathBuf::from("/dev");
        let checkout = Some(EngineLocation::Checkout(dev.clone()));
        assert_eq!(
            locate(None, None, Some(PathBuf::from("/data")), Some(dev.clone())),
            checkout
        );
        // No writable folder for the environment: the bundle cannot be used.
        assert_eq!(
            locate(None, Some(PathBuf::from("/res/engine")), None, Some(dev)),
            checkout
        );
    }

    #[test]
    fn a_release_build_without_engine_has_nothing_to_run() {
        assert_eq!(locate(None, None, Some(PathBuf::from("/data")), None), None);
        let engine = Engine::new(None);
        engine.start();
        let EngineStatus::Failed { message } = engine.status(Duration::ZERO) else {
            panic!("an engine that cannot be found must fail at once");
        };
        assert!(message.contains(ENGINE_DIR_ENV), "{message}");
    }

    #[test]
    fn finds_the_bundled_project_only_when_it_is_there() {
        let root = std::env::temp_dir().join(format!("af-bundle-test-{}", std::process::id()));
        let project = root.join(BUNDLED_ENGINE_DIR);
        std::fs::create_dir_all(&project).unwrap();
        assert_eq!(bundled_project(&root), None);
        std::fs::write(project.join(PROJECT_FILE), "[project]\n").unwrap();
        assert_eq!(bundled_project(&root), Some(project));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_checkout_runs_with_plain_uv_run() {
        let cmd = engine_command(OsStr::new("uv"), &checkout(), 42);
        assert_eq!(
            args(&cmd),
            ["run", "engine", "--port", "0", "--parent-pid", "42"]
        );
        assert_eq!(cmd.get_current_dir(), Some(Path::new("/src/engine")));
        assert_eq!(env_of(&cmd, "UV_PROJECT_ENVIRONMENT"), None);
        assert_eq!(env_of(&cmd, "VIRTUAL_ENV"), Some(None));
    }

    #[test]
    fn the_bundled_engine_never_writes_into_the_bundle() {
        let state = PathBuf::from("/data/engine");
        let cmd = engine_command(OsStr::new("uv"), &bundled(&state), 42);
        assert_eq!(
            args(&cmd),
            [
                "run",
                "--frozen",
                "--no-dev",
                "engine",
                "--port",
                "0",
                "--parent-pid",
                "42"
            ]
        );
        assert_eq!(
            cmd.get_current_dir(),
            Some(Path::new("/App.app/Contents/Resources/engine"))
        );
        assert_eq!(
            env_of(&cmd, "UV_PROJECT_ENVIRONMENT"),
            Some(Some(state.join("venv")))
        );
        assert_eq!(
            env_of(&cmd, "PYTHONPYCACHEPREFIX"),
            Some(Some(state.join("pycache")))
        );
    }

    #[test]
    fn only_a_bundled_engine_without_environment_is_a_first_run() {
        assert!(!checkout().needs_install());
        let state = std::env::temp_dir().join(format!("af-state-test-{}", std::process::id()));
        std::fs::create_dir_all(&state).unwrap();
        assert!(bundled(&state).needs_install());
        std::fs::create_dir_all(state.join(STATE_VENV_DIR)).unwrap();
        assert!(!bundled(&state).needs_install());
        std::fs::remove_dir_all(&state).unwrap();
    }

    #[test]
    fn exit_message_quotes_the_last_error_without_the_token() {
        assert_eq!(
            exit_message(false, None),
            "il motore si è chiuso prima di essere pronto"
        );
        assert_eq!(
            exit_message(true, Some("ws /c/1?token=SECRET closed".into())),
            "il motore si è chiuso inaspettatamente: ws /c/1?token=… closed"
        );
        let long = "x".repeat(MAX_DETAIL_CHARS * 2);
        let message = exit_message(false, Some(long));
        assert!(message.ends_with(&"x".repeat(MAX_DETAIL_CHARS)));
        assert!(!message.ends_with(&"x".repeat(MAX_DETAIL_CHARS + 1)));
    }
}
