-- The investor-relations owner needs to copy a data-room link again later
-- (e.g. resend it), so keep the token encrypted with APP_SECRET alongside
-- the hash that the public lookup uses.
alter table data_room_grants add column token_enc text;

-- Note left by the person granting access, shown on the viewer page.
alter table data_room_grants add column message text;
