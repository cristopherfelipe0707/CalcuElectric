CREATE TABLE IF NOT EXISTS roles (
 nombre VARCHAR(32) PRIMARY KEY
);
INSERT IGNORE INTO roles VALUES ('administrador'),('tecnico');
CREATE TABLE IF NOT EXISTS usuarios (
 login VARCHAR(80) PRIMARY KEY, rol VARCHAR(32) NOT NULL, nombre VARCHAR(160) NOT NULL,
 clave_hash VARCHAR(180) NOT NULL, activo BOOLEAN NOT NULL DEFAULT TRUE,
 FOREIGN KEY(rol) REFERENCES roles(nombre)
);
CREATE TABLE IF NOT EXISTS control_version (
 id INT PRIMARY KEY, revision BIGINT UNSIGNED NOT NULL
);
INSERT IGNORE INTO control_version VALUES (1,0);
CREATE TABLE IF NOT EXISTS preferencias (
 usuario VARCHAR(80) PRIMARY KEY, sencillo BOOLEAN, grande BOOLEAN, oscuro BOOLEAN,
 paso TINYINT, pestaña VARCHAR(40), FOREIGN KEY(usuario) REFERENCES usuarios(login)
);
CREATE TABLE IF NOT EXISTS clientes (
 id VARCHAR(80) PRIMARY KEY, propietario VARCHAR(80) NOT NULL, nombre VARCHAR(255) NOT NULL,
 rut VARCHAR(60), telefono VARCHAR(80), correo VARCHAR(255), comuna VARCHAR(160), direccion TEXT,
 FOREIGN KEY(propietario) REFERENCES usuarios(login)
);
CREATE TABLE IF NOT EXISTS categorias_servicios (nombre VARCHAR(180) PRIMARY KEY);
CREATE TABLE IF NOT EXISTS servicios (
 codigo VARCHAR(150) PRIMARY KEY, nombre VARCHAR(255) NOT NULL, categoria VARCHAR(180),
 unidad VARCHAR(80), mano_obra DECIMAL(16,2), con_materiales DECIMAL(16,2), activo BOOLEAN NOT NULL,
 FOREIGN KEY(categoria) REFERENCES categorias_servicios(nombre)
);
CREATE TABLE IF NOT EXISTS categorias_materiales (nombre VARCHAR(180) PRIMARY KEY);
CREATE TABLE IF NOT EXISTS materiales (
 codigo VARCHAR(150) PRIMARY KEY, nombre VARCHAR(255) NOT NULL, categoria VARCHAR(180), unidad VARCHAR(80),
 precio DECIMAL(16,2) NOT NULL, stock DECIMAL(16,3), seccion DECIMAL(9,3),
 FOREIGN KEY(categoria) REFERENCES categorias_materiales(nombre)
);
CREATE TABLE IF NOT EXISTS fuentes (
 id CHAR(64) PRIMARY KEY, proveedor VARCHAR(255), enlace TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS referencias_precios (
 material VARCHAR(150), fuente CHAR(64), fecha DATE, precio DECIMAL(16,2), incluye_iva BOOLEAN,
 PRIMARY KEY(material,fuente,fecha), FOREIGN KEY(material) REFERENCES materiales(codigo),
 FOREIGN KEY(fuente) REFERENCES fuentes(id)
);
CREATE TABLE IF NOT EXISTS presupuestos (
 id VARCHAR(100) PRIMARY KEY, propietario VARCHAR(80) NOT NULL, cliente VARCHAR(80), titulo TEXT,
 creado VARCHAR(35), estado VARCHAR(40), modalidad VARCHAR(30), descuento DECIMAL(16,3),
 aplicar_iva BOOLEAN, notas TEXT, vigencia INT, borrador BOOLEAN NOT NULL,
 FOREIGN KEY(cliente) REFERENCES clientes(id), FOREIGN KEY(propietario) REFERENCES usuarios(login)
);
CREATE TABLE IF NOT EXISTS detalle_presupuestos (
 presupuesto VARCHAR(100), linea VARCHAR(100), posicion INT NOT NULL, codigo VARCHAR(180),
 descripcion TEXT NOT NULL, unidad VARCHAR(80), cantidad DECIMAL(18,6) NOT NULL, precio DECIMAL(20,6) NOT NULL,
 costo DECIMAL(20,6), modalidad VARCHAR(32), material BOOLEAN, tarifa DECIMAL(16,3),
 precio_aplicado DECIMAL(16,3), circuito_base BOOLEAN, circuitos INT, tramo VARCHAR(100),
 metros DECIMAL(18,6), diametro INT, cable VARCHAR(150), conductores INT, seccion DECIMAL(10,3),
 tubo VARCHAR(255), largo DECIMAL(10,3), precio_tubo DECIMAL(16,3), detallado BOOLEAN,
 servicio_id VARCHAR(150), material_id VARCHAR(150),
 PRIMARY KEY(presupuesto,linea), UNIQUE(presupuesto,posicion),
 FOREIGN KEY(presupuesto) REFERENCES presupuestos(id) ON DELETE CASCADE,
 FOREIGN KEY(servicio_id) REFERENCES servicios(codigo), FOREIGN KEY(material_id) REFERENCES materiales(codigo)
);
CREATE TABLE IF NOT EXISTS insumos_punto (
 presupuesto VARCHAR(100), linea VARCHAR(100), material VARCHAR(150), posicion INT,
 descripcion TEXT, unidad VARCHAR(80), cantidad DECIMAL(18,6), precio DECIMAL(16,3),
 PRIMARY KEY(presupuesto,linea,material),
 FOREIGN KEY(presupuesto,linea) REFERENCES detalle_presupuestos(presupuesto,linea) ON DELETE CASCADE,
 FOREIGN KEY(material) REFERENCES materiales(codigo)
);
CREATE TABLE IF NOT EXISTS conceptos_incluidos (
 presupuesto VARCHAR(100), linea VARCHAR(100), concepto VARCHAR(120),
 PRIMARY KEY(presupuesto,linea,concepto),
 FOREIGN KEY(presupuesto,linea) REFERENCES detalle_presupuestos(presupuesto,linea) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS trabajos (
 id VARCHAR(80) PRIMARY KEY, propietario VARCHAR(80) NOT NULL, presupuesto VARCHAR(100) UNIQUE,
 cliente_directo VARCHAR(80), nombre TEXT NOT NULL, categoria VARCHAR(180), estado VARCHAR(40),
 responsable VARCHAR(180), fecha DATE, FOREIGN KEY(id) REFERENCES commercial_job(job_id),
 FOREIGN KEY(propietario) REFERENCES usuarios(login), FOREIGN KEY(presupuesto) REFERENCES presupuestos(id),
 FOREIGN KEY(cliente_directo) REFERENCES clientes(id)
);
CREATE TABLE IF NOT EXISTS cobros (
 trabajo VARCHAR(80) PRIMARY KEY, recibido DECIMAL(16,2) NOT NULL, FOREIGN KEY(trabajo) REFERENCES trabajos(id)
);
CREATE TABLE IF NOT EXISTS categorias_gastos (nombre VARCHAR(180) PRIMARY KEY);
CREATE TABLE IF NOT EXISTS gastos (
 id VARCHAR(100) PRIMARY KEY, propietario VARCHAR(80) NOT NULL, trabajo VARCHAR(80), descripcion TEXT, fecha DATE,
 categoria VARCHAR(180), monto DECIMAL(16,2), FOREIGN KEY(categoria) REFERENCES categorias_gastos(nombre),
 FOREIGN KEY(trabajo) REFERENCES trabajos(id), FOREIGN KEY(propietario) REFERENCES usuarios(login)
);
CREATE TABLE IF NOT EXISTS horas_trabajadas (
 id VARCHAR(100) PRIMARY KEY, trabajo VARCHAR(80) NOT NULL, fecha DATE, horas DECIMAL(12,3),
 tarifa DECIMAL(14,2), FOREIGN KEY(trabajo) REFERENCES trabajos(id)
);
CREATE TABLE IF NOT EXISTS reglas (
 codigo VARCHAR(80) PRIMARY KEY, etiqueta VARCHAR(255), coincidencia TEXT, habilitada BOOLEAN, posicion INT
);
