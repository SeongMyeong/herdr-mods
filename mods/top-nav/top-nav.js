// Top Navigator: buttons the installer adds to a private copy of the layout's tab bar, beside
// Files and Changes. The copy calls topNav(<its own mod name>) once per render.
import { div, svg } from "gpui-kit";
import { HoverCard, h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, exec, layout, readTextFile, run, theme, window } from "herdr";

// Panels docked in the side panel's stack: other Herdr Mods', and Herdr's own Git panel that the
// installer adds. A button shows for each one present. Icons without a folder are Top Navigator's.
const PANELS = [["run-configs", "Run", "run.svg", "Run Configurations"], ["db-browser", "DB", "db.svg", "DB Browser"],
  ["git-panel", "Git", "mods/git-panel/graph.svg", "Git (브랜치 · 기록 · 커밋)"],
  ["token-dashboard", "토큰", "mods/token-dashboard/tokens.svg", "토큰 대시보드 (프로젝트별 사용량 · 잔여량)"]];

function find(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const stop = (_e, cx) => cx.stop_propagation();

// Looks like the bar's own Files and Changes buttons; a press on it never drags the window.
export function navButton(id, label, icon, tip, on, action) {
  const t = theme();
  const el = h_flex().id(id).h(26).px(8).gap(5).flex_none().items_center().rounded(6).text_size(12)
    .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
    .hover(s => s.bg(t.hover)).on_mouse_down("left", stop).on_click(action);
  if (tip) el.tooltip(tip);
  // An icon is a path to an svg, or an element of its own.
  if (icon) el.child(typeof icon === "string" ? svg(icon).size(14) : icon);
  return el.child(label);
}

export function panelButtons(mod) {
  const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
  if (!body || body.type !== "stack") return [];
  // By the mod a block shows: the installer renames a block whose id is taken.
  const blocks = new Map((body.children ?? []).map(child => [child.content?.mod, child.id]));
  return PANELS.filter(([name]) => blocks.has(name)).map(([name, label, icon, title]) => {
    const id = blocks.get(name);
    const on = Boolean(panel && !panel.hidden && body.active === id);
    const path = icon.includes("/") ? icon : `mods/${mod}/${icon}`;
    return navButton(`nav-panel-${name}`, label, path, on ? title + " 닫기" : title + " 열기", on, () => {
      if (on) run("layout.hide", {id:"panel"});
      else { run("layout.select", {stack:"panel-body", child:id}); run("layout.show", {id:"panel"}); }
    });
  });
}

// Agents waiting on you, longest first: those asking for an answer or approval, and those that
// finished while you weren't looking. A click goes to the next one in turn.
const WAITING = [["blocked", "응답", "답을 기다리는 에이전트", "blocked"], ["done", "완료", "끝났지만 아직 안 본 에이전트", "done"]];
const turns = {};

function waited(since, now = Date.now()) {
  if (!Number.isFinite(since)) return "";
  const minutes = Math.max(0, Math.round((now - since) / 60000));
  return minutes < 1 ? "방금" : minutes < 60 ? minutes + "분째" : Math.floor(minutes / 60) + "시간째";
}

export function attention() {
  const t = theme(), all = agents();
  return WAITING.map(([status, label, title, tone]) => {
    const list = all.filter(a => a.status === status).sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity));
    if (!list.length) return null;
    const tip = title + "\n" + list.map(a => [a.space_name, a.pane_name || a.title || a.tab_name, waited(a.since)]
      .filter(Boolean).join(" · ")).join("\n") + "\n눌러서 " + (list.length > 1 ? "차례로 " : "") + "이동";
    const dot = div().size(7).rounded(4).flex_none().bg(t[tone]);
    return navButton(`nav-${status}`, label + " " + list.length, dot, tip, false, () => {
      const next = list[(turns[status] = ((turns[status] ?? -1) + 1)) % list.length];
      run("pane.focus", {pane:next.pane});
    }).text_color(t[tone]);
  }).filter(Boolean);
}

// Servers the terminals run, from Agent Ports' helper when it is installed (install.py --features
// agent-ports). Read every PORTS_MS while the bar draws; nothing shows without the helper.
const PORTS_MS = 10000;
export const servers = {list:[], at:0, busy:false};
const drive = /^[A-Za-z]:[\\/]/;
const python = () => drive.test(appHome()) ? "python" : "python3";

export function pollServers(cx) {
  if (!cx?.spawn || servers.busy || checking() || Date.now() - servers.at < PORTS_MS) return;
  servers.busy = true;
  cx.spawn(async cx => {
    let list = [];
    try {
      const script = appHome() + "/mods/agent-ports/ports.py";
      if (await readTextFile(script) != null) {
        const r = await exec(python(), [script, "terminals"], {timeout:20000});
        if (r.code === 0) list = JSON.parse(r.stdout);
      }
    } catch { /* No helper, or it failed: no servers. */ }
    const changed = JSON.stringify(list) !== JSON.stringify(servers.list);
    Object.assign(servers, {list:Array.isArray(list) ? list : [], at:Date.now(), busy:false});
    if (changed) cx.notify();
    // Come back even if nothing else redraws the bar.
    cx.timer?.after?.(PORTS_MS + 50, cx => cx.notify());
  });
}

async function openUrl(url) {
  const platform = window()?.platform;
  try {
    if (platform === "macos") await exec("open", [url]);
    else if (platform === "windows") await exec("explorer.exe", [url]);
    else await exec("xdg-open", [url]);
  } catch { /* No browser to hand it to. */ }
}

const tail = path => (path || "").split(/[\\/]/).filter(Boolean).slice(-2).join("/");

export function serverButton(mod) {
  const list = servers.list;
  if (!list.length) return null;
  const t = theme();
  const rows = list.map(item => {
    const url = "http://" + (item.host || "localhost") + ":" + item.port;
    return h_flex().id(`nav-server-${item.address}-${item.port}`).w_full().h(28).px(8).gap(8).items_center().rounded(5)
      .hover(s => s.bg(t.hover)).tooltip(url + " 브라우저로 열기").on_mouse_down("left", stop)
      .on_click((_e, cx) => cx.spawn(async () => openUrl(url)))
      .child(div().w(52).flex_none().text_size(12).font_semibold().text_color(t.accent).child(":" + item.port))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(item.title || tail(item.cwd) || item.address))
      .child(h_flex().id(`nav-server-go-${item.address}-${item.port}`).h(22).px(6).flex_none().items_center().rounded(4)
        .text_size(11).text_color(t.muted).hover(s => s.bg(t.selected).text_color(t.foreground)).tooltip("이 서버를 실행한 터미널로 이동")
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.focus", {terminal:item.address}); }).child("터미널"));
  });
  const card = v_flex().id("nav-servers-card").w(300).p(6).gap(2).rounded(8).bg(t.popover ?? t.chrome).border_1().border_color(t.border)
    .child(div().px(8).pb(4).text_size(11).text_color(t.muted).child("터미널에서 실행 중인 서버 · 눌러서 열기"))
    .children(rows);
  const trigger = navButton("nav-servers", "서버 " + list.length, `mods/${mod}/server.svg`, null, false, () => {
    if (list.length === 1) openUrl("http://" + (list[0].host || "localhost") + ":" + list[0].port);
  });
  return HoverCard.new("nav-servers-hover").anchor("top_right").open_delay(150).close_delay(200).trigger(trigger).content(card);
}

export function topNav(mod, cx) {
  pollServers(cx);
  const server = serverButton(mod);
  return h_flex().id("top-nav").h_full().flex_none().items_center().gap(3)
    .children(attention()).when(Boolean(server), el => el.child(server)).children(panelButtons(mod));
}
