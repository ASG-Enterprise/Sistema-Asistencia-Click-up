import { HttpError, intParam, json, readJson, text } from '../lib/http.js';
export const all = async (env, sql, ...v) => (await env.DB.prepare(sql).bind(...v).all()).results;
export const one = (env, sql, ...v) => env.DB.prepare(sql).bind(...v).first();
export const idOf = (v) => intParam(v, { min: 1, max: 2147483647, fallback: 0 });
const money = (v) => { const n = Number(v); if (!(n > 0 && n <= 1e6)) throw new HttpError(400, 'Monto no válido.'); return Math.round(n * 100) / 100; };
const days = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 90) throw new HttpError(400, 'El plazo va de 1 a 90 días.'); return n; };

export async function overview({ env }) {
  return json({
    socios: await all(env, "SELECT s.id,s.nombre,s.especialidad,s.correo,s.activo,(count(*) FILTER (WHERE e.estado='aprobado'))::int AS terminados,(count(*) FILTER (WHERE e.estado IN('en_curso','entregado')))::int AS en_curso,round(100*avg((e.entregado_en<=e.vence)::int) FILTER (WHERE e.estado='aprobado'))::int AS a_tiempo,(avg(e.correcciones) FILTER (WHERE e.estado='aprobado'))::float8 AS correcciones,COALESCE(sum(e.monto) FILTER (WHERE e.estado='aprobado'),0)::float8 AS total FROM socios s LEFT JOIN encargos e ON e.socio_id=s.id GROUP BY s.id ORDER BY s.nombre"),
    encargos: await all(env, "SELECT e.id,e.titulo,e.especialidad,e.entregable,e.precio::float8 AS precio,e.plazo_max,e.estado,e.monto::float8 AS monto,to_char(e.vence,'DD/MM/YYYY') AS vence,e.archivo_nombre,e.correcciones,s.nombre AS socio,d.nombre AS solo,e.solo_socio_id FROM encargos e LEFT JOIN socios s ON s.id=e.socio_id LEFT JOIN socios d ON d.id=e.solo_socio_id ORDER BY e.id DESC LIMIT 200"),
    ofertas: await all(env, "SELECT o.id,o.encargo_id,o.socio_id,o.autor,o.monto::float8 AS monto,o.dias,o.mensaje,s.nombre AS socio FROM encargo_ofertas o JOIN socios s ON s.id=o.socio_id JOIN encargos e ON e.id=o.encargo_id WHERE e.estado='abierto' AND NOT o.rechazada ORDER BY o.id"),
    expedientes: await all(env, "SELECT id,titulo FROM expedientes WHERE estado IN('venta','cerrado') ORDER BY id DESC LIMIT 300"),
    pagos: await all(env, "SELECT p.encargo_id,(p.pagado IS NOT NULL) AS pagado,e.titulo,s.nombre AS socio,p.monto::float8 AS monto,to_char(p.fecha AT TIME ZONE 'America/Lima','DD/MM/YYYY') AS fecha FROM socio_pagos p JOIN encargos e ON e.id=p.encargo_id JOIN socios s ON s.id=p.socio_id ORDER BY p.fecha DESC LIMIT 200"),
  });
}
export async function addSocio({ request, env }) {
  const b = await readJson(request);
  await env.DB.prepare('INSERT INTO socios(nombre,especialidad,contacto) VALUES(?,?,?)').bind(text(b.nombre, { field: 'Nombre', max: 120 }), text(b.especialidad, { field: 'Especialidad', max: 80 }), text(b.contacto, { field: 'Contacto', max: 160, required: false })).run();
  return json({ ok: true }, 201);
}
export async function addEncargo({ request, env }) {
  const b = await readJson(request), solo = idOf(b.solo_socio_id) || null, exp = idOf(b.expediente_id) || null;
  if (exp && !await one(env, "SELECT 1 AS ok FROM expedientes WHERE id=? AND estado IN('venta','cerrado')", exp)) throw new HttpError(400, 'Expediente no válido.');
  if (solo && !await one(env, 'SELECT 1 AS ok FROM socios WHERE id=? AND especialidad=?', solo, String(b.especialidad))) throw new HttpError(400, 'Ese socio no es de la especialidad.');
  await env.DB.prepare('INSERT INTO encargos(titulo,especialidad,entregable,precio,plazo_max,solo_socio_id,expediente_id) VALUES(?,?,?,?,?,?,?)').bind(text(b.titulo, { field: 'Título', max: 160 }), text(b.especialidad, { field: 'Especialidad', max: 80 }), text(b.entregable, { field: 'Entregable', max: 2000 }), money(b.precio), b.plazo_max ? days(b.plazo_max) : null, solo, exp).run();
  return json({ ok: true }, 201);
}
export async function addOferta({ request, env, params }) {
  const b = await readJson(request);
  await propose(env, idOf(params.id), idOf(b.socio_id), b.autor === 'empresa' ? 'empresa' : 'socio', b);
  return json({ ok: true }, 201);
}
export async function propose(env, id, socio, autor, b) {
  const job = await one(env, "SELECT e.especialidad,e.plazo_max,e.solo_socio_id FROM encargos e WHERE e.id=? AND e.estado='abierto'", id);
  if (!job) throw new HttpError(409, 'El encargo ya no recibe propuestas.');
  if (!await one(env, 'SELECT 1 AS ok FROM socios WHERE id=? AND especialidad=?', socio, job.especialidad)) throw new HttpError(400, 'El socio no es de esta especialidad.');
  if (job.solo_socio_id && job.solo_socio_id !== socio) throw new HttpError(403, 'Encargo dirigido a otro socio.');
  const monto = money(b.monto), dias = days(b.dias);
  if (job.plazo_max && dias > job.plazo_max) throw new HttpError(400, `El plazo máximo es ${job.plazo_max} días.`);
  const prev = await all(env, 'SELECT autor FROM encargo_ofertas WHERE encargo_id=? AND socio_id=? ORDER BY id DESC', id, socio);
  if (prev[0]?.autor === autor) throw new HttpError(409, 'Hay que esperar la respuesta de la otra parte.');
  if (autor === 'socio' && prev.filter((o) => o.autor === 'socio').length >= 20) throw new HttpError(409, 'El socio llegó a las 20 propuestas.');
  await env.DB.prepare('INSERT INTO encargo_ofertas(encargo_id,socio_id,autor,monto,dias,mensaje) VALUES(?,?,?,?,?,?)').bind(id, socio, autor, monto, dias, text(b.mensaje, { field: 'Mensaje', max: 500, required: false })).run();
}
export async function cerrar({ request, env, params }) {
  const b = await readJson(request);
  const r = await one(env, "UPDATE encargos e SET estado='en_curso',socio_id=o.socio_id,monto=o.monto,vence=(now() AT TIME ZONE 'America/Lima')::date+o.dias FROM encargo_ofertas o WHERE o.id=? AND o.encargo_id=e.id AND e.id=? AND e.estado='abierto' AND NOT o.rechazada AND NOT EXISTS(SELECT 1 FROM encargo_ofertas n WHERE n.encargo_id=o.encargo_id AND n.socio_id=o.socio_id AND n.id>o.id) RETURNING e.id", idOf(b.oferta_id), idOf(params.id));
  if (!r) throw new HttpError(409, 'La propuesta cambió o el encargo ya se cerró.');
  return json({ ok: true });
}
export const entregar = ({ request, env, params, url }) => upload(env, request, url, idOf(params.id));
export async function upload(env, request, url, id) {
  const nombre = (url.searchParams.get('nombre') || '').replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-150);
  if (!nombre) throw new HttpError(400, 'Falta el nombre del archivo.');
  if (Number(request.headers.get('Content-Length')) > 25 * 1048576) throw new HttpError(413, 'Máximo 25 MiB.');
  if (!await one(env, "SELECT 1 AS ok FROM encargos WHERE id=? AND estado='en_curso'", id)) throw new HttpError(409, 'El encargo no espera entrega.');
  const data = await request.arrayBuffer();
  if (!data.byteLength || data.byteLength > 25 * 1048576) throw new HttpError(413, 'El archivo debe pesar entre 1 byte y 25 MiB.');
  const key = `socios/${id}/${crypto.randomUUID()}`;
  await env.ATTACHMENTS.put(key, data);
  const r = await one(env, "UPDATE encargos SET estado='entregado',entregado_en=(now() AT TIME ZONE 'America/Lima')::date,archivo_key=?,archivo_nombre=? WHERE id=? AND estado='en_curso' RETURNING id", key, nombre, id);
  if (!r) { await env.ATTACHMENTS.delete(key); throw new HttpError(409, 'Ya se registró una entrega.'); }
  return json({ ok: true }, 201);
}
export const descargar = ({ env, params }) => fileResponse(env, idOf(params.id));
export async function fileResponse(env, id) {
  const r = await one(env, 'SELECT archivo_key,archivo_nombre FROM encargos WHERE id=?', id);
  const obj = r?.archivo_key && await env.ATTACHMENTS.get(r.archivo_key);
  if (!obj) throw new HttpError(404, 'Archivo no encontrado.');
  return new Response(obj.body, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(r.archivo_nombre)}`, 'Cache-Control': 'private, no-store' } });
}
export async function aprobar({ env, params }) {
  const r = await one(env, "WITH u AS (UPDATE encargos SET estado='aprobado' WHERE id=? AND estado='entregado' RETURNING id,socio_id,monto) INSERT INTO socio_pagos(encargo_id,socio_id,monto) SELECT id,socio_id,monto FROM u RETURNING encargo_id", idOf(params.id));
  if (!r) throw new HttpError(409, 'No hay entrega pendiente de aprobar.');
  return json({ ok: true });
}
const change = (sql, error, extra = () => []) => async ({ request, env, params }) => {
  const b = await readJson(request);
  if (!await one(env, sql, ...extra(b), idOf(params.id))) throw new HttpError(409, error);
  return json({ ok: true });
};
export const cancelar = change("UPDATE encargos SET estado='cancelado' WHERE id=? AND estado='abierto' RETURNING id", 'Solo se cancela un encargo sin trato cerrado.');
export const rechazar = change('UPDATE encargo_ofertas SET rechazada=true WHERE socio_id=? AND encargo_id=? AND NOT rechazada RETURNING id', 'No hay propuesta que rechazar.', (b) => [idOf(b.socio_id)]);
export const corregir = change("UPDATE encargos SET estado='en_curso',correcciones=correcciones+1 WHERE id=? AND estado='entregado' RETURNING id", 'No hay entrega por corregir.');
export const pagar = change('UPDATE socio_pagos SET pagado=now() WHERE encargo_id=? AND pagado IS NULL RETURNING encargo_id', 'El pago ya estaba marcado.');
