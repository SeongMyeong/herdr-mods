import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { shared, setShared, theme } from "herdr";
import { button, hint, line, open, text } from "./controls.js";
import { book, character, collection, portrait } from "./characters.js";

const activeKey = "agent-browser.active-only.v1";
const rank = {working:0,blocked:1,error:2,done:4,idle:5,unknown:6};
const statuses = {working:"작업 중", blocked:"요청중", idle:"대기", done:"완료", error:"오류", unknown:"상태 미확인"};

export function badge(status) {
  const s = statuses[status] ? status : "unknown";
  return text(statuses[s],11).flex_none().text_color(theme()[s === "error" ? "blocked" : s] || theme().dim);
}

function card(item, hero, jump) {
  const {row, space, status, working} = item;
  const t = theme(), spaceName = space.name || space.folder || space.id;
  const active = status === "working";
  const accent = active ? t.working : t.accent;
  const tone = status === "blocked" || status === "error" ? t.blocked : active ? t.working : t.dim;
  const about = hero.total == null ? "토큰 미확인" : hero.xp + " XP · 다음 레벨까지 " + hero.remaining + " XP";
  const details = hero.name + " · " + hero.days + "일째 · " + about + "\n" + spaceName + " · " + row.title + " · " + row.address;
  const body = line().px(5).h(57).rounded(7).flex_none()
    .bg(row.focused ? t.selected : t.chrome).hover(s => s.bg(t.hover));
  const target = line().id("card-" + row.address).flex_1().min_w(0).h(55).cursor_pointer()
    .tooltip(details).on_click(() => jump(item));
  const marker = div().w(3).h(active ? 28 : 12).flex_none().rounded(2).bg(tone);
  if (active) marker.loop("opacity",{from:0.45,to:1,period:1400});
  target.child(marker).child(portrait(hero.avatar,38));
  const info = v_flex().gap(2).flex_1().min_w(0);
  const label = line().child(text(spaceName,12.5).font_semibold().flex_1().min_w(0).truncate());
  if (working) label.child(text("서브 " + working,10.5).text_color(t.working));
  label.child(badge(status));
  info.child(label);
  const subtitle = line().gap(4).child(hint(hero.name).max_w("40%").flex_none().truncate().text_color(t.foreground))
    .child(text("Lv." + hero.level,10.5).flex_none().text_color(hero.total == null ? t.muted : accent));
  if (row.title !== spaceName && row.title !== hero.name) {
    subtitle.child(hint("·")).child(hint(row.title).flex_1().min_w(0).truncate());
  }
  info.child(subtitle);
  const progress = div().w_full().h(2).rounded(1).bg(t.input);
  if (hero.progress) progress.child(div().w((hero.progress*100).toFixed(2)+"%").h(2).rounded(1).bg(accent));
  info.child(progress);
  target.child(info);
  body.child(target).child(button("customize-"+row.address,"⋯",() => open("character",{
    hero, connected:Boolean(row.session), title:row.title
  }),"캐릭터 꾸미기 · 경험치").px(4));
  return body;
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
  panel.child(header.child(div().flex_1()).child(button("active-only",activeOnly ? "전체 " + items.length : "활동만",
    () => setShared(activeKey,!activeOnly), activeOnly ? "전체 에이전트 보기" : "작업 중, 요청중, 오류만 보기")));
  const priority = i => Math.min(rank[i.status] ?? 6,i.working ? 3 : 6);
  const visible = items.filter(i => !activeOnly || priority(i) <= 3).sort((a,b) => priority(a)-priority(b));
  if (!items.length) return panel.flex_none().child(hint("Space 옆 ＋로 AI를 실행하세요.").px(6).py(8));
  const data = book(), saved = collection(data);
  const list = v_flex().id("agent-party").min_h(0).flex_1().overflow_y_scrollbar();
  if (!visible.length) list.child(hint("진행 중인 작업이 없습니다.").px(6).py(8));
  for (const item of visible) list.child(card(item, character(item.row,data,saved), jump));
  return panel.flex_1().child(list);
}
