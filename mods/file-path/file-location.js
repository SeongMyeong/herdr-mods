import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, exec, focused, layout, notify, panes, run, shared, setShared, spaces, terminalRows, terminals, theme, window } from "herdr";

// Windows paths start with a drive letter or a UNC share and use either separator.
const drive = /^(?:[A-Za-z]:[\\/]|\\\\)/;
function filePath(path) {
  if (typeof path !== "string" || /[\x00-\x1f…]/.test(path)) return null;
  const windows = drive.test(path);
  if ((!windows && !path.startsWith("/")) || /[\\/]$/.test(windows ? path : path.replace(/\\/g,""))) return null;
  const cut = windows ? Math.max(path.lastIndexOf("/"),path.lastIndexOf("\\")) : path.lastIndexOf("/");
  // Keep the separator of a root folder: "/" or "C:\".
  const root = cut === 0 || (windows && /^[A-Za-z]:$/.test(path.slice(0,cut)));
  return {name:path.slice(cut+1), cwd:path.slice(0,root ? cut+1 : cut), windows};
}

// Codex draws a separate preview *inside* the terminal. Only the P view
// exposes its path. Don't infer a folder from a title or from chat history.
function rightText(row, column = 0) {
  let x = 0, text = "";
  for (const cell of row.cells) {
    if (x >= column) text += cell.text || " ";
    x += cell.wide ? 2 : 1;
  }
  return text.trimEnd();
}

function codexPreview(pane) {
  const id = pane?.terminal;
  if (!id || !pane.focused || (pane.app !== "codex" && pane.program?.key !== "codex")) return null;
  const total = terminalRows(id,0,0)?.total;
  if (!total) return null;
  const tail = terminalRows(id,Math.max(0,total-4),4)?.rows ?? [];
  for (const row of tail) {
    const line = rightText(row);
    const action = /(?:p\/esc hide path\s*·\s*c copy path|esc close\s*·\s*c copy path\s*·\s*p show path)/.exec(line);
    if (!action) continue;
    const before = line.slice(0,action.index).trimEnd();
    if (before && !/[│┃┆┊|]$/.test(before)) continue;
    if (action[0].startsWith("esc")) return {terminal:id};
    // Wide graphemes to the left occupy two terminal columns.
    let column = 0, chars = 0;
    for (const cell of row.cells) {
      if (chars >= action.index) break;
      column += cell.wide ? 2 : 1;
      chars += (cell.text || " ").length;
    }
    const height = terminals().find(t => t.address === id)?.rows || total;
    const top = terminalRows(id, Math.max(0,total-height), Math.min(20,height))?.rows ?? [];
    const lines = top.map(r => rightText(r,column));
    const title = lines.findIndex(s => s.trim() === "File path");
    if (title < 0 || title > 5) return null;
    const parts = [];
    for (const s of lines.slice(title+1)) {
      if (!s.trim() && !parts.length) continue;
      if (!s.trim() || s.includes("p/esc hide path")) break;
      parts.push(s);
    }
    const path = parts.join("");
    if (!filePath(path)) return null;
    return {terminal:id,path,on:spaces().find(s => s.active)?.machine ?? null};
  }
  return null;
}

// terminalRows is a snapshot. Refresh only when the focused preview changes.
export function watchPreview(cx, current) {
  if (checking()) return;
  let last;
  cx.timer.every(450, cx => {
    if (window()?.active === false) return;
    const pane = current ? current() : panes().find(p => p.focused);
    const preview = codexPreview(pane);
    const next = preview?.path ?? preview?.terminal;
    if (last !== next) { last = next; cx.notify(); }
  });
}

function pathButton(preview) {
  return action("show-codex-path","파일 위치  P","Codex 미리보기에서 P 키로 전체 경로 표시",() => {
    const pane = panes().find(p => p.focused && p.terminal === preview.terminal);
    const open = codexPreview(pane);
    if (open && !open.path) run("terminal.send_key",{terminal:open.terminal,keys:"p"});
  });
}

// Agent Browser publishes the files each Claude Code terminal changed, newest first. Claude Code
// has no preview of its own: picking one of them makes it the terminal's document, as Codex's
// P view does, so the header, Files, copy and Finder follow it.
const changedKey = "agent-browser.changed-files.v1";
const pickKey = "agent-browser.file-pick.v1";
function changedFiles(pane) {
  const list = pane?.terminal ? shared(changedKey)?.[pane.terminal] : null;
  return Array.isArray(list) ? list.filter(f => filePath(f?.path)) : [];
}
function pickedFile(pane) {
  if (!pane?.terminal || pane.mod) return null;
  const files = changedFiles(pane);
  const path = shared(pickKey)?.[pane.terminal];
  const index = path ? files.findIndex(f => f.path === path) : -1;
  return index < 0 ? null : {files, index, file:files[index]};
}
function pick(pane, path) {
  const picks = {...(shared(pickKey) || {})};
  if (path) picks[pane.terminal] = path; else delete picks[pane.terminal];
  setShared(pickKey, picks);
}
// The editor of the agent's own tab, as a Cmd-click on a path in its terminal would open it.
function openInEditor(pane, path) {
  const editor = panes().find(p => p.tab === pane.tab && p.mod === "file-editor");
  setShared("file-editor.open", {tab:pane.tab, path, on:null, at:Date.now(), select:null});
  if (editor) run("pane.focus", {pane:editor.pane});
  else run("pane.split", {pane:pane.pane, direction:"right", mod:"file-editor", props:{tab:pane.tab}});
}
const short = (path, windows) => {
  const parts = path.split(windows ? /[\\/]/ : "/");
  return parts.length > 4 ? "…/" + parts.slice(-3).join("/") : path;
};

// file-editor publishes one visible document per tab. Its shared entries can
// outlive a pane, so never use one without checking the tab and machine.
const revealKey = "agent-browser.files-reveal.v1";
function documentFor(pane, preview) {
  if (!pane?.tab) return null;
  const agent = !preview && pane.mod !== "file-editor" ? pickedFile(pane) : null;
  const doc = pane.mod === "file-editor" ? shared("file-editor.shown")?.[pane.tab] :
    preview || (agent && {path:agent.file.path, on:null});
  const space = spaces().find(s => s.active);
  if (!space || !doc || (doc.on ?? null) !== (space.machine ?? null)) return null;
  const path = doc.path;
  const parts = filePath(path);
  if (!parts) return null;
  return {path, ...parts, on:doc.on ?? null, space:space.id, tab:pane.tab};
}

function currentDocument() {
  const tab = focused()?.tab ?? spaces().find(s => s.active)?.tabs?.find(t => t.active)?.id;
  if (!tab) return null;
  const visible = panes().filter(p => p.tab === tab);
  const active = visible.find(p => p.focused);
  const preview = codexPreview(active);
  if (preview) return documentFor(active,preview);
  if (pickedFile(active)) return documentFor(active);
  return documentFor(visible.find(p => p.mod === "file-editor"));
}

function filesPath(node) {
  if (node?.content?.mod === "agent-browser-files") return [node];
  for (const child of node?.children ?? []) {
    const path = filesPath(child);
    if (path) return [node,...path];
  }
  return null;
}

function revealInFiles() {
  const path = filesPath(layout());
  if (!path) return;
  setShared(revealKey, Date.now());
  path.forEach((node,i) => {
    if (node.hidden) run("layout.show",{id:node.id});
    if (node.type === "stack") run("layout.select",{stack:node.id,child:path[i+1].id});
  });
}

function action(id, label, tip, fn) {
  const t = theme();
  return div().id(id).flex_none().rounded(4).px(4).text_size(11).text_color(t.accent)
    .cursor_pointer().hover(s => s.bg(t.hover)).tooltip(tip)
    .on_click((_e,cx) => { cx.stop_propagation(); fn(cx); }).child(label);
}

export function editorHeader(pane) {
  const preview = codexPreview(pane);
  if (preview && !preview.path) return h_flex().flex_1().items_center().gap(6)
    .child(pathButton(preview)).child(div().text_size(11).text_color(theme().muted).child("경로 복사  C"));
  const agent = preview ? null : pickedFile(pane);
  const file = documentFor(pane,preview);
  if (!file) {
    const files = pane?.mod ? [] : changedFiles(pane);
    if (!files.length) return null;
    return h_flex().flex_1().min_w(0).gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_color(theme().muted).child(pane.cwd ? short(pane.cwd) : ""))
      .child(action("agent-files","작업 파일 " + files.length,"이 에이전트가 만들거나 고친 파일 · 최근 순",
        () => pick(pane,files[0].path)));
  }
  const {on,cwd,path,windows} = file;
  const full = on ? on + ": " + path : path;
  const folder = preview ? path : agent ? short(path,windows) :
    cwd.length > 38 ? "…/" + cwd.split(windows ? /[\\/]/ : "/").slice(-2).join("/") : cwd;
  const row = h_flex().flex_1().min_w(0).gap(3).items_center();
  if (agent) {
    const {files,index} = agent, step = by => pick(pane,files[(index + by + files.length) % files.length].path);
    row.child(action("agent-file-prev","‹","더 최근에 고친 파일",() => step(-1)))
      .child(div().flex_none().text_size(11).text_color(theme().muted).child((index + 1) + "/" + files.length))
      .child(action("agent-file-next","›","더 예전에 고친 파일",() => step(1)));
  }
  const label = div().id("file-folder").flex_1().min_w(0).truncate().text_color(theme().muted)
    .tooltip(agent ? full + "\n" + (agent.file.created ? "생성" : agent.file.action === "delete" ? "삭제" : "수정") +
      (agent.file.exists !== false ? " · 눌러서 편집기에서 열기" : "") : full)
    .child(on ? on + ": " + folder : folder);
  if (agent && agent.file.exists !== false) {
    label.cursor_pointer().hover(s => s.text_color(theme().accent))
      .on_click((_e,cx) => { cx.stop_propagation(); openInEditor(pane,path); });
  }
  row.child(label);
  if (agent && agent.file.exists !== false) row.child(action("open-in-editor","열기","이 탭의 편집기에서 열기",() => openInEditor(pane,path)));
  if (filesPath(layout())) row.child(action("reveal-in-files","Files","Files에서 이 파일 보기",revealInFiles));
  row.child(action("copy-file-path","복사","전체 경로 복사\n" + full,cx => {
    cx.write_to_clipboard(path);
    notify({title:"파일 경로를 복사했습니다",level:"success"});
  }));
  const gone = agent?.file.exists === false;
  if (!on && !gone && window()?.platform === "macos") {
    row.child(action("reveal-in-finder","Finder","Finder에서 이 파일 선택",cx => {
      cx.spawn(async () => {
        try {
          if ((await exec("open",["-R","--",path])).code === 0) return;
        } catch { /* The file may have moved since it was opened. */ }
        notify({title:"Finder에서 파일을 찾을 수 없습니다",level:"error"});
      });
    }));
  }
  if (!on && !gone && window()?.platform === "windows" && windows) {
    row.child(action("reveal-in-explorer","탐색기","파일 탐색기에서 이 파일 선택",cx => {
      cx.spawn(async () => {
        // Explorer reports exit code 1 even when it opens, so only a failed start is an error.
        try { await exec("explorer.exe",["/select," + path.replace(/\//g,"\\")]); }
        catch { notify({title:"파일 탐색기를 열 수 없습니다",level:"error"}); }
      });
    }));
  }
  const platform = window()?.platform;
  if (!on && (platform !== "windows" || windows)) {
    row.child(action("open-folder","폴더 열기","이 파일이 있는 폴더 열기\n" + cwd,cx => {
      cx.spawn(async () => {
        if (!await openFolder(cwd,platform)) notify({title:"폴더를 열 수 없습니다",body:cwd,level:"error"});
      });
    }));
  }
  if (agent) row.child(action("agent-file-close","✕","작업 파일 보기 닫기",() => pick(pane,null)));
  return row;
}

// Opens the folder itself in the system's file manager: Finder, File Explorer or the desktop's own.
export async function openFolder(folder, platform) {
  try {
    if (platform === "macos") return (await exec("open", ["--", folder])).code === 0;
    // Explorer reports exit code 1 even when it opens, so only a failed start is an error.
    if (platform === "windows") { await exec("explorer.exe", [folder.replace(/\//g, "\\")]); return true; }
    if (platform === "linux") return (await exec("xdg-open", [folder])).code === 0;
  } catch { /* The folder may have been removed since. */ }
  return false;
}

// A temporary switch back to the regular workspace tree lasts until the
// document changes or the editor's Files button explicitly requests a reveal.
let paused;
function identity(file) {
  return JSON.stringify([file.tab,file.on,file.path,shared(revealKey)]);
}

export function editorFolder() {
  const file = currentDocument();
  if (file && paused === identity(file)) return null;
  paused = null;
  return file && {...file, reveal:shared(revealKey)};
}

export function filesTitle() {
  const file = currentDocument();
  if (!file) {
    const pane = panes().find(p => p.focused);
    const preview = codexPreview(pane);
    if (preview) return h_flex().items_center().gap(5).child("Files").child(pathButton(preview));
    const files = pane?.mod ? [] : changedFiles(pane);
    return files.length ? h_flex().items_center().gap(5).child("Files")
      .child(action("files-agent-files","작업 파일 " + files.length,"에이전트가 마지막으로 고친 파일 위치로 이동",
        () => pick(pane,files[0].path))) : "Files";
  }
  const following = paused !== identity(file);
  return h_flex().items_center().gap(5).child("Files")
    .child(action("toggle-file-root",following ? "작업 폴더" : "파일 위치",
      following ? "기존 작업 폴더 보기" : file.path,cx => {
        paused = following ? identity(file) : null;
        cx.notify();
      }));
}

export function fileEntries(entries = [], prefix, limited) {
  if (prefix) return entries;
  const file = editorFolder();
  if (!file) return entries;
  const match = entries.find(e => !e.dir && e.name === file.name);
  // Herdr caps a directory listing at 500. Keep the open document accessible
  // even when its name sorts beyond the cap, without another directory scan.
  if (!match && limited) return [{name:file.name,dir:false,selected:true}, ...entries];
  return match ? [{...match, selected:true}, ...entries.filter(e => e !== match)] : entries;
}
