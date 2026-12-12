import postgres from 'postgres';

const clients = new WeakMap();
const ids = { empleados:'id_empleado', tareas:'id_tarea', comentarios_tarea:'id_comentario', anuncios:'id_anuncio', tareas_express:'id', administrador:'id_administrador', trabajadores:'id_trabajador', areas_trabajo:'id_area', notificaciones_tarea:'id_notificacion' };
function client(env) {
  if (!env?.HYPERDRIVE?.connectionString) throw new Error('Falta el binding HYPERDRIVE.');
  if (!clients.has(env)) clients.set(env, postgres(env.HYPERDRIVE.connectionString, { max: 5, idle_timeout: 30, connect_timeout: 10, prepare: false }));
  return clients.get(env);
}
function pgSql(source, params, context = {}) {
  const ignore = /\bINSERT\s+OR\s+IGNORE\s+INTO\b/i.test(source);
  let sql = source.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT INTO')
    .replace(/\bCOLLATE\s+NOCASE\b/gi, '')
    .replace(/\bLIKE\b/gi, 'ILIKE')
    .replace(/\bmax\(\s*0\s*,\s*(\w+\s*-\s*\d+)\s*\)/gi, 'GREATEST(0, $1)')
    .replace(/\bjson_array_length\((\w+)\)/gi, 'jsonb_array_length($1::jsonb)')
    .replace(/\bgroup_concat\(([^,()]+),\s*'([^']*)'\)/gi, "string_agg($1::text, '$2')")
    .replace(/\bIS\s+(\$\d+|\?)/gi, 'IS NOT DISTINCT FROM $1');
  const values = [...params];
  sql = sql.replace(/\blast_insert_rowid\(\)/gi, () => {
    if (context.lastId === undefined || context.lastId === null) throw new Error('La consulta necesita el ID generado por la instrucción anterior.');
    values.push(context.lastId);
    return `$${values.length}`;
  });
  sql = sql.replace(/\bchanges\(\)\s*=\s*1/gi, () => {
    values.push(context.lastChanges || 0);
    return `$${values.length} = 1`;
  });
  let index = 0;
  sql = sql.replace(/\?/g, () => `$${++index}`);
  // INSERT OR IGNORE se expresa con la cláusula estándar de PostgreSQL.
  if (ignore && !/\bON\s+CONFLICT\b/i.test(sql)) {
    const returningAt = sql.search(/\s+RETURNING\s+/i);
    sql = returningAt < 0 ? `${sql} ON CONFLICT DO NOTHING` : `${sql.slice(0, returningAt)} ON CONFLICT DO NOTHING${sql.slice(returningAt)}`;
  }
  return { sql, values };
}
function compatRow(row) {
  if (!row) return row;
  const out = { ...row };
  for (const [key, value] of Object.entries(row)) if (key.toUpperCase() !== key) out[key.toUpperCase()] = value;
  return out;
}
class Statement {
  constructor(env, source, params = []) { this.env = env; this.source = source; this.params = params; }
  bind(...params) { return new Statement(this.env, this.source, params); }
  async first(tx = null, context = {}) {
    const { sql, values } = pgSql(this.source, this.params, context);
    const rows = await (tx || client(this.env)).unsafe(sql, values);
    return compatRow(rows[0] || null);
  }
  async all(tx = null, context = {}) {
    const { sql, values } = pgSql(this.source, this.params, context);
    const rows = await (tx || client(this.env)).unsafe(sql, values);
    return { results: rows.map(compatRow), success: true };
  }
  async run(tx = null, context = {}) {
    let source = this.source;
    const match = source.match(/^\s*INSERT\s+(?:OR\s+IGNORE\s+)?INTO\s+(\w+)/i);
    const table = match?.[1]?.toLowerCase();
    const idColumn = ids[table];
    if (idColumn && !/\bRETURNING\b/i.test(source)) source += ` RETURNING ${idColumn}`;
    const { sql, values } = pgSql(source, this.params, context);
    const rows = await (tx || client(this.env)).unsafe(sql, values);
    const id = idColumn ? rows[0]?.[idColumn] ?? null : null;
    return { success: true, meta: { changes: rows.count ?? rows.length, last_row_id: id }, rows: rows.map(compatRow) };
  }
}
class Database {
  constructor(env) { this.env = env; }
  prepare(sql) { return new Statement(this.env, sql); }
  async batch(statements) {
    const sql = client(this.env);
    return sql.begin(async tx => {
      const results = [];
      let lastId = null, lastChanges = 0;
      for (const statement of statements) {
        const result = await statement.run(tx, { lastId, lastChanges });
        if (result.meta.last_row_id !== null) lastId = result.meta.last_row_id;
        lastChanges = result.meta.changes;
        results.push(result);
      }
      return results;
    });
  }
  async exec(query) { return client(this.env).unsafe(query); }
}
export function installDatabase(env) { env.PG = new Database(env); return env.PG; }


