begin;
create table socios(id integer generated always as identity primary key, nombre text not null, especialidad text not null, contacto text, creado timestamptz not null default now());
create table encargos(id integer generated always as identity primary key, titulo text not null, especialidad text not null, entregable text not null,
 precio numeric(10,2) not null check(precio>0), plazo_max integer check(plazo_max between 1 and 90),
 estado text not null default 'abierto' check(estado in('abierto','en_curso','entregado','aprobado')),
 socio_id integer references socios, monto numeric(10,2), vence date, archivo_key text, archivo_nombre text, creado timestamptz not null default now());
create table encargo_ofertas(id integer generated always as identity primary key, encargo_id integer not null references encargos, socio_id integer not null references socios,
 autor text not null check(autor in('empresa','socio')), monto numeric(10,2) not null check(monto>0), dias integer not null check(dias between 1 and 90), creado timestamptz not null default now());
create table socio_pagos(encargo_id integer primary key references encargos, socio_id integer not null references socios, monto numeric(10,2) not null, fecha timestamptz not null default now());
-- Sin políticas: la API pública de Supabase (anon) no puede leer ni escribir.
alter table socios enable row level security;
alter table encargos enable row level security;
alter table encargo_ofertas enable row level security;
alter table socio_pagos enable row level security;
commit;
