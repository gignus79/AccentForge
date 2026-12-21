"""`engine` command: start the local backend for the Tauri shell (PRD §2.2).

Binds 127.0.0.1 on the requested port (0 = a free one), then prints exactly one line on stdout:

    ENGINE_READY port=<port> token=<token>

The shell reads it and passes port and token to the WebView. Logs go to stderr. The process
exits by itself when its parent dies, so a crashed UI never leaves the engine running.
"""

from __future__ import annotations

import argparse
import logging
import os
import secrets
import socket
import sys
import threading
import time

import uvicorn

from engine.api.app import create_app
from engine.api.context import EngineContext
from engine.core.app_config import default_app_config
from engine.core.components import make_is_downloaded, make_loaders
from engine.core.config import default_scoring_config
from engine.core.jobs import HeavyJobQueue
from engine.core.models import ModelManager
from engine.core.secrets import KeychainStore, RedactingFilter
from engine.db.database import Database
from engine.llm.client import anthropic_factory

log = logging.getLogger("engine")

# Grace period for a clean uvicorn shutdown before the watchdog forces the exit.
_FORCED_EXIT_AFTER_S = 5.0


def _parent_alive(pid: int, is_direct_parent: bool) -> bool:
    # A dead direct parent re-parents us to launchd (and its pid may later be reused).
    if is_direct_parent and os.getppid() != pid:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def _watch_parent(pid: int, server: uvicorn.Server, poll_s: float) -> None:
    is_direct_parent = os.getppid() == pid
    while _parent_alive(pid, is_direct_parent):
        time.sleep(poll_s)
    log.warning("parent process %d is gone: shutting down", pid)
    server.should_exit = True
    time.sleep(_FORCED_EXIT_AFTER_S)
    os._exit(0)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="engine", description="AccentForge local engine")
    ap.add_argument("--port", type=int, default=0, help="0 = pick a free port")
    ap.add_argument(
        "--parent-pid", type=int, default=None, help="exit when this process dies (default: ppid)"
    )
    ap.add_argument("--no-prewarm", action="store_true", help="do not load models at startup")
    args = ap.parse_args(argv)

    app_cfg = default_app_config()
    if args.no_prewarm:
        app_cfg = app_cfg.model_copy(
            update={"models": app_cfg.models.model_copy(update={"prewarm": False})}
        )
    scoring_cfg = default_scoring_config()
    srv = app_cfg.server
    logging.basicConfig(
        stream=sys.stderr,
        level=srv.log_level.upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    for handler in logging.getLogger().handlers:
        handler.addFilter(RedactingFilter())
    app_cfg.paths.resolved_data_dir().mkdir(parents=True, exist_ok=True)

    db = Database(app_cfg.data_path(app_cfg.storage.db_file))
    db.migrate()
    jobs = HeavyJobQueue()
    ctx = EngineContext(
        app_cfg=app_cfg,
        scoring_cfg=scoring_cfg,
        token=secrets.token_urlsafe(srv.token_bytes),
        models=ModelManager(make_loaders(scoring_cfg), jobs, make_is_downloaded(scoring_cfg)),
        jobs=jobs,
        db=db,
        keys=KeychainStore(app_cfg.keychain.service, app_cfg.keychain.account),
        llm=anthropic_factory(app_cfg.llm),
    )
    app = create_app(ctx)

    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((srv.host, args.port))
    sock.listen()  # accept (queue) connections as soon as ENGINE_READY is printed
    port = sock.getsockname()[1]

    config = uvicorn.Config(app, log_level=srv.log_level, access_log=False)
    server = uvicorn.Server(config)
    parent = args.parent_pid if args.parent_pid is not None else os.getppid()
    threading.Thread(
        target=_watch_parent,
        args=(parent, server, srv.parent_poll_seconds),
        name="parent-watchdog",
        daemon=True,
    ).start()

    print(f"ENGINE_READY port={port} token={ctx.token}", flush=True)
    server.run(sockets=[sock])


if __name__ == "__main__":
    main()
