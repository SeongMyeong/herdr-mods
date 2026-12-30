import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";
import { state } from "./herdr-host.mjs";
import { compact, rows, resetText, tone, windowName } from "../mods/token-dashboard/model.js";

const host = new URL("./herdr-host.mjs", import.meta.url).href;
const loader = 'export function resolve(id,ctx,next){ if (["gpui-base","gpui-kit","herdr"].includes(id)) return {url:' + JSON.stringify(host) + ',shortCircuit:true}; return next(id,ctx); }';
register("data:text/javascript," + encodeURIComponent(loader));
const { default: TokenDashboard } = await import("../mods/token-dashboard/main.js");

const jobs = [];
const cx = {stop_propagation() {}, spawn(fn) { jobs.push(fn(cx)); }, notify() {}, timer: {every() {}}};
const flush = () => Promise.all(jobs.splice(0));
const elements = el => typeof el === "object" && el ? [el, ...el.items.flatMap(elements)] : [];
const texts = el => typeof el === "string" ? [el] : el.items.flatMap(texts);
const part = (view, id) => elements(view.render()).find(el => el.identifier === id);

const usage = (input, output, cacheRead, cacheWrite, messages) => ({input, output, cacheRead, cacheWrite, messages});
const none = usage(0, 0, 0, 0, 0);
const SUMMARY = {
  generatedAt: Date.now(),
  totals: {today: usage(5, 70, 1200, 30, 3), week: usage(9, 90, 2000, 40, 5), month: usage(9, 90, 2000, 40, 5)},
  projects: [
    {root: "/w/a/api", name: "api", last: 100, tools: ["claude"], periods: {today: usage(2, 20, 200, 10, 1), week: usage(2, 20, 200, 10, 1), month: usage(2, 20, 200, 10, 1)}},
    {root: "/w/b/api", name: "api", last: 200, tools: ["codex"], periods: {today: none, week: usage(4, 20, 800, 10, 2), month: usage(4, 20, 800, 10, 2)}},
    {root: "/w/shop", name: "shop", last: 300, tools: ["claude", "codex"], periods: {today: usage(3, 50, 1000, 20, 2), week: usage(3, 50, 1000, 20, 2), month: usage(3, 50, 1000, 20, 2)}},
  ],
  limits: {error: null, accounts: [{label: "Claude", plan: "Max", account: "", stale: false, note: "",
    windows: [{tag: "5h", left: 97, resetIn: "4h 47m"}, {tag: "7d", left: 15, resetIn: "2d 3h"}]}]},
};

test("counts and windows read short and in Korean", () => {
  assert.deepEqual([0, 999, 1234, 56789, 2500000, 123456789, 3.2e9].map(compact), ["0", "999", "1.2K", "56.8K", "2.5M", "123M", "3.2B"]);
  assert.deepEqual(["5h", "7d", "30d", "odd"].map(windowName), ["5시간", "7일", "30일", "odd"]);
  assert.equal(resetText("4h 47m"), "4시간 47분 후 초기화");
  assert.equal(resetText("2d 3h"), "2일 3시간 후 초기화");
  assert.equal(resetText(""), "");
  assert.deepEqual([80, 40, 10].map(tone), ["good", "low", "out"]);
});

test("a period lists the projects that used tokens in it, the most first, same names told apart", () => {
  assert.deepEqual(rows(SUMMARY, "today").map(p => p.name), ["shop", "api"], "a project with nothing today is left out");
  assert.deepEqual(rows(SUMMARY, "week").map(p => [p.name, p.sum]), [["shop", 1073], ["b/api", 834], ["a/api", 232]]);
});

test("the panel shows the windows left and switches the period", async () => {
  state.calls = [];
  state.exec = () => ({code: 0, stdout: JSON.stringify(SUMMARY)});
  const view = new TokenDashboard();
  view.init({}, cx);
  await flush();
  assert.deepEqual(state.calls[0].slice(0, 2), ["python3", ["/fixture/herdr/mods/token-dashboard/tokens.py", "summary", "/fixture/herdr"]]);
  const shown = texts(view.render());
  for (const text of ["잔여량", "Claude", "Max", "5시간", "97%", "4시간 47분 후 초기화", "7일", "15%", "합계", "shop", "IN 3", "OUT 50"]) {
    assert.ok(shown.includes(text), text);
  }
  assert.ok(!shown.includes("a/api") && !shown.includes("b/api"));
  part(view, "tokens-period-week").click({}, cx);
  const week = texts(view.render());
  assert.ok(week.includes("b/api") && week.includes("a/api"), "7 days adds the projects used earlier this week");
  assert.ok(part(view, "tokens-project-1").tip.startsWith("/w/b/api\nCodex\n마지막 사용 "), "the row's tooltip has its folder and tools");

  state.exec = () => ({code: 1, stdout: "", stderr: "boom"});
  part(view, "tokens-refresh").click({}, cx);
  await flush();
  assert.ok(texts(view.render()).includes("토큰 기록을 읽지 못했습니다: boom"));
  assert.ok(texts(view.render()).includes("shop"), "the last summary stays");
  state.exec = null;
});

test("without the usage helper the panel says why no windows show", async () => {
  state.exec = () => ({code: 0, stdout: JSON.stringify({...SUMMARY, limits: {error: "잔여량은 Herdr Agent Usage(usagebar)가 설치되어 있어야 보입니다.", accounts: []}})});
  const view = new TokenDashboard();
  view.init({}, cx);
  await flush();
  assert.ok(texts(view.render()).includes("잔여량은 Herdr Agent Usage(usagebar)가 설치되어 있어야 보입니다."));
  state.exec = null;
});
