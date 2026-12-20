# Datos macro oficiales

La app sirve series oficiales, gratuitas y sin claves para que los scripts que piden `ECONOMICS:XXM2`, `FX:` y `FX_IDC:` tengan valores reales. Las descarga el propio servidor de Vite, tanto con `npm run dev` como con `npm run preview`.

## Cómo funciona

- **Rutas:** `/api/macro/status` (estado de todas las series) y `/api/macro/series/USM2`.
- **Caché:** cada serie se guarda en `node_modules/.cache/grafico-local/macro` y se renueva cada 8 horas. Mientras se renueva, o si la fuente falla, se sirve la copia anterior.
- **Avisos:** todos los problemas salen juntos en un solo mensaje y en la consola del editor. En *Ajustes* hay una tabla con cada serie, su fuente y su último dato.
- **Expresiones:** se aceptan `+ - * /`, paréntesis y números. Por ejemplo, `ECONOMICS:EUM2*FX:EURUSD` o `ECONOMICS:(USM2+CAM2*FX:CADUSD)/1000`.
- **Unidades:** cada valor está en unidades de su moneda (no en millones).
- **Fechas:** cada valor lleva la fecha de inicio de su período y se repite hacia adelante hasta el siguiente, en cualquier temporalidad.

> **Cuidado con los backtests.** Como el dato de noviembre lleva fecha del 1 de noviembre, en el gráfico aparece semanas antes de que se publicara. Sirve para mirar la serie, pero una estrategia que la use estaría viendo el futuro.

## M2 por economía

| Símbolo | Fuente | Observación |
|---|---|---|
| USM2 | FRED, `M2SL` | Igual a FRED (comprobado en las pruebas) |
| EUM2 | Banco Central Europeo, `BSI.M.U2.Y.V.M20.X.1.U2.2300.Z01.E` | |
| CNM2 | Eastmoney, `RPT_ECONOMY_CURRENCY_SUPPLY` | Reproduce los datos del Banco Popular de China |
| JPM2 | Banco de Japón, MD02 `MAM1NAM2M2MO` | |
| GBM2 | Banco de Inglaterra, `LPMVWYH` | |
| CAM2 | Banco de Canadá, `V41552796` | |
| CHM2 | Banco Nacional Suizo, `snbmonagg` (B, GM2) | |
| RUM2 | Banco de Rusia, publicación 5, conjunto 7, «Всего» | Cada saldo viene fechado el día 1 del mes siguiente; se asigna al mes que cierra |
| TWM2 | Banco Central de Taiwán, `EF15M01.csv` | El servidor falla a veces; se reintenta |
| HKM2 | Autoridad Monetaria de Hong Kong, `m2_total` ajustado | |
| SGM2 | SingStat, `M920281` (hasta junio de 2021) y `M701111` (después) | |
| BRM2 | Banco Central do Brasil, SGS 27810 | |

### Aproximaciones

No encontramos una fuente sin clave con el M2 exacto de estas economías. La consola del editor lo avisa al ejecutar un script que las use.

| Símbolo | Qué se usa en su lugar |
|---|---|
| NZM2, COM2, MXM2, AEM2, TRM2, ZAM2 | Dinero amplio del FMI (`MFS_MA`, `BM_MAI`) |
| PHM2 | Lo mismo, pero termina en **septiembre de 2023** y ese valor se repite |
| INM2 | **M1**, no M2, de la OCDE en FRED (`MANMM101INM189S`); termina en **octubre de 2023** |
| FIM2 | Depósitos L21 + L22 + L23 del BCE en Finlandia, **sin el efectivo** |

Sumar Finlandia además de la zona euro la cuenta dos veces. Los scripts públicos de «M2 global» lo hacen así, y la app respeta lo que pide el script.

## Divisas

| Monedas | Fuente |
|---|---|
| EUR, GBP, AUD, NZD, JPY, CAD, CHF, CNY, TWD, HKD, SGD, BRL, INR, MXN, ZAR, KRW, SEK, NOK, DKK, THB, MYR | FRED, informe H.10 (`DEX…`) |
| PHP, TRY, IDR, PLN, CZK, HUF, ILS, RON | Tipos de referencia del BCE cruzados con EUR/USD |
| RUB | Banco de Rusia |
| COP | TRM, datos.gov.co |
| AED | Paridad fija: 3,6725 por USD |
| FIM | Paridad fija: 5,94573 por EUR |

Son cierres diarios oficiales, no precios en tiempo real: para EUR/USD en vivo usa `hyperliquid:xyz:EUR`. FRED publica el H.10 con varios días de retraso.

## Resultado medido

Un script con las 21 economías, en BTC/USDT diario, dio **123,93 billones de USD** el 19 de diciembre de 2026 y tuvo valor en las 1500 velas cargadas. El encargo citaba unos 123 billones en TradingView.

En billones de USD: China 54,04; Estados Unidos 23,53; zona euro 17,85; Japón 8,03; Reino Unido 4,20; Hong Kong 2,86; Taiwán 2,16; Canadá 2,01; Rusia 1,66; Brasil 1,38; Suiza 1,32; México 0,89; Emiratos 0,78; Singapur 0,69; India 0,63; Turquía 0,54; Sudáfrica 0,35; Filipinas 0,30; Colombia 0,25; Nueva Zelanda 0,24; Finlandia 0,22.

## Series que no están

Cualquier otra serie `ECONOMICS:` (por ejemplo, `USGDP`) y los índices `TVC:` (por ejemplo, `DXY`) no tienen fuente. El script recibe `na` y la consola del editor dice qué símbolos faltan. Para agregar una serie, súmala al catálogo de `plugins/macro/sources.ts`.

## Detalle técnico: el segundo «:»

PineTS 0.13.1 recorta el símbolo de `request.security` en el segundo `:`, así que `"ECONOMICS:EUM2*FX:EURUSD"` llegaría como `"EUM2*FX"`. La app cambia `:` por `~` en esos textos al enviarlos al worker y lo restaura cuando el worker pide los datos (`src/pine/symbols.ts` y `src/pine/engine.ts`). El código que ves en el editor no cambia.
