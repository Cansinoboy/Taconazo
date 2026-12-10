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
1. **Transfermarkt** (`data/tm_players.txt`, `data/tm_clubs.txt`): unos 29.000 futbolistas y 1.200 clubes, generados del dataset público
   [transfermarkt-datasets](https://github.com/dcaribou/transfermarkt-datasets) (licencia CC0). Solo se usan las **apariciones en partidos
   oficiales de club** (sin selecciones), así que cumple el criterio "al menos un partido oficial con el primer equipo".
   Limitación: cubre de 2012 a julio de 2026 y sobre todo ligas y copas europeas y competiciones UEFA.
2. **Lista curada** (`data/players.txt`, `data/clubs.txt`): unos 333 futbolistas famosos (desde los 90) con su trayectoria completa, para cubrir
   leyendas y etapas anteriores a 2012 o en ligas no cubiertas (Sudamérica, MLS, Arabia...). Se fusiona con Transfermarkt por nombre.

Para regenerar los datos de Transfermarkt:
```bash
mkdir tmdata && cd tmdata
for f in players appearances games competitions; do curl -LO https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data/$f.csv.gz; done
cd .. && node scripts/import-transfermarkt.js tmdata && npm test
```

## Ampliar la lista curada
`data/clubs.txt`: `id|Nombre|alias;alias|id_transfermarkt`
`data/players.txt`: `Nombre|alias;alias|club1,club2`
Ejecuta `npm test` después de editar: avisa si un club no existe.

## Suposiciones de la v0.1
- Tras una eliminación, la cadena se reinicia: el siguiente dice cualquier futbolista.
- Un nombre que no está en la base de datos no elimina: avisa y puedes reintentar dentro de tus 10 s.
- "Repetir" cuenta por separado futbolistas y clubes ya dichos en toda la partida.
- Si un nombre es ambiguo ("Silva", "Madrid"), se acepta si alguna de las opciones es válida. Al empezar cadena se elige el más conocido.
- Orden de turnos aleatorio. Mínimo 2 jugadores, máximo configurable (6 por defecto).
