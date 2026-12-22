import { View, div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { spaces, agents, terminals, panes, run, checking, window, exec, appHome, props, theme, shared, setShared, notify } from "herdr";
import { groupSpaces, childRows } from "./model.js";
import { profiles, usageKey, text, hint, button, line, column, open, close, focusRow, python } from "./controls.js";
import { HistoryView } from "./history.js";
import { Forms } from "./forms.js";
import { KIND_ICONS, ProfileView, ago } from "./profile.js";
import { addon, addonArgs, probeAddons } from "./addons.js";
import { FilesView } from "./files.js";
import { book, character, collection, observe, sessionKey } from "./characters.js";
import { badge, openProfile, party, portChips, weaponTag } from "./party.js";
import { weaponOf } from "./weapons.js";
import { Restorer } from "./restore.js";

const treeKey = "agent-browser.tree.v1";
const keyOf = (row, detail = "") => JSON.stringify([row.address, row.session, row.profile.id,
  row.term.labels?.["agent-browser.run"] || "", row.profile.adapter, row.profile.argv[0], row.profile.executable || "", detail]);
const rootKey = row => "t:" + row.address;
const spaceKey = s => "s:" + s.id;
const groups = () => groupSpaces(spaces(), agents(), terminals(), profiles(), panes());
const pinKey = "agent-browser.pinned-spaces.v1";
// File Path's terminal header reads this: the files each Claude Code terminal changed, newest first.
const changedKey = "agent-browser.changed-files.v1";
function publishFiles(address, files) {
  const all = {...(shared(changedKey) || {})};
  const next = Array.isArray(files) && files.length ? files : null;
  if (JSON.stringify(all[address] ?? null) === JSON.stringify(next)) return;
  if (next) all[address] = next; else delete all[address];
  setShared(changedKey, all);
}
function pruneFiles(addresses) {
  const all = shared(changedKey);
  if (!all || Object.keys(all).every(a => addresses.has(a))) return;
  setShared(changedKey, Object.fromEntries(Object.entries(all).filter(([a]) => addresses.has(a))));
}
const otherSection = "section:other-spaces";
const SHELLS_MS = 5000;
// Agent Conflicts: the files more than one agent changed, shared with the changed-files window.
const CONFLICTS_MS = 15000;
const conflictsKey = "agent-browser.conflicts.v1";
const baseName = path => String(path).split(/[\\/]/).pop();
const localAgent = (row, remote) => row.isAgent && !remote && /^t[0-9a-z]+$/.test(row.address) &&
  row.term.state === "live" && Boolean(row.processProgram);
const treeIndent = 14;
const disclosureWidth = 18;
function pinnedIds() {
  const saved = shared(pinKey);
  return new Set(Array.isArray(saved) ? saved : []);
}
function spaceSections(all) {
  const pinned = [], others = [], saved = pinnedIds();
  for (const group of all) (saved.has(group.space.id) ? pinned : others).push(group);
  return {pinned, others};
}
function togglePin(spaceId) {
  const saved = pinnedIds();
  if (saved.has(spaceId)) saved.delete(spaceId);
  else saved.add(spaceId);
  setShared(pinKey, [...saved]);
}
function canRead(row) { return Boolean(row.session && row.profile && !row.address.includes("/")); }
function nameButton(id, label, action, tip = label) {
  return div().id(id).flex_1().min_w(0).truncate().text_size(12.5).cursor_pointer()
    .hover(s => s.text_color(theme().accent)).tooltip(tip).on_click(action).child(label);
}
function treeIcon(name, color) {
  return svg("mods/agent-browser/icons/" + name + ".svg").w(15).h(15).flex_none().text_color(color);
}
function disclosure(id, folded, action, label) {
  return button(id, folded ? "▸" : "▾", action, label + (folded ? " 펼치기" : " 접기"))
    .w(disclosureWidth).px(0).flex_none().text_center();
}
function walk(roots, fn) {
  for (const row of roots) if (fn(row) !== false) walk(row.children,fn);
}

export default class AgentBrowser extends View {
  init(_props, cx) {
    this.p = props() || {};
    this.folded = new Set();
    this.tree = !!shared(treeKey);
    this.cache = new Map();
    this.loading = new Set();
    this.shells = new Map();    // agent terminal -> the shells it runs now
    this.ports = new Map();     // Agent Ports: shell pid -> [{port, host}]
    this.conflictsAt = 0;
    this.warned = null;         // conflicts already announced: none on the first scan
    this.shellsAt = 0;
    if (this.p.mode === "history") {
      this.history = new HistoryView(cx,groups);
      return;
    }
    if (this.p.mode === "files") {
      this.files = new FilesView(cx,groups,this.p);
      return;
    }
    if (this.p.mode === "profile") this.profile = new ProfileView(this.p);
    else if (this.p.mode && this.p.mode !== "detail") {
      this.form = new Forms(this.p);
      return;
    }
    if (!checking()) {
      if (!this.p.mode) { this.restorer = new Restorer(); probeAddons(cx, true); }
      cx.timer.after(100, cx => this.poll(cx));
      cx.timer.every(4000, cx => this.poll(cx));
    }
  }

  requests(all = groups()) {
    const records = [];
    const detail = this.p.mode === "detail";
    for (const {roots} of all) {
      walk(roots, row => {
        if (canRead(row) && (!detail || (row.address === this.p.address && row.session === this.p.session && row.profile.id === this.p.profileId))) {
          records.push({row, detail:detail ? this.p.nodeId : ""});
        }
      });
    }
    return records;
  }

  activity(row) {
    const cached = canRead(row) ? this.cache.get(keyOf(row)) : null;
    const list = cached?.data ? childRows(cached.data.nodes,row.session) : [];
    const working = list.filter(node => node.status === "working").length;
    // New work clears the previous turn's cached request immediately.
    const fresh = cached && cached.hostSince === row.since;
    const waiting = fresh && cached.data?.rootStatus === "blocked" && row.status !== "error" &&
      (row.status !== "working" || cached.hostStatus === "working");
    const preview = fresh && (cached.hostStatus === row.status || (cached.hostStatus === "done" && row.status === "idle")) ?
      cached.data?.preview : null;
    // The model changes only on /model or a new turn: show the last one known, fresh or not.
    return {cached,list,working,preview,model:cached?.data?.model ?? null,status:waiting ? "blocked" : row.status};
  }

  jump(item) {
    // A tab can move, finish or be rebound between rendering and clicking.
    for (const {space, roots} of groups()) {
      walk(roots, row => {
        if (!row.isAgent || row.address !== item.row.address || sessionKey(row) !== sessionKey(item.row)) return;
        focusRow(space,row);
      });
    }
  }

  syncSessions(rows, cx) {
    if (this.syncing) return;
    // Codex threads are matched by folder and title; Claude Code names its session per process.
    const byCLI = new Map(), claude = [];
    for (const {row} of rows) {
      if (row.term.state !== "live" || !/^t[0-9a-z]+$/.test(row.address)) continue;
      if (row.profile?.adapter === "claude") { claude.push(row.address); continue; }
      if (row.profile?.adapter !== "codex") continue;
      const cli = row.profile.argv[0];
      if (!byCLI.has(cli)) byCLI.set(cli,[]);
      byCLI.get(cli).push(row.address);
    }
    if (!byCLI.size && !claude.length) return;
    const signature = JSON.stringify([...byCLI, claude]);
    if (this.synced === signature && Date.now() < this.syncAfter) return;
    this.synced = signature;
    this.syncAfter = Date.now() + 20000;
    this.syncing = true;
    cx.spawn(async cx => {
      try {
        for (const [cli,addresses] of byCLI) {
          const args = [appHome()+"/mods/agent-browser/bridge.py","sync-codex",cli,...addresses];
          const result = await exec(python(), args, {timeout:15000});
          if (result.code === 0 && JSON.parse(result.stdout)?.length) cx.notify();
        }
        if (claude.length) {
          const result = await exec(python(), [appHome()+"/mods/agent-browser/bridge.py","sync-claude",...claude], {timeout:15000});
          if (result.code === 0 && JSON.parse(result.stdout)?.length) cx.notify();
        }
      } catch { /* Discovery is optional. Keep polling already connected terminals. */ }
      finally { this.syncing = false; }
    });
  }

  // One process scan for every local agent: the shells each one started and still runs.
  watchShells(seen, cx) {
    if (this.shellsBusy || Date.now() - this.shellsAt < SHELLS_MS - 500) return;
    const targets = seen.filter(({row,remote}) => localAgent(row,remote)).map(({row}) => [row.address,row.processProgram]);
    if (!targets.length) {
      if (this.shells.size) { this.shells.clear(); cx.notify(); }
      return;
    }
    this.shellsBusy = true;
    cx.spawn(async cx => {
      try {
        const r = await exec(python(), [appHome() + "/mods/agent-browser/bridge.py", "shells", JSON.stringify(targets)], {timeout:15000});
        if (r.code !== 0) return;
        const next = new Map(Object.entries(JSON.parse(r.stdout)).filter(([,list]) => Array.isArray(list) && list.length));
        const ports = await this.listening([...next.values()].flat().map(s => s.pid));
        const before = JSON.stringify([[...this.shells], [...this.ports]]);
        this.shells = next;
        this.ports = ports;
        if (JSON.stringify([[...next], [...ports]]) !== before) cx.notify();
      } catch { /* The sidebar keeps the last list until the next scan. */ }
      finally { this.shellsBusy = false; this.shellsAt = Date.now(); }
    });
  }

  // Agent Conflicts: every 15s, which recent files more than one local agent changed.
  watchConflicts(seen, cx) {
    if (this.conflictsBusy || Date.now() - this.conflictsAt < CONFLICTS_MS - 500) return;
    const targets = seen.filter(({row,remote}) => !remote && row.session && ["claude","codex"].includes(row.profile?.adapter) &&
      !row.address.includes("/")).map(({row}) => [row.address, row.profile.adapter, row.session,
        row.profile.adapter === "codex" ? row.profile.argv[0] : row.profile.executable || ""]);
    if (!addon("agent-conflicts") || targets.length < 2) {
      if (shared(conflictsKey)?.length) setShared(conflictsKey, []);
      return;
    }
    this.conflictsBusy = true;
    cx.spawn(async cx => {
      try {
        const r = await exec(python(), addonArgs("agent-conflicts", ["check", JSON.stringify(targets)]), {timeout:20000});
        if (r.code !== 0) return;
        const found = JSON.parse(r.stdout).conflicts ?? [];
        if (JSON.stringify(found) !== JSON.stringify(shared(conflictsKey) ?? [])) setShared(conflictsKey, found);
        this.announce(found, seen);
        cx.notify();
      } catch { /* The badges keep the last result until the next scan. */ }
      finally { this.conflictsBusy = false; this.conflictsAt = Date.now(); }
    });
  }

  // A notification for each new collision; the ones already there when Herdr opened only get badges.
  announce(found, seen) {
    const idOf = c => c.path + "\0" + c.agents.map(a => a.address).sort().join(",");
    const first = this.warned === null;
    this.warned ??= new Set();
    for (const conflict of found) {
      const key = idOf(conflict);
      if (this.warned.has(key)) continue;
      this.warned.add(key);
      if (first) continue;
      const names = conflict.agents.map(a => this.agentName(a.address, seen)).join(", ");
      notify({title:"여러 에이전트가 같은 파일을 고쳤습니다", body:baseName(conflict.path) + " · " + names, level:"warning"});
    }
  }

  agentName(address, seen = []) {
    const item = seen.find(({row}) => row.address === address);
    if (!item) return address;
    const data = book();
    return character(item.row, data, collection(data)).name + (item.space?.name ? " (" + item.space.name + ")" : "");
  }

  // The conflicts one agent is part of, with the others named, for its badge.
  conflictsOf(address) {
    const list = (shared(conflictsKey) ?? []).filter(c => c.agents.some(a => a.address === address));
    if (!list.length) return null;
    const seen = [];
    for (const group of groups()) walk(group.roots, row => { seen.push({row, space:group.space}); });
    const tip = list.slice(0, 8).map(c => baseName(c.path) + " · " + c.agents.filter(a => a.address !== address)
      .map(a => this.agentName(a.address, seen)).join(", ")).join("\n");
    return {count:list.length, tip:"다른 에이전트도 고친 파일\n" + tip};
  }

  async listening(pids) {
    if (!addon("agent-ports") || !pids.length) return new Map();
    try {
      const r = await exec(python(), addonArgs("agent-ports", ["ports", JSON.stringify(pids)]), {timeout:15000});
      return r.code === 0 ? new Map(Object.entries(JSON.parse(r.stdout)).map(([pid, list]) => [Number(pid), list])) : new Map();
    } catch { return new Map(); }
  }

  poll(cx) {
    if (this.profile) {
      if (!this.profile.selected) this.profile.update(cx);
      return;
    }
    if (checking()) return;
    // Keep remembering open agents while hidden, so one closed then isn't resumed later.
    if (this.restorer) {
      const roots = [];
      for (const group of groups()) for (const row of group.roots) if (row.isAgent) roots.push({row,space:group.space});
      this.restorer.track(roots,cx);
    }
    if (window()?.visible === false) return;
    const all = groups();
    if (!this.p.mode) {
      const seen = [];
      for (const group of all) walk(group.roots,row => { if (row.isAgent) seen.push({row,remote:group.space.machine,space:group.space}); });
      observe(seen);
      pruneFiles(new Set(seen.filter(({row}) => row.session).map(({row}) => row.address)));
      this.syncSessions(seen.filter(item => !item.remote),cx);
      probeAddons(cx);
      this.watchShells(seen,cx);
      this.watchConflicts(seen,cx);
    }
    const wanted = this.requests(all);
    const current = new Set(wanted.map(x => keyOf(x.row,x.detail)));
    for (const key of this.cache.keys()) if (!current.has(key)) this.cache.delete(key);
    // Start the least recently checked roots first when several Spaces are expanded.
    wanted.sort((a,b) => (this.cache.get(keyOf(a.row,a.detail))?.at || 0) - (this.cache.get(keyOf(b.row,b.detail))?.at || 0));
    for (const {row,detail} of wanted) {
      const key = keyOf(row,detail);
      if (this.loading.size >= 3) break;
      if (this.loading.has(key)) continue;
      const previous = this.cache.get(key);
      const local = row.profile.adapter === "codex" && shared(usageKey) === true;
      const usage = !detail && (!previous?.usageAt || previous.local !== local || previous.hostStatus !== row.status ||
        Date.now() - previous.usageAt >= (row.status === "working" ? 30000 : 120000));
      this.loading.add(key);
      cx.spawn(async cx => {
        let result;
        try {
          const args = [appHome() + "/mods/agent-browser/bridge.py", "snapshot", row.profile.adapter,
            row.session, detail, row.profile.adapter === "codex" ? row.profile.argv[0] : row.profile.executable || ""];
          if (usage) args.push(local ? "local-usage" : "usage");
          const r = await exec(python(), args, {timeout:15000});
          if (r.code !== 0) throw new Error((r.stderr || r.stdout || "어댑터 조회 실패").trim());
          const data = JSON.parse(r.stdout);
          if (!detail && row.isAgent) observe([{row,totalTokens:data.totalTokens,startedAt:data.startedAt}]);
          if (!detail && !this.p.mode && row.profile.adapter === "claude") publishFiles(row.address, data.files);
          result = {data, hostStatus:row.status, hostSince:row.since, local, usageAt:usage ? Date.now() : previous?.usageAt};
        } catch (e) {
          result = {error:String(e.message || e).slice(0,350)};
        } finally {
          this.loading.delete(key);
        }
        this.cache.set(key, {...result, at:Date.now()});
        cx.notify();
      });
    }
  }

  toggle(key, cx) {
    if (this.folded.has(key)) { this.folded.delete(key); this.poll(cx); }
    else this.folded.add(key);
    cx.notify();
  }

  terminalRows(row, depth, remote, space = {}) {
    const rows = [], key = rootKey(row), folded = this.folded.has(key);
    const t = theme(), padding = this.tree ? 11 + Math.min(depth,5) * treeIndent : 10;
    const body = line().pl(padding).pr(3).h(28).flex_none().rounded(4).hover(s => s.bg(t.hover));
    const connectable = !remote && profiles().some(p => p.enabled && p.adapter !== "none");
    const shells = row.isAgent && !remote ? this.shells.get(row.address) ?? [] : [];
    const expand = row.children.length || canRead(row) || shells.length;
    if (expand) body.child(disclosure("fold-" + key, folded, (_e,cx) => this.toggle(key,cx), "하위 작업"));
    else body.child(div().w(disclosureWidth).flex_none());
    const icon = row.isAgent ? (depth ? "subagent" : "agent") : "terminal";
    if (this.tree) body.child(treeIcon(icon, icon === "agent" ? t.foreground : t.muted));
    const focus = () => run(row.hasPane ? "pane.focus" : "terminal.peek", {terminal:row.address});
    const {cached,list,working,status,model} = this.activity(row);
    body.child(nameButton(key, row.title, focus, row.title + " · " + row.address));
    const weapon = weaponOf(model);
    if (weapon) body.child(weaponTag("weapon-" + key, weapon, 10.5));
    body.child(badge(status));
    if (working) body.child(text(working + "개 작업 중",10).text_color(t.muted).tooltip("작업 중인 내부 서브에이전트 수"));
    const clash = row.isAgent && !remote ? this.conflictsOf(row.address) : null;
    if (clash) body.child(text("⚠ " + clash.count,10.5).flex_none().text_color(t.blocked).tooltip(clash.tip));
    const profile = () => {
      const data = book();
      openProfile({row, space, status, model}, character(row, data, collection(data)));
    };
    if (shells.length) body.child(text("셸 " + shells.length,10).flex_none().text_color(t.working)
      .tooltip("이 에이전트가 실행 중인 셸\n" + shells.map(s => s.label || s.shown).join("\n")));
    if (row.isAgent) body.child(button("profile-" + key, "정보", profile, "프로필 · 실행 중인 셸 · 최근 명령"));
    if (connectable) {
      const connect = () => open("bind", {address:row.address, token:row.term.labels?.["agent-browser.run"] || "",
        profileId:row.profile?.id, session:row.session});
      body.child(button("bind-" + key, row.session ? "⋯" : "연결", connect, "내부 작업 세션 연결"));
    }
    rows.push(body);
    if (folded) return rows;
    const indent = this.tree ? padding + disclosureWidth + 6 + treeIndent : 34;
    for (const shell of shells) {
      const since = Number.isFinite(shell.startedAt) ? ago(shell.startedAt) : "";
      const started = since && since !== "방금" ? since + "째" : since;
      rows.push(line().id("shell-" + row.address + "-" + shell.pid).pl(indent).pr(3).h(25).flex_none().rounded(4)
        .cursor_pointer().hover(s => s.bg(t.hover)).on_click(profile)
        .tooltip(shell.shown + "\nPID " + shell.pid + (started ? " · " + started : "") + "\n눌러서 프로필에서 보기 · 종료")
        .child(text(KIND_ICONS[shell.kind] || KIND_ICONS.shell,11).flex_none())
        .child(text(shell.label || shell.shown,12).truncate().flex_1().min_w(0).text_color(t.muted))
        .children(portChips("port-" + row.address + "-" + shell.pid, this.ports.get(shell.pid)))
        .child(hint(started).flex_none()));
    }
    if (canRead(row)) {
      const key = keyOf(row), entry = cached;
      if (entry?.error) rows.push(hint(entry.error).pl(padding+17).text_color(t.blocked));
      else if (!entry) rows.push(hint("작업 조회 중…").pl(padding+17));
      else {
        for (const node of list) {
          const id = key + "/" + node.id;
          const title = node.title || node.id;
          const description = node.task || node.activity;
          const task = typeof description === "string" && description !== title ? description : "";
          const openRecord = () => open("detail", {address:row.address, profileId:row.profile.id,
            session:row.session, nodeId:node.id, title});
          const link = v_flex().id(id).flex_1().min_w(0).cursor_pointer().on_click(openRecord)
            .tooltip(task || title).child(text(title).truncate());
          if (task) link.child(hint(task).truncate());
          const indent = padding + disclosureWidth + 6 + (Math.min(node.depth,5) + 1) * treeIndent;
          const sub = line().pl(this.tree ? indent : 34).h(task ? 40 : 25).flex_none();
          if (this.tree) sub.child(treeIcon("subagent", t.muted));
          rows.push(sub.child(link).child(badge(node.status)));
        }
        if (!list.length) rows.push(hint("내부 서브에이전트 없음").pl(padding+17));
      }
    }
    for (const kid of row.children) rows.push(...this.terminalRows(kid,depth+1,remote,space));
    return rows;
  }

  detail() {
    const c = column().p(16).bg(theme().popover);
    c.child(line().child(text(this.p.title,15).font_semibold().flex_1().truncate()).child(button("close","닫기",close)));
    const target = this.requests()[0];
    const entry = target && this.cache.get(keyOf(target.row,target.detail));
    if (!target) return c.child(hint("터미널의 세션이 종료되었거나 연결이 변경되었습니다."));
    if (!entry || entry.error) return c.child(hint(entry?.error || "작업 기록 조회 중…"));
    const record = entry.data.detail;
    const body = v_flex().id("activity-log").flex_1().min_h(0).overflow_y_scrollbar().gap(8);
    if (!record.length) body.child(hint("아직 표시할 작업 기록이 없습니다."));
    for (const message of record) body.child(text(message).px(5).py(3));
    return c.child(body);
  }

  spaceList(items, pinned, limited = false) {
    const t = theme();
    const section = v_flex().id(pinned ? "pinned-spaces" : "space-tree").min_h(0);
    const list = (limited ? section.max_h("45%") : section.flex_1()).overflow_y_scrollbar();
    if (limited && !this.tree && items.every(group => !this.folded.has(spaceKey(group.space)))) {
      list.h(items.length*31);
    }
    for (const {space,roots,running} of items) {
      const key = spaceKey(space), toggled = this.folded.has(key);
      const folded = this.tree ? toggled : !toggled;
      const entry = line().px(3).h(31).flex_none().rounded(5).bg(space.active ? t.selected : t.chrome)
        .child(disclosure("toggle-"+key,folded,(_e,cx) => this.toggle(key,cx), "Space"));
      if (this.tree) entry.child(treeIcon(folded ? "folder" : "folder-open",t.accent));
      entry.child(nameButton(key,space.name || space.folder || space.id,() => run("space.select",{id:space.id})));
      if (running) entry.child(text("● " + running,11).text_color(t.working).tooltip("작업 중인 에이전트 수"));
      list.child(entry.child(button("pin-"+key, pinned ? "★" : "☆", () => togglePin(space.id), pinned ? "즐겨찾기 해제" : "즐겨찾기에 고정"))
        .child(button("new-"+key,"＋",() => open("launch",{spaceId:space.id}), "이 Space에서 AI 실행")));
      if (!folded) {
        for (const row of roots) list.children(this.terminalRows(row,0,Boolean(space.machine),space));
        if (!roots.length) list.child(hint("실행 중인 터미널 없음").pl(23).py(4));
      }
    }
    return list;
  }

  render() {
    if (this.history) return this.history.render();
    if (this.files) return this.files.render();
    if (this.form) return this.form.render();
    if (this.profile) return this.profile.render();
    if (this.p.mode === "detail") return this.detail();
    const c = column().bg(theme().chrome).p(6);
    const top = v_flex().flex_1().min_h(0).gap(4);
    top.child(line().h(29).flex_none().child(text("Spaces",14).font_semibold().flex_1())
      .child(button("tree-mode",this.tree ? "간단히" : "트리", (_e,cx) => {
        this.tree = !this.tree;
        this.folded.clear();
        setShared(treeKey,this.tree);
        cx.notify();
      },"간단한 목록과 상세 트리 전환"))
      .child(button("manage","AI 관리",() => open("profiles")))
      .child(button("new-space","＋",() => run("space.new"),"Space 만들기")));
    const all = groups(), items = [];
    for (const group of all) {
      group.running = 0;
      walk(group.roots, row => {
        if (!row.isAgent) return;
        const {status,working,preview,model} = this.activity(row);
        if (status === "working") group.running++;
        items.push({space:group.space,row,status,working,preview,model,
          shells:group.space.machine ? [] : this.shells.get(row.address) ?? [],
          clash:group.space.machine ? null : this.conflictsOf(row.address),
          ports:group.space.machine ? [] : (this.shells.get(row.address) ?? []).flatMap(s => this.ports.get(s.pid) ?? [])});
      });
    }
    const {pinned,others} = spaceSections(all);
    const folded = pinned.length > 0 && this.folded.has(otherSection);
    if (pinned.length) top.child(hint("즐겨찾기")).child(this.spaceList(pinned, true, others.length > 0 && !folded));
    if (others.length) {
      if (pinned.length) top.child(button("fold-other-spaces", (folded ? "▸ " : "▾ ") + "나머지 Spaces", (_e,cx) => this.toggle(otherSection,cx)));
      if (!folded) top.child(this.spaceList(others, false));
    }
    return c.child(top).child(party(items,item => this.jump(item)));
  }
}
