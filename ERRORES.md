# Registro de errores y mejoras

Errores encontrados jugando partidas de prueba (bots, simulaciones y navegador en móvil y PC).
Estado: ✅ corregido · ⏳ pendiente · 💬 a decidir con Jordi

## Ronda 1 (10-dic-2026)

| # | Qué pasaba | Estado |
|---|-----------|--------|
| 1 | Al recargar la página o perder la conexión (por ejemplo, al bloquear el móvil) te eliminaban al instante y desaparecías de la lista. | ✅ Ahora tienes 30 s para volver a tu sitio; se marca 📵 mientras tanto. Si te toca y no vuelves, el tiempo te elimina como siempre. |
| 2 | La partida empezaba de golpe: el primer jugador perdía parte de sus 10 s. | ✅ Cuenta atrás de 3 s que dice quién empieza. |
| 3 | En el móvil, el autocorrector podía cambiar los nombres al escribir (por ejemplo, "Pedri" por "Pedrito"). | ✅ Desactivado autocorrector, mayúsculas automáticas y corrector en los campos. |
| 4 | Clubes que no se reconocían por su nombre corto: Brighton, Sassuolo, Zenit, Shakhtar, Brujas, Getafe… | ✅ Alias automáticos con las palabras únicas de cada nombre y alias en español para clubes grandes. |
| 5 | "Real" se interpretaba como un club desconocido ("Real SC") o como la Real Sociedad. | ✅ "Real" ahora acepta el Real Madrid (y si vale otro "Real", también). |
| 6 | Apodos que no funcionaban: "Kun" (Agüero), "Leo" (salía un tal Léo), "Lamine" (salía otro jugador). | ✅ Añadidos. |
| 7 | Faltaban leyendas: Puskás, Eusébio, Platini, Beckenbauer, Zubizarreta, Butragueño, Míchel, Gento, Kempes, Zico… | ✅ Añadidas con sus clubes. |
| 8 | El orden de turnos no era aleatorio de verdad (favorecía a los primeros en entrar). | ✅ Barajado correcto. |
| 9 | Faltaba el icono de la pestaña (error 404 en la consola). | ✅ Icono ⚽. |
| 10 | El creador de la sala a veces no veía el botón "Empezar" hasta que entraba otro jugador. | ✅ Corregido. |

## Comprobado y sin errores
- 30 partidas de bots (≈600 respuestas): nunca dos futbolistas o dos clubes seguidos, ninguna relación falsa, ninguna repetición, siempre hay ganador.
- Nombres duplicados en la sala, sala llena, solo el creador empieza, respuesta fuera de turno.

## Pendiente / a decidir
| # | Tema | Estado |
|---|------|--------|
| A | Tras una eliminación la cadena sigue desde la última respuesta (decisión de Jordi). Solo se reinicia si ya no queda ninguna respuesta posible. | ✅ |
| B | Solo los futbolistas no se pueden repetir; los clubes sí (decisión de Jordi). Como dice el ejemplo de las reglas ("otro club"), no vale repetir el club del que viene el futbolista. | ✅ |
| C | Un nombre no reconocido no elimina: puedes reintentar en tus 10 s (decisión de Jordi). | ✅ |
| D | Los bots a veces dicen futbolistas muy desconocidos de clubes pequeños. | ✅ 13-dic: solo dicen futbolistas con artículo en bastantes Wikipedias |
| E | Avisos de seguridad de npm en 3 librerías. Revisar antes de publicar. | ⏳ |
| F | Datos (informe legal, aprobado por Jordi): la "fama" ya no usa las valoraciones de mercado de Transfermarkt, solo el número de partidos. | ✅ |
| G | Antes de poner anuncios: sustituir los datos de Transfermarkt por Wikidata (CC0) + lista curada y dejar de citar Transfermarkt como fuente. | ✅ 13-dic (ver Ronda datos) |
| H | Posible cambio de nombre del juego (choca con una marca). No tocar nombres hasta que se elija uno. | ⏳ |

## Ronda 2 (10-dic-2026)
| # | Qué pasaba | Estado |
|---|-----------|--------|
| 11 | Faltaban el Santos y el Real Madrid en Robinho. | ✅ |
| 12 | Las reglas de la pantalla de inicio no explicaban las nuevas reglas A, B y C. | ✅ |

## Mejoras
| # | Qué | Estado |
|---|-----|--------|
| M1 | Sugerencias de nombres mientras escribes (idea de Jordi). Desde 2 letras salen 4 nombres encima de la respuesta; al tocar uno se envía. No dan pistas: salen todos los que coinciden, valgan o no para la cadena. | ✅ |

## Notas
- La prueba automática de reconexión fallaba en Windows porque esperaba solo 0,2 s a que se notara la desconexión. Era la prueba, no el juego: ahora espera lo necesario.

## Ronda 3: vista móvil (10-dic)
13. ✅ Con el teclado abierto en el móvil, la caja de respuesta y las sugerencias quedaban tapadas (solo se veía el temporizador). Ahora, cuando el teclado encoge la pantalla, la partida pasa a un modo compacto: temporizador pequeño al lado de la pregunta, sugerencias y caja justo debajo. Probado en 320, 390 y 412 px de ancho; sin desbordes horizontales en ninguna pantalla.
14. ✅ (Jordi) Si el futbolista solo ha jugado en el club del que viene (ej.: Real Madrid > Asensio... si solo hubiera jugado en el Madrid), el siguiente no tenía ningún club posible. Ahora el club se pone solo en la cadena ("Auto") y al siguiente le toca decir otro futbolista de ese club. Test: test/oneclub-check.js.
15. ✅ (Jordi, 11-dic) En la partida no había forma de volver al menú: si te eliminaban tenías que ver la partida entera. Ahora hay un botón "Salir" arriba en la partida. Si sigues vivo, pide un segundo toque ("¿Seguro? Quedarás eliminado") y los demás ven que has abandonado; si ya estás eliminado, sale al momento.

## Ronda datos: Wikidata (13-dic)
16. ✅ Datos de Transfermarkt sustituidos por Wikidata (CC0): de 29.000 a 154.000 futbolistas y de 1.200 a 11.800 clubes, de todas las épocas y continentes. La lista curada se mantiene para apodos y correcciones.
17. ✅ Fama = número de Wikipedias con artículo del futbolista (sugerencias y bots priorizan a los famosos).
18. ✅ Filtros contra errores de Wikidata: fuera filiales (Barça C, Bilbao Athletic...), canteras y selecciones; alias que son el nombre de otro club o futbolista más conocido (había "Real Madrid" como alias de Barracas Central).
19. ✅ Memoria: el servidor gratuito tiene 512 MB; con estos datos usa unos 300 MB.
20. 💬 De los futbolistas con 200+ partidos en Transfermarkt, el 98 % se reconoce. Faltan algunos con el nombre escrito de otra forma o sin artículo en 3 Wikipedias.

## Ronda 4: base de datos de Wikidata (13-dic)
Pruebas: 60 partidas automáticas con bots (1.507 respuestas, ninguna incoherente), unas 250 búsquedas típicas (apellidos, apodos, clubes en español), 46 relaciones conocidas (Messi-Inter Miami, Torres-Sagan Tosu, Butragueño-Celaya…, todas bien) y 4 partidas de práctica en el navegador escribiendo y tocando sugerencias (87 turnos).
16. ✅ "Ronaldinho" en el Real Madrid se aceptaba como Ronaldo Nazário (en Wikidata tiene ese alias). Ahora, si lo escrito es exactamente el nombre de un famoso, solo vale ese. Test: test/names-check.js.
17. ✅ Sugerencias mal ordenadas: "beck" daba Andreas Beck y no Beckham; "cesa" daba Maldini y Rui Costa (por su nombre completo) y no Júlio César; "mes" daba al "Messi turco". Ahora manda el nombre que se ve, y los famosos van delante.
18. ✅ (datos) Alias basura de Wikidata corregidos: fuera alias que llevan el apellido de un famoso mucho más conocido ("messi" en Carlos Ruiz, "Turkish Messi"); palabras genéricas ("Athletic", "United") ya no valen solas como alias de club y los clubes de la lista curada van delante si hay empate; 65 clubes duplicados del mismo país fundidos (Sevilla FC, Santos, Manchester United...); "Football Club" quitado de los nombres ingleses ("Luton Town"); "Heung-min Son" se reconoce en los dos órdenes. Ojo: Juventus (Belice), Athletic Club (Brasil) y Santos FC (Burkina Faso) son clubes distintos de verdad.
19. ✅ (Jordi, 13-dic) Con las sugerencias, el que empieza la cadena podía decir un futbolista que no conoce. Ahora no hay sugerencias para el primer futbolista de la cadena (al empezar la partida o si la cadena se reinicia); sí en el resto de turnos.
