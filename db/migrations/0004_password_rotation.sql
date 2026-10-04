-- Accounts created or reset by an administrator get a one-time password and
-- must choose their own before they can use the platform.
alter table users add column must_change_password boolean not null default false;
