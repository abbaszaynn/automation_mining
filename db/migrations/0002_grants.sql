-- Privileges for the application role. Deliberately narrow:
--   * no DDL, no ownership, no BYPASSRLS
--   * audit_log is append-only through audit_append()
--   * notifications for OTHER users go through enqueue_notification(), which
--     runs as owner, so the per-user RLS policy can stay strict

create or replace function enqueue_notification(
  p_user_id uuid, p_channel text, p_kind text, p_title text, p_body text,
  p_link text, p_dedupe_key text
) returns void
language sql security definer set search_path = public as $$
  insert into notifications (user_id, channel, kind, title, body, link, dedupe_key)
  values (p_user_id, p_channel, p_kind, p_title, p_body, p_link, p_dedupe_key)
  on conflict (channel, dedupe_key) do nothing
$$;

grant usage on schema public to {{APP_ROLE}};

grant select, insert, update, delete on
  companies, departments, users, user_companies, sessions, login_attempts, authorities,
  documents, document_versions, leases, correspondence, tasks, task_events, reminder_log,
  leads, lead_activities, data_room_grants, approvals, cms_entries, cms_revisions,
  notifications, jobs, settings, api_keys
to {{APP_ROLE}};

grant select on audit_log to {{APP_ROLE}};
revoke insert, update, delete, truncate on audit_log from {{APP_ROLE}};

grant usage, select on all sequences in schema public to {{APP_ROLE}};

grant execute on function
  tags_text(text[]), app_role(), app_user_id(), app_is_system(), app_is_exec(), app_can_access_company(uuid),
  audit_append(uuid, text, text, text, text, uuid, text, jsonb), audit_verify(),
  enqueue_notification(uuid, text, text, text, text, text, text)
to {{APP_ROLE}};
