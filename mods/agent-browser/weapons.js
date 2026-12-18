// The model an agent runs is its weapon: a stronger model draws a rarer weapon,
// and a higher reasoning effort shows as an enhancement level (+N).
// Pure logic: no herdr imports, so the tests can load it directly.

export const TIERS = [
  null,
  {id:"common", label:"일반", weapon:"나무 몽둥이", icon:"club", color:"#9aa3ad"},
  {id:"uncommon", label:"고급", weapon:"강철 단검", icon:"dagger", color:"#4fbf6a"},
  {id:"rare", label:"희귀", weapon:"기사의 장검", icon:"sword", color:"#4a90f0"},
  {id:"epic", label:"영웅", weapon:"룬 전투도끼", icon:"axe", color:"#b06cf0"},
  {id:"legendary", label:"전설", weapon:"별빛 성검", icon:"starblade", color:"#f2a33a"},
];

// First match wins. Families are ranked by what their makers say they are for:
// the frontier model of a line is legendary, the everyday workhorse epic,
// the balanced one rare and the fast, cheap one uncommon.
const RULES = [
  [/fable|mythos/, 5], [/astra/, 5],
  [/opus/, 4], [/(^|[-_.])sol($|[-_.])/, 4], [/(^|[-_.])pro($|[-_.])/, 4],
  [/sonnet/, 3], [/terra/, 3],
  [/haiku/, 2], [/luna/, 2], [/(^|[-_.])mini($|[-_.])/, 2],
  [/(^|[-_.])nano($|[-_.])/, 1],
  [/^gpt-|^o\d/, 3],
];

const EFFORT = {none:0, minimal:0, low:1, medium:2, high:3, xhigh:4, max:5, ultra:6};
const EFFORT_LABEL = {none:"없음", minimal:"최소", low:"낮음", medium:"보통", high:"높음", xhigh:"매우 높음", max:"최대", ultra:"울트라"};

const cap = word => word ? word[0].toUpperCase() + word.slice(1) : "";

// "claude-opus-5-5" → "Opus 5.5", "gpt-6.3-astra" → "GPT-6.3 Astra".
export function modelName(id) {
  const plain = String(id).toLowerCase().replace(/\[[^\]]*\]$/, "").replace(/-\d{8}$/, "");
  if (plain.startsWith("claude-")) {
    const parts = plain.slice(7).split("-");
    const family = parts.filter(p => /^[a-z]+$/.test(p)).map(cap).join(" ");
    const version = parts.filter(p => /^\d+$/.test(p)).join(".");
    return [family, version].filter(Boolean).join(" ") || String(id);
  }
  const gpt = /^gpt-([\d.]+)(?:-(.+))?$/.exec(plain);
  if (gpt) return "GPT-" + gpt[1] + (gpt[2] ? " " + gpt[2].split("-").map(cap).join(" ") : "");
  return String(id);
}

export function tierOf(id) {
  const plain = String(id || "").toLowerCase();
  if (!plain) return 0;
  for (const [pattern, tier] of RULES) if (pattern.test(plain)) return tier;
  return 1;
}

// null when the session has not said which model it uses yet.
export function weaponOf(model) {
  if (!model || typeof model.id !== "string" || !model.id) return null;
  const tier = TIERS[tierOf(model.id)];
  const effort = typeof model.effort === "string" ? model.effort.toLowerCase() : "";
  const plus = Object.hasOwn(EFFORT, effort) ? EFFORT[effort] : null;
  return {
    ...tier, model:model.id, name:modelName(model.id), plus,
    effort: effort ? EFFORT_LABEL[effort] || effort : "",
    title: tier.weapon + (plus ? " +" + plus : ""),
    path: "mods/agent-browser/icons/weapons/" + tier.icon + ".svg",
  };
}
