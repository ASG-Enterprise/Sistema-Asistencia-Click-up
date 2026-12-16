// Ventas, comprobantes, caja, reparto porcentual, agenda, rentabilidad e incentivos.
// Toda mutación pasa por traced(): la operación y su registro en la bitácora van en UNA sentencia.
import { HttpError, json, readJson, text } from '../lib/http.js';
import { isDate, nowLocal } from '../lib/dates.js';
import { repartir, totales, documento, periodo, SERIES } from '../lib/finanzas.js';
import { all, one, idOf } from './socios.js';

const CATEGORIAS = ['planilla', 'alquiler', 'servicios', 'operativo', 'externos', 'merma', 'impuestos', 'otro'];
const MEDIOS = ['efectivo', 'transferencia', 'yape_plin', 'tarjeta', 'otro'];
// Transiciones permitidas: destino -> estados de origen. cerrado/anulado solo el administrador.
const PASOS = { venta: ['presupuesto'], rechazado: ['presupuesto'], presupuesto: ['rechazado'], cerrado: ['venta'], anulado: ['presupuesto', 'rechazado', 'venta'] };
const LIMA = "(now() AT TIME ZONE 'America/Lima')::date";
const GENTE = 'SELECT E.ID_Empleado id,E.Nombre_Completo nombre,COALESCE(T.Codigo_Trabajador,A.Codigo_Administrador) codigo,T.ID_Trabajador trabajador_id,E.Estado estado FROM Empleados E LEFT JOIN Trabajadores T ON T.ID_Empleado=E.ID_Empleado LEFT JOIN Administrador A ON A.ID_Empleado=E.ID_Empleado';
const MES = (col) => `${col}>=?::date AND ${col}<(?::date+interval '1 month')`;

const isAdmin = (user) => user.rol === 'admin';
const money = (v, field = 'Monto') => { const n = Number(v); if (!(n > 0 && n <= 1e8)) throw new HttpError(400, `${field} no válido.`); return Math.round(n * 100) / 100; };
const pct = (v, field) => { const n = Number(v); if (v === '' || v === null || !(n >= 0 && n <= 100)) throw new HttpError(400, `${field}: porcentaje de 0 a 100.`); return Math.round(n * 100) / 100; };
const pick = (v, list, field) => { if (!list.includes(v)) throw new HttpError(400, `${field} no válido.`); return v; };
const day = (v, hoy, { future = true } = {}) => { const d = v || hoy; if (!isDate(d) || (!future && d > hoy)) throw new HttpError(400, 'Fecha no válida.'); return d; };

/** Ejecuta `ctes` (la última debe ser x(ref,expediente_id,monto)) y la registra bajo el código del usuario y su turno de asistencia. */
async function traced(env, user, accion, ctes, values) {
  return one(env, `WITH ${ctes} INSERT INTO fin_operaciones(empleado_id,codigo,accion,ref,expediente_id,monto,en_turno)
    SELECT ?::int,?::text,?::text,x.ref,x.expediente_id,x.monto,(SELECT CASE WHEN ?::text='trabajador' THEN COALESCE(bool_or(M.Entrada IS NOT NULL AND M.Salida IS NULL),false) END FROM Marcaciones_Tramo M WHERE M.ID_Trabajador=?::int AND M.Fecha::date=${LIMA})
    FROM x RETURNING ref,expediente_id`, ...values, user.empleado_id, user.codigo ?? null, accion, user.rol, user.id);
}
async function expediente(env, user, id, estados) {
  const e = await one(env, 'SELECT id,cliente,cliente_doc,estado,vendedor_id,tecnico_id FROM expedientes WHERE id=?', id);
  if (!e || (!isAdmin(user) && e.vendedor_id !== user.empleado_id && e.tecnico_id !== user.empleado_id)) throw new HttpError(404, 'Expediente no encontrado.');
  if (estados && !estados.includes(e.estado)) throw new HttpError(409, 'El expediente no está en un estado válido para esta acción.');
  return e;
}
async function colaborador(env, id) {
  if (!await one(env, "SELECT 1 AS ok FROM Empleados WHERE ID_Empleado=? AND Estado='Activo'", id)) throw new HttpError(400, 'Colaborador no válido.');
  return id;
}
const done = (r, error, status = 200) => { if (!r) throw new HttpError(409, error); return json({ ok: true, id: r.ref, expediente_id: r.expediente_id }, status); };

// ---------- Lectura: un solo panel, con alcance por rol ----------
export async function overview({ env, user, url, tz }) {
  const p = periodo(url.searchParams.get('periodo'), nowLocal(tz).fecha), lo = `${p}-01`, adm = isAdmin(user), me = user.empleado_id;
  const own = [adm, me, me], none = async () => [];
  const q = {
    servicios: all(env, 'SELECT id,nombre,pct_venta::float8 pct_venta,pct_tecnico::float8 pct_tecnico,pct_oficina::float8 pct_oficina,pct_fondo::float8 pct_fondo,margen_meta::float8 margen_meta,activo FROM servicios ORDER BY nombre'),
    gente: all(env, `WITH g AS (${GENTE}) SELECT g.id,g.nombre,g.codigo,(g.trabajador_id IS NOT NULL) es_trabajador,CASE WHEN ?::boolean THEN k.sueldo::float8 END sueldo,CASE WHEN ?::boolean THEN k.horas_mes END horas_mes
      FROM g LEFT JOIN empleado_costos k ON k.empleado_id=g.id WHERE g.estado='Activo' AND NOT EXISTS(SELECT 1 FROM Usuarios_Eliminados U WHERE U.ID_Empleado=g.id) ORDER BY g.nombre`, adm, adm),
    expedientes: all(env, `WITH g AS (${GENTE}) SELECT ex.id,ex.titulo,ex.cliente,ex.cliente_doc,ex.detalle,ex.monto::float8 monto,ex.estado,ex.servicio_id,s.nombre servicio,
      ex.vendedor_id,v.nombre vendedor,v.codigo vendedor_codigo,ex.tecnico_id,t.nombre tecnico,t.codigo tecnico_codigo,
      to_char(ex.creado AT TIME ZONE 'America/Lima','YYYY-MM-DD') creado,to_char(ex.vendido_en AT TIME ZONE 'America/Lima','YYYY-MM-DD') vendido_en,
      COALESCE((SELECT sum(c.monto) FROM cobros c WHERE c.expediente_id=ex.id),0)::float8 cobrado,
      COALESCE((SELECT sum(h.horas) FROM expediente_horas h WHERE h.expediente_id=ex.id),0)::float8 horas
      FROM expedientes ex JOIN servicios s ON s.id=ex.servicio_id LEFT JOIN g v ON v.id=ex.vendedor_id LEFT JOIN g t ON t.id=ex.tecnico_id
      WHERE (?::boolean OR ex.vendedor_id=? OR ex.tecnico_id=?) ORDER BY ex.id DESC LIMIT 300`, ...own),
    cobros: all(env, `SELECT c.id,c.expediente_id,ex.titulo,c.monto::float8 monto,to_char(c.fecha,'YYYY-MM-DD') fecha,c.medio,c.comprobante_id,cp.serie||'-'||lpad(cp.numero::text,6,'0') comprobante
      FROM cobros c JOIN expedientes ex ON ex.id=c.expediente_id LEFT JOIN comprobantes cp ON cp.id=c.comprobante_id
      WHERE ${MES('c.fecha')} AND (?::boolean OR ex.vendedor_id=? OR ex.tecnico_id=?) ORDER BY c.fecha DESC,c.id DESC`, lo, lo, ...own),
    repartos: all(env, `WITH g AS (${GENTE}) SELECT r.id,r.concepto,r.empleado_id,g.nombre,g.codigo,r.pct::float8 pct,r.monto::float8 monto,(r.pagado IS NOT NULL) pagado,to_char(c.fecha,'YYYY-MM-DD') fecha,c.expediente_id,ex.titulo
      FROM repartos r JOIN cobros c ON c.id=r.cobro_id JOIN expedientes ex ON ex.id=c.expediente_id LEFT JOIN g ON g.id=r.empleado_id
      WHERE (?::boolean OR r.empleado_id=?) AND (${MES('c.fecha')} OR (r.pagado IS NULL AND r.concepto IN('venta','tecnico'))) ORDER BY c.fecha DESC,r.id LIMIT 2000`, adm, me, lo, lo),
    comprobantes: all(env, `SELECT cp.id,cp.expediente_id,cp.tipo,cp.serie,cp.numero,cp.cliente,cp.total::float8 total,to_char(cp.emitido AT TIME ZONE 'America/Lima','YYYY-MM-DD') emitido,(cp.anulado IS NOT NULL) anulado
      FROM comprobantes cp JOIN expedientes ex ON ex.id=cp.expediente_id WHERE (?::boolean OR ex.vendedor_id=? OR ex.tecnico_id=? OR cp.emitido_por=?) ORDER BY cp.id DESC LIMIT 200`, ...own, me),
    horas: all(env, `WITH g AS (${GENTE}) SELECT h.id,h.expediente_id,ex.titulo,h.empleado_id,g.nombre,g.codigo,to_char(h.fecha,'YYYY-MM-DD') fecha,h.horas::float8 horas,h.nota
      FROM expediente_horas h JOIN expedientes ex ON ex.id=h.expediente_id LEFT JOIN g ON g.id=h.empleado_id WHERE (?::boolean OR h.empleado_id=?) AND ${MES('h.fecha')} ORDER BY h.fecha DESC,h.id DESC LIMIT 500`, adm, me, lo, lo),
    ajustes: all(env, `WITH g AS (${GENTE}) SELECT a.id,a.empleado_id,g.nombre,g.codigo,a.periodo,a.tipo,a.monto::float8 monto,a.motivo,a.estado,s.nombre servicio
      FROM ajustes a LEFT JOIN g ON g.id=a.empleado_id LEFT JOIN servicios s ON s.id=a.servicio_id WHERE (?::boolean OR a.empleado_id=?) ORDER BY a.id DESC LIMIT 300`, adm, me),
    ranking: all(env, `WITH g AS (${GENTE}),
      p AS (SELECT vendedor_id id,count(*) n,sum(monto) monto FROM expedientes WHERE ${MES("(creado AT TIME ZONE 'America/Lima')::date")} GROUP BY 1),
      v AS (SELECT vendedor_id id,count(*) n,sum(monto) monto FROM expedientes WHERE estado IN('venta','cerrado') AND ${MES("(vendido_en AT TIME ZONE 'America/Lima')::date")} GROUP BY 1),
      k AS (SELECT r.empleado_id id,sum(r.monto) monto FROM repartos r JOIN cobros c ON c.id=r.cobro_id WHERE r.empleado_id IS NOT NULL AND ${MES('c.fecha')} GROUP BY 1),
      a AS (SELECT T.ID_Empleado id,sum(extract(epoch FROM (M.Salida::timestamp-M.Entrada::timestamp)))/3600 horas FROM Marcaciones_Tramo M JOIN Trabajadores T ON T.ID_Trabajador=M.ID_Trabajador WHERE M.Entrada IS NOT NULL AND M.Salida IS NOT NULL AND ${MES('M.Fecha::date')} GROUP BY 1),
      h AS (SELECT empleado_id id,sum(horas) horas FROM expediente_horas WHERE ${MES('fecha')} GROUP BY 1)
      SELECT g.id,g.nombre,g.codigo,COALESCE(p.n,0)::int presupuestos,COALESCE(p.monto,0)::float8 presupuestado,COALESCE(v.n,0)::int ventas,COALESCE(v.monto,0)::float8 vendido,
      COALESCE(k.monto,0)::float8 comisiones,round(COALESCE(a.horas,0),1)::float8 horas_asistidas,COALESCE(h.horas,0)::float8 horas_imputadas
      FROM g LEFT JOIN p ON p.id=g.id LEFT JOIN v ON v.id=g.id LEFT JOIN k ON k.id=g.id LEFT JOIN a ON a.id=g.id LEFT JOIN h ON h.id=g.id
      WHERE (?::boolean OR g.id=?) AND (g.estado='Activo' OR p.n IS NOT NULL OR v.n IS NOT NULL) ORDER BY vendido DESC,g.nombre`, lo, lo, lo, lo, lo, lo, lo, lo, lo, lo, adm, me),
    operaciones: all(env, `SELECT o.codigo,(SELECT W.Nombre_Completo FROM Empleados W WHERE W.ID_Empleado=o.empleado_id) nombre,o.accion,o.ref,o.expediente_id,o.monto::float8 monto,o.en_turno,
      to_char(o.creado AT TIME ZONE 'America/Lima','YYYY-MM-DD HH24:MI') creado FROM fin_operaciones o WHERE (?::boolean OR o.empleado_id=?) ORDER BY o.id DESC LIMIT 200`, adm, me),
    // Solo administrador:
    egresos: adm ? all(env, `SELECT g.id,to_char(g.fecha,'YYYY-MM-DD') fecha,g.categoria,g.tipo,g.descripcion,g.monto::float8 monto,g.expediente_id,s.nombre servicio
      FROM egresos g LEFT JOIN servicios s ON s.id=g.servicio_id WHERE ${MES('g.fecha')} ORDER BY g.fecha DESC,g.id DESC`, lo, lo) : none(),
    agenda: adm ? all(env, "SELECT id,titulo,tipo,categoria,monto::float8 monto,to_char(vence,'YYYY-MM-DD') vence,mensual,(hecho IS NOT NULL) hecho FROM vencimientos WHERE hecho IS NULL OR hecho>now()-interval '45 days' ORDER BY (hecho IS NOT NULL),vence LIMIT 300") : none(),
    flujo: adm ? all(env, `WITH m AS (SELECT generate_series(date_trunc('month',?::date)-interval '11 months',date_trunc('month',?::date),interval '1 month')::date mes)
      SELECT to_char(m.mes,'YYYY-MM') periodo,
      (SELECT COALESCE(sum(monto),0) FROM cobros WHERE date_trunc('month',fecha)=m.mes)::float8 ingresos,
      (SELECT COALESCE(sum(monto),0) FROM egresos WHERE tipo='fijo' AND date_trunc('month',fecha)=m.mes)::float8 fijos,
      (SELECT COALESCE(sum(monto),0) FROM egresos WHERE tipo='variable' AND date_trunc('month',fecha)=m.mes)::float8 variables,
      (SELECT COALESCE(sum(monto),0) FROM socio_pagos WHERE pagado IS NOT NULL AND date_trunc('month',pagado AT TIME ZONE 'America/Lima')=m.mes)::float8 externos,
      (SELECT COALESCE(sum(monto),0) FROM repartos WHERE concepto IN('venta','tecnico') AND pagado IS NOT NULL AND date_trunc('month',pagado AT TIME ZONE 'America/Lima')=m.mes)::float8 comisiones,
      (SELECT COALESCE(sum(monto),0) FROM ajustes WHERE tipo='bono' AND estado='pagado' AND periodo=to_char(m.mes,'YYYY-MM'))::float8 bonos
      FROM m ORDER BY m.mes`, lo, lo) : none(),
    fondos: adm ? all(env, "SELECT concepto,sum(monto)::float8 monto FROM repartos WHERE concepto IN('oficina','fondo') GROUP BY concepto") : none(),
    // Rentabilidad acumulada por expediente: ingresos vs comisiones, externos, egresos directos, mermas y planilla imputada.
    rentabilidad: adm ? all(env, `SELECT ex.id,ex.titulo,s.nombre servicio,ex.estado,ex.monto::float8 contratado,COALESCE(c.ingresos,0)::float8 ingresos,COALESCE(r.comisiones,0)::float8 comisiones,
      COALESCE(x.externos,0)::float8 externos,COALESCE(d.directos,0)::float8 directos,COALESCE(d.mermas,0)::float8 mermas,COALESCE(h.planilla,0)::float8 planilla,COALESCE(h.horas,0)::float8 horas,COALESCE(h.sin_costo,0)::float8 horas_sin_costo
      FROM expedientes ex JOIN servicios s ON s.id=ex.servicio_id
      LEFT JOIN (SELECT expediente_id,sum(monto) ingresos FROM cobros GROUP BY 1) c ON c.expediente_id=ex.id
      LEFT JOIN (SELECT co.expediente_id,sum(rp.monto) comisiones FROM repartos rp JOIN cobros co ON co.id=rp.cobro_id WHERE rp.concepto IN('venta','tecnico') GROUP BY 1) r ON r.expediente_id=ex.id
      LEFT JOIN (SELECT en.expediente_id,sum(sp.monto) externos FROM socio_pagos sp JOIN encargos en ON en.id=sp.encargo_id GROUP BY 1) x ON x.expediente_id=ex.id
      LEFT JOIN (SELECT expediente_id,sum(monto) FILTER (WHERE categoria<>'merma') directos,sum(monto) FILTER (WHERE categoria='merma') mermas FROM egresos WHERE expediente_id IS NOT NULL GROUP BY 1) d ON d.expediente_id=ex.id
      LEFT JOIN (SELECT hh.expediente_id,sum(hh.horas) horas,sum(hh.horas*k.sueldo/k.horas_mes) planilla,sum(hh.horas) FILTER (WHERE k.empleado_id IS NULL) sin_costo FROM expediente_horas hh LEFT JOIN empleado_costos k ON k.empleado_id=hh.empleado_id GROUP BY 1) h ON h.expediente_id=ex.id
      WHERE ex.estado IN('venta','cerrado') ORDER BY ex.id DESC LIMIT 300`) : none(),
    // Margen del periodo por servicio/área frente a su meta.
    areas: adm ? all(env, `WITH mov AS (
      SELECT ex.servicio_id,c.monto ingreso,0::numeric costo FROM cobros c JOIN expedientes ex ON ex.id=c.expediente_id WHERE ${MES('c.fecha')}
      UNION ALL SELECT ex.servicio_id,0,rp.monto FROM repartos rp JOIN cobros c ON c.id=rp.cobro_id JOIN expedientes ex ON ex.id=c.expediente_id WHERE rp.concepto IN('venta','tecnico') AND ${MES('c.fecha')}
      UNION ALL SELECT ex.servicio_id,0,sp.monto FROM socio_pagos sp JOIN encargos en ON en.id=sp.encargo_id JOIN expedientes ex ON ex.id=en.expediente_id WHERE ${MES("(sp.fecha AT TIME ZONE 'America/Lima')::date")}
      UNION ALL SELECT COALESCE(g.servicio_id,ex.servicio_id),0,g.monto FROM egresos g LEFT JOIN expedientes ex ON ex.id=g.expediente_id WHERE ${MES('g.fecha')} AND COALESCE(g.servicio_id,ex.servicio_id) IS NOT NULL
      UNION ALL SELECT ex.servicio_id,0,hh.horas*k.sueldo/k.horas_mes FROM expediente_horas hh JOIN expedientes ex ON ex.id=hh.expediente_id JOIN empleado_costos k ON k.empleado_id=hh.empleado_id WHERE ${MES('hh.fecha')})
      SELECT s.id,s.nombre,s.margen_meta::float8 meta,COALESCE(sum(m.ingreso),0)::float8 ingresos,COALESCE(sum(m.costo),0)::float8 costos FROM servicios s LEFT JOIN mov m ON m.servicio_id=s.id GROUP BY s.id ORDER BY s.nombre`, lo, lo, lo, lo, lo, lo, lo, lo, lo, lo) : none(),
  };
  const keys = Object.keys(q), values = await Promise.all(Object.values(q));
  return json({ periodo: p, rol: user.rol, yo: me, ...Object.fromEntries(keys.map((k, i) => [k, values[i]])) });
}

// ---------- Módulo 1: presupuestos, ventas, comprobantes ----------
export async function crearExpediente({ request, env, user }) {
  const b = await readJson(request), servicio = idOf(b.servicio_id), tecnico = idOf(b.tecnico_id) || null;
  if (!await one(env, 'SELECT 1 AS ok FROM servicios WHERE id=? AND activo', servicio)) throw new HttpError(400, 'Servicio no válido.');
  if (tecnico) await colaborador(env, tecnico);
  const r = await traced(env, user, 'presupuesto', 'x AS (INSERT INTO expedientes(servicio_id,titulo,cliente,cliente_doc,detalle,monto,vendedor_id,tecnico_id) VALUES(?,?,?,?,?,?,?,?) RETURNING id AS ref,id AS expediente_id,monto)',
    [servicio, text(b.titulo, { field: 'Título', max: 160 }), text(b.cliente, { field: 'Cliente', max: 160 }), documento('nota_venta', b.cliente_doc, 0), text(b.detalle, { field: 'Detalle', max: 2000, required: false }), money(b.monto), user.empleado_id, tecnico]);
  return done(r, 'No se pudo registrar.', 201);
}
export async function estadoExpediente({ request, env, user, params }) {
  const b = await readJson(request), estado = pick(b.estado, Object.keys(PASOS), 'Estado'), adm = isAdmin(user);
  if (!adm && ['cerrado', 'anulado'].includes(estado)) throw new HttpError(403, 'Solo el administrador puede cerrar o anular.');
  const venta = estado === 'venta', origen = PASOS[estado].map((s) => `'${s}'`).join(',');
  const r = await traced(env, user, estado === 'presupuesto' ? 'reabierto' : estado, `x AS (UPDATE expedientes SET estado=?,vendido_por=CASE WHEN ?::boolean THEN ?::int ELSE vendido_por END,vendido_en=CASE WHEN ?::boolean THEN now() ELSE vendido_en END
    WHERE id=? AND estado IN(${origen}) AND (?::boolean OR vendedor_id=?) AND (?::boolean OR NOT EXISTS(SELECT 1 FROM cobros c WHERE c.expediente_id=expedientes.id)) RETURNING id AS ref,id AS expediente_id,monto)`,
  [estado, venta, user.empleado_id, venta, idOf(params.id), adm, user.empleado_id, estado !== 'anulado']);
  return done(r, estado === 'anulado' ? 'No se anula un expediente con cobros: elimina los cobros primero.' : 'El expediente cambió de estado o no es tuyo.');
}
export async function editarExpediente({ request, env, user, params }) {
  const b = await readJson(request), tecnico = idOf(b.tecnico_id) || null;
  if (tecnico) await colaborador(env, tecnico);
  // Los repartos técnicos aún sin dueño pasan al técnico asignado.
  const r = await traced(env, user, 'expediente_editado', `u AS (UPDATE expedientes SET tecnico_id=?,monto=? WHERE id=? AND estado<>'anulado' AND ?::numeric>=COALESCE((SELECT sum(c.monto) FROM cobros c WHERE c.expediente_id=expedientes.id),0) RETURNING id,tecnico_id,monto),
    r AS (UPDATE repartos SET empleado_id=(SELECT tecnico_id FROM u) WHERE empleado_id IS NULL AND concepto='tecnico' AND cobro_id IN(SELECT c.id FROM cobros c WHERE c.expediente_id=(SELECT id FROM u))),
    x AS (SELECT id AS ref,id AS expediente_id,monto FROM u)`, [tecnico, money(b.monto), idOf(params.id), money(b.monto)]);
  return done(r, 'El monto no puede ser menor a lo ya cobrado.');
}
export async function crearComprobante({ request, env, user }) {
  const b = await readJson(request), ex = await expediente(env, user, idOf(b.expediente_id), ['venta', 'cerrado']);
  const tipo = pick(b.tipo, Object.keys(SERIES), 'Tipo'), t = totales(tipo, b.total), doc = documento(tipo, b.cliente_doc || ex.cliente_doc, t.total), serie = SERIES[tipo];
  const values = [ex.id, tipo, serie, text(b.cliente || ex.cliente, { field: 'Cliente', max: 160 }), doc, text(b.descripcion, { field: 'Descripción', max: 1000 }), t.base, t.impuesto, t.retencion, t.total, user.empleado_id, serie];
  for (let intento = 0; ; intento++) {
    try {
      return done(await traced(env, user, 'comprobante', `x AS (INSERT INTO comprobantes(expediente_id,tipo,serie,numero,cliente,cliente_doc,descripcion,base,impuesto,retencion,total,emitido_por)
        SELECT ?::int,?::text,?::text,COALESCE(max(numero),0)+1,?::text,?::text,?::text,?::numeric,?::numeric,?::numeric,?::numeric,?::int FROM comprobantes WHERE serie=? RETURNING id AS ref,expediente_id,total AS monto)`, values), 'No se pudo emitir.', 201);
    } catch (err) { if (err?.code !== '23505' || intento) throw err; } // numeración tomada por otra emisión simultánea: reintenta una vez
  }
}
export async function verComprobante({ env, user, params }) {
  const c = await one(env, `SELECT cp.id,cp.expediente_id,cp.tipo,cp.serie,cp.numero,cp.cliente,cp.cliente_doc,cp.descripcion,cp.base::float8 base,cp.impuesto::float8 impuesto,cp.retencion::float8 retencion,cp.total::float8 total,
    to_char(cp.emitido AT TIME ZONE 'America/Lima','DD/MM/YYYY') emitido,(cp.anulado IS NOT NULL) anulado,ex.titulo,ex.vendedor_id,ex.tecnico_id,cp.emitido_por,W.Nombre_Completo emisor
    FROM comprobantes cp JOIN expedientes ex ON ex.id=cp.expediente_id LEFT JOIN Empleados W ON W.ID_Empleado=cp.emitido_por WHERE cp.id=?`, idOf(params.id));
  if (!c || (!isAdmin(user) && ![c.vendedor_id, c.tecnico_id, c.emitido_por].includes(user.empleado_id))) throw new HttpError(404, 'Comprobante no encontrado.');
  return json({ comprobante: c });
}
export const anularComprobante = ({ env, user, params }) => traced(env, user, 'comprobante_anulado', 'x AS (UPDATE comprobantes SET anulado=now() WHERE id=? AND anulado IS NULL RETURNING id AS ref,expediente_id,total AS monto)', [idOf(params.id)])
  .then((r) => done(r, 'El comprobante ya estaba anulado.'));

// ---------- Módulo 2: caja, reparto automático y agenda ----------
export async function crearCobro({ request, env, user, tz }) {
  const b = await readJson(request), id = idOf(b.expediente_id), monto = money(b.monto), comprobante = idOf(b.comprobante_id) || null;
  const ex = await one(env, "SELECT ex.vendedor_id,ex.tecnico_id,s.nombre,s.pct_venta,s.pct_tecnico,s.pct_oficina,s.pct_fondo FROM expedientes ex JOIN servicios s ON s.id=ex.servicio_id WHERE ex.id=? AND ex.estado IN('venta','cerrado')", id);
  if (!ex) throw new HttpError(409, 'Solo se cobra un expediente vendido.');
  if (ex.pct_venta === null) throw new HttpError(409, `Configura primero los porcentajes de reparto de «${ex.nombre}».`);
  if (comprobante && !await one(env, 'SELECT 1 AS ok FROM comprobantes WHERE id=? AND expediente_id=? AND anulado IS NULL', comprobante, id)) throw new HttpError(400, 'El comprobante no es de este expediente.');
  const duenos = { venta: ex.vendedor_id, tecnico: ex.tecnico_id, oficina: null, fondo: null };
  const partes = repartir(monto, [['venta', ex.pct_venta], ['tecnico', ex.pct_tecnico], ['oficina', ex.pct_oficina], ['fondo', ex.pct_fondo]]).map((r) => ({ ...r, empleado_id: duenos[r.concepto] }));
  const r = await traced(env, user, 'cobro', `c AS (INSERT INTO cobros(expediente_id,monto,fecha,medio,comprobante_id,registrado_por) SELECT ex.id,?::numeric,?::date,?::text,?::int,?::int FROM expedientes ex
      WHERE ex.id=? AND ?::numeric+COALESCE((SELECT sum(o.monto) FROM cobros o WHERE o.expediente_id=ex.id),0)<=ex.monto RETURNING id,expediente_id,monto),
    r AS (INSERT INTO repartos(cobro_id,concepto,empleado_id,pct,monto) SELECT c.id,j.concepto,j.empleado_id,j.pct,j.monto FROM c CROSS JOIN jsonb_to_recordset(?::jsonb) AS j(concepto text,empleado_id int,pct numeric,monto numeric)),
    x AS (SELECT id AS ref,expediente_id,monto FROM c)`,
  [monto, day(b.fecha, nowLocal(tz).fecha, { future: false }), pick(b.medio, MEDIOS, 'Medio de pago'), comprobante, user.empleado_id, id, monto, JSON.stringify(partes)]);
  return done(r, 'El cobro supera el saldo pendiente del expediente.', 201);
}
export const eliminarCobro = ({ env, user, params }) => traced(env, user, 'cobro_eliminado', 'x AS (DELETE FROM cobros c WHERE c.id=? AND NOT EXISTS(SELECT 1 FROM repartos r WHERE r.cobro_id=c.id AND r.pagado IS NOT NULL) RETURNING id AS ref,expediente_id,-monto AS monto)', [idOf(params.id)])
  .then((r) => done(r, 'No se elimina un cobro con comisiones ya pagadas.'));

export async function crearEgreso({ request, env, user, tz }) {
  const b = await readJson(request), ex = idOf(b.expediente_id) || null, servicio = idOf(b.servicio_id) || null;
  if (ex && !await one(env, "SELECT 1 AS ok FROM expedientes WHERE id=? AND estado<>'anulado'", ex)) throw new HttpError(400, 'Expediente no válido.');
  if (servicio && !await one(env, 'SELECT 1 AS ok FROM servicios WHERE id=?', servicio)) throw new HttpError(400, 'Servicio no válido.');
  const r = await traced(env, user, 'egreso', 'x AS (INSERT INTO egresos(fecha,categoria,tipo,descripcion,monto,expediente_id,servicio_id,registrado_por) VALUES(?,?,?,?,?,?,?,?) RETURNING id AS ref,expediente_id,monto)',
    [day(b.fecha, nowLocal(tz).fecha, { future: false }), pick(b.categoria, CATEGORIAS, 'Categoría'), pick(b.tipo, ['fijo', 'variable'], 'Tipo'), text(b.descripcion, { field: 'Descripción', max: 300 }), money(b.monto), ex, servicio, user.empleado_id]);
  return done(r, 'No se pudo registrar.', 201);
}
export const eliminarEgreso = ({ env, user, params }) => traced(env, user, 'egreso_eliminado', 'x AS (DELETE FROM egresos WHERE id=? RETURNING id AS ref,expediente_id,-monto AS monto)', [idOf(params.id)])
  .then((r) => done(r, 'El egreso ya no existe.'));

export async function crearVencimiento({ request, env, user, tz }) {
  const b = await readJson(request);
  const r = await traced(env, user, 'vencimiento', 'x AS (INSERT INTO vencimientos(titulo,tipo,categoria,monto,vence,mensual,creado_por) VALUES(?,?,?,?,?,?,?) RETURNING id AS ref,NULL::int AS expediente_id,monto)',
    [text(b.titulo, { field: 'Concepto', max: 160 }), pick(b.tipo, ['pagar', 'cobrar'], 'Tipo'), pick(b.categoria || 'otro', CATEGORIAS, 'Categoría'), money(b.monto), day(b.vence, nowLocal(tz).fecha), b.mensual === true || b.mensual === 'si', user.empleado_id]);
  return done(r, 'No se pudo registrar.', 201);
}
// Marca un compromiso como cumplido: si es pago genera el egreso; si es mensual agenda el siguiente.
export const cumplirVencimiento = ({ env, user, params }) => traced(env, user, 'vencimiento_cumplido', `v AS (UPDATE vencimientos SET hecho=now() WHERE id=? AND hecho IS NULL RETURNING id,titulo,tipo,categoria,monto,mensual,vence),
  g AS (INSERT INTO egresos(fecha,categoria,tipo,descripcion,monto,vencimiento_id,registrado_por) SELECT ${LIMA},categoria,CASE WHEN mensual THEN 'fijo' ELSE 'variable' END,titulo,monto,id,?::int FROM v WHERE tipo='pagar'),
  n AS (INSERT INTO vencimientos(titulo,tipo,categoria,monto,vence,mensual,creado_por) SELECT titulo,tipo,categoria,monto,(vence+interval '1 month')::date,true,?::int FROM v WHERE mensual),
  x AS (SELECT id AS ref,NULL::int AS expediente_id,monto FROM v)`, [idOf(params.id), user.empleado_id, user.empleado_id])
  .then((r) => done(r, 'Ese compromiso ya estaba cumplido.'));

export async function crearServicio({ request, env, user }) {
  const b = await readJson(request);
  const r = await traced(env, user, 'servicio', 'x AS (INSERT INTO servicios(nombre) VALUES(?) ON CONFLICT(nombre) DO NOTHING RETURNING id AS ref,NULL::int AS expediente_id,NULL::numeric AS monto)', [text(b.nombre, { field: 'Nombre', max: 80 })]);
  return done(r, 'Ya existe un servicio con ese nombre.', 201);
}
export async function configurarServicio({ request, env, user, params }) {
  const b = await readJson(request), v = pct(b.pct_venta, 'Venta'), t = pct(b.pct_tecnico, 'Técnico'), o = pct(b.pct_oficina, 'Oficina'), f = pct(b.pct_fondo, 'Fondo');
  if (Math.round((v + t + o + f) * 100) !== 10000) throw new HttpError(400, 'Los cuatro porcentajes deben sumar 100.');
  const meta = b.margen_meta === '' || b.margen_meta === null || b.margen_meta === undefined ? null : pct(b.margen_meta, 'Margen meta');
  const r = await traced(env, user, 'reparto_configurado', 'x AS (UPDATE servicios SET pct_venta=?,pct_tecnico=?,pct_oficina=?,pct_fondo=?,margen_meta=?,activo=? WHERE id=? RETURNING id AS ref,NULL::int AS expediente_id,NULL::numeric AS monto)',
    [v, t, o, f, meta, b.activo !== false && b.activo !== 'no', idOf(params.id)]);
  return done(r, 'Servicio no encontrado.');
}
export async function pagarComisiones({ request, env, user }) {
  const b = await readJson(request);
  const r = await traced(env, user, 'comisiones_pagadas', `u AS (UPDATE repartos SET pagado=now() WHERE empleado_id=? AND pagado IS NULL AND concepto IN('venta','tecnico') RETURNING monto),
    x AS (SELECT NULL::int AS ref,NULL::int AS expediente_id,sum(monto) AS monto FROM u HAVING count(*)>0)`, [idOf(b.empleado_id)]);
  return done(r, 'No hay comisiones pendientes.');
}

// ---------- Módulo 3: horas imputadas, bonos, descuentos y ajustes ----------
export async function registrarHoras({ request, env, user, tz }) {
  const b = await readJson(request), ex = await expediente(env, user, idOf(b.expediente_id), ['venta', 'cerrado']);
  const quien = isAdmin(user) && b.empleado_id ? await colaborador(env, idOf(b.empleado_id)) : user.empleado_id, horas = Number(b.horas);
  if (!(horas > 0 && horas <= 16)) throw new HttpError(400, 'Horas: entre 0.25 y 16 por registro.');
  const r = await traced(env, user, 'horas', 'x AS (INSERT INTO expediente_horas(expediente_id,empleado_id,fecha,horas,nota) VALUES(?,?,?,?,?) RETURNING id AS ref,expediente_id,NULL::numeric AS monto)',
    [ex.id, quien, day(b.fecha, nowLocal(tz).fecha, { future: false }), Math.round(horas * 100) / 100, text(b.nota, { field: 'Nota', max: 300, required: false })]);
  return done(r, 'No se pudo registrar.', 201);
}
export async function crearAjuste({ request, env, user, tz }) {
  const b = await readJson(request), quien = await colaborador(env, idOf(b.empleado_id)), tipo = pick(b.tipo, ['bono', 'descuento', 'ajuste_sueldo'], 'Tipo');
  const servicio = idOf(b.servicio_id) || null, horasMes = b.horas_mes ? Number(b.horas_mes) : null;
  if (horasMes !== null && !(Number.isInteger(horasMes) && horasMes >= 1 && horasMes <= 400)) throw new HttpError(400, 'Horas al mes: de 1 a 400.');
  const r = await traced(env, user, tipo, `a AS (INSERT INTO ajustes(empleado_id,periodo,tipo,monto,motivo,servicio_id,creado_por) VALUES(?,?,?,?,?,?,?) RETURNING id,empleado_id,tipo,monto),
    k AS (INSERT INTO empleado_costos(empleado_id,sueldo,horas_mes) SELECT empleado_id,monto,COALESCE(?::int,192) FROM a WHERE tipo='ajuste_sueldo'
      ON CONFLICT(empleado_id) DO UPDATE SET sueldo=excluded.sueldo,horas_mes=COALESCE(?::int,empleado_costos.horas_mes),actualizado=now()),
    x AS (SELECT id AS ref,NULL::int AS expediente_id,monto FROM a)`,
  [quien, periodo(b.periodo, nowLocal(tz).fecha), tipo, money(b.monto), text(b.motivo, { field: 'Motivo', max: 300 }), servicio, user.empleado_id, horasMes, horasMes]);
  return done(r, 'No se pudo registrar.', 201);
}
export async function estadoAjuste({ request, env, user, params }) {
  const b = await readJson(request), estado = pick(b.estado, ['pagado', 'anulado'], 'Estado');
  const r = await traced(env, user, `ajuste_${estado}`, `x AS (UPDATE ajustes SET estado=? WHERE id=? AND estado='aprobado' AND tipo<>'ajuste_sueldo' RETURNING id AS ref,NULL::int AS expediente_id,monto)`, [estado, idOf(params.id)]);
  return done(r, 'El ajuste ya fue procesado (un ajuste de sueldo se corrige registrando otro).');
}
