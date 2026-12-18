CREATE TABLE IF NOT EXISTS propuestas (
 presupuesto VARCHAR(100) PRIMARY KEY,
 FOREIGN KEY (presupuesto) REFERENCES presupuestos(id)
);
CREATE TABLE IF NOT EXISTS versiones_propuesta (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 propuesta VARCHAR(100) NOT NULL,
 numero INT UNSIGNED NOT NULL,
 origen VARCHAR(100) NOT NULL,
 empresa VARCHAR(180) NOT NULL,
 contacto_empresa VARCHAR(255) NOT NULL,
 cliente VARCHAR(255) NOT NULL,
 titulo TEXT,
 condiciones TEXT,
 plazo VARCHAR(180),
 subtotal DECIMAL(18,0) NOT NULL,
 descuento DECIMAL(18,0) NOT NULL,
 iva DECIMAL(18,0) NOT NULL,
 total DECIMAL(18,0) NOT NULL,
 vence DATETIME(3) NOT NULL,
 emitida DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 modalidad ENUM('individual','unanime','minimo','secuencial') NOT NULL,
 minimo INT UNSIGNED,
 estado VARCHAR(32) NOT NULL DEFAULT 'pendiente',
 UNIQUE (propuesta,numero),
 FOREIGN KEY (propuesta) REFERENCES propuestas(presupuesto),
 FOREIGN KEY (origen) REFERENCES presupuestos(id)
);
CREATE TABLE IF NOT EXISTS partidas_version (
 version_id BIGINT UNSIGNED NOT NULL,
 posicion INT UNSIGNED NOT NULL,
 descripcion TEXT NOT NULL,
 unidad VARCHAR(80),
 cantidad DECIMAL(18,6) NOT NULL,
 precio DECIMAL(20,6) NOT NULL,
 PRIMARY KEY (version_id,posicion),
 FOREIGN KEY (version_id) REFERENCES versiones_propuesta(id)
);
CREATE TABLE IF NOT EXISTS responsables_propuesta (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 version_id BIGINT UNSIGNED NOT NULL,
 posicion INT UNSIGNED NOT NULL,
 nombre VARCHAR(180) NOT NULL,
 email VARCHAR(254),
 telefono VARCHAR(16),
 chat VARCHAR(25),
 consentimiento BOOLEAN NOT NULL,
 token_hash CHAR(64) NOT NULL UNIQUE,
 revocado BOOLEAN NOT NULL DEFAULT FALSE,
 UNIQUE (version_id,posicion),
 FOREIGN KEY (version_id) REFERENCES versiones_propuesta(id)
);
CREATE TABLE IF NOT EXISTS decisiones_propuesta (
 responsable BIGINT UNSIGNED PRIMARY KEY,
 operacion CHAR(36) NOT NULL UNIQUE,
 decision ENUM('aceptar','rechazar','cambios') NOT NULL,
 observaciones VARCHAR(1500) NOT NULL,
 fecha DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 verificacion VARCHAR(32) NOT NULL DEFAULT 'enlace individual',
 FOREIGN KEY (responsable) REFERENCES responsables_propuesta(id)
);
CREATE TABLE IF NOT EXISTS envios_propuesta (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 responsable BIGINT UNSIGNED NOT NULL,
 canal VARCHAR(30) NOT NULL,
 estado VARCHAR(32) NOT NULL,
 referencia VARCHAR(255),
 fecha DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY (responsable) REFERENCES responsables_propuesta(id)
);
CREATE TABLE IF NOT EXISTS eventos_propuesta (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 version_id BIGINT UNSIGNED NOT NULL,
 responsable BIGINT UNSIGNED,
 actor VARCHAR(80),
 tipo VARCHAR(40) NOT NULL,
 fecha DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 leido BOOLEAN NOT NULL DEFAULT FALSE,
 FOREIGN KEY (version_id) REFERENCES versiones_propuesta(id),
 FOREIGN KEY (responsable) REFERENCES responsables_propuesta(id),
 FOREIGN KEY (actor) REFERENCES usuarios(login)
);
CREATE TABLE IF NOT EXISTS ordenes_propuesta (
 version_id BIGINT UNSIGNED PRIMARY KEY,
 trabajo VARCHAR(80) NOT NULL UNIQUE,
 fecha DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY (version_id) REFERENCES versiones_propuesta(id),
 FOREIGN KEY (trabajo) REFERENCES trabajos(id)
);
CREATE TABLE IF NOT EXISTS recordatorios_propuesta (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 responsable BIGINT UNSIGNED NOT NULL,
 regla VARCHAR(32) NOT NULL,
 ejecutar DATETIME(3) NOT NULL,
 estado VARCHAR(32) NOT NULL DEFAULT 'pendiente',
 enlace_cifrado VARBINARY(1600),
 UNIQUE (responsable,regla),
 INDEX idx_recordatorios_ejecucion (estado,ejecutar),
 FOREIGN KEY (responsable) REFERENCES responsables_propuesta(id)
);
