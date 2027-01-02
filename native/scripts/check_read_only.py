#!/usr/bin/env python3
"""Safe helper smoke check: never sends start/input or requests permission."""
import json
from pathlib import Path
import selectors
import signal
import subprocess
import sys
import time

binary = Path(sys.argv[1] if len(sys.argv) > 1 else "native/.build/release/desktop-link-helper").resolve(strict=True)


def launch():
    command = ["/usr/bin/arch", "-x86_64", str(binary)] if "--intel" in sys.argv[2:] else [str(binary)]
    return subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0)


def exchange(process, request):
    process.stdin.write((json.dumps(request, separators=(",", ":")) + "\n").encode())
    selector = selectors.DefaultSelector()
    selector.register(process.stdout, selectors.EVENT_READ)
    try:
        assert selector.select(8), "timed out waiting for read-only reply"
        reply = json.loads(process.stdout.readline())
        assert reply["id"] == request["id"], reply
        return reply
    finally:
        selector.close()


process = launch()
try:
    status = exchange(process, {"id": "status", "method": "status", "params": {}})
    assert status["ok"] is True
    value = status["value"]
    assert set(value) == {"platform", "screenRecording", "accessibility", "capturing", "directAccess", "permanentAccess", "helperVersion"}
    assert value["helperVersion"] == "0.3.0-preview.7"
    assert value["directAccess"] is True and value["permanentAccess"] is True
    assert value["platform"] == "darwin" and value["capturing"] is False
    assert all(isinstance(value[key], bool) for key in ("screenRecording", "accessibility", "capturing"))
    assert exchange(process, {"id":"restore","method":"restore","params":{"owner":"0"*64}}) == {"id":"restore","ok":True,"value":None}
    invalid = exchange(process, {"id": "invalid", "method": "status", "params": {"extra": True}})
    assert invalid["ok"] is False and invalid["error"]["code"] == "invalid_request"
    stopped = exchange(process, {"id": "shutdown", "method": "shutdown", "params": {}})
    assert stopped == {"id": "shutdown", "ok": True, "value": None}
    process.stdin.close()
    assert process.wait(timeout=8) == 0
    assert process.stdout.read() == b"", "unexpected events/diagnostics on stdout"
    print("PASS status preflight schema, strict status fields, shutdown; capturing=false")
finally:
    if process.poll() is None:
        process.terminate()
        process.wait(timeout=8)

for kind in ("eof", "sigterm"):
    process = launch()
    try:
        exchange(process, {"id": "status", "method": "status", "params": {}})
        if kind == "eof":
            process.stdin.close()
        else:
            process.send_signal(signal.SIGTERM)
        assert process.wait(timeout=8) == 0
        assert process.stdout.read() == b""
        print("PASS idle " + kind + " clean exit; no capture/input")
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=8)
