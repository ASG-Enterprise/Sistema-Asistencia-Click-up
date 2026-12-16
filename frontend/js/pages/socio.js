import { $, esc, toast } from '../ui.js';
const soles = (n) => `S/ ${Number(n).toFixed(2)}`;
const card = (t, html) => `<article class="card" style="margin-bottom:16px"><h2>${esc(t)}</h2>${html}</article>`;
const input = (label, attrs) => `<div class="form-field"><label>${label}<input ${attrs} required></label></div>`;
const loginForm = () => { $('#view').innerHTML = card('Ingresar', `<form class="form-grid" data-url="login">${input('Correo', 'name="correo" type="email"')}${input('Contraseña', 'name="clave" type="password"')}<div class="full"><button class="btn">Ingresar</button></div></form>`); };

async function call(path, options) {
  const res = await fetch(`/api/socio/${path}`, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.detail || 'No se pudo completar.'), { status: res.status });
  return body;
}
async function load() {
  let d;
  try { d = await call('panel'); } catch (err) { if (err.status === 401) return loginForm(); throw err; }
  const abiertos = d.abiertos.map((e) => {
    const mine = d.ofertas.filter((o) => o.encargo_id === e.id), last = mine.at(-1);
    if (last?.rechazada) return card(e.titulo, '<p>Tu propuesta no fue aceptada.</p>');
    let body = `<p>${esc(e.entregable)}</p><p>Precio inicial ${soles(e.precio)}${e.plazo_max ? ` · máximo ${e.plazo_max} días` : ''}</p>`;
    if (last?.autor === 'socio') return card(e.titulo, `${body}<p>Propusiste ${soles(last.monto)} en ${last.dias} días. Esperando respuesta.</p>`);
    if (last?.mensaje) body += `<p>«${esc(last.mensaje)}»</p>`;
    if (last) body += `<p>Te ofrecen ${soles(last.monto)} en ${last.dias} días <button class="btn sm" data-post="encargos/${e.id}/aceptar">Aceptar</button></p>`;
    return card(e.titulo, `${body}<form class="form-grid" data-url="encargos/${e.id}/ofertas">${input('Tu precio (S/)', `name="monto" type="number" min="1" step="0.01" value="${last?.monto ?? e.precio}"`)}${input('Días', `name="dias" type="number" min="1" max="${e.plazo_max || 90}"`)}<div class="form-field"><label>Mensaje (opcional)<input name="mensaje" maxlength="500"></label></div><div class="full"><button class="btn">Enviar propuesta</button></div></form>`);
  }).join('') || '<p>No hay encargos abiertos de tu especialidad.</p>';
  const mios = d.mios.map((e) => card(e.titulo, `<p>${esc(e.entregable)}</p><p>${soles(e.monto)} · vence ${e.vence}</p>` + (e.estado === 'en_curso'
    ? `<label>Subir entrega (máx. 25 MiB)<input type="file" data-upload="${e.id}"></label>`
    : `<p>${e.estado === 'aprobado' ? 'Aprobado, pago registrado' : 'En revisión'} · <a href="/api/socio/encargos/${e.id}/entrega">${esc(e.archivo_nombre)}</a></p>`))).join('') || '<p>Aún no tienes tratos cerrados.</p>';
  $('#view').innerHTML = `<p>${esc(d.socio.nombre)} · ${esc(d.socio.especialidad)} <button class="btn sm outline" data-post="logout">Salir</button></p><h2>Ofertas disponibles</h2>${abiertos}<h2>Mis encargos</h2>${mios}`;
}
async function act(control, path, options) {
  control.disabled = true;
  try { await call(path, options); await load(); } catch (err) { toast(err.message, 'error'); control.disabled = false; }
}
const post = (b) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
$('#view').addEventListener('submit', (ev) => { ev.preventDefault(); act(ev.submitter, ev.target.dataset.url, post(Object.fromEntries(new FormData(ev.target)))); });
$('#view').addEventListener('click', (ev) => { const b = ev.target.closest('[data-post]'); if (b) act(b, b.dataset.post, post({})); });
$('#view').addEventListener('change', (ev) => { const file = ev.target.files?.[0]; if (file) act(ev.target, `encargos/${ev.target.dataset.upload}/entrega?nombre=${encodeURIComponent(file.name)}`, { method: 'PUT', body: file }); });
load().catch((err) => toast(err.message, 'error'));
