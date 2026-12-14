# Rumi español online

Una aplicación JavaScript (ES modules), sin compilación del frontend, con Node.js, Express y Socket.IO. Una sola mesa por proceso de servidor; de 2 a 4 jugadores humanos o IA. No requiere base de datos ni servicios de IA externos.

## Ejecutar en local

Requisitos: Node.js 22 o superior y npm.

```bash
npm install
npm start
```

Abre http://localhost:3000. Para probar dos personas, abre otra ventana privada o un navegador distinto. Introduce nombres distintos, entra en la misma sala, añade IA opcionalmente e inicia la partida desde el anfitrión. Desde otros dispositivos de la misma red, utiliza la IP local del ordenador que ejecuta Node y permite el puerto 3000 en el cortafuegos si es necesario.

Para desarrollo con reinicio automático del servidor: `npm run dev`. Para un PIN de acceso opcional en macOS/Linux:

```bash
ROOM_PIN=1234 npm start
```

En PowerShell:

```powershell
$env:ROOM_PIN="1234"; npm start
```

También se puede copiar `.env.example` a `.env` y ejecutar `node --env-file=.env src/server/index.js`. El servidor usa `PORT` si existe y escucha en `0.0.0.0`.

## Desplegar gratis en Render

1. Crea un repositorio en GitHub con los archivos de este directorio (no incluyas `node_modules` ni `.env`). Ejecuta `npm install` en local y versiona el `package-lock.json` generado.
2. En https://dashboard.render.com/ crea un **Web Service**, no un Static Site, y conecta el repositorio.
3. Selecciona Node, instancia Free, Build Command `npm install --omit=dev` (o `npm ci --omit=dev` una vez exista el lockfile), Start Command `npm start`.
4. Opcional: añade `ROOM_PIN` en Environment para limitar el acceso. Configura `/health` como health check.
5. Despliega y comparte la URL `onrender.com`. Los jugadores entran en la misma mesa automáticamente; no hay códigos de salas múltiples.

También puedes crear un Blueprint utilizando el `render.yaml` incluido y rellenar el PIN al desplegar. No se necesita un servicio separado para el frontend ni configurar CORS.

Render admite WebSockets; el plan gratuito puede suspender el proceso tras 15 minutos sin tráfico entrante y el siguiente acceso puede tardar aproximadamente un minuto. **El estado de la partida vive en memoria y se pierde al reiniciar, desplegar o suspender el proceso.** Usa una sola instancia. No se ha realizado el despliegue desde aquí.

Documentación: https://render.com/docs/free · https://render.com/docs/deploy-node-express-app · https://render.com/docs/websocket

## Estructura

```text
src/
  game/
    cards.js       Baraja, nombres, mezcla y ordenación
    melds.js       Tríos, escaleras, extensiones y comodines
    engine.js      Acciones, turnos, validación y final de partida
    ai.js          IA heurística que usa las mismas acciones
  server/
    room.js        Sala única, anfitrión, sesiones, IA y vistas privadas
    index.js       HTTP, ficheros estáticos y Socket.IO
public/
  index.html       Interfaz y controles
  styles.css       Estilos responsive
  app.js           Cliente, eventos, selección y renderizado
tests/
  game.test.js     Motor y simulación de 100 partidas
  room.test.js     Gestión de sala, privacidad y reconexión
  socket.integration.js  Integración real con dos clientes
render.yaml        Configuración opcional de Render
```

## Reglas del juego (v1.1)

- Dos barajas de póker español de 52 cartas (A, 2–10, J, Q, K), más cuatro comodines (108 cartas físicas con ID único).
- 13 cartas iniciales. Se roba una carta del mazo o del descarte al inicio de cada turno.
- Tríos y cuartetos de mismo número y palos distintos; escaleras del mismo palo, as bajo. No se permite el K-A-2.
- Sin mínimo de apertura. No hay reorganización general de las combinaciones.
- Para sustituir un comodín, selecciona una carta natural y pulsa sobre el comodín o arrástrala sobre él. La carta natural debe coincidir con el valor y palo representados. El comodín vuelve seleccionado a tu mano y debe incluirse en la siguiente combinación; no puedes descartar ni recuperar otro hasta jugarlo. Se rechaza la recuperación si no hay una jugada inmediata válida para reutilizarlo. Puedes reutilizarlo en la misma combinación si queda un hueco válido. Al ampliar una escalera por un extremo, los comodines conservan su posición. En tríos, los palos de los comodines se asignan al crear el grupo (orden oros, copas, espadas, bastos), se muestran y no cambian. Los cuartetos sin comodines se cierran. La última carta robada tiene un borde azul hasta que sale de la mano o termina el turno.
- Comodines siempre a la izquierda; valores descendentes de izquierda a derecha (ascendentes al leer desde la derecha). También existe ordenación por palo.
- Gana quien se queda sin cartas, tanto al bajar cartas como al descartar.

## Sala y protocolo

El primer humano conectado es anfitrión. Puede añadir o quitar IA en la sala, iniciar una partida o devolver a todos a la sala. El anfitrión se reasigna si se desconecta. No se admiten jugadores nuevos durante una partida; deben esperar a que vuelva a la sala. El PIN es opcional: sin él, cualquiera que conozca la URL puede ocupar una plaza.

Durante una partida, un humano desconectado es sustituido temporalmente por IA (puede actuar a los 800 ms si le toca). La reconexión conserva su plaza mediante un token aleatorio en `sessionStorage` del mismo navegador/pestaña. Si no queda ningún humano conectado, la partida se pausa; un nuevo visitante con nombre válido y PIN correcto, sin token previo, puede reiniciar la sala abandonada. En el lobby las plazas humanas se liberan inmediatamente al desconectar. No hay cuentas ni persistencia.

Eventos Socket.IO:

| Dirección | Evento | Datos |
|---|---|---|
| Cliente → servidor | `join` | `{name, pin}` o `{token}` |
| Servidor → cliente | `state` | Vista privada: mano propia, mesa, descarte superior, recuentos, turno, revisión, anfitrión |
| Cliente → servidor | `command` | `{type, revision, ...payload}` |

`command.type`: `start`, `lobby`, `addBot`, `removeBot` (con `id`), `action` (con `action`). Acciones del motor:

```js
{ type: 'draw', source: 'stock' }
{ type: 'draw', source: 'discard' }
{ type: 'meld', ids: [1, 2, 3] }
{ type: 'meld', target: 0, ids: [4] }
{ type: 'joker', target: 0, id: 5, jokerId: 99, choice: 'take' }
{ type: 'discard', id: 6 }
```

Los ACK contienen `{ok: true}` o `{ok: false, error}`; el ACK de `join` exitoso contiene además el token privado. El cliente no puede enviar un estado completo, elegir el jugador de una acción, ver manos de rivales ni conocer el orden del mazo. La revisión evita acciones sobre estados antiguos. Las acciones se procesan de forma síncrona en el único proceso Node; la IA usa exactamente el mismo motor. El PIN no sustituye autenticación robusta; para exposición pública prolongada convendría añadir límites de intentos por IP, monitorización y persistencia.

## Pruebas

```bash
npm test
npm run test:integration
```

Las pruebas unitarias no requieren dependencias externas y se pueden ejecutar también directamente con `node --test tests/game.test.js tests/room.test.js`. Se han ejecutado correctamente las 15 pruebas del motor y sala, incluidas 100 partidas simuladas. El test de integración requiere las dependencias instaladas (incluido `socket.io-client`). No se pudo instalar npm en el entorno de creación por falta de resolución DNS, por lo que la integración Socket.IO real queda pendiente de validación. La interfaz se ha probado en Chromium con transporte simulado (código del cliente y estilos cargados directamente): marca de robo, sustitución, selección obligatoria, cierre y bloqueo de descarte. Tampoco se generó un lockfile por ese motivo.

Prueba opcional de interfaz con Python y Playwright: `pip install playwright`, `playwright install chromium` y `python tests/browser_smoke.py`. Se puede indicar un Chromium instalado con la variable `CHROMIUM_PATH`. Esta prueba no sustituye la integración real con Socket.IO.

## Próximas mejoras posibles

Niveles de IA, ilustraciones reales de cartas, selección explícita de la posición del comodín al crear combinaciones ambiguas, historial de rondas y puntuaciones, recuperación persistente de partidas. Las reglas se pueden cambiar en `src/game/` sin reescribir el transporte ni la interfaz.


## Baraja y presentación (v1.8)

Baraja de póker español/Rabino: oros, copas, espadas y bastos, con A, 2–10, J, Q, K (1–13 internamente). Dos barajas y cuatro comodines: 108 cartas. Se utiliza una presentación compacta con emojis, sin imágenes externas ni descargas de assets. Los iconos y las etiquetas se definen en `public/card-art.js` y los estilos en `public/styles.css`.

En v1.8 se recupera el diseño de v1.6 tras las pruebas con imágenes de v1.7. Se mantienen los cuatro palos con emojis (🪙, 🏆, ⚔️, 🪵) y comodín ★, sin sprites ni descargas externas.

## Vista de cartas (v1.9)

En el menú de partida, **Vista de las cartas → Simple / Real** permite cambiar el aspecto localmente, sin emitir eventos al servidor. Se conserva la selección, el turno y las reglas. La preferencia se guarda en `localStorage` del navegador; por defecto se usa Simple.

La vista Real usa 55 PNG locales (52 valores, dos comodines y reverso). Las ilustraciones proceden de las imágenes aportadas por el usuario; los índices A, J, Q y K se adaptaron a los valores del motor y los cuatro dieces se compusieron con motivos de los naipes originales. No son un escaneo exacto de una baraja Rabino. Los permisos de publicación de las imágenes no han sido verificados. Si un PNG falla, se conserva la vista simple para esa carta.

Validación v1.9: 18 pruebas Node superadas (incluye 100 partidas simuladas). Prueba Chromium superada en 8 tamaños de pantalla para ambas vistas, con imágenes cargadas como datos locales, almacenamiento simulado y Socket.IO simulado. No se ha ejecutado la integración real de red.
