// The agent's profile window: its character, the model it wields, the shells it
// is running now (its inventory) and the commands it ran last.
import { div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { appHome, checking, exec, notify, panes, run, setShared, theme, window } from "herdr";
import { button, close, column, hint, line, openFiles, python, text } from "./controls.js";
import { portrait } from "./characters.js";
import { weaponOf } from "./weapons.js";

// One mark per family of command, so a long list scans at a glance.
export const KIND_ICONS = {node:"🟢", python:"🐍", java:"☕", container:"🐳", git:"🌿", build:"🔨",
  search:"🔎", script:"📜", shell:"💻"};
const STATUS = {ok:["✓","완료"], error:["✗","실패"], running:["⏳","실행 중"], background:["↻","백그라운드"]};
const REFRESH_MS = 8000;
export const FILE_MARKS = {create:["＋","생성"], update:["✎","수정"], delete:["－","삭제"]};
const EDITOR = "file-editor";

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


// Opens a web address in the default browser.
export async function openUrl(url, platform) {
  try {
    if (platform === "macos") return (await exec("open", [url])).code === 0;
    // Explorer hands an http address to the default browser and reports exit code 1 even then.
    if (platform === "windows") { await exec("explorer.exe", [url]); return true; }
    if (platform === "linux") return (await exec("xdg-open", [url])).code === 0;
  } catch { /* No browser to hand it to. */ }
  return false;
}

// The agent's own tab gets the editor, as a Cmd-click on a path in its terminal would.
export function openInEditor(address, path) {
  const own = panes().find(p => p.terminal === address);
  if (!own?.tab) return "에이전트의 탭을 찾을 수 없습니다.";
  const editor = panes().find(p => p.tab === own.tab && p.mod === EDITOR);
  setShared(EDITOR + ".open", {tab:own.tab, path, on:null, at:Date.now(), select:null});
  const result = editor ? run("pane.focus", {pane:editor.pane}) :
    run("pane.split", {pane:own.pane, direction:"right", mod:EDITOR, props:{tab:own.tab}});
  return result?.error || "";
}

export function ago(ms, now = Date.now()) {
  if (!Number.isFinite(ms)) return "";
  const minutes = Math.max(0, Math.round((now - ms) / 60000));
  if (minutes < 1) return "방금";
  if (minutes < 60) return minutes + "분";
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? hours + "시간" : Math.floor(hours / 24) + "일";
}

export class ProfileView {
  constructor(props) {
    this.props = props;
    this.data = null;
    this.selected = null;     // a process waiting for the stop confirmation
    this.opened = null;       // the pid whose full command is shown
    this.showInternal = false;
    this.busy = false;
    this.error = "";
    this.at = 0;
  }

  bridge(args) {
    return exec(python(), [appHome() + "/mods/agent-browser/bridge.py", ...args], {timeout:15000});
  }

  update(cx, target = null) {
    if (this.busy || checking() || window()?.visible === false) return false;
    if (!target && this.data && Date.now() - this.at < REFRESH_MS) return false;
    const {address, program, adapter, session, executable} = this.props;
    this.busy = true;
    this.error = "";
    cx.spawn(async cx => {
      try {
        if (target) {
          const stop = await this.bridge(["process-stop", address, program, String(target.pid), target.identity, target.mode]);
          if (stop.code !== 0) throw new Error(stop.stderr || "프로세스 종료 실패");
        }
        const result = await this.bridge(["agent-profile", address || "", program || "", adapter || "", session || "", executable || ""]);
        if (result.code !== 0) throw new Error(result.stderr || "에이전트 정보를 읽지 못했습니다.");
        this.data = JSON.parse(result.stdout);
        this.at = Date.now();
      } catch (error) {
        this.error = String(error.message || error).trim().slice(0,350);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
    return true;
  }

  header(t) {
    const {hero, title, spaceName, status} = this.props;
    const info = v_flex().flex_1().min_w(0).gap(3)
      .child(line().child(text(hero?.name || title || "Agent",16).font_semibold().truncate().flex_1())
        .child(text("Lv." + (hero?.level ?? 1),13).flex_none().text_color(t.accent)))
      .child(hint([spaceName, status, this.props.address].filter(Boolean).join("  ·  ")).truncate());
    const bar = div().w_full().h(4).rounded(2).bg(t.input);
    if (hero?.progress) bar.child(div().w((hero.progress * 100).toFixed(2) + "%").h(4).rounded(2).bg(t.accent));
    info.child(bar).child(hint(hero?.total == null ? "토큰 미확인" :
      `${hero.total.toLocaleString()} 토큰  ·  ${hero.xp} XP  ·  다음 레벨까지 ${hero.remaining} XP  ·  ${hero.days}일째`));
    return line().gap(12).child(portrait(hero?.avatar || "bot", 56)).child(info);
  }

  equipment(t) {
    const weapon = weaponOf(this.props.model);
    const slot = line().gap(10).rounded(8).p(8).bg(t.input);
    if (!weapon) return slot.child(text("🗡",18).text_color(t.dim)).child(hint("장비 없음 · 첫 응답 뒤에 모델이 표시됩니다"));
    return slot.border_1().border_color(weapon.color)
      .child(svg(weapon.path).w(26).h(26).flex_none().text_color(weapon.color))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(line().gap(6).child(text(weapon.title,13).font_semibold().text_color(weapon.color))
          .child(hint(weapon.label).text_color(weapon.color)))
        .child(hint(weapon.name + (weapon.effort ? "  ·  추론 " + weapon.effort : "") + "  ·  " + weapon.model).truncate()));
  }

  item(entry, t) {
    const {pid} = entry;
    const opened = this.opened === pid;
    const row = v_flex().id("item-" + pid).rounded(6).px(8).py(5).gap(3).flex_none().bg(opened ? t.selected : t.chrome)
      .hover(s => s.bg(t.hover)).cursor_pointer()
      .on_click((_e,cx) => { this.opened = opened ? null : pid; cx.notify(); });
    row.child(line().gap(8)
      .child(text(KIND_ICONS[entry.kind] || KIND_ICONS.shell,14).flex_none())
      .child(text(entry.label || entry.shown,12.5).font_semibold().truncate().flex_1().min_w(0).tooltip(entry.shown))
      .child(hint((entry.startedAt ? ago(entry.startedAt) + "째  ·  " : "") + "PID " + pid).flex_none()));
    if (opened) {
      row.child(hint(entry.shown).text_color(t.foreground));
      if (!this.busy && !this.error) {
        row.child(line().child(div().flex_1())
          .child(button(`stop-${pid}`, "종료", (_e,cx) => { this.selected = {...entry, mode:"term"}; cx.notify(); }))
          .child(button(`force-${pid}`, "강제 종료", (_e,cx) => { this.selected = {...entry, mode:"kill"}; cx.notify(); })
            .text_color(t.blocked)));
      }
    }
    return row;
  }

  inventory(t) {
    const section = v_flex().gap(5);
    const all = this.data?.processes ?? [];
    const own = all.filter(p => !p.internal && !p.nested);
    const internal = all.filter(p => p.internal);
    section.child(line().child(text("인벤토리",13).font_semibold()).child(hint("실행 중인 셸 " + own.length).flex_1())
      .child(internal.length ? button("toggle-internal", (this.showInternal ? "내부 숨기기 " : "내부 보기 ") + internal.length,
        (_e,cx) => { this.showInternal = !this.showInternal; cx.notify(); }, "에이전트 CLI가 스스로 띄운 보조 프로세스") : div()));
    if (this.data?.errors?.processes) section.child(hint(this.data.errors.processes).text_color(t.blocked));
    else if (!this.props.local) section.child(hint("원격 또는 종료된 터미널이라 실행 중인 셸을 볼 수 없습니다."));
    else if (!own.length && !(this.showInternal && internal.length)) section.child(hint("지금 실행 중인 셸이 없습니다."));
    for (const entry of [...own, ...(this.showInternal ? internal : [])]) section.child(this.item(entry, t));
    return section;
  }

  fileRow(entry, i, t) {
    const created = entry.created && entry.action !== "delete";
    const [mark, label] = created ? FILE_MARKS.create : FILE_MARKS[entry.action] || FILE_MARKS.update;
    const tone = entry.action === "delete" ? t.blocked : created ? t.working : t.accent;
    const local = this.props.local, platform = window()?.platform;
    const openable = entry.exists && local;
    const edit = () => {
      const error = openInEditor(this.props.address, entry.path);
      if (error) notify({title:"파일을 열 수 없습니다", body:error, level:"error"});
      else close();
    };
    const name = text(entry.name,12.5).id("file-name-" + i).font_semibold().flex_none().max_w("45%").truncate()
      .text_color(entry.exists ? t.foreground : t.dim);
    // The name opens the file, as a link in the agent's terminal would.
    if (openable) name.cursor_pointer().hover(s => s.text_color(t.accent)).on_click(edit);
    const row = line().id("file-" + i).gap(8).h(26).flex_none().rounded(4).px(4).hover(s => s.bg(t.hover))
      .tooltip(entry.path + "\n" + label + (entry.edits > 1 ? " · " + entry.edits + "번 변경" : "") +
        (openable ? "\n이름을 눌러 편집기에서 열기" : ""))
      .child(text(mark,12).w(14).flex_none().text_color(tone))
      .child(name)
      .child(hint(entry.folder).truncate().flex_1().min_w(0))
      .child(hint(ago(Date.parse(entry.at))).w(40).flex_none());
    if (openable) row.child(button("file-open-" + i, "열기", edit, "이 에이전트 탭의 편집기에서 열기"));
    row.child(button("file-copy-" + i, "복사", (_e,cx) => {
      cx.write_to_clipboard(entry.path);
      notify({title:"파일 경로를 복사했습니다", body:entry.path, level:"success"});
    }, "전체 경로 복사"));
    if (entry.exists && local && platform === "macos") {
      row.child(button("file-reveal-" + i, "Finder", (_e,cx) => cx.spawn(async () => {
        try { if ((await exec("open", ["-R", "--", entry.path])).code === 0) return; } catch { /* moved since */ }
        notify({title:"Finder에서 파일을 찾을 수 없습니다", level:"error"});
      }), "Finder에서 이 파일 선택"));
    }
    if (entry.exists && local && platform === "windows") {
      row.child(button("file-reveal-" + i, "탐색기", (_e,cx) => cx.spawn(async () => {
        try { await exec("explorer.exe", ["/select," + entry.path.replace(/\//g, "\\")]); }
        catch { notify({title:"파일 탐색기를 열 수 없습니다", level:"error"}); }
      }), "파일 탐색기에서 이 파일 선택"));
    }
    if (local && (platform !== "windows" || /^(?:[A-Za-z]:[\\/]|\\\\)/.test(entry.folder))) {
      row.child(button("file-folder-" + i, "폴더 열기", (_e,cx) => cx.spawn(async () => {
        if (!await openFolder(entry.folder, platform)) notify({title:"폴더를 열 수 없습니다", body:entry.folder, level:"error"});
      }), "이 파일이 있는 폴더 열기\n" + entry.folder));
    }
    return row;
  }

  files(t) {
    const section = v_flex().gap(3);
    const list = this.data?.files ?? [];
    const head = line().child(text("작업한 파일",13).font_semibold()).child(hint(list.length ? list.length + "개 · 최근 순" : "").flex_1());
    if (list.length) head.child(button("files-browser", "브라우저로 보기", () => { close(); openFiles(this.props.address); },
      "작업 파일 브라우저 창에서 미리보며 열기"));
    section.child(head);
    if (this.data?.errors?.commands) return section;
    if (!this.props.session) return section.child(hint("세션이 연결되면 이 에이전트가 만들거나 고친 파일이 표시됩니다."));
    if (!list.length) return section.child(hint("아직 만들거나 고친 파일이 없습니다."));
    list.forEach((entry, i) => section.child(this.fileRow(entry, i, t)));
    return section;
  }

  commands(t) {
    const section = v_flex().gap(4);
    const list = this.data?.commands ?? [];
    section.child(line().child(text("최근 사용한 명령",13).font_semibold()).child(hint(list.length ? list.length + "개" : "")));
    if (this.data?.errors?.commands) return section.child(hint(this.data.errors.commands).text_color(t.blocked));
    if (!this.props.session) return section.child(hint("세션이 연결되면 이 에이전트가 실행한 명령이 표시됩니다."));
    if (!list.length) return section.child(hint("아직 실행한 셸 명령이 없습니다."));
    list.forEach((entry, i) => {
      const [mark, label] = STATUS[entry.status] || STATUS.ok;
      const tone = entry.status === "error" ? t.blocked : entry.status === "ok" ? t.dim : t.working;
      section.child(line().id("command-" + i).gap(8).h(24).flex_none().tooltip(entry.command)
        .child(text(mark,12).w(14).flex_none().text_color(tone).tooltip(label))
        .child(text(KIND_ICONS[entry.kind] || KIND_ICONS.shell,12).flex_none())
        .child(text(entry.description || entry.label,12).truncate().flex_1().min_w(0))
        .child(hint(entry.description ? entry.label : "").max_w(180).truncate().flex_none())
        .child(hint(ago(Date.parse(entry.at))).w(40).flex_none()));
    });
    return section;
  }

  render() {
    const t = theme();
    const view = column().p(16).gap(12).bg(t.popover);
    view.child(line().child(div().flex_1()).child(button("close-profile", "닫기", close)));
    view.child(this.header(t)).child(this.equipment(t));
    if (this.error) view.child(hint(this.error).text_color(t.blocked));
    if (this.selected) {
      const {pid, shown, mode} = this.selected;
      const action = mode === "kill" ? "강제 종료" : "종료";
      return view.child(text(`PID ${pid}을(를) ${action}할까요?`)).child(hint(shown).truncate().tooltip(shown))
        .child(line().child(button("cancel-process-stop", "취소", (_e,cx) => { this.selected = null; cx.notify(); }))
          .child(button("confirm-process-stop", action, (_e,cx) => {
            const target = this.selected;
            if (!target || !this.update(cx, target)) return;
            this.selected = null;
            this.opened = null;
            cx.notify();
          }).text_color(t.blocked)));
    }
    if (!this.data) return view.child(hint(this.error ? "" : "정보 조회 중…"));
    const body = v_flex().id("profile-body").flex_1().min_h(0).gap(14).overflow_y_scrollbar()
      .child(this.files(t)).child(this.inventory(t)).child(this.commands(t));
    return view.child(body);
  }
}
