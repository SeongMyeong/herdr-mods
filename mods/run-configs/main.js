// Run Configurations, as IntelliJ's Run/Debug: saved configurations with ▶ 실행, 🐞 디버그 and ■ 중지,
// the output of the selected run, and a form that pins a JDK or Node version, Spring profiles and
// environment variables. `runs.py` finds runtimes, suggests configurations and starts one.
//
// A run is a herdr-core terminal labelled herdr.kind=run, herdr.name=<name>, herdr.run.space=<space>,
// herdr.mode=run|debug. Its parent is a terminal of that Space, so the Spaces list shows it there.
// Not herdr.space: Herdr reads that as a Space id and would open a new Space for the run.
// Runs the older run-panel mod started still carry herdr.space=<name>, and are listed too.
//
// The open project comes first: when the focused terminal moves to another folder, runs.py finds
// its project's root, reads the run configurations IntelliJ keeps there and what its build files
// can run, and saved configurations for other folders fold away under "다른 프로젝트".
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { appHome, checking, closeOverlay, exec, hc, home, layout, panes, pickFolder, props, readTextFile, run, spaces, theme, writeTextFile } from "herdr";
import { FIELDS, MANAGERS, RUNTIME, TYPES, canDebug, fromCandidate, fromForm, members, parseConfigs, remove, serialize,
  summary, toForm, typeLabel, typeOf, upsert } from "./model.js";

const LOG_LINES = 400;
const MOD = "run-configs";
// appHome() stays on the host, so a drive letter means Windows, where Python installs as `python`.
const windows = () => /^(?:[A-Za-z]:[\\/]|\\\\)/.test(appHome());
const python = () => (windows() ? "python" : "python3");
const helper = () => appHome() + "/mods/" + MOD + "/runs.py";
const configFile = () => appHome() + "/run-configs.json";
const expand = path => (path === "~" || /^~[\\/]/.test(path) ? home() + path.slice(1) : path);
const quiet = promise => promise.catch(error => ({ code: -1, stdout: "", stderr: String(error?.message ?? error) }));
// Folders compare without a trailing separator, and on Windows without case or separator style.
const folderKey = path => {
  const plain = String(path ?? "").replace(/[\\/]+$/, "");
  return windows() ? plain.replace(/\\/g, "/").toLowerCase() : plain;
};
// A detected candidate that a saved configuration already covers.
const covers = (config, candidate) => typeOf(config) === candidate.type && folderKey(expand(config.cwd ?? "")) === folderKey(candidate.cwd)
  && (config.target ?? "") === (candidate.target ?? "") && (config.mainClass ?? "") === (candidate.mainClass ?? "")
  && (candidate.source !== "IntelliJ" || (config.profiles ?? "") === (candidate.profiles ?? ""));

export default class RunConfigs extends View {
  init(_args, cx) {
    this.configs = [];
    this.raw = null;          // run-configs.json as last read, so a save never overwrites someone else's edit
    this.configError = null;
    this.runs = [];           // this space's runs: { address, name, mode, state }
    this.meta = {};           // address -> labels, read once per run
    this.selected = null;     // the selected run's address
    this.log = "";
    this.error = null;
    this.signature = "";
    this.form = null;         // { type, values, inputs, runtime, packageManager, original, error, armed }
    this.runtimes = null;     // { jdk: [...], node: [...] } once asked for
    this.found = null;        // detected candidates, or { busy } / { error }
    this.detectedFor = null;  // the project folder `found` belongs to
    this.showBuild = false;   // build-file candidates, folded when IntelliJ has its own
    this.showOthers = false;  // saved configurations for other folders
    if (checking()) return;
    cx.spawn(async cx => { await this.refreshAll(); this.watchProject(cx); cx.notify(); });
    cx.timer.every(3000, async cx => {
      if (!this.form) await this.loadConfigs();
      await this.refreshList();
      this.watchProject(cx);
      this.redrawIfChanged(cx);
    });
    cx.timer.every(1500, async cx => { await this.refreshLog(); this.redrawIfChanged(cx); });
  }

  space() { return spaces().find(s => s.active) ?? null; }

  // Where to look for the project: the focused terminal's folder, else where the Space starts
  // terminals (which may be some other repository). runs.py walks up to the project's root.
  folder() {
    const pane = (panes() ?? []).find(p => p.focused && p.cwd);
    return pane?.cwd || this.space()?.folder || "";
  }

  // The terminal a run hangs under, so the Spaces list shows it in this Space: the focused
  // terminal, else the first terminal of the Space's tabs. Null when the Space has none.
  parent() {
    const tabs = new Set((this.space()?.tabs ?? []).map(t => t.id));
    const own = (panes() ?? []).filter(p => p.terminal && (!tabs.size || tabs.has(p.tab)));
    return (own.find(p => p.focused) ?? own[0])?.terminal ?? null;
  }

  // The project's root as runs.py found it, once it has looked.
  project() { return this.found?.root || this.folder(); }

  // Whether a saved configuration belongs to the open project (all do without one).
  inProject(config) {
    if (typeOf(config) === "compound") return members(config, this.configs).some(m => this.inProject(m));
    const folder = folderKey(this.project());
    if (!folder) return true;
    const cwd = folderKey(expand(config.cwd ?? ""));
    return cwd === folder || cwd.startsWith(folder + "/");
  }

  // Reads the project again when the open Space's folder changes.
  watchProject(cx) {
    const folder = this.folder();
    if (!folder || folder === this.detectedFor || this.found?.busy) return;
    this.detect(cx, true);
  }

  redrawIfChanged(cx) {
    const sig = JSON.stringify([this.configs, this.runs, this.selected, this.log, this.error, this.configError]);
    if (sig !== this.signature) { this.signature = sig; cx.notify(); }
  }

  async refreshAll() { await this.loadConfigs(); await this.refreshList(); await this.refreshLog(); }

  async loadConfigs() {
    const text = await readTextFile(configFile()).catch(() => null);
    const { configs, error } = parseConfigs(text);
    this.raw = text; this.configs = configs; this.configError = error;
  }

  async saveConfigs(next) {
    if (this.configError) throw new Error(this.configError);
    const text = serialize(next);
    await writeTextFile(configFile(), text, this.raw);
    this.raw = text; this.configs = next;
  }

  async helper(args, timeout = 15000) {
    const r = await quiet(exec(python(), [helper(), ...args], { timeout }));
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || "").trim() || "runs.py를 실행할 수 없습니다. Python 설치를 확인하세요.");
    return JSON.parse(r.stdout);
  }

  // ---- runs ----

  async refreshList() {
    const r = await quiet(hc(["ls", "--all", "--label", "herdr.kind=run", "--json"]));
    if (r.code !== 0) { this.error = "herdr-core에 연결할 수 없습니다."; return; }
    if (this.error === "herdr-core에 연결할 수 없습니다.") this.error = null;
    const space = this.space()?.name ?? null;
    const runs = [];
    let listed = [];
    try { listed = JSON.parse(r.stdout).terminals ?? []; } catch { /* keep the last list */ return; }
    for (const t of listed) {
      if (!this.meta[t.address]) {
        const g = await quiet(hc(["get", "--json", t.address]));
        let labels = {};
        try { const data = JSON.parse(g.stdout); labels = (data.terminal ?? data).labels ?? {}; } catch { /* no labels */ }
        this.meta[t.address] = { name: labels["herdr.name"] ?? t.address, mode: labels["herdr.mode"] ?? "run", space: labels["herdr.run.space"] ?? labels["herdr.space"] ?? null };
      }
      const m = this.meta[t.address];
      if (space && (m.space === space || (t.where ?? "").startsWith(`${space} /`))) runs.push({ address: t.address, name: m.name, mode: m.mode, state: t.state });
    }
    this.runs = runs;
    if (!runs.some(t => t.address === this.selected)) this.selected = runs.find(t => t.state === "live")?.address ?? runs[0]?.address ?? null;
  }

  liveRun(name) { return this.runs.find(r => r.name === name && r.state === "live") ?? null; }

  async refreshLog() {
    const selected = this.runs.find(r => r.address === this.selected);
    if (!selected) { this.log = ""; return; }
    const config = this.configs.find(c => c.name === selected.name);
    if (config?.log) {
      const base = expand(config.cwd ?? "");
      const file = /^(?:[\\/~]|[A-Za-z]:)/.test(config.log) ? expand(config.log) : base + "/" + config.log;
      const text = await readTextFile(file).catch(() => null);
      this.log = text === null ? `${config.log} 파일을 읽을 수 없습니다.` : text.split("\n").slice(-LOG_LINES).join("\n").trimEnd();
      return;
    }
    const r = await quiet(hc(["read", "--lines", String(LOG_LINES), selected.address]));
    if (r.code === 0) this.log = r.stdout.trimEnd();
  }

  // Starts one configuration, or every member of a compound that is not running yet.
  start(config, mode, cx) {
    return cx.spawn(async cx => {
      this.error = null;
      await this.refreshList();
      const list = members(config, this.configs);
      if (!list.length) this.error = `${config.name}: 실행할 구성이 없습니다.`;
      for (const item of list) {
        if (this.liveRun(item.name)) { if (list.length === 1) this.error = `${item.name}은(는) 이미 실행 중입니다.`; continue; }
        const how = mode === "debug" && canDebug(item) ? "debug" : "run";
        // Under the Space's terminal, but it never types notes there and outlives it.
        const parent = this.parent();
        const r = await quiet(hc(["run", "--bg", "--outlive-parent", ...(parent ? ["--parent", parent, "--no-notify"] : []), "--cwd", expand(item.cwd ?? ""),
          "--label", "herdr.kind=run", "--label", "herdr.name=" + item.name, "--label", "herdr.run.space=" + (this.space()?.name ?? ""),
          "--label", "herdr.mode=" + how, "--", python(), helper(), "exec", configFile(), item.name, how]));
        if (r.code !== 0) this.error = `${item.name}: ${(r.stderr || r.stdout || "시작하지 못했습니다.").trim()}`;
      }
      await this.refreshList();
      this.selected = this.liveRun(list[0]?.name)?.address ?? this.selected;
      await this.refreshLog();
      cx.notify();
    });
  }

  stop(config, cx) {
    return cx.spawn(async cx => {
      for (const item of members(config, this.configs)) {
        const live = this.liveRun(item.name);
        if (live) await quiet(hc(["kill", live.address]));
      }
      await this.refreshList();
      cx.notify();
    });
  }

  stopRun(address, cx) {
    return cx.spawn(async cx => { await quiet(hc(["kill", address])); await this.refreshList(); cx.notify(); });
  }

  removeRun(address, cx) {
    return cx.spawn(async cx => {
      await quiet(hc(["rm", address]));
      if (this.selected === address) this.selected = null;
      await this.refreshList();
      cx.notify();
    });
  }

  select(address, cx) {
    this.selected = address;
    cx.spawn(async cx => { await this.refreshLog(); cx.notify(); });
  }

  // ---- the form ----

  openForm(config, cx, type) {
    const form = toForm(type ? { type } : config);
    form.original = config?.name ?? null;
    form.inputs = {};
    this.buildInputs(form);
    if (!config && !type && this.space()?.folder) form.inputs.cwd?.set_value(this.space().folder);
    this.form = form; this.found = null;
    if (!this.runtimes) this.loadRuntimes(cx);
    cx.notify();
  }

  buildInputs(form) {
    const keep = Object.fromEntries(Object.entries(form.inputs ?? {}).map(([k, state]) => [k, state.value()]));
    form.inputs = { name: InputState.new({ value: keep.name ?? form.values.name ?? "", placeholder: "예: backend" }) };
    for (const [field, , placeholder] of FIELDS[form.type]) {
      const value = keep[field] ?? form.values[field] ?? "";
      form.inputs[field] = field === "env" ? TextareaState.new({ value, placeholder, rows: 3 }) : InputState.new({ value, placeholder });
    }
  }

  setType(type, cx) {
    const f = this.form;
    if (!f || f.type === type) return;
    f.type = type; f.runtime = ""; f.error = null;
    this.buildInputs(f);
    cx.notify();
  }

  loadRuntimes(cx) {
    this.runtimes = { jdk: [], node: [], busy: true };
    cx.spawn(async cx => {
      try { this.runtimes = await this.helper(["runtimes"]); }
      catch (error) { this.runtimes = { jdk: [], node: [], error: error.message }; }
      cx.notify();
    });
  }

  readForm() {
    const f = this.form;
    f.values = { ...f.values, ...Object.fromEntries(Object.entries(f.inputs).map(([k, state]) => [k, state.value()])) };
    return f;
  }

  saveForm(cx) {
    return cx.spawn(async cx => {
      const f = this.form;
      if (!f) return;
      try {
        const config = fromForm(this.readForm(), this.configs, f.original);
        await this.loadConfigs();   // someone, or an agent, may have edited the file meanwhile
        await this.saveConfigs(upsert(this.configs, config, f.original));
        this.form = null;
      } catch (error) { f.error = error?.message ?? String(error); }
      cx.notify();
    });
  }

  deleteForm(cx) {
    const f = this.form;
    if (!f?.original) return;
    if (!f.armed) { f.armed = true; return cx.notify(); }
    return cx.spawn(async cx => {
      try { await this.loadConfigs(); await this.saveConfigs(remove(this.configs, f.original)); this.form = null; }
      catch (error) { f.error = error?.message ?? String(error); }
      cx.notify();
    });
  }

  pickFolder(cx) {
    cx.spawn(async cx => {
      const folder = await pickFolder({ prompt: "작업 폴더 선택" }).catch(() => null);
      if (folder && this.form?.inputs.cwd) { this.form.inputs.cwd.set_value(folder); cx.notify(); }
    });
  }

  // ---- detection ----

  // `auto`: the project changed, so keep an open form and stay quiet about a Space without a folder.
  detect(cx, auto = false) {
    const folder = this.folder();
    if (!auto) this.form = null;
    this.detectedFor = folder;
    this.showBuild = false;
    if (!folder) { this.found = auto ? null : { error: "이 Space에는 프로젝트 폴더가 없습니다." }; return cx.notify(); }
    this.found = { busy: true, root: this.found?.root ?? null };
    cx.notify();
    cx.spawn(async cx => {
      try {
        if (!this.runtimes || this.runtimes.busy) this.runtimes = await this.helper(["runtimes"]).catch(() => ({ jdk: [], node: [] }));
        const answer = await this.helper(["detect", folder]);
        const list = answer.candidates;
        if (this.detectedFor === folder) this.found = { list: Array.isArray(list) ? list : [], folder, root: answer.folder || folder };
      } catch (error) { if (this.detectedFor === folder) this.found = { error: error.message }; }
      cx.notify();
    });
  }

  // Saves a candidate, and with `mode` starts it too: a run needs a saved configuration to read.
  addCandidate(candidate, cx, mode = null) {
    return cx.spawn(async cx => {
      let config = null;
      try {
        await this.loadConfigs();
        config = fromCandidate(candidate, this.configs, this.runtimes ?? {});
        await this.saveConfigs([...this.configs, config]);   // and the list hides it: a saved one covers it
      } catch (error) { this.error = error?.message ?? String(error); config = null; }
      cx.notify();
      if (config && mode) this.start(config, mode, cx);
    });
  }

  // ---- docking ----

  // The path to this mod's block in the layout, when the installer added one to the side panel.
  docked(node = layout()) {
    if (node?.content?.mod === MOD) return [node];
    for (const child of node?.children ?? []) {
      const path = this.docked(child);
      if (path) return [node, ...path];
    }
    return null;
  }

  dock() {
    const path = this.docked();
    if (!path) return;
    path.forEach((node, i) => {
      if (node.hidden) run("layout.show", { id: node.id });
      if (node.type === "stack") run("layout.select", { stack: node.id, child: path[i + 1].id });
    });
    closeOverlay(props().overlay);
  }

  // ---- drawing ----

  render() {
    const t = theme();
    const overlay = props()?.overlay;
    const selected = this.runs.find(r => r.address === this.selected);
    const named = new Set(this.configs.map(c => c.name));
    const others = this.runs.filter(r => !named.has(r.name));
    const mine = [], elsewhere = [];
    this.configs.forEach((c, i) => (this.inProject(c) ? mine : elsewhere).push([c, i]));
    const fresh = Array.isArray(this.found?.list) ? this.found.list.filter(c => !this.configs.some(saved => covers(saved, c))).length : 0;
    return v_flex().size_full().min_h(0).bg(overlay ? t.popover : t.background).text_color(t.foreground).text_size(12.5).children([
      h_flex().h(32).flex_none().px(10).gap(4).items_center().border_b_1().border_color(t.border).children([
        div().font_semibold().child("실행 구성"),
        div().flex_1().min_w(0).truncate().px(6).text_size(11).text_color(t.dim).child(this.space()?.name ?? "Space 없음"),
        overlay && this.docked() ? button(t, "run-dock", "패널에 고정", () => this.dock(), "옆 패널에 계속 열어 둡니다") : null,
        button(t, "run-detect", "다시 찾기", cx => this.detect(cx), "이 Space의 프로젝트에서 IntelliJ 실행 구성과 빌드 파일을 다시 읽습니다"),
        button(t, "run-add", this.form ? "닫기" : "+ 추가", cx => (this.form ? this.closeForm(cx) : this.openForm(null, cx))),
        overlay ? button(t, "run-close", "×", () => closeOverlay(overlay)) : null,
      ].filter(Boolean)),
      this.error || this.configError ? div().px(10).py(5).text_size(11.5).text_color(t.blocked).child(this.error ?? this.configError) : null,
      this.form ? this.drawForm(t) : null,
      this.form ? null : div().id("run-list").flex_none().max_h(300).overflow_y_scrollbar().children(mine.map(([c, i]) => this.drawConfig(t, c, i))),
      this.found && !this.form ? this.drawFound(t) : null,
      !mine.length && !fresh && !this.found?.busy && !this.configError && !this.form
        ? div().px(10).py(8).text_color(t.dim).child("이 프로젝트의 실행 구성이 없습니다. + 추가로 직접 만드세요.")
        : null,
      elsewhere.length && !this.form
        ? div().id("run-elsewhere").px(10).pt(8).pb(2).text_size(11).text_color(t.dim).cursor_pointer().hover(s => s.text_color(t.foreground))
            .tooltip("작업 폴더가 이 Space의 프로젝트 밖에 있는 구성")
            .on_click((_e, cx) => { this.showOthers = !this.showOthers; cx.notify(); })
            .child(`${this.showOthers ? "▾" : "▸"} 다른 프로젝트 ${elsewhere.length}`)
        : null,
      elsewhere.length && this.showOthers && !this.form
        ? v_flex().flex_none().max_h(200).id("run-elsewhere-list").overflow_y_scrollbar().children(elsewhere.map(([c, i]) => this.drawConfig(t, c, i)))
        : null,
      others.length && !this.form ? div().px(10).pt(8).pb(2).text_size(11).text_color(t.dim).child("그 밖의 실행") : null,
      this.form ? null : v_flex().flex_none().children(others.map(r => this.drawOther(t, r))),
      selected && !this.form
        ? v_flex().flex_1().min_h(0).border_t_1().border_color(t.border).children([
            h_flex().h(24).flex_none().px(10).gap(8).items_center().bg(t.hover).children([
              div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim)
                .child(`출력  ·  ${selected.name}  ·  ${selected.mode === "debug" ? "디버그" : "실행"}`),
              div().text_size(11).text_color(t.dim).child(selected.state === "live" ? "실행 중" : "종료됨"),
            ]),
            div().id("run-log").flex_1().min_h(0).overflow_y_scrollbar().px(10).py(6).text_size(11.5).text_color(t.muted).child(this.log || " "),
          ])
        : div().flex_1(),
    ].filter(Boolean));
  }

  closeForm(cx) { this.form = null; cx.notify(); }

  drawConfig(t, config, i) {
    const list = members(config, this.configs);
    const live = list.map(m => this.liveRun(m.name)).filter(Boolean);
    const first = live[0];
    const on = first && first.address === this.selected;
    const compound = typeOf(config) === "compound";
    const state = !live.length ? "" : compound ? `${live.length}/${list.length} 실행 중` : first.mode === "debug" ? "디버그 중" : "실행 중";
    return h_flex().id(`run-cfg-${i}`).px(10).py(5).gap(6).items_center().when(Boolean(on), el => el.bg(t.selected))
      .hover(s => s.bg(t.hover)).when(Boolean(first), el => el.cursor_pointer().on_click((_e, cx) => this.select(first.address, cx)))
      .children([
        div().w(6).h(6).flex_none().rounded(3).bg(live.length ? t.accent : t.dim),
        v_flex().flex_1().min_w(0).children([
          h_flex().gap(6).items_center().children([
            div().min_w(0).truncate().child(config.name),
            div().flex_none().text_size(10).text_color(t.dim).child(typeLabel(config)),
            state ? div().flex_none().text_size(10.5).text_color(t.accent).child(state) : null,
          ].filter(Boolean)),
          div().truncate().text_size(11).text_color(t.dim).child(summary(config, this.runtimes ?? {})),
        ]),
        live.length < list.length || !list.length
          ? button(t, `run-start-${i}`, "▶", cx => this.start(config, "run", cx), "실행") : null,
        !live.length && canDebug(config) ? button(t, `run-debug-${i}`, "🐞", cx => this.start(config, "debug", cx), "디버그 (JVM 5005 포트, Node --inspect)") : null,
        live.length ? button(t, `run-stop-${i}`, "■", cx => this.stop(config, cx), "중지", t.blocked) : null,
        button(t, `run-edit-${i}`, "✎", cx => this.openForm(config, cx), "편집", t.dim),
      ].filter(Boolean));
  }

  drawOther(t, r) {
    return h_flex().id(`run-other-${r.address}`).px(10).py(4).gap(8).items_center().cursor_pointer()
      .when(r.address === this.selected, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => this.select(r.address, cx))
      .children([
        div().w(6).h(6).flex_none().rounded(3).bg(r.state === "live" ? t.accent : t.dim),
        div().flex_1().min_w(0).truncate().child(r.name),
        div().text_size(11).text_color(t.dim).child(r.state === "live" ? "실행 중" : "종료됨"),
        r.state === "live" ? button(t, `run-other-stop-${r.address}`, "■", cx => this.stopRun(r.address, cx), "중지", t.blocked)
          : button(t, `run-other-rm-${r.address}`, "×", cx => this.removeRun(r.address, cx), "목록에서 지우기", t.dim),
      ]);
  }

  drawForm(t) {
    const f = this.form;
    const chip = (id, label, on, action, tip) => div().id(id).flex_none().px(7).py(2).rounded(5).border_1().text_size(11).cursor_pointer()
      .border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.dim).hover(s => s.bg(t.hover))
      .when(Boolean(tip), el => el.tooltip(tip)).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(label);
    const label = text => div().text_size(10.5).text_color(t.dim).child(text);
    const input = state => Input.new(state).h(24).px(6).rounded(5).border_1().border_color(t.border).bg(t.background).text_size(12);
    const rows = [
      div().font_semibold().child(f.original ? `${f.original} 편집` : "새 실행 구성"),
      h_flex().gap(4).flex_wrap().children(TYPES.map(type => chip(`run-type-${type.id}`, type.label, f.type === type.id, cx => this.setType(type.id, cx)))),
      v_flex().gap(3).children([label("이름"), input(f.inputs.name)]),
    ];
    if (f.type === "compound") {
      const choices = this.configs.filter(c => typeOf(c) !== "compound");
      rows.push(label("함께 실행할 구성"));
      rows.push(choices.length
        ? h_flex().gap(4).flex_wrap().children(choices.map((c, i) => chip(`run-member-${i}`, c.name, f.values.members.includes(c.name), cx => {
            f.values.members = f.values.members.includes(c.name) ? f.values.members.filter(m => m !== c.name) : [...f.values.members, c.name];
            cx.notify();
          })))
        : div().text_size(11).text_color(t.dim).child("먼저 묶을 실행 구성을 만드세요."));
    }
    for (const [field, text] of FIELDS[f.type]) {
      if (field === "env") {
        rows.push(v_flex().gap(3).children([label(text), Textarea.new(f.inputs.env).h(62).px(6).py(4).rounded(5).border_1().border_color(t.border).bg(t.background).text_size(12)]));
      } else if (field === "cwd") {
        rows.push(v_flex().gap(3).children([label(text), h_flex().gap(4).items_center().children([
          div().flex_1().min_w(0).child(input(f.inputs.cwd)), button(t, "run-pick-folder", "찾아보기", cx => this.pickFolder(cx)),
        ])]));
      } else rows.push(v_flex().gap(3).children([label(text), input(f.inputs[field])]));
    }
    const kind = RUNTIME[f.type];
    if (kind) {
      const list = this.runtimes?.[kind] ?? [];
      rows.push(label(kind === "jdk" ? "JDK" : "Node 버전"));
      rows.push(h_flex().gap(4).flex_wrap().children([
        chip("run-runtime-default", "기본값", !f.runtime, cx => { f.runtime = ""; cx.notify(); }, "터미널의 PATH에 있는 버전을 씁니다"),
        ...list.map((r, i) => chip(`run-runtime-${i}`, `${r.version} · ${r.source}`, f.runtime === r.path, cx => { f.runtime = r.path; cx.notify(); }, r.path)),
        f.runtime && !list.some(r => r.path === f.runtime) ? chip("run-runtime-custom", f.runtime, true, () => {}, "목록에 없는 경로") : null,
        this.runtimes?.busy ? div().text_size(11).text_color(t.dim).child("찾는 중…") : null,
      ].filter(Boolean)));
      if (this.runtimes?.error) rows.push(div().text_size(11).text_color(t.blocked).child(this.runtimes.error));
    }
    if (f.type === "npm") {
      rows.push(label("패키지 매니저"));
      rows.push(h_flex().gap(4).children([
        chip("run-pm-auto", "자동", !f.packageManager, cx => { f.packageManager = ""; cx.notify(); }, "잠금 파일을 보고 고릅니다"),
        ...MANAGERS.map(m => chip(`run-pm-${m}`, m, f.packageManager === m, cx => { f.packageManager = m; cx.notify(); })),
      ]));
    }
    if (f.error) rows.push(div().text_size(11).text_color(t.blocked).child(f.error));
    rows.push(h_flex().gap(4).pt(2).children([
      button(t, "run-form-save", "저장", cx => this.saveForm(cx)),
      button(t, "run-form-cancel", "취소", cx => this.closeForm(cx), null, t.dim),
      div().flex_1(),
      f.original ? button(t, "run-form-delete", f.armed ? "정말 삭제" : "삭제", cx => this.deleteForm(cx), null, t.blocked) : null,
    ].filter(Boolean)));
    return div().id("run-form").flex_1().min_h(0).overflow_y_scrollbar().border_b_1().border_color(t.border)
      .child(v_flex().px(10).py(8).gap(6).children(rows));
  }

  drawFound(t) {
    const found = this.found;
    const head = h_flex().px(10).pt(6).pb(2).gap(6).items_center().children([
      div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim)
        .child("이 프로젝트에서 찾은 구성" + (found.root ? "  ·  " + found.root.split(/[\\/]/).filter(Boolean).pop() : "")),
      button(t, "run-found-close", "닫기", cx => { this.found = null; cx.notify(); }, null, t.dim),
    ]);
    let body;
    if (found.busy) body = [div().px(10).py(4).text_color(t.dim).child("찾는 중…")];
    else if (found.error) body = [div().px(10).py(4).text_color(t.blocked).child(found.error)];
    else {
      // Indexes stay those of found.list, so a row keeps its id while others are saved.
      const rows = found.list.map((c, i) => [c, i]).filter(([c]) => !this.configs.some(saved => covers(saved, c)));
      const idea = rows.filter(([c]) => c.source === "IntelliJ"), build = rows.filter(([c]) => c.source !== "IntelliJ");
      const open = !idea.length || this.showBuild;
      body = [
        ...idea.map(([c, i]) => this.drawCandidate(t, c, i)),
        idea.length && build.length
          ? div().id("run-found-more").px(10).pt(4).pb(2).text_size(11).text_color(t.dim).cursor_pointer().hover(s => s.text_color(t.foreground))
              .on_click((_e, cx) => { this.showBuild = !this.showBuild; cx.notify(); })
              .child(`${open ? "▾" : "▸"} 빌드 파일에서 찾은 구성 ${build.length}`)
          : null,
        ...(open ? build.map(([c, i]) => this.drawCandidate(t, c, i)) : []),
      ].filter(Boolean);
      if (!rows.length) {
        body = [div().px(10).py(4).text_color(t.dim).child(found.list.length ? "찾은 구성은 모두 저장되어 있습니다."
          : "IntelliJ 실행 구성, package.json 스크립트, Spring Boot·Quarkus 빌드 파일을 찾지 못했습니다.")];
      }
    }
    return v_flex().flex_none().max_h(300).border_t_1().border_b_1().border_color(t.border)
      .children([head, div().id("run-found").min_h(0).overflow_y_scrollbar().pb(4).children(body)]);
  }

  drawCandidate(t, c, i) {
    const detail = [summary(c, {}), c.javaVersion && "Java " + c.javaVersion, c.nodeVersion && "Node " + c.nodeVersion,
      c.profilesAvailable?.length && "프로필 " + c.profilesAvailable.join(", ")].filter(Boolean).join("  ·  ");
    return h_flex().id(`run-found-${i}`).px(10).py(3).gap(6).items_center().hover(s => s.bg(t.hover)).children([
      v_flex().flex_1().min_w(0).children([
        h_flex().gap(6).items_center().children([
          div().min_w(0).truncate().child(c.name),
          div().flex_none().text_size(10).text_color(c.source === "IntelliJ" ? t.accent : t.dim).child(c.source ?? typeLabel(c)),
        ]),
        div().truncate().text_size(11).text_color(t.dim).child(detail),
      ]),
      button(t, `run-found-run-${i}`, "▶", cx => this.addCandidate(c, cx, "run"), "저장하고 실행"),
      button(t, `run-found-add-${i}`, "추가", cx => this.addCandidate(c, cx), "실행 구성에 저장"),
    ]);
  }
}

function button(t, id, label, action, tip, color) {
  return div().id(id).flex_none().px(6).py(2).rounded(4).text_size(12).cursor_pointer().text_color(color ?? t.accent)
    .hover(s => s.bg(t.hover)).when(Boolean(tip), el => el.tooltip(tip))
    .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(label);
}
