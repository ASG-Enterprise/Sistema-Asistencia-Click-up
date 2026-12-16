// Integración de Finanzas contra PostgreSQL real (PGlite) con el adaptador real de src/db.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Database } from '../src/db.js';
import * as F from '../src/routes/finanzas.js';
import * as S from '../src/routes/socios.js';

const migrations = fileURLToPath(new URL('../supabase/migrations/', import.meta.url));
test('finanzas: ventas, reparto, caja, agenda, rentabilidad y trazabilidad en PostgreSQL', async () => {
const pg = new PGlite();
const wrap = (q) => ({ unsafe: async (t, v) => { const r = await q.query(t, v); const rows = r.rows; rows.count = r.affectedRows ?? rows.length; return rows; } });

await pg.exec(`create table Empleados(ID_Empleado int primary key, Nombre_Completo text, Estado text);
create table Trabajadores(ID_Trabajador int primary key, ID_Empleado int, Codigo_Trabajador text);
create table Administrador(ID_Administrador int primary key, ID_Empleado int, Codigo_Administrador text);
create table Usuarios_Eliminados(ID_Empleado int);
create table Marcaciones_Tramo(ID_Trabajador int, Fecha text, Tramo int, Entrada text, Salida text);
insert into Empleados values(1,'Alejandro Admin','Activo'),(2,'Ana Torres','Activo'),(3,'Luis Ramos','Activo'),(4,'Carla Mendoza','Activo');
insert into Administrador values(1,1,'ADM01'); insert into Trabajadores values(1,2,'T001'),(2,3,'T002'),(3,4,'T003');`);
for (const f of readdirSync(migrations).sort()) await pg.exec(readFileSync(migrations + f, 'utf8'));
// Turno abierto hoy para Ana (T001) y jornada cerrada de 8 h.
await pg.exec(`insert into Marcaciones_Tramo values(1,to_char((now() AT TIME ZONE 'America/Lima')::date,'YYYY-MM-DD'),1,to_char(now() AT TIME ZONE 'America/Lima','YYYY-MM-DD HH24:MI:SS'),null),
 (1,to_char((now() AT TIME ZONE 'America/Lima')::date,'YYYY-MM-DD'),2,to_char((now() AT TIME ZONE 'America/Lima')::date,'YYYY-MM-DD')||' 01:00:00',to_char((now() AT TIME ZONE 'America/Lima')::date,'YYYY-MM-DD')||' 09:00:00')`);

const env = { DB: new Database({ ...wrap(pg), begin: (fn) => pg.transaction((tx) => fn(wrap(tx))) }), TIMEZONE: 'America/Lima' };
const U = { adm: { rol: 'admin', id: 1, empleado_id: 1, codigo: 'ADM01' }, ana: { rol: 'trabajador', id: 1, empleado_id: 2, codigo: 'T001' }, luis: { rol: 'trabajador', id: 2, empleado_id: 3, codigo: 'T002' }, carla: { rol: 'trabajador', id: 3, empleado_id: 4, codigo: 'T003' } };
async function call(fn, user, body, params = {}, query = '') {
  const request = new Request('http://x/' + query, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {});
  try { const res = await fn({ request, env, user, params, url: new URL(request.url), tz: 'America/Lima' }); return { status: res.status, body: await res.json() }; }
  catch (e) { if (e.status) return { status: e.status, body: { detail: e.message } }; throw e; }
}
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.body)); return r.body; };
const no = (r, s) => assert.equal(r.status, s, JSON.stringify(r.body));
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });

ok(await call(F.overview, U.adm));
const e1 = ok(await call(F.crearExpediente, U.ana, { servicio_id: 2, titulo: 'Casa Pérez', cliente: 'Juan Pérez', cliente_doc: '12345678', monto: 1000 }), 201).id;
no(await call(F.crearCobro, U.adm, { expediente_id: e1, monto: 100, medio: 'efectivo' }), 409);
no(await call(F.estadoExpediente, U.luis, { estado: 'venta' }, { id: e1 }), 409);
ok(await call(F.estadoExpediente, U.ana, { estado: 'venta' }, { id: e1 }));
no(await call(F.crearCobro, U.adm, { expediente_id: e1, monto: 600, medio: 'efectivo' }), 409); // sin % configurado
no(await call(F.configurarServicio, U.adm, { pct_venta: 30, pct_tecnico: 25, pct_oficina: 35, pct_fondo: 5 }, { id: 2 }), 400);
ok(await call(F.configurarServicio, U.adm, { pct_venta: 30, pct_tecnico: 25, pct_oficina: 35, pct_fondo: 10, margen_meta: 40, activo: 'si' }, { id: 2 }));
const c1 = ok(await call(F.crearComprobante, U.ana, { expediente_id: e1, tipo: 'factura', total: 600, cliente_doc: '20123456789', descripcion: 'Adelanto' }), 201).id;
ok(await call(F.crearComprobante, U.ana, { expediente_id: e1, tipo: 'factura', total: 400, cliente_doc: '20123456789', descripcion: 'Saldo' }), 201);
ok(await call(F.crearComprobante, U.ana, { expediente_id: e1, tipo: 'boleta', total: 50, descripcion: 'Copias' }), 201);
no(await call(F.crearComprobante, U.ana, { expediente_id: e1, tipo: 'factura', total: 50, descripcion: 'x' }), 400);
const cob = ok(await call(F.crearCobro, U.adm, { expediente_id: e1, monto: 600, medio: 'transferencia', comprobante_id: c1, fecha: hoy }), 201).id;
no(await call(F.crearCobro, U.adm, { expediente_id: e1, monto: 500, medio: 'efectivo' }), 409); // supera saldo
ok(await call(F.editarExpediente, U.adm, { monto: 1000, tecnico_id: 3 }, { id: e1 }));
no(await call(F.editarExpediente, U.adm, { monto: 100, tecnico_id: 3 }, { id: e1 }), 409);
no(await call(F.verComprobante, U.carla, null, { id: c1 }), 404);
const comp = ok(await call(F.verComprobante, U.luis, null, { id: c1 })).comprobante;
assert.deepEqual([comp.serie, comp.numero, comp.base, comp.impuesto, comp.total], ['F001', 1, 508.47, 91.53, 600]);
ok(await call(F.registrarHoras, U.luis, { expediente_id: e1, horas: 5, fecha: hoy }), 201);
no(await call(F.registrarHoras, U.carla, { expediente_id: e1, horas: 5 }), 404);
ok(await call(F.crearAjuste, U.adm, { empleado_id: 3, tipo: 'ajuste_sueldo', periodo: hoy.slice(0, 7), monto: 3000, horas_mes: 150, motivo: 'Sueldo base' }), 201);
ok(await call(F.crearEgreso, U.adm, { fecha: hoy, categoria: 'merma', tipo: 'variable', descripcion: 'Ploteo fallado', monto: 50, expediente_id: e1 }), 201);
const v = ok(await call(F.crearVencimiento, U.adm, { titulo: 'Alquiler oficina', tipo: 'pagar', categoria: 'alquiler', monto: 1000, vence: hoy, mensual: 'si' }), 201).id;
ok(await call(F.cumplirVencimiento, U.adm, null, { id: v }));
no(await call(F.cumplirVencimiento, U.adm, null, { id: v }), 409);
await pg.exec(`insert into socios(nombre,especialidad) values('Pedro CAD','Arquitectura CAD / Planos')`);
ok(await call(S.addEncargo, U.adm, { titulo: 'Planos', especialidad: 'Arquitectura CAD / Planos', entregable: 'DWG', precio: 200, expediente_id: e1 }), 201);
await pg.exec(`update encargos set estado='entregado',socio_id=1,monto=200; insert into socio_pagos(encargo_id,socio_id,monto,pagado) values(1,1,200,now())`);
ok(await call(F.pagarComisiones, U.adm, { empleado_id: 2 }));
no(await call(F.pagarComisiones, U.adm, { empleado_id: 2 }), 409);
no(await call(F.eliminarCobro, U.adm, null, { id: cob }), 409);
no(await call(F.estadoExpediente, U.adm, { estado: 'anulado' }, { id: e1 }), 409);
const b = ok(await call(F.crearAjuste, U.adm, { empleado_id: 2, tipo: 'bono', periodo: hoy.slice(0, 7), monto: 150, motivo: 'Meta', servicio_id: 2 }), 201).id;
ok(await call(F.estadoAjuste, U.adm, { estado: 'pagado' }, { id: b }));
ok(await call(F.crearServicio, U.adm, { nombre: 'Topografía' }), 201);
no(await call(F.crearServicio, U.adm, { nombre: 'Topografía' }), 409);

const A = ok(await call(F.overview, U.adm));
const rep = A.repartos.filter((r) => r.expediente_id === e1).map((r) => [r.concepto, r.empleado_id, r.monto, r.pagado]);
assert.deepEqual(rep.sort(), [['fondo', null, 60, false], ['oficina', null, 210, false], ['tecnico', 3, 150, false], ['venta', 2, 180, true]].sort());
const R = A.rentabilidad.find((x) => x.id === e1);
assert.deepEqual([R.ingresos, R.comisiones, R.externos, R.mermas, R.planilla, R.horas], [600, 330, 200, 50, 100, 5]);
const area = A.areas.find((a) => a.id === 2);
assert.deepEqual([area.ingresos, area.costos, area.meta], [600, 680, 40]);
const mes = A.flujo.at(-1);
assert.deepEqual([A.flujo.length, mes.ingresos, mes.fijos, mes.variables, mes.externos, mes.comisiones, mes.bonos], [12, 600, 1000, 50, 200, 180, 150]);
const ana = A.ranking.find((r) => r.id === 2);
assert.deepEqual([ana.codigo, ana.presupuestos, ana.ventas, ana.vendido, ana.comisiones, ana.horas_asistidas], ['T001', 1, 1, 1000, 180, 8]);
assert.equal(A.agenda.filter((x) => !x.hecho).length, 1); // el mensual se reagendó
assert.equal(A.gente.find((g) => g.id === 3).sueldo, 3000);
const trazas = A.operaciones.map((o) => `${o.codigo}:${o.accion}:${o.en_turno}`);
assert.ok(trazas.includes('T001:presupuesto:true') && trazas.includes('T002:horas:false') && trazas.includes('ADM01:cobro:null'), trazas.join(' '));
const W = ok(await call(F.overview, U.carla));
assert.deepEqual([W.expedientes.length, W.egresos.length, W.flujo.length, W.ranking.length, W.gente[0].sueldo], [0, 0, 0, 1, null]);
const L = ok(await call(F.overview, U.luis));
assert.deepEqual([L.expedientes.length, L.repartos.map((r) => r.concepto)], [1, ['tecnico']]);
assert.equal((await call(F.overview, U.adm, null, {}, '?periodo=2026-13')).status, 400);
const sx = ok(await call(S.overview, U.adm));
assert.equal(sx.expedientes.length, 1);
await pg.close();
});
