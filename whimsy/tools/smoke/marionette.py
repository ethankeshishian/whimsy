"""Marionette protocol v3 over a loopback socket; no Selenium dependency."""
import json
import socket
import time


class Marionette:
    def __init__(self, port, process, timeout=30):
        deadline = time.monotonic()+timeout
        while True:
            if process.poll() is not None:
                raise RuntimeError(f'App exited before Marionette: {process.returncode}')
            try:
                self.sock = socket.create_connection(('127.0.0.1', port), timeout=1)
                break
            except OSError:
                if time.monotonic() >= deadline:
                    raise TimeoutError('Marionette did not start')
                time.sleep(.1)
        self.sock.settimeout(35)
        hello = self.receive()
        if hello.get('marionetteProtocol') != 3:
            raise RuntimeError(f'Unsupported Marionette greeting: {hello}')
        self.serial = 0
        self.command('WebDriver:NewSession', {'capabilities': {'alwaysMatch': {'acceptInsecureCerts': False}}})
        self.command('WebDriver:SetTimeouts', {'script': 30000, 'pageLoad': 30000})
        self.context('chrome')

    def read(self, n):
        data = bytearray()
        while len(data) < n:
            part = self.sock.recv(n-len(data))
            if not part:
                raise ConnectionError('Marionette closed (app/content crash)')
            data.extend(part)
        return bytes(data)

    def receive(self):
        size = bytearray()
        while True:
            b = self.read(1)
            if b == b':':
                break
            size.extend(b)
            if len(size) > 12 or not size.isdigit():
                raise RuntimeError('Invalid Marionette frame')
        length = int(size)
        if not 0 < length <= 128*1024*1024:
            raise RuntimeError('Invalid Marionette frame length')
        return json.loads(self.read(length))

    def command(self, name, params=None):
        self.serial += 1
        packet = json.dumps([0, self.serial, name, params or {}]).encode()
        self.sock.sendall(str(len(packet)).encode()+b':'+packet)
        response = self.receive()
        if response[:2] != [1, self.serial]:
            raise RuntimeError(f'Unexpected Marionette reply: {response}')
        if response[2]:
            raise RuntimeError(f'{name}: {response[2]}')
        return response[3]

    def context(self, name):
        self.command('Marionette:SetContext', {'value': name})

    def script(self, source, args=None, asynchronous=False):
        result = self.command('WebDriver:ExecuteAsyncScript' if asynchronous else 'WebDriver:ExecuteScript', {
            'script': source, 'args': args or [], 'newSandbox': False,
            'sandbox': None, 'scriptTimeout': 30000,
        })
        return result.get('value') if isinstance(result, dict) and 'value' in result else result

    def close(self):
        self.sock.close()
