alter table app.addresses
  alter column arrival_contact_name drop not null,
  alter column arrival_contact_phone drop not null,
  add constraint addresses_arrival_contact_whole
    check ((arrival_contact_name is null) = (arrival_contact_phone is null));

comment on column app.addresses.arrival_contact_name is
  'Who to ask for at the door. Null together with the phone when the Address names no Arrival contact, so the driver calls the customer''s Account phone.';
comment on column app.addresses.arrival_contact_phone is
  'Any Philippine number in E.164, landlines included. Null together with the name when the Address names no Arrival contact.';

comment on function public.save_address(uuid, text, double precision, double precision, text, text, text, text, text) is
  'Adds an Address (null id) or replaces one of the caller''s own; returns its id. The first becomes the default. The Arrival contact name and phone are both given or both null. Active customers only.';
