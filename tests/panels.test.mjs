// Run Configurations and DB Browser: their pure parts, then both views on the stand-in host.
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
import { state } from "./herdr-host.mjs";
import * as R from "../mods/run-configs/model.js";
import * as S from "../mods/db-browser/sql.js";

const host = new URL("./herdr-host.mjs", import.meta.url).href;
const loader = 'export function resolve(id,ctx,next){ if (["gpui-base","gpui-kit","herdr"].includes(id)) return {url:' + JSON.stringify(host) + ',shortCircuit:true}; return next(id,ctx); }';
register("data:text/javascript," + encodeURIComponent(loader));
const { default: RunConfigs } = await import("../mods/run-configs/main.js");
const { default: DbBrowser } = await import("../mods/db-browser/main.js");

const jobs = [];
const cx = { timer: { every() {}, after() {} }, notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }),
  spawn(fn) { const job = Promise.resolve(fn(cx)); jobs.push(job); return job; } };
async function flush() { while (jobs.length) await Promise.all(jobs.splice(0)); }
function elements(el) { return typeof el === "object" && el ? [el, ...(el.items ?? []).flatMap(elements)] : []; }
function texts(el) { return typeof el === "string" ? [el] : typeof el === "object" && el ? (el.items ?? []).flatMap(texts) : []; }
const part = (screen, id) => elements(screen.render()).find(el => el.identifier === id);
const shows = (screen, text) => texts(screen.render()).some(s => s.includes(text));
async function click(screen, id) {
  const el = part(screen, id);
  assert.ok(el?.click, "button " + id);
  el.click({}, cx);
  await flush();
}
function reset(extra = {}) {
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, { spaces: [{ id: "s1", name: "Shop", active: true, folder: "/work/shop" }], agents: [], terminals: [], panes: [],
    props: {}, shared: {}, calls: [], files: {}, data: { nodes: [], detail: [] } }, extra);
}

// ---- Run Configurations: model ----

test("older run-configs.json entries stay shell configurations and bad files are reported, not overwritten", () => {
  const legacy = [{ name: "frontend-dev", cwd: "/w/web", command: "pnpm run dev", debug: "NODE_OPTIONS=--inspect pnpm run dev" }, { cwd: "nameless" }, 7];
  const { configs, error } = R.parseConfigs(JSON.stringify(legacy));
  assert.equal(error, null);
  assert.deepEqual(configs.map(c => [c.name, R.typeOf(c), R.canDebug(c)]), [["frontend-dev", "shell", true]]);
  assert.equal(R.canDebug({ name: "x", command: "a" }), false);
  assert.equal(R.summary(configs[0]), "pnpm run dev");
  assert.deepEqual(R.parseConfigs(null), { configs: [], error: null });
  assert.ok(R.parseConfigs("{").error);
  assert.ok(R.parseConfigs('{"a":1}').error);
});

test("the form builds a typed configuration, validates it and round-trips an edit", () => {
  const existing = [{ name: "web", cwd: "/w", command: "x" }];
  const form = R.toForm({ type: "gradle" });
  Object.assign(form.values, { name: " api ", cwd: "~/api", target: "bootRun", profiles: "local,dev", env: "# note\nPORT = 8080\nURL=http://a?b=c\n" });
  form.runtime = "/jdk/21";
  const config = R.fromForm(form, existing, null);
  assert.deepEqual(config, { name: "api", type: "gradle", cwd: "~/api", target: "bootRun", profiles: "local,dev",
    env: { PORT: "8080", URL: "http://a?b=c" }, jdk: "/jdk/21" });
  assert.equal(R.summary(config, { jdk: [{ version: "21.0.5", path: "/jdk/21" }] }), "gradle bootRun  ·  [local,dev]  ·  JDK 21.0.5");
  const again = R.toForm(config);
  assert.equal(again.values.env, "PORT=8080\nURL=http://a?b=c");
  assert.deepEqual(R.fromForm(again, [...existing, config], "api"), config);

  const fails = (change, pattern) => assert.throws(() => R.fromForm({ ...form, values: { ...form.values, ...change } }, existing, null), pattern);
  fails({ name: "" }, /이름/);
  fails({ name: "web" }, /이미/);
  fails({ cwd: " " }, /작업 폴더/);
  fails({ env: "NOT VALID" }, /환경 변수/);
  assert.throws(() => R.fromForm({ type: "npm", values: { name: "n", cwd: "/w" } }, [], null), /스크립트 이름/);
  assert.throws(() => R.fromForm({ type: "shell", values: { name: "n", cwd: "/w" } }, [], null), /실행 명령/);
  const npm = R.fromForm({ type: "npm", values: { name: "n", cwd: "/w", target: "dev" }, packageManager: "pnpm", runtime: "/n/bin" }, [], null);
  assert.deepEqual(npm, { name: "n", type: "npm", cwd: "/w", target: "dev", node: "/n/bin", packageManager: "pnpm" });
});

test("compounds start their members in order and follow renames and removals", () => {
  const configs = [{ name: "api", type: "gradle", cwd: "/a" }, { name: "web", cwd: "/w", command: "x" }];
  const all = R.fromForm({ type: "compound", values: { name: "all", members: ["web", "api", "gone", "all"] } }, configs, null);
  assert.deepEqual(all, { name: "all", type: "compound", configs: ["web", "api"] });
  assert.throws(() => R.fromForm({ type: "compound", values: { name: "none", members: ["gone"] } }, configs, null), /하나 이상/);
  let list = [...configs, all];
  assert.deepEqual(R.members(all, list).map(c => c.name), ["web", "api"]);
  assert.equal(R.canDebug(all), false);
  list = R.upsert(list, { ...configs[1], name: "frontend" }, "web");
  assert.deepEqual(list.map(c => c.name), ["api", "frontend", "all"]);
  assert.deepEqual(list[2].configs, ["frontend", "api"]);
  list = R.remove(list, "api");
  assert.deepEqual(list.map(c => [c.name, c.configs]), [["frontend", undefined], ["all", ["frontend"]]]);
  assert.equal(R.summary(list[1]), "frontend");
});

test("a detected candidate pins the runtime its project asks for and gets a free name", () => {
  const runtimes = { node: [{ version: "22.13.1", path: "/n22" }, { version: "20.5.0", path: "/n20" }], jdk: [{ version: "21.0.5", path: "/j21" }] };
  const web = R.fromCandidate({ name: "web:dev", type: "npm", cwd: "/w", target: "dev", packageManager: "pnpm", nodeVersion: "20.11.0" }, [{ name: "web:dev" }], runtimes);
  assert.deepEqual(web, { name: "web:dev 2", type: "npm", cwd: "/w", target: "dev", packageManager: "pnpm", node: "/n20" });
  const api = R.fromCandidate({ name: "api:bootRun", type: "gradle", cwd: "/a", target: "bootRun", javaVersion: "17", profilesAvailable: ["dev", "local"] }, [], runtimes);
  assert.deepEqual(api, { name: "api:bootRun", type: "gradle", cwd: "/a", target: "bootRun", profiles: "local" });
});

// ---- DB Browser: SQL ----

test("each engine gets its own quoting, paging and single-row guard", () => {
  assert.equal(S.browseSql("mysql", "shop", "my`t", 200, 50), "SELECT * FROM `shop`.`my``t` LIMIT 50 OFFSET 200");
  assert.equal(S.browseSql("postgres", "public", 'a"b', 0, 200), 'SELECT * FROM "public"."a""b" LIMIT 200 OFFSET 0');
  assert.equal(S.browseSql("sqlite", "main", "t", 0, 200), 'SELECT * FROM "main"."t" LIMIT 200 OFFSET 0');
  assert.equal(S.browseSql("oracle", "HR", "EMP", 400, 200), 'SELECT * FROM "HR"."EMP" OFFSET 400 ROWS FETCH NEXT 200 ROWS ONLY');
  const where = [["id", "7"], ["tenant", null]];
  assert.equal(S.updateRowSql("mysql", "s", "t", where, [["name", "o'k \\ x"], ["note", null]]),
    "UPDATE `s`.`t` SET `name` = 'o''k \\\\ x', `note` = NULL WHERE `id` = '7' AND `tenant` IS NULL LIMIT 1");
  assert.equal(S.updateRowSql("postgres", "s", "t", where, [["name", "o'k \\ x"]]),
    `UPDATE "s"."t" SET "name" = 'o''k \\ x' WHERE "id" = '7' AND "tenant" IS NULL`);
  assert.equal(S.deleteSql("sqlite", "main", "t", [["id", "1"]]), `DELETE FROM "main"."t" WHERE "id" = '1'`);
  assert.equal(S.insertSql("oracle", "HR", "EMP", [["ID", "1"], ["NAME", undefined], ["NOTE", null]]), `INSERT INTO "HR"."EMP" ("ID", "NOTE") VALUES ('1', NULL)`);
  assert.throws(() => S.insertSql("mysql", "s", "t", [["a", undefined]]));
  for (const engine of S.ENGINES.map(e => e.id)) {
    assert.match(S.schemasSql(engine), /^SELECT /);
    assert.match(S.tablesSql(engine, "x'y"), /^SELECT /);
    assert.match(S.columnsSql(engine, "s", "x'y"), /x''y/);
  }
  assert.doesNotMatch(S.tablesSql("sqlite", "main"), /main/);
});

test("saved connections become helper requests and the form names what is missing", () => {
  assert.deepEqual(S.connection({ id: "a", name: "A", engine: "oracle", host: "h", port: 1521, database: "XE", mode: "sid", user: "u" }),
    { id: "a", name: "A", engine: "oracle", host: "h", port: "1521", user: "u", db: null, service: null, sid: "XE" });
  assert.equal(S.connection({ id: "p", name: "P", engine: "postgres", host: "h", database: "app" }).db, "app");
  assert.equal(S.connection({ id: "p", name: "P", engine: "postgres", host: "h" }).port, "5432");
  assert.deepEqual(S.connection({ id: "f", name: "F", engine: "sqlite", file: "~/a.db", host: "ignored" }), { id: "f", name: "F", engine: "sqlite", file: "~/a.db" });
  assert.deepEqual(S.savedFromForm("sqlite", "service", { file: " C:\\data\\app.db " }, "x"), { id: "x", name: "app.db", engine: "sqlite", file: "C:\\data\\app.db" });
  assert.deepEqual(S.savedFromForm("postgres", "service", { host: "pg", port: "", user: "me", database: "" }, "x"),
    { id: "x", name: "pg:5432", engine: "postgres", host: "pg", port: "5432", database: null, user: "me" });
  assert.throws(() => S.savedFromForm("mysql", "service", { host: "" }, "x"), /호스트/);
  assert.throws(() => S.savedFromForm("oracle", "sid", { host: "h" }, "x"), /SID/);
  assert.throws(() => S.savedFromForm("sqlite", "service", {}, "x"), /파일/);
  assert.ok(S.wrongPassword("ERROR 1045 (28000): Access denied") && S.wrongPassword('FATAL:  password authentication failed for user "a"') && S.wrongPassword("ORA-01017"));
  assert.ok(!S.wrongPassword("ERROR 2003: Can't connect") && !S.wrongPassword(null));
  assert.ok(!S.needsPassword({ engine: "sqlite" }) && S.needsPassword({ engine: "mysql" }));
});

// ---- Run Configurations: view ----

const CONFIG_FILE = "/fixture/herdr/run-configs.json";
function runFixture(configs, live = []) {
  reset({ files: { [CONFIG_FILE]: JSON.stringify(configs) } });
  const terminals = live.map(([address, name, mode = "run", st = "live", space = "Shop"]) => ({ address, name, mode, state: st, space }));
  state.hc = args => {
    if (args[0] === "ls") return { code: 0, stdout: JSON.stringify({ terminals: terminals.map(t => ({ address: t.address, state: t.state, where: "elsewhere / 1" })) }) };
    if (args[0] === "get") {
      const t = terminals.find(x => x.address === args[2]);
      return { code: 0, stdout: JSON.stringify({ labels: { "herdr.name": t.name, "herdr.mode": t.mode, [t.address === "t1" ? "herdr.space" : "herdr.run.space"]: t.space } }) };
    }
    if (args[0] === "read") return { code: 0, stdout: `output of ${args.at(-1)}\n` };
    if (args[0] === "run") { terminals.push({ address: "t" + (terminals.length + 10), name: args[args.indexOf("--label") + 3].split("=")[1], mode: args.at(-1), state: "live", space: "Shop" }); return { code: 0, stdout: "" }; }
    if (args[0] === "kill") { terminals.find(t => t.address === args[1]).state = "exited"; return { code: 0, stdout: "" }; }
    return { code: 0, stdout: "" };
  };
  return terminals;
}
async function runView(mode = {}) {
  state.props = mode;
  const view = new RunConfigs();
  view.init(mode, cx);
  await flush();
  return view;
}
const saved = () => JSON.parse(state.files[CONFIG_FILE]);

test("run panel starts a configuration through runs.py with the labels both run panels read", async () => {
  runFixture([{ name: "web", cwd: "/work/shop/web", command: "pnpm run dev", debug: "pnpm run debug" }, { name: "api", type: "gradle", cwd: "/work/shop", target: "bootRun" }],
    [["t1", "api", "debug"], ["t2", "other-space-run", "run", "live", "Elsewhere"], ["t3", "ad-hoc"]]);
  const view = await runView();
  assert.ok(shows(view, "디버그 중") && shows(view, "gradle bootRun") && shows(view, "ad-hoc") && !shows(view, "other-space-run"));
  assert.ok(shows(view, "output of t1"), "the running configuration's output is selected");
  assert.ok(!part(view, "run-start-1") && part(view, "run-stop-1"), "a running configuration offers stop, not a second start");

  await click(view, "run-debug-0");
  const started = state.calls.filter(([c, a]) => c === "hc" && a[0] === "run").at(-1)[1];
  assert.deepEqual(started, ["run", "--bg", "--outlive-parent", "--cwd", "/work/shop/web", "--label", "herdr.kind=run", "--label", "herdr.name=web",
    "--label", "herdr.run.space=Shop", "--label", "herdr.mode=debug", "--", "python3", "/fixture/herdr/mods/run-configs/runs.py", "exec", CONFIG_FILE, "web", "debug"]);
  assert.ok(part(view, "run-stop-0"));
  await click(view, "run-stop-0");
  assert.ok(part(view, "run-start-0"));
  await click(view, "run-other-stop-t3");
  assert.ok(part(view, "run-other-rm-t3"), "a finished ad-hoc run can be cleared");
});

test("a run hangs under the Space's focused terminal, without notes typed into it", async () => {
  runFixture([{ name: "web", cwd: "/work/shop/web", command: "pnpm run dev" }]);
  state.spaces[0].tabs = [{ id: "tab1" }];
  state.panes = [{ pane: "p0", terminal: "t9", tab: "other" , focused: false }, { pane: "p1", terminal: null, mod: "files", tab: "tab1", focused: false },
    { pane: "p2", terminal: "t5", tab: "tab1", focused: false }, { pane: "p3", terminal: "t7", tab: "tab1", focused: true }];
  const view = await runView();
  await click(view, "run-start-0");
  const started = () => state.calls.filter(([c, a]) => c === "hc" && a[0] === "run").at(-1)[1];
  assert.deepEqual(started().slice(0, 6), ["run", "--bg", "--outlive-parent", "--parent", "t7", "--no-notify"]);

  await click(view, "run-stop-0");
  state.panes[3].focused = false;
  await click(view, "run-start-0");
  assert.deepEqual(started().slice(3, 5), ["--parent", "t5"], "with no focused terminal, the Space's first one");
});

test("a compound starts only the members that are not running and stops them together", async () => {
  runFixture([{ name: "api", type: "gradle", cwd: "/work/shop/a" }, { name: "web", cwd: "/work/shop/w", command: "x" }, { name: "all", type: "compound", configs: ["api", "web", "gone"] }], [["t1", "api"]]);
  const view = await runView();
  assert.ok(shows(view, "1/2 실행 중") && !part(view, "run-debug-2"));
  await click(view, "run-start-2");
  const runs = state.calls.filter(([c, a]) => c === "hc" && a[0] === "run");
  assert.deepEqual(runs.map(([, a]) => a.at(-2)), ["web"]);
  assert.ok(shows(view, "2/2 실행 중") && !part(view, "run-start-2"));
  await click(view, "run-stop-2");
  assert.equal(state.calls.filter(([c, a]) => c === "hc" && a[0] === "kill").length, 2);
});

test("the form saves a typed configuration with a detected runtime and keeps other people's edits", async () => {
  runFixture([{ name: "web", cwd: "/w", command: "x" }]);
  state.exec = (cmd, args) => ({ code: 0, stdout: JSON.stringify(args[1] === "runtimes"
    ? { jdk: [{ version: "21.0.5", path: "/jdk/21", source: "system" }, { version: "17.0.9", path: "/jdk/17", source: "SDKMAN" }], node: [] } : {}) });
  const view = await runView({ overlay: 9 });
  await click(view, "run-add");
  assert.equal(view.form.inputs.cwd.value(), "/work/shop", "a new configuration starts in the Space's folder");
  await click(view, "run-type-gradle");
  assert.equal(view.form.inputs.cwd.value(), "/work/shop", "switching type keeps what was typed");
  assert.ok(shows(view, "17.0.9 · SDKMAN"));
  view.form.inputs.name.set_value("api");
  view.form.inputs.target.set_value("bootRun");
  view.form.inputs.profiles.set_value("local");
  view.form.inputs.env.set_value("PORT=9090");
  await click(view, "run-runtime-1");
  // An agent edits the file while the form is open: the save must keep that entry.
  state.files[CONFIG_FILE] = JSON.stringify([...saved(), { name: "added-by-agent", cwd: "/x", command: "y" }]);
  await click(view, "run-form-save");
  assert.equal(view.form, null);
  assert.deepEqual(saved().map(c => c.name), ["web", "added-by-agent", "api"]);
  assert.deepEqual(saved()[2], { name: "api", type: "gradle", cwd: "/work/shop", target: "bootRun", profiles: "local", env: { PORT: "9090" }, jdk: "/jdk/17" });
  assert.ok(shows(view, "JDK 17.0.9"));

  await click(view, "run-edit-2");
  view.form.inputs.name.set_value("web");
  await click(view, "run-form-save");
  assert.match(view.form.error, /이미/);
  await click(view, "run-form-delete");
  assert.equal(saved().length, 3, "delete asks twice");
  await click(view, "run-form-delete");
  assert.deepEqual(saved().map(c => c.name), ["web", "added-by-agent"]);
});

test("a broken run-configs.json is reported and never replaced", async () => {
  reset({ files: { [CONFIG_FILE]: "{ not json" } });
  const view = await runView();
  assert.ok(shows(view, "올바른 JSON"));
  await click(view, "run-add");
  view.form.inputs.name.set_value("a");
  view.form.inputs.command.set_value("b");
  await click(view, "run-form-save");
  assert.ok(view.form.error);
  assert.equal(state.files[CONFIG_FILE], "{ not json");
});

test("detection lists the project's candidates and adds one with its runtime pinned", async () => {
  runFixture([]);
  state.exec = (cmd, args) => {
    assert.equal(cmd, "python3");
    if (args[1] === "runtimes") return { code: 0, stdout: JSON.stringify({ jdk: [], node: [{ version: "20.11.0", path: "/n20", source: "nvm" }] }) };
    assert.deepEqual(args.slice(1), ["detect", "/work/shop"]);
    return { code: 0, stdout: JSON.stringify({ candidates: [
      { name: "web:dev", type: "npm", cwd: "/work/shop/web", target: "dev", packageManager: "pnpm", nodeVersion: "20.11.0" },
      { name: "api:bootRun", type: "gradle", cwd: "/work/shop/api", target: "bootRun", profilesAvailable: ["local"] }] }) };
  };
  const view = await runView();
  assert.ok(shows(view, "web:dev") && shows(view, "Node 20.11.0") && shows(view, "프로필 local"), "opening the panel reads the project");
  await click(view, "run-found-add-0");
  assert.deepEqual(saved(), [{ name: "web:dev", type: "npm", cwd: "/work/shop/web", target: "dev", packageManager: "pnpm", node: "/n20" }]);
  assert.ok(!part(view, "run-found-0") && part(view, "run-found-1"), "a saved candidate leaves the list");
  state.exec = () => ({ code: 1, stdout: "", stderr: "프로젝트 폴더를 찾을 수 없습니다" });
  await click(view, "run-detect");
  assert.ok(shows(view, "프로젝트 폴더를 찾을 수 없습니다"));
});

test("the open project's IntelliJ configurations come first, run in one click, and other folders fold away", async () => {
  runFixture([{ name: "backend", cwd: "/Users/me/projects/my-backend", command: "./gradlew bootRun" },
    { name: "shop-web", cwd: "/work/shop/web", command: "pnpm dev" }]);
  const idea = { name: "App(local)", source: "IntelliJ", type: "gradle", cwd: "/work/shop", target: ":app:bootRun",
    mainClass: "shop.App", profiles: "local,dev", env: { JAVA_TOOL_OPTIONS: "-Dapp.region=test" }, javaVersion: "19" };
  let asked = 0;
  state.exec = (cmd, args) => {
    if (args[1] === "runtimes") return { code: 0, stdout: JSON.stringify({ jdk: [{ version: "21.0.5", path: "/jdk/21", source: "system" },
      { version: "19.0.2", path: "/jdk/19", source: "user" }], node: [] }) };
    asked++;
    return { code: 0, stdout: JSON.stringify({ candidates: [idea, { name: "bootRun", type: "gradle", cwd: "/work/shop", target: "bootRun" }] }) };
  };
  const view = await runView();
  assert.ok(shows(view, "shop-web") && !shows(view, "backend"), "a saved configuration for another folder folds away");
  assert.ok(shows(view, "다른 프로젝트 1"));
  await click(view, "run-elsewhere");
  assert.ok(shows(view, "backend"));
  assert.ok(shows(view, "App(local)") && shows(view, "IntelliJ") && shows(view, "Java 19"));
  assert.ok(!part(view, "run-found-1"), "build-file candidates fold under IntelliJ's own");
  await click(view, "run-found-more");
  assert.ok(part(view, "run-found-1"));
  await click(view, "run-found-run-0");
  const added = saved().at(-1);
  assert.deepEqual(added, { name: "App(local)", type: "gradle", cwd: "/work/shop", target: ":app:bootRun", mainClass: "shop.App",
    profiles: "local,dev", env: { JAVA_TOOL_OPTIONS: "-Dapp.region=test" }, jdk: "/jdk/19" }, "the project's JDK is pinned");
  const run = state.calls.filter(([c, a]) => c === "hc" && a[0] === "run").at(-1)[1];
  assert.deepEqual(run.slice(-3), [CONFIG_FILE, "App(local)", "run"], "and it starts");
  assert.ok(!part(view, "run-found-0"), "a saved candidate leaves the list");
  // The project is where the focused terminal works, at the root runs.py reports.
  state.exec = (cmd, args) => (args[1] === "runtimes" ? { code: 0, stdout: '{"jdk":[],"node":[]}' }
    : (asked++, { code: 0, stdout: JSON.stringify({ candidates: [], folder: args[2].startsWith("/work/shop") ? "/work/shop" : args[2] }) }));
  state.panes = [{ pane: "p1", focused: true, cwd: "/work/shop/web/src" }];
  view.watchProject(cx);
  await flush();
  assert.deepEqual(state.calls.filter(([c]) => c === "python3").at(-1)[1].slice(1), ["detect", "/work/shop/web/src"]);
  assert.ok(shows(view, "shop-web") && shows(view, "App(local)"), "saved ones under the root stay");
  state.panes = [];
  asked = 1;
  view.detectedFor = "/work/shop";

  await view.watchProject(cx);
  assert.equal(asked, 1);
  state.spaces[0].folder = "/work/other";
  view.watchProject(cx);
  await flush();
  assert.equal(asked, 2);
  assert.ok(shows(view, "다른 프로젝트 3"), "the list follows the open project: all three saved ones are elsewhere now");
});

test("an overlay copy can hand over to the copy docked in the side panel", async () => {
  runFixture([]);
  state.layout = { id: "root", children: [{ id: "panel", hidden: true, children: [{ id: "panel-body", type: "stack", children: [
    { id: "files", content: { mod: "files" } }, { id: "run-configs", content: { mod: "run-configs" } }] }] }] };
  const view = await runView({ overlay: 4 });
  await click(view, "run-dock");
  assert.deepEqual(state.calls.filter(([c]) => c.startsWith?.("layout.")), [["layout.show", { id: "panel" }], ["layout.select", { stack: "panel-body", child: "run-configs" }]]);
  const docked = await runView({});
  assert.ok(!part(docked, "run-dock") && !part(docked, "run-close"));
});

// ---- DB Browser: view ----

// Stands in for db.py: reads the request file the view wrote, deletes it, answers by SQL.
function dbFixture(answer) {
  reset();
  const requests = [];
  state.exec = (cmd, args) => {
    assert.equal(cmd, "python3");
    assert.equal(args[0], "/fixture/herdr/mods/db-browser/db.py");
    assert.match(args[1], /^\/fixture\/herdr\/data\/db-browser-[a-z0-9-]+\.json$/);
    assert.equal(args.length, 2, "nothing but the request path is passed as an argument");
    const request = JSON.parse(state.files[args[1]]);
    delete state.files[args[1]];
    requests.push(request);
    return { code: 0, stdout: JSON.stringify(answer(request) ?? { columns: [], rows: [], error: null }) };
  };
  return requests;
}
function dbView(mode = {}) {
  state.props = mode;
  const view = new DbBrowser();
  view.init(mode, cx);
  return view;
}
const table = (columns, ...rows) => ({ columns, rows, truncated: false, error: null });
function sqliteAnswers(request) {
  if (request.action === "password") return { value: null };
  const sql = request.sql ?? "";
  if (sql.startsWith("SELECT 'main'")) return table(["name"], ["main"]);
  if (sql.includes("sqlite_master")) return table(["name", "type"], ["items", "TABLE"], ["recent", "VIEW"]);
  if (sql.includes("pragma_table_info('items')")) return table(["name", "type", "pk"], ["id", "INTEGER", "1"], ["name", "TEXT", "0"]);
  if (sql.includes("pragma_table_info('recent')")) return table(["name", "type", "pk"], ["id", "INTEGER", "0"]);
  if (sql.startsWith('SELECT * FROM "main"."items"')) return table(["id", "name"], ["1", "pen"], ["2", null]);
  if (sql.startsWith('SELECT * FROM "main"."recent"')) return table(["id"], ["1"]);
  return null;
}

test("a SQLite connection needs no password and its edits go out as one transaction", async () => {
  const requests = dbFixture(sqliteAnswers);
  const view = dbView({ overlay: 3 });
  await click(view, "db-new");
  await click(view, "db-new-sqlite");
  await click(view, "db-form-save");
  assert.match(view.form.error, /파일/);
  view.form.inputs.file.set_value("/data/shop.db");
  await click(view, "db-form-save");
  assert.deepEqual(state.shared["database.connections"].map(c => [c.name, c.engine, c.file]), [["shop.db", "sqlite", "/data/shop.db"]]);

  await click(view, "db-conn-0");
  assert.ok(!view.askPw && shows(view, "main"));
  assert.ok(!requests.some(r => r.action === "password"), "no password is looked up or stored for a file");
  await click(view, "db-schema-0-main");
  await click(view, "db-table-0-main-items");
  assert.ok(shows(view, "pen") && shows(view, "NULL") && shows(view, "main.items"));
  assert.deepEqual(requests.at(-1).conn, { id: view.saved[0].id, name: "shop.db", engine: "sqlite", file: "/data/shop.db" });

  // Double-click a cell, type, Enter: a draft. Then mark the other row for delete and add a row.
  part(view, "db-row-0-1").mouse.left({ click_count: 1 }, cx);
  assert.equal(view.cellState, null);
  part(view, "db-row-0-1").mouse.left({ click_count: 2 }, cx);
  view.cellState.set_value("it's");
  view.cellState.emit("submit", cx);
  await click(view, "db-row-1-del");
  assert.ok(shows(view, "삭제?"));
  await click(view, "db-row-1-del");
  await click(view, "db-add");
  part(view, "db-pending-1").mouse.left({ click_count: 2 }, cx);
  view.cellState.set_value("NULL");
  view.cellState.emit("submit", cx);
  assert.ok(shows(view, "적용 (3)"));
  await click(view, "db-submit");
  const sent = requests.find(r => r.transaction);
  assert.deepEqual(sent.statements, [
    `UPDATE "main"."items" SET "name" = 'it''s' WHERE "id" = '1'`,
    `DELETE FROM "main"."items" WHERE "id" = '2'`,
    `INSERT INTO "main"."items" ("name") VALUES (NULL)`]);
  assert.ok(shows(view, "변경 3건을 저장했습니다"));

  await click(view, "db-table-0-main-recent");
  assert.ok(shows(view, "읽기 전용: 기본 키 없음"));
  part(view, "db-row-0-0").mouse?.left?.({ click_count: 2 }, cx);
  assert.equal(view.cellState, null, "a table without a key cannot be edited");
});

test("a server connection asks for the password once, saves it after it works and forgets a wrong one", async () => {
  let accept = "right";
  const requests = dbFixture(request => {
    if (request.action === "password") return { value: request.op === "load" ? null : true };
    if (request.password !== accept) return { columns: [], rows: [], error: "ERROR 1045 (28000): Access denied for user 'me'@'h' (using password: YES)" };
    if (request.sql.includes("SCHEMATA")) return table(["name"], ["shop"]);
    return table(["n"], ["1"], ["2"]);
  });
  state.shared["database.connections"] = [{ id: "manual-1", name: "prod", engine: "mysql", host: "db", port: "3306", database: "shop", user: "me" },
    { id: "bad", name: "unknown engine", engine: "db2" }];
  const view = dbView();
  assert.equal(view.saved.length, 1, "connections of an engine this version does not know are left out");
  await click(view, "db-conn-0");
  assert.equal(view.askPw, "manual-1");
  assert.equal(view.pwState.masked, true);
  view.pwState.set_value("wrong");
  view.pwState.emit("submit", cx);
  await flush();
  assert.ok(shows(view, "Access denied"));
  assert.deepEqual(requests.filter(r => r.action === "password").map(r => r.op), ["load", "forget"]);
  assert.ok(!view.passwords.has("manual-1"));

  await click(view, "db-conn-0");
  view.pwState.set_value("right");
  part(view, "db-browser").keydown({ key: "enter" }, cx);
  await flush();
  assert.ok(shows(view, "prod에 연결했습니다") && shows(view, "shop"));
  assert.deepEqual(requests.filter(r => r.action === "password").at(-1), { action: "password", op: "save", id: "manual-1", password: "right" });
  assert.ok(!JSON.stringify(state.shared).includes("right"), "the password is not part of the saved connection");

  // The console runs on the connection opened last, with Cmd or Ctrl+Enter.
  await click(view, "db-tab-console");
  view.sql.set_value("SELECT n FROM t;");
  part(view, "db-browser").keydown({ key: "enter", modifiers: { control: true } }, cx);
  await flush();
  assert.equal(requests.at(-1).sql, "SELECT n FROM t;");
  assert.equal(requests.at(-1).password, "right");
  assert.ok(shows(view, "2행"));

  await click(view, "db-menu-0");
  await click(view, "db-menu-del-0");
  assert.deepEqual(state.shared["database.connections"], []);
  assert.equal(requests.at(-1).op, "forget");
});

test("a request that never reached db.py does not leave a password on disk", async () => {
  reset();
  state.shared["database.connections"] = [{ id: "m", name: "prod", engine: "postgres", host: "pg", port: "5432", user: "me" }];
  state.exec = () => { throw new Error("python3: command not found"); };
  const view = dbView();
  view.passwords.set("m", "secret");
  await click(view, "db-conn-0");
  assert.ok(shows(view, "command not found"));
  assert.ok(Object.keys(state.files).length > 0);
  assert.ok(Object.values(state.files).every(text => text === "{}"), JSON.stringify(state.files));
});

test("IntelliJ data sources of the Space's project are added once", async () => {
  const requests = dbFixture(request => (request.action === "idea"
    ? { root: "/work/shop", skipped: ["lake"], sources: [{ id: "idea-1", name: "shop", engine: "mysql", host: "localhost", port: "3306", database: "shop", user: "root" }] }
    : null));
  const view = dbView();
  await click(view, "db-import");
  assert.equal(requests[0].folder, "/work/shop");
  assert.ok(shows(view, "1개를 가져왔습니다") && shows(view, "제외"));
  await click(view, "db-import");
  assert.equal(state.shared["database.connections"].length, 1);
  assert.ok(shows(view, "새로 가져올 연결이 없습니다"));
});
