// Top Navigator: buttons the installer adds to a private copy of the layout's tab bar, beside
// Files and Changes. The copy calls topNav(<its own mod name>) once per render.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, layout, run, theme } from "herdr";

// Panels other Herdr Mods dock in the side panel's stack; a button shows for each one present.
const PANELS = [["run-configs", "Run", "run.svg", "Run Configurations"], ["db-browser", "DB", "db.svg", "DB Browser"]];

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
    .hover(s => s.bg(t.hover)).tooltip(tip).on_mouse_down("left", stop).on_click(action);
  // An icon is a path to an svg, or an element of its own.
  if (icon) el.child(typeof icon === "string" ? svg(icon).size(14) : icon);
  return el.child(label);
}

export function panelButtons(mod) {
  const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
  if (!body || body.type !== "stack") return [];
  const present = new Set((body.children ?? []).map(child => child.id));
  return PANELS.filter(([id]) => present.has(id)).map(([id, label, icon, title]) => {
    const on = Boolean(panel && !panel.hidden && body.active === id);
    return navButton(`nav-panel-${id}`, label, `mods/${mod}/${icon}`, on ? title + " 닫기" : title + " 열기", on, () => {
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

export function topNav(mod) {
  return h_flex().id("top-nav").h_full().flex_none().items_center().gap(3)
    .children(attention()).children(panelButtons(mod));
}
