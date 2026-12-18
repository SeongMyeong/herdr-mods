// Talks to db.py. Each call writes its request to a file under the app's data folder and passes
// only that path, so a password or a long statement never shows in a process list. db.py deletes
// the file as soon as it has read it.
import { appHome, exec, writeTextFile } from "herdr";

// appHome() stays on the host, so a drive letter means Windows, where Python installs as `python`.
const python = () => (/^(?:[A-Za-z]:[\\/]|\\\\)/.test(appHome()) ? "python" : "python3");
const failed = message => ({ columns: [], rows: [], error: message });

export async function ask(request, timeout = 120000) {
  const path = `${appHome()}/data/db-browser-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.json`;
  const text = JSON.stringify(request);
  try { await writeTextFile(path, text, null); }
  catch (error) { return failed(`요청 파일을 쓸 수 없습니다: ${error?.message ?? error}`); }
  let result;
  try { result = await exec(python(), [appHome() + "/mods/db-browser/db.py", path], { timeout }); }
  catch (error) { result = { code: -1, stdout: "", stderr: String(error?.message ?? error) }; }
  try { return JSON.parse(result.stdout); }
  catch {
    // Python never started, so the request is still on disk: blank it.
    await writeTextFile(path, "{}", text).catch(() => null);
    return failed((result.stderr || result.stdout || "").trim() || "db.py를 실행할 수 없습니다. Python 설치를 확인하세요.");
  }
}

// Runs SQL on a connection. `sql` is text, or a list of statements to run in one transaction.
// Returns { columns, rows, truncated, error }: rows are strings, null for NULL. Errors are text, never thrown.
export function query(conn, password, sql, timeout = 60000) {
  const body = Array.isArray(sql) ? { statements: sql, transaction: true } : { sql };
  return ask({ action: "query", conn, password: password ?? "", ...body }, timeout);
}

export const loadPassword = async id => (await ask({ action: "password", op: "load", id }, 15000)).value ?? null;
export const savePassword = (id, password) => ask({ action: "password", op: "save", id, password }, 15000);
export const forgetPassword = id => ask({ action: "password", op: "forget", id }, 15000);
export const ideaSources = folder => ask({ action: "idea", folder }, 15000);
