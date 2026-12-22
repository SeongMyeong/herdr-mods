import { div, svg } from "gpui-kit";
import { HoverCard, v_flex } from "gpui-base";
import { notify, shared, setShared, theme, window } from "herdr";
import { button, hint, line, open, text } from "./controls.js";
import { book, character, collection, portrait } from "./characters.js";
import { previewCard, waitLabel } from "./preview.js";
import { weaponOf } from "./weapons.js";
import { openUrl } from "./profile.js";

// Agent Ports: a chip per listening port that opens it in the browser.
export function portChips(id, ports, size = 10.5) {
  const t = theme();
  const unique = [...new Map((ports ?? []).map(p => [p.port, p])).values()];
  return unique.slice(0, 3).map(({port, host}) => {
    const url = "http://" + host + ":" + port;
    return div().id(id + "-" + port).flex_none().px(4).rounded(3).text_size(size).text_color(t.accent).bg(t.input)
      .cursor_pointer().hover(s => s.bg(t.hover)).tooltip(url + " 열기")
      .on_click((_e,cx) => {
        cx.stop_propagation();
        cx.spawn(async () => {
          if (!await openUrl(url, window()?.platform)) notify({title:"브라우저를 열 수 없습니다", body:url, level:"error"});
        });
      }).child(":" + port);
  });
}

const activeKey = "agent-browser.active-only.v1";
const rank = {working:0,blocked:1,error:2,done:4,idle:4,unknown:5};
const statuses = {working:"작업 중", blocked:"요청중", idle:"대기", done:"완료", error:"오류", unknown:"상태 미확인"};

const priority = i => Math.min(rank[i.status] ?? rank.unknown, i.working ? 3 : rank.unknown);

function completedAt({row, status}) {
  // Opening a done agent changes its badge to idle but preserves since.
  if (status === "idle" && row.term.turn === 0) return 0;
  const time = row.since ?? row.term.status_ms;
  return Number.isFinite(time) && time > 0 ? time : 0;
}

function compareAgents(a,b) {
  const left = priority(a), right = priority(b);
  if (left !== right || left !== rank.idle) return left - right;
  return completedAt(b) - completedAt(a);
}

// The model as a weapon in its rarity colour: icon, short model name and +effort.
export function weaponTag(id, weapon, size = 11) {
  const tag = line().id(id).gap(3).flex_none()
    .child(svg(weapon.path).w(size + 2).h(size + 2).flex_none().text_color(weapon.color))
    .child(text(weapon.name + (weapon.plus ? " +" + weapon.plus : ""), size).flex_none().text_color(weapon.color));
  return tag.tooltip(weapon.title + " · " + weapon.label + "  —  " + weapon.model + (weapon.effort ? " · 추론 " + weapon.effort : ""));
}

export function badge(status) {
  const s = statuses[status] ? status : "unknown";
  return text(statuses[s],11).flex_none().text_color(theme()[s === "error" ? "blocked" : s] || theme().dim);
}

// What the profile window needs, copied when it opens: the window reads the rest itself.
export function openProfile(item, hero) {
  const {row, space, status} = item;
  const p = row.profile;
  open("profile", {
    address:row.address, program:row.processProgram || "", adapter:p?.adapter || "", session:row.session || "",
    executable:p?.adapter === "codex" ? p.argv[0] : p?.executable || "", title:row.title,
    spaceName:space.name || space.folder || space.id, status:statuses[status] || statuses.unknown, model:item.model || null,
    local:!space.machine && !row.address.includes("/") && row.term.state === "live",
    hero:{name:hero.name, avatar:hero.avatar, level:hero.level, xp:hero.xp, remaining:hero.remaining,
      total:hero.total, days:hero.days, progress:hero.progress},
  });
}

function card(item, hero, jump) {
  const {row, space, status, working} = item;
  const t = theme(), spaceName = space.name || space.folder || space.id;
  const active = status === "working";
  const accent = active ? t.working : t.accent;
  const tone = status === "blocked" || status === "error" ? t.blocked : active ? t.working : t.dim;
  const body = line().px(5).h(57).rounded(7).flex_none()
    .bg(row.focused ? t.selected : t.chrome).hover(s => s.bg(t.hover));
  const target = line().id("card-" + row.address).flex_1().min_w(0).h(55).cursor_pointer()
    .on_click(() => jump(item));
  const marker = div().w(3).h(active ? 28 : 12).flex_none().rounded(2).bg(tone);
  if (active) marker.loop("opacity",{from:0.45,to:1,period:1400});
  const face = div().id("profile-" + row.address).flex_none().rounded(10).cursor_pointer().hover(s => s.opacity(0.8))
    .tooltip("프로필 · 인벤토리").on_click(() => openProfile(item, hero)).child(portrait(hero.avatar,38));
  body.child(marker).child(face);
  const info = v_flex().gap(2).flex_1().min_w(0);
  const label = line().child(text(spaceName,12.5).font_semibold().flex_1().min_w(0).truncate());
  if (working) label.child(text("서브 " + working,10.5).text_color(t.working));
  const shells = item.shells ?? [];
  if (shells.length) label.child(text("셸 " + shells.length,10.5).flex_none().text_color(t.working)
    .tooltip("실행 중인 셸\n" + shells.map(s => s.label || s.shown).join("\n")));
  if (item.ports?.length) label.children(portChips("port-card-" + row.address, item.ports));
  if (item.clash) label.child(text("⚠ 충돌 " + item.clash.count,10.5).flex_none().text_color(t.blocked).tooltip(item.clash.tip));
  const wait = waitLabel(item);
  label.child(wait ? text(wait,11).flex_none().text_color(t.blocked) : badge(status));
  info.child(label);
  const subtitle = line().gap(4).child(hint(hero.name).max_w("40%").flex_none().truncate().text_color(t.foreground))
    .child(text("Lv." + hero.level,10.5).flex_none().text_color(hero.total == null ? t.muted : accent));
  const weapon = weaponOf(item.model);
  if (weapon) subtitle.child(weaponTag("weapon-card-" + row.address, weapon, 10.5));
  const result = status === "done" && item.preview?.result;
  const summary = typeof result === "string" && result.trim() ? result.trim().slice(0,220) : row.title;
  if (summary !== spaceName && summary !== hero.name) {
    subtitle.child(hint("·")).child(hint(summary).flex_1().min_w(0).truncate());
  }
  info.child(subtitle);
  const progress = div().w_full().h(2).rounded(1).bg(t.input);
  if (hero.progress) progress.child(div().w((hero.progress*100).toFixed(2)+"%").h(2).rounded(1).bg(accent));
  info.child(progress);
  target.child(info);
  body.child(target).child(button("customize-"+row.address,"⋯",() => open("character",{
    hero, connected:Boolean(row.session), title:row.title
  }),"캐릭터 꾸미기 · 경험치").px(4));
  return HoverCard.new("preview-" + row.address).anchor("left_center").open_delay(320).close_delay(100)
    .trigger(body).content(previewCard(item,hero,spaceName,statuses[status] || statuses.unknown));
}

export function party(items,jump) {
  const t = theme(), activeOnly = !!shared(activeKey);
  const panel = v_flex().min_h(0).border_t(1).border_color(t.border);
  const count = s => items.filter(i => i.status === s).length;
  const header = line().h(36).flex_none().px(4)
    .child(text("Agents",14).font_semibold())
    .child(text("작업 중 " + count("working"),12).font_semibold().text_color(t.working)
      .tooltip("작업 중인 에이전트 수 · 내부 서브에이전트 별도"));
  if (count("blocked")) header.child(text("요청중 " + count("blocked"),11).text_color(t.blocked));
  const subs = items.reduce((sum,i) => sum+i.working,0);
  if (subs) header.child(text("서브 " + subs,11).text_color(t.muted).tooltip("작업 중인 내부 서브에이전트 수"));
  header.child(div().flex_1()).child(button("history","기록",() => open("history"),"지난 세션 검색 및 재개").px(3));
  panel.child(header.child(button("active-only",activeOnly ? "전체 " + items.length : "활동만",
    () => setShared(activeKey,!activeOnly), activeOnly ? "전체 에이전트 보기" : "작업 중, 요청중, 오류만 보기")));
  const visible = items.filter(i => !activeOnly || priority(i) <= 3).sort(compareAgents);
  if (!items.length) return panel.flex_none().child(hint("Space 옆 ＋로 AI를 실행하세요.").px(6).py(8));
  const data = book(), saved = collection(data);
  const list = v_flex().id("agent-party").min_h(0).flex_1().overflow_y_scrollbar();
  if (!visible.length) list.child(hint("진행 중인 작업이 없습니다.").px(6).py(8));
  for (const item of visible) list.child(card(item, character(item.row,data,saved), jump));
  return panel.flex_1().child(list);
}
