// Top Navigator: buttons the installer adds to a private copy of the layout's tab bar, beside
// Files and Changes. The copy calls topNav(<its own mod name>) once per render.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, run, theme } from "herdr";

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
  if (icon) el.child(svg(icon).size(14));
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

export function topNav(mod) {
  return h_flex().id("top-nav").h_full().flex_none().items_center().gap(3).children(panelButtons(mod));
}
