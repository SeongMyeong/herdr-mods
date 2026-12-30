// Token Dashboard's pure logic: tokens.py's summary in, what the panel shows out. No herdr or gpui
// imports, so `node --test` runs it.

export const PERIODS = [["today", "오늘"], ["week", "7일"], ["month", "30일"]];
export const TOOLS = { claude: "Claude", codex: "Codex" };

// 1234 -> "1.2K", 2500000 -> "2.5M": a short count for a narrow panel.
export function compact(n) {
  const value = Number(n) || 0;
  for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
    if (value >= size) {
      const short = value / size;
      return (short >= 100 ? Math.round(short) : Math.round(short * 10) / 10) + unit;
    }
  }
  return String(Math.round(value));
}

export const total = b => (b?.input ?? 0) + (b?.output ?? 0) + (b?.cacheRead ?? 0) + (b?.cacheWrite ?? 0);

export function ago(ms, now = Date.now()) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const minutes = Math.max(0, Math.round((now - ms) / 60000));
  if (minutes < 1) return "방금";
  if (minutes < 60) return minutes + "분 전";
  if (minutes < 60 * 24) return Math.floor(minutes / 60) + "시간 전";
  return Math.floor(minutes / 60 / 24) + "일 전";
}

// The period's projects, those that used tokens in it, the most first. Two projects with one
// folder name are told apart by their parent folder.
export function rows(summary, period) {
  const listed = (summary?.projects ?? []).filter(p => p.periods?.[period]?.messages > 0);
  const names = {};
  for (const p of listed) names[p.name] = (names[p.name] ?? 0) + 1;
  return listed
    .map(p => {
      const parts = String(p.root).split(/[\\/]/).filter(Boolean);
      const name = names[p.name] > 1 && parts.length > 1 ? parts.slice(-2).join("/") : p.name;
      return { ...p, name, usage: p.periods[period], sum: total(p.periods[period]), last: p.last * 1000 };
    })
    .sort((a, b) => b.sum - a.sum || b.last - a.last);
}

// A rate-limit window as its row shows it: "5시간", "7일", "30일".
export function windowName(tag) {
  const m = /^(\d+)([hdwm])$/.exec(String(tag));
  if (!m) return String(tag);
  return m[1] + { h: "시간", d: "일", w: "주", m: "분" }[m[2]];
}

// "4h 47m" -> "4시간 47분 후 초기화"
export function resetText(resetIn) {
  if (!resetIn) return "";
  const korean = String(resetIn).replace(/(\d+)d/, "$1일").replace(/(\d+)h/, "$1시간").replace(/(\d+)m/, "$1분");
  return korean + " 후 초기화";
}

// How full a bar of the part left is, and its tone: plenty, getting low, almost out.
export const tone = left => (left > 50 ? "good" : left > 20 ? "low" : "out");
