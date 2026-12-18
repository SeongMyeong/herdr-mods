// Remembers which agents were open, so they come back after Herdr or the computer restarts.
// An agent closed while Herdr keeps running is forgotten; one that vanished because Herdr
// itself stopped is resumed in its Space once per run of Herdr, the first time the sidebar
// polls. Reloading the mod or switching layouts within the same run resumes nothing.
import { appHome, exec, machines, notify, run, setShared, shared, spaces, terminals } from "herdr";
import { basename, folderKey, launchArgs, profiles, python } from "./controls.js";
import { book, character, collection } from "./characters.js";

export const lastKey = "agent-browser.last-agents.v1";
export const autoKey = "agent-browser.auto-resume.v1";
export const autoResume = () => shared(autoKey) !== false;
export const toggleAutoResume = () => setShared(autoKey, !autoResume());

const SETTLE = 2500;          // let Herdr restore its Spaces and terminals first
const GONE_AFTER = 15000;     // absent this long while Herdr runs: the user closed it
const SETTLE_MAX = 20000;     // wait at most this long for terminals to report what they run
const GRACE = 600000;         // a resumed agent may take a while to link its session again,
                              // longer while the window is hidden and nothing links it
const MAX_AGE = 7 * 86400000; // don't bring back week-old work
const LIMIT = 8;

const adapters = ["codex", "claude"];
const keyOf = (adapter, session) => adapter + ":" + session;
const recentlyResumed = (e, now) => Boolean(e.restoredAt) && now - e.restoredAt <= GRACE;
const ready = () => machines().some(m => m.name === null && m.layout === "ready");

function stored() {
  const value = shared(lastKey);
  return value && typeof value === "object" ? value : {};
}
function saved() {
  const {agents} = stored();
  return agents && typeof agents === "object" ? agents : {};
}
function save(agents, extra = {}) {
  const {checkedFor} = stored();
  setShared(lastKey, {agents, ...(checkedFor ? {checkedFor} : {}), ...extra});
}

// A terminal Herdr brings back after a reboot keeps its labels but runs a plain shell.
// Null: Herdr hasn't said yet what the terminal runs.
function running(row, adapter) {
  const program = row.term.program;
  if (!program) return null;
  if (program.shell) return false;
  return Boolean(program.agent) || [adapter, "claude", "codex"].includes(program.key);
}

// Before the one decision per run, every terminal must be known: one not yet listed, or
// not yet reporting its program, could be an agent that is still open, or one that isn't.
function settling(seen) {
  const tabs = spaces().some(s => !s.machine && s.tabs?.length);
  if (tabs && !terminals().some(t => !t.address.includes("/"))) return true;
  return seen.some(({row, space}) => space && !space.machine && row.session &&
    adapters.includes(row.profile?.adapter) && running(row, row.profile.adapter) === null);
}

// Root agents in local Spaces whose provider session is known.
function openAgents(seen) {
  const found = new Map();
  for (const {row, space} of seen) {
    if (!space || space.machine || !row.session || !adapters.includes(row.profile?.adapter)) continue;
    if (row.address.includes("/") || (row.term.state && row.term.state !== "live")) continue;
    if (running(row, row.profile.adapter) === false) continue;
    found.set(keyOf(row.profile.adapter, row.session), {
      adapter: row.profile.adapter, profileId: row.profile.id, session: row.session,
      cwd: row.cwd || space.folder || "", spaceId: space.id, folder: space.folder || "", spaceName: space.name || "",
    });
  }
  return found;
}

export class Restorer {
  constructor() {
    this.started = Date.now();
    this.absent = new Map();
    this.grace = new Map();
    this.checked = false;
    this.app = undefined;     // which run of Herdr this is; "" when it can't be told
  }

  // Ask once which run of Herdr this is, so a re-created sidebar doesn't resume again.
  identify(cx) {
    if (this.app !== undefined) return this.app !== null;
    this.app = null;
    cx.spawn(async () => {
      try {
        const r = await exec(python(), [appHome() + "/mods/agent-browser/bridge.py", "app-start"], {timeout: 15000});
        this.app = r.code === 0 ? String(JSON.parse(r.stdout).id || "") : "";
      } catch { this.app = ""; }
    });
    return false;
  }

  // Called on every sidebar poll with {row, space} for each agent row.
  track(seen, cx, now = Date.now()) {
    if (now - this.started < SETTLE || !ready() || !this.identify(cx)) return;
    if (!this.checked && now - this.started < SETTLE_MAX && settling(seen)) return;
    const open = openAgents(seen);
    const before = saved(), after = {};
    // Another sidebar, or this one before a reload, already settled this run of Herdr.
    if (!this.checked && this.app && stored().checkedFor === this.app) this.checked = true;
    // A run that can't be told from the last one: resuming could reopen what was just closed.
    if (!this.checked && !this.app) this.checked = true;
    if (!this.checked) {
      this.checked = true;
      // Nothing has watched these since Herdr started: they ended with Herdr, not by hand.
      const missing = Object.values(before).filter(e => !open.has(keyOf(e.adapter, e.session)) &&
        now - (e.seenAt || 0) < MAX_AGE && !recentlyResumed(e, now));
      const chosen = autoResume() ? missing.slice(0, LIMIT) : [];
      if (this.app) save(before, {checkedFor: this.app});
      if (chosen.length) this.restore(chosen, cx, now);
      const current = saved();
      for (const [key, e] of Object.entries(current)) {
        // Being resumed now, or by an earlier run moments ago: keep it until it links again.
        if (!open.has(key) && (this.grace.has(key) || recentlyResumed(e, now))) after[key] = e;
      }
    } else {
      for (const [key, e] of Object.entries(before)) {
        if (open.has(key)) continue;
        if ((this.grace.get(key) || 0) > now || recentlyResumed(e, now)) { after[key] = e; continue; }
        if (!this.absent.has(key)) this.absent.set(key, now);
        if (now - this.absent.get(key) < GONE_AFTER) after[key] = e;
      }
    }
    const latest = saved();
    for (const [key, e] of open) {
      this.absent.delete(key);
      this.grace.delete(key);
      const old = latest[key];
      // Write rarely: every setShared re-renders all mods. An hour-old stamp is fresh enough.
      const seenAt = old && now - old.seenAt < 3600000 ? old.seenAt : now;
      after[key] = {...e, seenAt};
    }
    if (JSON.stringify(after) !== JSON.stringify(latest)) save(after);
  }

  restore(entries, cx, now) {
    const agents = saved();
    for (const e of entries) {
      const key = keyOf(e.adapter, e.session);
      this.grace.set(key, now + GRACE);
      if (agents[key]) agents[key] = {...agents[key], restoredAt: now};
    }
    save(agents);
    cx.spawn(async () => {
      const done = [], failed = [];
      for (const e of entries) {
        try {
          const title = await this.launch(e);
          done.push(title);
        } catch (error) {
          failed.push(String(error.message || error));
          this.grace.delete(keyOf(e.adapter, e.session));
        }
      }
      if (done.length) notify({title: "지난 에이전트 " + done.length + "개를 다시 열었습니다", level: "success",
        body: done.join(", ").slice(0, 200), timeout: 8000});
      if (failed.length) notify({title: "에이전트 " + failed.length + "개를 다시 열지 못했습니다", level: "warning",
        body: failed[0].slice(0, 200), timeout: 10000});
    });
  }

  async launch(e) {
    const list = profiles().filter(p => p.enabled && p.adapter === e.adapter);
    const profile = list.find(p => p.id === e.profileId) || list[0];
    if (!profile) throw new Error((e.adapter === "codex" ? "Codex" : "Claude Code") + "가 AI 관리에서 꺼져 있습니다.");
    let cwd = e.cwd;
    if (e.adapter === "claude") {
      // Claude Code finds a conversation by the folder it was started in.
      const r = await exec(python(), [appHome() + "/mods/agent-browser/bridge.py", "session-cwd", "claude", e.session],
        {timeout: 10000});
      if (r.code !== 0) throw new Error((r.stderr || "세션 기록을 찾을 수 없습니다.").trim());
      const found = JSON.parse(r.stdout);
      // Two processes writing one conversation would interleave its transcript.
      if (found.active) throw new Error("이미 다른 곳에서 실행 중인 세션입니다.");
      // Claude Code looks a conversation up by the folder it started in: no other folder will do.
      if (!found.cwd) throw new Error("세션을 시작한 폴더가 없어 재개할 수 없습니다.");
      cwd = found.cwd;
    }
    if (!cwd) throw new Error("작업 폴더를 알 수 없습니다.");
    const data = book();
    const hero = character({session: e.session, profile, term: {}}, data, collection(data));
    const argv = launchArgs(profile, hero, [...profile.argv, e.adapter === "codex" ? "resume" : "--resume", e.session]);
    const local = spaces().filter(s => !s.machine);
    const space = local.find(s => s.id === e.spaceId) ||
      local.find(s => folderKey(s.folder) === folderKey(e.folder)) ||
      local.find(s => folderKey(s.folder) === folderKey(cwd));
    const result = space ? run("tab.new", {space: space.id, folder: cwd, name: hero.name, argv, focus: false}) :
      run("space.new", {folder: cwd, name: e.spaceName || basename(cwd), argv, focus: false});
    if (result?.error) throw new Error(result.error);
    return hero.name + (space ? " · " + (space.name || basename(cwd)) : "");
  }
}
