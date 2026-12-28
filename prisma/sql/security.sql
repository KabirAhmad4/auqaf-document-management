-- =====================================================================
-- Auqaf Rawalpindi DMS – database-level security
-- Applied by `npm run db:security` (scripts/apply-security.ts) as the
-- database OWNER after `prisma db push`. Idempotent: safe to re-run.
-- :APP_ROLE is replaced with DATABASE_APP_ROLE by the script.
--
-- The application connects as :APP_ROLE (not owner, no BYPASSRLS).
-- Every request runs inside a transaction that first executes
--   SELECT set_config('app.user_id', <uuid>, true),
--          set_config('app.role', <SUPER_ADMIN|DIRECTOR|UPLOADER|SYSTEM>, true);
-- With no context set, the app role sees NOTHING in protected tables.
-- 'SYSTEM' is used only for login / session validation / password reset.
-- =====================================================================

CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_role() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('app.role', true), ''), 'NONE')
$$;

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO :APP_ROLE;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM :APP_ROLE;

GRANT SELECT, INSERT, UPDATE ON
  roles, users, sessions, password_reset_tokens, document_categories,
  documents, document_versions, approval_records, signing_records,
  upload_history, system_settings, counters, integration_secrets, password_requests
TO :APP_ROLE;
GRANT SELECT, INSERT, UPDATE, DELETE ON upload_stages, upload_chunks TO :APP_ROLE;
GRANT DELETE ON integration_secrets TO :APP_ROLE;
GRANT SELECT, INSERT, DELETE ON login_attempts TO :APP_ROLE;  -- pruning old rate-limit rows only

-- Audit tables: INSERT + SELECT only. No UPDATE, no DELETE, no TRUNCATE.
GRANT SELECT, INSERT ON document_audit_logs, admin_audit_logs TO :APP_ROLE;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :APP_ROLE;

-- No table in this application is ever hard-deleted by the app role.
REVOKE DELETE, TRUNCATE ON
  users, documents, document_versions, approval_records, signing_records,
  upload_history, document_audit_logs, admin_audit_logs
FROM :APP_ROLE;

-- ---------------------------------------------------------------------
-- Audit immutability trigger (blocks even the table owner by accident)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION forbid_audit_modification() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit records are immutable (% on %)', TG_OP, TG_TABLE_NAME;
END $$;

DROP TRIGGER IF EXISTS trg_doc_audit_immutable ON document_audit_logs;
CREATE TRIGGER trg_doc_audit_immutable BEFORE UPDATE OR DELETE ON document_audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_modification();
DROP TRIGGER IF EXISTS trg_doc_audit_truncate ON document_audit_logs;
CREATE TRIGGER trg_doc_audit_truncate BEFORE TRUNCATE ON document_audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_audit_modification();

DROP TRIGGER IF EXISTS trg_admin_audit_immutable ON admin_audit_logs;
CREATE TRIGGER trg_admin_audit_immutable BEFORE UPDATE OR DELETE ON admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_modification();
DROP TRIGGER IF EXISTS trg_admin_audit_truncate ON admin_audit_logs;
CREATE TRIGGER trg_admin_audit_truncate BEFORE TRUNCATE ON admin_audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_audit_modification();

-- Signing and version records are also append-only (except signing revocation fields)
CREATE OR REPLACE FUNCTION forbid_version_modification() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Document versions are immutable';
END $$;
DROP TRIGGER IF EXISTS trg_version_immutable ON document_versions;
CREATE TRIGGER trg_version_immutable BEFORE UPDATE OR DELETE ON document_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_version_modification();

CREATE OR REPLACE FUNCTION restrict_signing_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Signing records cannot be deleted'; END IF;
  IF NEW.event_id <> OLD.event_id OR NEW.document_id <> OLD.document_id
     OR NEW.version_id <> OLD.version_id OR NEW.signer_id <> OLD.signer_id
     OR NEW.signed_at <> OLD.signed_at OR NEW.signer_name <> OLD.signer_name THEN
    RAISE EXCEPTION 'Only revocation fields of a signing record may change';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_signing_restrict ON signing_records;
CREATE TRIGGER trg_signing_restrict BEFORE UPDATE OR DELETE ON signing_records
  FOR EACH ROW EXECUTE FUNCTION restrict_signing_update();

-- Role/designation consistency
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_designation_chk;
ALTER TABLE users ADD CONSTRAINT users_role_designation_chk CHECK (
  (role_code = 'SUPER_ADMIN' AND designation_type = 'ZONAL_ADMINISTRATOR') OR
  (role_code = 'DIRECTOR' AND designation_type IN ('SECRETARY','DIRECTOR_ADMINISTRATION','DIRECTOR_STATE_AUQAF')) OR
  (role_code = 'UPLOADER' AND designation_type IN ('MANAGER','STAFF'))
);

-- A signed document must point at a signed version
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_signed_version_chk;
ALTER TABLE documents ADD CONSTRAINT documents_signed_version_chk CHECK (
  status <> 'SIGNED' OR signed_version_id IS NOT NULL
);

-- ---------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users','documents','document_versions','approval_records','signing_records',
    'upload_history','document_audit_logs','admin_audit_logs','system_settings',
    'document_categories','sessions','password_reset_tokens',
    'integration_secrets','password_requests','upload_stages','upload_chunks'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

-- Drop existing policies so re-runs are clean
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP POLICY %I ON %I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- ---------- documents ----------
CREATE POLICY documents_admin ON documents FOR ALL
  USING (app_role() = 'SUPER_ADMIN') WITH CHECK (app_role() = 'SUPER_ADMIN');

CREATE POLICY documents_director_select ON documents FOR SELECT
  USING (app_role() = 'DIRECTOR' AND status = 'SIGNED' AND deleted_at IS NULL
         AND director_visible AND signed_version_id IS NOT NULL);

CREATE POLICY documents_uploader_select ON documents FOR SELECT
  USING (app_role() = 'UPLOADER' AND uploader_id = app_user_id());
CREATE POLICY documents_uploader_insert ON documents FOR INSERT
  WITH CHECK (app_role() = 'UPLOADER' AND uploader_id = app_user_id()
              AND status = 'PENDING_REVIEW' AND deleted_at IS NULL AND signed_version_id IS NULL);
-- Uploaders have NO update policy: submitted documents cannot be edited by them.

-- ---------- document_versions (holds storage keys) ----------
CREATE POLICY versions_admin ON document_versions FOR ALL
  USING (app_role() = 'SUPER_ADMIN') WITH CHECK (app_role() = 'SUPER_ADMIN');

-- Directors: only the exact version that was signed, of a visible signed document
CREATE POLICY versions_director_select ON document_versions FOR SELECT
  USING (app_role() = 'DIRECTOR' AND EXISTS (
    SELECT 1 FROM documents d
    WHERE d.id = document_versions.document_id
      AND d.signed_version_id = document_versions.id));

-- Uploaders: INSERT ONLY. There is deliberately no SELECT policy, so the
-- uploader role can never read a storage key, even through a buggy query.
CREATE POLICY versions_uploader_insert ON document_versions FOR INSERT
  WITH CHECK (app_role() = 'UPLOADER' AND uploaded_by = app_user_id()
              AND EXISTS (SELECT 1 FROM documents d WHERE d.id = document_id
                          AND d.uploader_id = app_user_id()));

-- ---------- approval_records ----------
CREATE POLICY approvals_admin ON approval_records FOR ALL
  USING (app_role() = 'SUPER_ADMIN') WITH CHECK (app_role() = 'SUPER_ADMIN');
CREATE POLICY approvals_director_select ON approval_records FOR SELECT
  USING (app_role() = 'DIRECTOR' AND action = 'APPROVED'
         AND EXISTS (SELECT 1 FROM documents d WHERE d.id = approval_records.document_id));

-- ---------- signing_records ----------
CREATE POLICY signings_admin ON signing_records FOR ALL
  USING (app_role() = 'SUPER_ADMIN') WITH CHECK (app_role() = 'SUPER_ADMIN');
CREATE POLICY signings_director_select ON signing_records FOR SELECT
  USING (app_role() = 'DIRECTOR' AND revoked_at IS NULL
         AND EXISTS (SELECT 1 FROM documents d WHERE d.id = signing_records.document_id
                     AND d.signed_version_id = signing_records.version_id));

-- ---------- upload_history ----------
CREATE POLICY history_admin ON upload_history FOR ALL
  USING (app_role() = 'SUPER_ADMIN') WITH CHECK (app_role() = 'SUPER_ADMIN');
CREATE POLICY history_uploader_select ON upload_history FOR SELECT
  USING (app_role() = 'UPLOADER' AND user_id = app_user_id());
CREATE POLICY history_uploader_insert ON upload_history FOR INSERT
  WITH CHECK (app_role() = 'UPLOADER' AND user_id = app_user_id());
-- Directors: no policy => no access to staff upload history.

-- ---------- audit logs ----------
CREATE POLICY doc_audit_insert ON document_audit_logs FOR INSERT
  WITH CHECK (app_role() IN ('SUPER_ADMIN','DIRECTOR','UPLOADER','SYSTEM'));
CREATE POLICY doc_audit_admin_select ON document_audit_logs FOR SELECT
  USING (app_role() = 'SUPER_ADMIN');
CREATE POLICY admin_audit_insert ON admin_audit_logs FOR INSERT
  WITH CHECK (app_role() IN ('SUPER_ADMIN','DIRECTOR','UPLOADER','SYSTEM'));
CREATE POLICY admin_audit_admin_select ON admin_audit_logs FOR SELECT
  USING (app_role() = 'SUPER_ADMIN');

-- ---------- users ----------
CREATE POLICY users_admin ON users FOR ALL
  USING (app_role() IN ('SUPER_ADMIN','SYSTEM')) WITH CHECK (app_role() IN ('SUPER_ADMIN','SYSTEM'));
CREATE POLICY users_self_select ON users FOR SELECT
  USING (id = app_user_id());
-- Directors may see the names of uploaders of documents they can see (RLS on documents applies inside).
CREATE POLICY users_director_uploader_names ON users FOR SELECT
  USING (app_role() = 'DIRECTOR' AND EXISTS (SELECT 1 FROM documents d WHERE d.uploader_id = users.id));

-- ---------- sessions / reset tokens (auth internals) ----------
CREATE POLICY sessions_system ON sessions FOR ALL
  USING (app_role() IN ('SYSTEM','SUPER_ADMIN')) WITH CHECK (app_role() IN ('SYSTEM','SUPER_ADMIN'));
CREATE POLICY sessions_own ON sessions FOR ALL
  USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id());
CREATE POLICY reset_tokens_system ON password_reset_tokens FOR ALL
  USING (app_role() IN ('SYSTEM','SUPER_ADMIN')) WITH CHECK (app_role() IN ('SYSTEM','SUPER_ADMIN'));

CREATE POLICY password_requests_admin ON password_requests FOR ALL
  USING (app_role() IN ('SYSTEM','SUPER_ADMIN')) WITH CHECK (app_role() IN ('SYSTEM','SUPER_ADMIN'));

-- ---------- categories & settings ----------
CREATE POLICY categories_read ON document_categories FOR SELECT
  USING (app_role() IN ('SUPER_ADMIN','DIRECTOR','UPLOADER','SYSTEM'));
CREATE POLICY categories_admin ON document_categories FOR ALL
  USING (app_role() = 'SUPER_ADMIN') WITH CHECK (app_role() = 'SUPER_ADMIN');

CREATE POLICY settings_read ON system_settings FOR SELECT
  USING (app_role() IN ('SUPER_ADMIN','DIRECTOR','UPLOADER','SYSTEM'));
CREATE POLICY settings_admin ON system_settings FOR ALL
  USING (app_role() = 'SUPER_ADMIN') WITH CHECK (app_role() = 'SUPER_ADMIN');

-- ---------- integration secrets: SYSTEM context only (never readable by any user role) ----------
CREATE POLICY secrets_system ON integration_secrets FOR ALL
  USING (app_role() = 'SYSTEM') WITH CHECK (app_role() = 'SYSTEM');

-- ---------- chunked upload staging: each user sees only their own ----------
CREATE POLICY stages_own ON upload_stages FOR ALL
  USING (user_id = app_user_id() OR app_role() = 'SYSTEM')
  WITH CHECK (user_id = app_user_id() OR app_role() = 'SYSTEM');
CREATE POLICY chunks_own ON upload_chunks FOR ALL
  USING (app_role() = 'SYSTEM' OR EXISTS (SELECT 1 FROM upload_stages s WHERE s.id = stage_id AND s.user_id = app_user_id()))
  WITH CHECK (app_role() = 'SYSTEM' OR EXISTS (SELECT 1 FROM upload_stages s WHERE s.id = stage_id AND s.user_id = app_user_id()));
