CREATE TABLE IF NOT EXISTS commercial_job (
  job_id VARCHAR(80) PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS commercial_actual (
  job_id VARCHAR(80) NOT NULL,
  line_id VARCHAR(100) NOT NULL,
  service_code VARCHAR(150) NOT NULL,
  mode ENUM('labor','materials') NOT NULL,
  unit VARCHAR(40) NOT NULL,
  closed_on DATE NOT NULL,
  quantity DECIMAL(14,3) NOT NULL CHECK (quantity > 0),
  installation ENUM('Domiciliaria','Comercial') NOT NULL,
  pipe ENUM('No aplica','PVC','EMT') NOT NULL,
  difficulty ENUM('Baja','Media','Alta') NOT NULL,
  points INT UNSIGNED NOT NULL,
  circuits INT UNSIGNED NOT NULL,
  meters DECIMAL(14,3) UNSIGNED NOT NULL,
  material_cost DECIMAL(14,2) UNSIGNED NOT NULL,
  hours DECIMAL(12,3) UNSIGNED NOT NULL,
  hourly_rate DECIMAL(14,2) UNSIGNED NOT NULL,
  transport_cost DECIMAL(14,2) UNSIGNED NOT NULL,
  other_cost DECIMAL(14,2) UNSIGNED NOT NULL,
  PRIMARY KEY (job_id,line_id),
  CONSTRAINT fk_actual_job FOREIGN KEY (job_id) REFERENCES commercial_job(job_id),
  INDEX idx_actual_comparison (service_code,mode,unit,closed_on)
);
