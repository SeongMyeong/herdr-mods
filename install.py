#!/usr/bin/env python3
"""Choose and install Herdr customizations (Python 3.9+)."""

import argparse
from contextlib import ExitStack, contextmanager
import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from tempfile import NamedTemporaryFile
from typing import Callable, NamedTuple

try:
    import fcntl
except ImportError:  # Windows
    fcntl = None
    import msvcrt


NAME = "agent-browser"
MOD = Path("mods") / NAME
CUSTOM_LAYOUT = "herdr-custom"
PACKAGE = Path(__file__).resolve().parent / MOD
RECEIPT = ".agent-browser-install.json"
WINDOWS = os.name == "nt"
HERDR_GENERATED_FILES = {"gpui-kit.d.ts", "jsconfig.json"}
LOCATION_VIEWS = ("pane", "sheet-pane", "files")
LOCATION_PATHS = {Path("mods") / f"{NAME}-{view}" / file for view in LOCATION_VIEWS
                  for file in ("mod.json", "main.js", "file-location.js")}


class InstallError(Exception):
    pass


def read_file(path):
    if path.is_symlink():
        raise InstallError(f"Move the symbolic link at {path} aside and retry.")
    if path.exists() and not path.is_file():
        raise InstallError(f"Expected a regular file at {path}.")
    return path.read_bytes() if path.exists() else None


def json_object(path, raw):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError(f"duplicate key {key!r}")
            result[key] = value
        return result

    try:
        data = json.loads(raw, object_pairs_hook=unique)
        if not isinstance(data, dict):
            raise ValueError("expected an object")
    except (UnicodeError, ValueError) as exc:
        raise InstallError(f"Check the JSON in {path} ({exc}).") from exc
    return data


def encoded(data):
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def layout_nodes(layout, source):
    if not isinstance(layout, dict):
        raise InstallError(f"Missing layout tree in {source}.")
    ids = set()
    pending = [(layout, [], 0)]
    while pending:
        node, ancestors, position = pending.pop()
        node_id = node.get("id")
        route = ancestors + [[node_id if node_id is not None else position, node.get("type")]]
        if node_id is not None:
            if not isinstance(node_id, str) or node_id in ids:
                raise InstallError(f"Check duplicate or invalid node IDs in {source}, or use --layout main.")
            ids.add(node_id)
        children = node.get("children", [])
        if not isinstance(children, list) or not all(isinstance(c, dict) for c in children):
            raise InstallError(f"Invalid layout children in {source}. Try --layout main.")
        yield node, route
        pending.extend((child, route, index) for index, child in enumerate(children))


def click_basis(node, route, field, value):
    # The path and block content distinguish an old panel from a new use of its ID.
    basis = [route, node.get("content"), node.get(field)]
    if field == "size":
        basis.extend([node.get("min"), node.get("max")])
    if field == "active":
        selected = next(child for child in node["children"] if child.get("id") == value)
        basis.extend([selected.get("type"), selected.get("content")])
    return basis


def valid_click(node, field, value):
    if field == "hidden":
        return type(value) is bool
    if field == "active":
        return node.get("type") == "stack" and isinstance(value, str) and any(
            child.get("id") == value for child in node.get("children", []))
    if field == "size" and isinstance(value, dict) and len(value) == 1:
        unit, amount = next(iter(value.items()))
        return (unit in ("px", "weight") and type(amount) in (float, int)
                and 0 <= amount <= sys.float_info.max and (unit == "px" or amount > 0))
    return False


def source_clicks(source):
    path = source.parent / ".state" / source.name
    if not path.is_file() or path.is_symlink():
        return []
    try:
        state = json_object(path, path.read_bytes())
        changes = state.get("nodes")
        if not isinstance(changes, dict):
            return []
        result = []
        for node, route in layout_nodes(state.get("file"), path):
            key = node.get("id")
            values = changes.get(key)
            if not isinstance(values, dict):
                continue
            for field, value in values.items():
                if valid_click(node, field, value):
                    result.append({"node": key, "field": field, "value": value,
                                   "basis": click_basis(node, route, field, value)})
        return result
    except (OSError, InstallError) as exc:
        print(f"Skipped saved clicks in {path}: {exc}", file=sys.stderr)
        return []


def make_layout(source, clicks, replace_sidebar):
    layout = json_object(source, source.read_bytes())
    nodes = {node["id"]: (node, route) for node, route in layout_nodes(layout, source) if "id" in node}
    inherited = []
    for click in clicks:
        if not isinstance(click, dict) or not isinstance(click.get("node"), str):
            continue
        target = nodes.get(click["node"])
        if target is None or (replace_sidebar and click["node"] in ("spaces", "agents")):
            continue
        node, route = target
        field = click.get("field")
        value = click.get("value")
        if valid_click(node, field, value) and click.get("basis") == click_basis(node, route, field, value):
            node[field] = value
            inherited.append(click)

    return layout, inherited


def add_browser(app, layout, files, owned, update):
    if update:
        if not any(Path(k).parent == MOD for k in owned) and (app / MOD).exists():
            raise InstallError(f"A personal folder already exists at {app / MOD}. Move it aside and retry.")
        files.update(managed_paths())
    nodes = set()
    parent = None
    for node, _ in layout_nodes(layout, "source layout"):
        nodes.add(node.get("id"))
        if node.get("type") in ("row", "column"):
            panels = {c.get("id") for c in node.get("children", []) if c.get("type") == "block" and
                      isinstance(c.get("content"), dict) and c["content"].get("mod")}
            if {"spaces", "agents"} <= panels:
                parent = node
    if parent is None:
        raise InstallError("Agent Browser needs sibling Spaces and Agents blocks. Try --layout main.")
    block_id = NAME
    suffix = 2
    while block_id in nodes:
        block_id = f"{NAME}-{suffix}"
        suffix += 1
    replacement = {"id": block_id, "type": "block", "content": {"mod": NAME}}
    children = parent["children"]
    indexes = [i for i, child in enumerate(children) if child.get("id") in ("spaces", "agents")]
    first, second = indexes
    sizes = [children[i].get("size", {"weight": 1}) for i in indexes]
    for unit in ("weight", "px"):
        if all(isinstance(s, dict) and isinstance(s.get(unit), (int, float)) for s in sizes):
            replacement["size"] = {unit: sum(s[unit] for s in sizes)}
            break
    children[first] = replacement
    del children[second]


def add_file_locations(app, layout, files, owned, update):
    """Extend private copies of compatible Herdr views. Never edit the originals."""
    if update:
        path = PACKAGE.parent / "file-path/file-location.js"
        helper = read_file(path)
        if not helper:
            raise InstallError(f"Missing {path}. Use the complete distribution.")
    targets = {name: [] for name in LOCATION_VIEWS}
    for node, _ in layout_nodes(layout, "source layout"):
        content = node.get("content")
        if not isinstance(content, dict):
            continue
        if content.get("mod") == "files":
            targets["files"].append(content)
        pane = content.get("pane")
        header = pane.get("header") if isinstance(pane, dict) else None
        view = header.get("content") if isinstance(header, dict) else None
        if isinstance(view, dict) and view.get("mod") in ("pane", "sheet-pane"):
            targets[view["mod"]].append(view)

    # Herdr confines JS imports to one mod. Reuse its installed, self-contained
    # views, and fall back to the originals if an update changes a hook point.
    folder = "div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd))"
    sheet_folder = 'div().flex_1().truncate().text_color(t.dim).child(p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd))'
    extensions = {
        "sheet-pane": ("editorHeader, watchPreview", {
            "init() { this.hovered = false; }": "init(_props, cx) { this.hovered = false; watchPreview(cx, () => panes().find(p => p.pane === props()?.pane)); }",
            sheet_folder: "editorHeader(p) ?? " + sheet_folder,
        }),
        "pane": ("editorHeader, watchPreview", {
            "init() { this.hovered = false; }": "init(_props, cx) { this.hovered = false; watchPreview(cx, () => this.me()); }",
            folder: "editorHeader(p) ?? " + folder,
        }),
        "files": ("editorFolder, filesTitle, fileEntries, watchPreview", {
            "init(_props, cx) {": "init(_props, cx) {\n    watchPreview(cx);",
            "function location() {": "function location() {\n  const linked = editorFolder(); if (linked) return linked;",
            '.child("Files")': '.child(filesTitle())',
            'v_flex().id("files-tree")': 'v_flex().id("files-tree-" + this.context.key)',
            # Retain workspace navigation, not a saved preview for every link.
            "this.saved.set(this.context.key,": "if (!JSON.parse(this.context.key).path) this.saved.set(this.context.key,",
            "for (const entry of this.entries.get(prefix) ?? []) {":
                "for (const entry of fileEntries(this.entries.get(prefix), prefix, this.limited)) {",
            '.id(`file-${path}`)': '.id(`file-${path}`).when(!!entry.selected, el => el.bg(t.selected))',
        }),
    }
    linked = []
    for name, (imports, replacements) in extensions.items():
        if not targets[name]:
            continue
        dest = Path("mods") / f"{NAME}-{name}"
        if not update:
            if (dest / "main.js").as_posix() in owned:
                for view in targets[name]:
                    view["mod"] = dest.name
                linked.append(name)
            continue
        source = app / "mods" / name / "main.js"
        if not source.is_file() or source.is_symlink():
            continue
        text = source.read_text(encoding="utf-8")
        if (any(text.count(key) != 1 for key in replacements) or 'from ".' in text or "from '." in text
                or (name == "files" and "const key = () => JSON.stringify(location());" not in text)):
            print(f"Keeping Herdr's original {name} view: incompatible version.", file=sys.stderr)
            continue
        if (app / dest).exists() and (dest / "main.js").as_posix() not in owned:
            if any(p.name not in HERDR_GENERATED_FILES for p in (app / dest).iterdir()):
                print(f"Keeping personal mod {dest} unchanged.", file=sys.stderr)
                continue
        for before, after in replacements.items():
            text = text.replace(before, after)
        # The one-shot checker has no next frame for the stock polling timer.
        timer = "cx.timer.every(500, cx => this.refreshIfDue(cx));"
        if name == "files" and timer in text:
            text = 'import { checking as checkingInstall } from "herdr";\n' + text.replace(
                timer, "if (!checkingInstall()) " + timer)
        files[(dest / "main.js").as_posix()] = (f'import {{ {imports} }} from "./file-location.js";\n' + text).encode()
        files[(dest / "mod.json").as_posix()] = encoded({"place": "none"})
        files[(dest / "file-location.js").as_posix()] = helper
        for view in targets[name]:
            view["mod"] = dest.name
        linked.append(name)
    if not linked:
        raise InstallError("File Path needs a compatible pane or Files panel. Try --layout main.")
    if "files" not in linked or len(linked) == 1:
        print("File Path 부분 적용 · 지원되는 패널 " + ", ".join(linked), file=sys.stderr)


TOP_NAV = "top-nav"
GIT_PANEL = "git-panel"
TOKENS = "token-dashboard"
# With Token Dashboard docked, the agent-usage-tabs bar drops its Usage button: the dashboard shows
# the same limits. Usage toasts then open the dashboard. A bar without these lines keeps them.
USAGE_BUTTON = '\n      .child(panelButton(USAGE, "Usage", "mods/agent-usage/usage.svg"))'
USAGE_OPEN = "const openUsage = () => showPanel(USAGE);"
# Each tab bar Top Navigator extends, and the spot in it where its buttons go (beside Files and
# Changes). A bar whose text no longer has that spot keeps Herdr's original.
TOP_BARS = {
    "tabs": '.child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))',
    "agent-usage-tabs": '.child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))',
    "sheet-tabs": '.child(div().flex_1())',
}


def add_top_nav(app, layout, files, owned, update):
    """Point the layout's tab bar at a private copy with Top Navigator's buttons. Never edit the original."""
    package = PACKAGE.parent / TOP_NAV
    if update and not (package / "top-nav.js").is_file():
        raise InstallError(f"Missing {package / 'top-nav.js'}. Use the complete distribution.")
    targets = {name: [] for name in TOP_BARS}
    for node, _ in layout_nodes(layout, "source layout"):
        content = node.get("content")
        if isinstance(content, dict) and content.get("mod") in TOP_BARS and not content.get("props"):
            targets[content["mod"]].append(content)
    linked = []
    for name, anchor in TOP_BARS.items():
        if not targets[name]:
            continue
        dest = Path("mods") / f"{TOP_NAV}-{name}"
        if not update:
            if (dest / "main.js").as_posix() in owned:
                for view in targets[name]:
                    view["mod"] = dest.name
                linked.append(name)
            continue
        source = app / "mods" / name
        main = source / "main.js"
        if not main.is_file() or main.is_symlink():
            continue
        text = main.read_text(encoding="utf-8")
        # The bar hands its draw context on, so Top Navigator can read in the background and redraw.
        renders = text.count("\n  render() {"), text.count("\n  render(cx) {")
        if text.count(anchor) != 1 or "./top-nav.js" in text or sorted(renders) != [0, 1]:
            print(f"Keeping Herdr's original {name} bar: incompatible version.", file=sys.stderr)
            continue
        claim_folder(app, dest.name, owned)
        # The copy keeps the original's other modules beside it: imports stay inside one mod.
        for sibling in sorted(source.iterdir()):
            if (sibling.name in HERDR_GENERATED_FILES or sibling.name == "main.js" or sibling.name.startswith(".")
                    or not sibling.is_file()):
                continue
            files[(dest / sibling.name).as_posix()] = sibling.read_bytes()
        text = text.replace("\n  render() {", "\n  render(cx) {")
        text = text.replace(anchor, anchor + f'.child(topNav("{dest.name}", cx))')
        tokens = panel_block(layout, TOKENS)
        if name == "agent-usage-tabs" and tokens:
            if text.count(USAGE_BUTTON) == 1 and text.count(USAGE_OPEN) == 1:
                text = text.replace(USAGE_BUTTON, "").replace(USAGE_OPEN, f"const openUsage = () => showPanel({json.dumps(tokens)});")
            else:
                print("Keeping the Usage button: incompatible agent-usage-tabs version.", file=sys.stderr)
        files[(dest / "main.js").as_posix()] = ('import { topNav } from "./top-nav.js";\n' + text).encode()
        for asset in sorted(package.iterdir()):
            if asset.is_file() and asset.suffix in (".js", ".svg"):
                files[(dest / asset.name).as_posix()] = asset.read_bytes()
        for view in targets[name]:
            view["mod"] = dest.name
        linked.append(name)
    if not linked:
        raise InstallError("Top Navigator needs a tabs, sheet-tabs or agent-usage-tabs bar. Try --layout main.")
    # Herdr ships a Git panel no layout shows: dock it beside the others, for the Git button.
    if (app / "mods" / GIT_PANEL / "main.js").is_file():
        add_panel(GIT_PANEL, ())(app, layout, files, owned, False)


def panel_block(layout, mod):
    """The id of the side panel's block that shows a mod, or None."""
    for node, _ in layout_nodes(layout, "source layout"):
        if node.get("id") == "panel-body" and node.get("type") == "stack":
            for child in node.get("children") or []:
                if isinstance(child, dict) and isinstance(child.get("content"), dict) and child["content"].get("mod") == mod:
                    return child.get("id")
    return None


def windows_python():
    """The interpreter name that Herdr and Codex can start without a console session."""
    found = shutil.which("python")
    if not found:
        return None
    try:
        # The Store's placeholder alias is on PATH too, but cannot run a script.
        ok = subprocess.run([found, "-c", "pass"], timeout=15, stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    except (OSError, subprocess.SubprocessError):
        ok = False
    return found if ok else None


def hook_command(bridge):
    if not WINDOWS:
        return shlex.join(["python3", str(bridge), "hook", "codex"])
    # Codex starts hooks through the Windows shell. Forward slashes need no
    # escaping there, in JSON, or in a POSIX shell such as Git Bash.
    python = "python" if windows_python() else Path(sys.executable).as_posix()
    return subprocess.list2cmdline([python, bridge.as_posix(), "hook", "codex"])


def merge_hook(path, raw, bridge):
    config = json_object(path, raw) if raw is not None else {}
    hooks = config.setdefault("hooks", {})
    if not isinstance(hooks, dict):
        raise InstallError(f"Expected a hooks object in {path}.")
    groups = hooks.setdefault("SessionStart", [])
    if not isinstance(groups, list):
        raise InstallError(f"Expected a SessionStart array in {path}.")
    command = hook_command(bridge)
    for group in groups:
        if not isinstance(group, dict) or not isinstance(group.get("hooks"), list):
            raise InstallError(f"Check SessionStart hook groups in {path}.")
        for hook in group["hooks"]:
            if isinstance(hook, dict) and hook.get("type") == "command" and hook.get("command") == command:
                return raw
    groups.append({"hooks": [{"type": "command", "command": command}]})
    return encoded(config)


BROWSER_FILES = ("mod.json", "main.js", "bridge.py", "codex_adapter.py", "claude_adapter.py", "reply_state.py")


def managed_paths(mod=NAME, required=BROWSER_FILES):
    """Every file of one packaged mod, keyed by its path in the Herdr profile."""
    package = PACKAGE.parent / mod
    dest = Path("mods") / mod
    files = {}
    for src in sorted(package.rglob("*")):
        rel = src.relative_to(package)
        if rel.as_posix() in HERDR_GENERATED_FILES:
            continue
        if any(p.startswith(".") or p == "__pycache__" for p in rel.parts) or src.suffix in (".pyc", ".pyo"):
            continue
        if src.is_symlink():
            raise InstallError(f"Unexpected symbolic link in the distribution at {src}.")
        if src.is_file():
            files[(dest / rel).as_posix()] = src.read_bytes()
    for name in required:
        if (dest / name).as_posix() not in files:
            raise InstallError(f"Missing {package / name}. Run the installer from the complete distribution.")
    return files


def claim_folder(app, mod, owned):
    """Refuse to write over a folder the person made themselves."""
    folder = app / "mods" / mod
    if (not any(Path(k).parts[1] == mod for k in owned) and folder.exists()
            and any(p.name not in HERDR_GENERATED_FILES for p in folder.iterdir())):
        raise InstallError(f"A personal folder already exists at {folder}. Move it aside and retry.")


def add_addon(mod, required):
    """An Agent Browser add-on: helpers Agent Browser runs once it finds them. No view and no layout change,
    so the folder has no mod.json and Herdr leaves it alone."""
    def build(app, layout, files, owned, update):
        if update:
            claim_folder(app, mod, owned)
            files.update(managed_paths(mod, required))
    return build


def add_panel(mod, required):
    """A mod that opens from the command palette, and docks in the side panel when the layout has one."""
    def build(app, layout, files, owned, update):
        if update:
            claim_folder(app, mod, owned)
            files.update(managed_paths(mod, required))
        nodes = {}
        shown = False
        for node, _ in layout_nodes(layout, "source layout"):
            nodes[node.get("id")] = node
            content = node.get("content")
            shown = shown or (isinstance(content, dict) and content.get("mod") == mod)
        stack = nodes.get("panel-body")
        # Other layouts keep their shape: the palette entry opens the mod as a window instead.
        if shown or not isinstance(stack, dict) or stack.get("type") != "stack":
            return
        block_id = mod
        suffix = 2
        while block_id in nodes:
            block_id = f"{mod}-{suffix}"
            suffix += 1
        stack.setdefault("children", []).append({"id": block_id, "type": "block", "content": {"mod": mod}})
    return build


def digest(data):
    return hashlib.sha256(data).hexdigest()


class Feature(NamedTuple):
    title: str
    summary: str
    mods: tuple
    build: Callable
    needs: str = ""


# Append new entries so published menu numbers stay stable. The key is the
# persistent identifier used by receipts and --features.
FEATURES = {
    "agent-browser": Feature("Agent Browser", "에이전트 사이드바 · 캐릭터 · 토큰 집계", (NAME,), add_browser),
    "file-path": Feature("File Path", "파일 위치 · 경로 복사 · Files 및 Finder 연동",
                         tuple(f"{NAME}-{view}" for view in LOCATION_VIEWS), add_file_locations),
    "run-configs": Feature("Run Configurations", "실행 구성 · JDK/Node 버전 · 프로필 · 묶음 실행", ("run-configs",),
                           add_panel("run-configs", ("mod.json", "main.js", "model.js", "runs.py", "boot-main.gradle"))),
    "db-browser": Feature("DB Browser", "MySQL · PostgreSQL · Oracle · SQLite 접속과 쿼리", ("db-browser",),
                          add_panel("db-browser", ("mod.json", "main.js", "engine.js", "sql.js", "db.py"))),
    "agent-ports": Feature("Agent Ports", "에이전트 셸이 연 포트 · localhost 바로 열기", ("agent-ports",),
                           add_addon("agent-ports", ("ports.py",)), NAME),
    "agent-conflicts": Feature("Agent Conflicts", "여러 에이전트가 같은 파일을 고치면 경고", ("agent-conflicts",),
                               add_addon("agent-conflicts", ("conflicts.py",)), NAME),
    "top-nav": Feature("Top Navigator", "상단 바 · Run/DB 패널 버튼", tuple(f"{TOP_NAV}-{bar}" for bar in TOP_BARS),
                       add_top_nav),
    "token-dashboard": Feature("Token Dashboard", "프로젝트별 토큰 사용량 · 계정 잔여량", (TOKENS,),
                               add_panel(TOKENS, ("mod.json", "main.js", "model.js", "tokens.py", "tokens.svg"))),
}


def selections(value):
    keys = list(FEATURES)
    aliases = {str(n): key for n, key in enumerate(keys, 1)}
    tokens = value.lower().replace(",", " ").split()
    if len(tokens) == 1 and tokens[0] in ("0", "a", "all", "전체"):
        return keys
    chosen = {aliases.get(token, token) for token in tokens}
    if not chosen or not chosen.issubset(FEATURES):
        raise InstallError("목록의 번호 또는 기능 이름을 입력하세요. 여러 개는 쉼표로 구분합니다.")
    return [key for key in keys if key in chosen]


def catalog(installed):
    print("\nHerdr Mods · 선택 설치\n")
    for number, (key, feature) in enumerate(FEATURES.items(), 1):
        status = " [설치됨]" if key in installed else ""
        needs = f" · {FEATURES[feature.needs].title} 필요" if feature.needs else ""
        print(f"  {number}  {feature.title} ({key}){status}\n     {feature.summary}{needs}")
    print("  0  전체 설치     Q  취소")


def menu(installed):
    catalog(installed)
    print("\n선택한 기능만 설치하거나 업데이트합니다. 이미 설치한 다른 기능은 유지됩니다.")
    while True:
        try:
            answer = input("설치할 번호 (예: 1,2) > ").strip().lower()
        except (EOFError, KeyboardInterrupt):
            return []
        if answer in ("q", "취소"):
            return []
        try:
            return selections(answer)
        except InstallError as exc:
            print(exc)


def owned_path(app, key, output):
    rel = Path(key)
    if rel != output:
        if (len(rel.parts) < 3 or rel.parts[0] != "mods" or ".." in rel.parts
                or not any(rel.parts[1] in f.mods for f in FEATURES.values())
                or (rel.parts[1] in FEATURES["file-path"].mods and rel not in LOCATION_PATHS)):
            raise InstallError(f"Invalid managed path {key!r} in {app / RECEIPT}.")
    for parent in rel.parents:
        if (app / parent).is_symlink():
            raise InstallError(f"Move the symbolic link at {app / parent} aside and retry.")
    return app / rel


def write_file(path, data, mode):
    if data is None:
        path.unlink()
        return
    with NamedTemporaryFile(dir=path.parent, prefix=".agent-browser-", delete=False) as temp:
        tmp = Path(temp.name)
        temp.write(data)
        temp.flush()
        if hasattr(os, "fchmod"):
            os.fchmod(temp.fileno(), mode)
    try:
        # Windows can only rename a closed file, and briefly refuses while
        # Herdr or an antivirus scanner still reads the previous copy.
        for attempt in range(5):
            try:
                os.replace(tmp, path)
                break
            except PermissionError:
                if not WINDOWS or attempt == 4:
                    raise
                time.sleep(0.2)
    finally:
        if tmp.exists():
            tmp.unlink()


def apply(changes):
    written = []
    created_dirs = []
    try:
        for path, before, after in changes:
            if before == after:
                continue
            if read_file(path) != before:
                raise InstallError(f"{path} changed during installation. Retry.")
            mode = stat.S_IMODE(path.stat().st_mode) if before is not None else 0o600
            for directory in reversed(path.parents):
                if not directory.exists():
                    directory.mkdir()
                    created_dirs.append(directory)
            write_file(path, after, mode)
            written.append((path, before, after, mode))
    except (OSError, InstallError, KeyboardInterrupt):
        for path, before, after, mode in reversed(written):
            if read_file(path) == after:
                write_file(path, before, mode)
        for directory in reversed(created_dirs):
            if directory.is_dir() and not any(directory.iterdir()):
                directory.rmdir()
        raise


@contextmanager
def locked_directory(path):
    if fcntl is None:
        # Windows cannot open a directory. Share a lock file outside the profile instead.
        name = "herdr-mods-" + hashlib.sha256(os.path.normcase(str(path)).encode("utf-8")).hexdigest()[:16] + ".lock"
        fd = os.open(Path(tempfile.gettempdir()) / name, os.O_RDWR | os.O_CREAT)
        try:
            for attempt in range(6):
                try:
                    # Each attempt waits about ten seconds for another installer.
                    msvcrt.locking(fd, msvcrt.LK_LOCK, 1)
                    break
                except OSError:
                    if attempt == 5:
                        raise InstallError("Another installer is still running. Retry when it finishes.")
            yield
        finally:
            os.close(fd)
        return
    # Lock the directory inode so simultaneous installers share a lock without a sidecar.
    fd = os.open(path, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def read_receipt(app):
    path = app / RECEIPT
    raw = read_file(path)
    if raw is None:
        return None, {}, []
    receipt = json_object(path, raw)
    owned = receipt.get("files")
    if receipt.get("format") != 1 or not isinstance(owned, dict):
        raise InstallError(f"Unrecognized install record at {path}.")
    # Older versions recorded only the file hashes, even for combined installs.
    installed = receipt.get("features")
    if installed is None:
        installed = [key for key, feature in FEATURES.items()
                     if any(f"mods/{mod}/main.js" in owned for mod in feature.mods)]
    if not isinstance(installed, list) or any(not isinstance(k, str) or k not in FEATURES for k in installed):
        raise InstallError(f"Unknown features in {path}. Use a newer installer.")
    return raw, receipt, installed


def install(app, codex, layout_name, selected=(NAME,)):
    old_receipt, receipt, installed = read_receipt(app)
    # The top bar's Usage button goes when Token Dashboard comes, so its copy is rewritten then.
    if TOKENS in selected and "top-nav" in installed and "top-nav" not in selected:
        selected = [k for k in FEATURES if k in selected or k == "top-nav"]
    enabled = [k for k in FEATURES if k in selected or k in installed]
    for key in enabled:
        needs = FEATURES[key].needs
        if needs and needs not in enabled:
            raise InstallError(f"{FEATURES[key].title}은(는) {FEATURES[needs].title}와 함께 설치하세요. "
                               f"예: --features {needs},{key}")
    # Keep the first layout name for upgrades, including saved sizes and shortcuts.
    target = receipt.get("layout", NAME if old_receipt or NAME in selected else CUSTOM_LAYOUT)
    if target not in (NAME, CUSTOM_LAYOUT):
        raise InstallError(f"Invalid layout in {app / RECEIPT}.")
    output = Path("layouts") / (target + ".json")
    owned = {key: value for key, value in receipt.get("files", {}).items()
             if Path(key).name not in HERDR_GENERATED_FILES}
    if old_receipt is None:
        for dest in (app / output, app / "layouts/.state" / output.name):
            if dest.is_symlink() or dest.exists():
                raise InstallError(f"A personal file or directory already exists at {dest}. Move it aside and retry.")

    if layout_name is None:
        layout_name = receipt.get("base")
    if layout_name is None:
        shared_path = app / "shared.json"
        shared = shared_path.read_bytes() if shared_path.is_file() else b"{}"
        layout_name = json_object(shared_path, shared).get("layout", "main")
    if (not isinstance(layout_name, str) or not layout_name or layout_name.startswith(".")
            or Path(layout_name).name != layout_name or layout_name == target):
        raise InstallError("Choose a source layout by name, e.g. --layout main.")
    source = app / "layouts" / (layout_name + ".json")
    if not source.is_file():
        raise InstallError(f"Missing {source}. Start Herdr desktop once or select another source with --layout main.")

    clicks = receipt.get("clicks", []) if receipt.get("base") == layout_name else source_clicks(source)
    if not isinstance(clicks, list):
        raise InstallError(f"Invalid saved click list in {app / RECEIPT}.")
    layout, inherited = make_layout(source, clicks, NAME in enabled)
    files = {}
    # Top Navigator goes last: its bar shows buttons for the panels the others dock.
    for key in sorted(enabled, key=lambda k: k == "top-nav"):
        FEATURES[key].build(app, layout, files, owned, key in selected)
    files[output.as_posix()] = encoded(layout)

    # Compose all installed views into one layout, but only replace selected mods.
    requested = {mod for k in selected for mod in FEATURES[k].mods}
    kept = {}
    changes = []
    # Write the layout last so the running app can load each new mod first.
    for key in sorted(owned.keys() | files.keys(), key=lambda k: (k == output.as_posix(), k)):
        dest = owned_path(app, key, output)
        if key != output.as_posix() and Path(key).parts[1] not in requested:
            kept[key] = owned[key]
            continue
        before = read_file(dest)
        if before is not None and (key not in owned or digest(before) != owned[key]):
            raise InstallError(f"Local file at {dest} conflicts with the install. Save your copy elsewhere and retry.")
        changes.append((dest, before, files.get(key)))
    if codex is not None and NAME in selected:
        hooks = codex / "hooks.json"
        before = read_file(hooks)
        changes.append((hooks, before, merge_hook(hooks, before, app / MOD / "bridge.py")))
    new_receipt = {"format": 1, "base": layout_name, "layout": target, "features": enabled, "clicks": inherited,
                   "files": {**kept, **{k: digest(v) for k, v in files.items()}}}
    changes.append((app / RECEIPT, old_receipt, encoded(new_receipt)))
    apply(changes)
    mods = sorted({Path(key).parts[1] for key in files if key.endswith("/mod.json")})
    return target, mods, enabled


def app_cli():
    """Herdr's own installers add herdr-app to PATH, but an open terminal may predate that."""
    cli = os.environ.get("HERDR_APP_CLI") or shutil.which("herdr-app")
    if cli:
        return cli
    if WINDOWS:
        local = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData/Local")
        bundled = local / "Programs/herdr-app/herdr-app.exe"
    else:
        bundled = Path("/Applications/Herdr.app/Contents/MacOS/Herdr")
    return str(bundled) if bundled.is_file() else "herdr-app"


def open_window(cli, env):
    """Start Herdr on Windows when no window answers. The macOS launcher does this itself."""
    quiet = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    if subprocess.run([cli, "status"], env=env, timeout=10, **quiet).returncode == 0:
        return
    # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP: the window outlives this console.
    subprocess.Popen([cli], env=env, stdin=subprocess.DEVNULL, creationflags=0x00000008 | 0x00000200, **quiet)
    for _ in range(40):
        time.sleep(0.5)
        if subprocess.run([cli, "status"], env=env, timeout=10, **quiet).returncode == 0:
            return
    raise InstallError("Herdr 창에 연결할 수 없습니다. Herdr 창을 연 뒤 다시 실행하세요.")


def activate(app, target, mods):
    cli = app_cli()
    env = dict(os.environ, HERDR_APP_HOME=str(app))
    if WINDOWS:
        open_window(cli, env)
    for mod in mods:
        subprocess.run([cli, "check", str(app / "mods" / mod)], check=True, env=env, timeout=30)
    subprocess.run([cli, "do", "layout.switch", "--name", target], check=True, env=env, timeout=10)
    for _ in range(20):
        status = subprocess.check_output([cli, "status"], env=env, timeout=5)
        data = json_object("herdr-app status", status)
        if data.get("layout") == target:
            print(f"레이아웃 적용 완료 · {target}")
            if data.get("errors"):
                print("Herdr에서 오류가 보고되었습니다. herdr-app status로 확인하세요.", file=sys.stderr)
            return
        time.sleep(0.2)
    raise InstallError(f"Herdr에서 {target} 레이아웃을 선택하세요.")


def default_home():
    config_home = Path(os.environ.get("XDG_CONFIG_HOME") or "~/.config")
    home = Path(os.environ.get("HERDR_APP_HOME") or config_home / "herdr-app").expanduser().resolve()
    if WINDOWS and not os.environ.get("HERDR_APP_HOME") and not (home / "layouts").is_dir():
        # Herdr documents ~/.config/herdr-app everywhere. Also accept the usual
        # Windows data folders in case a build keeps its profile there.
        for name in ("APPDATA", "LOCALAPPDATA"):
            other = Path(os.environ.get(name) or home) / "herdr-app"
            if (other / "layouts").is_dir():
                return other.resolve()
    return home


def main():
    for stream in (sys.stdout, sys.stderr):
        # A legacy Windows code page cannot print every menu character.
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    parser = argparse.ArgumentParser(description=__doc__)
    default_app = default_home()
    parser.add_argument("--app-home", type=Path, default=default_app, help="Herdr profile directory")
    parser.add_argument("--codex-home", type=Path, default=os.environ.get("CODEX_HOME", "~/.codex"),
                        help="Codex profile directory (default: $CODEX_HOME or ~/.codex)")
    parser.add_argument("--layout", metavar="NAME", help="Source layout (default: current or previous base)")
    parser.add_argument("--no-codex-hook", action="store_true", help="Skip Agent Browser hook setup")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--menu", action="store_true", help="Show the interactive menu (default on a terminal)")
    mode.add_argument("--list", action="store_true", help="List available features and exit")
    mode.add_argument("--features", nargs="+", help="Numbers or IDs separated by commas or spaces, or all")
    parser.add_argument("--activate", action="store_true", help="Check selected mods and switch to the layout")
    args = parser.parse_args()
    app = args.app_home.expanduser().resolve()
    try:
        installed = read_receipt(app)[2]
        if args.list:
            catalog(installed)
            return
        if args.features:
            selected = selections(" ".join(args.features))
        elif args.menu or sys.stdin.isatty():
            selected = menu(installed)
            if not selected:
                print("설치를 취소했습니다.")
                return
        else:
            # Preserve unattended updates and the original first-install behavior.
            selected = installed or [NAME]
        if not (app / "layouts").is_dir():
            raise InstallError(f"Start Herdr desktop once or use --app-home to select its profile. Missing {app / 'layouts'}.")
        if WINDOWS and NAME in selected and not windows_python():
            print("PATH에서 python을 찾을 수 없습니다. Agent Browser는 python 명령으로 실행되므로 "
                  "python.org 설치 프로그램의 'Add python.exe to PATH'를 선택해 설치하세요.", file=sys.stderr)
        codex = None
        lock_dirs = {app}
        if NAME in selected and not args.no_codex_hook:
            codex = args.codex_home.expanduser().resolve()
            codex.mkdir(mode=0o700, parents=True, exist_ok=True)
            lock_dirs.add(codex)
        with ExitStack() as locks:
            for path in sorted(lock_dirs):
                locks.enter_context(locked_directory(path))
            target, mods, enabled = install(app, codex, args.layout, selected)
    except (OSError, InstallError) as exc:
        parser.exit(1, f"Install failed: {exc}\n")

    print("설치 완료 · " + ", ".join(FEATURES[key].title for key in selected))
    print(f"레이아웃 {target} · " + " + ".join(FEATURES[key].title for key in enabled))
    if args.activate:
        try:
            activate(app, target, mods)
        except (OSError, subprocess.SubprocessError, InstallError) as exc:
            parser.exit(1, f"설치는 완료됐지만 검사 또는 레이아웃 전환에 실패했습니다. {exc}\n")
    else:
        if app == default_app:
            prefix = ""
        elif WINDOWS:
            prefix = "$env:HERDR_APP_HOME='" + str(app).replace("'", "''") + "'; "
        else:
            prefix = f"HERDR_APP_HOME={shlex.quote(str(app))} "
        print(f"적용 명령   {prefix}herdr-app do layout.switch --name {target}")
    if codex is not None:
        print("Codex /hooks에서 Agent Browser의 SessionStart 명령을 검토하고 신뢰한 뒤 새 세션을 시작하세요.")


if __name__ == "__main__":
    main()
