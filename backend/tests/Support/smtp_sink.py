"""A tiny real SMTP sink for local end-to-end delivery checks.

It speaks enough SMTP for Laravel/Symfony's transport (EHLO, MAIL, RCPT,
DATA, RSET, NOOP, QUIT) and writes every accepted message to disk. It is a
development/test tool, not part of the application runtime.

Usage:
    python backend/tests/Support/smtp_sink.py 2526
"""

from __future__ import annotations

import os
import socketserver
import sys
import threading
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(os.environ.get("SMTP_SINK_DIR", ROOT / "storage" / "logs" / "smtp-sink"))
OUTPUT.mkdir(parents=True, exist_ok=True)
LOCK = threading.Lock()


class SMTPHandler(socketserver.StreamRequestHandler):
    def reply(self, text: str) -> None:
        self.wfile.write((text + "\r\n").encode("utf-8"))
        self.wfile.flush()

    def handle(self) -> None:
        self.reply("220 localhost CVO SMTP sink")
        data_lines: list[bytes] | None = None

        while True:
            raw = self.rfile.readline()
            if not raw:
                break

            if data_lines is not None:
                if raw.rstrip(b"\r\n") == b".":
                    self.write_message(b"".join(data_lines))
                    data_lines = None
                    self.reply("250 2.0.0 Message accepted")
                else:
                    data_lines.append(raw)
                continue

            line = raw.decode("utf-8", "replace").rstrip("\r\n")
            command = line.split(" ", 1)[0].upper()

            if command in {"EHLO", "HELO"}:
                self.reply("250-localhost")
                self.reply("250-8BITMIME")
                self.reply("250 SIZE 52428800")
            elif command in {"MAIL", "RCPT", "RSET", "NOOP"}:
                self.reply("250 2.0.0 OK")
            elif command == "DATA":
                data_lines = []
                self.reply("354 End data with <CR><LF>.<CR><LF>")
            elif command == "QUIT":
                self.reply("221 2.0.0 Bye")
                break
            elif command == "AUTH":
                # The sink does not authenticate; a configured username is
                # irrelevant because the app only sends AUTH when challenged.
                self.reply("502 5.5.1 Authentication not required")
            else:
                self.reply("250 2.0.0 OK")

    def write_message(self, payload: bytes) -> None:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        name = f"message-{stamp}-{threading.get_ident()}.eml"

        with LOCK:
            (OUTPUT / name).write_bytes(payload)
            with (OUTPUT / "messages.log").open("ab") as log:
                log.write(f"\n===== {name} =====\n".encode("utf-8"))
                log.write(payload)
                log.write(b"\n")
        print(f"accepted {name} ({len(payload)} bytes)", flush=True)


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 2526
    host = sys.argv[2] if len(sys.argv) > 2 else "0.0.0.0"

    print(f"SMTP sink listening on {host}:{port}; writing to {OUTPUT}", flush=True)
    with Server((host, port), SMTPHandler) as server:
        server.serve_forever()
