import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, openOverlay, props, closeOverlay, shared, appHome, run } from "herdr";
import { defaultProfiles } from "./model.js";

export const storeKey = "agent-browser.providers.v1";
export const usageKey = "agent-browser.codex-local-usage.v1";
export const profiles = () => shared(storeKey) ?? defaultProfiles;
export const text = (value, size = 12) => div().text_size(size).child(String(value));
export const hint = value => text(value, 11.5).text_color(theme().muted);
export const line = () => h_flex().w_full().items_center().gap(6);
export const column = () => v_flex().size_full().min_h(0).p(10).gap(6).text_color(theme().foreground);
export function button(id, title, action, help = title) {
  const t = theme();
  return div().id(id).px(6).py(3).rounded(4).cursor_pointer().text_size(12)
    .text_color(t.accent).hover(s => s.bg(t.hover)).tooltip(help).on_click(action).child(title);
}
export function open(mode, data = {}) {
  const wide = ["detail","profile","history"].includes(mode);
  openOverlay({mod:"agent-browser", kind:"dialog", width:wide ? 650 : 450,
    height: mode === "profile" ? 600 : wide ? 470 : 390, props:{...data, mode}});
}
export const close = () => closeOverlay(props().overlay);
// The changed-files browser is a window: it stays open beside the terminals while you work.
export const filesWindow = {mod:"agent-browser", kind:"window", key:"agent-browser.files", width:960, height:600};
export const openFiles = terminal => openOverlay({...filesWindow, props:{mode:"files", terminal:terminal || null}});

// appHome() stays on the host, so a drive letter or UNC prefix means Windows.
// There the python.org and Store installs provide `python`, not `python3`.
const drive = /^(?:[A-Za-z]:[\\/]|\\\\)/;
export const absolute = path => typeof path === "string" && (path.startsWith("/") || drive.test(path));
export const python = () => drive.test(appHome()) ? "python" : "python3";
export const basename = path =>
  (drive.test(path) ? path.split(/[\\/]/) : path.split("/")).filter(Boolean).pop() || "/";
// Windows folders compare without case or separator style.
export const folderKey = path => !path ? "" : drive.test(path)
  ? path.replace(/\\/g,"/").replace(/\/+$/,"").toLowerCase()
  : path.replace(/\/+$/,"") || "/";

export function launchArgs(profile, hero, argv = profile.argv) {
  const args = [python(), appHome() + "/mods/agent-browser/bridge.py",
    "launch", profile.id, profile.adapter, JSON.stringify(argv)];
  if (hero?.id) args.push(hero.id);
  return args;
}

export function focusRow(space, row) {
  const selected = run("space.select",{id:space.id});
  if (selected?.error) return selected;
  return run(row.hasPane ? "pane.focus" : "terminal.peek", {terminal:row.address});
}
