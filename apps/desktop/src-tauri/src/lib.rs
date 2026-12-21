mod engine;

use std::sync::Arc;
use std::time::Duration;

use engine::{Engine, EngineStatus};
use tauri::{Manager, RunEvent};

/// Longest a single `engine_status` call waits for the engine to come up.
const MAX_STATUS_WAIT_MS: u64 = 10_000;

/// Port and token of the local engine, once it is ready (the UI polls this at startup).
#[tauri::command]
async fn engine_status(
    engine: tauri::State<'_, Arc<Engine>>,
    wait_ms: Option<u64>,
) -> Result<EngineStatus, String> {
    let engine = Arc::clone(&engine);
    let wait = Duration::from_millis(wait_ms.unwrap_or(0).min(MAX_STATUS_WAIT_MS));
    tauri::async_runtime::spawn_blocking(move || engine.status(wait))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn restart_engine(engine: tauri::State<'_, Arc<Engine>>) {
    engine.start();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let engine = Engine::new();
    engine.start();

    tauri::Builder::default()
        .manage(Arc::clone(&engine))
        .invoke_handler(tauri::generate_handler![engine_status, restart_engine])
        .build(tauri::generate_context!())
        .expect("error while building the AccentForge shell")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<Arc<Engine>>().stop();
            }
        });
}
