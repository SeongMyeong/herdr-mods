// Agents open when Herdr stopped come back on the next start; agents closed by hand don't.
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
import { state } from "./herdr-host.mjs";

const host = new URL("./herdr-host.mjs", import.meta.url).href;
const loader = 'export function resolve(id,ctx,next){ if (["gpui-base","gpui-kit","herdr"].includes(id)) return {url:' + JSON.stringify(host) + ',shortCircuit:true}; return next(id,ctx); }';
register("data:text/javascript," + encodeURIComponent(loader));
const { Restorer, lastKey, autoKey } = await import("../mods/agent-browser/restore.js");

const jobs = [];
const cx = { notify() {}, spawn(fn) { jobs.push(fn(cx)); } };
const flush = () => Promise.all(jobs.splice(0));
const codex = { id: "codex", name: "Codex", argv: ["codex"], adapter: "codex", enabled: true };
const claude = { id: "cc", name: "Claude", argv: ["claude"], adapter: "claude", enabled: true };
const CODEX = "019afa0a-dc76-778a-b222-f975dd12ec30";
const CLAUDE = "80b71440-2271-46e5-a28c-1390bd8bd536";
const space = { id: "s1", name: "Shop", folder: "/work/shop", machine: null, tabs: [] };

function reset() {
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, { spaces: [space], agents: [], terminals: [], props: {}, calls: [],
    shared: { "agent-browser.providers.v1": [codex, claude] } });
  state.app = "app-1";
  state.claudeActive = false;
  delete state.claudeCwd;
  state.exec = (_cmd, args) => args[1] === "app-start" ? { code: 0, stdout: JSON.stringify({ id: state.app }) } :
    { code: 0, stdout: JSON.stringify({ cwd: state.claudeCwd === undefined ? "/work/shop/api" : state.claudeCwd,
      active: state.claudeActive }) };
}
const agent = (address, session, profile, extra = {}) =>
  ({ space, row: { address, session, profile, cwd: "/work/shop", ...extra,
    term: { state: "live", labels: {}, program: { key: profile.adapter, agent: true, shell: false }, ...extra.term } } });
// A sidebar that has already asked which run of Herdr this is.
function restarter() { const r = new Restorer(); r.started = 0; r.app = state.app; return r; }
// Herdr itself starts again: a new run, and the computer may have rebooted.
function reboot() { state.app = "app-" + Math.random(); return restarter(); }
const launches = () => state.calls.filter(c => c[0] === "tab.new" || c[0] === "space.new");

test("open agents are remembered and resumed in their Space after a restart", async () => {
  reset();
  const before = restarter();
  before.track([agent("t1", CODEX, codex), agent("t2", CLAUDE, claude), agent("t3", null, codex)], cx, 10000);
  assert.deepEqual(Object.keys(state.shared[lastKey].agents).sort(), ["claude:" + CLAUDE, "codex:" + CODEX]);

  // Herdr and the computer restart: the Space is back, its agents are not.
  const after = reboot();
  after.track([], cx, 20000);
  await flush();
  const runs = launches();
  assert.equal(runs.length, 2);
  for (const [action, args] of runs) {
    assert.equal(action, "tab.new");
    assert.equal(args.space, "s1");
    assert.equal(args.focus, false);
  }
  const argv = runs.map(([, args]) => JSON.parse(args.argv[5]));
  assert.deepEqual(argv.find(a => a[0] === "codex"), ["codex", "resume", CODEX]);
  assert.deepEqual(argv.find(a => a[0] === "claude"), ["claude", "--resume", CLAUDE]);
  assert.equal(runs.find(([, a]) => a.argv[4] === "claude")[1].folder, "/work/shop/api");
  assert.ok(state.calls.some(c => c[0] === "notify" && c[1].level === "success"));

  // While they link their sessions again, the next polls don't forget them or launch twice.
  after.track([], cx, 40000);
  after.track([], cx, 60000);
  assert.equal(launches().length, 2);
  assert.equal(Object.keys(state.shared[lastKey].agents).length, 2);
  after.track([agent("t9", CODEX, codex)], cx, 70000);
  assert.ok(state.shared[lastKey].agents["codex:" + CODEX]);
});

test("an agent closed while Herdr runs is forgotten and never resumed", async () => {
  reset();
  const r = restarter();
  r.track([agent("t1", CODEX, codex), agent("t2", CLAUDE, claude)], cx, 10000);
  r.track([agent("t2", CLAUDE, claude)], cx, 14000);
  assert.equal(Object.keys(state.shared[lastKey].agents).length, 2);
  r.track([agent("t2", CLAUDE, claude)], cx, 30000);
  assert.deepEqual(Object.keys(state.shared[lastKey].agents), ["claude:" + CLAUDE]);

  reboot().track([agent("t2", CLAUDE, claude)], cx, 40000);
  await flush();
  assert.equal(launches().length, 0);
});

test("re-creating the sidebar in the same run of Herdr resumes nothing", async () => {
  reset();
  const first = restarter();
  first.track([agent("t1", CODEX, codex)], cx, 10000);
  // A layout switch moments after the user closed the agent: the new sidebar must not bring it back.
  restarter().track([], cx, 12000);
  await flush();
  assert.equal(launches().length, 0);
  assert.equal(state.shared[lastKey].checkedFor, "app-1");
});

test("the run of Herdr is asked once, before anything is decided", async () => {
  reset();
  restarter().track([agent("t1", CODEX, codex)], cx, 10000);
  state.app = "app-2";
  const r = new Restorer(); r.started = 0;
  r.track([], cx, 20000);
  assert.equal(launches().length, 0);
  await flush();
  r.track([], cx, 21000);
  await flush();
  assert.equal(launches().length, 1);
  assert.equal(state.calls.filter(c => c[1]?.[1] === "app-start").length, 1);
});

test("a terminal brought back as a plain shell no longer counts as an open agent", async () => {
  reset();
  restarter().track([agent("t1", CLAUDE, claude)], cx, 10000);
  const shell = agent("t1", CLAUDE, claude, { term: { state: "live", program: { key: "shell", shell: true } } });
  reboot().track([shell], cx, 20000);
  await flush();
  assert.equal(launches().length, 1);
});

test("an agent resumed moments ago survives the next start, and a session running elsewhere is left alone", async () => {
  reset();
  restarter().track([agent("t1", CODEX, codex), agent("t2", CLAUDE, claude)], cx, 10000);
  state.claudeActive = true;
  reboot().track([], cx, 20000);
  await flush();
  assert.deepEqual(launches().map(([, a]) => a.argv[4]), ["codex"]);
  assert.ok(state.calls.some(c => c[0] === "notify" && c[1].level === "warning" && c[1].body.includes("실행 중")));
  // Herdr restarts again before the resumed Codex links its session: it is kept, not dropped.
  reboot().track([], cx, 50000);
  await flush();
  assert.ok(state.shared[lastKey].agents["codex:" + CODEX]);
  assert.equal(launches().length, 1);
});

test("auto resume can be turned off, skips remote and stale agents, and opens a Space when none matches", async () => {
  reset();
  const remote = { ...space, id: "m/s2", machine: "m" };
  restarter().track([agent("t1", CODEX, codex), { ...agent("m/t2", CLAUDE, claude), space: remote }], cx, 10000);
  assert.deepEqual(Object.keys(state.shared[lastKey].agents), ["codex:" + CODEX]);

  state.shared[autoKey] = false;
  reboot().track([], cx, 20000);
  await flush();
  assert.equal(launches().length, 0);

  reset();
  restarter().track([agent("t1", CODEX, codex)], cx, 10000);
  state.spaces = [];
  reboot().track([], cx, 20000);
  await flush();
  const [action, args] = launches()[0];
  assert.equal(action, "space.new");
  assert.equal(args.folder, "/work/shop");
  assert.equal(args.name, "Shop");

  reset();
  restarter().track([agent("t1", CODEX, codex)], cx, 10000);
  reboot().track([], cx, 10000 + 8 * 86400000);
  await flush();
  assert.equal(launches().length, 0);
});

test("nothing is decided before Herdr has loaded this computer's layout", async () => {
  reset();
  restarter().track([agent("t1", CODEX, codex)], cx, 10000);
  state.machines = [{ name: null, layout: "loading" }];
  const r = reboot();
  r.track([], cx, 20000);
  assert.equal(launches().length, 0);
  state.machines = [{ name: null, layout: "ready" }];
  r.track([], cx, 21000);
  await flush();
  assert.equal(launches().length, 1);
});

test("the one decision waits until terminals say what they run, then counts a shell as closed", async () => {
  reset();
  restarter().track([agent("t1", CLAUDE, claude)], cx, 10000);
  const r = reboot();
  r.started = 10000;
  const unknown = agent("t1", CLAUDE, claude, { term: { state: "live", labels: {}, program: undefined } });
  r.track([unknown], cx, 15000);
  assert.equal(launches().length, 0);
  assert.equal(r.checked, false, "nothing decided while the program is unknown");
  const shell = agent("t1", CLAUDE, claude, { term: { state: "live", labels: {}, program: { key: "shell", shell: true } } });
  r.track([shell], cx, 16000);
  await flush();
  assert.equal(launches().length, 1);
});

test("a Claude session whose start folder is gone is reported, not opened elsewhere", async () => {
  reset();
  restarter().track([agent("t2", CLAUDE, claude)], cx, 10000);
  state.claudeCwd = null;
  reboot().track([], cx, 20000);
  await flush();
  assert.equal(launches().length, 0);
  assert.ok(state.calls.some(c => c[0] === "notify" && c[1].body.includes("폴더")));
  assert.ok(!state.calls.some(c => c[0] === "notify" && c[1].level === "success"));
});

test("when the run of Herdr can't be told, nothing is resumed", async () => {
  reset();
  restarter().track([agent("t1", CODEX, codex)], cx, 10000);
  state.app = "";
  restarter().track([], cx, 20000);
  await flush();
  assert.equal(launches().length, 0);
});
