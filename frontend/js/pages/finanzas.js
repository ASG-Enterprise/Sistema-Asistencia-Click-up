import { initPage } from '../layout.js';
import { $, esc, toast } from '../ui.js';
import { enableMenuKeyboard, message } from '../page-tools.js';
import { toCSV, download } from '../report-export.js';

const ROLE = document.body.dataset.role, ADMIN = ROLE === 'admin';
const ESTADOS = { presupuesto: 'Presupuesto', venta: 'Vendido', cerrado: 'Cerrado', rechazado: 'Rechazado', anulado: 'Anulado' };
const TIPOS = { factura: 'Factura', boleta: 'Boleta', recibo_honorarios: 'Recibo por honorarios', nota_venta: 'Nota de venta' };
const CATEGORIAS = ['planilla', 'alquiler', 'servicios', 'operativo', 'externos', 'merma', 'impuestos', 'otro'];
const MEDIOS = { transferencia: 'Transferencia', efectivo: 'Efectivo', yape_plin: 'Yape / Plin', tarjeta: 'Tarjeta', otro: 'Otro' };
const CONCEPTOS = { venta: 'Venta', tecnico: 'Técnico', oficina: 'Oficina', fondo: 'Fondo' };
const TABS = ADMIN
  ? [['resumen', 'Resumen'], ['expedientes', 'Ventas y presupuestos'], ['comprobantes', 'Comprobantes'], ['caja', 'Caja'], ['agenda', 'Agenda'], ['reparto', 'Reparto %'], ['rentabilidad', 'Rentabilidad'], ['equipo', 'Equipo y bonos'], ['bitacora', 'Trazabilidad']]
  : [['resumen', 'Mi resumen'], ['expedientes', 'Mis ventas'], ['comprobantes', 'Comprobantes'], ['comisiones', 'Mis comisiones'], ['bitacora', 'Mis operaciones']];
let data, tab = 'resumen', filtro = 'abiertos', persona = '', periodo = '';

const soles = (n) => `S/ ${Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pctTxt = (n) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${n.toFixed(1)}%`);
const exp = (id) => `EXP-${String(id).padStart(4, '0')}`;
const num = (c) => `${c.serie}-${String(c.numero).padStart(6, '0')}`;
const sum = (list, f) => list.reduce((t, x) => t + (typeof f === 'function' ? f(x) : x[f]), 0);
const field = (label, input, full = false) => `<div class="form-field${full ? ' full' : ''}"><label>${label}${input}</label></div>`;
const options = (list, selected) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(selected ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('');
const select = (name, list, selected, empty) => `<select name="${name}">${empty ? `<option value="">${empty}</option>` : ''}${options(list, selected)}</select>`;
const input = (name, type = 'text', more = '') => `<input name="${name}" type="${type}" ${type === 'number' ? `${more.includes('step=') ? '' : 'step="0.01"'} ${more.includes('min=') ? '' : 'min="0"'}` : ''} ${more}>`;
const form = (url, inner, label, method = 'POST') => `<form class="form-grid" data-url="${url}" data-method="${method}">${inner}<div class="full"><button class="btn sm">${label}</button></div></form>`;
const details = (summary, html) => `<details><summary class="btn outline sm">${summary}</summary><article class="card">${html}</article></details>`;
const button = (label, url, body = {}, style = '', method = 'POST') => `<button type="button" class="btn sm ${style}" data-post="${url}" data-method="${method}" data-body="${esc(JSON.stringify(body))}">${label}</button>`;
const empty = (t) => `<p class="so-note">${t}</p>`;
const pill = (key, label, current, attr, n) => `<button type="button" data-${attr}="${key}" aria-pressed="${key === current}">${label}${n === undefined ? '' : ` (${n})`}</button>`;
const kpis = (items) => `<div class="so-scroll so-kpis">${items.map(([t, v, d, hot]) => `<div class="${hot ? 'hot' : ''}"><small>${t}</small><strong>${v}</strong><small>${d || ''}</small></div>`).join('')}</div>`;
const table = (name, heads, rows) => rows.length ? `<div class="fz-table"><div class="so-row fz-tools"><b>${name}</b><button type="button" class="btn outline sm" data-csv="${esc(name)}">Exportar CSV</button></div><div class="table-wrap" tabindex="0"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>` : empty(`${name}: aún no hay registros.`);
const gente = () => data.gente.map((g) => [g.id, `${g.codigo || '—'} · ${g.nombre}`]);
const quien = (nombre, codigo) => nombre ? `${esc(nombre)} <span class="so-meta">${esc(codigo || '')}</span>` : '<span class="so-meta">Sin asignar</span>';
const turno = (v) => v === true ? '<span class="badge baja">En turno</span>' : v === false ? '<span class="badge alta">Fuera de turno</span>' : '<span class="so-meta">—</span>';
const margen = (ingresos, costos) => (ingresos > 0 ? (100 * (ingresos - costos)) / ingresos : null);
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });

// ---------- Vistas ----------
function resumen() {
  const ventas = data.expedientes.filter((e) => ['venta', 'cerrado'].includes(e.estado));
  const porCobrar = sum(ventas, (e) => e.monto - e.cobrado), cobrado = sum(data.cobros, 'monto');
  if (!ADMIN) {
    const yo = data.ranking[0] || {}, pend = data.repartos.filter((r) => !r.pagado && r.empleado_id === data.yo);
    return kpis([['Presupuestos del mes', yo.presupuestos ?? 0, soles(yo.presupuestado)], ['Ventas cerradas del mes', yo.ventas ?? 0, soles(yo.vendido)], ['Comisiones del mes', soles(yo.comisiones), 'Según el reparto %'],
      ['Comisiones por cobrar', soles(sum(pend, 'monto')), `${pend.length} pendiente(s)`, pend.length], ['Horas asistidas', yo.horas_asistidas ?? 0, yo.horas_asistidas ? `${soles(yo.vendido / yo.horas_asistidas)} vendidos por hora` : 'Según tu asistencia'],
      ['Saldo por cobrar a clientes', soles(porCobrar), 'De tus ventas']]) + empty('Cada presupuesto, venta, comprobante y hora que registras queda a tu nombre y código, junto con tu estado de asistencia en ese momento.');
  }
  const mes = data.flujo.at(-1) || {}, egresosMes = mes.fijos + mes.variables + mes.externos + mes.comisiones + mes.bonos;
  const pend = data.repartos.filter((r) => !r.pagado && ['venta', 'tecnico'].includes(r.concepto)), fondo = (c) => data.fondos.find((f) => f.concepto === c)?.monto || 0;
  const limite = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Lima' }), proximos = data.agenda.filter((v) => !v.hecho && v.vence <= limite);
  const sinConfig = data.servicios.filter((s) => s.activo && s.pct_venta === null);
  const max = Math.max(1, ...data.flujo.map((m) => Math.max(m.ingresos, m.fijos + m.variables + m.externos + m.comisiones + m.bonos)));
  const bar = (v, cls) => `<span class="fz-bar ${cls}" style="width:${(100 * v) / max}%"></span>`;
  return (sinConfig.length ? `<p class="so-note">Falta definir el reparto % de: <b>${sinConfig.map((s) => esc(s.nombre)).join(', ')}</b>. Hasta entonces no se pueden registrar cobros de esos servicios. <button class="btn outline sm" data-tab="reparto">Configurar</button></p>` : '')
    + (proximos.length ? `<p class="so-note"><b>Agenda:</b> ${proximos.map((v) => `${esc(v.titulo)} (${v.tipo === 'pagar' ? 'pagar' : 'cobrar'} ${soles(v.monto)} · ${v.vence < hoy() ? 'VENCIDO' : v.vence})`).join(' · ')} <button class="btn outline sm" data-tab="agenda">Ver agenda</button></p>` : '')
    + kpis([['Cobrado en el mes', soles(cobrado), `${data.cobros.length} cobro(s)`], ['Egresos del mes', soles(egresosMes), 'Gastos + externos + comisiones + bonos'], ['Resultado de caja', soles(cobrado - egresosMes), 'Ingresos − egresos', cobrado - egresosMes < 0],
      ['Por cobrar a clientes', soles(porCobrar), `${ventas.filter((e) => e.monto > e.cobrado).length} expediente(s)`], ['Comisiones por pagar', soles(sum(pend, 'monto')), `${pend.length} reparto(s)`], ['Fondo acumulado', soles(fondo('fondo')), `Oficina: ${soles(fondo('oficina'))}`]])
    + `<article class="card"><h2>Flujo de caja · últimos 12 meses</h2><p class="so-meta"><span class="fz-bar in fz-key"></span> Ingresos <span class="fz-bar out fz-key"></span> Egresos</p>
      ${data.flujo.map((m) => { const e = m.fijos + m.variables + m.externos + m.comisiones + m.bonos; return `<div class="fz-flow"><span>${m.periodo}</span><div>${bar(m.ingresos, 'in')}${bar(e, 'out')}</div><b class="${m.ingresos - e < 0 ? 'fz-neg' : ''}">${soles(m.ingresos - e)}</b></div>`; }).join('')}</article>`
    + table('Flujo mensual', ['Mes', 'Ingresos', 'Fijos', 'Variables', 'Externos', 'Comisiones', 'Bonos', 'Resultado'], data.flujo.map((m) => [m.periodo, soles(m.ingresos), soles(m.fijos), soles(m.variables), soles(m.externos), soles(m.comisiones), soles(m.bonos), soles(m.ingresos - m.fijos - m.variables - m.externos - m.comisiones - m.bonos)]));
}

const FILTROS = { abiertos: ['Presupuestos', (e) => e.estado === 'presupuesto'], ventas: ['Vendidos', (e) => e.estado === 'venta'], cerrados: ['Cerrados', (e) => e.estado === 'cerrado'], otros: ['Rechazados / anulados', (e) => ['rechazado', 'anulado'].includes(e.estado)], todos: ['Todos', () => true] };
function expediente(e) {
  const mio = e.vendedor_id === data.yo, saldo = e.monto - e.cobrado, actions = [];
  if (e.estado === 'presupuesto' && (mio || ADMIN)) actions.push(button('Cerrar venta', `/api/finanzas/expedientes/${e.id}/estado`, { estado: 'venta' }), button('Cliente rechazó', `/api/finanzas/expedientes/${e.id}/estado`, { estado: 'rechazado' }, 'outline'));
  if (e.estado === 'rechazado' && (mio || ADMIN)) actions.push(button('Reabrir presupuesto', `/api/finanzas/expedientes/${e.id}/estado`, { estado: 'presupuesto' }, 'outline'));
  if (ADMIN && e.estado === 'venta') actions.push(button('Cerrar expediente', `/api/finanzas/expedientes/${e.id}/estado`, { estado: 'cerrado' }, 'outline'));
  if (ADMIN && !['anulado', 'cerrado'].includes(e.estado) && !e.cobrado) actions.push(button('Anular', `/api/finanzas/expedientes/${e.id}/estado`, { estado: 'anulado' }, 'so-danger'));
  const vendido = ['venta', 'cerrado'].includes(e.estado);
  const forms = vendido ? [
    details('Emitir comprobante', form('/api/finanzas/comprobantes', `<input type="hidden" name="expediente_id" value="${e.id}">` + field('Tipo', select('tipo', Object.entries(TIPOS))) + field('Total cobrado al cliente (S/)', input('total', 'number', `required value="${Math.max(saldo, 0).toFixed(2)}"`))
      + field('Cliente', input('cliente', 'text', `value="${esc(e.cliente)}" maxlength="160"`)) + field('DNI / RUC', input('cliente_doc', 'text', `value="${esc(e.cliente_doc || '')}" inputmode="numeric" maxlength="11"`)) + field('Descripción', input('descripcion', 'text', `required maxlength="1000" value="${esc(e.titulo)}"`), true), 'Emitir')),
    details('Registrar horas', form('/api/finanzas/horas', `<input type="hidden" name="expediente_id" value="${e.id}">` + (ADMIN ? field('Colaborador', select('empleado_id', gente(), data.yo)) : '') + field('Fecha', input('fecha', 'date', `value="${hoy()}" max="${hoy()}" required`))
      + field('Horas', input('horas', 'number', 'min="0.25" max="16" step="0.25" required')) + field('Nota', input('nota', 'text', 'maxlength="300"')), 'Registrar')),
  ] : [];
  if (ADMIN && vendido && saldo > 0) forms.push(details('Registrar cobro', form('/api/finanzas/cobros', `<input type="hidden" name="expediente_id" value="${e.id}">` + field('Monto (S/)', input('monto', 'number', `required max="${saldo.toFixed(2)}" value="${saldo.toFixed(2)}"`))
    + field('Fecha', input('fecha', 'date', `value="${hoy()}" max="${hoy()}" required`)) + field('Medio', select('medio', Object.entries(MEDIOS)))
    + field('Comprobante', select('comprobante_id', data.comprobantes.filter((c) => c.expediente_id === e.id && !c.anulado).map((c) => [c.id, `${num(c)} · ${soles(c.total)}`]), '', 'Sin comprobante')), 'Registrar cobro y repartir')));
  if (ADMIN && e.estado !== 'anulado') forms.push(details('Editar monto / técnico', form(`/api/finanzas/expedientes/${e.id}`, field('Monto total (S/)', input('monto', 'number', `required value="${e.monto}"`)) + field('Técnico / dibujante', select('tecnico_id', gente(), e.tecnico_id, 'Sin asignar')), 'Guardar', 'PUT')));
  return `<article class="card"><div class="so-head"><span><span class="badge media">${ESTADOS[e.estado]}</span> <span class="so-meta">${exp(e.id)} · ${esc(e.servicio)} · ${e.creado}</span></span><b>${soles(e.monto)}</b></div>
    <h2>${esc(e.titulo)}</h2><p>${esc(e.cliente)}${e.cliente_doc ? ` · ${esc(e.cliente_doc)}` : ''}${e.detalle ? ` — ${esc(e.detalle)}` : ''}</p>
    <div class="so-figures"><div><small class="so-meta">Vendedor</small><b>${quien(e.vendedor, e.vendedor_codigo)}</b></div><div><small class="so-meta">Técnico</small><b>${quien(e.tecnico, e.tecnico_codigo)}</b></div>
    <div><small class="so-meta">Cobrado</small><b>${soles(e.cobrado)}</b></div><div><small class="so-meta">Saldo</small><b>${soles(saldo)}</b></div><div><small class="so-meta">Horas</small><b>${e.horas}</b></div></div>
    <div class="so-row">${actions.join('')}</div>${forms.join('')}</article>`;
}
function expedientes() {
  const lista = data.expedientes.filter((e) => !persona || e.vendedor_id === Number(persona) || e.tecnico_id === Number(persona));
  const nuevo = details('+ Nuevo presupuesto', form('/api/finanzas/expedientes', field('Servicio', select('servicio_id', data.servicios.filter((s) => s.activo).map((s) => [s.id, s.nombre]))) + field('Título del trabajo', input('titulo', 'text', 'required maxlength="160"'))
    + field('Cliente', input('cliente', 'text', 'required maxlength="160"')) + field('DNI / RUC (opcional)', input('cliente_doc', 'text', 'inputmode="numeric" maxlength="11"')) + field('Monto presupuestado (S/)', input('monto', 'number', 'required min="0.01"'))
    + field('Técnico / dibujante (opcional)', select('tecnico_id', gente(), '', 'Por asignar')) + field('Detalle', input('detalle', 'text', 'maxlength="2000"'), true), 'Guardar presupuesto'));
  const filtroPersona = ADMIN ? `<label class="fz-inline">Colaborador ${select('persona', gente(), persona, 'Todos')}</label>` : '';
  const vendidos = lista.filter((e) => ['venta', 'cerrado'].includes(e.estado));
  return `<div class="so-row">${nuevo}${filtroPersona}</div>`
    + kpis([['Presupuestado', soles(sum(lista.filter((e) => e.estado === 'presupuesto'), 'monto')), `${lista.filter((e) => e.estado === 'presupuesto').length} abiertos`], ['Vendido', soles(sum(vendidos, 'monto')), `${vendidos.length} expediente(s)`], ['Cobrado', soles(sum(vendidos, 'cobrado')), `Saldo ${soles(sum(vendidos, (e) => e.monto - e.cobrado))}`],
      ['Conversión', pctTxt(lista.length ? (100 * vendidos.length) / lista.filter((e) => e.estado !== 'anulado').length : null), 'Ventas / presupuestos']])
    + `<div class="so-scroll so-tabs">${Object.entries(FILTROS).map(([k, [t, f]]) => pill(k, t, filtro, 'filtro', lista.filter(f).length)).join('')}</div>`
    + (lista.filter(FILTROS[filtro][1]).map(expediente).join('') || empty('No hay expedientes aquí.'))
    + table('Historial de ventas por colaborador', ['Expediente', 'Estado', 'Servicio', 'Cliente', 'Vendedor', 'Código', 'Técnico', 'Monto', 'Cobrado', 'Vendido el'], lista.map((e) => [exp(e.id), ESTADOS[e.estado], esc(e.servicio), esc(e.cliente), esc(e.vendedor || ''), esc(e.vendedor_codigo || ''), esc(e.tecnico || ''), soles(e.monto), soles(e.cobrado), e.vendido_en || '—']));
}
const comprobantes = () => empty('Comprobantes internos con numeración propia. Para efectos tributarios emite también el comprobante electrónico en SUNAT.')
  + table('Comprobantes', ['Número', 'Tipo', 'Cliente', 'Expediente', 'Total', 'Emitido', 'Estado', ''], data.comprobantes.map((c) => [num(c), TIPOS[c.tipo], esc(c.cliente), exp(c.expediente_id), soles(c.total), c.emitido, c.anulado ? 'Anulado' : 'Vigente',
    `<a class="btn outline sm" href="/comprobante?id=${c.id}" target="_blank" rel="noopener">Ver / descargar</a>${ADMIN && !c.anulado ? button('Anular', `/api/finanzas/comprobantes/${c.id}/anular`, {}, 'so-danger') : ''}`]));

function caja() {
  const ventas = data.expedientes.filter((e) => ['venta', 'cerrado'].includes(e.estado));
  const porCat = CATEGORIAS.map((c) => [c, sum(data.egresos.filter((g) => g.categoria === c), 'monto')]).filter(([, v]) => v);
  return details('+ Registrar egreso', form('/api/finanzas/egresos', field('Fecha', input('fecha', 'date', `value="${hoy()}" max="${hoy()}" required`)) + field('Categoría', select('categoria', CATEGORIAS.map((c) => [c, c])))
    + field('Tipo', select('tipo', [['variable', 'Variable'], ['fijo', 'Fijo']])) + field('Monto (S/)', input('monto', 'number', 'required min="0.01"')) + field('Descripción', input('descripcion', 'text', 'required maxlength="300"'))
    + field('Imputar a expediente (merma, ploteo, externo…)', select('expediente_id', ventas.map((e) => [e.id, `${exp(e.id)} · ${e.titulo}`]), '', 'General de oficina')) + field('O a un área', select('servicio_id', data.servicios.map((s) => [s.id, s.nombre]), '', 'Ninguna')), 'Registrar egreso'))
    + kpis([['Ingresos del mes', soles(sum(data.cobros, 'monto'))], ['Gastos fijos', soles(sum(data.egresos.filter((g) => g.tipo === 'fijo'), 'monto'))], ['Gastos variables', soles(sum(data.egresos.filter((g) => g.tipo === 'variable'), 'monto'))], ...porCat.map(([c, v]) => [c, soles(v)])])
    + table('Cobros del mes', ['Fecha', 'Expediente', 'Monto', 'Medio', 'Comprobante', ''], data.cobros.map((c) => [c.fecha, `${exp(c.expediente_id)} · ${esc(c.titulo)}`, soles(c.monto), MEDIOS[c.medio], c.comprobante || '—', button('Eliminar', `/api/finanzas/cobros/${c.id}`, {}, 'so-danger', 'DELETE')]))
    + table('Egresos del mes', ['Fecha', 'Categoría', 'Tipo', 'Descripción', 'Imputado a', 'Monto', ''], data.egresos.map((g) => [g.fecha, g.categoria, g.tipo, esc(g.descripcion), g.expediente_id ? exp(g.expediente_id) : esc(g.servicio || 'Oficina'), soles(g.monto), button('Eliminar', `/api/finanzas/egresos/${g.id}`, {}, 'so-danger', 'DELETE')]));
}
const agenda = () => details('+ Nuevo compromiso', form('/api/finanzas/vencimientos', field('Concepto', input('titulo', 'text', 'required maxlength="160"')) + field('Tipo', select('tipo', [['pagar', 'Por pagar'], ['cobrar', 'Por cobrar']]))
  + field('Categoría (si es pago)', select('categoria', CATEGORIAS.map((c) => [c, c]))) + field('Monto (S/)', input('monto', 'number', 'required min="0.01"')) + field('Vence', input('vence', 'date', 'required')) + field('Se repite cada mes', select('mensual', [['no', 'No'], ['si', 'Sí']])), 'Agendar'))
  + empty('Al marcar un pago como hecho se registra el egreso en caja. Los compromisos mensuales se vuelven a agendar solos.')
  + table('Agenda financiera', ['Vence', 'Concepto', 'Tipo', 'Categoría', 'Monto', 'Estado', ''], data.agenda.map((v) => [v.vence, esc(v.titulo) + (v.mensual ? ' <span class="so-meta">(mensual)</span>' : ''), v.tipo === 'pagar' ? 'Por pagar' : 'Por cobrar', v.categoria, soles(v.monto),
    v.hecho ? 'Cumplido' : v.vence < hoy() ? '<span class="badge alta">Vencido</span>' : v.vence === hoy() ? '<span class="badge media">Hoy</span>' : 'Pendiente', v.hecho ? '' : button(v.tipo === 'pagar' ? 'Marcar pagado' : 'Marcar cobrado', `/api/finanzas/vencimientos/${v.id}/cumplir`)]));

function reparto() {
  const pend = data.repartos.filter((r) => !r.pagado && ['venta', 'tecnico'].includes(r.concepto));
  const porPersona = [...new Map(pend.filter((r) => r.empleado_id).map((r) => [r.empleado_id, r])).values()].map((r) => [r, pend.filter((x) => x.empleado_id === r.empleado_id)]);
  const sinTecnico = pend.filter((r) => !r.empleado_id);
  return empty('Por cada cobro, el sistema reparte automáticamente: % para quien vendió, % para quien dibujó/ejecutó, % para la oficina y % para el fondo. Los 4 deben sumar 100. El cambio aplica a los cobros nuevos.')
    + data.servicios.map((s) => `<article class="card"><div class="so-head"><h2>${esc(s.nombre)}</h2><span class="so-meta">${s.pct_venta === null ? 'Sin configurar' : `${s.pct_venta}/${s.pct_tecnico}/${s.pct_oficina}/${s.pct_fondo}`}${s.activo ? '' : ' · inactivo'}</span></div>
      ${form(`/api/finanzas/servicios/${s.id}`, ['venta', 'tecnico', 'oficina', 'fondo'].map((k) => field(`% ${CONCEPTOS[k]}`, input(`pct_${k}`, 'number', `required max="100" value="${s[`pct_${k}`] ?? ''}"`))).join('')
        + field('Margen meta del área (%)', input('margen_meta', 'number', `max="100" value="${s.margen_meta ?? ''}"`)) + field('Estado', select('activo', [['si', 'Activo'], ['no', 'Inactivo']], s.activo ? 'si' : 'no')), 'Guardar reparto', 'PUT')}</article>`).join('')
    + details('+ Nuevo servicio / área', form('/api/finanzas/servicios', field('Nombre', input('nombre', 'text', 'required maxlength="80"')), 'Crear'))
    + (sinTecnico.length ? `<p class="so-note">${soles(sum(sinTecnico, 'monto'))} de comisión técnica esperan que asignes un técnico al expediente.</p>` : '')
    + table('Comisiones por pagar', ['Colaborador', 'Código', 'Repartos', 'Monto', ''], porPersona.map(([r, list]) => [esc(r.nombre), esc(r.codigo || ''), list.length, soles(sum(list, 'monto')), button('Marcar pagado', '/api/finanzas/comisiones/pagar', { empleado_id: r.empleado_id })]))
    + table('Repartos del mes', ['Fecha', 'Expediente', 'Concepto', 'Para', '%', 'Monto', 'Pago'], data.repartos.filter((r) => r.fecha.startsWith(data.periodo)).map((r) => [r.fecha, `${exp(r.expediente_id)} · ${esc(r.titulo)}`, CONCEPTOS[r.concepto], r.empleado_id ? quien(r.nombre, r.codigo) : (['oficina', 'fondo'].includes(r.concepto) ? 'Empresa' : 'Sin asignar'), `${r.pct}%`, soles(r.monto), ['oficina', 'fondo'].includes(r.concepto) ? '—' : r.pagado ? 'Pagado' : 'Pendiente']));
}
function rentabilidad() {
  const costos = (x) => x.comisiones + x.externos + x.directos + x.mermas + x.planilla, sinCosto = sum(data.rentabilidad, 'horas_sin_costo');
  return empty('Ingresos cobrados frente a comisiones, pagos a externos (socios), gastos directos, mermas y planilla imputada (horas × costo hora). Registra horas en cada expediente y el sueldo de cada colaborador en «Equipo y bonos».')
    + (sinCosto ? `<p class="so-note">${sinCosto} hora(s) imputadas no tienen costo porque el colaborador no tiene sueldo registrado.</p>` : '')
    + table(`Margen por área · ${data.periodo}`, ['Área', 'Ingresos', 'Costos', 'Utilidad', 'Margen', 'Meta', 'Estado', 'Excedente sobre meta'], data.areas.map((a) => {
      const m = margen(a.ingresos, a.costos), exc = a.meta === null ? null : a.ingresos - a.costos - (a.meta / 100) * a.ingresos;
      return [esc(a.nombre), soles(a.ingresos), soles(a.costos), soles(a.ingresos - a.costos), pctTxt(m), a.meta === null ? '—' : `${a.meta}%`,
        a.meta === null || m === null ? '<span class="so-meta">Sin datos / meta</span>' : m >= a.meta ? '<span class="badge baja">Cumple</span>' : '<span class="badge alta">Bajo meta</span>',
        exc === null || !a.ingresos ? '—' : `${soles(exc)}${exc > 0 ? ' <button class="btn outline sm" data-tab="equipo">Gestionar bonos</button>' : ''}`];
    }))
    + table('Rentabilidad por expediente (acumulada)', ['Expediente', 'Área', 'Contratado', 'Cobrado', 'Comisiones', 'Externos', 'Directos', 'Mermas', 'Planilla', 'Horas', 'Utilidad', 'Margen'], data.rentabilidad.map((x) => [`${exp(x.id)} · ${esc(x.titulo)}`, esc(x.servicio), soles(x.contratado), soles(x.ingresos), soles(x.comisiones), soles(x.externos), soles(x.directos), soles(x.mermas), soles(x.planilla), x.horas,
      `<b class="${x.ingresos - costos(x) < 0 ? 'fz-neg' : ''}">${soles(x.ingresos - costos(x))}</b>`, pctTxt(margen(x.ingresos, costos(x)))]));
}
const ESTADO_AJUSTE = { aprobado: 'Aprobado', pagado: 'Pagado', anulado: 'Anulado' }, TIPO_AJUSTE = { bono: 'Bono', descuento: 'Descuento', ajuste_sueldo: 'Ajuste de sueldo' };
const ajustesTabla = () => table('Bonos, descuentos y ajustes', ['Periodo', 'Colaborador', 'Tipo', 'Monto', 'Motivo', 'Área', 'Estado', ...(ADMIN ? [''] : [])], data.ajustes.map((a) => [a.periodo, quien(a.nombre, a.codigo), TIPO_AJUSTE[a.tipo], soles(a.monto), esc(a.motivo), esc(a.servicio || '—'), ESTADO_AJUSTE[a.estado],
  ...(ADMIN ? [a.estado === 'aprobado' && a.tipo !== 'ajuste_sueldo' ? button('Pagado', `/api/finanzas/ajustes/${a.id}/estado`, { estado: 'pagado' }, 'outline') + button('Anular', `/api/finanzas/ajustes/${a.id}/estado`, { estado: 'anulado' }, 'so-danger') : ''] : [])]));
const rankingTabla = () => table(`Desempeño por colaborador · ${data.periodo}`, ['Código', 'Colaborador', 'Presupuestos', 'Ventas', 'Vendido', 'Comisiones', 'Horas asistidas', 'S/ por hora asistida', 'Horas en expedientes'],
  data.ranking.map((r) => [esc(r.codigo || '—'), esc(r.nombre), r.presupuestos, r.ventas, soles(r.vendido), soles(r.comisiones), r.horas_asistidas, r.horas_asistidas ? soles(r.vendido / r.horas_asistidas) : '—', r.horas_imputadas]));
const equipo = () => rankingTabla()
  + details('+ Bono, descuento o ajuste de sueldo', form('/api/finanzas/ajustes', field('Colaborador', select('empleado_id', gente())) + field('Tipo', select('tipo', Object.entries(TIPO_AJUSTE))) + field('Periodo', input('periodo', 'month', `value="${data.periodo}" required`))
    + field('Monto (S/) · en ajuste de sueldo: nuevo sueldo mensual', input('monto', 'number', 'required min="0.01"')) + field('Horas al mes (solo ajuste de sueldo)', input('horas_mes', 'number', 'min="1" max="400" step="1" placeholder="192"'))
    + field('Área que lo origina', select('servicio_id', data.servicios.map((s) => [s.id, s.nombre]), '', 'Ninguna')) + field('Motivo', input('motivo', 'text', 'required maxlength="300"'), true), 'Registrar'))
  + table('Planilla y costo hora', ['Código', 'Colaborador', 'Sueldo mensual', 'Horas al mes', 'Costo hora'], data.gente.map((g) => [esc(g.codigo || '—'), esc(g.nombre), g.sueldo === null ? '<span class="so-meta">Sin registrar</span>' : soles(g.sueldo), g.horas_mes ?? '—', g.sueldo === null ? '—' : soles(g.sueldo / g.horas_mes)]))
  + ajustesTabla();
const comisiones = () => rankingTabla()
  + table('Mis comisiones', ['Fecha', 'Expediente', 'Concepto', '%', 'Monto', 'Pago'], data.repartos.filter((r) => r.empleado_id === data.yo).map((r) => [r.fecha, `${exp(r.expediente_id)} · ${esc(r.titulo)}`, CONCEPTOS[r.concepto], `${r.pct}%`, soles(r.monto), r.pagado ? 'Pagado' : 'Pendiente']))
  + table('Mis horas en expedientes', ['Fecha', 'Expediente', 'Horas', 'Nota'], data.horas.map((h) => [h.fecha, `${exp(h.expediente_id)} · ${esc(h.titulo)}`, h.horas, esc(h.nota || '')]))
  + ajustesTabla();
const ACCIONES = { presupuesto: 'Presupuesto', venta: 'Cerró venta', rechazado: 'Rechazado', reabierto: 'Reabierto', cerrado: 'Expediente cerrado', anulado: 'Anulado', expediente_editado: 'Expediente editado', comprobante: 'Emitió comprobante', comprobante_anulado: 'Anuló comprobante',
  cobro: 'Cobro', cobro_eliminado: 'Eliminó cobro', egreso: 'Egreso', egreso_eliminado: 'Eliminó egreso', vencimiento: 'Agendó', vencimiento_cumplido: 'Cumplió compromiso', servicio: 'Nuevo servicio', reparto_configurado: 'Configuró reparto', comisiones_pagadas: 'Pagó comisiones',
  horas: 'Registró horas', bono: 'Bono', descuento: 'Descuento', ajuste_sueldo: 'Ajuste de sueldo', ajuste_pagado: 'Pagó ajuste', ajuste_anulado: 'Anuló ajuste' };
const bitacora = () => empty('Registro automático e inalterable: cada operación queda con el código del colaborador y si tenía el turno de asistencia abierto.')
  + table('Trazabilidad', ['Fecha', 'Código', 'Colaborador', 'Operación', 'Expediente', 'Monto', 'Asistencia'], data.operaciones.map((o) => [o.creado, esc(o.codigo || '—'), esc(o.nombre || ''), ACCIONES[o.accion] || esc(o.accion), o.expediente_id ? exp(o.expediente_id) : '—', o.monto === null ? '—' : soles(o.monto), turno(o.en_turno)]));

const VIEWS = { resumen, expedientes, comprobantes, caja, agenda, reparto, rentabilidad, equipo, comisiones, bitacora };

// ---------- Ciclo ----------
function render() {
  $('#tabs').innerHTML = TABS.map(([k, t]) => pill(k, t, tab, 'tab')).join('');
  $('#view').innerHTML = VIEWS[tab]();
}
async function call(url, opts) {
  const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...opts });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) location.replace('/');
  if (!res.ok) throw new Error(body.detail || 'No se pudo completar la acción.');
  return body;
}
const load = async () => { data = await call(`/api/finanzas?periodo=${encodeURIComponent(periodo)}`); periodo = data.periodo; $('#periodo').value = periodo; render(); };
const send = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
async function act(control, url, opts) {
  control.disabled = true;
  try { await call(url, opts); toast('Guardado.'); await load(); }
  catch (err) { toast(err.message, 'error'); control.disabled = false; }
}
function exportar(button) {
  const rows = [...button.closest('.fz-table').querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => td.textContent.trim()));
  download(new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }), `${button.dataset.csv} ${data.periodo}.csv`);
}
async function main() {
  await initPage({ role: ROLE, page: 'finanzas' });
  enableMenuKeyboard();
  const root = $('.main');
  root.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-tab],[data-filtro],[data-post],[data-csv],[data-refresh]');
    if (!t || !data) return;
    const d = t.dataset;
    if (d.post) { if (confirm(`¿${t.textContent}?`)) act(t, d.post, send(d.method, JSON.parse(d.body))); }
    else if (d.csv) exportar(t);
    else if ('refresh' in d) load().catch((err) => toast(err.message, 'error'));
    else { tab = d.tab || tab; filtro = d.filtro || filtro; render(); }
  });
  root.addEventListener('submit', (ev) => {
    ev.preventDefault();
    act(ev.submitter, ev.target.dataset.url, send(ev.target.dataset.method, Object.fromEntries(new FormData(ev.target))));
  });
  root.addEventListener('change', (ev) => {
    if (ev.target.id === 'periodo' && ev.target.value) { periodo = ev.target.value; load().catch((err) => toast(err.message, 'error')); }
    else if (ev.target.name === 'persona' && !ev.target.form) { persona = ev.target.value; render(); }
  });
  await load();
}
main().catch((err) => message(err));
