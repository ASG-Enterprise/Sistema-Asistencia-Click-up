// Cálculos de dinero en céntimos enteros (sin errores de coma flotante).
import { HttpError } from './http.js';

export const IGV = 0.18; // tasa legal vigente en Perú
export const RETENCION_4TA = { tasa: 0.08, desde: 1500 }; // retención de renta de 4ta categoría (recibo > S/ 1 500)
export const SERIES = { factura: 'F001', boleta: 'B001', recibo_honorarios: 'E001', nota_venta: 'NV01' };

const cents = (n) => Math.round(Number(n) * 100);

/** Reparte un monto según [[concepto, pct], ...] (suma 100) por mayor residuo: la suma cuadra al céntimo. */
export function repartir(monto, partes) {
  const total = cents(monto);
  if (Math.round(partes.reduce((s, [, p]) => s + Number(p) * 100, 0)) !== 10000) throw new HttpError(409, 'Los porcentajes del servicio deben sumar 100.');
  const rows = partes.map(([concepto, pct], i) => { const exact = total * Number(pct) / 100; return { i, concepto, pct: Number(pct), c: Math.floor(exact), r: exact - Math.floor(exact) }; });
  let rest = total - rows.reduce((s, x) => s + x.c, 0);
  for (const x of [...rows].sort((a, b) => b.r - a.r || a.i - b.i)) { if (!rest) break; x.c++; rest--; }
  return rows.map(({ concepto, pct, c }) => ({ concepto, pct, monto: c / 100 }));
}

/** Desglose del comprobante a partir del total cobrado al cliente. */
export function totales(tipo, total) {
  const t = cents(total);
  if (!(t > 0)) throw new HttpError(400, 'Total no válido.');
  let base = t, impuesto = 0, retencion = 0;
  if (tipo === 'factura' || tipo === 'boleta') { base = Math.round(t / (1 + IGV)); impuesto = t - base; }
  else if (tipo === 'recibo_honorarios' && t > RETENCION_4TA.desde * 100) retencion = Math.round(t * RETENCION_4TA.tasa);
  else if (tipo !== 'recibo_honorarios' && tipo !== 'nota_venta') throw new HttpError(400, 'Tipo de comprobante no válido.');
  return { base: base / 100, impuesto: impuesto / 100, retencion: retencion / 100, total: t / 100 };
}

/** Documento del cliente: factura exige RUC (11 dígitos); boleta > S/ 700 exige DNI/RUC. */
export function documento(tipo, doc, total) {
  const d = String(doc ?? '').trim();
  if (d && !/^(\d{8}|\d{11})$/.test(d)) throw new HttpError(400, 'El documento debe ser DNI (8 dígitos) o RUC (11 dígitos).');
  if (tipo === 'factura' && d.length !== 11) throw new HttpError(400, 'La factura requiere el RUC del cliente.');
  if (tipo === 'boleta' && total > 700 && !d) throw new HttpError(400, 'Una boleta mayor a S/ 700 requiere DNI o RUC.');
  return d || null;
}

/** 'YYYY-MM' válido o el mes actual. */
export function periodo(value, hoy) {
  if (value === null || value === undefined || value === '') return hoy.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new HttpError(400, 'Periodo no válido (AAAA-MM).');
  return value;
}
