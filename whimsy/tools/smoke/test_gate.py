"""Publish smoke failures must stop packaging, including dry runs."""
import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch

from whimsy.tools.smoke.run import gate_passed, selection, ENGINES, ENGINE_SCENARIOS, SCENARIOS

ROOT=Path(__file__).resolve().parents[2]


class GateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec=importlib.util.spec_from_file_location('smoke_publish_test',ROOT/'publish.py')
        original_path=sys.path[:]
        with patch.dict(os.environ):
            cls.publish=importlib.util.module_from_spec(spec)
            spec.loader.exec_module(cls.publish)
        sys.path[:]=original_path

    def test_nonzero_and_timeout_fail_closed(self):
        for effect in (1, subprocess.TimeoutExpired('smoke',1800),OSError('missing')):
            with self.subTest(effect=effect):
                process=Mock()
                process.poll.return_value=0
                process.wait.return_value=effect
                if isinstance(effect,Exception):
                    process.wait.side_effect=effect
                with patch.object(self.publish.subprocess,'Popen',return_value=process):
                    with self.assertRaisesRegex(SystemExit,'publish: smoke failed:'):
                        self.publish.smoke_app('/tmp/exact-signed.app')

    def test_timeout_first_allows_runner_cleanup(self):
        process=Mock()
        process.poll.return_value=None
        process.wait.side_effect=[subprocess.TimeoutExpired('smoke',1800),0]
        with patch.object(self.publish.subprocess,'Popen',return_value=process):
            with self.assertRaisesRegex(SystemExit,'publish: smoke failed:'):
                self.publish.smoke_app('/tmp/exact-signed.app')
        process.terminate.assert_called_once()
        process.kill.assert_not_called()
        self.assertEqual(process.wait.call_args.kwargs,{'timeout':45})

    def test_full_gate_uses_exact_bundle(self):
        process=Mock()
        process.wait.return_value=0
        process.poll.return_value=0
        with patch.object(self.publish.subprocess,'Popen',return_value=process) as run:
            self.publish.smoke_app('/tmp/exact-signed.app')
        command=run.call_args.args[0]
        self.assertEqual(command[-2:],['--app','/tmp/exact-signed.app'])
        self.assertNotIn('--only',command)

    def test_skip_refused_before_any_publish_work(self):
        with patch.object(sys,'argv',['publish.py','--skip-smoke']):
            with self.assertRaisesRegex(SystemExit,'only usable with --dry-run'):
                self.publish.main()

    def test_gate_between_signing_and_dmg_including_dry_run(self):
        # Validate control flow by executing the actual main prefix on stubs.
        # Abort at make_mar (the first real step after smoke on every
        # channel); nothing below it, including git/upload, runs. Release
        # also builds a .dmg first-install image; Dev never does (it updates
        # an existing install from the .mar alone), so the gate order is
        # checked per channel and the dmg call is asserted present/absent.
        calls=[]
        class Done(Exception):
            pass
        def mark(name):
            def call(*args,**kwargs):
                calls.append((name,args))
                if name=='mar':
                    raise Done()
            return call
        release={'version':'test','released':False,'commit':'abc','history':[{}]}
        from types import SimpleNamespace
        version=SimpleNamespace(describe=lambda _:release.copy(),notes_since=lambda *_:[],
                                 load=lambda _: {},next_release=lambda _:(1,release.copy()))
        changelog=SimpleNamespace(missing=lambda *_:None)
        stubs={
            'objdir': lambda:'/tmp/obj','check_updater_trusts_whimsy':lambda:None,
            'run':lambda *_a,**_k:None,'packaged_app':lambda _:'/tmp/original.app',
            'app_info':lambda _:{},'sign_app':mark('sign'),'smoke_app':mark('smoke'),
            'make_dmg':mark('dmg'),'make_mar':mark('mar'),'on_hold':lambda:False,
            'WORK':'/tmp/smoke-gate-test', 'CONFIG':{'github_repo':'test/test'},
        }
        with patch.dict(self.publish.__dict__,stubs),patch.dict(sys.modules,{'version':version,'generate_changelog':changelog}), \
             patch.object(self.publish.signing_backup,'key_source'), \
             patch.object(self.publish.shutil,'rmtree'),patch.object(self.publish.shutil,'copytree'), \
             patch.object(self.publish.os,'makedirs'),patch.object(self.publish.signal,'signal'):
            version.write_bundle=mark('metadata')
            for channel,expect_dmg in (('dev',False),('release',True)):
                for skip in (False,True):
                    calls.clear()
                    argv=['publish.py','--dry-run','--channel',channel]+(['--skip-smoke'] if skip else [])
                    with patch.object(sys,'argv',argv),self.assertRaises(Done):
                        self.publish.main()
                    expected=['metadata','sign']+([] if skip else ['smoke'])+(['dmg'] if expect_dmg else [])+['mar']
                    self.assertEqual([n for n,_ in calls],expected)
                    bundles=[args[0] for n,args in calls if n in ('sign','smoke','dmg')]
                    self.assertEqual(len(set(bundles)),1)

    def test_diagnostic_selection(self):
        self.assertEqual(selection(None),(ENGINES,SCENARIOS))
        self.assertEqual(selection('webkit,pixels'),(('webkit',),('pixels',)))
        with self.assertRaises(ValueError):
            selection('webkit,pixles')


    def test_full_run_passes_without_skipped_pip(self):
        results=[{'engine':e,'scenario':s,'status':'PASS'} for e in ENGINES for s in SCENARIOS
                 if s in ENGINE_SCENARIOS.get(e,SCENARIOS)]
        self.assertTrue(gate_passed({'results':results},ENGINES,SCENARIOS))
        self.assertFalse(gate_passed({'results':results[1:]},ENGINES,SCENARIOS))
        self.assertFalse(gate_passed({'results':results,'error':'x'},ENGINES,SCENARIOS))
        failed=[dict(results[0],status='FAIL')]+results[1:]
        self.assertFalse(gate_passed({'results':failed},ENGINES,SCENARIOS))
        self.assertFalse(gate_passed({'results':[]},ENGINES,SCENARIOS))

if __name__=='__main__':
    unittest.main()
