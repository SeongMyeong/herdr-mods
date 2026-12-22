// Minimal view host for exercising screen transitions without a desktop socket.
export const state = {spaces:[], agents:[], terminals:[], props:{}, shared:{}, calls:[], data:{nodes:[],detail:[]}};
export const spaces = () => state.spaces, agents = () => state.agents, terminals = () => state.terminals;
export const panes = () => state.panes || [];
export const machines = () => state.machines ?? [{name:null,layout:"ready"}];
export const focused = () => state.focused ?? null;
export const layout = () => state.layout;
export const notify = options => state.calls.push(["notify",options]);
export const terminalRows = (address,from,count) => {
  const lines = state.lines?.[address] || [];
  return {total:lines.length, rows:lines.slice(from,from+count).map(line=>({
    cells:Array.from(line,text=>({text,wide:/[가-힣]/.test(text)})),wrapped:false}))};
};
export const props = () => state.props, shared = key => state.shared[key];
export const setShared = (key,value) => { state.shared[key] = value; };
export const theme = () => ({}), checking = () => false, window = () => ({visible:true,platform:state.platform ?? "macos"});
export const appHome = () => state.home ?? "/fixture/herdr", closeOverlay = () => {};
export const run = (...args) => { state.calls.push(args); };
export const pickFiles = async () => state.picked || null;
export const openOverlay = options => { state.calls.push(["overlay",options]); };
export const exec = async (...args) => {
  state.calls.push(args);
  return state.exec ? state.exec(...args) : {code:0, stdout:JSON.stringify(state.data)};
};
export const hc = async args => { state.calls.push(["hc",args]); return state.hc ? state.hc(args) : {code:0}; };
// Files the mods read and write. A write must name the text it replaces, as in Herdr.
export const readTextFile = async path => state.files?.[path] ?? null;
export const writeTextFile = async (path,text,expected) => {
  state.files ??= {};
  if ((state.files[path] ?? null) !== expected) throw new Error("stale snapshot");
  state.files[path] = text;
  state.calls.push(["write",path,text]);
  return null;
};
export const home = () => state.userHome ?? "/home/me";
export const pickFolder = async () => state.pickedFolder ?? null;
export class View {}
const fluent = new Set("p px py pl pr h w size size_full w_full flex_1 flex_none min_h max_h min_w max_w gap items_center overflow_y_scrollbar overflow_hidden text_size text_color text_center bg font_semibold cursor_pointer hover rounded truncate border_1 border_color border_t opacity loop border_b_1 border_b_2 border_r_1 border_t_1 h_full justify_end justify_center overflow_x_scrollbar flex_wrap pt pb track_focus items_start font_family".split(" "));
function element() {
  const value = {items:[]};
  const self = new Proxy(value,{get(target,key) {
    if (key in target) return target[key];
    if (key === "child") return el => { value.items.push(el); return self; };
    if (key === "trigger") return el => { value.items.push(el); return self; };
    if (key === "content") return el => { value.panel = el; return self; };
    if (["anchor","open_delay","close_delay"].includes(key)) return () => self;
    if (key === "children") return els => { value.items.push(...els); return self; };
    if (key === "id") return id => { value.identifier = id; return self; };
    if (key === "tooltip") return text => { value.tip = text; return self; };
    if (key === "on_click") return fn => { value.click = fn; return self; };
    if (key === "when") return (condition, fn) => { if (condition) fn(self); return self; };
    if (key === "on_key_down") return fn => { value.keydown = fn; return self; };
    if (key === "on_mouse_down") return (button, fn) => { (value.mouse ??= {})[button] = fn; return self; };
    if (fluent.has(key)) return () => self;
    return undefined;
  }});
  return self;
}
export const v_flex = element, h_flex = element, div = element;
export const HoverCard = {new: id => element().id(id)};
export const svg = path => Object.assign(element(), {svgPath:path});
export const image = path => Object.assign(element(), {imagePath:path});
const inputState = ({value="",placeholder=""} = {}) => {
  const handlers = {};
  return {value:()=>value, set(v) { value = v; }, set_value(v) { value = v; }, set_masked(on) { this.masked = on; },
    on(event,fn) { handlers[event] = fn; }, emit(event,cx) { handlers[event]?.({},cx); }, focus(){}, placeholder};
};
export const InputState = {new: inputState}, TextareaState = {new: inputState};
export const Input = {new: state => Object.assign(element(), {state})}, Textarea = {new: state => Object.assign(element(), {state})};
