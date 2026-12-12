import {HttpError} from './http.js';

/** Proyección de tramos de horario con expresiones PostgreSQL y JSONB. */
export function attendanceCTE({desde,hasta,workerId=null,q='',now}){
 const scope=workerId?'WHERE T.ID_Trabajador=?':q?'WHERE E.Nombre_Completo ILIKE ?':'';
 const args=[desde,hasta<now.fecha?hasta:now.fecha,now.fechaHora,...(workerId?[workerId]:q?['%'+q+'%']:[])];
 const sql=`WITH RECURSIVE
 bounds AS (SELECT ?::date lo,?::date hi,?::timestamp clock),
 workers AS (SELECT T.ID_Trabajador trabajador_id,T.ID_Empleado empleado_id,E.Nombre_Completo nombre FROM Trabajadores T JOIN Empleados E ON E.ID_Empleado=T.ID_Empleado ${scope}),
 versions AS (SELECT V.ID_Empleado,V.Desde::date desde,V.Horario_JSON,LEAD(V.Desde::date) OVER(PARTITION BY V.ID_Empleado ORDER BY V.Desde) next FROM Horarios_Vigencia V JOIN workers W ON W.empleado_id=V.ID_Empleado),
 intervals AS (SELECT W.trabajador_id,W.nombre,V.Horario_JSON,GREATEST(V.desde,B.lo) first,LEAST(COALESCE(V.next-1,B.hi),B.hi) last FROM versions V JOIN workers W ON W.empleado_id=V.ID_Empleado CROSS JOIN bounds B WHERE jsonb_array_length(V.Horario_JSON::jsonb)>0),
 days(trabajador_id,nombre,horario,fecha,last) AS (
 SELECT trabajador_id,nombre,Horario_JSON,first,last FROM intervals WHERE first<=last
 UNION ALL SELECT trabajador_id,nombre,horario,fecha+1,last FROM days WHERE fecha<last),
 saved AS (SELECT M.ID_Trabajador trabajador_id,W.nombre,M.Fecha::date fecha,M.Tramo tramo,M.Inicio_Previsto inicio,M.Fin_Previsto fin,M.Entrada entrada,M.Salida salida FROM Marcaciones_Tramo M JOIN workers W ON W.trabajador_id=M.ID_Trabajador CROSS JOIN bounds B WHERE M.Fecha::date BETWEEN B.lo AND B.hi),
 planned AS (SELECT D.trabajador_id,D.nombre,D.fecha,(S.ordinality)::integer tramo,S.tramo_cfg->>'inicio' inicio,S.tramo_cfg->>'fin' fin,NULL::text entrada,NULL::text salida FROM days D CROSS JOIN LATERAL jsonb_array_elements(D.horario::jsonb) J(dia_cfg) CROSS JOIN LATERAL jsonb_array_elements(J.dia_cfg->'tramos') WITH ORDINALITY S(tramo_cfg,ordinality) WHERE (J.dia_cfg->>'dia')::integer=EXTRACT(ISODOW FROM D.fecha)::integer),
 slots AS (SELECT * FROM saved UNION ALL SELECT P.* FROM planned P WHERE NOT EXISTS(SELECT 1 FROM saved S WHERE S.trabajador_id=P.trabajador_id AND S.fecha=P.fecha AND S.tramo=P.tramo)),
 evaluated AS (SELECT S.*, (S.fecha::text||' '||S.inicio||':00')::timestamp+INTERVAL '10 minutes' deadline,(S.entrada IS NOT NULL OR B.clock>(S.fecha::text||' '||S.inicio||':00')::timestamp+INTERVAL '10 minutes') evaluado,(S.entrada IS NOT NULL AND S.entrada::timestamp<=(S.fecha::text||' '||S.inicio||':00')::timestamp+INTERVAL '10 minutes') puntual,(COALESCE(S.entrada::timestamp,B.clock)>(S.fecha::text||' '||S.inicio||':00')::timestamp+INTERVAL '10 minutes') falta FROM slots S CROSS JOIN bounds B)
 `;
 return {sql,args};
}
export async function guardAttendance(db,query){
 const row=await db.prepare(query.sql+"SELECT COALESCE(SUM((last-first+1)*2),0) n FROM intervals WHERE first<=last").bind(...query.args).first();
 if(Number(row.n)>200000)throw new HttpError(413,'El intervalo de asistencia es demasiado amplio. Selecciona un trabajador o un periodo menor.');
}

