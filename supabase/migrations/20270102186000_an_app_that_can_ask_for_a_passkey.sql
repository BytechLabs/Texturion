-- Passkeys are offered from this release on (D306). A phone app older than these can't ask for
-- one, and would leave its owner outside. Both are in people's hands since 1 January 2027.
--
-- An older iPhone one came from TestFlight, so that is where its update is.
update public.app_release_policy p
   set minimum_version = v.version,
       recommended_version = v.version,
       message = 'This version can''t ask for a passkey. Cette version ne peut pas demander une clé d''accès.',
       update_url = v.url,
       updated_at = now()
  from (values
    ('ios', '0.38.0', 'itms-beta://'),
    ('android', '0.37.0', 'https://play.google.com/store/apps/details?id=com.loonext.android')
  ) v(platform, version, url)
 where p.platform = v.platform
   and p.minimum_version is null;

-- Recovery codes end with the last second step. Somebody who adds a second kind keeps the codes
-- they saved, so the ones that are left have to be from this time it was on.
do $migration$
declare
  v_def text := pg_get_functiondef('sign_in.drop_factor'::regproc);
  v_line constant text := '    delete from auth.mfa_factors where user_id = p_user and status = ''unverified'';';
begin
  if position(v_line in v_def) = 0 then
    raise exception 'sign_in.drop_factor no longer clears what goes with the last second step';
  end if;
  execute replace(v_def, v_line, v_line || E'\n    delete from public.mfa_recovery_codes where user_id = p_user;');
end
$migration$;

delete from public.mfa_recovery_codes c
 where not exists (
   select 1 from auth.mfa_factors f where f.user_id = c.user_id and f.status = 'verified'
 );
