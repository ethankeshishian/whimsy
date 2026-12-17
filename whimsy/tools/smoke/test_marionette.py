import json
import socket
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from whimsy.tools.smoke.marionette import Marionette


def packet(value):
    data=json.dumps(value).encode()
    return str(len(data)).encode()+b':'+data


class MarionetteTest(unittest.TestCase):
    def test_fragmented_protocol_and_remote_error(self):
        client,server=socket.socketpair()
        commands=[]
        errors=[]
        def peer():
            try:
                hello=packet({'marionetteProtocol':3})
                for byte in hello:
                    server.sendall(bytes([byte]))
                for _ in range(5):
                    length=b''
                    while (b:=server.recv(1)) != b':':
                        if not b:
                            raise EOFError('Disconnected before command')
                        length+=b
                    data=b''
                    while len(data)<int(length):
                        data+=server.recv(int(length)-len(data))
                    command=json.loads(data)
                    commands.append(command)
                    error={'error':'javascript error','message':'broken'} if command[2]=='Fail' else None
                    response=packet([1,command[1],error,{'value':'ok'}])
                    server.sendall(response[:3]);server.sendall(response[3:])
            except BaseException as error:
                errors.append(error)
            finally:
                server.close()
        thread=threading.Thread(target=peer,daemon=True);thread.start()
        with patch('socket.create_connection',return_value=client):
            mn=Marionette(123,SimpleNamespace(poll=lambda:None))
        try:
            self.assertEqual(mn.script('return "ok";'),'ok')
            with self.assertRaisesRegex(RuntimeError,'broken'):
                mn.command('Fail')
        finally:
            mn.close()
        thread.join(timeout=2)
        self.assertFalse(thread.is_alive())
        self.assertFalse(errors,errors)
        self.assertEqual([c[2] for c in commands],['WebDriver:NewSession','WebDriver:SetTimeouts',
                                                'Marionette:SetContext','WebDriver:ExecuteScript','Fail'])
        self.assertIsNone(commands[3][3]['sandbox'])

    def test_bad_frame_is_rejected(self):
        client,server=socket.socketpair()
        try:
            mn=object.__new__(Marionette);mn.sock=client
            server.sendall(b'invalid:')
            with self.assertRaisesRegex(RuntimeError,'Invalid Marionette frame'):
                mn.receive()
        finally:
            client.close();server.close()


if __name__=='__main__':
    unittest.main()
