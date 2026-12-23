# Requisitos de MyRiftBox

MyRiftBox es una PWA para llevar tu colección física de Riftbound, consultar precios de referencia y saber qué cartas te faltan para un mazo. El MVP admite cuentas verificadas por Google, con colección privada por persona. La proyección permite que varias personas publiquen cartas a la venta y se contacten por ciudad.

## Actores

| Actor | MVP personal | Proyección |
| --- | --- | --- |
| Coleccionista | Entra con Google, mantiene su inventario, escanea cartas e importa mazos. | Tiene su propia colección privada y puede participar como comprador o vendedor con la misma cuenta. |
| Comprador | | Busca cartas de su zona, consulta sus faltantes y escribe a quien vende. |
| Vendedor | | Publica copias de su inventario, responde mensajes y registra las ventas. |
| Operador | Configura el acceso, mantiene el VPS, verifica las actualizaciones de catálogo y precios y restaura copias de seguridad cuando hace falta. | Opera el servicio y modera publicaciones y reportes. |
| Sistemas externos | Google identifica al usuario. Las fuentes habilitadas entregan catálogo, imágenes y precios. Piltover Archive define uno de los formatos de código de mazo. | Los mismos servicios siguen alimentando la app. |

## MVP personal

### Requisitos funcionales

| ID | Requisito y criterio de aceptación |
| --- | --- |
| M01 | **Ingreso.** Iniciar y cerrar sesión con una cuenta verificada por Google. Cada instalación puede restringir el acceso a correos autorizados. Al volver a entrar desde otro dispositivo, la cuenta recupera su colección y sus mazos. Si la sesión vence o Google devuelve un error, la app permite reintentar. |
| M02 | **Catálogo y colección.** Buscar por nombre o código de la carta y filtrar por set. Elegir la edición y el acabado exactos. La colección muestra la cantidad por variante y permite consultar el detalle desde una pantalla central. |
| M03 | **Movimientos.** Agregar, quitar o marcar como vendida una cantidad entera positiva. Quitar y vender descuentan copias y se registran como motivos diferentes. Cada movimiento registra cuenta, carta, variante, cantidad y fecha. Las salidas piden confirmar la cantidad y quedan limitadas a las copias que el usuario tiene. |
| M04 | **Escáner.** El botón «Escanear» abre la cámara y permite comprobar la coincidencia antes de actuar. El resultado muestra edición, acabado, copias propias y precio de referencia. Desde ahí se puede agregar, quitar o marcar como vendida. Con cero copias, se ofrece agregar. Si hay varias coincidencias se elige una. Si falla la lectura o el permiso de cámara, se ofrece la búsqueda manual. |
| M05 | **Precios.** Mostrar el precio por copia de la variante, en la moneda original y con fuente, métrica y fecha. Se muestra primero Listed Median de TCGplayer cuando una fuente habilitada lo entrega. Desde el detalle y el escáner se accede a las otras referencias disponibles para esa variante, como Market Price, Low, High, Direct Low o Most Recent Sale. Una métrica faltante se marca «Sin dato». Si la variante no tiene referencia, se muestra «Sin precio». La fecha y el estado del dato deben indicar si la sincronización diaria quedó atrasada. |
| M06 | **Valor de colección.** Mostrar en Inicio el valor estimado de las copias con referencia y cuántas quedaron sin valorar. El total usa precios comparables de la misma moneda y métrica. |
| M07 | **Importar y guardar mazo.** Elegir entre lista de texto, código de mazo y enlace a un mazo compartido de Piltover Archive. Mostrar una vista previa con cantidades y coincidencias, avisar sobre líneas inválidas, ambiguas o sin resolver, y confirmar el guardado explícitamente. Se conservan las secciones reconocidas y se muestra qué quedó pendiente si el usuario decide guardar la lista parcialmente resuelta. Un mazo importado por enlace conserva una copia editable de la lista. Se pueden renombrar y eliminar mazos guardados. |
| M08 | **Progreso del mazo.** Mostrar por carta cuántas copias pide el mazo, cuántas tenés y cuántas faltan. El progreso se recalcula después de un movimiento. Por defecto, las impresiones y acabados equivalentes cuentan para jugar. Las runas básicas se agrupan en su sección y pueden cubrirse con copias del mismo dominio de cualquier set. Una impresión exacta pedida en la lista debe quedar visible. Cada mazo consulta la misma colección de forma independiente. |
| M08a | **Exportar mazo.** Copiar o descargar el mazo completo como lista de texto o código compatible. Generar PDF A4 del mazo completo o de los faltantes identificados, con opción de listado compacto o tarjetas proxy por copia. Exportar los faltantes en JPG con una referencia por carta, cantidades y una grilla ajustada de hasta tres por tres por imagen. Los JPG se pueden descargar individualmente o juntos y se pueden compartir como archivos desde el menú del dispositivo cuando es compatible. |
| M09 | **Inicio.** Mostrar el valor estimado y una fila por set del catálogo con una barra de avance, el conteo N/M y el porcentaje a la derecha. N cuenta números de coleccionista distintos del set que posee la cuenta. Varias copias del mismo número cuentan una vez, aunque cambien de idioma o acabado. M es el total de números que se muestran en ese set. El avance se actualiza cuando entra la primera copia de un número o sale la última. Cada fila abre el catálogo del set. La fila inicial «Todas» reúne las impresiones del catálogo y las altas manuales, y muestra un total por impresión. Las impresiones que posee la cuenta tienen borde dorado y cantidad. Las demás tienen borde punteado. |
| M10 | **Navegación y cuenta.** La barra inferior ordena Inicio, Colección, Escáner, Mazos y Más. El escáner ocupa un botón circular elevado. En Más están el perfil con edición de nombre, Configuración y Cerrar sesión. Mapa y Ofertas cerca se muestran como «Próximamente» durante el MVP. |

### Casos de uso del MVP

| Caso | Actor y recorrido | Resultado y desvíos |
| --- | --- | --- |
| CU-M1 Entrar | El coleccionista elige «Continuar con Google» y autoriza la sesión. | Abre Inicio. Si cancela o usa una cuenta que no está habilitada, vuelve al ingreso con un mensaje. |
| CU-M2 Cargar una carta | Busca por nombre o código, elige variante, indica la cantidad y confirma. | La cantidad de esa variante aumenta. Un error de guardado conserva los datos ingresados y permite reintentar. |
| CU-M3 Escanear y operar | Desde «Escanear», apunta a una carta, confirma la coincidencia y ve la referencia y el stock. Elige agregar, quitar o vender. | Cambia el stock una sola vez. Una lectura ambigua abre el selector. Un permiso denegado abre la opción de búsqueda manual. |
| CU-M4 Registrar una salida | Desde el detalle o el resultado del escáner, elige «Quitar» o «Marcar como vendida» y confirma la cantidad. | La colección muestra el saldo nuevo y registra el motivo. Si cambió el stock en otro dispositivo, la app muestra el saldo vigente y pide corregir la cantidad. |
| CU-M5 Importar un mazo | Pega un código o una lista, revisa las cartas, corrige las coincidencias si hace falta y guarda con un nombre. | Aparece el mazo con sus secciones y pendientes. Si el código es incompatible, se ofrece pegar la lista de texto. |
| CU-M6 Ver qué falta | Abre un mazo importado y consulta los faltantes. | Si pide tres copias jugables y tiene dos entre diferentes acabados, muestra «2 de 3» y «Falta 1». Las líneas sin resolver se indican aparte y afectan el estado de completitud. |
| CU-M7 Actualizar referencias | La tarea programada descarga el catálogo o las referencias admitidas, valida los registros y publica la actualización. El operador puede revisar el resultado. | Conserva los datos válidos anteriores ante una falla. Una carta puede seguir agregándose y usándose en mazos aunque falte su precio. |
| CU-M8 Consultar un set | El coleccionista abre Inicio y mira el avance de un set. | Si agrega otra copia de una carta que ya tiene, cambia su cantidad en Colección y el progreso del set queda igual. Si agrega un número nuevo, sube N y se recalcula el porcentaje. |
| CU-M9 Editar el nombre | Desde Más, el coleccionista abre Perfil, edita su nombre de usuario y guarda. | El nombre se actualiza para la cuenta. Si cancela, vuelve al perfil con el valor anterior. |

### Requisitos no funcionales del MVP

- **Experiencia móvil.** Interfaz en español, usable también en escritorio. PWA instalable donde el navegador lo permita. Verificar Chrome en Android y Safari en iPhone, incluidos cámara, permiso denegado, teclado y navegación básica. Mantener controles accesibles, foco visible y estados que puedan leerse sin depender del color.
- **Sesión y privacidad.** HTTPS y autorización en el servidor por cuenta. Las credenciales, copias privadas, inventario y datos del VPS se guardan fuera del repo. El escáner solicita permiso al abrirlo y libera la cámara al salir. La foto se usa para identificar la carta y se descarta al terminar el intento. La decisión de procesarla en el dispositivo o en el servidor depende de la prueba del escáner.
- **Integridad.** Una repetición de la misma operación, por doble toque o reintento, produce un solo movimiento. Las salidas simultáneas nunca dejan un saldo negativo. Guardar un mazo consulta la colección y conserva su saldo actual.
- **Rendimiento y disponibilidad.** Consultar un catálogo y precios sincronizados en el servidor. La pantalla muestra confirmación, carga o error en las operaciones. La sincronización de referencia tiene una frecuencia inicial diaria y conserva el último dato válido si el proveedor falla. El uso inicial requiere conexión para autenticación y cambios de inventario.
- **Operación.** Despliegue con Docker en el VPS, almacenamiento persistente y copias de seguridad verificadas mediante una prueba de restauración. Registrar resultados de sincronizaciones y errores operativos sin incluir credenciales ni fotos. Revisar almacenamiento, memoria y tiempos de respuesta antes de decidir si hace falta mover el servicio.
- **Verificación de precio y escáner.** Antes de dar el MVP por listo, contrastar una muestra de cartas normales, foil, arte alternativo y publicaciones sin precio. Verificar que una identificación incorrecta se pueda corregir y que se muestre la métrica real del proveedor.

## Proyección multiusuario y ventas locales

La primera prueba se hace con una comunidad local. Una misma cuenta puede comprar y vender. El pago y la entrega se coordinan entre las personas. El valor de referencia sigue siendo un dato informativo separado del precio publicado.

### Requisitos funcionales y casos de uso

| ID y caso | Actor y recorrido | Criterio de aceptación |
| --- | --- | --- |
| P01 Configurar perfil local | El usuario elige alias, provincia y ciudad. | La app muestra el alias y la zona elegida en ofertas y conversaciones. Los datos de acceso quedan privados. La ciudad se puede cambiar desde el perfil. |
| P02 Publicar desde el inventario | El vendedor elige una variante propia, cantidad, condición, idioma, precio unitario, moneda y ciudad de entrega. | Quedan públicas las copias elegidas. La cantidad publicada se limita al stock disponible por variante, incluso desde dos dispositivos. El vendedor puede editar, pausar o retirar la oferta. Pausar o retirar una oferta devuelve esas copias a disponibilidad para publicar. |
| P03 Buscar ofertas de la zona | El comprador busca por carta y selecciona ciudad o zona. | Ve ofertas activas, variante, condición, ciudad, cantidad y precio. Cuando no hay resultados se informa qué búsqueda se hizo y se permite cambiar la zona. |
| P04 Buscar lo que falta en un mazo | El comprador abre sus faltantes y selecciona «Ver ofertas cerca». | Ve las ofertas compatibles con sus faltantes y puede consultar cada vendedor. El conteo de cartas propias se mantiene hasta que registre la compra en su inventario. |
| P05 Coordinar por chat | El comprador abre una conversación desde la oferta y envía un mensaje. El vendedor responde. | Ambos ven el contexto de la publicación, el estado actual y los mensajes. Cada conversación se limita a sus participantes, con el acceso de moderación acotado a los reportes. |
| P06 Registrar venta total o parcial | El vendedor confirma cuántas copias vendió. | Se registra una única venta y se actualizan juntos el inventario y la cantidad pública. Una oferta agotada sale de los resultados. Si bajó el stock por fuera de la app, el vendedor debe ajustar primero las copias comprometidas por sus publicaciones. |
| P07 Bloquear y reportar | Un usuario bloquea a otro o reporta una publicación, un perfil o un chat. El moderador recibe el reporte y lo resuelve. | El bloqueo impide nuevos mensajes de la cuenta bloqueada. El moderador puede retirar contenido o limitar la cuenta y registra la decisión con su motivo. |
| P08 Gestionar datos de cuenta | El usuario consulta sus datos, solicita exportarlos o pide cerrar su cuenta. | La exportación incluye datos propios como su inventario. El cierre despublica sus ofertas y se aplica la política de retención y borrado definida para mensajes y reportes. |

### Requisitos no funcionales de la proyección

- **Aislamiento y moderación.** Probar con dos cuentas que colecciones privadas y conversaciones ajenas queden inaccesibles. Limitar tasas de mensajes, publicaciones y reportes para reducir spam. Registrar las acciones administrativas y limitar su acceso.
- **Ubicación.** La búsqueda inicial funciona por localidad seleccionada. Los perfiles y resultados muestran una zona aproximada. Compartir un punto de encuentro queda a elección de los participantes.
- **Fiabilidad.** El cierre de una venta parcial o total actualiza inventario, publicación y movimiento en una sola operación. Un reintento no duplica mensajes ni ventas. Al volver a conectarse se recuperan los mensajes confirmados.
- **Privacidad y permisos.** Antes del piloto, definir retención, términos de compraventa entre particulares, reglas de participación y acceso de moderación. Confirmar que la licencia de precios permite mostrarlos a otras personas y que el uso de los recursos de Riftbound está autorizado. [Política de Riot para Riftbound](https://developer.riotgames.com/docs/riftbound)
- **Medición del piloto.** Observar cuántos mazos tienen faltantes con oferta, cuántas conversaciones se inician y cuántas ventas se registran. Usar el resultado de una comunidad y los datos de operación del VPS para decidir una ampliación.

## Catálogo, códigos y precios

### Identidad y formatos

- Mantener una identidad de carta jugable para comparar mazos y una identidad de impresión para inventario. Edición, número de coleccionista, idioma y acabado pueden identificar copias diferentes. El precio se vincula a la variante que respalda el proveedor. Una coincidencia sin verificar se deja pendiente.
- Adoptar el código documentado por Piltover Archive como primer formato codificado. Para texto, empezar con líneas `cantidad nombre` o `cantidad código` y títulos de sección del formato admitido. Conservar leyenda, campeón elegido, campo de batalla, runas y sideboard cuando la lista distingue esas secciones. Probar con exportaciones reales antes de anunciar compatibilidad con otros sitios. [Especificación de Piltover Archive](https://github.com/Piltover-Archive/RiftboundDeckCodes) · [Ejemplos de listas de Riftbound](https://riftbound.org/learn/decks/sharing-decklists)
- Riot indica que las apps de Riftbound requieren una licencia escrita o una clave específica de la app. Confirmar el acceso al catálogo y arte antes de usar material oficial. Para los recorridos iniciales de Penpot se pueden usar cartas y precios de muestra. [Política de herramientas digitales de Riot](https://developer.riotgames.com/docs/riftbound)

### Fuentes evaluadas

| Fuente | Qué entrega | Qué falta confirmar |
| --- | --- | --- |
| **TCGplayer directo** | La API documenta `midPrice` y `marketPrice`. Listed Median es la mediana de los precios publicados. Market Price usa ventas recientes. | TCGplayer informa que actualmente no otorga nuevos accesos. El acceso existente tiene una licencia limitada al propósito aprobado. [API](https://docs.tcgplayer.com/docs/getting-started) · [Precios](https://docs.tcgplayer.com/reference/pricing_getproductprices-1) · [Métricas](https://help.tcgplayer.com/hc/en-us/articles/222376867-What-do-the-different-price-points-on-TCGplayer-com-mean) · [Términos de API](https://help.tcgplayer.com/hc/en-us/articles/360061115874-TCGplayer-API-Terms-Conditions) |
| **TCGCSV** | Feed público de datos de TCGplayer con `midPrice` documentado como mediana de publicaciones. Se comprobó el feed de Origins el 18/12/2026. Blazing Scorcher devolvió USD 0,20 normal y USD 0,25 foil en `midPrice`, con valores distintos en `marketPrice`. | Es candidato técnico para Listed Median. Su FAQ concede acceso al propio servicio. Queda pendiente comprobar los derechos sobre el dato original para el uso de MyRiftBox y contrastar distintas variantes con la métrica visible en TCGplayer. [Feed de Origins](https://tcgcsv.com/tcgplayer/89/24344/prices) · [Campos](https://tcgcsv.com/docs) · [FAQ](https://tcgcsv.com/faq) |
| **RiftHunt** | API para Riftbound con `mid` y `market` en USD por impresión y acabado, y referencias de Cardmarket en EUR. | Confirmar derechos del dato original y alcance para guardar y mostrar precios. Es una alternativa técnica para la integración, con la misma dependencia de origen si usamos precios de TCGplayer. [API](https://rifthunt.com/api/) · [Términos](https://rifthunt.com/terms/) |
| **JustTCG** | Soporta Riftbound y ofrece una métrica propia de mercado. El plan gratuito se limita al uso personal según sus términos. Los planes pagos permiten mostrar precios a usuarios y guardarlos dentro de la app mientras la suscripción esté activa. | Validar cobertura de las ediciones de interés. Si se usa, mostrar «Precio de mercado · JustTCG». El plan y los permisos de Riot se evalúan por separado. [Juegos](https://justtcg.com/supported-games) · [Términos](https://justtcg.com/terms) · [Uso comercial](https://www.justtcg.com/docs/commercial-use) |
| **Planilla o export autorizado** | Puede servir para una primera carga o actualización si trae el identificador del producto, acabado, métrica, moneda y fecha. El portal de TCGplayer documenta un CSV oficial para vendedores de nivel 4 con Market Price y otras referencias. | Identificar la fuente de la planilla y comprobar qué métrica trae y qué reutilización permite. En una consulta de Power Query alcanza con conocer el origen y unas filas de ejemplo sin credenciales. [CSV oficial para vendedores](https://help.tcgplayer.com/hc/en-us/articles/115002358027-Importing-and-Exporting-CSVs-to-Mass-Update-Prices-and-Quantities) |

TCGplayer exige permiso expreso para extraer datos automáticamente de sus sitios. Los términos de su API también restringen usos y obtención de datos por medio de terceros. Una consulta diaria de Excel puede leer una API, un CSV o una página. La frecuencia por sí sola no establece de dónde salió el dato ni qué uso está autorizado. La vía de scraping directo requiere autorización expresa de TCGplayer. [Condiciones del sitio](https://help.tcgplayer.com/hc/en-us/articles/205004918-Terms-of-Service) · [Condiciones de API](https://help.tcgplayer.com/hc/en-us/articles/360061115874-TCGplayer-API-Terms-Conditions)

**Decisión para el MVP.** Implementar precios con proveedor, fuente de mercado, variante, métrica, moneda y fecha de observación. Validar primero TCGCSV como candidato al dato exacto. Usar JustTCG como alternativa de uso personal si se confirma su cobertura. Conservar el nombre de la métrica efectiva en pantalla. Una actualización puede incorporar un CSV autorizado con el mismo esquema y validaciones.

## Recorridos para Penpot

| Orden | Pantallas y estados |
| --- | --- |
| 1 | Ingreso con Google, Inicio con valor estimado y progreso por set, colección vacía y colección con cartas, buscador y detalle. Precio principal, panel de otras métricas y estados de dato atrasado o sin referencia. |
| 2 | Botón de escaneo, permiso de cámara, reconocimiento, coincidencia ambigua y búsqueda manual. Pantalla de resultado con copias en la colección y confirmación de altas, bajas y ventas. |
| 3 | Lista de mazos, entrada de código o texto, vista previa con filas pendientes y detalle de mazo con «Tenés / Te faltan». |
| 4 | Más, perfil, edición de nombre, configuración y cierre de sesión. Mapa y Ofertas cerca aparecen como próximos lanzamientos. |
| 5 | Concepto de proyección con ciudad en el perfil, publicación desde el inventario, ofertas desde las faltantes del mazo, chat y cierre de venta parcial. |

### Supuestos de trabajo para revisar en el prototipo

- Empezar con cartas sueltas, una cuenta de Google habilitada, uso conectado y despliegue personal en el VPS. La instalación, idioma inicial y sincronización diaria están reflejados en los requisitos.
- Para la prueba comercial, usar provincia y ciudad con retiro acordado por chat. Validar con la primera comunidad si necesita una zona más amplia, varias monedas o encuentros en una tienda adherida.
- La lectura por número de coleccionista, la experiencia de confirmar un acabado y la cobertura de precios se validan con cartas de muestra antes de elegir la integración final.
