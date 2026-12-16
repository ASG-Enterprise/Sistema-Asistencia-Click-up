import { $, esc } from '../ui.js';

// Datos fiscales de la empresa: completarlos aquí (no se inventan).
const EMPRESA = { nombre: 'Arquitectura & Servicios Generales', ruc: '', direccion: '' };
const TIPOS = { factura: 'Factura', boleta: 'Boleta de venta', recibo_honorarios: 'Recibo por honorarios', nota_venta: 'Nota de venta' };
const soles = (n) => `S/ ${Number(n).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function main() {
  const id = new URLSearchParams(location.search).get('id');
  const res = await fetch(`/api/finanzas/comprobantes/${encodeURIComponent(id)}`, { credentials: 'same-origin', cache: 'no-store' });
  if (res.status === 401) return location.replace('/');
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail || 'No se pudo cargar el comprobante.');
  const c = body.comprobante, numero = `${c.serie}-${String(c.numero).padStart(6, '0')}`;
  document.title = `${TIPOS[c.tipo]} ${numero}`;
  const row = (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`;
  $('#view').innerHTML = `<article class="fz-receipt">${c.anulado ? '<p class="fz-void">ANULADO</p>' : ''}
    <header><div><h1>${esc(EMPRESA.nombre)}</h1>${EMPRESA.ruc ? `<p>RUC ${esc(EMPRESA.ruc)}</p>` : ''}${EMPRESA.direccion ? `<p>${esc(EMPRESA.direccion)}</p>` : ''}</div>
    <div class="fz-number"><b>${TIPOS[c.tipo]}</b><span>${numero}</span></div></header>
    <table>${row('Fecha de emisión', c.emitido)}${row('Cliente', esc(c.cliente))}${c.cliente_doc ? row(c.cliente_doc.length === 11 ? 'RUC' : 'DNI', esc(c.cliente_doc)) : ''}${row('Expediente', `EXP-${String(c.expediente_id).padStart(4, '0')} · ${esc(c.titulo)}`)}</table>
    <table class="fz-lines"><thead><tr><th>Descripción</th><th>Importe</th></tr></thead><tbody><tr><td>${esc(c.descripcion)}</td><td>${soles(c.base)}</td></tr></tbody></table>
    <table class="fz-totals">${c.impuesto ? row('Op. gravada', soles(c.base)) + row('IGV 18%', soles(c.impuesto)) : ''}${row('Total', `<b>${soles(c.total)}</b>`)}${c.retencion ? row('Retención 4ta categoría (8%)', `− ${soles(c.retencion)}`) + row('Neto a pagar', soles(c.total - c.retencion)) : ''}</table>
    <footer>Emitido por ${esc(c.emisor || '')}. Comprobante interno de control; no reemplaza el comprobante electrónico SUNAT.</footer></article>`;
}
$('#imprimir').addEventListener('click', () => print());
main().catch((err) => { $('#view').textContent = err.message; });
