import { nowLocal } from './dates.js';
// Inserción idempotente de alertas, calculada con operaciones timestamp de PostgreSQL.
export async function generateDeadlineAlarms(db, scheduledTime, tz='America/Lima', workerId=null) {
 const when=nowLocal(tz,new Date(scheduledTime)).fechaHora;
 return db.prepare(`WITH umbrales(minutos) AS (VALUES(60),(30),(10),(5),(1))
 INSERT INTO Alarmas_Vencimiento(ID_Tarea,Fecha_Entrega,Minutos,ID_Empleado)
 SELECT T.ID_Tarea,T.Fecha_Entrega,U.minutos,W.ID_Empleado
 FROM Tareas T JOIN Tareas_Trabajadores TG ON TG.ID_Tarea=T.ID_Tarea
 JOIN Trabajadores W ON W.ID_Trabajador=TG.ID_Trabajador
 JOIN Empleados E ON E.ID_Empleado=W.ID_Empleado
 LEFT JOIN Cuentas_Usuario C ON C.ID_Empleado=E.ID_Empleado CROSS JOIN umbrales U
 WHERE T.Estado_Tarea IN ('Asignada','En Progreso') AND E.Estado='Activo' AND COALESCE(C.Rol,'trabajador')='trabajador'
 AND NOT EXISTS(SELECT 1 FROM Tareas_Control TC WHERE TC.ID_Tarea=T.ID_Tarea)
 ${workerId===null?'':'AND TG.ID_Trabajador=?'}
 AND T.Fecha_Entrega::timestamp >= ?::timestamp AND T.Fecha_Entrega::timestamp <= ?::timestamp+INTERVAL '60 minutes'
 AND T.Fecha_Entrega::timestamp-(U.minutos*INTERVAL '1 minute') <= ?::timestamp
 AND T.Fecha_Entrega::timestamp-(U.minutos*INTERVAL '1 minute') > ?::timestamp-INTERVAL '1 minute'
 ON CONFLICT(ID_Tarea,Fecha_Entrega,Minutos) DO NOTHING
 `).bind(...(workerId===null?[]:[workerId]),when,when,when,when).run();
}

