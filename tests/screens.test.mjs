import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
import { state } from "./herdr-host.mjs";

const host = new URL("./herdr-host.mjs",import.meta.url).href;
const loader = 'export function resolve(id,ctx,next){ if (["gpui-base","gpui-kit","herdr"].includes(id)) return {url:'+ JSON.stringify(host) +',shortCircuit:true}; return next(id,ctx); }';
register("data:text/javascript," + encodeURIComponent(loader));
const {default: Browser} = await import("../mods/agent-browser/main.js");
const key = "agent-browser.providers.v1";
const jobs = [];
const cx = {timer:{every(){},after(){}}, notify(){}, spawn(fn){jobs.push(fn(cx));}};
function view(mode={}) { state.props = mode; const v = new Browser(); v.init(mode,cx); return v; }
function treeView() {
  const screen = view();
  if (!state.shared["agent-browser.tree.v1"]) click(screen,"tree-mode");
  return screen;
}
function elements(el) { return typeof el === "object" && el ? [el,...el.items.flatMap(elements)] : []; }
function click(screen, id) {
  const b = elements(screen.render()).find(el => el.identifier === id);
  assert.ok(b, "button " + id); b.click({}, cx);
}
function texts(el) { return typeof el === "string" ? [el] : el.items.flatMap(texts); }

test("register a custom AI, launch into the chosen Space, view its children and record",async () => {
  state.spaces = [{id:"s1",name:"One",tabs:[]},{id:"s2",name:"Two",tabs:[]}];
  const form = view({mode:"edit"});
  form.form.name.set("Local AI");
  form.form.command.set('agent --label "a b"');
  form.form.path.set("/opt/my-adapter");
  click(form,"adapter-external"); click(form,"save");
  const added = state.shared[key][1];
  const chooser = view({mode:"launch",spaceId:"s2"});
  click(chooser,"launch-" + added.id);
  const [action,args] = state.calls.at(-1);
  assert.equal(action,"tab.new"); assert.equal(args.space,"s2");
  assert.deepEqual(JSON.parse(args.argv.at(-1)),["agent","--label","a b"]);
  state.agents = [{address:"t1",space:"s2",app:"agent"}];
  state.terminals = [{address:"t1",state:"live",labels:{"agent-browser.profile":added.id,
    "agent-browser.session":JSON.stringify(["external","","root"])}},
    {address:"t2",parent:"t1",state:"live"}];
  state.data = {nodes:[{id:"child",parent:"root",title:"Reviewer",task:"Run tests",status:"working"},{id:"second",parent:"root",title:"Fixer",activity:"Updating tests",status:"working"}],detail:["Testing widgets"]};
  const screen = treeView();
  screen.poll(cx); await Promise.all(jobs.splice(0));
  assert.ok(texts(screen.render()).includes("Run tests"));
  assert.ok(texts(screen.render()).includes("Updating tests"));
  click(screen,"t:t2"); assert.equal(state.calls.at(-1)[0],"terminal.peek");
  const child = elements(screen.render()).find(el => el.identifier?.endsWith("/child")); child.click({},cx);
  const detail = view(state.calls.at(-1)[1].props); detail.poll(cx); await Promise.all(jobs.splice(0));
  assert.ok(texts(detail.render()).includes("Testing widgets"));
  state.terminals[0].labels["agent-browser.session"] = JSON.stringify(["external","","another"]);
  assert.ok(texts(detail.render()).some(s => s.includes("연결이 변경")));
  const manager = view({mode:"profiles"}); click(manager,"toggle-" + added.id);
  assert.equal(state.shared[key][1].enabled,false);
});

test("pinning an open Space keeps its tree at the top across renames and view reloads", () => {
  state.shared = {}; state.calls = [];
  state.spaces = [{id:"s1",name:"Same"}, {id:"s2",name:"Same"}, {id:"s3",name:"Other"}];
  state.terminals = [{address:"t7",state:"live",name:"Review"}];
  state.agents = [{address:"t7",space:"s2"}];
  let screen = treeView();
  const ids = () => elements(screen.render()).map(el=>el.identifier).filter(Boolean);
  const spacesInOrder = () => ids().filter(id=>id.startsWith("s:"));
  click(screen,"pin-s:s2");
  assert.deepEqual(spacesInOrder(),["s:s2","s:s1","s:s3"]);
  const pins = elements(screen.render()).find(el=>el.identifier==="pinned-spaces");
  assert.ok(texts(pins).includes("Review"));
  assert.deepEqual(state.calls, []);
  state.spaces[1].name = "Renamed";
  screen = treeView();
  assert.equal(spacesInOrder()[0],"s:s2");
  click(screen,"fold-other-spaces");
  assert.deepEqual(spacesInOrder(),["s:s2"]);
  click(screen,"pin-s:s2");
  assert.deepEqual(spacesInOrder(),["s:s1","s:s2","s:s3"]);
  click(screen,"pin-s:s2");
  state.spaces = state.spaces.filter(s=>s.id!=="s2");
  assert.deepEqual(spacesInOrder(),["s:s1","s:s3"]);
  assert.ok(!texts(screen.render()).includes("즐겨찾기"));
});

test("a reported input request wins over an unread completion, including for a folded root",async () => {
  state.shared = {}; state.calls = [];
  state.spaces = [{id:"s", name:"Project"}];
  state.agents = [{address:"t",space:"s",app:"codex",status:"done"}];
  state.terminals = [{address:"t",state:"live",status:"blocked",
    labels:{"agent-browser.session":JSON.stringify(["codex","","session"])}}];
  const screen = treeView();
  assert.ok(texts(screen.render()).includes("요청중"));
  state.terminals[0].status = "idle";
  assert.ok(texts(screen.render()).includes("완료"));
  click(screen,"fold-t:t");
  state.data = {nodes:[],detail:[],rootStatus:"blocked"};
  screen.poll(cx); await Promise.all(jobs.splice(0));
  assert.ok(texts(screen.render()).includes("요청중"));
  state.agents[0].status = "working";
  assert.ok(texts(screen.render()).includes("작업 중"));
  state.agents[0].status = "done";
  state.data = {nodes:[],detail:[]};
  screen.poll(cx); await Promise.all(jobs.splice(0));
  assert.ok(texts(screen.render()).includes("완료"));
});

test("a connected terminal counts its working provider descendants even when folded", async () => {
  state.shared = {};
  state.spaces = [{id:"s", name:"Project"}];
  state.agents = [{address:"t", space:"s", app:"codex", status:"working"}];
  state.terminals = [
    {address:"t", state:"live", labels:{"agent-browser.session":JSON.stringify(["codex","","root"])}},
    {address:"shell", parent:"t", state:"live", status:"working"},
  ];
  const reviewer = {id:"review", parent:"root", title:"Reviewer", status:"working"};
  const tester = {id:"test", parent:"review", title:"Tester", status:"working"};
  state.data = {nodes:[
    reviewer, tester,
    {id:"finished", parent:"root", status:"done"},
    {id:"waiting", parent:"root", status:"blocked"},
    {id:"unrelated", parent:"other-root", status:"working"},
  ], detail:[]};
  const screen = treeView();
  const countsOnRoot = () => {
    const row = elements(screen.render()).find(el => el.items.some(child => child.identifier === "t:t"));
    assert.ok(row, "connected terminal row");
    return texts(row).filter(label => /^\d+개 작업 중$/.test(label));
  };
  screen.poll(cx); await Promise.all(jobs.splice(0));
  assert.deepEqual(countsOnRoot(), ["2개 작업 중"]);
  assert.ok(texts(screen.render()).includes("Tester"));
  click(screen,"fold-t:t");
  assert.ok(!texts(screen.render()).includes("Tester"));
  assert.deepEqual(countsOnRoot(), ["2개 작업 중"]);
  reviewer.status = "done";
  screen.poll(cx); await Promise.all(jobs.splice(0));
  assert.deepEqual(countsOnRoot(), ["1개 작업 중"]);
  tester.status = "done";
  screen.poll(cx); await Promise.all(jobs.splice(0));
  assert.deepEqual(countsOnRoot(), []);
});

test("the sidebar keeps Space and agent icons distinct when their child rows are folded", async () => {
  state.shared = {};
  state.spaces = [{id:"demo", name:"Project"}];
  state.agents = [{address:"parent", space:"demo", app:"codex"}, {address:"worker", space:"demo"}];
  state.terminals = [
    {address:"parent", state:"live", labels:{"agent-browser.session":JSON.stringify(["codex","","root"])}},
    {address:"worker", parent:"parent", state:"live"},
    {address:"shell", state:"live", labels:{"herdr.space":"demo"}, program:{shell:true}},
  ];
  state.data = {nodes:[
    {id:"review", parent:"root", title:"Reviewer", status:"working"},
    {id:"tests", parent:"root", title:"Tester", status:"working"},
  ], detail:[]};
  const screen = treeView();
  screen.poll(cx); await Promise.all(jobs.splice(0));
  const iconsFor = (id) => {
    const row = elements(screen.render()).find(el =>
      el.items.some(child => child.identifier === id || child.identifier?.endsWith(id) && id.startsWith("/")));
    assert.ok(row, "row " + id);
    return elements(row).map(el => el.svgPath?.split("/").at(-1)).filter(Boolean);
  };
  assert.deepEqual(iconsFor("s:demo"), ["folder-open.svg"]);
  assert.deepEqual(iconsFor("t:parent"), ["agent.svg"]);
  assert.deepEqual(iconsFor("t:worker"), ["subagent.svg"]);
  assert.deepEqual(iconsFor("t:shell"), ["terminal.svg"]);
  assert.deepEqual(iconsFor("/review"), ["subagent.svg"]);
  assert.deepEqual(iconsFor("/tests"), ["subagent.svg"]);

  click(screen,"fold-t:parent");
  assert.deepEqual(iconsFor("t:parent"), ["agent.svg"]);
  assert.ok(!texts(screen.render()).includes("Reviewer"));
  click(screen,"toggle-s:demo");
  assert.deepEqual(iconsFor("s:demo"), ["folder.svg"]);
  assert.ok(!elements(screen.render()).some(el => el.identifier === "t:parent"));
});

test("the profile window shows the agent's character, weapon, running shells and recent commands", async t => {
  state.shared = {}; state.calls = [];
  state.spaces = [{id:"local", name:"Project"}, {id:"ssh/remote", name:"Remote", machine:"ssh"}];
  state.agents = [{address:"t3", space:"local", app:"codex"}, {address:"ssh/t4", space:"ssh/remote", app:"codex"}];
  state.terminals = [{address:"t3", state:"live", labels:{"agent-browser.session":JSON.stringify(["codex","","thread-3"])}},
    {address:"ssh/t4", state:"live"}, {address:"t5", state:"live", labels:{"herdr.space":"local"}, program:{shell:true}}];
  state.data = {nodes:[], detail:[], model:{id:"gpt-6.3-astra", effort:"high"}};
  let shells = [
    {pid:70, parent:60, command:"node vite", shown:"npm run dev", label:"npm run dev", kind:"node", identity:"vite-instance",
      internal:false, startedAt:Date.now() - 12 * 60000},
    {pid:71, parent:60, command:"caffeinate -i", shown:"caffeinate -i", label:"caffeinate", kind:"shell", identity:"c", internal:true}];
  const requests = [];
  state.exec = (_cmd, args) => {
    requests.push(args.slice(1));
    if (args[1] === "agent-profile") {
      return {code:0, stdout:JSON.stringify({machine:"local-mac", processes:shells, errors:{}, commands:[
        {label:"pytest tests", kind:"python", command:"pytest tests -q", description:"", status:"error", at:new Date().toISOString()},
        {label:"git status", kind:"git", command:"git status", description:"Check the tree", status:"ok", at:new Date().toISOString()}]})};
    }
    if (args[1] === "process-stop") {
      assert.deepEqual(args.slice(2), ["t3", "codex", "70", "vite-instance", "kill"]);
      shells = shells.filter(s => s.pid !== 70);
      return {code:0, stdout:""};
    }
    return {code:0, stdout:JSON.stringify(state.data)};
  };
  t.after(() => { delete state.exec; });
  const screen = treeView();
  screen.poll(cx); await Promise.all(jobs.splice(0));
  const ids = elements(screen.render()).map(el => el.identifier);
  assert.ok(ids.includes("profile-t:t3") && ids.includes("profile-t:ssh/t4"));
  assert.ok(!ids.includes("profile-t:t5"), "a plain shell is not an agent");
  click(screen,"profile-t:t3");
  const opened = state.calls.at(-1)[1];
  assert.deepEqual([opened.props.mode, opened.props.address, opened.props.program, opened.props.adapter, opened.props.session, opened.props.local],
    ["profile", "t3", "codex", "codex", "thread-3", true]);
  assert.equal(opened.height, 600);
  const dialog = view(opened.props);
  dialog.poll(cx); await Promise.all(jobs.splice(0));
  assert.deepEqual(requests.find(r => r[0] === "agent-profile"), ["agent-profile", "t3", "codex", "codex", "thread-3", "codex"]);
  const shown = () => texts(dialog.render()).join(" | ");
  assert.ok(shown().includes("별빛 성검 +3") && shown().includes("npm run dev") && shown().includes("12분째"), shown());
  assert.ok(shown().includes("실행 중인 셸 1") && !shown().includes("caffeinate"), "the CLI's own helpers stay folded");
  assert.ok(shown().includes("Check the tree") && shown().includes("pytest tests"));
  click(dialog,"toggle-internal");
  assert.ok(shown().includes("caffeinate"));
  click(dialog,"item-70");
  click(dialog,"force-70");
  assert.ok(shown().includes("PID 70"));
  assert.ok(!requests.some(r => r[0] === "process-stop"));
  click(dialog,"confirm-process-stop"); await Promise.all(jobs.splice(0));
  assert.ok(!shown().includes("npm run dev"));
  // A remote agent opens without the local process list.
  click(screen,"profile-t:ssh/t4");
  assert.equal(state.calls.at(-1)[1].props.local, false);
});

test("the profile window lists the files the agent changed and opens one in its tab's editor", async t => {
  state.shared = {}; state.calls = [];
  state.spaces = [{id:"local", name:"Project"}];
  state.agents = [{address:"t3", space:"local", app:"claude"}];
  state.panes = [{pane:"p3", tab:"tab-1", terminal:"t3"}];
  state.terminals = [{address:"t3", state:"live"}];
  const now = new Date().toISOString();
  state.exec = (_cmd, args) => args[1] === "agent-profile" ? {code:0, stdout:JSON.stringify({processes:[], commands:[], errors:{},
    files:[{path:"/work/app/src/new.ts", name:"new.ts", folder:"/work/app/src", action:"update", created:true, edits:2, at:now, exists:true},
      {path:"/work/app/old.md", name:"old.md", folder:"/work/app", action:"delete", created:false, edits:1, at:now, exists:false}]})} :
    {code:0, stdout:"{}"};
  t.after(() => { delete state.exec; state.panes = []; });
  const dialog = view({mode:"profile", address:"t3", program:"claude", adapter:"claude", session:"s-1", local:true, hero:{}});
  dialog.poll(cx); await Promise.all(jobs.splice(0));
  const shown = texts(dialog.render()).join(" | ");
  assert.ok(shown.includes("작업한 파일") && shown.includes("new.ts") && shown.includes("old.md"), shown);
  const ids = elements(dialog.render()).map(el => el.identifier);
  assert.ok(ids.includes("file-open-0") && !ids.includes("file-open-1"), "a deleted file can't be opened");
  let copied = "";
  part(dialog,"file-copy-1").click({}, {...cx, write_to_clipboard(text) { copied = text; }});
  assert.equal(copied, "/work/app/old.md");
  assert.ok(!ids.includes("file-name-1") || !part(dialog,"file-name-1").click, "a deleted file's name isn't a link");
  part(dialog,"file-folder-1").click({}, cx); await Promise.all(jobs.splice(0));
  assert.deepEqual(state.calls.find(c => c[0] === "open"), ["open",["--","/work/app"]]);
  state.platform = "windows";
  assert.ok(!elements(dialog.render()).some(el => el.identifier === "file-folder-0"), "Windows can't open a POSIX folder");
  delete state.platform;
  click(dialog,"file-name-0");
  assert.deepEqual(state.shared["file-editor.open"].path, "/work/app/src/new.ts");
  delete state.shared["file-editor.open"];
  click(dialog,"file-open-0");
  assert.deepEqual(state.shared["file-editor.open"].path, "/work/app/src/new.ts");
  assert.equal(state.shared["file-editor.open"].tab, "tab-1");
  assert.deepEqual(state.calls.find(c => c[0] === "pane.split"),
    ["pane.split", {pane:"p3", direction:"right", mod:"file-editor", props:{tab:"tab-1"}}]);
  click(dialog,"files-browser");
  assert.deepEqual(state.calls.at(-1)[1].props, {mode:"files", terminal:"t3"}, "the full list opens in the browser window");
});

const part = (screen,id) => elements(screen.render()).find(el => el.identifier === id);
const cards = screen => elements(screen.render()).map(el => el.identifier).filter(id => id?.startsWith("card-"));
function partyFixture() {
  state.shared = {}; state.calls = []; state.panes = [];
  state.spaces = [{id:"s1", name:"Alpha"}, {id:"s2", name:"Beta"}];
  state.agents = [
    {address:"t1",space:"s1",app:"codex",status:"idle",title:"Docs"},
    {address:"t2",space:"s2",app:"codex",status:"working",title:"Tests"},
    {address:"t3",space:"s2",app:"codex",status:"blocked",title:"API"},
  ];
  state.terminals = state.agents.map(a => ({address:a.address,state:"live",
    labels:{"agent-browser.session":JSON.stringify(["codex","","session-" + a.address])}}));
  state.terminals.push({address:"shell",state:"live",status:"working",program:{shell:true},labels:{"herdr.space":"s1"}});
  state.data = {nodes:[],detail:[]};
}
async function flush() { await Promise.all(jobs.splice(0)); }

test("a Claude terminal's header counts the files it changed and opens them in the browser window", async () => {
  const {editorHeader, editorFolder, filesTitle} = await import("../mods/file-path/file-location.js");
  partyFixture();
  state.focused = {tab:"tab1"};
  state.spaces[0].active = true;
  const pane = {pane:"p1", tab:"tab1", terminal:"t9", focused:true, cwd:"/work/app"};
  state.panes = [pane];
  const header = {render:()=>editorHeader(pane)};
  assert.equal(header.render(), null, "no changed files: the regular folder header stays");
  state.shared["agent-browser.changed-files.v1"] = {t9:[
    {path:"/work/app/src/new.ts", action:"update", created:true, exists:true},
    {path:"/work/app/README.md", action:"update", created:false, exists:true},
    {path:"/work/app/old.txt", action:"delete", created:false, exists:false}]};
  assert.ok(texts(header.render()).some(s => s.includes("작업 파일 3")));
  const ids = elements(header.render()).map(el => el.identifier).filter(Boolean);
  assert.deepEqual(ids, ["agent-files"], "the terminal's header holds no file actions of its own");
  const context = {...cx, stop_propagation(){}};
  part(header,"agent-files").click({}, context);
  const [, opened] = state.calls.at(-1);
  assert.deepEqual([opened.mod, opened.kind, opened.key, opened.props], ["agent-browser", "window", "agent-browser.files", {mode:"files", terminal:"t9"}]);
  assert.equal(editorFolder(), null, "the Files panel keeps its own folder");
  state.calls = [];
  part({render:()=>filesTitle()},"files-agent-files").click({},context);
  assert.deepEqual(state.calls.at(-1)[1].props, {mode:"files", terminal:"t9"});
});

test("the changed-files browser lists each agent's files, previews one and opens it", async t => {
  state.shared = {}; state.calls = [];
  state.spaces = [{id:"local", name:"Project"}];
  state.agents = [{address:"t3", space:"local", app:"claude"}, {address:"t4", space:"local", app:"codex"}];
  state.panes = [{pane:"p3", tab:"tab-1", terminal:"t3"}, {pane:"p4", tab:"tab-2", terminal:"t4"}];
  state.terminals = [
    {address:"t3", state:"live", labels:{"agent-browser.session":JSON.stringify(["claude","","c-3"])}},
    {address:"t4", state:"live", labels:{"agent-browser.session":JSON.stringify(["codex","","x-4"])}}];
  state.shared[key] = [{id:"cc",name:"Claude",argv:["claude"],adapter:"claude",enabled:true},
    {id:"codex",name:"Codex",argv:["codex"],adapter:"codex",enabled:true}];
  const now = new Date().toISOString();
  const files = {
    "c-3":[{path:"/work/app/src/new.ts", name:"new.ts", folder:"/work/app/src", action:"update", created:true, edits:2, at:now, exists:true},
      {path:"/work/app/logo.png", name:"logo.png", folder:"/work/app", action:"update", created:false, edits:1, at:now, exists:true},
      {path:"/work/app/old.md", name:"old.md", folder:"/work/app", action:"delete", created:false, edits:1, at:now, exists:false}],
    "x-4":[{path:"/work/api/main.py", name:"main.py", folder:"/work/api", action:"update", created:false, edits:1, at:now, exists:true}]};
  state.exec = (_cmd, args) => {
    if (args[1] === "agent-profile") return {code:0, stdout:JSON.stringify({processes:[], commands:[], errors:{}, files:files[args[5]]})};
    if (args[0] === "-c") return {code:0, stdout:args[2].endsWith(".png") ? "\0" : "export const a = 1;\nexport const b = 2;"};
    return {code:0, stdout:"{}"};
  };
  t.after(() => { delete state.exec; state.panes = []; });
  const browser = view({mode:"files", terminal:"t3"});
  await flush();
  const requests = state.calls.filter(c => c[1]?.[1] === "agent-profile").map(c => c[1].slice(1));
  assert.deepEqual(requests[0], ["agent-profile", "", "", "claude", "c-3", ""], "only the session's files are read, no processes");
  const shown = () => texts(browser.render()).join(" | ");
  assert.ok(shown().includes("new.ts") && shown().includes("old.md") && shown().includes("3개"), shown());
  assert.ok(shown().includes("export const b = 2;"), "the newest file is selected and previewed");
  click(browser,"files-open");
  assert.equal(state.shared["file-editor.open"].path, "/work/app/src/new.ts");
  assert.equal(state.shared["file-editor.open"].tab, "tab-1");
  click(browser,"files-folder"); await flush();
  assert.deepEqual(state.calls.find(c => c[0] === "open"), ["open",["--","/work/app/src"]]);
  click(browser,"files-row-1"); await flush();
  assert.ok(shown().includes("텍스트가 아닌 파일"), shown());
  click(browser,"files-row-2"); await flush();
  const ids = () => elements(browser.render()).map(el => el.identifier);
  assert.ok(shown().includes("삭제되었거나") && !ids().includes("files-open") && !ids().includes("files-reveal"));
  assert.ok(ids().includes("files-copy") && ids().includes("files-folder"), "a deleted file's path and folder stay");
  click(browser,"files-agent-t4"); await flush();
  assert.deepEqual(state.calls.filter(c => c[1]?.[1] === "agent-profile").at(-1)[1].slice(4), ["codex", "x-4", "codex"]);
  assert.ok(shown().includes("main.py") && !texts(browser.render()).includes("new.ts"), shown());
});

test("with Agent Diff installed the browser counts changed lines and shows the diff first", async t => {
  state.shared = {}; state.calls = [];
  state.spaces = [{id:"local", name:"Project"}];
  state.agents = [{address:"t3", space:"local", app:"claude"}];
  state.panes = [{pane:"p3", tab:"tab-1", terminal:"t3"}];
  state.terminals = [{address:"t3", state:"live", labels:{"agent-browser.session":JSON.stringify(["claude","","c-3"])}}];
  state.shared[key] = [{id:"cc",name:"Claude",argv:["claude"],adapter:"claude",enabled:true}];
  const now = new Date().toISOString();
  const helper = "/fixture/herdr/mods/agent-diff/diff.py";
  state.files = {[helper]:"# helper"};
  state.exec = (_cmd, args) => {
    if (args[1] === "agent-profile") return {code:0, stdout:JSON.stringify({files:[
      {path:"/work/app/a.ts", name:"a.ts", folder:"/work/app", action:"update", at:now, exists:true},
      {path:"/work/app/b.ts", name:"b.ts", folder:"/work/app", action:"update", at:now, exists:true}], errors:{}})};
    if (args[0] === helper && args[1] === "stats") {
      assert.deepEqual(JSON.parse(args[2]), ["/work/app/a.ts", "/work/app/b.ts"]);
      return {code:0, stdout:JSON.stringify({"/work/app/a.ts":{status:"modified", added:12, removed:3}, "/work/app/b.ts":{status:"clean"}})};
    }
    if (args[0] === helper && args[1] === "diff") return {code:0, stdout:JSON.stringify(args[2] === "/work/app/a.ts" ?
      {status:"modified", text:"diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n-const old = 1;\n+const fresh = 2;", truncated:false} :
      {status:"clean", text:"", truncated:false})};
    if (args[0] === "-c") return {code:0, stdout:"const fresh = 2;"};
    return {code:0, stdout:"{}"};
  };
  t.after(() => { delete state.exec; delete state.files; state.panes = []; });
  const browser = view({mode:"files", terminal:"t3"});
  await flush(); await flush();
  const shown = () => texts(browser.render());
  assert.ok(shown().includes("+12") && shown().includes("−3"), "the list counts the changed lines");
  assert.ok(shown().includes("-const old = 1;") && shown().includes("+const fresh = 2;"), "the diff comes first");
  assert.ok(!shown().includes("+++ b/a.ts"), "file headers are left out");
  click(browser,"files-tab-file");
  assert.ok(shown().includes("const fresh = 2;") && !shown().includes("-const old = 1;"));
  click(browser,"files-tab-diff");
  click(browser,"files-row-1"); await flush();
  assert.ok(shown().some(s => s.includes("HEAD와 차이가 없습니다")), shown().join(" | "));
});

test("the Spaces tree lists the shells each local agent runs and opens its profile from one", async t => {
  partyFixture();
  const shells = {t2:[{pid:70, label:"npm run dev", kind:"node", shown:"npm run dev -- --port 3000", startedAt:Date.now() - 5*60000}]};
  state.exec = (_cmd, args) => args[1] === "shells" ? {code:0, stdout:JSON.stringify(shells)} : {code:0, stdout:JSON.stringify(state.data)};
  t.after(() => { delete state.exec; });
  const screen = treeView();
  screen.poll(cx); await flush();
  const request = state.calls.find(c => c[1]?.[1] === "shells");
  assert.deepEqual(JSON.parse(request[1][2]).map(([a]) => a), ["t1","t2","t3"], "one scan for every local agent");
  const shown = texts(screen.render()).join(" | ");
  assert.ok(shown.includes("셸 1") && shown.includes("npm run dev") && shown.includes("5분째"), shown);
  assert.equal(shown.split("셸 1").length - 1, 2, "the tree row and the agent card both count it");
  state.calls = [];
  click(screen,"shell-t2-70");
  assert.equal(state.calls.at(-1)[1].props.mode, "profile");
  assert.equal(state.calls.at(-1)[1].props.address, "t2");
  // The next scan finds the shell gone.
  delete shells.t2;
  screen.shellsAt = 0; screen.poll(cx); await flush();
  assert.ok(!texts(screen.render()).join(" | ").includes("npm run dev"));
});

test("with Agent Ports installed a shell's listening ports open in the browser", async t => {
  partyFixture();
  const helper = "/fixture/herdr/mods/agent-ports/ports.py";
  state.files = {[helper]:"# helper"};
  const shells = {t2:[{pid:70, label:"npm run dev", kind:"node", shown:"npm run dev", startedAt:Date.now()}]};
  state.exec = (_cmd, args) => {
    if (args[1] === "shells") return {code:0, stdout:JSON.stringify(shells)};
    if (args[0] === helper) {
      assert.deepEqual(JSON.parse(args[2]), [70]);
      return {code:0, stdout:JSON.stringify({"70":[{port:5173, host:"localhost"}, {port:9229, host:"localhost"}]})};
    }
    return {code:0, stdout:JSON.stringify(state.data)};
  };
  t.after(() => { delete state.exec; delete state.files; });
  const screen = treeView();
  await flush();
  screen.poll(cx); await flush(); await flush();
  const ids = elements(screen.render()).map(el => el.identifier);
  assert.ok(ids.includes("port-t2-70-5173") && ids.includes("port-t2-70-9229"), "chips on the shell row");
  assert.ok(ids.includes("port-card-t2-5173"), "and on the agent card");
  let stopped = false;
  part(screen,"port-card-t2-5173").click({}, {...cx, stop_propagation() { stopped = true; }});
  await flush();
  assert.ok(stopped, "the card itself doesn't jump");
  assert.deepEqual(state.calls.find(c => c[0] === "open"), ["open", ["http://localhost:5173"]]);
});

test("with Agent Conflicts installed agents that changed the same file get a badge and a warning", async t => {
  state.shared = {}; state.calls = []; state.panes = [];
  state.spaces = [{id:"s1", name:"One"}, {id:"s2", name:"Two"}];
  state.agents = [{address:"t1", space:"s1", app:"claude"}, {address:"t2", space:"s2", app:"claude"}];
  state.terminals = state.agents.map(a => ({address:a.address, state:"live",
    labels:{"agent-browser.session":JSON.stringify(["claude","","c-" + a.address])}}));
  state.shared[key] = [{id:"cc",name:"Claude",argv:["claude"],adapter:"claude",enabled:true}];
  const helper = "/fixture/herdr/mods/agent-conflicts/conflicts.py";
  state.files = {[helper]:"# helper"};
  const now = new Date().toISOString();
  let found = [{path:"/work/app/api.ts", agents:[{address:"t1", action:"update", at:now}, {address:"t2", action:"update", at:now}]}];
  const checks = [];
  state.exec = (_cmd, args) => {
    if (args[0] === helper) { checks.push(JSON.parse(args[2])); return {code:0, stdout:JSON.stringify({conflicts:found})}; }
    if (args[1] === "agent-profile") return {code:0, stdout:JSON.stringify({files:[
      {path:"/work/app/api.ts", name:"api.ts", folder:"/work/app", action:"update", at:now, exists:true},
      {path:"/work/app/b.ts", name:"b.ts", folder:"/work/app", action:"update", at:now, exists:true}], errors:{}})};
    if (args[1] === "shells") return {code:0, stdout:"{}"};
    return {code:0, stdout:JSON.stringify(state.data)};
  };
  t.after(() => { delete state.exec; delete state.files; });
  const screen = treeView();
  await flush();
  screen.poll(cx); await flush();
  assert.deepEqual(checks[0].map(c => c.slice(0, 3)), [["t1","claude","c-t1"], ["t2","claude","c-t2"]]);
  const shown = () => texts(screen.render()).join(" | ");
  assert.ok(shown().includes("⚠ 충돌 1") && shown().includes("⚠ 1"), shown());
  assert.ok(!state.calls.some(c => c[0] === "notify"), "conflicts found at start only get badges");
  found = [...found, {path:"/work/app/db.ts", agents:[{address:"t2", action:"update", at:now}, {address:"t1", action:"create", at:now}]}];
  screen.conflictsAt = 0; screen.poll(cx); await flush();
  const warnings = state.calls.filter(c => c[0] === "notify");
  assert.equal(warnings.length, 1, "a new one is announced once");
  assert.equal(warnings[0][1].level, "warning");
  assert.ok(warnings[0][1].body.startsWith("db.ts · "), warnings[0][1].body);
  screen.conflictsAt = 0; screen.poll(cx); await flush();
  assert.equal(state.calls.filter(c => c[0] === "notify").length, 1);
  // The changed-files window marks the shared file and names the other agent.
  const browser = view({mode:"files", terminal:"t1"});
  await flush();
  assert.ok(elements(browser.render()).some(el => el.identifier === "files-conflict"));
  assert.ok(texts(browser.render()).some(s => s.includes("다른 에이전트도 고친 파일입니다") && s.includes("(Two)")));
  click(browser, "files-row-1");
  assert.ok(!elements(browser.render()).some(el => el.identifier === "files-conflict"));
});

test("the sidebar publishes a Claude terminal's changed files for the header and forgets closed ones", async () => {
  state.shared = {}; state.calls = []; state.panes = [];
  state.spaces = [{id:"s1", name:"One"}];
  state.agents = [{address:"t7", space:"s1", app:"claude"}];
  state.terminals = [{address:"t7", state:"live", labels:{"agent-browser.session":JSON.stringify(["claude","","c-7"])}}];
  state.shared["agent-browser.providers.v1"] = [{id:"cc",name:"Claude",argv:["claude"],adapter:"claude",enabled:true}];
  state.shared["agent-browser.changed-files.v1"] = {gone:[{path:"/x"}]};
  state.data = {nodes:[], detail:[], files:[{path:"/w/a.py", action:"update", created:false, exists:true}]};
  const screen = view();
  screen.poll(cx); await Promise.all(jobs.splice(0));
  assert.deepEqual(state.shared["agent-browser.changed-files.v1"], {t7:state.data.files});
  state.agents = []; state.terminals = [];
  screen.poll(cx); await Promise.all(jobs.splice(0));
  assert.deepEqual(state.shared["agent-browser.changed-files.v1"], {});
});

test("editor header copies the exact path and reveals it in the existing Files panel or Finder", async () => {
  const {editorHeader, editorFolder, fileEntries, filesTitle} = await import("../mods/file-path/file-location.js");
  partyFixture();
  state.focused = {tab:"tab1"};
  state.spaces[0].active = true;
  state.layout = {id:"panel",hidden:true,children:[{id:"panel-body",type:"stack",children:[
    {id:"files",content:{mod:"agent-browser-files"}}
  ]}]};
  const pane = {pane:"p1",tab:"tab1",mod:"file-editor"};
  state.panes = [pane];
  const path = "/outside/한 글/결과 #1.md";
  state.shared["file-editor.shown"] = {tab1:{path,on:null}, tab2:{path:"/other/f.txt",on:null}};
  assert.equal(editorHeader({mod:"shell"}),null);
  const header = {render:()=>editorHeader(pane)};
  assert.ok(texts(header.render()).some(s=>s.includes("한 글")));
  let copied;
  const context = {...cx, stop_propagation(){}, write_to_clipboard(text){copied=text;}};
  part(header,"copy-file-path").click({},context);
  assert.equal(copied,path);
  part(header,"reveal-in-finder").click({},context);
  await flush();
  assert.ok(state.calls.some(([cmd,args])=>cmd==="open" && JSON.stringify(args)===JSON.stringify(["-R","--",path])));
  assert.equal(editorFolder().cwd,"/outside/한 글");
  const list = [{name:"other"},{name:"결과 #1.md"}];
  assert.deepEqual(fileEntries(list,"").map(f=>f.name), ["결과 #1.md","other"]);
  assert.equal(fileEntries(list,"subfolder"),list);
  const capped = [{name:"A.md"},{name:"B.md"}];
  assert.equal(fileEntries(capped,"",false),capped);
  assert.equal(fileEntries(capped,"",true)[0].name,"결과 #1.md");
  assert.equal(fileEntries(capped,"",true)[0].selected,true);
  assert.equal(capped.length,2);
  const title = {render:()=>filesTitle()};
  part(title,"toggle-file-root").click({},context);
  assert.equal(editorFolder(),null);
  part(header,"reveal-in-files").click({},context);
  assert.deepEqual(state.calls.slice(-2),[["layout.show",{id:"panel"}],["layout.select",{stack:"panel-body",child:"files"}]]);
  assert.equal(editorFolder().cwd,"/outside/한 글");
  state.focused = {tab:"tab2"};
  assert.equal(editorFolder(),null, "ignore a stale shared path without a live editor");
  state.panes = [pane,{...pane,tab:"tab2"}];
  assert.equal(editorFolder().cwd,"/other");
  state.panes = [];
  state.focused = null;
});

test("Codex preview offers a path action and follows the visible P screen without guessing from filenames", async () => {
  const {editorHeader, editorFolder, filesTitle} = await import("../mods/file-path/file-location.js");
  partyFixture();
  state.spaces[0].active = true;
  state.focused = {tab:"tab1",terminal:"t1"};
  const pane = {tab:"tab1",terminal:"t1",app:"codex",focused:true};
  state.panes = [pane];
  state.terminals[0].rows = 10;
  const lines = ["report.md         ×","", "# Report", "", "", "", "", "",
    "esc close · c copy path · p show path · ↑/↓ read · f3 find", ""];
  const update = () => {state.lines = {t1:lines.map(s=>"terminal   │ "+s)};};
  update();
  const header = {render:()=>editorHeader(pane)};
  assert.equal(editorFolder(),null);
  assert.ok(part(header,"show-codex-path"));
  assert.ok(part({render:()=>filesTitle()},"show-codex-path"));
  assert.deepEqual(state.calls,[]);
  const button = part(header,"show-codex-path");
  button.click({}, {...cx,stop_propagation(){}});
  assert.deepEqual(state.calls[0],["terminal.send_key",{terminal:"t1",keys:"p"}]);
  lines[2]="File path";
  lines[4]="/tmp/내 폴더/report.md";
  lines[8]="p/esc hide path · c copy path";
  update();
  assert.equal(editorFolder().cwd,"/tmp/내 폴더");
  assert.ok(part(header,"reveal-in-finder"));
  assert.ok(texts(header.render()).some(s=>s.includes("report.md")));
  lines[4]="/tmp/이름이 긴 폴더/";
  lines[5]="report.md";
  update();
  assert.equal(editorFolder().path,"/tmp/이름이 긴 폴더/report.md");
  lines[4]=".../cut/";
  update();
  assert.equal(editorFolder(),null);
  lines[4]="/tmp/a/";
  update();
  assert.equal(editorHeader({...pane,app:"shell"}),null);
  state.lines = {t1:["shell prompt"]};
  button.click({}, {...cx,stop_propagation(){}});
  assert.equal(state.calls.length,1);
  assert.equal(editorFolder(),null);
  state.lines = {};
  state.focused = null;
  state.panes = [];
});

test("Windows runs the bridge with python and reveals drive paths in Explorer", async t => {
  const {editorHeader, editorFolder} = await import("../mods/file-path/file-location.js");
  const {absolute, basename, folderKey, launchArgs, python} = await import("../mods/agent-browser/controls.js");
  assert.equal(python(),"python3");
  state.home = "C:\\Users\\me\\.config\\herdr-app";
  state.platform = "windows";
  t.after(() => { delete state.home; delete state.platform; });
  assert.equal(python(),"python");
  assert.deepEqual(launchArgs({id:"codex",adapter:"codex",argv:["codex"]}).slice(0,3),
    ["python",state.home + "/mods/agent-browser/bridge.py","launch"]);
  assert.ok(absolute("D:/adapters/mine.exe") && absolute("\\\\server\\share\\a") && absolute("/usr/bin/a"));
  assert.ok(!absolute("adapters\\mine.exe") && !absolute("C:relative"));
  assert.equal(basename("C:\\Work\\Shop App\\"),"Shop App");
  assert.equal(folderKey("C:\\Work\\Shop\\"),folderKey("c:/work/shop"));
  assert.equal(folderKey("/Work/Shop/"),"/Work/Shop");
  assert.notEqual(folderKey("/Work/Shop"),folderKey("/work/shop"));

  partyFixture();
  state.focused = {tab:"tab1"};
  state.spaces[0].active = true;
  const pane = {pane:"p1",tab:"tab1",mod:"file-editor"};
  state.panes = [pane];
  const path = "C:\\Users\\me\\새 폴더/결과 #1.md";
  state.shared["file-editor.shown"] = {tab1:{path,on:null}};
  const header = {render:()=>editorHeader(pane)};
  assert.equal(editorFolder().cwd,"C:\\Users\\me\\새 폴더");
  assert.equal(editorFolder().name,"결과 #1.md");
  assert.ok(!part(header,"reveal-in-finder"));
  part(header,"reveal-in-explorer").click({},{...cx, stop_propagation(){}});
  await flush();
  assert.ok(state.calls.some(([cmd,args])=>cmd==="explorer.exe" &&
    args[0]==="/select,C:\\Users\\me\\새 폴더\\결과 #1.md"));
  state.shared["file-editor.shown"] = {tab1:{path:"C:\\",on:null}};
  assert.equal(editorFolder(),null);
  state.shared["file-editor.shown"] = {tab1:{path:"D:\\notes.txt",on:null}};
  assert.equal(editorFolder().cwd,"D:\\");
  // A POSIX host never treats a drive-style name as an Explorer target.
  state.platform = "macos";
  assert.ok(!part(header,"reveal-in-explorer"));
});

test("remote editor paths stay on the same machine and never offer a local Finder action", async () => {
  const {editorHeader,editorFolder} = await import("../mods/file-path/file-location.js");
  partyFixture();
  state.focused = {tab:"remote"};
  state.spaces = [{id:"space",active:true,machine:"box"}];
  const pane = {pane:"p2",tab:"remote",mod:"file-editor"};
  state.panes = [pane];
  const file = {path:"/report.csv",on:"box"};
  state.shared["file-editor.shown"] = {remote:file};
  assert.equal(editorFolder().cwd,"/");
  assert.equal(editorFolder().on,"box");
  assert.ok(!part({render:()=>editorHeader(pane)},"reveal-in-finder"));
  file.on = null;
  assert.equal(editorFolder(),null);
  file.on = "box";
  file.path = "../unsafe";
  assert.equal(editorFolder(),null);
  state.focused = null;
});

test("the hover card follows the current turn, shows a final excerpt and clears it on new work", async () => {
  partyFixture();
  state.panes = [{terminal:"t2",branch:"topic/cards",cwd:"/work/Beta"}];
  state.data.preview = {task:"점검 요청",activity:"명령 · inProgress",update:"테스트를 실행합니다.",
    branch:"old",turnAt:Date.now()-125000};
  const screen = view();
  const hover = () => texts(part(screen,"preview-t2")?.panel || {items:[]}).join(" ");
  screen.poll(cx); await flush();
  for (const value of ["점검 요청","테스트를 실행합니다.","명령","topic/cards","2분","Beta"]) assert.ok(hover().includes(value),value);
  state.agents[1].status = "done";
  state.data.preview = {result:"점검 결과 이상 없음"};
  screen.poll(cx); await flush();
  assert.match(hover(),/점검 결과 이상 없음/);
  assert.ok(texts(part(screen,"card-t2")).includes("점검 결과 이상 없음"));
  state.data.preview = {result:""};
  screen.poll(cx); await flush();
  assert.ok(texts(part(screen,"card-t2")).includes("Tests"));
  state.data.preview = {result:"점검 결과 이상 없음"};
  screen.poll(cx); await flush();
  state.agents[1].status = "working";
  assert.doesNotMatch(hover(),/점검 결과 이상 없음/);
  assert.ok(!JSON.stringify(state.shared).includes("점검 결과"));
});

test("pending input and command approval have distinct cards, without shell text or stale reasons",async t => {
  partyFixture();
  const screen = view();
  const hover = () => texts(part(screen,"preview-t3")?.panel || {items:[]}).join(" ");
  state.lines = {t3:["Would you like to run the following command?","Reason: 테스트 실행이 필요합니다.",
    "$ echo SECRET","› 1. Yes, proceed (y)"]};
  t.after(() => { delete state.lines; });
  state.data = {nodes:[],detail:[],rootStatus:"blocked",preview:{wait:"approval"}};
  screen.poll(cx); await flush();
  assert.match(hover(),/테스트 실행이 필요합니다/);
  assert.doesNotMatch(hover(),/SECRET/);
  assert.ok(texts(part(screen,"card-t3")).includes("승인 요청"));
  state.data.preview = {wait:"input",reason:"어떤 이름으로 할까요?"};
  screen.poll(cx); await flush();
  assert.match(hover(),/어떤 이름/);
  assert.doesNotMatch(hover(),/테스트 실행/);
  state.agents[2].status = "working";
  assert.doesNotMatch(hover(),/어떤 이름/);
});

test("completed agents across Spaces stay newest first when opened or reused", () => {
  partyFixture();
  const [docs, tests, api] = state.agents;
  Object.assign(docs, {status:"done", since:1000});
  Object.assign(tests, {status:"idle", since:3000});
  Object.assign(api, {status:"working", since:500});
  const screen = view();
  assert.deepEqual(cards(screen), ["card-t3","card-t2","card-t1"]);
  docs.status = "idle";
  assert.deepEqual(cards(screen), ["card-t3","card-t2","card-t1"]);
  Object.assign(api, {status:"done", since:4000});
  assert.deepEqual(cards(screen), ["card-t3","card-t2","card-t1"]);
  click(screen,"card-t3");
  api.status = "idle";
  assert.deepEqual(cards(screen), ["card-t3","card-t2","card-t1"]);
  Object.assign(docs, {status:"working", since:5000});
  assert.deepEqual(cards(screen), ["card-t1","card-t3","card-t2"]);
});

test("idle cards use terminal timestamps as fallback and keep undated or unstarted agents last", () => {
  partyFixture();
  state.agents.forEach(a => Object.assign(a, {status:"idle", since:null}));
  state.agents[1].since = 2000;
  state.terminals[2].status_ms = 3000;
  const screen = view();
  assert.deepEqual(cards(screen), ["card-t3","card-t2","card-t1"]);
  state.agents[2].since = 2000;
  assert.deepEqual(cards(screen), ["card-t2","card-t3","card-t1"]);
  state.agents[0].since = 4000;
  state.terminals[0].turn = 0;
  assert.deepEqual(cards(screen), ["card-t2","card-t3","card-t1"]);
});

test("compact Spaces and the live roster stay independent, including folded unpinned Spaces", async () => {
  partyFixture();
  const screen = view();
  assert.ok(!part(screen,"t:t2"), "Spaces starts flat");
  assert.deepEqual(cards(screen), ["card-t2","card-t3","card-t1"]);
  assert.ok(texts(part(screen,"card-t2")).includes("Beta"));
  assert.ok(texts(part(screen,"card-t2")).includes("Tests"));
  assert.ok(texts(screen.render()).includes("작업 중 1"));
  assert.ok(texts(screen.render()).includes("요청중 1"));
  click(screen,"pin-s:s1"); click(screen,"fold-other-spaces");
  assert.ok(!part(screen,"s:s2"));
  click(screen,"card-t2");
  assert.deepEqual(state.calls.slice(-2),[["space.select",{id:"s2"}],["pane.focus",{terminal:"t2"}]]);
  state.data = {nodes:[{id:"helper",parent:"session-t2",status:"working"}],detail:[]};
  screen.poll(cx); await flush();
  assert.ok(texts(screen.render()).includes("서브 1"));
  assert.ok(texts(screen.render()).includes("작업 중 1"));
  state.agents[0].status = "working";
  state.agents[1].status = "done";
  assert.deepEqual(cards(screen), ["card-t1","card-t3","card-t2"]);
  click(screen,"active-only");
  assert.deepEqual(cards(screen), ["card-t1","card-t3","card-t2"], "helper still running");
  state.data.nodes = [];
  screen.poll(cx); await flush();
  assert.deepEqual(cards(screen), ["card-t1","card-t3"]);
  click(screen,"fold-other-spaces"); click(screen,"toggle-s:s2");
  assert.ok(part(screen,"t:t2"));
  assert.ok(!elements(part(screen,"space-tree")).some(el => el.svgPath));
});

test("stale agent links cannot jump to a recycled terminal, pane-less agents preview", () => {
  partyFixture();
  state.terminals.push({address:"kid",state:"live",parent:"t1",program:{agent:true},status:"working"});
  const screen = view();
  click(screen,"card-kid");
  assert.deepEqual(state.calls.slice(-2), [["space.select",{id:"s1"}],["terminal.peek",{terminal:"kid"}]]);
  const old = part(screen,"card-t1");
  state.terminals[0].labels["agent-browser.session"] = JSON.stringify(["codex","","changed"]);
  state.calls = [];
  old.click({},cx);
  assert.deepEqual(state.calls,[]);
  state.terminals[0].state = "exited";
  assert.ok(!part(screen,"card-t1"));
});

test("a saved portrait belongs to one agent and follows it on the next launch", async t => {
  partyFixture();
  const screen = view();
  const portrait = id => elements(part(screen,"profile-" + id)).find(el => el.imagePath).imagePath;
  const other = portrait("t2");
  click(screen,"customize-t1");
  const editor = view(state.calls.at(-1)[1].props);
  editor.form.name.set("루나");
  click(editor,"portrait-fox");
  click(editor,"save-character");
  assert.ok(texts(part(screen,"card-t1")).includes("루나"));
  assert.match(portrait("t1"), /fox\.svg$/);
  assert.equal(portrait("t2"), other);
  const launcher = view({mode:"launch",spaceId:"s2"});
  const saved = elements(launcher.render()).find(el => el.identifier?.startsWith("summon-"));
  assert.ok(texts(saved).includes("루나"));
  saved.click({},cx);
  const [action,args] = state.calls.at(-1);
  assert.equal(action, "tab.new");
  assert.equal(args.space, "s2");
  const hero = args.argv.at(-1);
  assert.match(hero,/^[a-f0-9]+$/);
  state.terminals[1].labels["agent-browser.character"] = hero;
  assert.ok(texts(part(screen,"card-t2")).includes("루나"));
  state.picked = ["/fixture/icon.png"];
  state.exec = () => ({code:0,stdout:JSON.stringify({path:"data/agent-browser/portraits/" + "a".repeat(64) + ".png"})});
  t.after(() => { delete state.exec; delete state.picked; });
  click(screen,"customize-t1");
  const edit = view(state.calls.at(-1)[1].props);
  click(edit,"pick-portrait"); await flush();
  click(edit,"save-character");
  assert.match(portrait("t1"), /portraits\/[a-f0-9]{64}\.png$/);
  assert.equal(portrait("t2"), portrait("t1"));
});

test("token totals level a character once across refresh, restart, and session resume", async () => {
  partyFixture();
  const screen = view();
  state.data.totalTokens = 100000;
  screen.poll(cx); await flush();
  assert.ok(texts(part(screen, "card-t1")).includes("Lv.2"));
  click(screen,"customize-t1");
  const edit = view(state.calls.at(-1)[1].props);
  edit.form.name.set("루나");
  click(edit,"save-character");
  const launcher = view({mode:"launch",spaceId:"s2"});
  elements(launcher.render()).find(el => el.identifier?.startsWith("summon-")).click({},cx);
  const id = state.calls.at(-1)[1].argv.at(-1);
  state.terminals[0].labels["agent-browser.character"] = id;
  state.data.totalTokens = 50000;
  const resumed = view();
  resumed.poll(cx); await flush();
  assert.ok(texts(part(resumed, "card-t1")).includes("Lv.2"));
  state.data.totalTokens = 100000;
  for (let i=0; i<4; i++) { resumed.poll(cx); await flush(); }
  assert.ok(texts(part(resumed, "card-t1")).includes("Lv.2"));
  state.terminals[0].labels["agent-browser.session"] = JSON.stringify(["codex","","new"]);
  state.data.totalTokens = 300000;
  resumed.poll(cx); await flush();
  assert.ok(texts(part(resumed, "card-t1")).includes("Lv.3"));
  delete state.data.totalTokens;
  resumed.poll(cx); await flush();
  assert.ok(texts(part(resumed, "card-t1")).includes("Lv.3"));
});

test("usage reads are requested for a connected agent, then throttled until a status change", async () => {
  partyFixture();
  const screen = view();
  const queries = () => state.calls.filter(([cmd,args]) => cmd==="python3" && args[3]==="session-t2");
  screen.poll(cx); await flush();
  assert.equal(queries().at(-1)[1].at(-1),"usage");
  screen.poll(cx); await flush();
  assert.equal(queries().length,2);
  assert.notEqual(queries().at(-1)[1].at(-1),"usage");
  state.agents[1].status = "done";
  screen.poll(cx); await flush();
  assert.equal(queries().at(-1)[1].at(-1),"usage");
});

test("all selectable portraits resolve to packaged mod images", async () => {
  const {readFile} = await import("node:fs/promises");
  const {portraits,portrait} = await import("../mods/agent-browser/characters.js");
  for (const key of Object.keys(portraits)) {
    const file = new URL("../" + portrait(key,38).imagePath,import.meta.url);
    assert.ok((await readFile(file)).length > 0);
  }
});

test("Space stays ahead of the task title and the live agent name for narrow sidebars", () => {
  partyFixture();
  state.agents[1].title = "Long task ".repeat(15);
  const labels = texts(part(view(),"card-t2"));
  assert.equal(labels[0], "Beta");
  assert.ok(labels.includes("Codex"));
  assert.ok(labels.includes(state.agents[1].title));
});

test("activity-only keeps the header in place and exposes an empty running count", () => {
  partyFixture();
  state.agents.forEach(a => a.status = "idle");
  const screen = view();
  click(screen,"active-only");
  assert.deepEqual(cards(screen),[]);
  assert.ok(texts(screen.render()).includes("작업 중 0"));
  assert.ok(part(screen,"agent-party"));
  click(screen,"active-only");
  assert.equal(cards(screen).length,3);
});

test("customize a new character before launching it and edit it without a live terminal", () => {
  partyFixture();
  const manager = view({mode:"profiles"});
  click(manager, "new-character-codex");
  let editor = view(state.calls.at(-1)[1].props);
  editor.form.name.set("모카");
  click(editor,"portrait-owl"); click(editor,"save-character");
  const managerAgain = view({mode:"profiles"});
  const saved = elements(managerAgain.render()).find(el => el.identifier?.startsWith("edit-character-"));
  assert.ok(texts(saved).includes("모카"));
  saved.click({},cx);
  editor = view(state.calls.at(-1)[1].props);
  editor.form.name.set("리뷰"); click(editor,"save-character");
  const launch = view({mode:"launch",spaceId:"s2"});
  assert.ok(texts(launch.render()).includes("리뷰"));
  assert.ok(!texts(launch.render()).includes("모카"));
  assert.equal(elements(launch.render()).filter(el => el.imagePath?.endsWith("/owl.svg")).length,1);
});

test("fresh agents get distinct portraits until the available set is exhausted", async () => {
  partyFixture();
  for (let i=0; i<3; i++) state.terminals[i].labels["agent-browser.session"] = JSON.stringify(["codex","","session-"+(i*6+11)]);
  const screen = view();
  screen.poll(cx); await flush();
  const images = screen => elements(screen.render()).filter(el=>el.imagePath).map(el=>el.imagePath);
  assert.equal(new Set(images(screen)).size,3);
  assert.deepEqual(images(view()),images(screen));
});

test("Codex file fallback stays off until enabled and changes take effect at the next poll", async () => {
  partyFixture();
  const screen = view();
  const manager = view({mode:"profiles"});
  const query = () => state.calls.filter(([cmd,args]) => cmd==="python3" && args[3]==="session-t2").at(-1)[1];
  screen.poll(cx); await flush();
  assert.equal(query().at(-1),"usage");
  click(manager,"local-usage");
  screen.poll(cx); await flush();
  assert.equal(query().at(-1),"local-usage");
  click(manager,"local-usage");
  screen.poll(cx); await flush();
  assert.equal(query().at(-1),"usage");
});

const pastId = "019afa0a-dc76-778a-b222-f975dd12ec30";
const past = {id:pastId,title:"Release",cwd:"/work/Beta",branch:"feature/cards",updatedAt:1000000,prompt:"검증을 실행해줘"};

test("on-demand history searches paginated sessions and resumes a saved character in its project",async () => {
  partyFixture();
  state.spaces[1].folder = past.cwd;
  state.terminals[1].labels["agent-browser.session"] = JSON.stringify(["codex","",pastId]);
  const sidebar = view();
  click(sidebar,"customize-t2");
  const edit = view(state.calls.at(-1)[1].props);
  edit.form.name.set("미루");
  click(edit,"save-character");
  state.terminals[1].state = "exited";
  assert.equal(state.calls.filter(([,args])=>args?.[1] === "history").length,0);
  state.data = {sessions:[],cursor:"next"};
  click(sidebar,"history");
  const screen = view(state.calls.at(-1)[1].props);
  await flush();
  state.data = {sessions:[past, past, {...past,id:"--help"}],cursor:null};
  click(screen,"history-more"); await flush();
  assert.equal(state.calls.at(-1)[1].at(-1),"next");
  const rows = () => elements(screen.render()).filter(el=>el.identifier?.startsWith("resume-"));
  for (const term of ["RELEASE","검증","beta","cards","미루"]) {
    screen.history.query.set(term);
    assert.equal(rows().length,1,term);
  }
  screen.history.query.set("other");
  assert.equal(rows().length,0);
  screen.history.query.set("");
  click(screen,"resume-"+pastId);
  const [action,args] = state.calls.at(-1);
  assert.equal(action,"tab.new");
  assert.equal(args.space,"s2");
  assert.equal(args.folder,past.cwd);
  assert.deepEqual(JSON.parse(args.argv[5]),["codex","resume",pastId]);
  assert.equal(args.name,"미루");
  assert.ok(!JSON.stringify(state.shared).includes("검증을 실행해줘"));
});

test("history rechecks live sessions at click time and avoids duplicate or disabled launches",async () => {
  partyFixture();
  state.data = {sessions:[past]};
  const screen = view({mode:"history"}); await flush();
  const resume = part(screen,"resume-"+pastId);
  assert.ok(resume);
  state.terminals[1].labels["agent-browser.session"] = JSON.stringify(["codex","",pastId]);
  resume.click({},cx);
  assert.deepEqual(state.calls.slice(-2), [["space.select",{id:"s2"}],["pane.focus",{terminal:"t2"}]]);
  state.terminals[1].state = "exited";
  state.shared[key] = [{id:"codex",adapter:"codex",enabled:false,argv:["codex"]}];
  state.calls = [];
  resume.click({},cx);
  assert.deepEqual(state.calls,[]);
});

test("Claude history opens an absent local project as a new Space and skips missing folders",async () => {
  partyFixture();
  state.spaces[0].machine = "remote";
  state.spaces[0].folder = past.cwd;
  state.shared[key] = [{id:"cc",name:"Claude",adapter:"claude",argv:["claude","--model","sonnet"],enabled:true}];
  const missing = pastId.replace(/0$/,"1");
  state.data = {sessions:[past,{...past,id:missing,available:false}]};
  const screen = view({mode:"history"}); await flush();
  assert.ok(!part(screen,"resume-"+missing));
  click(screen,"resume-"+pastId);
  const [action,args] = state.calls.at(-1);
  assert.equal(action,"space.new");
  assert.equal(args.folder,past.cwd);
  assert.deepEqual(JSON.parse(args.argv[5]),["claude","--model","sonnet","--resume",pastId]);
});

test("history search continues beyond a page with no matches and stops at the next result",async t => {
  partyFixture();
  state.data = {sessions:[],cursor:"before"};
  const screen = view({mode:"history"}); await flush();
  screen.history.query.set("검증");
  state.exec = (_cmd,args) => ({code:0,stdout:JSON.stringify(args.at(-1) === "before" ?
    {sessions:[],cursor:"older"} : {sessions:[past],cursor:"earlier"})});
  t.after(() => { delete state.exec; });
  click(screen,"history-more"); await flush();
  assert.ok(part(screen,"resume-"+pastId));
  assert.equal(state.calls.at(-1)[1].at(-1),"older");
});

test("closing the window stops a history search after the in-flight page",async () => {
  partyFixture();
  state.data = {sessions:[],cursor:"before"};
  const screen = view({mode:"history"}); await flush();
  screen.history.query.set("missing");
  state.data.cursor = "older";
  click(screen,"history-more");
  click(screen,"close");
  await flush();
  assert.equal(state.calls.at(-1)[1].at(-1),"before");
});

test("automatic session discovery covers folded local Spaces and leaves remote terminals and shells alone", async () => {
  partyFixture();
  state.spaces.push({id:"remote",name:"Other",machine:"remote"});
  state.agents.push({address:"remote/t55",space:"remote",app:"codex",status:"idle"});
  state.terminals.push({address:"remote/t55",state:"live"});
  // Claude Code typed into a shell: no hook ever names its session, so discovery links it.
  state.shared[key] = [{id:"codex",name:"Codex",adapter:"codex",argv:["codex"],enabled:true},
    {id:"cc",name:"Claude",adapter:"claude",argv:["claude"],enabled:true}];
  state.agents.push({address:"t4",space:"s1",app:"claude",status:"idle",title:"Plan"});
  state.terminals.push({address:"t4",state:"live"});
  for (const term of state.terminals) term.labels = {};
  const screen = view();
  click(screen,"pin-s:s1"); click(screen,"fold-other-spaces");
  const syncs = () => state.calls.filter(([cmd,args])=>cmd==="python3" && args[1]==="sync-codex");
  screen.poll(cx); await flush();
  assert.equal(syncs().length,1);
  assert.deepEqual(syncs()[0][1].slice(3).sort(),["t1","t2","t3"]);
  const claudeSyncs = () => state.calls.filter(([cmd,args])=>cmd==="python3" && args[1]==="sync-claude");
  assert.deepEqual(claudeSyncs().map(([,args]) => args.slice(2)),[["t4"]]);
  screen.poll(cx); await flush();
  assert.equal(syncs().length,1);
  assert.equal(claudeSyncs().length,1);
  state.terminals[1].labels["agent-browser.session"]=JSON.stringify(["codex","","connected",100]);
  state.data={nodes:[],detail:[],totalTokens:860000};
  screen.poll(cx); await flush();
  assert.ok(texts(part(screen,"card-t2")).includes("Lv.3"));
  // Linking keeps the portrait and start day the unlinked terminal already showed.
  const sessions = () => state.shared["agent-browser.characters.v1"].sessions;
  const before = Object.entries(sessions()).find(([k]) => k.startsWith('["terminal","t4"'))[1];
  state.terminals.find(t => t.address === "t4").labels["agent-browser.session"]=JSON.stringify(["claude","","claude-session",200]);
  screen.poll(cx); await flush();
  const after = sessions()[JSON.stringify(["claude","","claude-session"])];
  assert.deepEqual([after.avatar, after.since, after.tokens], [before.avatar, before.since, 860000]);
});

test("each model is a weapon: rarer for stronger models, enhanced by reasoning effort", async () => {
  const {weaponOf, modelName, tierOf} = await import("../mods/agent-browser/weapons.js");
  assert.deepEqual(["claude-fable-5-2","claude-mythos-5","gpt-6.3-astra","claude-opus-5-5","gpt-6.1-sol","claude-sonnet-5-5",
    "gpt-5.6-terra","claude-haiku-5-5","gpt-6-luna","gpt-5-mini","gpt-5-nano","gpt-5","codex-auto-review","llama-4"].map(tierOf),
    [5,5,5,4,4,3,3,2,2,2,1,3,1,1]);
  assert.equal(tierOf(""),0);
  assert.equal(modelName("claude-opus-5-5"),"Opus 5.5");
  assert.equal(modelName("claude-3-5-sonnet-20241022"),"Sonnet 3.5");
  assert.equal(modelName("claude-fable-5-2[1m]"),"Fable 5.2");
  assert.equal(modelName("gpt-6.3-astra"),"GPT-6.3 Astra");
  assert.equal(modelName("o4-mini"),"o4-mini");
  const legendary = weaponOf({id:"claude-fable-5-2",effort:"high"});
  assert.deepEqual([legendary.weapon,legendary.label,legendary.plus,legendary.title,legendary.effort],["별빛 성검","전설",3,"별빛 성검 +3","높음"]);
  assert.equal(legendary.path,"mods/agent-browser/icons/weapons/starblade.svg");
  assert.equal(weaponOf({id:"gpt-6-luna"}).title,"강철 단검");
  assert.equal(weaponOf({id:"x",effort:"warp"}).plus,null);
  assert.equal(weaponOf(null),null);
  assert.equal(weaponOf({id:""}),null);
});

test("the card, the Space tree and the preview show the weapon of the model in use", async () => {
  partyFixture();
  state.data = {nodes:[],detail:[],model:{id:"claude-opus-5-5",effort:"xhigh"}};
  const screen = view();
  click(screen,"pin-s:s1");
  screen.poll(cx); await flush();
  const tag = part(screen,"weapon-card-t1");
  assert.ok(tag, "the party card carries the weapon");
  assert.equal(tag.items[0].svgPath,"mods/agent-browser/icons/weapons/axe.svg");
  assert.ok(texts(tag).includes("Opus 5.5 +4"));
  const hover = texts(part(screen,"preview-t1").panel).join(" ");
  assert.ok(hover.includes("룬 전투도끼 +4") && hover.includes("영웅") && hover.includes("추론 매우 높음") && hover.includes("claude-opus-5-5"), hover);
  const tree = treeView();
  tree.poll(cx); await flush();
  assert.ok(texts(part(tree,"weapon-t:t1")).includes("Opus 5.5 +4"), "the Space tree row names the model too");
  // The portrait opens the profile window with the model it wields.
  click(screen,"profile-t1");
  const opened = state.calls.at(-1)[1].props;
  assert.deepEqual([opened.mode, opened.model, opened.hero.name], ["profile", {id:"claude-opus-5-5",effort:"xhigh"}, "Codex"]);
  delete state.shared["agent-browser.tree.v1"];
  // A session that has not answered yet shows no weapon rather than a guess.
  state.data = {nodes:[],detail:[]};
  const fresh = view();
  fresh.poll(cx); await flush();
  assert.equal(part(fresh,"weapon-card-t1"),undefined);
});
