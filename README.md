# ObraControl Pro (CalcuElectric)

![Versión](https://img.shields.io/badge/versi%C3%B3n-0.1.0--beta-orange)
![Node](https://img.shields.io/badge/node-%E2%89%A520.19-339933)
![React](https://img.shields.io/badge/react-19-61dafb)
![Express](https://img.shields.io/badge/express-5-lightgrey)
![MySQL](https://img.shields.io/badge/mysql-3FN-4479a1)
![Estado](https://img.shields.io/badge/estado-prototipo%20en%20desarrollo-yellow)

Aplicación web para **instaladores eléctricos** que permite cotizar servicios y materiales, enviar propuestas para aprobación digital del cliente, registrar la ejecución de las obras (gastos, horas, cobros) y usar el costo real de trabajos anteriores para **recomendar cuánto cobrar** en la siguiente cotización.

> Proyecto de título de Analista Programador (Chile). Estado: **beta 0.1.0, prototipo funcional para un equipo de confianza**. No es un servicio multiusuario listo para producción (ver [Limitaciones](#limitaciones-conocidas)).

El nombre del repositorio y del paquete es `obracontrol-pro`. La interfaz y gran parte de la documentación usan el nombre **CalcuElectric**.

---

> **Nota:** la carpeta docs/ (bitácora, auditoría, manuales) se mantiene solo de forma local y no se versiona. Los enlaces a docs/ de este README apuntan a esa copia local.

## Contenido

- [Funcionalidades](#funcionalidades)
- [Stack tecnológico](#stack-tecnológico)
- [Arquitectura](#arquitectura)
- [Inicio rápido](#inicio-rápido)
- [Configuración (.env)](#configuración-env)
- [Scripts](#scripts)
- [Modelo de datos](#modelo-de-datos)
- [API](#api)
- [Reglas de cálculo](#reglas-de-cálculo)
- [Pruebas y QA](#pruebas-y-qa)
- [Seguridad](#seguridad)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Documentación](#documentación)
- [Limitaciones conocidas](#limitaciones-conocidas)
- [Hoja de ruta](#hoja-de-ruta)

## Funcionalidades

- **Panel de inicio** con indicadores derivados de los registros reales y estados vacíos honestos.
- **Cotizador** con partidas mixtas (mano de obra y materiales), descuento acotado al subtotal, IVA configurable, precios históricos congelados por propuesta e impresión/PDF para el cliente (sin costos internos).
- **Desglose por punto eléctrico**: materiales editables por punto, canalización por metro (barras de 3 m, conductores por recorrido × cantidad).
- **Paquetes** de tableros mono/trifásicos (4 a 24 circuitos) y asistente de empalmes.
- **Modo guiado y modo avanzado**, con ajustes de tamaño y tema por usuario.
- **Motor de recomendación comercial**: precio sugerido por la *mediana* de costos de obras comparables, detección de omisiones por reglas y simulación de escenarios de margen.
- **Aprobación digital**: versiones de propuesta, portal público con enlace personal, vista/aceptación/rechazo del cliente, PDF, recordatorios y trazabilidad de eventos.
- **Canales de envío**: correo (SMTP), Telegram y WhatsApp Cloud API (ensayo simulado con `--prueba`).
- **Ejecución de obras**: trabajos generados al aprobar un presupuesto, gastos, horas trabajadas, cobros y costo real por servicio.
- **Rentabilidad** a partir de ingresos confirmados y gastos registrados.
- **Cuentas y roles** (administrador comercial y técnico), gestión desde "Mi cuenta".
- **Lanzador Windows** (`.bat`) que instala dependencias, levanta un MySQL local, aplica migraciones y abre el navegador.

## Stack tecnológico

| Capa | Tecnología |
|---|---|
| Frontend | React 19, Vite, Recharts, lucide-react, CSS propio responsive |
| Pruebas frontend | Vitest |
| Backend | Node.js (ESM), Express 5 |
| Base de datos | MySQL con `mysql2` (SQL parametrizado, transacciones, claves foráneas), normalizada a 3FN |
| Documentos | PDFKit |
| Mensajería | Nodemailer (SMTP), Telegram Bot API, WhatsApp Cloud API |
| Monorepo | npm workspaces (`frontend`) |

## Arquitectura

```text
Navegador (React/Vite)
   │  fetch /api/*
   ▼
Express (server/index.js) ── sesiones, permisos, estáticos (dist)
   ├─ business.js            adaptación objetos ⇄ relaciones, transacciones
   ├─ commercial-data.js     validación de costos reales
   ├─ proposals.js           versiones, portal, PDF, decisiones
   ├─ proposal-delivery.js   correo / Telegram / WhatsApp
   ├─ proposal-reminders.js  recordatorios
   └─ public-portal.js       puerto exclusivo del portal (proxy HTTPS)
   ▼
MySQL (database/*.sql)       datos en %LOCALAPPDATA%\CalcuElectric
```

El frontend contiene el cálculo comercial en servicios puros y probables (`pricing.js`, `commercial.js`). El servidor valida permisos y persiste. Si se ejecuta Vite sin API, la interfaz usa una copia local de demostración (`localStorage`) detrás de `services/storage.js`.

## Inicio rápido

### Windows (recomendado)

1. Instala Node.js 22.12 o posterior.
2. Doble clic en `Ejecutar ObraControl Pro.bat`. Instala dependencias (`npm ci`), prepara la base de datos (usa el MySQL remoto si `DB_HOST` está configurado en `.env`, o un MySQL local en `%LOCALAPPDATA%\CalcuElectric` en caso contrario), aplica migraciones, compila la interfaz y abre el navegador.
3. Mantén abierta la consola. Pulsa Enter en ella para cerrar la app (y MySQL local, si aplica).

El inicio automático concede administración comercial al usuario local de Windows: úsalo solo en un equipo de confianza. Más detalle en el [registro de pruebas](docs/bitacora-funcionamiento-incidencias.md).

### Desarrollo con Vite

Requisitos: Node.js ≥ 20.19 y npm ≥ 7.

```bash
npm install
npm run dev      # interfaz con datos de demostración locales
```

### Servidor con MySQL propio

```bash
cp .env.example .env     # completa credenciales
npm run build
npm start                # node --env-file-if-exists=.env server/index.js
```

## Configuración (.env)

Copia [.env.example](.env.example). **Nunca subas `.env`** (está en `.gitignore`).

| Variable | Descripción |
|---|---|
| `VITE_COMMERCIAL_API` | `true` para compilar el frontend contra la API |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión MySQL |
| `COMMERCIAL_ADMIN_PASSWORD`, `COMMERCIAL_TECH_PASSWORD` | Claves de los perfiles |
| `PORT` | Puerto del servidor (4173 por defecto) |
| `PROPOSAL_COMPANY`, `PROPOSAL_CONTACT`, `PROPOSAL_PUBLIC_URL` | Datos y URL pública de las propuestas |
| `PROPOSAL_PORTAL_PORT` | Puerto local exclusivo del portal (para Caddy/HTTPS) |
| `PROPOSAL_SMTP_*` | Envío por correo |
| `PROPOSAL_TELEGRAM_TOKEN` | Bot de Telegram |
| `PROPOSAL_WA_*` | WhatsApp Cloud API |
| `PROPOSAL_REMINDER_KEY` | Clave de recordatorios |

## Scripts

| Comando | Acción |
|---|---|
| `npm run dev` | Vite en modo desarrollo |
| `npm run build` | Compila el frontend a `dist/` |
| `npm run preview` | Sirve la compilación |
| `npm start` | Inicia el servidor Express |
| `npm run db:migrate` | Aplica las migraciones SQL a la base configurada en `.env` |
| `npm run db:export` | Exporta estructura y datos a `.local/CalcuElectric_BD.xlsx` |
| `npm run test --workspace frontend` | Pruebas unitarias (Vitest) |

Scripts de verificación en `server/` y `qa/` (se ejecutan con `node`): `verificar-migracion.mjs`, `comprobar-respaldo.mjs`, `qa/aprobacion.mjs`, `qa/aprobacion-navegador.mjs`, `qa/portal-https.mjs`, `qa/rendimiento.mjs`.

## Modelo de datos

Migraciones en [`database/`](database):

1. `001_commercial.sql`: trabajos y costos reales por servicio.
2. `002_negocio.sql`: roles, usuarios, preferencias, clientes, catálogo (servicios, materiales, categorías, fuentes y referencias de precios), presupuestos, detalle, insumos por punto, conceptos incluidos, trabajos, cobros, gastos, horas trabajadas y reglas.
3. `003_aprobacion.sql`: propuestas, versiones, partidas por versión, responsables, decisiones, envíos, eventos, órdenes y recordatorios.

Justificación de la tercera forma normal y pruebas de migración: [docs/migracion-mysql-3fn.md](docs/migracion-mysql-3fn.md).

## API

Rutas principales (Express):

| Método | Ruta | Uso |
|---|---|---|
| POST | `/api/commercial/login`, `/logout` | Sesión |
| GET | `/api/commercial/session` | Sesión actual |
| GET/POST/PATCH | `/api/commercial/accounts` | Cuentas |
| PUT | `/api/commercial/profile` | Perfil |
| GET/PUT | `/api/commercial/actuals` | Costos reales por servicio |
| GET/POST | `/api/proposals…`, `/version/:id/{pdf,seen,cancel,link/:person,order}` | Propuestas y versiones |
| GET/POST | portal público (`/propuesta`, `/pdf`, `/view`) | Revisión y decisión del cliente |
| GET/POST | webhooks de mensajería (con limitador de tasa) | Respuestas por canal |

Detalle de rutas, estados y reglas: [docs/aprobacion-digital.md](docs/aprobacion-digital.md).

## Reglas de cálculo

- Precios netos; descuento entre 0 y el subtotal; IVA configurable (19 % por defecto) sobre el neto.
- Margen objetivo sobre el precio de venta: `precio = costo / (1 − margen)`.
- Canalización: redondeo hacia arriba por barra (7 m en barras de 3 m → 3 barras); conductores independientes = metros × conductores.
- Recomendación: mediana de costos de antecedentes comparables filtrados por similitud (ver [motor](docs/motor-recomendacion-comercial.md)).
- Ejemplo comprobado: 2 puntos × ($35.000 + $800 + $1.840) = $75.280 neto → $89.583 con IVA.

## Pruebas y QA

- Pruebas unitarias del motor de precios y del motor comercial (`frontend/src/services/*.test.js`).
- Ensayos de integración y navegador en `qa/` (aprobación digital, portal HTTPS, rendimiento con 100 partidas en Chrome y Firefox).
- Evidencia y resultados: [rendimiento y compatibilidad](docs/rendimiento-compatibilidad.md), [bitácora](docs/bitacora-funcionamiento-incidencias.md) y [auditoría](docs/auditoria/10-pruebas-y-validaciones.md).

## Seguridad

- SQL parametrizado y transacciones; claves foráneas en MySQL.
- Tokens de sesión, permisos por rol, limitador de tasa en webhooks y cabeceras `no-store`/`no-referrer` en el portal.
- `.env`, datos locales (`.local/`) y credenciales fuera del repositorio.
- Alcance y brechas: [docs/auditoria/07-seguridad-y-perfiles.md](docs/auditoria/07-seguridad-y-perfiles.md).

## Estructura del repositorio

```text
.
├─ frontend/            React + Vite (App.jsx, components, services, data, estilos)
├─ server/              Express, lógica de negocio, propuestas, entrega, lanzador local
├─ database/            Migraciones SQL 001–003
├─ qa/                  Ensayos de aprobación, portal HTTPS y rendimiento
├─ docs/                Decisiones, bitácora, migración 3FN, motor, defensa
│  └─ auditoria/        Informe maestro y 16 capítulos
├─ Ejecutar ObraControl Pro.bat
├─ CHANGELOG.md
├─ .env.example
└─ package.json         npm workspaces
```

## Documentación

| Documento | Tema |
|---|---|
| [Decisiones técnicas](docs/decisiones-tecnicas.md) | Cálculos, datos y seguridad |
| [Estado actual](docs/estado-actual-calcuelectric.md) | Qué funciona hoy |
| [Motor de recomendación](docs/motor-recomendacion-comercial.md) | Mediana, reglas, simulación |
| [Migración a MySQL y 3FN](docs/migracion-mysql-3fn.md) | Modelo relacional |
| [Aprobación digital](docs/aprobacion-digital.md) | Portal, canales, rutas |
| [Telegram y portal HTTPS](docs/telegram-portal-https.md) | Publicación |
| [Rendimiento y compatibilidad](docs/rendimiento-compatibilidad.md) | Pruebas |
| [Arquitectura y defensa](docs/estructura-y-defensa.md) | Mapa del código y preguntas |
| [Bitácora](docs/bitacora-funcionamiento-incidencias.md) | Incidencias y correcciones |
| [Informe maestro](docs/auditoria/INFORME-MAESTRO-CALCUELECTRIC.md) | Auditoría completa |
| [Manual de usuario](docs/auditoria/15-manual-de-usuario.md) / [técnico](docs/auditoria/16-manual-tecnico.md) | Manuales |
| [CHANGELOG](CHANGELOG.md) | Historial de cambios |

## Limitaciones conocidas

- El inicio automático abre una sesión administrativa local: apto para demostración, no para un servicio compartido.
- Tarifas y precios del catálogo son valores iniciales editables, no promedios de mercado.
- La recomendación por mediana no está calibrada con datos de campo; la reducción de pérdidas en empresas reales es una hipótesis.
- El asistente de empalmes y los cálculos de canalización son ayudas comerciales; no acreditan diseño ni cumplimiento normativo (SEC).
- La impresión es una propuesta comercial, no un documento tributario electrónico.
- Faltan validación de accesibilidad con usuarios, inventario por movimientos y recuperación de respaldo probada de extremo a extremo.

## Hoja de ruta

1. Propiedad de obras por usuario y separación por organización.
2. Respaldo automático con restauración verificada.
3. Rentabilidad integral con horas y costos por obra.
4. Extraer la fuente monetaria común de `App.jsx` y la impresión.
5. Evaluación del motor con obras reales reservadas.
6. Pruebas de accesibilidad (teclado, lector de pantalla, contraste).

Consulta [mejoras pendientes](docs/auditoria/14-mejoras-pendientes.md) y [estado de avance](docs/auditoria/13-estado-de-avance.md).
