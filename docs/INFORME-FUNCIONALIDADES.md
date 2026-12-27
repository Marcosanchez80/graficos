# Informe de funcionalidades

Fecha: 18 de diciembre de 2026. Windows 11, Node.js 24.19 y Chrome 159, con datos reales.

**Suite de Playwright: 74 pruebas.** En la última pasada completa (20-12-2026) aprobaron 73; falló la del M2 global porque FRED no entregó a la propia prueba el dato de comparación. Se le añadieron reintentos y, repetida sola, aprobó. Se repite con `npm test`.

**Versión web** (`npm run build:web`, publicada en GitHub Pages): en la primera publicación aprobaron 62 de 65 contra el enlace público. Tras añadir divisas y favoritos (20-12-2026) se repitieron contra el enlace solo las pruebas de divisas, teléfono y macro: 13 aprobadas y 1 omitida. Las 3 que no se ejecutan ahí importan módulos del código fuente y no se pueden ejecutar ahí. El teléfono se probó emulado en Chrome (Pixel 7), no en un teléfono real. El 26-12-2026 se añadió una prueba (75 en total): las alertas en Android salen por un service worker, porque Chrome no admite ahí `new Notification()`. Se repitieron las de biblioteca y teléfono: 11 aprobadas.

Tres niveles, sin mezclarlos:

- **Probado:** hay una prueba automática que lo comprueba.
- **Nativo, sin prueba propia:** lo trae Vela y está a la vista, pero no se comprobó aquí.
- **No está.**

## Probado

### Datos y gráfico

| Función | Cómo se comprobó |
|---|---|
| Arranque en BTC/USDT 4h sin errores | Cierres iguales a la API REST de Binance, 290 velas o más |
| ETH, SOL y perpetuo BTCUSDT.P | Cierres iguales a Binance, y la vela abierta cambia en vivo |
| 15 temporalidades | Las últimas 90 aperturas y cierres idénticos a Binance en cada una; 3D contra `interval=3d` |
| Coinbase y Hyperliquid | Cierres iguales a sus API (50 velas o más) y estado «En vivo» |
| HIP-3: oro, plata, petróleo, índice, EUR/USD y acción | Cierres iguales a la API de Hyperliquid |
| Historial progresivo | Carga más al llegar al borde, sin duplicar velas ni mover la vista, y se detiene en 20 000 |
| Estados En vivo, Retrasado y Sin conexión | Se cortó la conexión a propósito: pasa a «Sin conexión» y se recupera sola; sin velas, a los 90 s dice «Retrasado» |
| WebSocket de futuros | Usa `/market/ws`; no abre la ruta antigua |
| Multi-gráfico | Cuatro celdas con símbolos y temporalidades distintas, en vivo, con atribución en cada una y símbolo sincronizado |
| Temas, comparar símbolos y Heikin Ashi | Cambian y, en el caso del tema, se recuerda |
| Captura PNG | Incluye el logo de la marca de agua (comparando píxeles) |
| Valores enormes | «123,5 B» en el formato del eje y todas las cifras en la leyenda |
| Bar Replay | El último dato de un script coincide con el cursor: no ve velas futuras. Avanzar, reproducir, pausar y salir |

### Divisas, favoritos y más vistos

- **Divisas en vivo (Kraken, sin clave):** 12 pares. EUR/USD en 5 min, USD/CAD en 1 h y GBP/USD en diario coinciden con Kraken en más de 600 velas cerradas cada uno; las de 2 h, armadas con velas de 1 h, en más de 300.
- **Pares que se negocian poco en Kraken:** USD/JPY, EUR/JPY, AUD/JPY, EUR/CAD y EUR/AUD. Muchas velas cortas salen planas; para el yen conviene `hyperliquid:xyz:JPY`.
- **Son precios de Kraken**, que opera también en fin de semana, con poco volumen. Pueden diferir un poco de los de OANDA o de un bróker.
- **Tipo de cambio oficial (`FX:`):** sigue siendo un dato por día. El gráfico ofrece un botón para abrir el par en vivo.
- **Favoritos y más vistos:** la estrella del gráfico guarda el símbolo y se conserva al recargar; los más vistos se ordenan solos (una visita cuenta a los 5 s).

### Indicadores y dibujos

| Función | Cómo se comprobó |
|---|---|
| 12 indicadores a la vez | Agregados desde el buscador por sus siglas; RSI y MACD en panel propio; HMA y KAMA ya configuradas |
| Cambiar una EMA de 20 a 50 | El valor nuevo coincide con `ta.ema(close, 50)` |
| Línea de tendencia y Fibonacci | Dibujadas con el ratón. Con la línea: mover, Ctrl+Z, bloquear, duplicar, eliminar, deshacer y borrar todo |

### Pine Script

| Función | Cómo se comprobó |
|---|---|
| Escribir, ejecutar, cambiar un input, actualizar y eliminar | Tecleado en el editor, valores comparados |
| Pegar un v5 y un v6 | Ver [COMPATIBILIDAD-PINE.md](COMPATIBILIDAD-PINE.md) |
| SMA, EMA y RSI | Contra una implementación independiente: diferencia máxima de 5·10⁻¹¹ |
| `request.security` | Igual a los cierres diarios de Binance |
| Errores | Mensaje real, línea y subrayado; «Adaptar con IA» copia código, error y versión de PineTS |
| Modo JavaScript | Pide permiso; sin red, sin almacenamiento y sin acceso a la página; se puede detener |
| Datos faltantes | La consola nombra los símbolos y funciones sin datos |
| M2 global | 21 economías con valor en todas las velas; USM2 igual a FRED |

### Biblioteca, lista, alertas y guardado

| Función | Cómo se comprobó |
|---|---|
| Los 11 ejemplos | Todos se ejecutan y dan valores |
| Guardado | Tras recargar siguen el script, su input, el dibujo, el RSI, el símbolo y la temporalidad |
| Copia de seguridad | Exportar, restablecer todo e importar devuelve el estado |
| Editor | Renombrar, duplicar, exportar `.pine` e importar `.js` |
| Lista | 20 pares con precio; agregar, ordenar, favorito, quitar y lista nueva |
| Alertas | De precio (por encima y cruce con movimiento real, por debajo en la lógica) y de scripts |
| Probador de estrategias | Ganadoras + perdedoras + empatadas = operaciones cerradas, y la suma de resultados = ganancia neta |

La notificación del sistema se probó con un sustituto que registra la llamada; el aviso real de Windows depende del permiso que des en Chrome.

## Nativo de Vela, sin prueba propia

- El resto de las herramientas de dibujo (canales, Gann, Elliott, patrones, perfiles de volumen, flechas, textos…), el imán y ocultar dibujos.
- Los demás indicadores del catálogo: se listan y se agregan igual, pero sus valores no se compararon.
- Los demás estilos (barras, línea, área, línea base…), las escalas logarítmica y porcentual, y la pantalla completa.
- La sincronización de cruz, rango y dibujos entre gráficos.
- La ventana de datos y el árbol de objetos.

## No está

- **Bybit, OKX y las criptomonedas de Kraken:** el encargo los pedía solo si era rápido. Un script que los pida recibe un aviso.
- **Más historial de divisas:** Kraken entrega las últimas 720 velas de cada intervalo (2 días y medio en 5 min, un mes en 1 h, casi 2 años en diario).
- **Acciones e índices de bolsas tradicionales:** no hay fuente gratuita sin clave. Los HIP-3 son perpetuos que siguen su precio, no la acción.
- **Alertas con la app cerrada:** harían falta un servidor y cuentas.
- **Sincronización entre equipos:** usa la copia de seguridad.
- **Otros navegadores:** solo se probó Chrome.
- **Móvil:** la interfaz se adapta a pantallas angostas, pero no se probó.

## Detalles que conviene conocer

- El precio de la lista sigue llegando por REST cuando un par no tiene operaciones, así que «En vivo» puede mantenerse con el WebSocket callado. Si fallan las dos vías, pasa a «Retrasado».
- Un mercado HIP-3 puede tardar en decir «En vivo»: espera a la primera operación.
- Los textos que Vela 0.11.3 deja en inglés se tradujeron aparte (147). Los mensajes de error de PineTS se muestran en inglés, tal como los da el motor.
