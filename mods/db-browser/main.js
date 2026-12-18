// DB Browser: connect to MySQL/MariaDB, PostgreSQL, Oracle and SQLite, browse and edit tables, run SQL.
//
// Each connection opens as a tree: schemas, then tables and views. A table's rows are browsed a page at
// a time and can be edited when it has a primary key (double-click a cell; Enter keeps the edit, Esc
// cancels, NULL sets NULL). Edits wait until 적용 sends them in one transaction. The 콘솔 tab runs any
// SQL (Cmd/Ctrl+Enter) on the connection opened last.
//
// Connections are saved without passwords. A password is asked on connect, kept in this window's
// memory, and saved to the system's password store after it works (engine.js, db.py).
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { theme, props, closeOverlay, shared, setShared, spaces, layout, run, pickFiles, checking } from "herdr";
import { query, loadPassword, savePassword, forgetPassword, ideaSources } from "./engine.js";
import {
  ENGINES, engineOf, schemasSql, tablesSql, columnsSql, browseSql, updateRowSql, deleteSql, insertSql,
  connection, savedFromForm, needsPassword, wrongPassword,
} from "./sql.js";

const MOD = "db-browser";
const STORE = "database.connections";   // shared with the older database mod, so its connections carry over
const PAGE = 200;
const CELL_W = 170;
const SHOWN = 500;            // rows drawn at once; the rest need a page

export default class DbBrowser extends View {
  init(_args, cx) {
    this.saved = loadSaved();     // connections as saved (no passwords)
    this.form = null;             // the connection form: { engine, mode, inputs, editing, error }
    this.passwords = new Map();   // connection id -> password, this window only
    this.sessions = new Map();    // connection id -> { status, error, schemas, tables: Map(schema -> { list, error }) }
    this.openConns = new Set();
    this.openSchemas = new Set(); // "id|schema"
    this.askPw = null;            // connection id waiting for its password
    this.pwState = null;
    this.menuFor = null;          // connection id whose edit/delete row is open
    this.activeId = null;         // the connection the console runs on
    this.tab = "data";            // "data" | "console"
    this.grid = null;             // see openTable
    this.metaCache = new Map();   // table key -> its columns, read once
    this.cellState = null;
    this.sql = TextareaState.new({ value: "SELECT 1;", rows: 6 });
    this.result = null;           // console result: { columns, rows, message } or { error }
    this.notice = null;
    this.failed = false;          // the notice reports an error
    this.handle = cx.focus_handle();
  }

  sources() { return this.saved.map(connection); }
  source(id) { const s = this.saved.find(x => x.id === id); return s ? connection(s) : null; }
  say(text, failed = false) { this.notice = text; this.failed = failed; }

  // ---- the connection form ----

  openForm(cx, saved = null) {
    const engine = saved?.engine ?? "mysql";
    const value = key => String(saved?.[key] ?? "");
    this.form = {
      engine, mode: saved?.mode ?? "service", editing: saved?.id ?? null, error: null,
      inputs: {
        name: InputState.new({ value: value("name") }),
        host: InputState.new({ value: saved ? value("host") : "localhost" }),
        port: InputState.new({ value: saved ? value("port") : engineOf(engine).port }),
        database: InputState.new({ value: value("database") }),
        user: InputState.new({ value: value("user") }),
        file: InputState.new({ value: value("file"), placeholder: "예: ~/data/app.db" }),
      },
    };
    this.menuFor = null;
    cx.notify();
  }

  setEngine(engine, cx) {
    const f = this.form;
    if (!f || f.engine === engine) return;
    // Follow the engine's usual port unless the person already typed another.
    if (ENGINES.some(e => e.port === f.inputs.port.value().trim()) || !f.inputs.port.value().trim()) f.inputs.port.set_value(engineOf(engine).port);
    f.engine = engine; f.error = null;
    cx.notify();
  }

  saveForm(cx) {
    const f = this.form;
    if (!f) return;
    try {
      const values = Object.fromEntries(Object.entries(f.inputs).map(([k, state]) => [k, state.value()]));
      const next = savedFromForm(f.engine, f.mode, values, f.editing ?? `manual-${Date.now()}`);
      this.saved = f.editing ? this.saved.map(s => (s.id === f.editing ? next : s)) : [...this.saved, next];
      storeSaved(this.saved);
      if (f.editing) this.forgetSession(f.editing);
      this.form = null;
    } catch (error) { f.error = error.message; }
    cx.notify();
  }

  pickFile(cx) {
    cx.spawn(async cx => {
      const files = await pickFiles({ prompt: "SQLite 파일 선택" }).catch(() => null);
      if (files?.[0] && this.form) { this.form.inputs.file.set_value(files[0]); cx.notify(); }
    });
  }

  forgetSession(id) {
    this.sessions.delete(id); this.passwords.delete(id); this.openConns.delete(id);
    for (const k of [...this.openSchemas]) if (k.startsWith(`${id}|`)) this.openSchemas.delete(k);
    for (const k of [...this.metaCache.keys()]) if (k.startsWith(`${id}|`)) this.metaCache.delete(k);
    if (this.grid?.conn.id === id) this.grid = null;
    if (this.activeId === id) this.activeId = null;
  }

  removeSaved(id, cx) {
    forgetPassword(id);
    this.saved = this.saved.filter(s => s.id !== id);
    storeSaved(this.saved);
    this.forgetSession(id);
    this.menuFor = null;
    cx.notify();
  }

  // Adds the data sources of the IntelliJ project in the active Space's folder.
  importIdea(cx) {
    const folder = spaces().find(s => s.active)?.folder;
    if (!folder) { this.say("이 Space에는 프로젝트 폴더가 없습니다.", true); return cx.notify(); }
    cx.spawn(async cx => {
      const found = await ideaSources(folder);
      if (found.error || !found.root) this.say(found.error ?? "이 프로젝트에서 IntelliJ 데이터 소스(.idea/dataSources.xml)를 찾지 못했습니다.", true);
      else {
        const fresh = found.sources.filter(s => !this.saved.some(x => x.id === s.id));
        this.saved = [...this.saved, ...fresh];
        storeSaved(this.saved);
        const skipped = found.skipped?.length ? ` · 지원하지 않는 종류 ${found.skipped.length}개 제외` : "";
        this.say(fresh.length ? `IntelliJ 연결 ${fresh.length}개를 가져왔습니다${skipped}` : `새로 가져올 연결이 없습니다${skipped}`);
      }
      cx.notify();
    });
  }

  // ---- connections ----

  // A connection row: connected, it folds or unfolds its tree. Otherwise it connects, asking for the password first.
  toggleConn(src, cx) {
    return cx.spawn(async cx => {
      this.menuFor = null;
      const connected = this.sessions.get(src.id)?.status === "ok";
      if (connected && this.openConns.has(src.id)) { this.openConns.delete(src.id); return cx.notify(); }
      this.openConns.add(src.id);
      if (!connected) {
        if (needsPassword(src) && !this.passwords.has(src.id)) {
          const saved = await loadPassword(src.id);
          if (saved === null) return this.askFor(src, cx);
          this.passwords.set(src.id, saved);
        }
        await this.connect(src, cx);
      }
      cx.notify();
    });
  }

  askFor(src, cx) {
    this.askPw = src.id;
    this.pwState = InputState.new({ placeholder: `${src.user ?? src.name} 비밀번호` });
    this.pwState.set_masked(true);
    this.pwState.on("submit", (_e, cx) => this.submitPassword(cx));
    this.pwState.focus();
    cx.notify();
  }

  submitPassword(cx) {
    const src = this.source(this.askPw);
    // Enter reaches here twice (the input's submit and the key handler): the second call finds nothing to do.
    if (!src || !this.pwState) return;
    this.passwords.set(src.id, this.pwState.value());
    this.askPw = null; this.pwState = null;
    this.connect(src, cx);
  }

  // Reads the schemas: the test of the connection. A wrong password is forgotten so it is asked again.
  connect(src, cx) {
    return cx.spawn(async cx => {
      this.say(`${src.name}에 연결하는 중…`);
      this.sessions.set(src.id, { status: "connecting", schemas: [], tables: new Map() });
      this.activeId = src.id;
      cx.notify();
      const r = await query(src, this.passwords.get(src.id), schemasSql(src.engine));
      if (r.error) {
        this.passwords.delete(src.id);
        if (wrongPassword(r.error)) await forgetPassword(src.id);
        this.sessions.set(src.id, { status: "error", error: r.error, schemas: [], tables: new Map() });
        this.say(`${src.name}: ${r.error.split("\n")[0]}`, true);
      } else {
        this.sessions.set(src.id, { status: "ok", schemas: r.rows.map(x => x[0]), tables: new Map() });
        this.say(`${src.name}에 연결했습니다`);
        if (needsPassword(src)) await savePassword(src.id, this.passwords.get(src.id) ?? "");
      }
      cx.notify();
    });
  }

  disconnect(src, cx) { this.forgetSession(src.id); cx.notify(); }

  async loadTables(src, schema) {
    const s = this.sessions.get(src.id);
    if (!s || s.tables.has(schema)) return;
    const r = await query(src, this.passwords.get(src.id), tablesSql(src.engine, schema));
    s.tables.set(schema, r.error ? { list: [], error: r.error } : { list: r.rows.map(x => ({ name: x[0], type: x[1] })) });
  }

  toggleSchema(src, schema, cx) {
    return cx.spawn(async cx => {
      const key = `${src.id}|${schema}`;
      if (this.openSchemas.has(key)) { this.openSchemas.delete(key); return cx.notify(); }
      this.openSchemas.add(key);
      cx.notify();
      await this.loadTables(src, schema);
      cx.notify();
    });
  }

  // ---- table browsing and editing ----

  // grid: the table on screen. `rows` are { vals, where, draft?, deleted? }; `where` is the primary key's [column, value]
  // pairs as read. `draft` holds edits not saved yet, `pending` is a new row being typed in (undefined = not given).
  openTable(src, schema, table, cx) {
    return cx.spawn(async cx => {
      this.activeId = src.id;
      this.tab = "data";
      const g = this.grid = { conn: src, schema, table, cols: [], pk: [], rows: [], offset: 0, error: null, busy: true, pending: null, editing: null, armed: null };
      cx.notify();
      const key = `${src.id}|${schema}|${table}`;
      if (!this.metaCache.has(key)) {
        const meta = await query(src, this.passwords.get(src.id), columnsSql(src.engine, schema, table));
        if (this.grid !== g) return;
        if (meta.error) { g.error = meta.error; g.busy = false; return cx.notify(); }
        this.metaCache.set(key, meta.rows.map(r => ({ name: r[0], type: r[1], pk: String(r[2]) === "1" })));
      }
      g.cols = this.metaCache.get(key);
      g.pk = g.cols.filter(c => c.pk).map(c => c.name);
      await this.browse(g, 0, cx);
    });
  }

  browse(g, offset, cx) {
    return cx.spawn(async cx => {
      g.busy = true; g.armed = null; g.editing = null; cx.notify();
      const r = await query(g.conn, this.passwords.get(g.conn.id), browseSql(g.conn.engine, g.schema, g.table, offset, PAGE));
      if (this.grid !== g) return;
      g.busy = false;
      g.offset = offset;
      if (r.error) { g.error = r.error; g.rows = []; }
      else {
        g.error = null;
        // The columns come in table order; a result the engine names differently keeps the table's.
        g.rows = r.rows.map(vals => {
          const byName = g.cols.map(c => { const i = r.columns.indexOf(c.name); return i >= 0 ? vals[i] : null; });
          return { vals: byName, where: g.pk.map(n => [n, byName[g.cols.findIndex(c => c.name === n)]]) };
        });
      }
      cx.notify();
    });
  }

  editable(g) { return Boolean(g) && g.pk.length > 0; }

  startEdit(g, r, c, cx) {
    if (r !== -1 && !this.editable(g)) return;
    const row = r === -1 ? null : g.rows[r];
    const cur = r === -1 ? g.pending.vals[c] : row.draft && c in row.draft ? row.draft[c] : row.vals[c];
    this.cellState = InputState.new({ value: cur === null || cur === undefined ? "" : String(cur) });
    this.cellState.on("submit", (_e, cx) => this.commitEdit(cx));
    g.editing = { r, c };
    g.armed = null;
    this.cellState.focus();
    cx.notify();
  }

  cancelEdit(cx) {
    if (!this.grid?.editing) return;
    this.grid.editing = null; this.cellState = null; cx.notify();
  }

  // A cell edit is kept on the row as a draft until 적용 saves it.
  commitEdit(cx) {
    const g = this.grid;
    if (!g?.editing || !this.cellState) return;
    const { r, c } = g.editing;
    const raw = this.cellState.value();
    const value = raw === "NULL" ? null : raw;
    this.cellState = null; g.editing = null;
    if (r === -1) { g.pending.vals[c] = raw === "" ? undefined : value; return cx.notify(); }
    const row = g.rows[r];
    const draft = { ...(row.draft ?? {}) };
    if ((row.vals[c] ?? null) === value) delete draft[c]; else draft[c] = value;
    row.draft = Object.keys(draft).length ? draft : null;
    this.say("수정했습니다. 적용을 누르면 저장하고, 되돌리기를 누르면 버립니다.");
    cx.notify();
  }

  startNewRow(cx) {
    const g = this.grid;
    if (!this.editable(g) || g.pending) return;
    g.pending = { vals: g.cols.map(() => undefined) };
    g.armed = null;
    cx.notify();
  }

  // Delete takes two clicks on the row: the first arms it, the second marks it for 적용.
  deleteRow(r, cx) {
    const g = this.grid;
    if (!this.editable(g)) return;
    if (g.armed !== r) { g.armed = r; return cx.notify(); }
    g.rows[r].deleted = true; g.armed = null;
    this.say("삭제할 행으로 표시했습니다. 적용을 누르면 삭제합니다.");
    cx.notify();
  }

  // 적용: every draft edit, delete and the new row go to the database in one transaction.
  submitChanges(cx) {
    return cx.spawn(async cx => {
      const g = this.grid;
      if (!g || !changeCount(g)) return;
      const eng = g.conn.engine;
      const stmts = [];
      try {
        for (const row of g.rows) {
          if (row.deleted) stmts.push(deleteSql(eng, g.schema, g.table, row.where));
          else if (row.draft) stmts.push(updateRowSql(eng, g.schema, g.table, row.where, Object.entries(row.draft).map(([c, v]) => [g.cols[Number(c)].name, v])));
        }
        if (g.pending && g.pending.vals.some(v => v !== undefined)) stmts.push(insertSql(eng, g.schema, g.table, g.cols.map((c, i) => [c.name, g.pending.vals[i]])));
      } catch (error) { this.say(error.message, true); return cx.notify(); }
      g.busy = true; cx.notify();
      const res = await query(g.conn, this.passwords.get(g.conn.id), stmts, 120000);
      if (this.grid !== g) return;
      g.busy = false;
      if (res.error) { this.say(`저장하지 못했습니다: ${res.error}`, true); return cx.notify(); }
      this.say(`변경 ${stmts.length}건을 저장했습니다`);
      g.pending = null;
      await this.browse(g, g.offset, cx);
    });
  }

  discardChanges(cx) {
    const g = this.grid;
    if (!g) return;
    for (const row of g.rows) { row.draft = null; row.deleted = false; }
    g.pending = null; g.editing = null; g.armed = null;
    this.say("변경을 되돌렸습니다");
    cx.notify();
  }

  // ---- console ----

  runSql(cx) {
    return cx.spawn(async cx => {
      const src = this.source(this.activeId);
      const text = this.sql.value().trim();
      if (!text) return;
      if (!src || this.sessions.get(src.id)?.status !== "ok") { this.say("먼저 왼쪽 목록에서 연결을 여세요", true); return cx.notify(); }
      this.result = { busy: true };
      cx.notify();
      const r = await query(src, this.passwords.get(src.id), text, 120000);
      this.result = r.error ? { error: r.error } : {
        columns: r.columns, rows: r.rows,
        message: r.columns.length ? `${r.rows.length}행${r.truncated ? " (앞부분만 표시)" : ""}` : "완료",
      };
      cx.notify();
    });
  }

  key(e, cx) {
    if (e.key === "enter" && this.askPw && this.pwState) return this.submitPassword(cx);
    if (e.key === "enter" && (e.modifiers?.platform || e.modifiers?.control) && this.tab === "console") return this.runSql(cx);
    if (e.key === "escape") {
      if (this.grid?.editing) return this.cancelEdit(cx);
      const p = props();
      if (p?.overlay) closeOverlay(p.overlay);
      cx.stop_propagation();
    }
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
    const tabButton = (id, label, which) => h_flex().id(id).h(30).px(12).items_center()
      .border_b_2().border_color(this.tab === which ? t.accent : t.popover)
      .text_color(this.tab === which ? t.foreground : t.dim).cursor_pointer()
      .on_click((_e, cx) => { this.tab = which; cx.notify(); }).child(label);

    return v_flex().id("db-browser").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().bg(t.popover).text_color(t.foreground).text_size(12.5).min_h(0)
      .children([
        h_flex().h(40).flex_none().px(12).gap(10).items_center().border_b_1().border_color(t.border).children([
          div().text_size(14).font_semibold().child("DB 브라우저"),
          div().flex_1().min_w(0).truncate().text_size(11).text_color(this.failed ? t.blocked : t.dim).child(this.notice ?? ""),
          overlay && this.docked() ? btn(t, "db-dock", "패널에 고정", () => this.dock(), true) : null,
          overlay ? btn(t, "db-close", "×", () => closeOverlay(overlay), true) : null,
        ].filter(Boolean)),
        h_flex().flex_1().min_h(0).children([
          // The tree: connections, their schemas, their tables.
          v_flex().w(220).flex_none().h_full().min_h(0).border_r_1().border_color(t.border).children([
            div().px(12).py(6).text_size(11).text_color(t.dim).child("연결"),
            div().id("db-tree").flex_1().min_h(0).overflow_y_scrollbar().py(2).children([
              this.form ? this.drawForm(t) : h_flex().px(10).py(4).gap(6).children([
                btn(t, "db-new", "+ 새 연결", cx => this.openForm(cx), true),
                btn(t, "db-import", "IntelliJ에서 가져오기", cx => this.importIdea(cx), true),
              ]),
              ...this.drawTree(t),
            ]),
          ]),
          // The table or the console.
          v_flex().flex_1().min_w(0).h_full().min_h(0).children([
            h_flex().h(30).flex_none().px(4).gap(4).border_b_1().border_color(t.border).children([
              tabButton("db-tab-data", "데이터", "data"),
              tabButton("db-tab-console", "콘솔", "console"),
            ]),
            this.tab === "data" ? this.drawData(t) : this.drawConsole(t),
          ]),
        ]),
      ]);
  }

  drawForm(t) {
    const f = this.form;
    const field = (label, key) => v_flex().gap(3).children([
      div().text_size(10.5).text_color(t.dim).child(label),
      Input.new(f.inputs[key]).h(24).px(6).rounded(5).border_1().border_color(t.input).bg(t.background).text_size(12),
    ]);
    const chip = (id, label, on, action) => h_flex().id(id).h(22).px(8).items_center().rounded(5).border_1()
      .border_color(on ? t.accent : t.input).text_size(11).cursor_pointer().text_color(on ? t.foreground : t.dim)
      .on_click((_e, cx) => action(cx)).child(label);
    const oracle = f.engine === "oracle", sqlite = f.engine === "sqlite";
    return v_flex().px(10).py(8).gap(6).border_b_1().border_color(t.border).children([
      div().font_semibold().child(f.editing ? "연결 편집" : "새 연결"),
      h_flex().gap(4).flex_wrap().children(ENGINES.map(e => chip(`db-new-${e.id}`, e.label, f.engine === e.id, cx => this.setEngine(e.id, cx)))),
      field("이름 (선택)", "name"),
      ...(sqlite ? [
        field("데이터베이스 파일", "file"),
        h_flex().children([btn(t, "db-pick-file", "찾아보기", cx => this.pickFile(cx), true)]),
      ] : [
        field("호스트", "host"),
        field("포트", "port"),
        oracle ? h_flex().gap(6).children([
          chip("db-new-service", "서비스 이름", f.mode !== "sid", cx => { f.mode = "service"; cx.notify(); }),
          chip("db-new-sid", "SID", f.mode === "sid", cx => { f.mode = "sid"; cx.notify(); }),
        ]) : null,
        field(oracle ? (f.mode === "sid" ? "SID (예: XE)" : "서비스 이름 (예: XEPDB1)") : f.engine === "postgres" ? "데이터베이스 (기본값 postgres)" : "데이터베이스 (선택)", "database"),
        field("사용자", "user"),
        div().text_size(10.5).text_color(t.dim).child("비밀번호는 연결할 때 묻고, 연결에 성공하면 시스템 암호 저장소에 보관합니다."),
      ]),
      f.error ? div().text_size(11).text_color(t.blocked).child(f.error) : null,
      h_flex().gap(6).justify_end().children([
        btn(t, "db-form-cancel", "취소", cx => { this.form = null; cx.notify(); }, true),
        btn(t, "db-form-save", "저장", cx => this.saveForm(cx), true),
      ]),
    ].filter(Boolean));
  }

  drawTree(t) {
    const sources = this.sources();
    if (!sources.length) return this.form ? [] : [div().px(12).py(8).text_color(t.dim).child("연결이 없습니다. + 새 연결을 누르세요.")];
    return sources.flatMap((src, i) => {
      const s = this.sessions.get(src.id);
      const open = this.openConns.has(src.id);
      const rows = [
        h_flex().id(`db-conn-${i}`).h(26).px(8).gap(6).items_center().hover(x => x.bg(t.hover)).cursor_pointer()
          .on_click((_e, cx) => this.toggleConn(src, cx))
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menuFor = src.id; this.askPw = null; this.pwState = null; cx.notify(); })
          .children([
            div().w(12).text_color(t.dim).child(open ? "▾" : "▸"),
            div().flex_1().min_w(0).truncate().child(src.name),
            div().text_size(10.5).text_color(t.muted).child(engineOf(src.engine)?.short ?? src.engine),
            div().w(8).text_color(s?.status === "ok" ? t.accent : s?.status === "error" ? t.blocked : t.dim)
              .child(s?.status === "connecting" ? "…" : "●"),
            div().id(`db-menu-${i}`).px(3).text_color(t.dim).hover(x => x.text_color(t.foreground))
              .on_click((_e, cx) => { cx.stop_propagation(); this.menuFor = this.menuFor === src.id ? null : src.id; cx.notify(); }).child("⋯"),
          ]),
      ];
      if (this.menuFor === src.id) {
        rows.push(h_flex().px(24).py(4).gap(6).flex_wrap().children([
          btn(t, `db-menu-edit-${i}`, "편집", cx => this.openForm(cx, this.saved.find(x => x.id === src.id)), true),
          s?.status === "ok" ? btn(t, `db-menu-close-${i}`, "연결 끊기", cx => { this.menuFor = null; this.disconnect(src, cx); }, true) : null,
          btn(t, `db-menu-del-${i}`, "삭제", cx => this.removeSaved(src.id, cx), true),
          btn(t, `db-menu-cancel-${i}`, "닫기", cx => { this.menuFor = null; cx.notify(); }, true),
        ].filter(Boolean)));
      }
      if (this.askPw === src.id && this.pwState) {
        rows.push(h_flex().px(24).py(4).gap(6).children([
          Input.new(this.pwState).h(26).flex_1().px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(12),
          btn(t, "db-pw-connect", "연결", cx => this.submitPassword(cx), true),
        ]));
        rows.push(div().px(24).pb(4).text_size(10.5).text_color(t.dim).child("Enter로 연결합니다."));
      }
      if (s?.status === "error") rows.push(div().px(24).py(2).text_size(11).text_color(t.blocked).child(s.error));
      if (open && s?.status === "ok") {
        for (const schema of s.schemas) {
          const sOpen = this.openSchemas.has(`${src.id}|${schema}`);
          rows.push(h_flex().id(`db-schema-${i}-${schema}`).h(24).pl(22).pr(8).gap(6).items_center().hover(x => x.bg(t.hover)).cursor_pointer()
            .on_click((_e, cx) => this.toggleSchema(src, schema, cx))
            .children([div().w(12).text_color(t.dim).child(sOpen ? "▾" : "▸"), div().flex_1().min_w(0).truncate().child(schema)]));
          if (!sOpen) continue;
          const tables = s.tables.get(schema);
          if (!tables) { rows.push(div().pl(40).h(22).text_color(t.dim).child("…")); continue; }
          if (tables.error) rows.push(div().pl(40).py(2).text_size(11).text_color(t.blocked).child(tables.error));
          for (const tb of tables.list) {
            const on = this.grid && this.grid.conn.id === src.id && this.grid.schema === schema && this.grid.table === tb.name;
            rows.push(h_flex().id(`db-table-${i}-${schema}-${tb.name}`).h(24).pl(40).pr(8).gap(6).items_center()
              .when(Boolean(on), el => el.bg(t.selected)).hover(x => x.bg(t.hover)).cursor_pointer()
              .on_click((_e, cx) => this.openTable(src, schema, tb.name, cx))
              .children([
                div().text_size(10.5).text_color(t.dim).child(/VIEW/i.test(tb.type ?? "") ? "◫" : "▦"),
                div().flex_1().min_w(0).truncate().child(tb.name),
              ]));
          }
          if (!tables.list.length && !tables.error) rows.push(div().pl(40).h(22).text_color(t.dim).child("테이블 없음"));
        }
      }
      return rows;
    });
  }

  // The table browser: a page of rows, an editable grid when the table has a key.
  drawData(t) {
    const g = this.grid;
    if (!g) return v_flex().flex_1().items_center().justify_center().text_color(t.dim).child("왼쪽에서 연결을 열고 테이블을 고르세요.");
    const editable = this.editable(g);
    const n = changeCount(g);
    const header = h_flex().h(30).flex_none().px(10).gap(8).items_center().border_b_1().border_color(t.border).children([
      div().flex_1().min_w(0).truncate().font_semibold().child(`${g.schema}.${g.table}`),
      div().text_size(11).text_color(t.dim).child(editable || g.busy ? "" : "읽기 전용: 기본 키 없음"),
      btn(t, "db-prev", "◀", cx => this.browse(g, Math.max(0, g.offset - PAGE), cx), g.offset > 0 && !g.busy),
      div().text_size(11).text_color(t.dim).child(`${g.rows.length ? g.offset + 1 : 0}–${g.offset + g.rows.length}`),
      btn(t, "db-next", "▶", cx => this.browse(g, g.offset + PAGE, cx), g.rows.length === PAGE && !g.busy),
      btn(t, "db-refresh", "새로고침", cx => this.browse(g, g.offset, cx), !g.busy),
      btn(t, "db-add", "+ 행", cx => this.startNewRow(cx), editable && !g.pending && !g.busy),
      btn(t, "db-discard", "되돌리기", cx => this.discardChanges(cx), n > 0 && !g.busy),
      btn(t, "db-submit", `적용${n ? ` (${n})` : ""}`, cx => this.submitChanges(cx), n > 0 && !g.busy),
    ]);
    if (g.error) return v_flex().size_full().children([header, div().p(12).text_color(t.blocked).child(g.error)]);
    return v_flex().flex_1().min_h(0).size_full().children([
      header,
      this.drawGrid(t, g.cols.map(c => c.name), g.rows.map((row, r) => ({ row, r })).filter(({ row }) => !row.deleted).slice(0, SHOWN).map(({ row, r }) => ({
        cells: row.vals.map((v, i) => (row.draft && i in row.draft ? row.draft[i] : v)),
        dirty: row.draft ? Object.keys(row.draft).map(Number) : [],
        armed: g.armed === r,
        onDelete: cx => this.deleteRow(r, cx),
        edit: (c, cx) => this.startEdit(g, r, c, cx),
        editingCol: g.editing && g.editing.r === r ? g.editing.c : null,
        id: `db-row-${r}`,
      })), editable),
      g.pending ? this.drawPending(t, g) : null,
    ].filter(Boolean));
  }

  drawPending(t, g) {
    return h_flex().h(34).flex_none().px(10).gap(8).items_center().border_t_1().border_color(t.border).bg(t.hover).children([
      div().flex_1().min_w(0).overflow_x_scrollbar().child(h_flex().children(g.cols.map((c, i) => this.cell(t, `db-pending-${i}`, g.pending.vals[i], {
        editing: g.editing && g.editing.r === -1 && g.editing.c === i,
        editable: true,
        blank: "기본값",
        onDouble: cx => this.startEdit(g, -1, i, cx),
      })))),
      btn(t, "db-pending-discard", "새 행 취소", cx => { g.pending = null; g.editing = null; cx.notify(); }, true),
    ]);
  }

  // Columns as a scrolling table. `rows`: { cells, edit(c, cx), editingCol, onDelete, armed, id }.
  drawGrid(t, names, rows, editable) {
    const widthAll = CELL_W * names.length + (editable ? 56 : 0);
    const head = h_flex().h(26).flex_none().items_center().bg(t.raised).border_b_1().border_color(t.border).w(widthAll).children([
      ...names.map(n => div().w(CELL_W).flex_none().px(6).truncate().text_size(11).text_color(t.muted).font_semibold().child(n)),
      editable ? div().w(56).flex_none() : null,
    ].filter(Boolean));
    const body = rows.map(row => h_flex().id(row.id).h(24).flex_none().items_center().w(widthAll)
      .border_b_1().border_color(t.border).hover(x => x.bg(t.hover))
      .children([
        ...row.cells.map((v, c) => this.cell(t, `${row.id}-${c}`, v, {
          editing: row.editingCol === c,
          dirty: (row.dirty ?? []).includes(c),
          editable,
          onDouble: cx => row.edit(c, cx),
        })),
        editable
          ? h_flex().w(56).flex_none().justify_center().children([
              div().id(`${row.id}-del`).px(4).text_size(11).text_color(row.armed ? t.blocked : t.dim)
                .cursor_pointer().on_click((_e, cx) => row.onDelete(cx))
                .child(row.armed ? "삭제?" : "×"),
            ])
          : null,
      ].filter(Boolean)));
    return v_flex().id("db-grid").flex_1().min_h(0).overflow_y_scrollbar().overflow_x_scrollbar().children([head, ...body]);
  }

  cell(t, id, value, opts) {
    if (opts.editing && this.cellState) {
      return div().w(CELL_W).h(22).flex_none().px(2).child(
        Input.new(this.cellState).h(22).px(6).rounded(4).border_1().border_color(t.accent).bg(t.background).text_size(12)
      );
    }
    const blank = value === undefined && opts.blank;
    return div().id(id).w(CELL_W).h(24).flex_none().px(6).items_center().truncate()
      .text_color(opts.dirty ? t.accent : blank || value === null || value === undefined ? t.dim : t.foreground)
      .when(Boolean(opts.editable), el => el.cursor_pointer().on_mouse_down("left", (e, cx) => { if (e.click_count === 2) opts.onDouble(cx); }))
      .child(blank ? opts.blank : value === null || value === undefined ? "NULL" : String(value));
  }

  // The console: SQL to run, then the result or the error.
  drawConsole(t) {
    const src = this.source(this.activeId);
    const r = this.result;
    return v_flex().flex_1().min_h(0).p(10).gap(8).children([
      h_flex().h(26).flex_none().gap(8).items_center().children([
        div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim)
          .child(src ? `${src.name}${src.db ? " · " + src.db : ""}에서 실행` : "열린 연결이 없습니다. 왼쪽 목록에서 연결하세요."),
        btn(t, "db-run", "실행  ⌘/Ctrl+↵", cx => this.runSql(cx), Boolean(src) && !r?.busy),
      ]),
      Textarea.new(this.sql).h(150).flex_none().px(8).py(6).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5),
      r?.error ? div().text_size(12).text_color(t.blocked).child(r.error) : null,
      r?.busy ? div().text_color(t.dim).child("실행 중…") : null,
      r?.columns ? div().text_size(11).text_color(t.dim).child(r.message) : null,
      r?.columns?.length
        ? this.drawGrid(t, r.columns, r.rows.slice(0, SHOWN).map((vals, i) => ({ cells: vals, id: `db-res-${i}`, edit: () => {}, armed: false, onDelete: () => {} })), false)
        : null,
    ].filter(Boolean));
  }
}

// A small bordered button. A disabled one stays in place, dimmed.
function btn(t, id, label, action, enabled) {
  return h_flex().id(id).h(24).flex_none().px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.raised).text_size(12)
    .text_color(enabled ? t.foreground : t.dim)
    .when(Boolean(enabled), el => el.cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
    .child(label);
}

function loadSaved() {
  const list = checking() ? [] : shared(STORE);
  return Array.isArray(list) ? list.filter(s => s && typeof s.id === "string" && engineOf(s.engine)) : [];
}
function storeSaved(list) { setShared(STORE, list); }

// How many changes 적용 would save: edited rows, deleted rows and a filled-in new row.
function changeCount(g) {
  if (!g) return 0;
  return g.rows.filter(r => r.deleted || r.draft).length + (g.pending && g.pending.vals.some(v => v !== undefined) ? 1 : 0);
}
