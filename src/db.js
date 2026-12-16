// Capa de acceso PostgreSQL compatible con la interfaz D1 usada por las rutas.
// Binding: DB = Hyperdrive (connectionString). Usa la dependencia `postgres`.
import postgres from 'postgres';

function connection(env) {
  if (!env?.DB?.connectionString) throw new Error('El binding DB debe exponer connectionString (Hyperdrive/PostgreSQL).');
  // Hyperdrive mantiene el pool remoto. Un cliente nuevo por request evita
  // compartir promesas/conexiones atadas al contexto de otra solicitud Worker.
  // Se conservan las opciones del adaptador que confirmaste que te funciona.
  return postgres(env.DB.connectionString, { prepare: false, ssl: false });
}

// Convierte sintaxis SQLite que sí se usa en este backend. Los identificadores
// del dump son no entrecomillados, por lo que PostgreSQL los resuelve en minúscula.
function compile(source, values, { batch = false, previousChanges = 1 } = {}) {
  let text = source.trim().replace(/;\s*$/, '');
  const ignore = /\bINSERT\s+OR\s+IGNORE\s+INTO\b/i.test(text);
  text = text.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT INTO')
    .replace(/\bCOLLATE\s+NOCASE\b/gi, 'COLLATE "C"')
    .replace(/\bmax\s*\(\s*0\s*,/gi, 'GREATEST(0,')
    .replace(/\bchanges\s*\(\s*\)\s*=\s*1/gi, 'TRUE')
    .replace(/\bIS\s+\?/gi, 'IS NOT DISTINCT FROM ?')
    .replace(/last_insert_rowid\s*\(\s*\)/gi, 'lastval()')
    .replace(/\bstrftime\('%Y-%m-%dT%H:%M:%SZ',\s*([^,)]+)\)/gi, `to_char($1::timestamp AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')`)
    .replace(/\bjson_array_length\(([^()]+)\)/gi, 'jsonb_array_length($1::jsonb)')
    .replace(/\bgroup_concat\(([^,()]+),\s*'([^']*)'\)/gi, "string_agg($1::text, '$2')")
    .replace(/\bsubstr\(/gi, 'substring(');
  let i = 0;
  text = text.replace(/\?/g, () => `$${++i}`).replace(/\bLIKE\b/gi, 'ILIKE');
  // D1 changes() was used to guard the second statement of a batch.
  if (/\bTRUE\b/.test(text) && /UPDATE\s+Tareas_Detalle/i.test(text) && previousChanges === 0) text += ' AND FALSE';
  if (ignore && !/\bON\s+CONFLICT\b/i.test(text)) text += ' ON CONFLICT DO NOTHING';
  // Inserts need RETURNING to preserve D1 last_row_id behavior.
  if (/^INSERT\b/i.test(text) && !/\bRETURNING\b/i.test(text)) {
    const table = text.match(/^INSERT\s+INTO\s+([\w"]+)/i)?.[1]?.replaceAll('"','').toLowerCase();
    const ids = { anuncios:'id_anuncio', asistencia:'id_asistencia', tareas:'id_tarea', comentarios_tarea:'id_comentario', notificaciones_tarea:'id_notificacion', tareas_express:'id', empleados:'id_empleado', areas_trabajo:'id_area', administrador:'id_administrador', trabajadores:'id_trabajador' };
    if (ids[table]) text += ` RETURNING ${ids[table]} AS __insert_id`;
  }
  return { text, values };
}

class Statement {
  constructor(db, text, values = []) { this.db = db; this.text = text; this.values = values; }
  bind(...values) { return new Statement(this.db, this.text, values); }
  async first() { const { text, values } = compile(this.text, this.values); const rows = await this.db.sql.unsafe(text, values); return rows[0] ?? null; }
  async all() { const { text, values } = compile(this.text, this.values); const rows = await this.db.sql.unsafe(text, values); return { results: rows, success: true, meta: { changes: rows.count ?? rows.length } }; }
  async run() { const { text, values } = compile(this.text, this.values); const rows = await this.db.sql.unsafe(text, values); return result(rows); }
}
function result(rows) { const count = rows.count ?? rows.length; return { success: true, results: rows, meta: { changes: count, last_row_id: rows[0]?.__insert_id ?? null } }; }

export class Database {
  constructor(sql) { this.sql = sql; this.raw = sql; this.close = () => sql.end(); }
  prepare(text) { return new Statement(this, text); }
  async batch(statements) {
    return this.sql.begin(async tx => {
      const output = []; let previousChanges = 1, previousInsertId = null;
      for (const statement of statements) {
        if (/\bchanges\s*\(\s*\)/i.test(statement.text) && previousChanges === 0) { output.push({ success: true, results: [], meta: { changes: 0, last_row_id: null } }); continue; }
        let source = statement.text;
        if (/\blast_insert_rowid\s*\(\s*\)/i.test(source)) {
          if (previousInsertId === null) throw new Error('last_insert_rowid() se usó antes de insertar un ID.');
          source = source.replace(/\blast_insert_rowid\s*\(\s*\)/gi, String(previousInsertId));
        }
        const { text, values } = compile(source, statement.values, { batch: true, previousChanges });
        const rows = await tx.unsafe(text, values); const r = result(rows);
        previousChanges = r.meta.changes;
        if (r.meta.last_row_id !== null) previousInsertId = r.meta.last_row_id;
        output.push(r);
      }
      return output;
    });
  }
}

export function crearAdaptadorPostgres(env) {
  return new Database(connection(env));
}

export function withDatabase(env) {
  if (env.DB?.prepare) return env;
  return { ...env, DB: crearAdaptadorPostgres(env) };
}
