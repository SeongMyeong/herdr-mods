// The SQL each engine needs for browsing and editing. No herdr imports here, so `node --test` can run it.
// Engines: mysql (MySQL and MariaDB), postgres, oracle, sqlite.

export const ENGINES = [
  { id: "mysql", label: "MySQL / MariaDB", short: "MySQL", port: "3306" },
  { id: "postgres", label: "PostgreSQL", short: "PostgreSQL", port: "5432" },
  { id: "oracle", label: "Oracle", short: "Oracle", port: "1521" },
  { id: "sqlite", label: "SQLite", short: "SQLite", port: "" },
];
export const engineOf = id => ENGINES.find(e => e.id === id) ?? null;

const SYSTEM = {
  mysql: ["information_schema", "performance_schema", "mysql", "sys"],
  postgres: ["information_schema", "pg_catalog", "pg_toast"],
};

export function quoteName(engine, name) {
  const s = String(name);
  return engine === "mysql" ? "`" + s.replaceAll("`", "``") + "`" : '"' + s.replaceAll('"', '""') + '"';
}

// A value as a SQL literal. MySQL reads backslashes as escapes by default; the others do not.
export function literal(engine, value) {
  if (value === null || value === undefined) return "NULL";
  let s = String(value);
  if (engine === "mysql") s = s.replaceAll("\\", "\\\\");
  return "'" + s.replaceAll("'", "''") + "'";
}

const tableRef = (engine, schema, table) => `${quoteName(engine, schema)}.${quoteName(engine, table)}`;
const list = (engine, names) => names.map(n => literal(engine, n)).join(", ");

export function schemasSql(engine) {
  if (engine === "mysql") return `SELECT SCHEMA_NAME AS name FROM information_schema.SCHEMATA WHERE SCHEMA_NAME NOT IN (${list(engine, SYSTEM.mysql)}) ORDER BY 1`;
  if (engine === "postgres") return `SELECT schema_name AS name FROM information_schema.schemata WHERE schema_name NOT IN (${list(engine, SYSTEM.postgres)}) AND schema_name NOT LIKE 'pg\\_temp\\_%' AND schema_name NOT LIKE 'pg\\_toast\\_temp\\_%' ORDER BY 1`;
  if (engine === "sqlite") return "SELECT 'main' AS name";
  return "SELECT USER AS name FROM dual UNION SELECT DISTINCT owner AS name FROM all_tables ORDER BY 1";
}

export function tablesSql(engine, schema) {
  if (engine === "mysql") return `SELECT TABLE_NAME AS name, TABLE_TYPE AS type FROM information_schema.TABLES WHERE TABLE_SCHEMA = ${literal(engine, schema)} ORDER BY TABLE_NAME`;
  if (engine === "postgres") return `SELECT table_name AS name, table_type AS type FROM information_schema.tables WHERE table_schema = ${literal(engine, schema)} ORDER BY table_name`;
  if (engine === "sqlite") return "SELECT name, upper(type) AS type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name";
  return `SELECT table_name AS name, 'TABLE' AS type FROM all_tables WHERE owner = ${literal(engine, schema)} UNION ALL SELECT view_name, 'VIEW' FROM all_views WHERE owner = ${literal(engine, schema)} ORDER BY 1`;
}

// name, type, primary-key flag (1/0) per column, in table order.
export function columnsSql(engine, schema, table) {
  const s = literal(engine, schema), t = literal(engine, table);
  if (engine === "mysql") return `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IF(COLUMN_KEY = 'PRI', 1, 0) AS pk FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ${s} AND TABLE_NAME = ${t} ORDER BY ORDINAL_POSITION`;
  if (engine === "postgres") return `SELECT c.column_name AS name, c.data_type AS type, CASE WHEN k.column_name IS NULL THEN 0 ELSE 1 END AS pk FROM information_schema.columns c LEFT JOIN (SELECT kcu.column_name FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON tc.constraint_schema = kcu.constraint_schema AND tc.constraint_name = kcu.constraint_name AND tc.table_name = kcu.table_name WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = ${s} AND tc.table_name = ${t}) k ON k.column_name = c.column_name WHERE c.table_schema = ${s} AND c.table_name = ${t} ORDER BY c.ordinal_position`;
  if (engine === "sqlite") return `SELECT name, type, CASE WHEN pk > 0 THEN 1 ELSE 0 END AS pk FROM pragma_table_info(${t}) ORDER BY cid`;
  return `SELECT c.column_name AS name, c.data_type AS type, CASE WHEN k.column_name IS NULL THEN 0 ELSE 1 END AS pk FROM all_tab_columns c LEFT JOIN (SELECT cc.column_name FROM all_constraints k JOIN all_cons_columns cc ON k.owner = cc.owner AND k.constraint_name = cc.constraint_name WHERE k.constraint_type = 'P' AND k.owner = ${s} AND k.table_name = ${t}) k ON k.column_name = c.column_name WHERE c.owner = ${s} AND c.table_name = ${t} ORDER BY c.column_id`;
}

export function browseSql(engine, schema, table, offset, limit) {
  const from = `SELECT * FROM ${tableRef(engine, schema, table)}`;
  return engine === "oracle" ? `${from} OFFSET ${Number(offset)} ROWS FETCH NEXT ${Number(limit)} ROWS ONLY` : `${from} LIMIT ${Number(limit)} OFFSET ${Number(offset)}`;
}

// `where` is a list of [column, value] pairs; `value` null means IS NULL.
const whereSql = (engine, where) => where.map(([c, v]) => (v === null
  ? `${quoteName(engine, c)} IS NULL`
  : `${quoteName(engine, c)} = ${literal(engine, v)}`)).join(" AND ");
// Only MySQL can cap a change at one row. The others rely on the primary key in `where`.
const one = engine => (engine === "mysql" ? " LIMIT 1" : "");

// One UPDATE that sets several columns of one row. `sets` is a list of [column, value].
export function updateRowSql(engine, schema, table, where, sets) {
  const assigns = sets.map(([c, v]) => `${quoteName(engine, c)} = ${literal(engine, v)}`).join(", ");
  return `UPDATE ${tableRef(engine, schema, table)} SET ${assigns} WHERE ${whereSql(engine, where)}${one(engine)}`;
}

export function deleteSql(engine, schema, table, where) {
  return `DELETE FROM ${tableRef(engine, schema, table)} WHERE ${whereSql(engine, where)}${one(engine)}`;
}

// `values` is a list of [column, value]; undefined entries are left out so the column takes its default.
export function insertSql(engine, schema, table, values) {
  const given = values.filter(([, v]) => v !== undefined);
  if (!given.length) throw new Error("값을 하나 이상 입력하세요.");
  return `INSERT INTO ${tableRef(engine, schema, table)} (${given.map(([c]) => quoteName(engine, c)).join(", ")}) VALUES (${given.map(([, v]) => literal(engine, v)).join(", ")})`;
}

// A saved connection as the helper wants it. Saved shape: { id, name, engine, host, port, database, mode, user, file }.
export function connection(saved) {
  const engine = saved.engine;
  if (engine === "sqlite") return { id: saved.id, name: saved.name, engine, file: saved.file ?? "" };
  const oracle = engine === "oracle";
  return {
    id: saved.id, name: saved.name, engine, host: saved.host, port: String(saved.port ?? engineOf(engine)?.port ?? ""),
    user: saved.user ?? null, db: oracle ? null : saved.database ?? null,
    service: oracle && saved.mode !== "sid" ? saved.database ?? null : null,
    sid: oracle && saved.mode === "sid" ? saved.database ?? null : null,
  };
}

// What the form saves, or an Error naming the missing field.
export function savedFromForm(engine, mode, values, id) {
  const v = key => String(values[key] ?? "").trim();
  if (engine === "sqlite") {
    if (!v("file")) throw new Error("SQLite 파일 경로를 입력하세요.");
    const file = v("file");
    return { id, name: v("name") || file.split(/[\\/]/).pop(), engine, file };
  }
  if (!v("host")) throw new Error("호스트를 입력하세요.");
  const port = v("port") || engineOf(engine).port;
  if (engine === "oracle" && !v("database")) throw new Error(mode === "sid" ? "SID를 입력하세요." : "서비스 이름을 입력하세요.");
  return { id, name: v("name") || `${v("host")}:${port}`, engine, host: v("host"), port, database: v("database") || null,
    ...(engine === "oracle" ? { mode } : {}), user: v("user") || null };
}

export const needsPassword = saved => saved.engine !== "sqlite";
// A wrong password, as each client words it: forget the saved one so it is asked again.
export const wrongPassword = error => /ORA-01017|Access denied|ERROR 1045|invalid username|password authentication failed|no password supplied/i.test(error ?? "");
