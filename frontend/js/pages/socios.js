import { initPage } from '../layout.js';
import { $, esc, toast } from '../ui.js';
import { enableMenuKeyboard, message } from '../page-tools.js';

const ESP = ['Arquitectura CAD / Planos', 'Modelado BIM / Revit', 'Desarrollo Full Stack', 'Cálculo Estructural'];
const TABS = { publicar: 'Encargos', ofertas: 'Negociación', entregas: 'Entregas', socios: 'Mis socios', pagos: 'Pagos' };
let data, tab = 'publicar';
const soles = (n) => `S/ ${Number(n).toFixed(2)}`;
const field = (label, input) => `<div class="form-field"><label>${label}${input}</label></div>`;
const opts = (list) => list.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
const card = (title, html) => `<article class="card" style="margin-bottom:16px"><h2>${esc(title)}</h2>${html}</article>`;
const table = (heads, rows) => `<div class="table-wrap"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${heads.length}">Aún no hay registros.</td></tr>`}</tbody></table></div>`;
const form = (url, inner, button) => `<form class="form-grid" data-url="${url}">${inner}<div class="full"><button class="btn">${button}</button></div></form>`;
const esp = field('Especialidad', `<select name="especialidad">${opts(ESP.map((e) => [e, e]))}</select>`);

const views = {
  publicar: () => card('Nuevo encargo', form('/api/encargos',
    field('Trabajo', '<input name="titulo" required maxlength="160">') + esp +
    field('Entregable exacto', '<input name="entregable" required maxlength="2000">') +
    field('Precio inicial (S/)', '<input name="precio" type="number" min="1" step="0.01" required>') +
    field('Plazo máximo en días (opcional)', '<input name="plazo_max" type="number" min="1" max="90">'), 'Publicar encargo')) +
    table(['Encargo', 'Especialidad', 'Estado', 'Socio', 'Monto', 'Vence'], data.encargos.map((e) => [e.titulo, e.especialidad, e.estado.replace('_', ' '), e.socio || '—', soles(e.monto ?? e.precio), e.vence || '—'])),
  ofertas: () => data.encargos.filter((e) => e.estado === 'abierto').map((e) => {
    const last = new Map(data.ofertas.filter((o) => o.encargo_id === e.id).map((o) => [o.socio_id, o]));
    const aptos = data.socios.filter((s) => s.especialidad === e.especialidad);
    const list = [...last.values()].map((o) => `<p>${esc(o.socio)}: ${o.autor === 'socio' ? 'propone' : 'le ofreciste'} ${soles(o.monto)} en ${o.dias} días <button class="btn sm" data-post="/api/encargos/${e.id}/cerrar" data-oferta="${o.id}">Cerrar trato</button></p>`).join('');
    return card(e.titulo, `<p>Precio inicial ${soles(e.precio)}</p>${list}` + (aptos.length ? form(`/api/encargos/${e.id}/ofertas`,
      field('Socio', `<select name="socio_id">${opts(aptos.map((s) => [s.id, s.nombre]))}</select>`) +
      field('Propone', '<select name="autor"><option value="socio">El socio</option><option value="empresa">La empresa</option></select>') +
      field('Monto (S/)', `<input name="monto" type="number" min="1" step="0.01" value="${e.precio}" required>`) +
      field('Días', `<input name="dias" type="number" min="1" max="${e.plazo_max || 90}" required>`), 'Registrar propuesta') : '<p>Registra un socio de esta especialidad.</p>'));
  }).join('') || '<p>No hay encargos abiertos.</p>',
  entregas: () => data.encargos.filter((e) => e.estado !== 'abierto').map((e) => card(e.titulo, `<p>${esc(e.socio)} · ${soles(e.monto)} · ${esc(e.entregable)}</p>` +
    (e.estado === 'en_curso' ? field(`Subir entrega (máx. 25 MiB, vence ${e.vence})`, `<input type="file" data-upload="${e.id}">`)
      : `<p><a class="btn outline sm" href="/api/encargos/${e.id}/entrega">Descargar ${esc(e.archivo_nombre)}</a> ${e.estado === 'entregado' ? `<button class="btn sm" data-post="/api/encargos/${e.id}/aprobar">Aprobar y registrar pago</button>` : 'Aprobado'}</p>`))).join('') || '<p>Todavía no hay tratos cerrados.</p>',
  socios: () => card('Nuevo socio', form('/api/socios', field('Nombre', '<input name="nombre" required maxlength="120">') + esp + field('Contacto', '<input name="contacto" maxlength="160">'), 'Guardar socio')) +
    (data.socios.length ? card('Acceso al portal (/socio)', form('', field('Socio', `<select name="id">${opts(data.socios.map((s) => [s.id, s.nombre]))}</select>`) + field('Correo', '<input name="correo" type="email" required>') + field('Contraseña (mín. 10)', '<input name="clave" type="password" minlength="10" autocomplete="new-password" required>') + field('Estado', '<select name="activo"><option value="si">Activo</option><option value="no">Desactivado</option></select>'), 'Guardar acceso')) : '') +
    table(['Nombre', 'Especialidad', 'Correo', 'Acceso'], data.socios.map((s) => [s.nombre, s.especialidad, s.correo || '—', s.correo && s.activo ? 'Activo' : 'Sin acceso'])),
  pagos: () => table(['Encargo', 'Socio', 'Fecha', 'Monto'], data.pagos.map((p) => [p.titulo, p.socio, p.fecha, soles(p.monto)])),
};

async function call(url, options) {
  const res = await fetch(url, options);
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) location.replace('/');
  if (!res.ok) throw new Error(body.detail || 'No se pudo completar la acción.');
  return body;
}
function render() {
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button type="button" class="btn sm ${k === tab ? '' : 'outline'}" data-tab="${k}">${t}</button>`).join('');
  $('#view').innerHTML = views[tab]();
}
const load = async () => { data = await call('/api/socios'); render(); };
async function act(control, url, options) {
  control.disabled = true;
  try { await call(url, options); toast('Guardado.'); await load(); }
  catch (err) { toast(err.message, 'error'); control.disabled = false; }
}
const post = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function main() {
  await initPage({ role: 'admin', page: 'socios' });
  enableMenuKeyboard();
  $('.main').addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-tab],[data-post]');
    if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; render(); }
    else if (confirm('¿Confirmas esta acción? No se puede deshacer.')) act(t, t.dataset.post, post({ oferta_id: t.dataset.oferta }));
  });
  $('#view').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const values = Object.fromEntries(new FormData(ev.target));
    act(ev.submitter, ev.target.dataset.url || `/api/socios/${values.id}/acceso`, post(values));
  });
  $('#view').addEventListener('change', (ev) => {
    const input = ev.target, file = input.files?.[0];
    if (file) act(input, `/api/encargos/${input.dataset.upload}/entrega?nombre=${encodeURIComponent(file.name)}`, { method: 'PUT', body: file });
  });
  await load();
}
main().catch((err) => message(err));
