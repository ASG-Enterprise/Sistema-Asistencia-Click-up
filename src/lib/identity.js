import { HttpError, text } from './http.js';

export function identityFields(body) {
  const names = text(body.nombres, { field: 'Nombres', max: 70 });
  const paternal = text(body.apellido_paterno, { field: 'Apellido paterno', max: 50, required: false }) || '';
  const maternal = text(body.apellido_materno, { field: 'Apellido materno', max: 50, required: false }) || '';
  for (const v of [names, paternal, maternal]) {
    if (v && !/^[\p{L}\p{M} '\-]+$/u.test(v)) {
      throw new HttpError(400, 'Los nombres y apellidos solo admiten letras, espacios, apóstrofos y guiones.');
    }
  }
  const full = [names, paternal, maternal].filter(Boolean).join(' ');
  if (full.length > 120) throw new HttpError(400, 'El nombre completo no puede superar 120 caracteres.');

  const personal = text(body.correo_personal, { field: 'Correo personal', max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personal)) {
    throw new HttpError(400, 'Correo personal no válido.');
  }

  return { names, paternal, maternal, personal, full };
}