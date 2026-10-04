-- Website editors work on the public site only. Like staff, they should see
-- just the tasks assigned to them, enforced here rather than only in the app.
drop policy scope on tasks;
create policy scope on tasks
  using (app_can_access_company(company_id) and (app_role() not in ('staff', 'web_editor') or owner_id = app_user_id()))
  with check (app_can_access_company(company_id));
