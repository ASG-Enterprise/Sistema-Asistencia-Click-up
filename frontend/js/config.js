// Configuración central del frontend: rutas de páginas, endpoints de la API y menú.
// Si cambias una URL, cámbiala solo aquí.

export const ROUTES = {
  login: '/',
  admin: {
    inicio: '/admin/inicio',
    asistencia: '/admin/asistencia',
    tareas: '/admin/tareas',
    reportes: '/admin/reportes',
    anuncios: '/admin/anuncios',
    anuncioNuevo: '/admin/anuncios/nuevo',
    calendario: '/admin/calendario',
    usuarios: '/admin/usuarios',
    socios: '/admin/socios',
    finanzas: '/admin/finanzas',
    configuracion: '/admin/configuracion',
    usuarioNuevo: '/admin/usuarios/nuevo',
    usuarioEditar: (id) => `/admin/usuarios/editar?id=${encodeURIComponent(id)}`,
  },
  trabajador: {
    inicio: '/usuarios/inicio',
    configuracion: '/usuarios/configuracion',
    asistencia: '/usuarios/asistencia',
    tareas: '/usuarios/tareas',
    reportes: '/usuarios/reportes',
    anuncios: '/usuarios/anuncios',
    calendario: '/usuarios/calendario',
    finanzas: '/usuarios/ventas',
  },
};

export const API = {
  login: '/api/auth/login',
  logout: '/api/auth/logout',
  me: '/api/auth/me',
  attendanceToday: '/api/attendance/today',
  checkIn: '/api/attendance/check-in',
  checkOut: '/api/attendance/check-out',
  attendance: '/api/attendance',
  tasks: '/api/tasks',
  task: (id) => `/api/tasks/${id}`,
  taskStatus: (id) => `/api/tasks/${id}/status`,
  taskComments: (id) => `/api/tasks/${id}/comments`,
  notifications: '/api/notifications',
  readNotifications: '/api/notifications/read',
  clearNotifications: '/api/notifications/clear',
  users: '/api/users',
  reportSummary: '/api/reports/summary',
  announcements: '/api/announcements',
  managedUsers: '/api/admin/users',
  managedUser: (id) => `/api/admin/users/${encodeURIComponent(id)}`,
  managedUserStatus: (id) => `/api/admin/users/${encodeURIComponent(id)}/status`,
};

/** Elementos del menú lateral. `soon: true` = aún sin página (muestra aviso). */
export const NAV = [
  { key: 'inicio', label: 'Inicio', icon: 'home', href: (rol) => ROUTES[rol].inicio },
  { key: 'anuncios', label: 'Anuncios', icon: 'mega', href: (rol) => ROUTES[rol].anuncios },
  { key: 'calendario', label: 'Calendario', icon: 'cal', href: (rol) => ROUTES[rol].calendario },
  { key: 'finanzas', label: 'Ventas y finanzas', icon: 'chart', href: (rol) => ROUTES[rol].finanzas },
  { key: 'socios', label: 'Socios', icon: 'users', href: (rol) => ROUTES[rol].socios, roles: ['admin'] },
  { key: 'usuarios', label: 'Usuarios', icon: 'users', href: (rol) => ROUTES[rol].usuarios, roles: ['admin'] },
];

export const ESTADOS = ['Asignada', 'En Progreso', 'En revisión', 'Completada'];
export const ROL_LABEL = { admin: 'Administrador', trabajador: 'Usuario' };
export const POLL_COMMENTS_MS = 10000;
export const POLL_NOTIFICATIONS_MS = 15000;
