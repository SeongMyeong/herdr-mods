import { Input, InputState, v_flex } from "gpui-base";
import { appHome, checking, exec, run, theme } from "herdr";
import { button, close, column, focusRow, hint, launchArgs, line, profiles, text } from "./controls.js";
import { book, character, collection, portrait } from "./characters.js";

const providers = () => profiles().filter(p => p.enabled && ["codex","claude"].includes(p.adapter));
const valid = s => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s?.id) &&
  typeof s.cwd === "string" && s.cwd.startsWith("/") && !/[\x00-\x1f]/.test(s.cwd);
const basename = path => path.split("/").filter(Boolean).pop() || "/";
const folderKey = path => path?.replace(/\/+$/,"") || (path === "/" ? "/" : "");

function timestamp(ms) {
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms), two = n => String(n).padStart(2,"0");
  return d.getFullYear()+"."+two(d.getMonth()+1)+"."+two(d.getDate())+"  "+two(d.getHours())+":"+two(d.getMinutes());
}

// A session can already be open in a different Space, even in a folded child.
function destinations(groups,adapter) {
  const linked = new Map(), folders = new Map();
  for (const {space,roots} of groups) {
    if (space.machine) continue;
    const folder = folderKey(space.folder);
    if (folder && (!folders.has(folder) || space.active)) folders.set(folder,space);
    const queue = roots.slice();
    while (queue.length) {
      const row = queue.pop();
      queue.push(...row.children);
      if (row.session && row.profile?.adapter === adapter && !row.address.includes("/")) {
        linked.set(row.session,{space,row});
      }
    }
  }
  return session => ({live:linked.get(session.id),space:folders.get(folderKey(session.cwd))});
}

function matchingSession(profile,groups,query) {
  const data = book(), saved = collection(data), target = destinations(groups,profile.adapter);
  return item => {
    const hero = character({session:item.id,profile,term:{}},data,saved);
    const {live,space} = target(item);
    const fields = [item.title,item.prompt,item.cwd,item.branch,item.id,hero.name,space?.name,live?.space.name];
    return fields.some(v => v?.toLowerCase().includes(query)) ? {hero,live,space} : null;
  };
}

export class HistoryView {
  constructor(cx,groups) {
    this.groups = groups;
    this.query = InputState.new({placeholder:"제목, 첫 요청, 폴더, 브랜치, 캐릭터 검색"});
    this.query.on("change",(_e,cx) => { this.searching = false; cx.notify(); });
    this.query.on("submit",(_e,cx) => {
      if (this.cursor && this.query.value().trim()) this.load(cx,this.profile,true);
    });
    this.items = new Map();
    this.profile = providers()[0];
    if (this.profile && !checking()) {
      this.load(cx);
      this.query.focus();
    }
  }

  load(cx,profile = this.profile,more = false) {
    if (this.busy || !profile) return;
    this.profile = profile;
    if (!more) { this.items.clear(); this.cursor = ""; }
    this.error = "";
    this.busy = true;
    const query = this.query.value().toLowerCase().trim();
    this.searching = more && Boolean(query);
    cx.notify();
    cx.spawn(async cx => {
      try {
        const seen = new Set(), match = matchingSession(profile,this.groups(),query);
        do {
          seen.add(this.cursor);
          const result = await exec("python3",[appHome()+"/mods/agent-browser/bridge.py","history",
            profile.adapter,profile.argv[0],this.cursor],{timeout:15000});
          if (result.code !== 0) throw new Error(result.stderr || "세션 기록을 불러올 수 없습니다.");
          const data = JSON.parse(result.stdout);
          for (const item of data.sessions) {
            if (!valid(item) || this.items.has(item.id)) continue;
            this.items.set(item.id,item);
            if (this.searching && match(item)) this.searching = false;
          }
          this.cursor = typeof data.cursor === "string" && !seen.has(data.cursor) ? data.cursor : "";
          cx.notify();
        } while (this.searching && this.cursor);
      } catch (e) {
        this.error = String(e.message || e).trim().slice(0,200);
      } finally {
        this.busy = this.searching = false;
        cx.notify();
      }
    });
  }

  dismiss() {
    this.searching = false;
    close();
  }

  resume(item,hero,cx) {
    try {
      const profile = providers().find(p => p.id === this.profile.id && p.adapter === this.profile.adapter &&
        JSON.stringify(p.argv) === JSON.stringify(this.profile.argv));
      if (!profile || this.items.get(item.id) !== item || !valid(item)) throw new Error("기록을 다시 열어 주세요.");
      const {live,space} = destinations(this.groups(),profile.adapter)(item);
      let result;
      if (live) result = focusRow(live.space,live.row);
      else {
        if (item.active || item.available === false) throw new Error("지금은 재개할 수 없는 세션입니다.");
        const command = [...profile.argv,profile.adapter === "codex" ? "resume" : "--resume",item.id];
        const argv = launchArgs(profile,hero,command);
        const folder = item.cwd;
        result = space ? run("tab.new",{space:space.id,folder,name:hero.name,argv}) :
          run("space.new",{folder,name:basename(folder),argv});
      }
      if (result?.error) throw new Error(result.error);
      this.dismiss();
    } catch (e) { this.error = String(e.message || e); cx.notify(); }
  }

  render() {
    const t = theme();
    const panel = column().bg(t.popover).p(16).gap(10);
    panel.child(line().child(text("세션 기록",16).font_semibold().flex_1())
      .child(button("history-refresh","새로고침",(_e,cx) => this.load(cx)))
      .child(button("close","닫기",() => this.dismiss())));
    if (!this.profile) return panel.child(hint("AI 관리에서 Codex 또는 Claude Code를 켜세요."));
    const tools = line();
    for (const provider of providers()) {
      tools.child(button("provider-"+provider.id,provider.name,(_e,cx)=>this.load(cx,provider))
        .bg(provider.id === this.profile.id ? t.selected : t.popover));
    }
    panel.child(tools);
    panel.child(Input.new(this.query).h(34).px(9).rounded(6).border_1().border_color(t.input).bg(t.background));
    const query = this.query.value().toLowerCase().trim();
    const match = matchingSession(this.profile,this.groups(),query);
    const list = v_flex().id("history-list").min_h(0).flex_1().overflow_y_scrollbar().gap(5);
    let matches = 0;
    for (const item of this.items.values()) {
      const found = match(item);
      if (!found) continue;
      const {hero,live,space} = found;
      matches++;
      const info = v_flex().flex_1().min_w(0).gap(3);
      info.child(text(item.title || item.prompt || basename(item.cwd),13).font_semibold().truncate());
      if (item.title && item.prompt && item.title !== item.prompt) info.child(hint(item.prompt).truncate());
      info.child(hint([hero.name,basename(item.cwd),item.branch,timestamp(item.updatedAt)].filter(Boolean).join("  ·  ")).truncate());
      const row = line().gap(10).px(10).py(8).rounded(7).flex_none().bg(t.chrome)
        .child(portrait(hero.avatar,36)).child(info.tooltip(item.cwd+"\n"+item.id));
      if (!live && (item.active || item.available === false)) row.child(hint(item.active ? "실행 중" : "폴더 없음"));
      else {
        const label = live ? "이동" : space ? "재개" : "새 Space";
        const help = live ? live.space.name+"의 터미널로 이동" :
          (space ? space.name+"의 새 탭에서 재개" : "새 Space에서 재개")+"\n"+item.cwd;
        row.child(button("resume-"+item.id,label,(_e,cx)=>this.resume(item,hero,cx),help).flex_none());
      }
      list.child(row);
    }
    if (!matches && !this.busy && !this.error) list.child(hint(query ? "불러온 기록에 일치하는 세션이 없습니다." :
      "표시할 세션 기록이 없습니다.").py(10));
    panel.child(list);
    if (this.error) panel.child(hint(this.error).text_color(t.blocked));
    const footer = line().child(hint((this.profile.adapter === "claude" ? "Herdr에 연결한 세션" : "로컬 세션")+
      "  ·  "+this.items.size+"개 중 "+matches+"개 표시").flex_1());
    if (this.searching) footer.child(button("history-stop","검색 중지",(_e,cx)=>{this.searching=false; cx.notify();}));
    else if (this.busy) footer.child(hint("불러오는 중…"));
    else if (this.cursor) footer.child(button("history-more",query ? "이전 기록 검색 ↵" : "이전 기록 더 보기",
      (_e,cx)=>this.load(cx,this.profile,true)));
    return panel.child(footer);
  }
}
