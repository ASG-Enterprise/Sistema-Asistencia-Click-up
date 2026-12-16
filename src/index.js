// Punto de entrada del Worker.
//  - /api/*  -> API (D1)
//  - resto   -> archivos estáticos de /frontend (binding ASSETS)

import { Router } from './router.js';
import { HttpError, fail } from './lib/http.js';
import { readSession } from './lib/session.js';
import { DEFAULT_TZ } from './lib/dates.js';
import * as attachments from './routes/attachments.js';
import * as auth from './routes/auth.js';
import * as attendance from './routes/attendance.js';
import * as tasks from './routes/tasks.js';
import * as reports from './routes/reports.js';
import * as account from './routes/account.js';
import * as notifications from './routes/notifications.js';
import * as users from './routes/users.js';
import * as portal from './routes/portal.js';
import * as socios from './routes/socios.js';
import * as finanzas from './routes/finanzas.js';
import * as areas from './routes/areas.js';
import * as express from './routes/express.js';
import * as photos from './routes/photos.js';
import * as announcements from './routes/announcements.js';
import * as userManagement from './routes/user-management.js';
import { preview } from './lib/identity.js';
import { limit,cleanupSecurity } from './lib/rate-limit.js';
import { secureResponse } from './lib/headers.js';
import { validateAccountSession } from './lib/accounts.js';
import { generateDeadlineAlarms } from './lib/deadline-alarms.js';
import { withDatabase } from './db.js';

export const router = new Router();

// Autenticación
router.post('/api/auth/login', auth.login, { auth: false });
router.post('/api/auth/logout', auth.logout, { auth: false });
router.get('/api/auth/me', auth.me, { auth: 'any' });

// Asistencia
router.get('/api/attendance/daily', attendance.daily, { auth: 'admin' });
router.get('/api/attendance/today', attendance.today, { auth: 'trabajador' });
router.post('/api/attendance/check-in', attendance.checkIn, { auth: 'trabajador' });
router.put('/api/attendance/check-out', attendance.checkOut, { auth: 'trabajador' });
router.get('/api/attendance', attendance.list, { auth: 'any' });

// Fotos privadas: propia o acceso de administrador.
router.get('/api/user-photo/:id',photos.get,{auth:'any'});
router.put('/api/user-photo/:id',photos.put,{auth:'any'});
router.delete('/api/user-photo/:id',photos.remove,{auth:'any'});

// Tareas express
router.get('/api/express',express.list,{auth:'any'});
router.post('/api/express',express.create,{auth:'admin'});
router.get('/api/express/:id',express.detail,{auth:'any'});
router.post('/api/express/:id/accept',express.accept,{auth:'trabajador'});
router.delete('/api/express/:id',express.cancel,{auth:'admin'});

// Tareas
router.get('/api/tasks', tasks.list, { auth: 'any' });
router.post('/api/tasks', tasks.create, { auth: 'admin' });
router.get('/api/tasks/:id', tasks.detail, { auth: 'any' });
router.put('/api/tasks/:id', tasks.edit, { auth: 'admin' });
router.delete('/api/tasks/:id', tasks.remove, { auth: 'admin' });
router.put('/api/tasks/:id/status', tasks.updateStatus, { auth: 'any' });
router.get('/api/tasks/:id/comments', tasks.comments, { auth: 'any' });
router.post('/api/tasks/:id/comments', tasks.addComment, { auth: 'any' });

// Objetos privados R2: siempre autenticados y autorizados por tarea.
router.get('/api/storage/status',attachments.status,{auth:'any'});
router.post('/api/tasks/:id/attachments',attachments.send,{auth:'any'});
router.get('/api/tasks/:id/attachments/:attachment/download',attachments.download,{auth:'any'});

// Catálogos
router.get('/api/account', account.detail, { auth: 'any' });
router.put('/api/account', account.update, { auth: 'any' });
router.put('/api/account/password', account.password, { auth: 'any' });
router.get('/api/notifications', notifications.list, { auth: 'any' });
router.post('/api/notifications/read', notifications.read, { auth: 'any' });
router.post('/api/notifications/clear', notifications.clear, { auth: 'any' });
router.get('/api/users', users.list, { auth: 'admin' });
router.get('/api/admin/areas', areas.list, { auth: 'admin' });
router.post('/api/admin/areas', areas.create, { auth: 'admin' });

// Anuncios: lectura para ambos roles, creación exclusiva del administrador.
router.get('/api/announcements', announcements.list, { auth: 'any' });
router.post('/api/announcements', announcements.create, { auth: 'admin' });

// Gestión de cuentas; /api/users conserva el catálogo de trabajadores.
router.post('/api/admin/users/preview-email',preview,{auth:'admin'});
router.get('/api/admin/users', userManagement.list, { auth: 'admin' });
router.post('/api/admin/users', userManagement.create, { auth: 'admin' });
router.get('/api/admin/users/:id', userManagement.detail, { auth: 'admin' });
router.put('/api/admin/users/:id', userManagement.update, { auth: 'admin' });
router.delete('/api/admin/users/:id', userManagement.remove, { auth: 'admin' });
router.put('/api/admin/users/:id/status', userManagement.setStatus, { auth: 'admin' });

// Socios externos (solo administrador)
router.get('/api/socios', socios.overview, { auth: 'admin' });
router.post('/api/socios', socios.addSocio, { auth: 'admin' });
router.post('/api/encargos', socios.addEncargo, { auth: 'admin' });
router.post('/api/encargos/:id/ofertas', socios.addOferta, { auth: 'admin' });
router.post('/api/encargos/:id/cerrar', socios.cerrar, { auth: 'admin' });
router.put('/api/encargos/:id/entrega', socios.entregar, { auth: 'admin' });
router.get('/api/encargos/:id/entrega', socios.descargar, { auth: 'admin' });
router.post('/api/encargos/:id/aprobar', socios.aprobar, { auth: 'admin' });

router.post('/api/encargos/:id/cancelar', socios.cancelar, { auth: 'admin' });
router.post('/api/encargos/:id/rechazar', socios.rechazar, { auth: 'admin' });
router.post('/api/encargos/:id/corregir', socios.corregir, { auth: 'admin' });
router.post('/api/encargos/:id/pagar', socios.pagar, { auth: 'admin' });
router.post('/api/socios/:id/acceso', portal.acceso, { auth: 'admin' });
// Portal externo: cada ruta valida la sesión de socio (excepto login/logout).
router.post('/api/socio/login', portal.login, { auth: false });
router.post('/api/socio/logout', portal.logout, { auth: false });
router.get('/api/socio/panel', portal.panel, { auth: false });
router.post('/api/socio/encargos/:id/ofertas', portal.ofertar, { auth: false });
router.post('/api/socio/encargos/:id/aceptar', portal.aceptar, { auth: false });
router.put('/api/socio/encargos/:id/entrega', portal.entregar, { auth: false });
router.get('/api/socio/encargos/:id/entrega', portal.descargar, { auth: false });

// Finanzas: ventas y comprobantes (ambos roles, con alcance propio), caja, reparto, agenda e incentivos (administrador).
router.get('/api/finanzas', finanzas.overview, { auth: 'any' });
router.post('/api/finanzas/expedientes', finanzas.crearExpediente, { auth: 'any' });
router.post('/api/finanzas/expedientes/:id/estado', finanzas.estadoExpediente, { auth: 'any' });
router.put('/api/finanzas/expedientes/:id', finanzas.editarExpediente, { auth: 'admin' });
router.post('/api/finanzas/comprobantes', finanzas.crearComprobante, { auth: 'any' });
router.get('/api/finanzas/comprobantes/:id', finanzas.verComprobante, { auth: 'any' });
router.post('/api/finanzas/comprobantes/:id/anular', finanzas.anularComprobante, { auth: 'admin' });
router.post('/api/finanzas/horas', finanzas.registrarHoras, { auth: 'any' });
router.post('/api/finanzas/cobros', finanzas.crearCobro, { auth: 'admin' });
router.delete('/api/finanzas/cobros/:id', finanzas.eliminarCobro, { auth: 'admin' });
router.post('/api/finanzas/egresos', finanzas.crearEgreso, { auth: 'admin' });
router.delete('/api/finanzas/egresos/:id', finanzas.eliminarEgreso, { auth: 'admin' });
router.post('/api/finanzas/vencimientos', finanzas.crearVencimiento, { auth: 'admin' });
router.post('/api/finanzas/vencimientos/:id/cumplir', finanzas.cumplirVencimiento, { auth: 'admin' });
router.post('/api/finanzas/servicios', finanzas.crearServicio, { auth: 'admin' });
router.put('/api/finanzas/servicios/:id', finanzas.configurarServicio, { auth: 'admin' });
router.post('/api/finanzas/comisiones/pagar', finanzas.pagarComisiones, { auth: 'admin' });
router.post('/api/finanzas/ajustes', finanzas.crearAjuste, { auth: 'admin' });
router.post('/api/finanzas/ajustes/:id/estado', finanzas.estadoAjuste, { auth: 'admin' });

// Reportes
router.get('/api/reports/summary', reports.summary, { auth: 'any' });

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function handleApi(request, env) {
  env = withDatabase(env);
  const url = new URL(request.url);

  // Defensa CSRF adicional a SameSite=Lax: las mutaciones deben venir del mismo origen.
  if (MUTATING.has(request.method)) {
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return fail(403, 'Origen no permitido.');
  }

  try {
  const found = router.match(request.method, url.pathname);
  if (!found) return fail(404, 'Ruta no encontrada.');
  if (found.methodNotAllowed) return fail(405, 'Método no permitido.');

  const { route, params } = found;
    let user = null;
    if (route.options.auth) {
      user = await readSession(request, env);
      if (!user) throw new HttpError(401, 'Sesión no válida o expirada.');
      user = await validateAccountSession(env, user);
      if (route.options.auth !== 'any' && user.rol !== route.options.auth) {
        throw new HttpError(403, 'No tienes permisos para esta acción.');
      }
    }
    if(user){
      await limit(env.DB,'api-account',String(user.empleado_id),600,60);
      if(MUTATING.has(request.method))await limit(env.DB,'write-account',String(user.empleado_id),60,60);
    }
    return await route.handler({ request, env, url, params, user, tz: env.TIMEZONE || DEFAULT_TZ });
  } catch (err) {
    if(err instanceof URIError)return fail(400,'Ruta mal codificada.');
    if (err instanceof HttpError) return fail(err.status, err.message, err.headers);
    console.error('[api]', request.method, url.pathname, err?.name||'Error', err?.code||'', err?.message||'');
    return fail(500, 'Error interno del servidor.');
  }
}

export default {
  async scheduled(event,env,ctx) {
    env = withDatabase(env);
    if(event.cron === '* * * * *') ctx.waitUntil(generateDeadlineAlarms(env.DB,event.scheduledTime,env.TIMEZONE || DEFAULT_TZ));
    else if(event.cron === '17 * * * *') ctx.waitUntil(Promise.all([attachments.cleanup(env),cleanupSecurity(env),photos.cleanup(env)]));
  },
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/')) {const start=performance.now(),response=await handleApi(request,env);response.headers.set('Server-Timing',`app;dur=${(performance.now()-start).toFixed(1)}`);return secureResponse(response);}
    return secureResponse(await env.ASSETS.fetch(request));
  },
};
