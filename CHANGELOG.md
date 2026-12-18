# Changelog

## Sin publicar · 2026-12-18

- Repositorio publicado en GitHub (rama main, etiqueta v0.1.0-beta) y README completo.
- Soporte de MySQL remoto (Filess.io): variable DB_SSL, server/migrar-remoto.mjs y npm run db:migrate.
- Lanzador Windows (`Ejecutar ObraControl Pro.bat` / `server/local.mjs`) actualizado para usar MySQL remoto cuando `DB_HOST` está configurado en `.env`.
- Soporte de punto (`.`) en nombres de usuario al crear o editar cuentas desde `server/index.js`.
- Nuevo script `npm run db:export` (`server/exportar-bd.mjs`) para exportar la estructura y datos de MySQL a `.local/CalcuElectric_BD.xlsx`.
- Comentarios de bloque en español en los módulos de `server/` y `frontend/src/` para identificar cada sección.
- Nueva prueba de humo qa/remoto.mjs. Resultados y errores en [la bitácora](docs/bitacora-funcionamiento-incidencias.md).

- La carpeta docs/ deja de versionarse (se conserva solo en local y queda en .gitignore).

## 0.1.0 — Primera maqueta

- Interfaz original responsive con React/Vite y tema Industrial Tech.
- Panel, cotizador general, tableros, empalmes, tarifario, materiales, clientes, trabajos, gastos, rentabilidad, historial e impresión.
- Persistencia temporal local y datos de demostración claramente identificados.
- Motor comercial separado y pruebas unitarias iniciales.

## Corrección posterior — Cotizador

- El control “+” del catálogo ahora es un botón explícito y accesible.
- Las partidas del catálogo, tableros y empalmes se agregan sobre el estado más reciente.
- Se añadió un identificador alternativo para entornos sin `crypto.randomUUID()`.
- Se creó `docs/bitacora-funcionamiento-incidencias.md` para documentar operación, pruebas y errores.

## 0.1.0 — Cotización y trabajos

- Incorporados materiales eléctricos con precios netos de referencia, origen y fecha.
- Agregado control editable de cantidades en partidas, pregunta inicial de modalidad con/sin materiales y ajuste de cantidades por recorrido.
- La canalización por metro calcula el importe por longitud; los conductores por metro del mismo calibre se ajustan según recorrido × conductores declarados.
- Al aprobar una cotización, se genera un trabajo relacionado para asignar fecha, responsable y estado.
- Bitácora de incidencias ampliada con pruebas visuales y límites de las estimaciones.
