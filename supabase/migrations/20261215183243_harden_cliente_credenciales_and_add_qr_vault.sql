-- Harden Client Portal credentials & visibility RLS, add AES-256-GCM password vault column,
-- and add isolated permanent qr_token slugs for printable client portal QR codes.

BEGIN;

-- 1. Schema extensions on public.cliente_credenciales
ALTER TABLE public.cliente_credenciales
  ADD COLUMN IF NOT EXISTS password_encrypted text,
  ADD COLUMN IF NOT EXISTS qr_token text;

-- Backfill unique 12-char URL-safe alphanumeric tokens (72 bits of entropy) for existing rows
UPDATE public.cliente_credenciales
SET qr_token = translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=', 'xyz')
WHERE qr_token IS NULL;

ALTER TABLE public.cliente_credenciales
  ALTER COLUMN qr_token SET DEFAULT translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=', 'xyz'),
  ALTER COLUMN qr_token SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cliente_credenciales_qr_token
  ON public.cliente_credenciales (qr_token);

CREATE INDEX IF NOT EXISTS idx_cliente_credenciales_empresa_id
  ON public.cliente_credenciales (empresa_id);

-- 2. Lock down public.cliente_credenciales RLS & privileges
ALTER TABLE public.cliente_credenciales ENABLE ROW LEVEL SECURITY;

-- Remove dangerous anonymous SELECT policy and overly broad authenticated policy
DROP POLICY IF EXISTS "Public read for login" ON public.cliente_credenciales;
DROP POLICY IF EXISTS "Admin full access cliente_credenciales" ON public.cliente_credenciales;
DROP POLICY IF EXISTS "prisma_staff_select_cliente_credenciales" ON public.cliente_credenciales;
DROP POLICY IF EXISTS "prisma_staff_insert_cliente_credenciales" ON public.cliente_credenciales;
DROP POLICY IF EXISTS "prisma_staff_update_cliente_credenciales" ON public.cliente_credenciales;
DROP POLICY IF EXISTS "prisma_staff_delete_cliente_credenciales" ON public.cliente_credenciales;

-- Revoke all direct table privileges from anonymous callers, and revoke direct PostgREST
-- column reads of password_hash and password_encrypted even from authenticated browser tokens
-- (server actions access them exclusively via service_role on the server).
REVOKE ALL ON TABLE public.cliente_credenciales FROM anon;
REVOKE SELECT (password_hash, password_encrypted) ON TABLE public.cliente_credenciales FROM authenticated;

CREATE POLICY "prisma_staff_select_cliente_credenciales"
  ON public.cliente_credenciales
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

CREATE POLICY "prisma_staff_insert_cliente_credenciales"
  ON public.cliente_credenciales
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

CREATE POLICY "prisma_staff_update_cliente_credenciales"
  ON public.cliente_credenciales
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

CREATE POLICY "prisma_staff_delete_cliente_credenciales"
  ON public.cliente_credenciales
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

-- 3. Enable RLS and lock down public.osi_visibilidad_cliente
ALTER TABLE public.osi_visibilidad_cliente ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.osi_visibilidad_cliente FROM anon;

DROP POLICY IF EXISTS "prisma_staff_select_osi_visibilidad_cliente" ON public.osi_visibilidad_cliente;
DROP POLICY IF EXISTS "prisma_staff_insert_osi_visibilidad_cliente" ON public.osi_visibilidad_cliente;
DROP POLICY IF EXISTS "prisma_staff_update_osi_visibilidad_cliente" ON public.osi_visibilidad_cliente;
DROP POLICY IF EXISTS "prisma_staff_delete_osi_visibilidad_cliente" ON public.osi_visibilidad_cliente;

CREATE POLICY "prisma_staff_select_osi_visibilidad_cliente"
  ON public.osi_visibilidad_cliente
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

CREATE POLICY "prisma_staff_insert_osi_visibilidad_cliente"
  ON public.osi_visibilidad_cliente
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

CREATE POLICY "prisma_staff_update_osi_visibilidad_cliente"
  ON public.osi_visibilidad_cliente
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

CREATE POLICY "prisma_staff_delete_osi_visibilidad_cliente"
  ON public.osi_visibilidad_cliente
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

-- 4. Modernize public.empresa_logos write policies (replace deprecated auth.role())
ALTER TABLE public.empresa_logos ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.empresa_logos FROM anon;

DROP POLICY IF EXISTS "Admins can manage logos" ON public.empresa_logos;
DROP POLICY IF EXISTS "prisma_staff_insert_empresa_logos" ON public.empresa_logos;
DROP POLICY IF EXISTS "prisma_staff_update_empresa_logos" ON public.empresa_logos;
DROP POLICY IF EXISTS "prisma_staff_delete_empresa_logos" ON public.empresa_logos;

CREATE POLICY "prisma_staff_insert_empresa_logos"
  ON public.empresa_logos
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

CREATE POLICY "prisma_staff_update_empresa_logos"
  ON public.empresa_logos
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

CREATE POLICY "prisma_staff_delete_empresa_logos"
  ON public.empresa_logos
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.usuarios u
      WHERE u.id_auth = (SELECT auth.uid())
    )
  );

COMMIT;
