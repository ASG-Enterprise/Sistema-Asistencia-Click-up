import { initPage } from '../layout.js';
import { $, esc, toast } from '../ui.js';
import { enableMenuKeyboard, message } from '../page-tools.js';

const ESP = ['Arquitectura CAD / Planos', 'Modelado BIM / Revit', 'Desarrollo Full Stack', 'Cálculo Estructural', 'Otra'];
const FILTERS = { todos: ['Todos', () => true], abierto: ['Negociando', (e) => e.estado === 'abierto'], curso: ['En ejecución', (e) => ['en_curso', 'entregado'].includes(e.estado)], fin: ['Finalizados', (e) => ['aprobado', 'cancelado'].includes(e.estado)] };
let data, tab = 'trabajos', filter = 'todos';

const soles = (n) => `S/ ${Number(n).toFixed(2)}`;
const code = (id) => `OTE-${String(id).padStart(4, '0')}`;
const field = (label, input) => `<div class="form-field"><label>${label}${input}</label></div>`;
const options = (list) => list.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
const esp = () => field('Especialidad', `<select name="especialidad">${options(ESP.map((e) => [e, e]))}</select>`);
const form = (url, inner, label) => `<form class="form-grid" data-url="${url}">${inner}<div class="full"><button class="btn sm">${label}</button></div></form>`;
const button = (label, url, body = {}, style = '') => `<button type="button" class="btn sm ${style}" data-post="${url}" data-body="${esc(JSON.stringify(body))}">${label}</button>`;
const figures = (items) => `<div class="so-figures">${items.map(([k, v]) => `<div><small class="so-meta">${k}</small><b>${esc(v)}</b></div>`).join('')}</div>`;
const card = (e, badge, html) => `<article class="card"><div class="so-head"><span><span class="badge media">${badge}</span> <span class="so-meta">${code(e.id)} · ${esc(e.especialidad)}${e.solo ? ` · solo a ${esc(e.solo)}` : ''}</span></span><b>Inicial ${soles(e.precio)}</b></div><h2>${esc(e.titulo)}</h2><p>${esc(e.entregable)}</p>${html}</article>`;
const empty = (t) => `<p class="so-note">${t}</p>`;
const pill = (key, label, current, attr, n) => `<button type="button" data-${attr}="${key}" aria-pressed="${key === current}">${label}${n === undefined ? '' : ` (${n})`}</button>`;

// Última propuesta vigente de cada socio en un encargo.
const latest = (id) => [...new Map(data.ofertas.filter((o) => o.encargo_id === id).map((o) => [o.socio_id, o])).values()];
const myTurn = () => data.encargos.filter((e) => e.estado === 'abierto').flatMap((e) => latest(e.id)).filter((o) => o.autor === 'socio').length;
const status = (e) => ({ en_curso: e.correcciones ? 'En corrección' : 'En ejecución', entregado: 'Por revisar', aprobado: 'Finalizado', cancelado: 'Cancelado' })[e.estado]
  || (latest(e.id).some((o) => o.autor === 'socio') ? 'Contraoferta recibida' : 'Esperando ofertas');

function offers(e) {
  const blocks = latest(e.id).map((o) => {
    const s = data.socios.find((x) => x.id === o.socio_id), mine = o.autor === 'empresa';
    return `<h3>${esc(o.socio)}</h3>${figures([['Precio inicial', soles(e.precio)], [mine ? 'Tu propuesta' : 'Pide el socio', soles(o.monto)], ['Plazo', `${o.dias} días`], ['Terminados', s.terminados], ['A tiempo', s.a_tiempo === null ? '—' : `${s.a_tiempo}%`]])}
      ${o.mensaje ? `<p>«${esc(o.mensaje)}»</p>` : ''}<div class="so-row">${button(`Cerrar trato por ${soles(o.monto)}`, `/api/encargos/${e.id}/cerrar`, { oferta_id: o.id })}${button('Rechazar propuesta', `/api/encargos/${e.id}/rechazar`, { socio_id: o.socio_id }, 'so-danger')}</div>`;
  }).join('');
  const able = data.socios.filter((s) => s.especialidad === e.especialidad && (!e.solo_socio_id || s.id === e.solo_socio_id));
  return card(e, status(e), blocks + (able.length ? `<details><summary>Registrar o proponer otro precio</summary>${form(`/api/encargos/${e.id}/ofertas`,
    field('Socio', `<select name="socio_id">${options(able.map((s) => [s.id, s.nombre]))}</select>`) + field('Propone', '<select name="autor"><option value="empresa">La empresa</option><option value="socio">El socio</option></select>') +
    field('Precio (S/)', '<input name="monto" type="number" min="1" step="0.01" required>') + field('Días', `<input name="dias" type="number" min="1" max="${e.plazo_max || 90}" required>`) + field('Mensaje (opcional)', '<input name="mensaje" maxlength="500">'), 'Enviar propuesta')}</details>` : '<p>Registra un socio de esta especialidad.</p>'));
}
function delivery(e) {
  const file = `<a class="btn outline sm" href="/api/encargos/${e.id}/entrega">Descargar ${esc(e.archivo_nombre)}</a>`;
  return card(e, status(e), `<p class="so-meta">${esc(e.socio)} · ${soles(e.monto)} · vence ${e.vence}</p>` + (e.estado === 'en_curso'
    ? field('Subir entrega (máx. 25 MiB)', `<input type="file" data-upload="${e.id}">`)
    : `<div class="so-row">${file}${button('Aprobar entrega', `/api/encargos/${e.id}/aprobar`)}${button('Pedir corrección', `/api/encargos/${e.id}/corregir`, {}, 'outline')}</div>`));
}
const table = (heads, rows) => rows.length ? `<div class="table-wrap" tabindex="0"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : empty('Aún no hay registros.');

const views = {
  nuevo: () => `<article class="card"><h2>Nuevo encargo</h2>${form('/api/encargos', field('Trabajo', '<input name="titulo" required maxlength="160">') + esp() +
    field('Entregable exacto', '<input name="entregable" required maxlength="2000">') + field('Precio inicial (S/)', '<input name="precio" type="number" min="1" step="0.01" required>') +
    field('Plazo máximo en días (opcional)', '<input name="plazo_max" type="number" min="1" max="90">') +
    field('Expediente (opcional, para rentabilidad)', `<select name="expediente_id"><option value="">Sin expediente</option>${options(data.expedientes.map((x) => [x.id, `EXP-${String(x.id).padStart(4, '0')} · ${x.titulo}`]))}</select>`) +
    field('Enviar a', `<select name="solo_socio_id"><option value="">Todos los de la especialidad</option>${options(data.socios.map((s) => [s.id, `${s.nombre} (${s.especialidad})`]))}</select>`), 'Publicar encargo')}</article>`,
  trabajos: () => `<div class="so-scroll so-tabs">${Object.entries(FILTERS).map(([k, [t, f]]) => pill(k, t, filter, 'filter', data.encargos.filter(f).length)).join('')}</div>` +
    (data.encargos.filter(FILTERS[filter][1]).map((e) => card(e, status(e), e.estado === 'abierto'
      ? `<div class="so-row"><button type="button" class="btn sm" data-tab="ofertas">Responder oferta</button>${button('Cancelar trabajo', `/api/encargos/${e.id}/cancelar`, {}, 'so-danger')}</div>`
      : `<p class="so-meta">${e.socio ? `${esc(e.socio)} · ${soles(e.monto)}` : ''}</p>`)).join('') || empty('No hay trabajos aquí.')),
  ofertas: () => empty('Si varios socios ofertan, gana el primero con quien cierres el trato.') + (data.encargos.filter((e) => e.estado === 'abierto').map(offers).join('') || empty('No hay encargos abiertos.')),
  entregas: () => data.encargos.filter((e) => ['en_curso', 'entregado'].includes(e.estado)).map(delivery).join('') || empty('No hay entregas pendientes.'),
  socios: () => `<details><summary class="btn sm">+ Registrar socio</summary><article class="card">${form('/api/socios', field('Nombre', '<input name="nombre" required maxlength="120">') + esp() + field('Contacto', '<input name="contacto" maxlength="160">'), 'Guardar socio')}</article></details>` +
    (data.socios.length ? `<details><summary class="btn outline sm">Acceso al portal</summary><article class="card">${form('', field('Socio', `<select name="id">${options(data.socios.map((s) => [s.id, s.nombre]))}</select>`) + field('Correo', '<input name="correo" type="email" required>') + field('Contraseña (mín. 10)', '<input name="clave" type="password" minlength="10" autocomplete="new-password" required>') + field('Estado', '<select name="activo"><option value="si">Activo</option><option value="no">Desactivado</option></select>'), 'Guardar acceso')}</article></details>` : '') +
    table(['Socio', 'Especialidad', 'Terminados', 'En curso', 'A tiempo', 'Correcciones', 'Total aprobado', 'Portal'], data.socios.map((s) => [esc(s.nombre), esc(s.especialidad), s.terminados, s.en_curso, s.a_tiempo === null ? '—' : `${s.a_tiempo}%`, s.correcciones === null ? '—' : s.correcciones.toFixed(1), soles(s.total), s.correo && s.activo ? 'Activo' : 'Sin acceso'])),
  pagos: () => table(['Encargo', 'Socio', 'Aprobado', 'Monto', 'Pago'], data.pagos.map((p) => [esc(p.titulo), esc(p.socio), p.fecha, soles(p.monto), p.pagado ? 'Pagado' : button('Marcar pagado', `/api/encargos/${p.encargo_id}/pagar`)])),
};

function render() {
  const count = (s) => data.encargos.filter((e) => e.estado === s).length, due = data.pagos.filter((p) => !p.pagado);
  $('#kpis').innerHTML = [['Encargos en curso', count('en_curso'), 'Ya tienen socio'], ['Te toca responder', myTurn(), 'Ofertas de socios'], ['Por revisar', count('entregado'), 'Entregas recibidas'], ['Por pagar', soles(due.reduce((t, p) => t + p.monto, 0)), `${due.length} pago(s) pendiente(s)`]]
    .map(([t, v, d], i) => `<div class="${i === 1 && v ? 'hot' : ''}"><small>${t}</small><strong>${v}</strong><small>${d}</small></div>`).join('');
  $('#tabs').innerHTML = [['trabajos', 'Trabajos'], ['ofertas', 'Ofertas', myTurn()], ['entregas', 'Entregas', count('entregado')], ['socios', 'Mis socios'], ['pagos', 'Pagos']].map(([k, t, n]) => pill(k, t, tab, 'tab', n || undefined)).join('');
  $('#view').innerHTML = views[tab]();
}
async function call(url, opts) {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) location.replace('/');
  if (!res.ok) throw new Error(body.detail || 'No se pudo completar la acción.');
  return body;
}
const load = async () => { data = await call('/api/socios'); render(); };
const post = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
async function act(control, url, opts) {
  control.disabled = true;
  try { await call(url, opts); toast('Guardado.'); if (tab === 'nuevo') tab = 'trabajos'; await load(); }
  catch (err) { toast(err.message, 'error'); control.disabled = false; }
}
async function main() {
  await initPage({ role: 'admin', page: 'socios' });
  enableMenuKeyboard();
  const root = $('.main');
  root.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-tab],[data-filter],[data-post],[data-rules],[data-refresh]');
    if (!t || !data) return;
    const d = t.dataset;
    if (d.post) { if (confirm(`¿${t.textContent}?`)) act(t, d.post, post(JSON.parse(d.body))); }
    else if ('rules' in d) $('#rules').hidden = !$('#rules').hidden;
    else if ('refresh' in d) load().catch((err) => toast(err.message, 'error'));
    else { tab = d.tab || tab; filter = d.filter || filter; render(); }
  });
  root.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const values = Object.fromEntries(new FormData(ev.target));
    act(ev.submitter, ev.target.dataset.url || `/api/socios/${values.id}/acceso`, post(values));
  });
  root.addEventListener('change', (ev) => {
    const file = ev.target.files?.[0];
    if (file) act(ev.target, `/api/encargos/${ev.target.dataset.upload}/entrega?nombre=${encodeURIComponent(file.name)}`, { method: 'PUT', body: file });
  });
  await load();
}
main().catch((err) => message(err));
