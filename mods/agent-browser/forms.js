import { div } from "gpui-kit";
import { Input, InputState, v_flex } from "gpui-base";
import { shared, setShared, theme, run, hc, appHome, spaces, terminals, pickFiles, exec } from "herdr";
import { parseCommand } from "./model.js";
import { autoResume, toggleAutoResume } from "./restore.js";
import { profiles, storeKey, usageKey, open, close, button, hint, line, column, text, launchArgs, absolute, python } from "./controls.js";
import { book, collection, newCharacter, portraits, portrait, saveCharacter } from "./characters.js";

const adapters = { none:"터미널만", codex:"Codex", claude:"Claude Code", external:"외부 어댑터" };
const idFor = () => "p-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
const field = (label, state) => v_flex().gap(4).child(hint(label))
  .child(Input.new(state).h(32).px(8).rounded(5).border_1().border_color(theme().input).bg(theme().background));
const heroRow = (id, hero, label, action) => line().id(id+hero.id).rounded(6).p(5).cursor_pointer()
  .hover(s => s.bg(theme().hover)).on_click(action).child(portrait(hero.avatar,34))
  .child(text(hero.name).font_semibold().flex_1().truncate()).child(hint(label))
  .child(text("Lv."+hero.level).text_color(theme().accent)).child(hint(hero.days+"일째"));

export class Forms {
  constructor(p) {
    this.mode = p.mode;
    this.p = p;
    this.error = "";
    this.busy = false;
    const profile = profiles().find(x => x.id === (p.editId || p.profileId));
    this.adapter = profile?.adapter || "none";
    this.profileId = profile?.id || "";
    if (this.mode === "edit") {
      this.name = InputState.new({value:profile?.name || ""});
      this.command = InputState.new({value:profile ? JSON.stringify(profile.argv) : ""});
      this.path = InputState.new({value:profile?.executable || ""});
    }
    if (this.mode === "bind") this.session = InputState.new({value:p.session || ""});
    if (this.mode === "character") {
      this.name = InputState.new({value:p.hero.name});
      this.avatar = p.hero.avatar;
    }
  }

  pickPortrait(cx) {
    if (this.busy) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async cx => {
      try {
        const files = await pickFiles({prompt:"캐릭터 이미지 선택"});
        if (!files?.length) return;
        const result = await exec(python(),[appHome()+"/mods/agent-browser/bridge.py","portrait",files[0]],{timeout:10000});
        if (result.code !== 0) throw new Error(result.stderr || "이미지를 불러올 수 없습니다.");
        this.avatar = JSON.parse(result.stdout).path;
      } catch (e) { this.error = String(e.message || e).trim().slice(0,180); }
      finally { this.busy = false; cx.notify(); }
    });
  }

  character(body) {
    const hero = this.p.hero, t = theme();
    const stats = v_flex().gap(5).flex_1().min_w(0)
      .child(text("Lv." + hero.level + "   ·   함께한 지 " + hero.days + "일",15).font_semibold())
      .child(hint(hero.total == null ? (this.p.connected === false ? "세션을 연결하면 경험치를 받을 수 있어요." : "토큰 사용량 미확인") :
        hero.total + " 토큰   ·   " + hero.xp + " XP   ·   다음 레벨까지 " + hero.remaining + " XP"));
    const bar = div().w_full().h(5).rounded(3).bg(t.input);
    if (hero.progress) bar.child(div().h(5).rounded(3).bg(t.working).w((hero.progress*100).toFixed(2)+"%"));
    body.child(line().gap(14).child(portrait(this.avatar,64)).child(stats.child(bar)));
    body.child(field("캐릭터 이름",this.name));
    const choices = line().gap(8);
    for (const [id,title] of Object.entries(portraits)) {
      choices.child(div().id("portrait-"+id).p(3).rounded(9).cursor_pointer().tooltip(title)
        .border_1().border_color(this.avatar === id ? t.accent : t.border).hover(s => s.bg(t.hover))
        .on_click((_e,cx) => { if (!this.busy) { this.avatar = id; this.error = ""; cx.notify(); } })
        .child(portrait(id,40)));
    }
    body.child(choices).child(line().child(button("pick-portrait",this.busy ? "불러오는 중…" : "내 이미지 선택",
      (_e,cx) => this.pickPortrait(cx))).child(hint("PNG · JPEG   /   최대 5 MB")));
    body.child(hint(!hero.profileId ? "현재 에이전트에 적용됩니다." : hero.id ? "같은 캐릭터로 실행한 모든 탭에 적용됩니다." :
      "저장한 캐릭터는 Space 옆 ＋에서 다시 불러올 수 있어요."));
    body.child(button("save-character","저장",(_e,cx) => {
      if (this.busy) return;
      const name = this.name.value().trim();
      if (!name || [...name].length > 32) { this.error = "이름을 1~32자로 입력하세요."; cx.notify(); return; }
      saveCharacter(hero,name,this.avatar);
      close();
    }));
  }

  save(cx) {
    try {
      const name = this.name.value().trim();
      if (!name) throw new Error("표시 이름을 입력하세요.");
      const argv = parseCommand(this.command.value());
      const executable = this.path.value().trim();
      if (this.adapter === "external" && !absolute(executable)) throw new Error("어댑터 실행 파일의 절대 경로를 입력하세요.");
      const list = profiles();
      const original = list.find(x => x.id === this.p.editId);
      const item = {id:original?.id || idFor(), name, argv, adapter:this.adapter, enabled:original?.enabled ?? true};
      if (this.adapter === "external") item.executable = executable;
      setShared(storeKey, original ? list.map(x => x.id === original.id ? item : x) : [...list,item]);
      close();
    } catch (error) { this.error = String(error.message || error); cx.notify(); }
  }

  bind(cx) {
    const profile = profiles().find(x => x.id === this.profileId && x.enabled && x.adapter !== "none");
    if (!profile) { this.error = "사용할 어댑터를 선택하세요."; cx.notify(); return; }
    const term = terminals().find(t => t.address === this.p.address && t.state === "live");
    if (!term || (term.labels?.["agent-browser.run"] || "") !== this.p.token) {
      this.error = "터미널 세션이 바뀌었습니다. 목록에서 다시 선택하세요."; cx.notify(); return;
    }
    const session = this.session.value().trim();
    if (!session || session.length > 250 || /[\u0000-\u001f]/.test(session)) {
      this.error = "연결할 세션 ID를 입력하세요."; cx.notify(); return;
    }
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async cx => {
      try {
        const ref = JSON.stringify([profile.adapter, this.p.token, session]);
        const key = "agent-browser.session" + (this.p.token ? "." + this.p.token : "");
        const r = await hc(["label", this.p.address, "agent-browser.profile=" + profile.id, key + "=" + ref]);
        if (r.code !== 0) throw new Error(r.stderr || "세션을 연결할 수 없습니다.");
      } catch (err) { this.error = err.message || String(err); this.busy = false; cx.notify(); return; }
      close();
    });
  }

  launch(profile, cx, hero = null) {
    try {
      const space = spaces().find(s => s.id === this.p.spaceId);
      if (!space) throw new Error("Space를 다시 선택하세요.");
      const argv = space.machine ? profile.argv : launchArgs(profile,hero);
      const result = run("tab.new", {space:space.id, name:hero?.name || profile.name, argv});
      if (result?.error) throw new Error(result.error);
      close();
    } catch (err) { this.error = err.message || String(err); cx.notify(); }
  }

  render() {
    const c = column().bg(theme().popover).p(16);
    const titles = {profiles:"등록한 AI", edit:this.p.editId ? "AI 편집" : "AI 추가", launch:"이 Space에서 실행", bind:"세션 연결",character:"캐릭터 꾸미기"};
    c.child(line().child(text(titles[this.mode],16).font_semibold().flex_1()).child(button("close","닫기",close)));
    const body = v_flex().id("form-body").flex_1().min_h(0).overflow_y_scrollbar().gap(8);
    if (this.mode === "character") this.character(body);
    if (this.mode === "profiles") {
      for (const p of profiles()) {
        body.child(line().child(text(p.name).flex_1()).child(hint(adapters[p.adapter]))
          .child(button("new-character-"+p.id,"＋ 캐릭터",() => open("character",{hero:newCharacter(p)})))
          .child(button("toggle-" + p.id, p.enabled ? "사용 중" : "꺼짐", () =>
            setShared(storeKey, profiles().map(x => x.id === p.id ? {...x, enabled:!x.enabled} : x))))
          .child(button("edit-" + p.id, "편집", () => open("edit",{editId:p.id}))));
      }
      body.child(button("add","＋ AI 추가", () => open("edit")));
      const saved = collection(book());
      if (saved.length) body.child(hint("저장한 캐릭터 · 눌러서 편집"));
      for (const hero of saved) {
        const label = profiles().find(p => p.id === hero.profileId)?.name || "세션 전용";
        body.child(heroRow("edit-character-",hero,label,() => open("character",{hero})));
      }
      body.child(line().child(text("재시작 후 에이전트 자동 재개").flex_1())
        .child(button("auto-resume",autoResume() ? "켜짐" : "꺼짐",toggleAutoResume)));
      body.child(hint("Herdr나 컴퓨터를 다시 켜면 열려 있던 Codex와 Claude Code 세션을 원래 Space의 새 탭에서 이어갑니다. 직접 닫은 에이전트는 다시 열지 않습니다."));
      if (profiles().some(p => p.adapter === "codex")) {
        body.child(line().child(text("Codex 로컬 토큰 집계").flex_1())
          .child(button("local-usage",shared(usageKey) === true ? "켜짐" : "꺼짐",
            () => setShared(usageKey,shared(usageKey) !== true))));
        body.child(hint("사용량 조회가 비어 있을 때만 연결된 세션의 로컬 기록에서 토큰 누계를 읽습니다."));
      }
    }
    if (this.mode === "edit") {
      body.child(field("표시 이름", this.name)).child(field("실행 명령과 인수", this.command));
      body.child(hint("서브에이전트 어댑터"));
      const options = line();
      for (const [key, title] of Object.entries(adapters)) options.child(button("adapter-" + key,
        (this.adapter === key ? "✓ " : "") + title, (_e,cx) => { this.adapter = key; cx.notify(); }));
      body.child(options);
      if (this.adapter === "external") body.child(field("어댑터 실행 파일의 절대 경로", this.path));
      body.child(button("save","저장", (_e,cx) => this.save(cx)));
    }
    if (this.mode === "launch") {
      const enabled = profiles().filter(x => x.enabled);
      const remote = spaces().find(s => s.id === this.p.spaceId)?.machine;
      const saved = remote ? [] : collection(book()).filter(h => enabled.some(p => p.id === h.profileId));
      if (saved.length) body.child(hint("저장한 캐릭터 · 오래 함께한 순"));
      for (const hero of saved) {
        const profile = enabled.find(p => p.id === hero.profileId);
        body.child(heroRow("summon-",hero,profile.name,(_e,cx) => this.launch(profile,cx,hero)));
      }
      if (saved.length) body.child(hint("새 캐릭터로 실행"));
      for (const p of enabled) body.child(button("launch-" + p.id, p.name, (_e,cx) => this.launch(p,cx)));
      if (!enabled.length) body.child(hint("사용할 AI를 등록하세요."));
      if (remote) body.child(hint("원격 Space에서는 새 캐릭터로 실행합니다."));
      body.child(button("manage","AI 관리", () => open("profiles")));
    }
    if (this.mode === "bind") {
      body.child(hint("이 터미널에서 실행 중인 AI와 세션 ID를 선택하세요."));
      for (const p of profiles().filter(x => x.enabled && x.adapter !== "none")) body.child(button("bind-" + p.id,
        (this.profileId === p.id ? "✓ " : "") + p.name, (_e,cx) => { this.profileId = p.id; cx.notify(); }));
      body.child(field("세션 ID", this.session));
      body.child(button("connect",this.busy ? "연결 중…" : "연결", (_e,cx) => this.bind(cx)));
    }
    c.child(body);
    if (this.error) c.child(hint(this.error).text_color(theme().blocked));
    return c;
  }
}
