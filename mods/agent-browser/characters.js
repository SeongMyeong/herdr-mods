import { image } from "gpui-kit";
import { shared, setShared } from "herdr";

const bookKey = "agent-browser.characters.v1";
export const portraits = {fox:"여우", owl:"부엉이", cat:"고양이", sprout:"새싹", bunny:"토끼", bot:"로봇"};
const imported = /^data\/agent-browser\/portraits\/[a-f0-9]{64}\.(png|jpg)$/;

export function portrait(source, size) {
  const path = imported.test(source) ? source :
    "mods/agent-browser/portraits/" + (Object.hasOwn(portraits,source) ? source : "bot") + ".svg";
  return image(path).w(size).h(size).rounded(Math.round(size/4)).flex_none();
}

// The session owns the high-water mark. A saved character may be summoned in
// several sessions, but a resumed session can never award the same tokens twice.
export function sessionKey(row) {
  const p = row.profile;
  if (row.session) return JSON.stringify([p.adapter, p.executable || "", row.session]);
  return launchKey(row);
}
function launchKey(row) {
  return JSON.stringify(["terminal",row.address,row.term.labels?.["agent-browser.run"] || "",
    row.profile?.id || row.processProgram || ""]);
}

export function book() {
  return shared(bookKey) || {sessions:{}, heroes:{}};
}
function owner(row, data) {
  const session = data.sessions[sessionKey(row)];
  const launch = data.sessions[launchKey(row)];
  const id = session?.hero || row.term.labels?.["agent-browser.character"] || launch?.hero;
  return id && Object.hasOwn(data.heroes,id) ? id : "";
}

export function observe(rows, now = Date.now()) {
  const data = book();
  const used = new Set(rows.map(({row}) => data.heroes[owner(row,data)]?.avatar || data.sessions[sessionKey(row)]?.avatar));
  const choices = Object.keys(portraits);
  let changed = false;
  for (const {row,totalTokens,startedAt} of rows) {
    const key = sessionKey(row);
    // A terminal linked to its session a moment after it started keeps the portrait and start day it had.
    const launch = row.session ? data.sessions[launchKey(row)] : null;
    const record = data.sessions[key] || (launch ? {since:launch.since, avatar:launch.avatar} : {});
    const hero = owner(row,data);
    const start = Number.isSafeInteger(startedAt) && startedAt > 0 && startedAt <= now ? startedAt : now;
    const since = Math.min(record.since || now, start);
    const tokens = Number.isSafeInteger(totalTokens) && totalTokens >= 0 ?
      Math.max(record.tokens || 0, totalTokens) : record.tokens;
    const avatar = record.avatar || choices.find(id => !used.has(id)) || defaultPortrait(key);
    used.add(avatar);
    if (record.since === since && record.tokens === tokens && record.hero === hero && record.avatar === avatar) continue;
    data.sessions[key] = {hero,since,avatar};
    if (tokens !== undefined) data.sessions[key].tokens = tokens;
    changed = true;
  }
  if (changed) setShared(bookKey,data);
}

export function saveCharacter(info, name, avatar) {
  const data = book();
  const record = data.sessions[info.key] || {since:info.since || Date.now()};
  const id = record.hero || info.id || Date.now().toString(16) + Math.random().toString(16).slice(2);
  data.heroes[id] = {id,name,avatar,profileId:info.profileId,created:info.since || Date.now()};
  if (info.key) data.sessions[info.key] = {...record,hero:id};
  setShared(bookKey,data);
}

function stats(total, since) {
  const xp = Math.floor((total || 0)/1000);
  const level = 1 + Math.floor(Math.sqrt(xp/100));
  const base = (level-1)**2 * 100;
  const goal = level**2 * 100;
  const days = Math.max(1,Math.floor((Date.now()-since)/86400000)+1);
  return {level, since, total, days, progress:(xp-base)/(goal-base), xp, remaining:goal-xp};
}

export function collection(data) {
  const totals = new Map();
  for (const entry of Object.values(data.sessions)) {
    if (!entry.hero) continue;
    const sum = totals.get(entry.hero) || {since:entry.since};
    sum.since = Math.min(sum.since,entry.since);
    if (entry.tokens !== undefined) sum.tokens = (sum.tokens || 0) + entry.tokens;
    totals.set(entry.hero,sum);
  }
  return Object.values(data.heroes).map(h => {
    const sum = totals.get(h.id);
    return {...h,...stats(sum?.tokens,sum?.since || h.created || Date.now())};
  }).sort((a,b) => a.since-b.since);
}

function defaultPortrait(key) {
  let hash = 0;
  for (const c of key) hash = (hash*31 + c.charCodeAt(0)) >>> 0;
  const choices = Object.keys(portraits);
  return choices[hash % choices.length];
}

export function newCharacter(profile) {
  return {id:"",name:profile.name,avatar:"fox",profileId:profile.id,...stats(undefined,Date.now())};
}

export function character(row, data, saved) {
  const key = sessionKey(row), record = data.sessions[key];
  const id = owner(row,data);
  const hero = id && saved.find(h => h.id === id);
  if (hero) return {...hero,key};
  return {key,id:"",profileId:row.profile?.id || "",avatar:record?.avatar || defaultPortrait(key),
    name:row.profile?.name || row.processProgram || "Agent",
    ...stats(record?.tokens,record?.since || Date.now())};
}
