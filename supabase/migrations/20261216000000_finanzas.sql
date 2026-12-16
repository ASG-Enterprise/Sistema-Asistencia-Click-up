-- Módulos 1-3: ventas/presupuestos/comprobantes, contabilidad (reparto, caja, agenda) y rentabilidad/incentivos.
-- empleado_id = Empleados.ID_Empleado (tablas legadas sin FK para no acoplar migraciones).
begin;

-- Tipos de servicio (áreas de negocio). Los % los decide el dueño: hasta configurarlos no se registran cobros.
create table servicios(
  id integer generated always as identity primary key,
  nombre text not null unique,
  pct_venta numeric(5,2), pct_tecnico numeric(5,2), pct_oficina numeric(5,2), pct_fondo numeric(5,2),
  margen_meta numeric(5,2) check(margen_meta between 0 and 100),
  activo boolean not null default true,
  check(pct_venta+pct_tecnico+pct_oficina+pct_fondo=100 and least(pct_venta,pct_tecnico,pct_oficina,pct_fondo)>=0)
);
insert into servicios(nombre) values('Saneamiento'),('Proyectos'),('Trámites legales');

-- Expediente: nace como presupuesto y pasa a venta. vendedor_id se toma de la sesión (trazabilidad).
create table expedientes(
  id integer generated always as identity primary key,
  servicio_id integer not null references servicios,
  titulo text not null, cliente text not null, cliente_doc text, detalle text,
  monto numeric(12,2) not null check(monto>0),
  estado text not null default 'presupuesto' check(estado in('presupuesto','rechazado','venta','cerrado','anulado')),
  vendedor_id integer not null, tecnico_id integer,
  vendido_por integer, vendido_en timestamptz,
  creado timestamptz not null default now()
);
create index on expedientes(servicio_id);
create index on expedientes(vendedor_id);
create index on expedientes(tecnico_id);

-- Comprobantes internos (numeración propia por serie). No reemplazan el CPE electrónico de SUNAT.
create table comprobantes(
  id integer generated always as identity primary key,
  expediente_id integer not null references expedientes,
  tipo text not null check(tipo in('factura','boleta','recibo_honorarios','nota_venta')),
  serie text not null, numero integer not null,
  cliente text not null, cliente_doc text, descripcion text not null,
  base numeric(12,2) not null, impuesto numeric(12,2) not null, retencion numeric(12,2) not null default 0, total numeric(12,2) not null check(total>0),
  emitido_por integer not null, emitido timestamptz not null default now(), anulado timestamptz,
  unique(serie,numero)
);
create index on comprobantes(expediente_id);

create table cobros(
  id integer generated always as identity primary key,
  expediente_id integer not null references expedientes,
  monto numeric(12,2) not null check(monto>0), fecha date not null,
  medio text not null check(medio in('efectivo','transferencia','yape_plin','tarjeta','otro')),
  comprobante_id integer references comprobantes,
  registrado_por integer not null, creado timestamptz not null default now()
);
create index on cobros(expediente_id);
create index on cobros(fecha);
create index on cobros(comprobante_id);

-- Reparto automático de cada cobro (snapshot del % vigente). empleado_id null = técnico aún no asignado / bolsa de empresa.
create table repartos(
  id integer generated always as identity primary key,
  cobro_id integer not null references cobros on delete cascade,
  concepto text not null check(concepto in('venta','tecnico','oficina','fondo')),
  empleado_id integer, pct numeric(5,2) not null, monto numeric(12,2) not null check(monto>=0),
  pagado timestamptz
);
create index on repartos(cobro_id);
create index on repartos(empleado_id);

-- Agenda financiera: compromisos de pago/cobro. Al marcar un pago se genera el egreso; los mensuales se renuevan.
create table vencimientos(
  id integer generated always as identity primary key,
  titulo text not null, tipo text not null check(tipo in('pagar','cobrar')),
  categoria text not null default 'otro' check(categoria in('planilla','alquiler','servicios','operativo','externos','merma','impuestos','otro')),
  monto numeric(12,2) not null check(monto>0), vence date not null, mensual boolean not null default false,
  hecho timestamptz, creado_por integer not null
);
create index on vencimientos(vence) where hecho is null;

create table egresos(
  id integer generated always as identity primary key,
  fecha date not null,
  categoria text not null check(categoria in('planilla','alquiler','servicios','operativo','externos','merma','impuestos','otro')),
  tipo text not null check(tipo in('fijo','variable')),
  descripcion text not null, monto numeric(12,2) not null check(monto>0),
  expediente_id integer references expedientes, servicio_id integer references servicios, vencimiento_id integer references vencimientos,
  registrado_por integer not null, creado timestamptz not null default now()
);
create index on egresos(fecha);
create index on egresos(expediente_id);
create index on egresos(servicio_id);
create index on egresos(vencimiento_id);

-- Costo de planilla por colaborador (costo hora = sueldo / horas_mes) y horas imputadas a expedientes.
create table empleado_costos(
  empleado_id integer primary key,
  sueldo numeric(12,2) not null check(sueldo>=0),
  horas_mes integer not null default 192 check(horas_mes between 1 and 400),
  actualizado timestamptz not null default now()
);
create table expediente_horas(
  id integer generated always as identity primary key,
  expediente_id integer not null references expedientes, empleado_id integer not null,
  fecha date not null, horas numeric(4,2) not null check(horas>0 and horas<=16), nota text,
  creado timestamptz not null default now()
);
create index on expediente_horas(expediente_id);
create index on expediente_horas(empleado_id, fecha);

-- Bonos, descuentos y ajustes de sueldo (ajuste_sueldo deja historial y actualiza empleado_costos).
create table ajustes(
  id integer generated always as identity primary key,
  empleado_id integer not null, periodo text not null check(periodo ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  tipo text not null check(tipo in('bono','descuento','ajuste_sueldo')),
  monto numeric(12,2) not null check(monto>0), motivo text not null,
  servicio_id integer references servicios,
  estado text not null default 'aprobado' check(estado in('aprobado','pagado','anulado')),
  creado_por integer not null, creado timestamptz not null default now()
);
create index on ajustes(empleado_id, periodo);
create index on ajustes(servicio_id);

-- Bitácora inmutable: cada operación queda bajo el código del colaborador y si estaba con turno abierto.
create table fin_operaciones(
  id bigint generated always as identity primary key,
  empleado_id integer not null, codigo text, accion text not null, ref integer,
  expediente_id integer references expedientes, monto numeric(12,2),
  en_turno boolean, creado timestamptz not null default now()
);
create index on fin_operaciones(empleado_id, creado desc);
create index on fin_operaciones(expediente_id);

-- Pagos a externos imputables a un expediente (rentabilidad).
alter table encargos add column expediente_id integer references expedientes;
create index on encargos(expediente_id);

-- Sin políticas: la API pública de Supabase (anon) no puede leer ni escribir; solo el Worker vía Hyperdrive.
alter table servicios enable row level security;
alter table expedientes enable row level security;
alter table comprobantes enable row level security;
alter table cobros enable row level security;
alter table repartos enable row level security;
alter table egresos enable row level security;
alter table vencimientos enable row level security;
alter table empleado_costos enable row level security;
alter table expediente_horas enable row level security;
alter table ajustes enable row level security;
alter table fin_operaciones enable row level security;
commit;
