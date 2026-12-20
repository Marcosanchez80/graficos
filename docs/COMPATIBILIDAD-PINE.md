# Compatibilidad con Pine Script

El motor es PineTS 0.13.1. Esta lista sale de ejecutar cada cosa en la app el 18 de diciembre de 2026, no de su documentación, que en varios puntos está atrasada.

## Probado y funciona

| Área | Qué se ejecutó |
|---|---|
| Versiones | Scripts `//@version=5` y `//@version=6` |
| Ubicación | `overlay=true` sobre el precio y `overlay=false` en panel propio |
| Inputs | `int`, `float`, `bool`, `string` con opciones, `timeframe`, `enum` y `source`. Un `input.int` se cambió desde la configuración del indicador y se recalculó |
| Cálculo | `ta.sma`, `ta.ema` y `ta.rsi` contra una implementación independiente: diferencia máxima de 5·10⁻¹¹ en 1480 velas |
| Más indicadores | `ta.rma`, `wma`, `hma`, `macd`, `bb`, `atr`, `dmi`, `supertrend`, `vwap`, `pivothigh`, `pivot_point_levels`, `highest`, `lowest`, `crossover`, `crossunder` |
| Otras temporalidades | `request.security` diario: igual a los cierres diarios de Binance, también de otro símbolo, en más de 1000 velas. Tuplas, `ticker.heikinashi` y `request.security_lower_tf` se ejecutan |
| Dibujos | `line`, `label`, `box`, `table`, `polyline`, `linefill`, `plotshape`, `plotcandle`, `bgcolor`, `barcolor` y `fill()` entre dos `plot()` |
| Lenguaje | `switch`, `for`, `for…in`, `while`, tipos propios, métodos, `enum`, `var`, `varip`, arrays, `matrix`, `map` |
| Texto y otros | `str.split`, `str.substring`, `str.tostring`, `math.todegrees`, `log.info`, `time()` con sesión |
| Alertas | `alertcondition()` y `alert()` |
| Estrategias | `strategy.entry`, `close` y `exit` con stop, comisión y capital |
| Librerías | `import` de una `library()` guardada en «Mis indicadores» (ver abajo) |

De estos, solo SMA, EMA, RSI y los cierres de `request.security` se compararon con un valor externo. De los demás se comprobó que se ejecutan, dan valor o dibujan, no que cada cifra coincida con TradingView.

## Limitaciones

| Qué | Qué pasa | Qué hacer |
|---|---|---|
| `fill()` entre dos `hline()` | No dibuja nada ni da error | Usa `bgcolor()` o `fill()` entre dos `plot()` |
| `request.economic`, `financial`, `earnings`, `dividends`, `splits`, `seed`, `quandl`, `currency_rate` | Devuelven `na` sin error | La consola avisa. Para M2 y divisas usa `request.security("ECONOMICS:…")` |
| `KRAKEN:EURUSD` y los otros 11 pares de divisas de Kraken | Funcionan | Las criptomonedas de Kraken no están |
| Símbolos que la app no tiene (`TVC:DXY`, `BYBIT:…`, acciones de NASDAQ) | Devuelven `na` sin error | La consola dice cuáles faltan |
| Funciones que PineTS no tiene | «… is not a function». No trae línea: la app marca la primera aparición del nombre | Botón **Adaptar con IA** |
| Errores de sintaxis | Traen línea, pero PineTS puede señalar el punto donde se perdió y no la causa. Un paréntesis sin cerrar en la línea 3 se marca al final del script | Revisa también las líneas anteriores |
| Bucles muy largos | PineTS los corta con «Loop exceeded maximum iterations» | Reduce las vueltas |

### `library()`

El encargo la daba por no soportada. Al probarla, sí funciona en dos casos: un script `library()` se ejecuta, y otro script puede importarla si la guardas en «Mis indicadores» con el **nombre exacto** del `import`. Por ejemplo, para `import yo/MiLib/1 as m`, guárdala como `yo/MiLib/1`.

Lo que no hay es descarga automática: las librerías publicadas en TradingView no se bajan solas. Tienes que pegar tú el código, si su autor lo publicó abierto.

## Los dos modos

- **Pine Script:** exige `//@version=5` o `//@version=6`. Se ejecuta fuera del hilo principal de la página.
- **PineTS (JavaScript):** para código con la forma `($) => { … }`. Pide permiso para cada código distinto y usa el worker oficial de vela-pinets, sin modificar, dentro de un iframe `sandbox="allow-scripts"` con `connect-src 'none'`. En las pruebas, desde dentro no se pudo usar `fetch`, WebSocket, `importScripts`, `localStorage` ni la página de la app.

Si el código no corresponde al modo elegido, la app lo rechaza antes de ejecutarlo.

## Diferencias con TradingView

- **Historial:** los cálculos parten de las velas cargadas: 1500 al abrir, hasta 20 000 si retrocedes. Las medias exponenciales largas pueden diferir un poco al principio de la serie.
- **Volumen y precio:** son los del mercado elegido. Compara siempre el mismo (por ejemplo, `BINANCE:BTCUSDT`).
- **Estrategias:** las métricas son las que calcula PineTS sobre esas velas. La curva de capital se arma sumando el resultado de cada operación cerrada; no incluye el resultado abierto.
- **Alertas de scripts:** solo se avisa de las que ocurren en la vela en curso.
