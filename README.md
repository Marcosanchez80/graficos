# Fábrica de Traders - Gráficos

Plataforma personal de análisis técnico que corre en tu equipo: gráficos en vivo, herramientas de dibujo, más de cien indicadores y Pine Script. Sin cuentas, sin claves y sin pagos.

## Empezar

1. Instala [Node.js](https://nodejs.org) LTS (20.19 o posterior, o 22.12 o posterior).
2. Haz doble clic en **`INICIAR.bat`**. La primera vez instala las dependencias y tarda unos minutos.
3. Se abre `http://localhost:5173`. Deja abierta la ventana negra mientras uses la app.

O desde una terminal: `npm install` y después `npm run dev`.

Entra siempre por **http://localhost:5173**. Tus datos se guardan en el navegador para esa dirección exacta: con `127.0.0.1` u otro puerto verías la app vacía.

## Lo más usado

| Quiero… | Cómo |
|---|---|
| Cambiar de símbolo | Pulsa el símbolo arriba a la izquierda, o uno de la lista |
| Guardar un favorito | La estrella ☆ del gráfico; se ven en **Lista → Favoritos**. Al lado, **Más vistos** se llena solo |
| Ver divisas en vivo | **Lista → Divisas**, o escribe EURUSD, USDCAD, GBPUSD… |
| Agregar un indicador | **Indicadores**, y escribe RSI, MACD, VWAP… |
| Pegar un indicador de TradingView | **Editor Pine** → Nuevo → pega → **Ejecutar** (Ctrl+Enter) |
| Guardar un script | Ctrl+S dentro del editor; queda en **Mis indicadores** |
| Crear una alerta | Clic derecho en el gráfico, o la campana |
| Repetir el pasado vela a vela | El botón ⏪ |
| Probar una estrategia | Ejecuta un script con `strategy()` y abre **Probador de estrategias** |
| Varios gráficos a la vez | El botón de diseño, a la derecha de Indicadores |
| Copia de seguridad | **Ajustes** → Exportar copia |

**Símbolos:** `BTCUSDT` es spot de Binance y `BTCUSDT.P` su perpetuo. También hay `coinbase:BTC-USD`, `hyperliquid:BTC` y los mercados HIP-3, como `hyperliquid:xyz:GOLD`, `SILVER`, `CL` (petróleo), `SP500`, `EUR` o `NVDA`. Las divisas en vivo son de Kraken (`kraken:EURUSD`); las que empiezan con `FX:` son el tipo de cambio oficial, con un solo dato por día.

## Compartirla con un enlace

Para abrirla en el teléfono o en otra PC sin instalar nada, sigue [docs/PUBLICAR.md](docs/PUBLICAR.md).

## Si un script falla

La consola del editor muestra el error real y la línea. El botón **Adaptar con IA** copia un texto con el código, el error y las instrucciones para pegarlo en ChatGPT o Claude. La app no envía nada por su cuenta.

Si un panel queda vacío, mira la consola: avisa cuando el script pide datos que la app no tiene (por ejemplo, `TVC:DXY`).

## Qué conviene saber

- Las alertas solo funcionan con la app abierta en el navegador.
- Si borras los datos del navegador se pierde todo lo guardado. Exporta una copia de vez en cuando.
- El código JavaScript (modo PineTS) pide permiso antes de ejecutarse y corre aislado, sin red.
- Nada de lo que muestra la app es una recomendación de inversión. Los ejemplos de señales son solo eso, ejemplos.

## Para desarrollar

```
npm run dev         servidor de desarrollo
npm run build       comprobación de tipos y compilación
npm run preview     sirve lo compilado, también con los datos macro
npm test            pruebas con Chrome y datos reales (unos 8 minutos)
```

No edites `src/` mientras corren las pruebas: Vite recarga la página y las rompe.

## Documentos

- [Qué funciona y cómo se comprobó](docs/INFORME-FUNCIONALIDADES.md)
- [Compatibilidad con Pine Script](docs/COMPATIBILIDAD-PINE.md)
- [Datos macro: fuentes y aproximaciones](docs/DATOS-MACRO.md)
- [Licencias](docs/LICENCIAS.md)

Licencia AGPL-3.0-only. Gráficos de [Vela](https://github.com/LuxAlgo/Vela) y Pine Script con [PineTS](https://github.com/LuxAlgo/PineTS), ambos de LuxAlgo. Sin relación con TradingView.
