// Portal de socios: cookie y sesiones propias, sin acceso a las rutas de empleados.
import { HttpError, json, readJson, text } from '../lib/http.js';
import { hashPin, verifyPin } from '../lib/security.js';
import { limit } from '../lib/rate-limit.js';
import { all, one, idOf, propose, upload, fileResponse } from './socios.js';

const now = () => Math.floor(Date.now() / 1000);
const sha = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, '0')).join('');
const token = (request) => (request.headers.get('Cookie') || '').match(/(?:^|;\s*)socio_session=([\w-]{36})/)?.[1];
const cookie = (value, url, age) => `socio_session=${value}; Path=/api/socio; HttpOnly; SameSite=Strict; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}`;

// Admin: crea, cambia o desactiva el acceso. Siempre cierra las sesiones abiertas.
export async function acceso({ request, env, params }) {
  const b = await readJson(request), id = idOf(params.id);
  const correo = text(b.correo, { field: 'Correo', max: 160 }).toLowerCase();
  const clave = text(b.clave, { field: 'Contraseña', min: 10, max: 128 });
  if (clave.length < 10) throw new HttpError(400, 'La contraseña necesita al menos 10 caracteres.');
  if (await one(env, 'SELECT 1 AS ok FROM socios WHERE correo=? AND id<>?', correo, id)) throw new HttpError(409, 'Ese correo ya está en uso.');
  await env.DB.batch([
    env.DB.prepare('UPDATE socios SET correo=?,clave=?,activo=? WHERE id=?').bind(correo, await hashPin(clave), b.activo !== 'no', id),
    env.DB.prepare('DELETE FROM socio_sesiones WHERE socio_id=?').bind(id),
  ]);
  return json({ ok: true });
}
export async function login({ request, env, url }) {
  await limit(env.DB, 'socio-ip', request.headers.get('CF-Connecting-IP') || 'local', 30, 900);
  const b = await readJson(request), correo = String(b.correo || '').trim().toLowerCase().slice(0, 160), clave = String(b.clave || '').slice(0, 128);
  const release = await limit(env.DB, 'socio-login', correo, 5, 900);
  const s = await one(env, 'SELECT id,clave FROM socios WHERE correo=? AND activo', correo);
  const ok = s ? await verifyPin(clave, s.clave) : (await hashPin(clave), false);
  if (!ok) throw new HttpError(401, 'Correo o contraseña incorrectos.');
  await release();
  const t = crypto.randomUUID();
  await env.DB.prepare('DELETE FROM socio_sesiones WHERE expira<=?').bind(now()).run();
  await env.DB.prepare('INSERT INTO socio_sesiones(token_hash,socio_id,expira) VALUES(?,?,?)').bind(await sha(t), s.id, now() + 28800).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(t, url, 28800) });
}
export async function logout({ request, env, url }) {
  const t = token(request);
  if (t) await env.DB.prepare('DELETE FROM socio_sesiones WHERE token_hash=?').bind(await sha(t)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('', url, 0) });
}
const guard = (handler) => async (ctx) => {
  const t = token(ctx.request);
  const socio = t && await one(ctx.env, 'SELECT s.id,s.nombre,s.especialidad FROM socio_sesiones x JOIN socios s ON s.id=x.socio_id WHERE x.token_hash=? AND x.expira>? AND s.activo', await sha(t), now());
  if (!socio) throw new HttpError(401, 'Inicia sesión.');
  await limit(ctx.env.DB, 'socio-api', String(socio.id), 120, 60);
  return handler({ ...ctx, socio });
};
export const panel = guard(async ({ env, socio }) => json({
  socio,
  abiertos: await all(env, "SELECT id,titulo,entregable,precio::float8 AS precio,plazo_max FROM encargos WHERE estado='abierto' AND especialidad=? AND (solo_socio_id IS NULL OR solo_socio_id=?) ORDER BY id DESC", socio.especialidad, socio.id),
  ofertas: await all(env, 'SELECT id,encargo_id,autor,monto::float8 AS monto,dias,mensaje,rechazada FROM encargo_ofertas WHERE socio_id=? ORDER BY id', socio.id),
  mios: await all(env, "SELECT id,titulo,entregable,estado,monto::float8 AS monto,to_char(vence,'DD/MM/YYYY') AS vence,archivo_nombre FROM encargos WHERE socio_id=? ORDER BY id DESC", socio.id),
}));
export const ofertar = guard(async ({ request, env, params, socio }) => {
  await propose(env, idOf(params.id), socio.id, 'socio', await readJson(request));
  return json({ ok: true }, 201);
});
// El socio acepta la última contraoferta de la empresa: cierra el trato de forma atómica.
export const aceptar = guard(async ({ env, params, socio }) => {
  const r = await one(env, "UPDATE encargos e SET estado='en_curso',socio_id=o.socio_id,monto=o.monto,vence=(now() AT TIME ZONE 'America/Lima')::date+o.dias FROM encargo_ofertas o WHERE e.id=? AND e.estado='abierto' AND o.encargo_id=e.id AND o.autor='empresa' AND NOT o.rechazada AND o.id=(SELECT max(n.id) FROM encargo_ofertas n WHERE n.encargo_id=e.id AND n.socio_id=?) RETURNING e.id", idOf(params.id), socio.id);
  if (!r) throw new HttpError(409, 'La oferta ya no está disponible.');
  return json({ ok: true });
});
const own = async (env, id, socio) => { if (!await one(env, 'SELECT 1 AS ok FROM encargos WHERE id=? AND socio_id=?', id, socio.id)) throw new HttpError(404, 'Encargo no encontrado.'); return id; };
export const entregar = guard(async ({ request, env, params, url, socio }) => upload(env, request, url, await own(env, idOf(params.id), socio)));
export const descargar = guard(async ({ env, params, socio }) => fileResponse(env, await own(env, idOf(params.id), socio)));
