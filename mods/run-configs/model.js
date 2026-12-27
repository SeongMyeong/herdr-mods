// The parts of Run Configurations that don't touch the machine, so `node --test` can run them.
// A configuration is one object in run-configs.json. Older files hold only
// { name, cwd, command, debug?, log? }: those are shell configurations.

export const TYPES = [
  { id: "shell", label: "셸 명령" },
  { id: "gradle", label: "Gradle" },
  { id: "maven", label: "Maven" },
  { id: "java", label: "Java" },
  { id: "node", label: "Node" },
  { id: "npm", label: "npm 스크립트" },
  { id: "compound", label: "묶음" },
];
export const MANAGERS = ["npm", "pnpm", "yarn", "bun"];
export const typeOf = config => (TYPES.some(t => t.id === config?.type) ? config.type : "shell");
export const typeLabel = config => TYPES.find(t => t.id === typeOf(config)).label;

// Which inputs a type shows, in order: [field, label, placeholder].
const COMMON = [["cwd", "작업 폴더", "예: ~/projects/my-app"]];
const TAIL = [["env", "환경 변수 (한 줄에 KEY=VALUE)", "PORT=8080"], ["envFile", "환경 변수 파일 (선택)", "예: .env.local"],
  ["log", "로그 파일 (선택, 터미널 대신 표시)", "예: logs/app.log"]];
export const FIELDS = {
  shell: [...COMMON, ["command", "실행 명령", "예: pnpm run dev"], ["debug", "디버그 명령 (선택)", "예: NODE_OPTIONS=--inspect pnpm run dev"], ...TAIL],
  gradle: [...COMMON, ["target", "태스크", "bootRun"], ["args", "추가 인수 (선택)", "예: --args='--server.port=9090'"],
    ["profiles", "Spring 프로필 (선택)", "예: local,dev"], ["mainClass", "메인 클래스 (선택, bootRun)", "예: com.example.App"], ...TAIL],
  maven: [...COMMON, ["target", "골", "spring-boot:run"], ["args", "추가 인수 (선택)", "예: -DskipTests"],
    ["profiles", "Spring 프로필 (선택)", "예: local"], ["mainClass", "메인 클래스 (선택, spring-boot:run)", "예: com.example.App"], ...TAIL],
  java: [...COMMON, ["target", "JAR 파일 또는 메인 클래스", "예: build/libs/app.jar"], ["classpath", "클래스패스 (메인 클래스일 때)", "예: build/classes/java/main"],
    ["runtimeArgs", "JVM 옵션 (선택)", "예: -Xmx1g"], ["args", "프로그램 인수 (선택)", ""], ["profiles", "Spring 프로필 (선택)", "예: local"], ...TAIL],
  node: [...COMMON, ["target", "스크립트 파일", "예: server.js"], ["runtimeArgs", "Node 옵션 (선택)", "예: --max-old-space-size=4096"],
    ["args", "프로그램 인수 (선택)", ""], ["profiles", "NODE_ENV (선택)", "예: development"], ...TAIL],
  npm: [...COMMON, ["target", "스크립트 이름", "예: dev"], ["args", "스크립트 인수 (선택)", "예: --port 3001"],
    ["runtimeArgs", "Node 옵션 (선택)", ""], ["profiles", "NODE_ENV (선택)", "예: development"], ...TAIL],
  compound: [],
};
// The runtime a type can pin: which list from `runs.py runtimes` and which field stores its path.
export const RUNTIME = { gradle: "jdk", maven: "jdk", java: "jdk", node: "node", npm: "node" };

export function parseConfigs(text) {
  if (text === null || text === undefined || !String(text).trim()) return { configs: [], error: null };
  try {
    const list = JSON.parse(text);
    if (!Array.isArray(list)) throw new Error();
    return { configs: list.filter(c => c && typeof c === "object" && typeof c.name === "string" && c.name.trim()), error: null };
  } catch {
    return { configs: [], error: "run-configs.json이 올바른 JSON 목록이 아닙니다. 파일을 고친 뒤 다시 여세요." };
  }
}

export const serialize = configs => JSON.stringify(configs, null, 2) + "\n";

export function parseEnv(text) {
  const env = {};
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const at = line.indexOf("=");
    const key = at < 0 ? line : line.slice(0, at).trim();
    if (at < 0 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`환경 변수 형식이 올바르지 않습니다: ${line}`);
    env[key] = line.slice(at + 1).trim();
  }
  return env;
}

export const formatEnv = env => Object.entries(env && typeof env === "object" ? env : {}).map(([k, v]) => `${k}=${v}`).join("\n");

// The form's text values for a configuration (a new one when `config` is null).
export function toForm(config) {
  const type = typeOf(config);
  const values = { name: config?.name ?? "", members: [...(config?.configs ?? [])] };
  for (const [field] of FIELDS[type]) values[field] = field === "env" ? formatEnv(config?.env) : String(config?.[field] ?? "");
  return { type, values, runtime: config?.[RUNTIME[type]] ?? "", packageManager: config?.packageManager ?? "" };
}

// Builds the object to save. `original` is the name being edited, or null for a new one.
export function fromForm(form, configs, original) {
  const value = key => String(form.values[key] ?? "").trim();
  const name = value("name");
  if (!name) throw new Error("이름을 입력하세요.");
  if (configs.some(c => c.name === name && c.name !== original)) throw new Error(`"${name}" 구성이 이미 있습니다.`);
  const type = form.type;
  if (type === "compound") {
    const members = (form.values.members ?? []).filter(m => m !== name && configs.some(c => c.name === m && typeOf(c) !== "compound"));
    if (!members.length) throw new Error("함께 실행할 구성을 하나 이상 선택하세요.");
    return { name, type, configs: members };
  }
  const config = { name, ...(type === "shell" ? {} : { type }) };
  for (const [field] of FIELDS[type]) {
    if (field === "env") {
      const env = parseEnv(form.values.env);
      if (Object.keys(env).length) config.env = env;
    } else if (value(field)) config[field] = value(field);
  }
  if (!config.cwd) throw new Error("작업 폴더를 입력하세요.");
  if (type === "shell" && !config.command) throw new Error("실행 명령을 입력하세요.");
  if (["java", "node", "npm"].includes(type) && !config.target) throw new Error(`${FIELDS[type][1][1]}을(를) 입력하세요.`);
  if (RUNTIME[type] && form.runtime) config[RUNTIME[type]] = form.runtime;
  if (type === "npm" && MANAGERS.includes(form.packageManager)) config.packageManager = form.packageManager;
  return config;
}

// Replaces or appends, and keeps compounds pointing at a renamed configuration.
export function upsert(configs, config, original) {
  const at = configs.findIndex(c => c.name === original);
  const next = at < 0 ? [...configs, config] : configs.map((c, i) => (i === at ? config : c));
  if (!original || original === config.name) return next;
  return next.map(c => (typeOf(c) === "compound" ? { ...c, configs: (c.configs ?? []).map(m => (m === original ? config.name : m)) } : c));
}

export function remove(configs, name) {
  return configs.filter(c => c.name !== name)
    .map(c => (typeOf(c) === "compound" ? { ...c, configs: (c.configs ?? []).filter(m => m !== name) } : c));
}

// The configurations a compound starts, in order, skipping names that no longer exist.
export function members(config, configs) {
  if (typeOf(config) !== "compound") return [config];
  return (config.configs ?? []).map(m => configs.find(c => c.name === m && typeOf(c) !== "compound")).filter(Boolean);
}

export const canDebug = config => typeOf(config) === "shell" ? Boolean(config.debug) : typeOf(config) !== "compound";

// The second line of a row: what it starts and with which runtime.
export function summary(config, runtimes = {}) {
  const type = typeOf(config);
  if (type === "compound") return (config.configs ?? []).join(" + ") || "비어 있음";
  const what = type === "shell" ? config.command : [type === "npm" ? config.packageManager || "npm" : type, config.target, config.args].filter(Boolean).join(" ");
  const kind = RUNTIME[type];
  const pinned = kind && config[kind] ? (runtimes[kind] ?? []).find(r => r.path === config[kind]) : null;
  const runtime = pinned ? `${kind === "jdk" ? "JDK" : "Node"} ${pinned.version}` : kind && config[kind] ? config[kind] : "";
  return [what, config.profiles && `[${config.profiles}]`, runtime].filter(Boolean).join("  ·  ");
}

// A name not in use yet: "web:dev", then "web:dev 2".
export function freeName(name, configs) {
  let next = name;
  for (let n = 2; configs.some(c => c.name === next); n++) next = `${name} ${n}`;
  return next;
}

// A detected candidate as a configuration, pinning the runtime its project asks for when one is installed.
export function fromCandidate(candidate, configs, runtimes = {}) {
  const { profilesAvailable, nodeVersion, javaVersion, source, ...config } = candidate;
  config.name = freeName(candidate.name, configs);
  const wanted = RUNTIME[config.type] === "jdk" ? javaVersion : nodeVersion;
  const kind = RUNTIME[config.type];
  if (wanted && kind) {
    const list = runtimes[kind] ?? [];
    const major = String(wanted).split(".")[0];
    const match = list.find(r => r.version === wanted) ?? list.find(r => r.version.split(".")[0] === major);
    if (match) config[kind] = match.path;
  }
  if (!config.profiles && profilesAvailable?.includes("local")) config.profiles = "local";
  return config;
}
