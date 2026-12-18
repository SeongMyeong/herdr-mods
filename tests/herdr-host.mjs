// Minimal view host for exercising screen transitions without a desktop socket.
export const state = {spaces:[], agents:[], terminals:[], props:{}, shared:{}, calls:[], data:{nodes:[],detail:[]}};
export const spaces = () => state.spaces, agents = () => state.agents, terminals = () => state.terminals;
export const panes = () => state.panes || [];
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
export const hc = async args => { state.calls.push(["hc",args]); return {code:0}; };
export class View {}
const fluent = new Set("p px py pl pr h w size size_full w_full flex_1 flex_none min_h max_h min_w max_w gap items_center overflow_y_scrollbar overflow_hidden text_size text_color text_center bg font_semibold cursor_pointer hover tooltip rounded truncate border_1 border_color border_t opacity loop".split(" "));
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
    if (key === "on_click") return fn => { value.click = fn; return self; };
    if (fluent.has(key)) return () => self;
    return undefined;
  }});
  return self;
}
export const v_flex = element, h_flex = element, div = element;
export const HoverCard = {new: id => element().id(id)};
export const svg = path => Object.assign(element(), {svgPath:path});
export const image = path => Object.assign(element(), {imagePath:path});
export const InputState = {new: ({value=""}) => ({value:()=>value, set(v) { value = v; }, on(){}, focus(){}})};
export const Input = {new: element};
