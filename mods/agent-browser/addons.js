// Add-ons are installed on their own (install.py --features agent-diff, ...). Each is a folder of
// helpers beside this mod. Herdr confines JS imports to one mod, so the views stay here and light
// up once their helper is found; installing one later needs no restart.
import { appHome, checking, readTextFile } from "herdr";
import { python } from "./controls.js";

export const ADDONS = {"agent-diff":"diff.py", "agent-ports":"ports.py", "agent-conflicts":"conflicts.py"};
const PROBE_MS = 30000;
const found = new Map();
let probedAt = 0, probing = false;

export const addon = name => found.get(name) === true;
export const addonScript = name => appHome() + "/mods/" + name + "/" + ADDONS[name];
export const addonArgs = (name, args) => [addonScript(name), ...args];
export { python };

export function probeAddons(cx, force = false) {
  if (probing || checking() || (!force && Date.now() - probedAt < PROBE_MS)) return;
  probing = true;
  cx.spawn(async cx => {
    let changed = false;
    for (const name of Object.keys(ADDONS)) {
      let present = false;
      try { present = (await readTextFile(addonScript(name))) != null; } catch { /* not installed */ }
      if (found.get(name) !== present) { found.set(name, present); changed = true; }
    }
    probedAt = Date.now();
    probing = false;
    if (changed) cx.notify();
  });
}
