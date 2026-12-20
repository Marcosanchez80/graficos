# Licencias

Este proyecto se distribuye con la licencia **AGPL-3.0-only** (texto completo en `LICENSE`), porque incluye PineTS y vela-pinets.

| Componente | Versión | Licencia | Para qué se usa |
|---|---|---|---|
| @luxalgo/vela | 0.11.3 | Apache-2.0 | Motor de gráficos, dibujos e indicadores nativos |
| @luxalgo/vela-pinets | 0.3.6 | AGPL-3.0-only | Puente entre Vela y PineTS, con su worker |
| pinets | 0.13.1 | AGPL-3.0-only | Ejecuta Pine Script |
| monaco-editor | 0.58.0 | MIT | Editor de código |
| vite | 8.4.4 | MIT | Servidor local y compilación |
| typescript | 5.9.3 | Apache-2.0 | Solo desarrollo |
| @playwright/test | 1.66.0 | Apache-2.0 | Solo pruebas |

Los textos de cada licencia están en la carpeta del paquete, dentro de `node_modules`. Ninguna dependencia fue modificada.

## Qué implica

- **Uso personal en tu equipo:** no tienes que hacer nada más.
- **Si la compartes o la pones en un servidor para otras personas:** la AGPL te obliga a ofrecerles el código fuente completo, con tus cambios.
- **Atribución de Vela:** su archivo `NOTICE` exige una atribución visible donde haya gráficos. Vela dibuja una sola marca (la «V», abajo a la izquierda) para toda la rejilla; esta app la muestra en **cada** gráfico. No la quites.

## Contenido propio

- El nombre Gráficos, el logo y los 11 indicadores de ejemplo se hicieron para este proyecto. Los ejemplos no copian scripts de terceros.
- No hay logos, código ni servicios de TradingView, y el proyecto no tiene relación con esa empresa. TradingView y Pine Script son marcas de TradingView, Inc.
- Los indicadores que pegues conservan la licencia de su autor. Revísala antes de redistribuirlos.

## Datos

Los precios vienen de las API públicas de Binance, Coinbase, Hyperliquid y Kraken; las series macro, de los organismos que detalla `DATOS-MACRO.md`. Cada fuente tiene sus condiciones de uso: este proyecto los consulta para uso personal y no los redistribuye.
