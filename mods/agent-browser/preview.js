import { svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { terminalRows, theme } from "herdr";
import { hint, line, text } from "./controls.js";
import { portrait } from "./characters.js";
import { weaponOf } from "./weapons.js";

const clip = value => typeof value === "string" ? value.trim().slice(0,240) : "";

export function waitLabel({status,preview}) {
  if (status !== "blocked") return "";
  return preview?.wait === "approval" ? "승인 요청" : preview?.wait === "input" ? "답변 요청" : "";
}

function elapsed(at) {
  if (!Number.isSafeInteger(at) || at <= 0 || at > Date.now()) return "";
  const seconds = Math.floor((Date.now()-at)/1000);
  if (seconds >= 3600) return Math.floor(seconds/3600)+"시간 "+Math.floor(seconds%3600/60)+"분";
  return (seconds >= 60 ? Math.floor(seconds/60)+"분 " : "") + seconds%60+"초";
}

// The app server's active flag does not include the approval reason. Only use
// an explicit Reason line in a visible Codex approval prompt, never the command.
function approvalPrompt(row) {
  if (!row.session || row.profile?.adapter !== "codex" || row.address.includes("/")) return null;
  const total = terminalRows(row.address,0,1)?.total;
  if (!total) return null;
  const rows = terminalRows(row.address,Math.max(0,total-26),26)?.rows || [];
  const lines = rows.map(r => r.cells.map(c => c.text || " ").join("").trim());
  const prompts = new Map([
    ["Would you like to run the following command?", "명령 실행"],
    ["Would you like to grant these permissions?", "권한 부여"],
    ["Would you like to make the following edits?", "파일 변경"],
  ]);
  for (let i = lines.length-1; i >= 0; i--) {
    const kind = prompts.get(lines[i]);
    if (!kind || !lines.slice(i+1).some(s => /^(?:›\s*)?1\. Yes, (proceed|just this once)/.test(s))) continue;
    const reason = lines.slice(i+1,i+4).find(s => /^Reason:\s+/.test(s))?.slice(7).trim();
    if (!reason || /password|secret|token|api.?key|bearer|private key|sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-/i.test(reason)) return kind;
    return kind + " · " + clip(reason);
  }
  return null;
}

export function previewCard(item,hero,spaceName,statusLabel) {
  const {row,status,working} = item, p = item.preview || {}, t = theme();
  const blocked = status === "blocked", active = status === "working";
  const prompt = blocked && p.wait !== "input" ? approvalPrompt(row) : null;
  const wait = waitLabel(item) || (prompt ? "승인 요청" : "");
  const duration = active ? elapsed(p.turnAt || row.since) : "";
  const result = (status === "done" || status === "idle") && clip(p.result);
  const color = blocked || status === "error" ? t.blocked : active ? t.working : t.accent;
  const panel = v_flex().w(334).p(14).gap(10).rounded(10).border_1().border_color(t.border)
    .bg(t.popover).text_color(t.foreground);
  const name = line().child(text(hero.name,15).font_semibold().truncate().flex_1())
    .child(text("Lv."+hero.level,12).text_color(t.accent));
  const state = [wait || statusLabel, duration, working ? "서브 "+working : ""].filter(Boolean).join("  ·  ");
  panel.child(line().gap(10).child(portrait(hero.avatar,42))
    .child(v_flex().flex_1().min_w(0).gap(3).child(name).child(text(state).text_color(color))));
  const branch = row.branch || clip(p.branch);
  const project = v_flex().rounded(6).p(8).gap(3).bg(t.input)
    .child(text(spaceName + (branch ? "  /  " + branch : "")).font_semibold().truncate());
  if (row.cwd || item.space.folder) project.child(hint(row.cwd || item.space.folder).truncate());
  panel.child(project);
  const weapon = weaponOf(item.model);
  if (weapon) {
    panel.child(line().gap(8).rounded(6).p(8).bg(t.input)
      .child(svg(weapon.path).w(22).h(22).flex_none().text_color(weapon.color))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(line().gap(6).child(text(weapon.title,12.5).font_semibold().text_color(weapon.color))
          .child(hint(weapon.label).text_color(weapon.color)))
        .child(hint(weapon.name + (weapon.effort ? "  ·  추론 " + weapon.effort : "") + "  ·  " + weapon.model).truncate())));
  }
  function section(label, value, tone = t.muted) {
    if (value) panel.child(v_flex().gap(3).child(hint(label).text_color(tone)).child(text(value,12.5)));
  }
  if (blocked) section(wait || "응답 요청", clip(p.reason) || prompt || "터미널에서 요청 내용을 확인하세요.", t.blocked);
  if (result) section("마지막 결과",result,t.accent);
  const task = clip(p.task) || row.title;
  if (task !== hero.name && task !== spaceName) section(active ? "현재 작업" : "작업",task);
  if (!result && clip(p.update) !== clip(p.reason)) section("진행 상황",clip(p.update));
  if (clip(p.activity)) section("최근 활동",clip(p.activity).replace(/ · (inProgress|completed|failed|declined)$/,
    (_,s) => " · "+({inProgress:"실행 중",completed:"완료",failed:"실패",declined:"거절됨"})[s]));
  const xp = hero.total == null ? "토큰 미확인" : hero.xp+" XP  ·  다음 레벨까지 "+hero.remaining+" XP";
  panel.child(line().border_t(1).border_color(t.border).py(4).child(hint(hero.days+"일째  ·  "+xp).flex_1()).child(hint(row.address)));
  return panel;
}
