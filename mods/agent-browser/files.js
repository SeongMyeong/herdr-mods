// The changed-files browser: a window beside the terminals that lists, for each Claude Code or
// Codex agent, the files it created or edited, previews the selected one and opens it.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, notify, shared, theme, window } from "herdr";
import { button, close, hint, line, python, text } from "./controls.js";
import { book, character, collection } from "./characters.js";
import { FILE_MARKS, ago, openFolder, openInEditor } from "./profile.js";
import { addon, addonArgs, probeAddons } from "./addons.js";

const REFRESH_MS = 6000;
const PREVIEW_BYTES = 64 * 1024;
const PREVIEW_LINES = 400;
const DIFF_LINES = 1500;
// What Agent Diff reports when a file has no lines to show.
const DIFF_STATES = {clean:"HEAD와 차이가 없습니다. 이미 커밋했거나 되돌린 변경입니다.",
  norepo:"git 저장소 밖의 파일이라 변경 내용을 볼 수 없습니다.", binary:"텍스트가 아닌 파일입니다."};
const changedKey = "agent-browser.changed-files.v1";
// Agent Conflicts, as the sidebar last found them.
const conflictsKey = "agent-browser.conflicts.v1";
const windowsPath = /^(?:[A-Za-z]:[\\/]|\\\\)/;
// Reads the start of a file as text on any host Herdr runs on; a NUL byte marks a binary file.
const READ = "import sys\nb=open(sys.argv[1],'rb').read(int(sys.argv[2]))\n" +
  "sys.stdout.write('\\0' if b'\\0' in b else b.decode('utf-8','replace'))";

// The end of a folder says more than its start: "…/mods/agent-browser".
export const tail = folder => {
  const parts = String(folder || "").split(/[\\/]/).filter(Boolean);
  return parts.length > 3 ? "…/" + parts.slice(-3).join("/") : folder;
};

function walk(roots, fn) {
  for (const row of roots) { fn(row); walk(row.children, fn); }
}

// Every agent with a session this browser can read, in sidebar order.
export function fileAgents(groups) {
  const data = book(), saved = collection(data), list = [];
  for (const {space, roots} of groups) {
    walk(roots, row => {
      const adapter = row.profile?.adapter;
      if (!row.isAgent || !row.session || !["codex","claude"].includes(adapter) || row.address.includes("/")) return;
      list.push({address:row.address, session:row.session, adapter,
        executable:adapter === "codex" ? row.profile.argv[0] : row.profile.executable || "",
        title:row.title || "", name:character(row, data, saved).name,
        spaceName:space.name || space.folder || space.id,
        local:!space.machine && row.term.state === "live"});
    });
  }
  return list;
}

// "+12 −3" from Agent Diff, or nothing without it.
function lineCount(stat, t) {
  const row = h_flex().gap(4).flex_none();
  if (!stat || !Number.isFinite(stat.added)) return row;
  if (stat.added) row.child(text("+" + stat.added, 11).text_color(t.ansi2 || t.working));
  if (stat.removed) row.child(text("−" + stat.removed, 11).text_color(t.ansi1 || t.blocked));
  return row;
}

export class FilesView {
  constructor(cx, groups, props) {
    this.groups = groups;
    this.address = props.terminal || null;
    this.files = new Map();     // address -> {list, at, error}
    this.path = null;           // the selected file
    this.preview = null;        // {path, at, text|binary|error}
    this.diff = null;           // Agent Diff: {path, at, status, text, truncated|error}
    this.tab = "diff";          // "diff" or "file" while Agent Diff is installed
    this.busy = new Set();
    if (checking()) return;
    probeAddons(cx, true);
    this.refresh(cx);
    cx.timer.every(REFRESH_MS, cx => { probeAddons(cx); this.refresh(cx); });
  }

  agents() { return fileAgents(this.groups()); }

  current(agents = this.agents()) {
    return agents.find(a => a.address === this.address) || agents[0] || null;
  }

  refresh(cx, force = false) {
    if (window()?.visible === false) return;
    const agent = this.current();
    if (!agent || this.busy.has(agent.address)) return;
    const known = this.files.get(agent.address);
    if (!force && known && Date.now() - known.at < REFRESH_MS - 500) return;
    this.busy.add(agent.address);
    cx.spawn(async cx => {
      let entry;
      try {
        const result = await exec(python(), [appHome() + "/mods/agent-browser/bridge.py", "agent-profile",
          "", "", agent.adapter, agent.session, agent.executable], {timeout:15000});
        if (result.code !== 0) throw new Error(result.stderr || "작업 파일을 읽지 못했습니다.");
        const data = JSON.parse(result.stdout);
        entry = {list:Array.isArray(data.files) ? data.files : [], error:data.errors?.commands || "", at:Date.now()};
        entry.stats = await this.stats(agent, entry.list);
      } catch (error) {
        entry = {list:known?.list ?? [], error:String(error.message || error).trim().slice(0,300), at:Date.now()};
      } finally {
        this.busy.delete(agent.address);
      }
      this.files.set(agent.address, entry);
      this.select(cx, agent, entry.list);
      cx.notify();
    });
  }

  // Agent Diff: the lines added and removed per file, one git call per repository.
  async stats(agent, list) {
    if (!addon("agent-diff") || !agent.local || !list.length) return null;
    try {
      const r = await exec(python(), addonArgs("agent-diff", ["stats", JSON.stringify(list.map(f => f.path))]), {timeout:15000});
      return r.code === 0 ? JSON.parse(r.stdout) : null;
    } catch { return null; }
  }

  loadDiff(cx, file) {
    const wanted = {path:file.path, at:file.at, loading:true};
    this.diff = wanted;
    cx.spawn(async cx => {
      let next;
      try {
        const r = await exec(python(), addonArgs("agent-diff", ["diff", file.path]), {timeout:15000});
        if (r.code !== 0) throw new Error(r.stderr || "변경 내용을 읽지 못했습니다.");
        next = {...wanted, ...JSON.parse(r.stdout)};
      } catch (error) {
        next = {...wanted, error:String(error.message || error).trim().slice(0,200)};
      }
      next.loading = false;
      if (this.diff === wanted) { this.diff = next; cx.notify(); }
    });
  }

  // Keeps the selection while it is listed, else takes the newest file.
  select(cx, agent, list, path = this.path) {
    const file = list.find(f => f.path === path) || list[0] || null;
    this.path = file?.path ?? null;
    if (file && agent.local && addon("agent-diff") && (this.diff?.path !== file.path || this.diff.at !== file.at)) {
      this.loadDiff(cx, file);
    }
    if (file && agent.local && file.exists && (this.preview?.path !== file.path || this.preview.at !== file.at)) {
      this.load(cx, file);
    } else if (!file || !file.exists || !agent.local) {
      this.preview = null;
    }
  }

  load(cx, file) {
    const wanted = {path:file.path, at:file.at, loading:true};
    this.preview = wanted;
    cx.spawn(async cx => {
      let next;
      try {
        const result = await exec(python(), ["-c", READ, file.path, String(PREVIEW_BYTES)], {timeout:5000});
        if (result.code !== 0) throw new Error(result.stderr || "파일을 읽을 수 없습니다.");
        next = result.stdout === "\0" ? {...wanted, binary:true} : {...wanted, text:result.stdout};
      } catch (error) {
        next = {...wanted, error:String(error.message || error).trim().slice(0,200)};
      }
      next.loading = false;
      if (this.preview === wanted) { this.preview = next; cx.notify(); }
    });
  }

  // The other agents that changed this file too, by name.
  others(agent, path) {
    const conflict = (shared(conflictsKey) ?? []).find(c => c.path === path && c.agents.some(a => a.address === agent.address));
    if (!conflict) return [];
    const agents = this.agents();
    return conflict.agents.filter(a => a.address !== agent.address).map(a => {
      const known = agents.find(x => x.address === a.address);
      return known ? known.name + " (" + known.spaceName + ")" : a.address;
    });
  }

  agentList(agents, current, t) {
    const list = v_flex().id("files-agents").w(200).flex_none().min_h(0).gap(2).p(6).overflow_y_scrollbar()
      .border_r_1().border_color(t.border);
    list.child(hint("에이전트").px(4).pb(2));
    const counts = shared(changedKey) || {};
    for (const agent of agents) {
      const selected = agent === current;
      const count = this.files.get(agent.address)?.list.length ?? counts[agent.address]?.length;
      list.child(v_flex().id("files-agent-" + agent.address).flex_none().gap(1).px(6).py(4).rounded(5)
        .bg(selected ? t.selected : t.popover).hover(s => s.bg(t.hover)).cursor_pointer().tooltip(agent.title || agent.name)
        .on_click((_e,cx) => {
          if (this.address === agent.address) return;
          this.address = agent.address;
          this.path = null;
          this.preview = null;
          const known = this.files.get(agent.address);
          if (known) this.select(cx, agent, known.list);
          this.refresh(cx, true);
          cx.notify();
        })
        .child(line().child(text(agent.name,12.5).font_semibold().truncate().flex_1().min_w(0))
          .child(hint(count ? String(count) : "").flex_none()))
        .child(hint(agent.spaceName + " · " + (agent.adapter === "claude" ? "Claude" : "Codex")).truncate()));
    }
    return list;
  }

  fileList(agent, entry, t) {
    const list = v_flex().id("files-list").w(260).flex_none().min_h(0).gap(1).p(6).overflow_y_scrollbar()
      .border_r_1().border_color(t.border);
    list.child(hint(entry?.list.length ? entry.list.length + "개 · 최근 순" : "작업 파일").px(4).pb(2));
    if (!entry) return list.child(hint(this.busy.has(agent.address) ? "불러오는 중…" : "").px(4));
    if (entry.error) list.child(hint(entry.error).text_color(t.blocked).px(4));
    if (!entry.list.length && !entry.error) return list.child(hint("아직 만들거나 고친 파일이 없습니다.").px(4));
    entry.list.forEach((file, i) => {
      const created = file.created && file.action !== "delete";
      const [mark] = created ? FILE_MARKS.create : FILE_MARKS[file.action] || FILE_MARKS.update;
      const tone = file.action === "delete" ? t.blocked : created ? t.working : t.accent;
      list.child(line().id("files-row-" + i).gap(6).h(36).flex_none().px(4).rounded(4)
        .bg(file.path === this.path ? t.selected : t.popover).hover(s => s.bg(t.hover)).cursor_pointer().tooltip(file.path)
        .on_click((_e,cx) => { this.select(cx, agent, entry.list, file.path); cx.notify(); })
        .child(text(mark,12).w(14).flex_none().text_color(tone))
        .child(v_flex().flex_1().min_w(0)
          .child(line().gap(4).child(text(file.name,12.5).truncate().min_w(0).text_color(file.exists ? t.foreground : t.dim))
            .children(this.others(agent, file.path).length ? [text("⚠",11.5).flex_none().text_color(t.blocked)
              .tooltip("다른 에이전트도 고친 파일\n" + this.others(agent, file.path).join("\n"))] : []))
          .child(hint(tail(file.folder)).truncate()))
        .child(v_flex().flex_none().items_end()
          .child(lineCount(entry.stats?.[file.path], t))
          .child(hint(ago(Date.parse(file.at))))));
    });
    return list;
  }

  actions(agent, file, t) {
    const platform = window()?.platform, local = agent.local, row = line().gap(2).flex_wrap();
    if (file.exists && local) {
      row.child(button("files-open", "편집기에서 열기", () => {
        const error = openInEditor(agent.address, file.path);
        if (error) notify({title:"파일을 열 수 없습니다", body:error, level:"error"});
      }, "이 에이전트 탭의 편집기에서 열기"));
    }
    row.child(button("files-copy", "경로 복사", (_e,cx) => {
      cx.write_to_clipboard(file.path);
      notify({title:"파일 경로를 복사했습니다", body:file.path, level:"success"});
    }, "전체 경로 복사"));
    if (file.exists && local && platform === "macos") {
      row.child(button("files-reveal", "Finder에서 보기", (_e,cx) => cx.spawn(async () => {
        try { if ((await exec("open", ["-R", "--", file.path])).code === 0) return; } catch { /* moved since */ }
        notify({title:"Finder에서 파일을 찾을 수 없습니다", level:"error"});
      }), "Finder에서 이 파일 선택"));
    }
    if (file.exists && local && platform === "windows") {
      row.child(button("files-reveal", "탐색기에서 보기", (_e,cx) => cx.spawn(async () => {
        try { await exec("explorer.exe", ["/select," + file.path.replace(/\//g, "\\")]); }
        catch { notify({title:"파일 탐색기를 열 수 없습니다", level:"error"}); }
      }), "파일 탐색기에서 이 파일 선택"));
    }
    if (local && (platform !== "windows" || windowsPath.test(file.folder))) {
      row.child(button("files-folder", "폴더 열기", (_e,cx) => cx.spawn(async () => {
        if (!await openFolder(file.folder, platform)) notify({title:"폴더를 열 수 없습니다", body:file.folder, level:"error"});
      }), "이 파일이 있는 폴더 열기\n" + file.folder));
    }
    return row;
  }

  detail(agent, entry, t) {
    const pane = v_flex().flex_1().min_w(0).min_h(0).gap(8).p(10);
    const file = entry?.list.find(f => f.path === this.path);
    if (!file) return pane.child(hint(entry?.list.length ? "파일을 고르세요." : ""));
    const created = file.created && file.action !== "delete";
    const [, label] = created ? FILE_MARKS.create : FILE_MARKS[file.action] || FILE_MARKS.update;
    pane.child(text(file.name,15).font_semibold().truncate())
      .child(hint(file.path).id("files-path").tooltip(file.path))
      .child(hint([label, file.edits > 1 ? file.edits + "번 변경" : "", ago(Date.parse(file.at)) + " 전",
        file.exists ? "" : "지금은 없는 파일"].filter(Boolean).join("  ·  ")))
      .child(this.actions(agent, file, t));
    const others = this.others(agent, file.path);
    if (others.length) pane.child(line().id("files-conflict").gap(6).rounded(5).px(8).py(5).bg(t.input)
      .child(text("⚠",12).flex_none().text_color(t.blocked))
      .child(text("다른 에이전트도 고친 파일입니다: " + others.join(", "),12).text_color(t.blocked)));
    const box = v_flex().id("files-preview").flex_1().min_h(0).rounded(6).p(8).bg(t.input)
      .overflow_y_scrollbar().overflow_x_scrollbar();
    if (addon("agent-diff") && agent.local) {
      const stat = entry.stats?.[file.path];
      const tab = (id, label, name) => button(id, label, (_e,cx) => { this.tab = name; cx.notify(); })
        .bg(this.tab === name ? t.selected : t.popover);
      pane.child(line().gap(2).child(tab("files-tab-diff", "변경 내용", "diff")).child(tab("files-tab-file", "파일 내용", "file"))
        .child(div().flex_1()).child(lineCount(stat, t)));
      if (this.tab === "diff") return pane.child(this.diffBox(box, file, t));
    }
    const preview = this.preview?.path === file.path ? this.preview : null;
    if (!agent.local) return pane.child(box.child(hint("원격 또는 종료된 터미널의 파일은 미리 볼 수 없습니다.")));
    if (!file.exists) return pane.child(box.child(hint("삭제되었거나 옮겨진 파일입니다.")));
    if (!preview || preview.loading) return pane.child(box.child(hint("미리보기 불러오는 중…")));
    if (preview.error) return pane.child(box.child(hint(preview.error).text_color(t.blocked)));
    if (preview.binary) return pane.child(box.child(hint("텍스트가 아닌 파일이라 미리 볼 수 없습니다.")));
    const lines = preview.text.split("\n");
    const shown = lines.slice(0, PREVIEW_LINES);
    const width = String(shown.length).length;
    shown.forEach((value, i) => box.child(h_flex().flex_none().gap(10)
      .child(text(String(i + 1).padStart(width), 11.5).flex_none().text_color(t.dim).font_family("Geist Mono"))
      .child(text(value.replace(/\t/g, "  ") || " ", 11.5).font_family("Geist Mono"))));
    if (lines.length > PREVIEW_LINES || preview.text.length >= PREVIEW_BYTES) {
      box.child(hint("… 앞부분만 표시합니다. 전체는 편집기에서 여세요.").pt(6));
    }
    return pane.child(box);
  }

  diffBox(box, file, t) {
    const diff = this.diff?.path === file.path ? this.diff : null;
    if (!diff || diff.loading) return box.child(hint("변경 내용 불러오는 중…"));
    if (diff.error) return box.child(hint(diff.error).text_color(t.blocked));
    if (!diff.text) return box.child(hint(DIFF_STATES[diff.status] || "표시할 변경 내용이 없습니다."));
    const lines = diff.text.split("\n").filter(l => !/^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode)/.test(l));
    lines.slice(0, DIFF_LINES).forEach(value => {
      const added = value.startsWith("+"), removed = value.startsWith("-"), hunk = value.startsWith("@@");
      const color = added ? t.ansi2 || t.working : removed ? t.ansi1 || t.blocked : hunk ? t.accent : t.foreground;
      box.child(text(value.replace(/\t/g, "  ") || " ", 11.5).flex_none().font_family("Geist Mono").text_color(color)
        .when(hunk, el => el.pt(6)));
    });
    if (diff.truncated || lines.length > DIFF_LINES) box.child(hint("… 변경이 많아 앞부분만 표시합니다.").pt(6));
    return box;
  }

  render() {
    const t = theme(), agents = this.agents(), current = this.current(agents);
    const view = v_flex().size_full().min_h(0).bg(t.popover).text_color(t.foreground);
    const entry = current ? this.files.get(current.address) : null;
    // The title bar drags the window; everything below it is a control.
    view.child(line().h(38).flex_none().px(10).border_b_1().border_color(t.border)
      .child(text("작업 파일",14).font_semibold())
      .child(hint(current ? current.name + " · " + current.spaceName : "").truncate().flex_1().min_w(0))
      .child(button("files-refresh", "새로고침", (_e,cx) => { this.refresh(cx, true); cx.notify(); }))
      .child(button("files-close", "닫기", close)));
    const body = h_flex().id("files-body").flex_1().min_h(0).items_start()
      .on_mouse_down("left", (_e,cx) => cx.stop_propagation());
    if (!current) return view.child(body.child(hint("세션이 연결된 Claude Code나 Codex 에이전트가 없습니다.").p(12)));
    return view.child(body.h_full().child(this.agentList(agents, current, t))
      .child(this.fileList(current, entry, t)).child(this.detail(current, entry, t)));
  }
}
