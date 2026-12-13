# Taconazo (v0.8)

Battle royale de fútbol: los jugadores se turnan diciendo **Futbolista → Club → Futbolista → Club…**
Fallo, repetición o 10 s sin responder = eliminado. Gana el último en pie.

## Arrancar en local
```bash
npm install
npm start          # http://localhost:3000
npm test           # comprueba los datos y simula una partida
```
Para probar con amigos en la misma wifi, abrid `http://IP-de-tu-ordenador:3000`.

## Cómo está hecho
- **server.js**: Node.js + Express + Socket.IO. Salas en memoria con código de 5 letras, públicas o privadas, sin registro (solo un nombre).
- **game.js**: reglas de la partida. El servidor controla turnos, temporizador y validación (nadie puede hacer trampas desde el navegador).
- **data.js** + **data/*.txt**: base de datos de futbolistas y clubes. Acepta alias, apellidos, sin tildes y pequeñas erratas.
- **public/**: interfaz web móvil (HTML/CSS/JS sin frameworks).

## De dónde salen los datos
1. **Wikidata** (`data/wd_players.txt`, `data/wd_clubs.txt`, licencia CC0): unos 154.000 futbolistas y 11.800 clubes de todas
   las épocas y países, generados por `scripts/import-wikidata.js`. Un futbolista vale para un club si Wikidata lo tiene como
   miembro del equipo (propiedad P54) y no consta que jugara 0 partidos. Filiales, canteras, selecciones y equipos femeninos
   se excluyen. La **fama** es el número de Wikipedias con artículo del futbolista; se descartan los que tienen menos de 3
   (casi nadie los conoce y no caben en la memoria del servidor gratuito).
2. **Lista curada** (`data/players.txt`, `data/clubs.txt`): unos 350 futbolistas famosos con apodos en español y clubes que falten
   en Wikidata. Se fusiona con Wikidata por nombre si comparten algún club. Los clubes curados enlazan con Wikidata por su id (Q...).

Para regenerar los datos de Wikidata (unos 40 minutos; si se corta, al relanzarlo continúa):
```bash
node scripts/import-wikidata.js && npm test
```
La descarga se guarda en `wikidata-cache/` (borrarla para bajar datos nuevos).

## Ampliar la lista curada
`data/clubs.txt`: `id|Nombre|alias;alias|id de Wikidata (Q...)`
`data/players.txt`: `Nombre|alias;alias|club1,club2`
Ejecuta `npm test` después de editar: avisa si un club no existe.

## Suposiciones de la v0.1
- Tras una eliminación, la cadena se reinicia: el siguiente dice cualquier futbolista.
- Un nombre que no está en la base de datos no elimina: avisa y puedes reintentar dentro de tus 10 s.
- "Repetir" cuenta por separado futbolistas y clubes ya dichos en toda la partida.
- Si un nombre es ambiguo ("Silva", "Madrid"), se acepta si alguna de las opciones es válida. Al empezar cadena se elige el más conocido.
- Orden de turnos aleatorio. Mínimo 2 jugadores, máximo configurable (6 por defecto).
