#!/usr/bin/env python3
"""Tiny stdlib Marionette client, usable as a module or CLI.

mn.py [--port N] [--async] [--content] FILE_OR_- [args...]
Async scripts call the last argument with their result. CLI arguments stay strings.
"""
import argparse
import json
import socket
import sys
from pathlib import Path


class MarionetteError(RuntimeError):
    """An error returned by Marionette."""


class Client:
    def __init__(self, port=18765, timeout=120, context="chrome"):
        self.socket = socket.create_connection(("127.0.0.1", port), timeout=timeout)
        self.buffer = b""
        self.message_id = 0
        try:
            self._recv()  # Protocol greeting.
            self.session = self.cmd("WebDriver:NewSession", {"capabilities": {}})
            self.set_context(context)
        except BaseException:
            self.socket.close()
            raise

    def _recv(self):
        def more():
            chunk = self.socket.recv(1 << 20)
            if not chunk:
                raise ConnectionError("Marionette closed the connection")
            self.buffer += chunk

        while b":" not in self.buffer:
            more()
        size, self.buffer = self.buffer.split(b":", 1)
        size = int(size)
        if not 0 < size <= 128 * 1024 * 1024:
            raise ConnectionError("Invalid Marionette frame size")
        while len(self.buffer) < size:
            more()
        payload, self.buffer = self.buffer[:size], self.buffer[size:]
        return json.loads(payload)

    def cmd(self, name, params=None):
        self.message_id += 1
        payload = json.dumps([0, self.message_id, name, params or {}]).encode()
        self.socket.sendall(str(len(payload)).encode() + b":" + payload)
        while True:
            reply = self._recv()
            if reply[0] == 1 and reply[1] == self.message_id:
                if reply[2]:
                    raise MarionetteError(json.dumps(reply[2])[:4000])
                return reply[3]

    def set_context(self, context):
        return self.cmd("Marionette:SetContext", {"value": context})

    def execute(self, script, args=None, *, asynchronous=False, timeout=30000):
        name = "WebDriver:ExecuteAsyncScript" if asynchronous else "WebDriver:ExecuteScript"
        result = self.cmd(name, {"script": script, "args": args or [],
                                "scriptTimeout": timeout, "sandbox": None})
        return result.get("value") if isinstance(result, dict) else result

    def close(self):
        # The owner kills its isolated process group; don't let DeleteSession hang cleanup.
        self.socket.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18765)
    parser.add_argument("--async", dest="asynchronous", action="store_true")
    parser.add_argument("--content", action="store_true")
    parser.add_argument("file", help="JavaScript file, or - for stdin")
    parser.add_argument("args", nargs="*")
    options = parser.parse_args()
    source = sys.stdin.read() if options.file == "-" else Path(options.file).read_text()
    with Client(options.port, timeout=600,
                context="content" if options.content else "chrome") as client:
        try:
            print(json.dumps(client.execute(source, options.args,
                             asynchronous=options.asynchronous, timeout=590000), indent=1))
        finally:
            client.cmd("WebDriver:DeleteSession")


if __name__ == "__main__":
    main()
