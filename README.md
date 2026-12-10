<div align="center">

<img src="public/icon.svg" alt="Icono de Comprar! APP" width="76">

# Comprar! APP

**PWA de lista de la compra familiar compartida en tiempo real, ordenada por pasillos y lista para funcionar sin cobertura.**

**Español** · [English](README.en.md)

[![Tests](https://github.com/4R1ST0T3L3S/comprar-app/actions/workflows/ci.yml/badge.svg)](https://github.com/4R1ST0T3L3S/comprar-app/actions/workflows/ci.yml)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-1e9e4a)](#arquitectura-y-ficheros)
[![PWA Ready](https://img.shields.io/badge/PWA-iOS%20%26%20Android-0050aa)](#instalaci%C3%B3n-en-el-m%C3%B3vil)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)

</div>

<p align="center">
  <img src="docs/media/hero-es.png" alt="Comprar! APP vista general en iPhone claro y oscuro" width="100%">
</p>

---

## Qué hace

- **Orden automático por pasillos de supermercado:** clasifica cada producto en 13 pasillos (*Frutas y verduras*, *Panadería*, *Carne*, *Pescado y marisco*, *Charcutería y quesos*, *Lácteos y huevos*, *Despensa*, *Desayuno y dulces*, *Congelados*, *Bebidas*, *Limpieza y hogar*, *Higiene y cuidado*, *Mascotas* y *Otros*), teniendo en cuenta tildes, plurales y modificadores como *congelado* o *en lata*.
- **Filtro por supermercado:** asigna *Cualquiera*, *Mercadona*, *Lidl*, *Consum* o *Día* y filtra la vista desde el botón superior; los artículos sin tienda asignada siguen visibles en cualquier filtro.
- **Sugerencias e historial inteligente:** recuerda los productos usados anteriormente (cantidad, tienda y categoría corregida a mano) ordenados por frecuencia.
- **Detección de duplicados:** si ya está en la lista pendiente (*Leche* / *leches*), pregunta si sumar la cantidad o añadir otro.
- **Tachado animado y limpieza automática:** al marcar un producto se tacha con animación, baja a *Comprado* y desaparece definitivamente a las 24 horas. Mantener pulsado abre *Editar* o *Borrar* (con botón *Deshacer*).
- **Sin cobertura real:** guarda la última lista en el móvil, encola altas/ediciones/borrados en orden FIFO y los envía cuando vuelve la conexión, con deduplicación por `id` generado en el dispositivo.
- **Tema claro y oscuro automático** según la preferencia del sistema, adaptado a teclado virtual de iPhone (`visualViewport`), pantallas pequeñas y navegación atrás en Android.

---

## Capturas de pantalla

<p align="center">
  <img src="docs/media/screens-es.png" alt="Pantallas principales de Comprar! APP" width="100%">
</p>

<details>
<summary>Ver capturas individuales</summary>

| Lista (claro) | Añadir producto | Filtro por súper | Lista (oscuro) |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/lista-claro.png" alt="Lista agrupada por secciones de supermercado en tema claro" width="210"> | <img src="docs/screenshots/anadir.png" alt="Hoja para añadir producto con sugerencias frecuentes y selector de supermercado" width="210"> | <img src="docs/screenshots/filtro.png" alt="Menú de filtro por supermercado" width="210"> | <img src="docs/screenshots/lista-oscuro.png" alt="Lista en tema oscuro" width="210"> |

</details>

---

## Arquitectura y ficheros

```mermaid
flowchart LR
    PWA["PWA Móvil<br/>(HTML/CSS/JS + Service Worker)"] -->|RPC por clave #k= + WebSocket| SB["Supabase<br/>(PostgreSQL RLS + Realtime)"]
    PWA <-->|Modo sin cobertura| LS["localStorage<br/>(Cola FIFO + Caché)"]
    VERCEL["Vercel Static + Cron"] -->|Sirve public/| PWA
    VERCEL -->|GET diario 09:00 UTC| KEEPALIVE["api/keepalive.js"] --> SB
```

- **Vercel** sirve los archivos estáticos de [`public/`](public/) por HTTPS y ejecuta la tarea diaria [`api/keepalive.js`](api/keepalive.js).
- **Supabase** guarda las listas y avisa por Realtime a cada móvil abierto en el mismo instante en que alguien añade, tacha, edita o borra un producto.
- [`public/index.html`](public/index.html), [`public/style.css`](public/style.css), [`public/app.js`](public/app.js): interfaz sin dependencias ni paso de compilación, hoja inferior con gesto de arrastre, detección de teclado y cliente WebSocket para Supabase Realtime.
- [`public/categories.js`](public/categories.js): motor de categorización automática por palabras clave y orden de pasillos.
- [`public/sw.js`](public/sw.js) y [`public/manifest.webmanifest`](public/manifest.webmanifest): Service Worker (*network-first* con timeout de 1,5 s a caché para abrir al instante en el súper) y manifiesto PWA.
- [`public/demo.js`](public/demo.js) y [`public/marco.html`](public/marco.html): modo demostración local sin servidor y marco estilo iPhone para pruebas en escritorio.
- [`supabase/schema.sql`](supabase/schema.sql): crea las tablas `items` y `products` con RLS activado sin políticas y expone únicamente cuatro funciones `security definer` (`list_get`, `item_add`, `item_edit`, `item_delete`), todas protegidas por la clave secreta de la lista (`#k=...`) y serializadas con `pg_advisory_xact_lock(hashtext(p_key))`.
- [`api/keepalive.js`](api/keepalive.js) y [`vercel.json`](vercel.json): cron diario (`0 9 * * *`) que lee una lista vacía para evitar que Supabase pause el proyecto gratuito tras 7 días sin uso.

---

## Seguridad y sincronización

- Los móviles no leen ni escriben las tablas directamente: solo llaman a las cuatro RPCs pasando la clave secreta de la lista (lo que va tras `#k=` en el enlace).
- La URL del proyecto y la clave pública (`publishable` / `anon`) van al principio de [`public/app.js`](public/app.js) y [`api/keepalive.js`](api/keepalive.js); sin la clave de una lista no dan acceso a ningún dato.
- Cada cambio emite la lista completa por Supabase Realtime en el canal público `list:<clave>`. Cada instantánea lleva su marca en microsegundos (`v`), de modo que si con mala cobertura llega una copia anterior, el móvil la ignora.
- En el panel de Supabase, Realtime debe permitir canales públicos (*Realtime → Settings → Allow public access*, activado por defecto): la app se une al canal sin iniciar sesión.

---

## Instalación en el móvil

- **Android (Chrome / Edge / Brave):** abre el enlace completo con `#k=...` y elige *Instalar aplicación* (genera WebAPK nativo).
- **iPhone (Safari):** en iPhone la app instalada no comparte almacenamiento con Safari; abre el enlace completo con `#k=...` en Safari y pulsa **Compartir → Añadir a pantalla de inicio**.
- Si una app instalada se abre sin clave de lista (datos borrados o instalada sin enlace), crea una lista vacía local y muestra aviso para no escribir en una lista que nadie más ve. Si se abre un enlace distinto al guardado, pregunta si cambiar de lista o volver a la anterior.

---

## Probar en local

```bash
npm start
```

Sirve `public/` en `http://localhost:3000`. Usa la base de datos configurada en `public/app.js`, así que conviene probar con una lista nueva (sin `#k=` crea una aleatoria) o con la lista de demostración.

**Lista de demostración:** cualquier enlace cuya clave empiece por `demo-` y tenga entre 20 y 64 caracteres (por ejemplo `http://localhost:3000/#k=demo-lista-de-la-compra-01`) funciona sin base de datos guardando todo en `localStorage`. Con `marco.html#k=demo-lista-de-la-compra-01` se muestra dentro del marco de iPhone.

---

## Despliegue y base de datos

### Despliegue en Vercel

```bash
vercel deploy --prod
```

`vercel.json` sirve `public/` tal cual sin compilación. Si modificas cualquier archivo dentro de `public/`, incrementa la versión `CACHE` en [`public/sw.js`](public/sw.js) para que los móviles actualicen la copia en segundo plano y recarguen cuando no haya ninguna hoja o menú abierto.

No cambies el nombre del proyecto en Vercel una vez compartido: los accesos directos instalados quedan atados a ese dominio.

### Cambiar la base de datos en Supabase

`supabase/schema.sql` se puede volver a ejecutar entero sin perder filas, pero `create table if not exists` no altera columnas existentes. Para migrar datos reales:

1. Haz copia previa: `supabase db dump --data-only > copia.sql`.
2. Aplica un bloque idempotente (`alter table ... add column if not exists`, recrear constraints, `drop function if exists` si cambian parámetros). Si modificas la lista de supermercados, actualízala en la tabla `items` y en `item_add` / `item_edit`.
3. Ejecuta [`supabase/test.sql`](supabase/test.sql) en el editor SQL de Supabase (debe responder `ALL PASS`).
4. Despliega primero la base de datos y después la app web para mantener compatibilidad con los móviles que aún tengan la versión anterior.

---

## Límites y pruebas

- **300 productos** máximos por lista (`item_add`).
- **300 productos** más recientes en el historial de sugerencias por lista (`remember`).
- **200 listas** máximas en la base de datos; al alcanzarse el tope se limpian automáticamente las listas sin actividad en los últimos 90 días.

```bash
npm test          # 50 casos de categorización automática (test/cat-test.js)
npm run icons     # Regenera icon-180/192/512.png desde public/icon.svg
```

- [`supabase/test.sql`](supabase/test.sql): suite transaccional sobre clave de prueba (`ALL PASS`) que valida `product_key`, purga de 24 h, idempotencia, edición parcial, nombres inválidos, aislamiento entre listas y permisos de `anon`.

---

## Licencia

Distribuido bajo licencia [MIT](LICENSE).
