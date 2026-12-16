import test from 'node:test';
import assert from 'node:assert/strict';
import { repartir, totales, documento, periodo } from '../src/lib/finanzas.js';

const sum = (rows) => Math.round(rows.reduce((s, r) => s + r.monto * 100, 0));

test('reparto: S/ 100 en 30/25/35/10', () => {
  assert.deepEqual(repartir(100, [['venta', 30], ['tecnico', 25], ['oficina', 35], ['fondo', 10]]).map((r) => r.monto), [30, 25, 35, 10]);
});
test('reparto: siempre cuadra al céntimo y nunca negativo', () => {
  for (const monto of [0.01, 0.03, 1, 33.33, 99.99, 1234.57]) {
    for (const p of [[50, 50, 0, 0], [33.33, 33.33, 33.34, 0], [12.5, 12.5, 70, 5]]) {
      const rows = repartir(monto, p.map((x, i) => [String(i), x]));
      assert.equal(sum(rows), Math.round(monto * 100));
      assert.ok(rows.every((r) => r.monto >= 0));
    }
  }
});
test('reparto: rechaza porcentajes que no suman 100', () => {
  assert.throws(() => repartir(100, [['venta', 50], ['fondo', 40]]), /100/);
});
test('comprobantes: IGV, retención y documento', () => {
  assert.deepEqual(totales('factura', 118), { base: 100, impuesto: 18, retencion: 0, total: 118 });
  assert.deepEqual(totales('recibo_honorarios', 1500), { base: 1500, impuesto: 0, retencion: 0, total: 1500 });
  assert.equal(totales('recibo_honorarios', 2000).retencion, 160);
  assert.throws(() => totales('otro', 10));
  assert.throws(() => documento('factura', '12345678', 100), /RUC/);
  assert.throws(() => documento('boleta', '', 800), /DNI/);
  assert.equal(documento('boleta', '', 50), null);
  assert.equal(periodo('', '2026-12-16'), '2026-12');
  assert.throws(() => periodo('2026-13', '2026-12-16'));
});
