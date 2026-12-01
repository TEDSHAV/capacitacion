ALTER TABLE firmas
  ADD COLUMN IF NOT EXISTS es_representante_sha boolean NOT NULL DEFAULT false;

-- Set Francis Martinez as the initial Capacitación Representante SHA
UPDATE firmas
SET es_representante_sha = true
WHERE id = (
  SELECT id
  FROM firmas
  WHERE tipo = 'representante_sha'
    AND is_active = true
    AND lower(nombre) LIKE '%francis martinez%'
  ORDER BY id
  LIMIT 1
);
