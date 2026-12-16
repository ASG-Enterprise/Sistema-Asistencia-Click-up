begin;
alter table socios add column correo text unique, add column clave text, add column activo boolean not null default true;
create table socio_sesiones(token_hash text primary key, socio_id integer not null references socios, expira bigint not null);
alter table socio_sesiones enable row level security;
commit;
