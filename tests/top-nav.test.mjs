import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
import { state } from "./herdr-host.mjs";

const host = new URL("./herdr-host.mjs", import.meta.url).href;
const loader = 'export function resolve(id,ctx,next){ if (["gpui-base","gpui-kit","herdr"].includes(id)) return {url:' + JSON.stringify(host) + ',shortCircuit:true}; return next(id,ctx); }';
register("data:text/javascript," + encodeURIComponent(loader));
const { topNav } = await import("../mods/top-nav/top-nav.js");

const jobs = [];
const cx = {stop_propagation() {}, spawn(fn) { jobs.push(fn(cx)); }, notify() {}};
const flush = () => Promise.all(jobs.splice(0));
const elements = el => typeof el === "object" && el ? [el, ...el.items.flatMap(elements)] : [];
const texts = el => typeof el === "string" ? [el] : el.items.flatMap(texts);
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
