# Publicar Gráficos en internet

El resultado es un enlace como `https://TU-USUARIO.github.io/graficos/`, que abre en PC y en teléfono sin instalar nada. Tu PC puede estar apagada.

## Qué hace falta

1. Una cuenta gratuita en [GitHub](https://github.com/signup). El nombre de usuario se ve en el enlace.
2. Un repositorio **público** y **vacío** llamado `graficos`: [crear repositorio](https://github.com/new), sin marcar README, licencia ni .gitignore.
3. En ese repositorio, **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Después se sube esta carpeta a la rama `main`. El archivo `.github/workflows/publicar.yml` compila y publica solo, y lo repite una vez por día para renovar los datos macro.

## Qué queda público

- El código de la app. La licencia AGPL-3.0 lo exige cuando otras personas la usan por internet.
- La carpeta `datos-macro`, con series oficiales. Sirve de respaldo si una fuente falla al compilar.

Tus listas, dibujos, alertas y scripts **no** se suben: viven en tu navegador. Cada persona que abre el enlace guarda los suyos en su propio equipo.

## Diferencias con la versión de tu PC

- Los datos macro se renuevan una vez por día. En tu PC, cada 8 horas.
- Si falla una serie que usa el M2 global y no hay respaldo, no se publica y sigue en línea la versión anterior.
- GitHub pausa la renovación diaria tras 60 días sin cambios en el repositorio. Se reactiva en la pestaña **Actions**.

## Usarla como app en el teléfono

Abre el enlace y elige **Agregar a pantalla de inicio** en el menú del navegador.

Para pasar tus datos de un equipo a otro: **Ajustes → Exportar copia**, envía el archivo y ábrelo con **Importar copia**. Importar reemplaza lo que haya en ese equipo.

## Compilar a mano

`npm run build:web` deja el sitio en `dist-web`. Es una carpeta de archivos estáticos: sirve en cualquier hosting, también dentro de una subcarpeta. Si no usas GitHub, indica dónde está el código con la variable `VITE_SOURCE_URL` para que aparezca el enlace en Ajustes.

Para probar un sitio ya publicado, ejecuta la suite con la variable `VELERO_URL` (con la barra final).
