// Token Dashboard: how much of each AI account's rate-limit windows is left, and the tokens Claude
// Code and Codex used on this computer by project (the git repository a session's folder is in),
// for today, 7 or 30 days. tokens.py reads the local transcripts; nothing is sent anywhere.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, props, theme } from "herdr";
import { PERIODS, TOOLS, ago, compact, resetText, rows, tone, total, windowName } from "./model.js";

const MOD = "token-dashboard";
const EVERY_MS = 60000;
const windows = () => /^(?:[A-Za-z]:[\\/]|\\\\)/.test(appHome());
const python = () => (windows() ? "python" : "python3");

export default class TokenDashboard extends View {
  init(_props, cx) {
    this.summary = null;
    this.error = null;
    this.busy = false;
    this.period = "today";
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(EVERY_MS, cx => this.refresh(cx));
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const r = await exec(python(), [appHome() + "/mods/" + MOD + "/tokens.py", "summary", appHome()], { timeout: 60000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "").trim() || "tokens.py가 실패했습니다.");
        this.summary = JSON.parse(r.stdout);
        this.error = null;
      } catch (e) {
        this.error = "토큰 기록을 읽지 못했습니다: " + String(e?.message ?? e);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const overlay = props()?.overlay;
    const s = this.summary;
    return v_flex().size_full().min_h(0).bg(overlay ? t.popover : t.background).text_color(t.foreground).text_size(12.5).children([
      h_flex().h(32).flex_none().px(10).gap(4).items_center().border_b_1().border_color(t.border).children([
        div().font_semibold().child("토큰"),
        div().flex_1().min_w(0).truncate().px(6).text_size(11).text_color(t.dim)
          .child(this.busy ? "읽는 중…" : s ? ago(s.generatedAt) + " 기준" : ""),
        button(t, "tokens-refresh", "새로고침", cx => this.refresh(cx)),
        overlay ? button(t, "tokens-close", "×", () => closeOverlay(overlay)) : null,
      ].filter(Boolean)),
      this.error ? div().px(10).py(5).text_size(11.5).text_color(t.blocked).child(this.error) : null,
      div().id("tokens-body").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().children([
        this.drawLimits(t, s?.limits),
        s ? this.drawProjects(t, s) : null,
      ].filter(Boolean))),
    ].filter(Boolean));
  }

  drawLimits(t, limits) {
    const head = sectionTitle(t, "잔여량");
    if (!limits) return v_flex().child(head);
    if (limits.error || !limits.accounts?.length) {
      return v_flex().children([head, div().px(10).pb(8).text_size(11.5).text_color(t.dim).child(limits.error ?? "로그인한 계정이 없습니다.")]);
    }
    const colors = { good: t.ansi2, low: t.ansi3, out: t.ansi1 };
    return v_flex().pb(6).children([head, ...limits.accounts.map((a, i) => v_flex().id(`tokens-account-${i}`).px(10).py(3).gap(3).children([
      h_flex().gap(6).items_center().children([
        div().font_semibold().child(a.label),
        a.plan ? div().text_size(11).text_color(t.dim).child(a.plan) : null,
        a.account ? div().text_size(11).text_color(t.dim).truncate().child(a.account) : null,
        a.stale ? div().text_size(11).text_color(t.blocked).tooltip(a.note || "마지막으로 읽은 값입니다").child("오래된 값") : null,
      ].filter(Boolean)),
      ...a.windows.map(w => h_flex().gap(8).items_center().children([
        div().w(40).flex_none().text_size(11.5).text_color(t.muted).child(windowName(w.tag)),
        div().flex_1().h(6).rounded(3).bg(t.hover).child(div().h_full().rounded(3).w(w.left + "%").bg(colors[tone(w.left)])),
        div().w(38).flex_none().text_size(11.5).child(w.left + "%"),
        div().w(120).flex_none().truncate().text_size(11).text_color(t.dim).child(resetText(w.resetIn)),
      ])),
    ]))]);
  }

  drawProjects(t, s) {
    const listed = rows(s, this.period);
    const sum = s.totals?.[this.period];
    const tabs = h_flex().gap(2).children(PERIODS.map(([key, label]) => {
      const on = key === this.period;
      return div().id(`tokens-period-${key}`).px(7).py(1).rounded(4).text_size(11.5).cursor_pointer()
        .bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted).hover(st => st.bg(t.hover))
        .on_click((_e, cx) => { this.period = key; cx.notify(); }).child(label);
    }));
    return v_flex().border_t_1().border_color(t.border).children([
      h_flex().px(10).pt(8).pb(4).items_center().children([div().flex_1().font_semibold().text_size(12).child("프로젝트별 사용량"), tabs]),
      sum ? usageLine(t, "합계", sum, "tokens-total", "이 기간의 모든 프로젝트").font_semibold() : null,
      listed.length
        ? v_flex().children(listed.map((p, i) => usageLine(t, p.name, p.usage, `tokens-project-${i}`,
            [p.root, p.tools.map(k => TOOLS[k] ?? k).join(" · "), "마지막 사용 " + ago(p.last)].filter(Boolean).join("\n"))))
        : div().px(10).py(8).text_color(t.dim).child("이 기간에 쓴 토큰이 없습니다."),
      div().px(10).pt(6).pb(10).text_size(10.5).text_color(t.dim)
        .child("IN: 새 입력 · OUT: 출력 · 캐시: 다시 읽은 입력 / 새로 저장한 입력. Claude Code와 Codex의 로컬 기록 기준."),
    ].filter(Boolean));
  }
}

function sectionTitle(t, label) {
  return div().px(10).pt(8).pb(4).font_semibold().text_size(12).child(label);
}

// One project's (or the period's) tokens: name and IN/OUT on top, cache and messages below.
function usageLine(t, name, u, id, tip) {
  return v_flex().id(id).px(10).py(4).gap(1).hover(s => s.bg(t.hover)).tooltip(tip).children([
    h_flex().gap(8).items_center().children([
      div().flex_1().min_w(0).truncate().child(name),
      div().flex_none().text_size(11.5).child(`IN ${compact(u.input)}`),
      div().flex_none().text_size(11.5).child(`OUT ${compact(u.output)}`),
    ]),
    h_flex().gap(8).text_size(11).text_color(t.dim).children([
      div().flex_1().min_w(0).truncate().child(`캐시 ${compact(u.cacheRead)} / ${compact(u.cacheWrite)}`),
      div().flex_none().child(`응답 ${u.messages.toLocaleString()}회`),
      div().flex_none().child(`총 ${compact(total(u))}`),
    ]),
  ]);
}

function button(t, id, label, action, tip) {
  return div().id(id).flex_none().px(6).py(2).rounded(4).text_size(12).cursor_pointer().text_color(t.accent)
    .hover(s => s.bg(t.hover)).when(Boolean(tip), el => el.tooltip(tip))
    .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(label);
}
