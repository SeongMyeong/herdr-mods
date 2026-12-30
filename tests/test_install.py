import importlib.util
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


REPO = Path(__file__).resolve().parents[1]
WINDOWS = os.name == "nt"


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value), encoding="utf-8")


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def sample_layout(main=False):
    lists = []
    for name in ("spaces", "agents"):
        content = {"mod": "sheet-side", "props": {"part": name}} if main else {"mod": name}
        lists.append({"type": "block", "id": name, "size": {"weight": 1}, "content": content})
    return {
        "id": "root", "type": "row", "background": "canvas", "children": [
            {"id": "sidebar", "type": "column", "size": {"px": 320}, "children": [
                {"id": "brand", "type": "block", "content": {"mod": "chrome"}},
                {"id": "sidebar-lists", "type": "column", "children": lists},
                {"id": "footer", "type": "block", "content": {"mod": "chrome", "props": {"footer": True}}},
            ]},
            {"id": "pane", "type": "block", "content": {"tab": "active"}},
        ],
    }


class InstallTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="herdr pack's ")
        self.addCleanup(temp.cleanup)
        # Windows temp paths can use 8.3 short names, which the installer expands.
        root = Path(temp.name).resolve()
        self.app = root / "app"
        self.codex = root / "codex"
        self.package = root / "distribution"
        self.source = self.package / "mods/agent-browser"
        self.source.mkdir(parents=True)
        self.script = self.package / "install.py"
        shutil.copyfile(REPO / "install.py", self.script)
        for file in ("bridge.py", "mod.json", "main.js", "model.js", "codex_adapter.py", "claude_adapter.py", "reply_state.py"):
            (self.source / file).write_text("{}" if file == "mod.json" else "v1\n")
        for mod, names in {"run-configs": ("mod.json", "main.js", "model.js", "runs.py", "boot-main.gradle"),
                           "db-browser": ("mod.json", "main.js", "engine.js", "sql.js", "db.py"),
                           "agent-ports": ("ports.py",), "agent-conflicts": ("conflicts.py",),
                           "top-nav": ("top-nav.js", "run.svg"),
                           "token-dashboard": ("mod.json", "main.js", "model.js", "tokens.py", "tokens.svg")}.items():
            (self.package / "mods" / mod).mkdir()
            for file in names:
                (self.package / "mods" / mod / file).write_text("{}" if file == "mod.json" else mod + " v1\n")
        self.installed = self.app / "mods/agent-browser"
        self.hooks = self.codex / "hooks.json"
        self.output = self.app / "layouts/agent-browser.json"
        self.base = self.app / "layouts/agent-usage.json"
        self.shared = self.app / "shared.json"
        save(self.shared, {"layout": "agent-usage", "other": "keep"})
        save(self.base, sample_layout())

    def cli(self, *args, success=True, env_overrides=None, stdin=""):
        env = dict(os.environ, HOME=str(self.package.parent), HERDR_APP_HOME=str(self.app),
                   CODEX_HOME=str(self.codex), PYTHONDONTWRITEBYTECODE="1")
        env.update(env_overrides or {})
        result = subprocess.run([sys.executable, str(self.script), *args], capture_output=True,
                                text=True, env=env, input=stdin)
        if success:
            self.assertEqual(0, result.returncode, result.stderr)
        else:
            self.assertNotEqual(0, result.returncode)
        return result

    def file_layout(self, pane="pane"):
        layout = sample_layout()
        layout["children"][1]["content"]["pane"] = {"header":{"content":{"mod":pane}}}
        layout["children"].append({"type":"block", "id":"files", "content":{"mod":"files","props":{"bare":True}}})
        # A tab bar for Top Navigator, tucked where no other test looks.
        layout["children"][0]["children"].append({"type":"block", "id":"tabs", "content":{"mod":"tabs"}})
        save(self.base, layout)
        self.tabs_mod()
        helper = self.package / "mods/file-path/file-location.js"
        helper.parent.mkdir(parents=True)
        helper.write_text("export function editorHeader() {}")
        for mod, source in {
            pane: "init() { this.hovered = false; }\n.child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))",
            "files": ('function location() {\n}\nconst key = () => JSON.stringify(location());\n'
                      'v_flex().id("files-tree")\n.child("Files")\n'
                      'init(_props, cx) {\ncx.timer.every(500, cx => this.refreshIfDue(cx));\n'
                      'this.saved.set(this.context.key, {});\n'
                      'for (const entry of this.entries.get(prefix) ?? []) {\n.id(`file-${path}`)\n'),
        }.items():
            folder = self.app / "mods" / mod
            folder.mkdir(parents=True)
            (folder/"main.js").write_text(source)
        return layout

    TAB_NEW = '.child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))'

    def tabs_mod(self):
        folder = self.app / "mods/tabs"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "main.js").write_text('import { helper } from "./helper.js";\nclass Tabs {\n  render() {\n    row'
                                        + self.TAB_NEW + "\n  }\n}\n")
        (folder / "helper.js").write_text("export const helper = 1;\n")
        (folder / "mod.json").write_text('{"place":"none","title":"Tabs"}')
        (folder / "jsconfig.json").write_text("{}")

    def test_top_nav_points_the_bar_at_a_private_copy_with_its_buttons(self):
        layout = sample_layout()
        layout["children"].insert(0, {"type": "block", "id": "tabs", "content": {"mod": "tabs"}})
        layout["children"].append({"type": "stack", "id": "panel-body", "active": "files", "children": [
            {"type": "block", "id": "files", "content": {"mod": "files"}}]})
        save(self.base, layout)
        self.tabs_mod()
        (self.app / "mods/git-panel").mkdir(parents=True)
        (self.app / "mods/git-panel/main.js").write_text("export default class {}")
        original = (self.app / "mods/tabs/main.js").read_text()
        self.cli("--features", "top-nav")
        custom = load(self.app / "layouts/herdr-custom.json")
        self.assertEqual(custom["children"][0]["content"], {"mod": "top-nav-tabs"})
        copy = self.app / "mods/top-nav-tabs"
        self.assertEqual(sorted(p.name for p in copy.iterdir()),
                         ["helper.js", "main.js", "mod.json", "run.svg", "top-nav.js"],
                         "the bar's own modules come along; Herdr's generated files don't")
        text = (copy / "main.js").read_text()
        self.assertTrue(text.startswith('import { topNav } from "./top-nav.js";'))
        self.assertIn(self.TAB_NEW + '.child(topNav("top-nav-tabs", cx))', text)
        self.assertIn("\n  render(cx) {", text, "the bar hands its draw context on")
        self.assertEqual((self.app / "mods/tabs/main.js").read_text(), original, "the original stays")
        self.assertEqual(custom["children"][-1]["children"][-1], {"id": "git-panel", "type": "block",
                                                                  "content": {"mod": "git-panel"}},
                         "Herdr's Git panel docks in the side panel")
        self.assertEqual((self.app / "mods/git-panel/main.js").read_text(), "export default class {}",
                         "and stays Herdr's")
        self.assertFalse(self.codex.exists())
        # A Herdr update that moves the spot keeps the original bar.
        (self.app / "mods/tabs/main.js").write_text("row.child(other)")
        save(self.base, layout)
        result = self.cli("--features", "top-nav", success=False)
        self.assertIn("Keeping Herdr's original tabs bar", result.stderr)

    USAGE_BUTTON = '\n      .child(panelButton(USAGE, "Usage", "mods/agent-usage/usage.svg"))'

    def usage_tabs_mod(self):
        folder = self.app / "mods/agent-usage-tabs"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "main.js").write_text('const USAGE = "usage";\nconst openUsage = () => showPanel(USAGE);\nclass Tabs {\n'
                                        '  render() {\n    row' + self.TAB_NEW + self.USAGE_BUTTON + "\n  }\n}\n")
        (folder / "mod.json").write_text('{"place":"none","title":"Tabs"}')

    def test_token_dashboard_docks_and_takes_over_the_usage_button(self):
        layout = sample_layout()
        layout["children"].insert(0, {"type": "block", "id": "bar", "content": {"mod": "agent-usage-tabs"}})
        layout["children"].append({"type": "stack", "id": "panel-body", "active": "usage", "children": [
            {"type": "block", "id": "usage", "content": {"mod": "agent-usage"}}]})
        save(self.base, layout)
        self.usage_tabs_mod()
        self.cli("--features", "top-nav")
        copy = self.app / "mods/top-nav-agent-usage-tabs/main.js"
        self.assertIn(self.USAGE_BUTTON, copy.read_text(), "without the dashboard the Usage button stays")
        self.cli("--features", "token-dashboard")
        custom = load(self.app / "layouts/herdr-custom.json")
        self.assertEqual(custom["children"][-1]["children"][-1], {"id": "token-dashboard", "type": "block",
                                                                  "content": {"mod": "token-dashboard"}})
        self.assertEqual(sorted(p.name for p in (self.app / "mods/token-dashboard").iterdir()),
                         ["main.js", "mod.json", "model.js", "tokens.py", "tokens.svg"])
        text = copy.read_text()
        self.assertNotIn(self.USAGE_BUTTON, text, "installing the dashboard rewrites the bar without Usage")
        self.assertIn('const openUsage = () => showPanel("token-dashboard");', text, "usage toasts open the dashboard")
        self.assertIn('"usage"', json.dumps(custom), "Herdr's Usage panel itself stays in the layout")

    def test_file_location_extends_only_the_cloned_layout_and_compatible_views(self):
        layout = self.file_layout()
        self.cli("--features", "all")
        self.assertEqual(load(self.output)["children"][2]["content"]["mod"], "agent-browser-files",
                         "Codex preview also works without the optional file-editor mod")
        editor = self.app / "mods/file-editor"
        editor.mkdir()
        (editor/"main.js").write_text('const SHOWN = "file-editor.shown";')
        original = (self.app / "mods/files/main.js").read_bytes()
        self.cli()
        nodes = load(self.output)["children"]
        self.assertEqual(nodes[1]["content"]["pane"]["header"]["content"]["mod"], "agent-browser-pane")
        self.assertEqual(nodes[2]["content"], {"mod":"agent-browser-files", "props":{"bare":True}})
        self.assertEqual(load(self.base), layout)
        self.assertEqual((self.app / "mods/files/main.js").read_bytes(), original)
        self.assertIn("if (!checkingInstall()) cx.timer.every", (self.app / "mods/agent-browser-files/main.js").read_text())
        for name in ("agent-browser-pane","agent-browser-files"):
            dest = self.app / "mods" / name
            self.assertIn("./file-location.js", (dest/"main.js").read_text())
            self.assertEqual(load(dest/"mod.json")["place"], "none")
        self.cli()
        (self.app / "mods/files/main.js").write_text("different API")
        self.cli()
        self.assertEqual(load(self.output)["children"][2]["content"]["mod"], "files")
        self.assertFalse((self.app / "mods/agent-browser-files/main.js").exists())

    def test_menu_browser_does_not_install_file_path_even_when_supported(self):
        self.file_layout()
        result = self.cli("--menu", stdin="oops\n1\n")
        self.assertIn("Agent Browser", result.stdout)
        self.assertIn("File Path", result.stdout)
        self.assertIn("전체", result.stdout)
        self.assertTrue(self.hooks.is_file())
        self.assertTrue((self.installed / "main.js").is_file())
        self.assertFalse((self.installed / "file-location.js").exists())
        self.assertFalse((self.app/"mods/agent-browser-files").exists())
        self.assertEqual(load(self.output)["children"][-1]["content"]["mod"],"files")

    def test_file_path_without_sidebar_or_browser_package_does_not_touch_codex(self):
        layout = self.file_layout()
        del layout["children"][0]
        save(self.base,layout)
        shutil.rmtree(self.source)
        self.cli("--features","2")
        new = load(self.app/"layouts/herdr-custom.json")
        self.assertEqual(new["children"][1]["content"]["mod"],"agent-browser-files")
        self.assertFalse(self.codex.exists())
        self.assertFalse(self.installed.exists())
        self.assertFalse(self.output.exists())

    def test_add_browser_after_file_path_reuses_layout_and_preserves_other_install(self):
        layout = self.file_layout()
        self.cli("--menu",stdin="2\n")
        output = self.app/"layouts/herdr-custom.json"
        self.assertEqual(load(output)["children"][0],layout["children"][0])
        kept = self.app/"mods/agent-browser-files/file-location.js"
        kept.write_text("local edits")
        self.cli("--features","agent-browser")
        self.assertTrue(self.hooks.exists())
        self.assertEqual(kept.read_text(),"local edits")
        self.assertEqual(load(output)["children"][2]["content"]["mod"],"agent-browser-files")
        self.assertEqual(load(output)["children"][0]["children"][1]["children"][0]["content"]["mod"],"agent-browser")
        self.assertFalse(self.output.exists())

    def test_legacy_upgrade_adds_only_file_path_and_preserves_hook_opt_out(self):
        self.file_layout()
        self.cli("--features","1","--no-codex-hook")
        receipt = self.app/".agent-browser-install.json"
        old = load(receipt)
        save(receipt,{k:old[k] for k in ("base","files","format","clicks")})
        (self.source/"main.js").write_text("unrelated update")
        self.cli("--features","file-path")
        self.assertFalse(self.codex.exists())
        self.assertEqual((self.installed/"main.js").read_text(),"v1\n")
        self.assertEqual(load(self.output)["children"][2]["content"]["mod"],"agent-browser-files")
        self.assertEqual(load(receipt)["features"],["agent-browser","file-path"])

    def test_all_multi_and_list_are_driven_by_the_catalog(self):
        result = self.cli("--list")
        self.assertIn("agent-browser",result.stdout)
        self.assertIn("file-path",result.stdout)
        self.assertFalse(self.output.exists())
        self.file_layout()
        self.cli("--menu",stdin="전체\n")
        first = self.output.read_bytes()
        self.cli("--features","1,2,1")
        self.assertEqual(first,self.output.read_bytes())
        self.assertEqual(len(load(self.hooks)["hooks"]["SessionStart"]),1)

    def test_upgrading_an_old_combined_install_keeps_both_modules(self):
        self.file_layout()
        self.cli("--features", "1,2")
        path = self.app/".agent-browser-install.json"
        previous = load(path)
        save(path,{k:previous[k] for k in ("base","files","format","clicks")})
        self.cli("--features", "1")
        self.assertEqual(load(path)["features"],["agent-browser","file-path"])
        self.assertTrue((self.app/"mods/agent-browser-files/main.js").is_file())
        self.assertEqual(load(self.output)["children"][2]["content"]["mod"],"agent-browser-files")

    def test_no_install_on_cancel_bad_selection_or_unavailable_file_panels(self):
        self.cli("--menu",stdin="q\n")
        self.cli("--features","1,999",success=False)
        self.assertFalse(self.codex.exists())
        self.file_layout()
        save(self.base,sample_layout())
        self.cli("--features","2",success=False)
        self.assertFalse((self.app/"layouts/herdr-custom.json").exists())
        self.assertFalse(self.installed.exists())
        self.assertFalse(self.hooks.exists())

    @unittest.skipIf(WINDOWS, "the stand-in herdr-app is a shell script")
    def test_activate_checks_only_selected_panels_and_switches_to_the_installed_layout(self):
        self.file_layout()
        fake = self.package / "herdr-app"
        log = self.package / "commands"
        fake.write_text('#!/bin/sh\necho "$@" >> "$(dirname "$0")/commands"\n'
                        'if [ "$1" = status ]; then echo \'{"layout":"herdr-custom","errors":[]}\'; fi\n')
        fake.chmod(0o700)
        self.cli("--features", "2", "--activate", env_overrides={"HERDR_APP_CLI": str(fake),
                  "PATH":str(self.package)+":/usr/bin:/bin"})
        calls = log.read_text().splitlines()
        self.assertEqual([f"check {self.app.resolve()}/mods/agent-browser-{name}" for name in ("files","pane")],calls[:2])
        self.assertEqual(calls[2:],["do layout.switch --name herdr-custom","status"])

    def installer(self):
        spec = importlib.util.spec_from_file_location("installer_fixture", self.script)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_windows_hook_uses_python_on_path_or_the_running_interpreter(self):
        installer = self.installer()
        bridge = Path("/profile dir/mods/agent-browser/bridge.py")
        with patch.object(installer, "WINDOWS", True):
            with patch.object(installer, "windows_python", return_value="python"):
                self.assertEqual(installer.hook_command(bridge),
                                 'python "/profile dir/mods/agent-browser/bridge.py" hook codex')
            with patch.object(installer, "windows_python", return_value=None):
                command = installer.hook_command(bridge)
        self.assertIn(Path(sys.executable).as_posix(), command)
        # Reinstalling must recognize its own hook instead of adding a second one.
        with patch.object(installer, "WINDOWS", True), patch.object(installer, "windows_python", return_value="python"):
            first = installer.merge_hook(self.hooks, None, bridge)
            self.assertEqual(installer.merge_hook(self.hooks, first, bridge), first)

    def test_windows_profile_falls_back_to_appdata_only_without_the_documented_home(self):
        installer = self.installer()
        home = self.package.parent / "home"
        roaming = self.package.parent / "roaming"
        (roaming / "herdr-app/layouts").mkdir(parents=True)
        env = {"HOME": str(home), "USERPROFILE": str(home), "APPDATA": str(roaming),
               "HERDR_APP_HOME": "", "XDG_CONFIG_HOME": ""}
        with patch.dict(os.environ, env), patch.object(installer, "WINDOWS", True):
            self.assertEqual(installer.default_home(), (roaming / "herdr-app").resolve())
            (home / ".config/herdr-app/layouts").mkdir(parents=True)
            self.assertEqual(installer.default_home(), (home / ".config/herdr-app").resolve())
        with patch.dict(os.environ, env), patch.object(installer, "WINDOWS", False):
            self.assertEqual(installer.default_home(), (home / ".config/herdr-app").resolve())

    def test_panel_features_install_alone_and_dock_only_where_a_side_panel_exists(self):
        self.cli("--features", "run-configs")
        custom = self.app / "layouts/herdr-custom.json"
        self.assertEqual(load(custom), sample_layout(), "a layout without a side panel keeps its shape")
        self.assertEqual((self.app / "mods/run-configs/runs.py").read_text(), "run-configs v1\n")
        self.assertFalse(self.installed.exists())
        self.assertFalse(self.codex.exists(), "only Agent Browser touches Codex")
        self.assertFalse((self.app / "mods/db-browser").exists())

        layout = sample_layout()
        layout["children"].append({"id": "panel", "type": "column", "hidden": True, "children": [
            {"id": "panel-body", "type": "stack", "children": [
                {"id": "files", "type": "block", "content": {"mod": "files"}},
                {"id": "db-browser", "type": "block", "content": {"mod": "changes"}}]}]})
        save(self.base, layout)
        (self.package / "mods/db-browser/sql.js").write_text("db-browser v2\n")
        self.cli("--features", "4")
        self.assertEqual(load(self.app / ".agent-browser-install.json")["features"], ["run-configs", "db-browser"])
        stack = load(custom)["children"][2]["children"][0]["children"]
        self.assertEqual([(b["id"], b["content"]["mod"]) for b in stack], [
            ("files", "files"), ("db-browser", "changes"), ("run-configs", "run-configs"), ("db-browser-2", "db-browser")])
        self.assertEqual(load(self.base), layout)
        self.assertEqual((self.app / "mods/db-browser/sql.js").read_text(), "db-browser v2\n")
        # Installing again neither duplicates a block nor rewrites the other feature's files.
        (self.package / "mods/run-configs/runs.py").write_text("run-configs v2\n")
        self.cli("--features", "db-browser")
        self.assertEqual(len(load(custom)["children"][2]["children"][0]["children"]), 4)
        self.assertEqual((self.app / "mods/run-configs/runs.py").read_text(), "run-configs v1\n")

    def test_add_ons_need_agent_browser_and_install_as_plain_helper_folders(self):
        result = self.cli("--features", "agent-ports", success=False)
        self.assertIn("Agent Browser", result.stderr)
        self.assertIn("--features agent-browser,agent-ports", result.stderr)
        self.assertFalse((self.app / "mods").exists(), "nothing is written")
        self.cli("--features", "agent-browser,agent-ports")
        layout = load(self.output)
        self.assertEqual(sorted(p.name for p in (self.app / "mods/agent-ports").iterdir()), ["ports.py"],
                         "no mod.json: Herdr leaves the helper folder alone")
        # An add-on added later keeps the others and leaves the layout and Agent Browser as they are.
        (self.source / "main.js").write_text("v2\n")
        (self.package / "mods/agent-ports/ports.py").write_text("agent-ports v2\n")
        self.cli("--features", "agent-conflicts")
        self.assertEqual(load(self.output), layout)
        self.assertEqual((self.installed / "main.js").read_text(), "v1\n")
        self.assertEqual((self.app / "mods/agent-ports/ports.py").read_text(), "agent-ports v1\n")
        self.assertEqual((self.app / "mods/agent-conflicts/conflicts.py").read_text(), "agent-conflicts v1\n")
        self.assertEqual(load(self.app / ".agent-browser-install.json")["features"],
                         ["agent-browser", "agent-ports", "agent-conflicts"])
        listing = self.cli("--list").stdout
        self.assertIn("Agent Conflicts (agent-conflicts)", listing)
        self.assertIn("Agent Browser 필요", listing)

    def test_panel_feature_refuses_a_personal_mod_folder_and_an_incomplete_package(self):
        personal = self.app / "mods/db-browser"
        personal.mkdir(parents=True)
        (personal / "main.js").write_text("mine")
        result = self.cli("--features", "db-browser", success=False)
        self.assertIn(str(personal), result.stderr)
        self.assertEqual((personal / "main.js").read_text(), "mine")
        (self.package / "mods/run-configs/runs.py").unlink()
        self.assertIn("runs.py", self.cli("--features", "run-configs", success=False).stderr)
        self.assertFalse((self.app / "layouts/herdr-custom.json").exists())

    def test_main_layout_sheet_header_gets_its_own_compatible_view(self):
        self.file_layout("sheet-pane")
        path = self.app / "mods/sheet-pane/main.js"
        path.write_text(path.read_text().replace("child(folder(p.cwd))",
            "child(p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd))"))
        self.cli("--features", "2")
        text = (self.app / "mods/agent-browser-sheet-pane/main.js").read_text()
        self.assertIn("editorHeader(p)",text)
        self.assertNotIn("this.me()",text)

    def test_new_catalog_entry_works_with_next_number_and_all(self):
        self.file_layout()
        spec = importlib.util.spec_from_file_location("catalog_fixture", self.script)
        installer = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(installer)

        def add_clock(app, layout, files, owned, update):
            if update:
                files["mods/clock/main.js"] = b"clock"
                files["mods/clock/mod.json"] = b"{}"
            layout["children"].append({"type":"block","id":"clock","content":{"mod":"clock"}})

        installer.FEATURES["clock"] = installer.Feature("Clock", "시계", ("clock",), add_clock)
        selected = installer.selections("9")
        self.assertEqual(selected, ["clock"])
        target, mods, enabled = installer.install(self.app,None,None,selected)
        self.assertEqual(mods, ["clock"])
        self.assertFalse(self.installed.exists())
        combined = installer.install(self.app,None,None,installer.selections("all"))
        self.assertEqual(combined[0], target)
        self.assertIn("clock",combined[1])
        self.assertEqual(combined[2], ["agent-browser","file-path","run-configs","db-browser",
                                       "agent-ports","agent-conflicts","top-nav","token-dashboard","clock"])

    def test_uses_the_same_xdg_profile_as_herdr(self):
        config_root = self.package.parent / "xdg"
        profile = config_root / "herdr-app"
        save(profile / "layouts/main.json", sample_layout(main=True))
        result = self.cli("--no-codex-hook", env_overrides={
            "HERDR_APP_HOME": "",
            "XDG_CONFIG_HOME": str(config_root),
        })
        self.assertTrue((profile / "layouts/agent-browser.json").is_file())
        self.assertTrue((profile / "mods/agent-browser/main.js").is_file())
        self.assertFalse((self.package.parent / ".config").exists())
        self.assertNotIn("HERDR_APP_HOME=", result.stdout)

    def test_clone_preserves_chrome_and_registers_a_single_quoted_command(self):
        config = {"description": "my policy", "hooks": {"Stop": [{"hooks": []}], "SessionStart": [
            {"matcher": "resume", "hooks": [{"type": "command", "command": "my own hook"}]},
        ]}}
        save(self.hooks, config)
        if not WINDOWS:
            self.hooks.chmod(0o640)
        (self.source / "__pycache__").mkdir()
        (self.source / "__pycache__/main.pyc").write_bytes(b"cache")
        source_bytes = self.base.read_bytes()
        result = self.cli("--app-home", self.app, "--codex-home", self.codex)
        self.assertIn("layout.switch --name agent-browser", result.stdout)
        self.assertIn("/hooks", result.stdout)
        for file in ("main.js", "bridge.py", "mod.json", "model.js", "codex_adapter.py", "reply_state.py"):
            self.assertEqual((self.source / file).read_bytes(), (self.installed / file).read_bytes())
        self.assertFalse((self.installed / "__pycache__").exists())
        original = load(self.base)
        new = load(self.output)
        blocks = new["children"][0]["children"][1]["children"]
        self.assertEqual([{"mod": "agent-browser"}], [b["content"] for b in blocks])
        self.assertEqual("block", blocks[0]["type"])
        new["children"][0]["children"][1]["children"] = original["children"][0]["children"][1]["children"]
        self.assertEqual(original, new)
        self.assertEqual(source_bytes, self.base.read_bytes())
        self.assertEqual({"layout": "agent-usage", "other": "keep"}, load(self.shared))
        hooks = load(self.hooks)
        hook = hooks["hooks"]["SessionStart"].pop()
        command = hook["hooks"][0]["command"]
        if WINDOWS:
            # Either `python` or this interpreter, then the bridge, with forward slashes throughout.
            self.assertNotIn("\\", command)
            self.assertIn((self.installed.resolve() / "bridge.py").as_posix(), command)
            self.assertTrue(command.endswith(" hook codex"))
        else:
            self.assertEqual(["python3", str(self.installed.resolve() / "bridge.py"), "hook", "codex"],
                             shlex.split(command))
        self.assertEqual("command", hook["hooks"][0]["type"])
        self.assertEqual(config, hooks)
        if not WINDOWS:
            self.assertEqual(0o640, self.hooks.stat().st_mode & 0o777)
        hook_bytes = self.hooks.read_bytes()
        save(self.shared, {"layout": "agent-browser"})
        self.cli()
        self.assertEqual(hook_bytes, self.hooks.read_bytes())

    def test_main_is_default_and_a_collision_gets_an_unused_node_id(self):
        self.shared.unlink()
        data = sample_layout(main=True)
        data["children"][1]["id"] = "agent-browser"
        save(self.app / "layouts/main.json", data)
        self.cli("--no-codex-hook")
        block = load(self.output)["children"][0]["children"][1]["children"][0]
        self.assertEqual({"mod": "agent-browser"}, block["content"])
        self.assertNotEqual("agent-browser", block["id"])
        self.assertFalse(self.codex.exists())

    def test_unsupported_and_override(self):
        save(self.base, {"type": "block", "content": {"tab": "active"}})
        result = self.cli(success=False)
        self.assertIn("--layout main", result.stderr)
        self.assertFalse(self.installed.exists())
        self.assertFalse(self.hooks.exists())
        save(self.app / "layouts/main.json", sample_layout(main=True))
        self.cli("--layout", "main")
        self.assertTrue(self.output.exists())

    def test_upgrades_managed_files_and_preserves_extra_files(self):
        self.cli()
        (self.source / "main.js").write_text("v2")
        (self.installed / "personal.js").write_text("local")
        save(self.shared, {"layout": "agent-browser"})
        base = load(self.base)
        base["background"] = "custom"
        save(self.base, base)
        self.cli()
        self.assertEqual("v2", (self.installed / "main.js").read_text())
        self.assertEqual("local", (self.installed / "personal.js").read_text())
        self.assertEqual("custom", load(self.output)["background"])

    def test_upgrade_preserves_herdr_generated_files_from_an_older_install(self):
        self.cli()
        receipt_path = self.app / ".agent-browser-install.json"
        receipt = load(receipt_path)
        for name in ("gpui-kit.d.ts", "jsconfig.json"):
            (self.source / name).write_text("generated in the checkout")
            (self.installed / name).write_text("regenerated by Herdr")
            receipt["files"]["mods/agent-browser/" + name] = "old recorded hash"
        save(receipt_path, receipt)
        (self.source / "main.js").write_text("v2")

        self.cli()

        self.assertEqual("v2", (self.installed / "main.js").read_text())
        files = load(receipt_path)["files"]
        for name in ("gpui-kit.d.ts", "jsconfig.json"):
            self.assertEqual("regenerated by Herdr", (self.installed / name).read_text())
            self.assertNotIn("mods/agent-browser/" + name, files)

    def test_existing_layout_or_mod_is_protected_before_any_install_changes(self):
        self.output.write_text("custom")
        self.assertIn(str(self.output), self.cli(success=False).stderr)
        self.assertFalse(self.installed.exists())
        self.assertFalse(self.hooks.exists())
        self.output.unlink()
        self.installed.mkdir(parents=True)
        (self.installed / "mine").write_text("hello")
        self.assertIn(str(self.installed), self.cli(success=False).stderr)
        self.assertFalse(self.output.exists())

    def test_upgrade_refuses_local_changes_and_malformed_hooks(self):
        self.cli()
        entry = self.installed / "main.js"
        entry.write_text("personal edits")
        (self.source / "bridge.py").write_text("upgrade")
        self.assertIn(str(entry), self.cli(success=False).stderr)
        self.assertEqual("v1\n", (self.installed / "bridge.py").read_text())
        entry.write_text("v1\n")
        self.output.write_text("manual layout edits")
        self.assertIn(str(self.output), self.cli(success=False).stderr)
        self.assertEqual("manual layout edits", self.output.read_text())
        self.output.unlink()
        self.hooks.write_text('{"hooks":{"SessionStart":"bad"}}')
        self.assertIn(str(self.hooks), self.cli(success=False).stderr)
        self.assertEqual("v1\n", (self.installed / "bridge.py").read_text())
        self.assertFalse(self.output.exists())

    def test_interrupted_first_install_can_be_retried_with_nested_assets(self):
        (self.source / "assets").mkdir()
        (self.source / "assets/icon.svg").write_text("<svg/>")
        spec = importlib.util.spec_from_file_location("temp_distribution", self.script)
        installer = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(installer)
        replace = os.replace

        def interrupt(src, dest):
            if dest == self.hooks:
                raise OSError("write interrupted")
            return replace(src, dest)

        self.codex.mkdir()
        with patch.object(installer.os, "replace", side_effect=interrupt), self.assertRaises(OSError):
            installer.install(self.app, self.codex, None)
        self.assertFalse(self.output.exists())
        self.assertFalse(self.hooks.exists())
        self.cli()
        self.assertEqual("<svg/>", (self.installed / "assets/icon.svg").read_text())

    def test_conflicting_node_with_invalid_id_has_actionable_error(self):
        layout = sample_layout()
        layout["children"][0]["children"][1]["children"][0]["id"] = ["spaces"]
        save(self.base, layout)
        result = self.cli(success=False)
        self.assertIn("--layout main", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        self.assertFalse(self.installed.exists())

    def test_incomplete_distribution_requires_both_adapters(self):
        (self.source / "codex_adapter.py").unlink()
        result = self.cli(success=False)
        self.assertIn("codex_adapter.py", result.stderr)
        self.assertFalse(self.output.exists())

    def test_saved_clicks_seed_a_new_layout_once_and_only_for_surviving_nodes(self):
        base = sample_layout()
        base["children"].append({"id": "stack", "type": "stack", "active": "one", "children": [
            {"id": n, "type": "block", "content": {"mod": n}} for n in ("one", "two")
        ]})
        save(self.base, base)
        source_clicks = self.base.parent / ".state/agent-usage.json"
        clicks = {"file": base, "nodes": {
            "sidebar": {"size": {"px": 474.0}},
            "stack": {"active": "two"},
            "footer": {"hidden": True},
            "spaces": {"hidden": True, "size": {"px": 48}},
            "agents": {"hidden": True},
            "agent-browser": {"hidden": True},
        }}
        save(source_clicks, clicks)
        self.cli()
        initial = self.output.read_bytes()
        sidebar, pane, stack = load(self.output)["children"]
        self.assertEqual({"px": 474}, sidebar["size"])
        self.assertTrue(sidebar["children"][2]["hidden"])
        self.assertEqual("two", stack["active"])
        block = sidebar["children"][1]["children"][0]
        self.assertNotIn("hidden", block)
        self.assertEqual({"weight": 2}, block["size"])
        self.assertEqual(clicks, load(source_clicks))
        self.assertEqual(base, load(self.base))
        browser_clicks = source_clicks.with_name("agent-browser.json")
        save(browser_clicks, {"file": load(self.output), "nodes": {"sidebar": {"size": {"px": 400}}}})
        browser_bytes = browser_clicks.read_bytes()
        clicks["nodes"]["sidebar"]["size"] = {"px": 200}
        save(source_clicks, clicks)
        save(self.shared, {"layout": "agent-browser"})
        self.cli()
        self.assertEqual(initial, self.output.read_bytes())
        self.assertEqual(browser_bytes, browser_clicks.read_bytes())

    def test_stale_saved_state_loses_to_authored_fields_and_repurposed_or_moved_nodes(self):
        base = sample_layout()
        base["children"][1]["hidden"] = False
        state = {"file": base, "nodes": {
            "sidebar": {"size": {"px": 474.0}, "hidden": False},
            "footer": {"hidden": True}, "brand": {"hidden": True}, "pane": {"hidden": True},
        }}
        save(self.base.parent / ".state/agent-usage.json", state)
        base["children"][0]["size"] = {"px": 380}
        base["children"][0]["children"][2]["content"] = {"mod": "something-else"}
        base["children"].append(base["children"][0]["children"].pop(0))
        save(self.base, base)
        self.cli()
        sidebar, pane, brand = load(self.output)["children"]
        self.assertEqual({"px": 380}, sidebar["size"])
        self.assertNotIn("hidden", sidebar["children"][1])
        self.assertNotIn("hidden", brand)
        self.assertTrue(pane["hidden"])
        base["children"][1]["hidden"] = True
        base["children"][0]["size"] = {"px": 361}
        save(self.base, base)
        self.cli()
        self.assertEqual({"px": 361}, load(self.output)["children"][0]["size"])

    def test_other_layout_or_invalid_click_values_do_not_override_authored_geometry(self):
        state_dir = self.base.parent / ".state"
        base = sample_layout()
        save(state_dir / "main.json", {"file": base, "nodes": {"sidebar": {"size": {"px": 444}}}})
        save(state_dir / self.base.name, {"file": base, "nodes": {
            "sidebar": {"size": {"px": -30}, "hidden": "false"},
            "brand": {"content": {"mod": "other"}, "size": {"weight": True}},
        }})
        self.cli()
        new = load(self.output)
        sidebar = new["children"][0]
        self.assertEqual({"px": 320}, sidebar["size"])
        self.assertNotIn("hidden", sidebar)
        self.assertEqual(base["children"][0]["children"][0], sidebar["children"][0])

    def test_explicit_new_base_uses_its_own_settings_and_upgrade_keeps_the_original_base(self):
        main = self.base.with_name("main.json")
        save(main, sample_layout(main=True))
        for path, px in [(self.base, 474), (main, 306)]:
            save(path.parent / ".state" / path.name,
                 {"file": load(path), "nodes": {"sidebar": {"size": {"px": px}}}})
        self.cli()
        save(self.shared, {"layout": "main"})
        self.cli()
        self.assertEqual({"px": 474}, load(self.output)["children"][0]["size"])
        self.cli("--layout", "main")
        self.assertEqual({"px": 306}, load(self.output)["children"][0]["size"])

    def test_stale_stack_selection_cannot_select_a_replacement_panel_with_the_same_id(self):
        base = sample_layout()
        base["children"].append({"id": "stack", "type": "stack", "active": "one", "children": [
            {"id": n, "type": "block", "content": {"mod": n}} for n in ("one", "two")
        ]})
        save(self.base.parent / ".state/agent-usage.json",
             {"file": base, "nodes": {"stack": {"active": "two"}}})
        base["children"][-1]["children"][1]["content"] = {"mod": "new-panel"}
        save(self.base, base)
        self.cli()
        self.assertEqual("one", load(self.output)["children"][-1]["active"])
