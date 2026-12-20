// Ejemplos originales, escritos para esta app.
import type { Mode } from './mode';

export interface Example { id: string; name: string; description: string; category: string; mode: Mode; code: string }

export const NEW_PINE = `//@version=6
indicator("Mi indicador", overlay=true)
largo = input.int(20, "Período", minval=1)
plot(ta.sma(close, largo), "Media", color=color.orange, linewidth=2)
`;

export const NEW_JS = `// PineTS (JavaScript): cada vela ejecuta esta función una vez.
($) => {
  const { close } = $.data;
  const { ta, plot, indicator } = $.pine;
  indicator('Mi indicador JS', { overlay: true });
  plot(ta.sma(close, 20), 'Media', { color: '#ff9800', linewidth: 2 });
}
`;

const ex = (id: string, name: string, category: string, description: string, code: string, mode: Mode = 'pine'): Example => ({ id: `ej-${id}`, name, category, description, mode, code: code.trimStart() });

export const EXAMPLES: Example[] = [
  ex('demo', 'Demo visual: tendencia con señales', 'Demostración', 'Medias, banda coloreada y marcas de compra y venta. Es un ejemplo visual, no una recomendación.', `
//@version=6
indicator("Demo visual: tendencia con señales (EJEMPLO)", "Demo EJEMPLO", overlay=true, max_labels_count=200)
rapida  = input.int(21, "Media rápida", minval=2, group="Medias")
lenta   = input.int(55, "Media lenta", minval=3, group="Medias")
anchoAtr = input.float(1.6, "Ancho de la banda (ATR)", minval=0.2, step=0.1, group="Banda")
verSenales = input.bool(true, "Mostrar señales de ejemplo", group="Señales")

r = ta.ema(close, rapida)
l = ta.ema(close, lenta)
atr = ta.atr(14)
alza = r > l
tono = alza ? color.new(#26a69a, 0) : color.new(#ef5350, 0)

sup = plot(r + atr * anchoAtr, "Banda superior", color=color.new(tono, 55))
inf = plot(r - atr * anchoAtr, "Banda inferior", color=color.new(tono, 55))
pr  = plot(r, "Media rápida", color=tono, linewidth=2)
plot(l, "Media lenta", color=color.new(color.orange, 10), linewidth=2)
fill(sup, pr, color=color.new(tono, 86), title="Relleno superior")
fill(pr, inf, color=color.new(tono, 92), title="Relleno inferior")

compra = ta.crossover(r, l)
venta  = ta.crossunder(r, l)
if verSenales and compra
    label.new(bar_index, low - atr, "COMPRA\\nejemplo", style=label.style_label_up, color=#26a69a, textcolor=color.white, size=size.small)
if verSenales and venta
    label.new(bar_index, high + atr, "VENTA\\nejemplo", style=label.style_label_down, color=#ef5350, textcolor=color.white, size=size.small)

alertcondition(compra, "Cruce al alza", "La media rápida cruzó por encima de la lenta")
alertcondition(venta, "Cruce a la baja", "La media rápida cruzó por debajo de la lenta")
`),
  ex('ema3', 'EMA 20/50/200', 'Medias', 'Tres medias exponenciales con fondo según la de 200.', `
//@version=6
indicator("EMA 20/50/200", overlay=true)
p1 = input.int(20, "Corta", minval=1)
p2 = input.int(50, "Media", minval=1)
p3 = input.int(200, "Larga", minval=1)
e1 = ta.ema(close, p1)
e2 = ta.ema(close, p2)
e3 = ta.ema(close, p3)
plot(e1, "EMA corta", color=color.aqua)
plot(e2, "EMA media", color=color.orange, linewidth=2)
plot(e3, "EMA larga", color=color.purple, linewidth=3)
bgcolor(close > e3 ? color.new(color.green, 95) : color.new(color.red, 95), title="Lado de la EMA larga")
`),
  ex('cruce', 'Cruce de medias', 'Medias', 'Marca los cruces de dos medias y avisa con alert().', `
//@version=6
indicator("Cruce de medias", overlay=true)
tipo = input.string("EMA", "Tipo", options=["SMA", "EMA", "WMA"])
a = input.int(9, "Rápida", minval=1)
b = input.int(21, "Lenta", minval=1)
media(float s, int n) =>
    switch tipo
        "SMA" => ta.sma(s, n)
        "WMA" => ta.wma(s, n)
        => ta.ema(s, n)
ra = media(close, a)
rb = media(close, b)
plot(ra, "Rápida", color=color.lime)
plot(rb, "Lenta", color=color.red)
sube = ta.crossover(ra, rb)
baja = ta.crossunder(ra, rb)
plotshape(sube, "Cruce al alza", shape.triangleup, location.belowbar, color.lime, size=size.small)
plotshape(baja, "Cruce a la baja", shape.triangledown, location.abovebar, color.red, size=size.small)
if sube
    alert("Cruce al alza en " + syminfo.ticker, alert.freq_once_per_bar_close)
if baja
    alert("Cruce a la baja en " + syminfo.ticker, alert.freq_once_per_bar_close)
`),
  ex('rsi', 'RSI con zonas', 'Osciladores', 'RSI con su media y zonas pintadas con bgcolor.', `
//@version=6
indicator("RSI con zonas", "RSI zonas")
n = input.int(14, "Período", minval=2)
alto = input.int(70, "Sobrecompra", minval=50, maxval=100)
bajo = input.int(30, "Sobreventa", minval=0, maxval=50)
r = ta.rsi(close, n)
plot(r, "RSI", color=r > alto ? color.red : r < bajo ? color.green : color.purple, linewidth=2)
plot(ta.sma(r, n), "Media del RSI", color=color.new(color.yellow, 30))
hline(alto, "Sobrecompra", color=color.new(color.red, 40))
hline(50, "Medio", color=color.new(color.gray, 60))
hline(bajo, "Sobreventa", color=color.new(color.green, 40))
// fill() entre dos hline() no se dibuja en PineTS 0.13.1: las zonas van con bgcolor().
bgcolor(r > alto ? color.new(color.red, 85) : r < bajo ? color.new(color.green, 85) : na, title="Zonas")
`),
  ex('macd', 'MACD v6', 'Osciladores', 'MACD con histograma de cuatro tonos.', `
//@version=6
indicator("MACD v6", "MACD v6")
rapida = input.int(12, "Rápida", minval=1)
lenta = input.int(26, "Lenta", minval=1)
senal = input.int(9, "Señal", minval=1)
[linea, sig, hist] = ta.macd(close, rapida, lenta, senal)
crece = hist >= nz(hist[1])
tono = hist >= 0 ? (crece ? #26a69a : #b2dfdb) : (crece ? #ffcdd2 : #ef5350)
plot(hist, "Histograma", style=plot.style_columns, color=tono)
plot(linea, "MACD", color=#2962ff)
plot(sig, "Señal", color=#ff6d00)
hline(0, "Cero", color=color.new(color.gray, 50))
`),
  ex('boll', 'Bandas de Bollinger', 'Volatilidad', 'Bandas con relleno y marca de compresión.', `
//@version=6
indicator("Bollinger con compresión", overlay=true)
n = input.int(20, "Período", minval=2)
k = input.float(2.0, "Desviaciones", minval=0.1, step=0.1)
[medio, sup, inf] = ta.bb(close, n, k)
ancho = (sup - inf) / medio
apretado = ancho <= ta.lowest(ancho, 120) * 1.1
ps = plot(sup, "Superior", color=color.blue)
pi = plot(inf, "Inferior", color=color.blue)
plot(medio, "Media", color=color.orange)
fill(ps, pi, color=apretado ? color.new(color.yellow, 80) : color.new(color.blue, 92), title="Relleno")
`),
  ex('ruptura', 'Rupturas de rango', 'Precio', 'Cajas y líneas en las rupturas del máximo o mínimo de N velas.', `
//@version=6
indicator("Rupturas de rango", overlay=true, max_boxes_count=50, max_lines_count=100)
n = input.int(30, "Velas del rango", minval=5)
techo = ta.highest(high, n)[1]
suelo = ta.lowest(low, n)[1]
plot(techo, "Techo", color=color.new(#26a69a, 40), style=plot.style_stepline)
plot(suelo, "Suelo", color=color.new(#ef5350, 40), style=plot.style_stepline)
arriba = close > techo and not (close[1] > techo[1])
abajo = close < suelo and not (close[1] < suelo[1])
if arriba or abajo
    c = arriba ? #26a69a : #ef5350
    box.new(bar_index - n, techo, bar_index, suelo, border_color=color.new(c, 40), bgcolor=color.new(c, 90))
    nivel = arriba ? techo : suelo
    line.new(bar_index, nivel, bar_index + 10, nivel, color=c, width=2)
alertcondition(arriba or abajo, "Ruptura", "El precio salió de su rango")
`),
  ex('tendencia', 'Semáforo de tendencia', 'Tendencia', 'Pinta las velas según ADX y la pendiente de una media, con tabla resumen.', `
//@version=6
indicator("Semáforo de tendencia", overlay=true)
n = input.int(14, "Período ADX", minval=2)
umbral = input.int(22, "Umbral ADX", minval=5)
[dip, dim, adx] = ta.dmi(n, n)
base = ta.hma(close, 55)
sube = base > base[1]
fuerte = adx > umbral
estado = not fuerte ? "Sin tendencia" : sube and dip > dim ? "Alcista" : not sube and dim > dip ? "Bajista" : "Mixta"
tono = switch estado
    "Alcista" => #26a69a
    "Bajista" => #ef5350
    "Mixta" => color.orange
    => color.gray
plot(base, "Media de Hull", color=tono, linewidth=3)
barcolor(tono, title="Color de velas")
var t = table.new(position.top_right, 1, 2, bgcolor=color.new(color.black, 40), border_width=1)
if barstate.islast
    table.cell(t, 0, 0, estado, text_color=tono)
    table.cell(t, 0, 1, "ADX " + str.tostring(adx, "#.0"), text_color=color.white)
`),
  ex('mtf', 'Multi-temporalidad', 'Tendencia', 'Media de una temporalidad mayor, sin mirar velas sin cerrar.', `
//@version=6
indicator("Media multi-temporalidad", "Media MTF", overlay=true)
tf = input.timeframe("D", "Temporalidad mayor")
n = input.int(20, "Período", minval=1)
// [1] con lookahead_on: usa la última vela mayor CERRADA, así no repinta.
mayor = request.security(syminfo.tickerid, tf, ta.ema(close, n)[1], lookahead=barmerge.lookahead_on)
plot(mayor, "Media mayor", color=close > mayor ? #26a69a : #ef5350, linewidth=2, style=plot.style_stepline)
`),
  ex('estrategia', 'Estrategia: cruce con stop', 'Estrategias', 'Cruce de medias con stop por ATR. Ejemplo para el probador, no una recomendación.', `
//@version=6
strategy("Cruce con stop por ATR (EJEMPLO)", "Cruce EJEMPLO", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=50, commission_type=strategy.commission.percent, commission_value=0.05)
a = input.int(20, "Media rápida", minval=1)
b = input.int(50, "Media lenta", minval=2)
mult = input.float(3.0, "Stop (ATR)", minval=0.5, step=0.5)
ra = ta.ema(close, a)
rb = ta.ema(close, b)
atr = ta.atr(14)
plot(ra, "Rápida", color=color.aqua)
plot(rb, "Lenta", color=color.orange)
if ta.crossover(ra, rb)
    strategy.entry("Largo", strategy.long)
if ta.crossunder(ra, rb)
    strategy.close("Largo", comment="Cruce")
stop = strategy.position_size > 0 ? strategy.position_avg_price - atr * mult : na
if strategy.position_size > 0
    strategy.exit("Stop", "Largo", stop=stop)
`),
  ex('js', 'JavaScript: canal de precio medio', 'JavaScript', 'Ejemplo en modo PineTS: corre aislado y pide permiso.', `
// Canal de ATR sobre una media, escrito con la sintaxis JavaScript de PineTS.
($) => {
  const { close } = $.data;
  const { ta, plot, indicator, input } = $.pine;
  indicator('Canal JS', { overlay: true });
  const largo = input.int(34, 'Período');
  const centro = ta.ema(close, largo);
  const atr = ta.atr(14);
  plot(centro, 'Centro', { color: '#ffb300', linewidth: 2 });
  plot(centro + atr * 2, 'Techo', { color: '#26a69a' });
  plot(centro - atr * 2, 'Suelo', { color: '#ef5350' });
}
`, 'pinets'),
];
