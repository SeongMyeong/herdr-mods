import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
import { state } from "./herdr-host.mjs";

const host = new URL("./herdr-host.mjs", import.meta.url).href;
const loader = 'export function resolve(id,ctx,next){ if (["gpui-base","gpui-kit","herdr"].includes(id)) return {url:' + JSON.stringify(host) + ',shortCircuit:true}; return next(id,ctx); }';
register("data:text/javascript," + encodeURIComponent(loader));
const { topNav, servers } = await import("../mods/top-nav/top-nav.js");

const jobs = [];
const cx = {stop_propagation() {}, spawn(fn) { jobs.push(fn(cx)); }, notify() {}};
const flush = () => Promise.all(jobs.splice(0));
// A hover card's content counts as its own: what it shows when open.
const kids = el => el.panel ? [...el.items, el.panel] : el.items;
const elements = el => typeof el === "object" && el ? [el, ...kids(el).flatMap(elements)] : [];
const texts = el => typeof el === "string" ? [el] : kids(el).flatMap(texts);
const ids = () => elements(topNav("top-nav-tabs")).map(el => el.identifier).filter(Boolean);
const part = id => elements(topNav("top-nav-tabs")).find(el => el.identifier === id);

function panelLayout(children, active = "files", hidden = false) {
  return {id:"root", type:"row", children:[
    {id:"panel", type:"column", hidden, children:[
      {id:"panel-body", type:"stack", active, children:children.map(id => ({id, type:"block", content:{mod:id}}))}]}]};
}

test("a button opens each Herdr Mods panel the side panel holds, and closes the one shown", () => {
  state.calls = []; state.shared = {}; state.agents = []; state.panes = [];
  state.layout = {id:"root", type:"row", children:[]};
  assert.deepEqual(ids(), ["top-nav"], "no side panel: no buttons");
  state.layout = panelLayout(["files", "changes", "run-configs"]);
  assert.deepEqual(ids(), ["top-nav", "nav-panel-run-configs"], "only the panels present");
  const run = part("nav-panel-run-configs");
  assert.equal(elements(run).find(el => el.svgPath)?.svgPath, "mods/top-nav-tabs/run.svg");
  let stopped = false;
  run.mouse.left({}, {stop_propagation() { stopped = true; }});
  assert.ok(stopped, "a press doesn't drag the window");
  run.click({}, cx);
  assert.deepEqual(state.calls, [["layout.select", {stack:"panel-body", child:"run-configs"}], ["layout.show", {id:"panel"}]]);
  state.calls = [];
  state.layout = panelLayout(["files", "run-configs", "db-browser"], "db-browser");
  assert.deepEqual(texts(topNav("top-nav-tabs")), ["Run", "DB"]);
  part("nav-panel-db-browser").click({}, cx);
  assert.deepEqual(state.calls, [["layout.hide", {id:"panel"}]], "the panel shown closes");
  state.calls = [];
  state.layout = panelLayout(["files", "db-browser"], "db-browser", true);
  part("nav-panel-db-browser").click({}, cx);
  assert.deepEqual(state.calls.at(-1), ["layout.show", {id:"panel"}], "a hidden panel opens again");
  state.calls = [];
  state.layout = panelLayout(["files", "git-panel"], "files");
  state.layout.children[0].children[0].children[1].id = "git-panel-2";
  const git = part("nav-panel-git-panel");
  assert.equal(elements(git).find(el => el.svgPath)?.svgPath, "mods/git-panel/graph.svg", "Herdr's own icon");
  git.click({}, cx);
  assert.deepEqual(state.calls[0], ["layout.select", {stack:"panel-body", child:"git-panel-2"}], "found by its mod");
});

test("agents waiting on you show by kind, longest first, and each click goes to the next one", () => {
  state.calls = []; state.layout = {id:"root", type:"row", children:[]};
  const now = Date.now();
  const agent = (pane, status, minutes, space = "s1") => ({pane, status, space, space_name:"Web", title:"claude", tab_name:"t",
    pane_name:null, since:now - minutes * 60000});
  state.agents = [agent("p1", "working", 1)];
  assert.deepEqual(ids(), ["top-nav"], "nothing waits: nothing shows");
  state.agents = [agent("p1", "blocked", 2), agent("p2", "done", 1), agent("p3", "blocked", 90, "s2"), agent("p4", "idle", 5)];
  assert.deepEqual(ids(), ["top-nav", "nav-blocked", "nav-done"]);
  assert.deepEqual(texts(topNav("top-nav-tabs")), ["응답 2", "완료 1"]);
  const blocked = part("nav-blocked");
  assert.match(blocked.tip, /Web · claude · 1시간째\nWeb · claude · 2분째\n/, "longest wait first");
  blocked.click({}, cx);
  blocked.click({}, cx);
  blocked.click({}, cx);
  assert.deepEqual(state.calls, [["pane.focus", {pane:"p3"}], ["pane.focus", {pane:"p1"}], ["pane.focus", {pane:"p3"}]]);
});

test("servers the terminals run show once Agent Ports is installed, open in the browser, and lead to their terminal", async () => {
  state.calls = []; state.agents = []; state.layout = {id:"root", type:"row", children:[]}; state.files = {};
  const later = [];
  const draw = {...cx, timer:{after(ms) { later.push(ms); }}, spawn(fn) { jobs.push(fn(draw)); }};
  Object.assign(servers, {list:[], at:0, busy:false});
  topNav("top-nav-tabs", draw);
  await flush();
  assert.deepEqual(state.calls, [], "no helper: nothing runs");
  assert.ok(!ids().includes("nav-servers"));
  const script = "/fixture/herdr/mods/agent-ports/ports.py";
  state.files[script] = "# helper";
  state.exec = () => ({code:0, stdout:JSON.stringify([
    {address:"t3z", title:"", cwd:"/work/site/web", port:8765, host:"localhost"},
    {address:"t4", title:"api", cwd:"/work/api", port:9000, host:"localhost"}])});
  servers.at = 0;
  topNav("top-nav-tabs", draw);
  topNav("top-nav-tabs", draw);
  await flush();
  assert.deepEqual(state.calls, [["python3", [script, "terminals"], {timeout:20000}]], "one read at a time");
  assert.equal(later.length, 2, "comes back later either way");
  state.calls = [];
  assert.deepEqual(texts(topNav("top-nav-tabs")).slice(0, 1), ["서버 2"]);
  assert.deepEqual(state.calls, [], "no context: no read");
  assert.ok(texts(topNav("top-nav-tabs")).includes("site/web"), "a terminal without a title shows its folder");
  part("nav-server-t3z-8765").click({}, cx);
  await flush();
  assert.deepEqual(state.calls, [["open", ["http://localhost:8765"]]]);
  state.calls = [];
  let stopped = false;
  part("nav-server-go-t4-9000").click({}, {stop_propagation() { stopped = true; }});
  assert.ok(stopped, "going to the terminal doesn't also open the browser");
  assert.deepEqual(state.calls, [["pane.focus", {terminal:"t4"}]]);
  delete state.exec;
  Object.assign(servers, {list:[], at:0, busy:false});
});
