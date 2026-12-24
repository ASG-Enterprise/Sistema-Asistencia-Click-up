// Cliente HTTP único: todas las llamadas al backend pasan por aquí.
import { API, ROUTES } from './config.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const qs = (params = {}) => {
  const clean = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return clean.length ? `?${new URLSearchParams(clean)}` : '';
};

async function request(method, url, { body, params, silent401 = false } = {}) {
  let res;
  try {
    res = await fetch(url + qs(params), {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : undefined,
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor. Revisa tu conexión.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !silent401 && location.pathname !== ROUTES.login) {
      location.replace(ROUTES.login);
    }
    throw new ApiError(res.status, data.detail || 'Ocurrió un error inesperado.');
  }
  return data;
}

export const Auth = {
  login: (correo, pin) => request('POST', API.login, { body: { correo, pin }, silent401: true }),
  logout: () => request('POST', API.logout, { silent401: true }),
  me: (opts) => request('GET', API.me, opts),
};

export const Attendance = {
  today: () => request('GET', API.attendanceToday),
  daily: params => request('GET','/api/attendance/daily',{params}),
  checkIn: (tramo) => request('POST', API.checkIn,{params:{tramo}}),
  checkOut: () => request('PUT', API.checkOut),
  list: (params) => request('GET', API.attendance, { params }),
};

export const Storage = {status:()=>request('GET','/api/storage/status')};

export const Tasks = {
  sendAttachments:(id,body)=>request('POST',`/api/tasks/${id}/attachments`,{body}),
  list: (params) => request('GET', API.tasks, { params }),
  get: (id) => request('GET', API.task(id)),
  create: (body) => request('POST', API.tasks, { body }),
  edit: (id,body) => request('PUT', API.task(id), {body}),
  remove: id => request('DELETE', API.task(id)),
  setStatus: async (id, estado, observaciones, expected_estado) => { const result=await request('PUT', API.taskStatus(id), { body: { estado, observaciones, expected_estado } }); document.dispatchEvent(new CustomEvent('erp:task-status',{detail:{id,estado:result.task?.estado}})); return result; },
  comments: (id,params) => request('GET', API.taskComments(id),{params}),
  addComment: (id, mensaje) => request('POST', API.taskComments(id), { body: { mensaje } }),
};

export const Catalog = {
  users: (value) => request('GET', API.users, { params: typeof value==='string'?{q:value}:value }),
};

export const Reports = {
  summary: (params) => request('GET', API.reportSummary, { params }),
};

// Nuevos módulos. El catálogo Catalog.users sigue siendo compatible con Tareas y Reportes.
export const Announcements = {
  list: (params) => request('GET', API.announcements, { params }),
  create: (body) => request('POST', API.announcements, { body }),
};
export const ManagedUsers = {
  list: (params) => request('GET', API.managedUsers, { params }),
  get: (id) => request('GET', API.managedUser(id)),
  create: (body) => request('POST', API.managedUsers, { body }),
  update: (id, body) => request('PUT', API.managedUser(id), { body }),
  remove: id => request('DELETE', API.managedUser(id)),
  setStatus: (id, estado) => request('PUT', API.managedUserStatus(id), { body: { estado } }),
};

export const Notifications = {
 list: params => request('GET',API.notifications,{params}),
 read: through_id => request('POST',API.readNotifications,{body:{through_id}}),
 clear: through_id => request('POST',API.clearNotifications,{body:{through_id}}),
};

export const Account = {
 get: () => request('GET','/api/account'),
 update: body => request('PUT','/api/account',{body}),
 password: body => request('PUT','/api/account/password',{body}),
};

export const WorkAreas = { list:()=>request('GET','/api/admin/areas'), create:nombre=>request('POST','/api/admin/areas',{body:{nombre}}) };

export const ExpressTasks={list:p=>request('GET','/api/express',{params:p}),get:id=>request('GET',`/api/express/${id}`),create:body=>request('POST','/api/express',{body}),accept:id=>request('POST',`/api/express/${id}/accept`,{body:{}}),cancel:id=>request('DELETE',`/api/express/${id}`)};

export const Photo={upload:async(id,file)=>{const r=await fetch(`/api/user-photo/${encodeURIComponent(id)}`,{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'image/jpeg'},body:file});const d=await r.json().catch(()=>({}));if(!r.ok)throw new ApiError(r.status,d.detail||'No se pudo guardar la foto.');return d;},remove:id=>request('DELETE',`/api/user-photo/${encodeURIComponent(id)}`)};