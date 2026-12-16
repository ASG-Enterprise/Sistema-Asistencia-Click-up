begin;
alter table encargos add column solo_socio_id integer references socios, add column entregado_en date, add column correcciones integer not null default 0;
alter table encargos drop constraint encargos_estado_check;
alter table encargos add constraint encargos_estado_check check(estado in('abierto','en_curso','entregado','aprobado','cancelado'));
alter table encargo_ofertas add column mensaje text, add column rechazada boolean not null default false;
alter table socio_pagos add column pagado timestamptz;
commit;
