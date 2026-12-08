"""Check the native contracts of Whimsy's synced BrowsingContext attributes.

Uses Gecko's WebIDL parser and accessor-name generator, without compiling or
changing the engine. Run with WHIMSY_ENGINE pointing at a Firefox checkout.
This is a source contract check, not a substitute for native compilation.
"""

import ast
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
ENGINE = Path(os.environ.get("WHIMSY_ENGINE", ROOT / "engine"))


def patched_source(work, patch):
    text = patch.read_text()
    rel = re.search(r"^--- a/(.+)$", text, re.M)[1]
    dest = work / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(subprocess.check_output(
        ["git", "-C", str(ENGINE), "show", "HEAD:" + rel]))
    zen = patch.with_name(patch.name.removeprefix("whimsy-"))
    for path in ([zen] if zen.exists() else []) + [patch]:
        subprocess.run(["git", "apply", "--whitespace=error-all", str(path)],
                       cwd=work, check=True, capture_output=True)
    return dest.read_text()


@unittest.skipUnless((ENGINE / "docshell/base/SyncedContext.h").exists(),
                     "set WHIMSY_ENGINE to a Firefox checkout")
class InkImageBindings(unittest.TestCase):
    def test_synced_attributes_match_gecko_binding_accessors(self):
        for rel in ("dom/bindings", "dom/bindings/parser",
                    "third_party/python/ply", "xpcom/ds/tools"):
            sys.path.insert(0, str(ENGINE / rel))
        import Codegen
        import WebIDL
        from Configuration import Configuration

        patch = ROOT / "src/dom/chrome-webidl/whimsy-BrowsingContext-webidl.patch"
        # Feed the actual added declarations to Gecko, so this catches a change
        # in WebIDL name/type/Throws semantics as well as a missing C++ accessor.
        additions = "\n".join(line[1:] for line in patch.read_text().splitlines()
                              if line.startswith("+") and not line.startswith("+++"))
        attrs = re.findall(r"(?:\[[^\]]*\]\s*)?attribute\s+\w+\s+\w+;", additions)
        self.assertTrue(attrs, "no Whimsy attributes checked")
        # Extract BrowsingContext's real descriptor options without executing
        # unrelated buildconfig-dependent sections of Bindings.conf.
        config_ast = ast.parse((ENGINE / "dom/bindings/Bindings.conf").read_text())
        options = next(ast.literal_eval(value)
                       for node in ast.walk(config_ast) if isinstance(node, ast.Dict)
                       for key, value in zip(node.keys, node.values)
                       if isinstance(key, ast.Constant) and key.value == "BrowsingContext")
        with tempfile.TemporaryDirectory(prefix="whimsy-bindings-") as tmp:
            work = Path(tmp)
            header = patched_source(work, ROOT / "src/docshell/base/whimsy-BrowsingContext-h.patch")
            impl = patched_source(work, ROOT / "src/docshell/base/whimsy-BrowsingContext-cpp.patch")
            parser = WebIDL.Parser(outputdir=tmp)
            parser.parse("[Global=Window, Exposed=Window] interface Window {};\n"
                         "[Exposed=Window, ChromeOnly] interface BrowsingContext {\n"
                         + "\n".join(attrs) + "\n};", filename=str(work / "Check.webidl"))
            conf = work / "Bindings.conf"
            conf.write_text(f"DOMInterfaces = {{'BrowsingContext': {options!r}}}\n"
                            "TemplatedAttributes = {}\n")
            descriptor = Configuration(str(conf), [tmp], parser.finish()).getDescriptor("BrowsingContext")
            synced = (ENGINE / "docshell/base/SyncedContext.h").read_text()
            macro = re.search(r"#define MOZ_DECL_SYNCED_CONTEXT_FIELD_GETSET\([^\n]*\n"
                              r"((?:[^\n]*\\\n)*[^\n]*)", synced)[1]
            self.assertIn("MOZ_DECL_SYNCED_CONTEXT(BrowsingContext, MOZ_EACH_BC_FIELD)", header)
            self.assertIn("eachfield(MOZ_DECL_SYNCED_CONTEXT_FIELD_GETSET)", synced)
            for attr in descriptor.interface.members:
                with self.subTest(attribute=attr.identifier.name):
                    getter = Codegen.CGSpecializedGetterCommon.makeNativeName(descriptor, attr)
                    setter = Codegen.CGSpecializedSetterCommon.makeNativeName(descriptor, attr)
                    field = Codegen.MakeNativeName(attr.identifier.name)
                    field_type = re.search(r"FIELD\(" + field + r",\s*(\w+),", header)[1]
                    expanded = macro.replace("##name", field).replace("IDX_##name", "IDX_" + field)
                    expanded = re.sub(r"\btype\b", field_type, expanded).replace("\\\n", "\n")
                    declarations = header + "\n" + expanded
                    self.assertRegex(declarations, r"\b" + getter + r"\(\)\s*const\s*\{",
                                     "WebIDL getter has no native declaration")
                    self.assertIn("needsErrorResult", descriptor.getExtendedAttributes(attr, setter=True))
                    self.assertRegex(expanded, r"void\s+" + setter + r"\([^,]+,\s*ErrorResult&\s+\w+\)",
                                     "SetterThrows requires a void setter with ErrorResult&")
                    self.assertIn("FieldSetterType<" + field_type + ">", expanded)
                    did_set = r"DidSet\(FieldIndex<IDX_" + field + r">,\s*" + field_type + r"\s+\w+\)"
                    self.assertRegex(header, did_set)
                    self.assertRegex(impl, r"BrowsingContext::" + did_set)


if __name__ == "__main__":
    unittest.main()
