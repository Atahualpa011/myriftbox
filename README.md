# MyRiftBox

MyRiftBox is an open-source PWA for tracking a physical Riftbound collection.

MyRiftBox es una PWA de código abierto para llevar tu colección física de Riftbound. Incluye ingreso con Google, progreso por set y escaneo de cartas. Las cartas nuevas se agregan desde el escáner. Desde la colección podés sumar o quitar copias de una carta, y desde el escáner también podés registrar una venta.

## Ejecutar en local

Requiere Node.js 24.15 o superior y pnpm 11.25.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Abrí [http://localhost:4173](http://localhost:4173). El servidor puede abrir la pantalla inicial mientras se configura Google.

### Configurar el ingreso con Google

1. Creá un cliente OAuth de tipo **Aplicación web** en Google Cloud y autorizá el URI `http://localhost:4173/api/auth/google/callback`. Para invitar personas fuera de tu organización, configurá una audiencia externa en Google Auth Platform.
2. Copiá `.env.example` a `.env` y completá `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`. Para abrir el ingreso a cualquier cuenta verificada, usá `GOOGLE_ALLOW_ANY_VERIFIED_ACCOUNT=true`. Si preferís restringir esta instalación, configurá `GOOGLE_ALLOWED_EMAIL` y, para sumar más cuentas, `GOOGLE_ALLOWED_EMAILS` con los correos separados por comas. Cada cuenta tiene su propia colección y sus propios mazos.
3. Reiniciá el servidor y elegí **Continuar con Google**. En producción configurá `APP_ORIGIN` con el origen HTTPS registrado en Google y autorizá ese mismo origen seguido de `/api/auth/google/callback`.

La aplicación usa un cliente web con flujo de autorización en el servidor. [Configuración de OpenID Connect de Google](https://developers.google.com/identity/openid-connect/openid-connect)

### Panel de administración

`/admin` se habilita al configurar juntos `ADMIN_GOOGLE_EMAIL` y `ADMIN_GOOGLE_SUB` en el entorno privado del servidor. El segundo valor es el identificador `sub` de la cuenta propietaria ya verificada, disponible como `google_sub` en SQLite. El panel exige un nuevo paso por Google, vence a los 30 minutos y verifica ambos valores en cada consulta.

El panel muestra las cuentas, los leads y los totales de actividad. Cada usuario que completa el ingreso con Google cuenta como lead, excepto la cuenta administradora. Se registra el alta una sola vez y se actualiza el último ingreso al volver a entrar. Las cuentas creadas antes de esta función conservan su fecha de alta como desconocida.

### Compilar y probar

```sh
pnpm test
pnpm build
pnpm start
```

Probá la instalación de la PWA con la compilación de producción en un navegador compatible. El service worker guarda la interfaz y los recursos públicos. El acceso al inventario requiere conexión con el servidor.

## Colección y progreso

Cada variante se registra por set, número de coleccionista, idioma y acabado. Inicio cuenta una vez cada número base en un set. Las versiones con sufijo, como `021A`, aportan al mismo número base. Las cartas con numeración especial o por encima del total base se guardan en Colección. La primera versión incluye los cinco sets principales publicados hasta Radiance y lleva un progreso propio para Proving Grounds: Origins (OGS), el suplemento de Origins incluido en la caja inicial. [Suplemento OGS](https://playriftbound.com/en-us/news/announcements/tournament-rules-january-update/)

Tocá un set en **Inicio** para abrir su catálogo. **Todas** reúne las impresiones del catálogo, incluidas las promos y las cartas guardadas manualmente, y muestra cuántas impresiones distintas tenés. El borde dorado indica que tenés copias de esa impresión. El borde punteado indica que te falta. Podés buscar por nombre o código.

El valor estimado usa Listed Median o Market Price en USD cuando coinciden la impresión, el idioma y el acabado. También suma las referencias de HiMarket convertidas a USD y usa el precio manual cuando falta una cotización. Las copias sin precio se cuentan aparte. [Plan del MVP](docs/requisitos.md)

## Mazos

En **Mazos → Importar mazo** elegí **Lista**, **Código** o **Enlace**. La lista acepta cantidades con nombres o códigos, por ejemplo `3 Blazing Scorcher`, `3 OGN-001` o `3 Blazing Scorcher OGN 1`. Si el export incluye secciones como `Legend`, `Champion`, `MainDeck`, `Runes`, `Battlefields` o `Sideboard`, la vista previa las conserva. Revisá las líneas marcadas antes de guardar. También podés guardar el mazo y corregir esas líneas después desde **Editar mazo**. [Formato de códigos](https://github.com/Piltover-Archive/RiftboundDeckCodes)

**Enlace** acepta mazos públicos o compartidos por enlace de Piltover Archive. La app propone el nombre del mazo y muestra la misma comparación con tu colección. Al guardarlo, conservás una copia editable de la lista tal como estaba al importar. [Visibilidad de mazos en Piltover Archive](https://piltoverarchive.com/help)

El detalle compara cada mazo con tu colección actual. Las impresiones equivalentes cuentan juntas cuando el catálogo las identifica como la misma carta. Cada copia cubre un solo lugar en el mazo y se asigna al principal antes del sideboard. Usá **Faltantes** para ver las cartas que todavía te faltan y **Sin resolver** para revisar las líneas que el catálogo no pudo identificar. Con **Contar runas como obtenidas**, las runas identificadas se dan por cubiertas en el progreso, los filtros y las exportaciones de faltantes. La preferencia se guarda en tu cuenta.

Desde el detalle, **Exportar** prepara el mazo completo o los faltantes en PDF A4. **Listado compacto** muestra cantidades, códigos y secciones. **Proxies A4** imprime una tarjeta identificada como proxy por copia, a 63 × 88 mm, con marcas de corte. Elegí escala 100% al imprimir. El JPG de faltantes reúne hasta nueve cartas distintas con su cantidad por imagen y ajusta la grilla al contenido. Podés incluir todas las faltantes identificadas o seleccionar las que querés pedir. Tocá **Preparar JPG** y después **Compartir** o **Compartir todas** para elegir WhatsApp en el menú de tu celular, si el navegador permite compartir archivos. También podés descargar cada JPG o bajarlos juntos en ZIP. La generación se hace en el navegador con las imágenes habilitadas en tu instalación.

**Lista o código del mazo** permite copiar o descargar el mazo completo como TXT. La lista separa las secciones e incluye las cantidades y códigos conocidos. El código usa el formato de Piltover Archive. Si falta una referencia o una carta queda fuera del formato, la lista sigue disponible. [Formato de códigos](https://github.com/Piltover-Archive/RiftboundDeckCodes)

## Perfil y configuración

En **Más → Perfil** podés cambiar el nombre que muestra la app. En **Más → Configuración** podés elegir el idioma predeterminado al cargar cartas y el orden inicial de la colección. Se guardan con tu cuenta.

En **Colección**, la búsqueda, los filtros y el orden se mantienen al alternar entre **Lista** y **Grilla** o al volver del escáner en la misma sesión. Al volver también recuperás la posición en la lista o grilla. Tu cuenta recuerda la última vista y la usa al abrir MyRiftBox en otro dispositivo.

## Escanear cartas

Al entrar en **Escáner** se abre la cámara y empieza el reconocimiento en vivo. Los tres íconos de abajo permiten escribir el código, volver a la cámara o usar una foto. El lápiz junto al código, arriba de la imagen del resultado, permite corregirlo desde la misma pantalla. Mostrá la carta completa, en vertical u horizontal. El escáner busca sus bordes en toda la vista de la cámara; el marco sirve de guía. Cuando reconoce la carta, muestra su nombre arriba con una tilde y el código y la impresión debajo. Si hay más de una impresión posible, podés elegir la tuya sin perder de vista el nombre de la carta. Si la lectura se agota, podés reintentar, elegir una foto o ingresar el código. La cámara funciona con HTTPS o en localhost. La imagen se procesa en el navegador y la búsqueda envía el código o el nombre leído a tu instancia de MyRiftBox. Seleccioná idioma y acabado para ver cuántas copias tenés. Desde el resultado podés agregar copias o confirmar una venta.

Al agregar copias desde el resultado, vuelve a abrirse el escáner. El catálogo de RiftHunt define los acabados de cada impresión. Si hay uno solo, se completa y queda fijo. Si hay varios, se muestran únicamente los disponibles. Con ambos acabados, el video puede sugerir Foil si detecta reflejos de color al mover la carta. Cuando el catálogo no informa el acabado, podés elegir Normal, Foil u Otro. El servidor valida las altas con la misma regla.

Tu cuenta recuerda el último idioma de lectura que elegiste en el escáner. Los modelos de OCR se cargan cuando hacen falta y la lectura ocurre en el dispositivo. El escáner busca nombres impresos en chino simplificado, chino tradicional, francés y coreano en [OpenRift](https://openrift.app/developers). Para japonés también puede comparar nombres guardados en tu colección y mostrar el texto que logró leer. La comparación de la ilustración está disponible para cualquier idioma. Usá `OPENRIFT_NAMES_ENABLED=false` para desactivar la consulta de nombres a OpenRift.

Promo, Top 8 y Champion son impresiones. Pueden compartir set y número impresos con otras variantes. El escáner busca el sufijo de promo y los sellos legibles, y muestra las coincidencias cuando el código no alcanza para distinguirlas. También comprueba el nombre cuando es legible. Cada impresión seleccionada guarda sus propias copias y su propio precio. [Variantes de RiftHunt](https://rifthunt.com/api/)

### Índice visual y miniaturas

El escáner compara en el dispositivo la ilustración y el color, las zonas del nombre y el número, y el área del coste. Si hay una coincidencia clara, muestra el resultado sin esperar al OCR. Cuando dos impresiones comparten arte, intenta leer el número o el sello y mantiene las opciones si todavía hay dudas. Las cartas que faltan en el índice siguen usando la lectura del código o del nombre. El video compara las huellas guardadas por impresión, incluidos los artes alternativos con referencia disponible. Cuando varias impresiones son visualmente muy parecidas, muestra el nombre y permite elegir el código. Si la lectura rápida falla con un Battlefield o una funda brillante, el escáner vuelve a estimar los bordes y usa principalmente las partes de la carta que siguen visibles. El índice endereza las referencias de Battlefields que vienen de costado. Para leer el nombre de un Battlefield con OCR, el escáner busca un nombre exacto o valida la coincidencia con el código impreso.

Si el reflejo se desplaza al inclinar la carta, el video puede recuperar detalles de dos cuadros consecutivos. Solo combina las imágenes cuando las partes visibles coinciden y vuelve a comprobar el resultado antes de mostrar la carta.

La lectura por texto cruza el nombre y el código con el catálogo. Si el nombre, el set y los dígitos disponibles apuntan a una sola carta, puede recuperar un dígito omitido o mal leído y muestra el nombre del catálogo. Si hay que comprobar un sello de edición, la comprobación sigue después de mostrar la carta.

Para preparar el índice en una instalación personal, descargá los archivos JSON de catálogo y precios de la API de RiftHunt y ejecutá el siguiente comando. El script reutiliza los archivos de referencia y baja los que falten de las fuentes de imágenes compatibles. Las imágenes y el índice quedan en `data/`, fuera del repo. Reiniciá MyRiftBox después de actualizar el índice. [API y exportaciones de RiftHunt](https://rifthunt.com/api/)

```sh
pnpm visual:index --catalog cards.json --prices prices.json --download
```

## Precios de TCGplayer

El escáner y Colección muestran **Listed Median** primero. En el detalle aparecen Market Price, Low, High y Direct Low del acabado seleccionado, además de la fuente y la fecha del precio. Listed Median es la mediana de precios publicados. Market Price se calcula a partir de ventas recientes. [Definiciones de TCGplayer](https://help.tcgplayer.com/hc/en-us/articles/222376867-What-do-the-different-price-points-on-TCGplayer-com-mean)

Con el ingreso de Google configurado, el servidor consulta los precios de RiftHunt a las **00:00 y 12:00 de Argentina**. Hace una consulta inicial si falta la de ese turno, y conserva la última copia válida si la fuente falla. RiftHunt publica sus datos de origen a diario, así que ambas consultas pueden traer los mismos importes. La coincidencia automática usa los productos en inglés de RiftHunt y separa normal de foil. Cuando falta una coincidencia, podés guardar una referencia manual. [API de RiftHunt](https://rifthunt.com/api/) · [Términos de RiftHunt](https://rifthunt.com/terms/)

El escáner y la colección convierten las referencias disponibles de HiMarket a USD usando una tasa estimada de 7,80 HKD por USD. El desplegable conserva los importes originales en HKD. Se redondea por copia a centavos y se usa ese mismo precio en el total. La interfaz usa «Chino» y conserva los códigos internos de cada variante para buscar la referencia. La cotización de una impresión en otro idioma se identifica como referencia y queda aparte del total. Configurá `HIMARKET_ENABLED=false` para desactivar la consulta. [HiMarket (Hong Kong)](https://www.himarket.hk/docs/market-data) · [Banda cambiaria de la HKMA](https://www.hkma.gov.hk/eng/key-functions/money/linked-exchange-rate-system/)

Configurá `RIFTHUNT_ENABLED=false` para deshabilitar las consultas. `JUSTTCG_API_KEY` queda disponible como opción para buscar en el escáner cuando el catálogo de RiftHunt no encuentra una carta. Esa opción muestra el precio de mercado de JustTCG para Near Mint. [API de JustTCG](https://justtcg.com/docs/api/cards)

Para mostrar miniaturas, agregá `--art data/art` al comando del índice. Genera miniaturas WebP de hasta 192 px para la colección e imágenes de hasta 448 px para el resultado del escáner, según la resolución original. Las imágenes quedan fuera del repositorio. Opcionalmente, `--set-art` recibe un JSON que asocia códigos de set (por ejemplo, `OGN`) con archivos de portada autorizados, relativos a ese JSON. La app lee `data/art` junto a la base o en `ART_PATH`. Las imágenes se cargan según se muestran y se guardan siete días en la caché privada del navegador. El índice se descarga comprimido y se revalida al abrir la app.

Inicio muestra en USD el valor estimado junto al progreso de cada set. Al abrir el set podés filtrar por las cartas que tenés o las que te faltan, y ordenar por el valor que aportan todas tus copias de cada impresión. La grilla muestra el precio por unidad cuando hay una cotización, incluso para las cartas que te faltan. Podés abrir la ficha tanto desde el catálogo como desde Colección. La ficha ajusta la imagen a la pantalla y muestra el precio por unidad y total. Para pedir la carta, tocá **Compartir** y elegí WhatsApp en el menú del celular, si tu navegador permite compartir archivos. También podés usar **Descargar JPG**. En Colección, el contador de la ficha permite sumar o quitar una copia por vez.

En cualquier set o en **Todas**, tocá **Seleccionar faltantes**, marcá las cartas y abrí **Exportar JPG**. La selección se conserva al buscar o mostrar más cartas. Cada JPG incluye hasta nueve cartas y se puede descargar o compartir desde el menú del celular. Cuando hay varios JPG, también se pueden compartir juntos o descargar en un ZIP. Todos los JPG usan el arte de mayor resolución disponible y se generan al doble de resolución por lado.

Si abrís el escáner desde un set o **Todas**, usá **Volver a…** o tocá **Inicio** para regresar a ese catálogo. Se conservan la búsqueda, los filtros, el orden y la posición en la grilla durante la sesión, con las cantidades actualizadas.

### Portadas de Inicio

Para preparar las portadas WebP, ejecutá `node scripts/build-set-art.js data/art/sets`. Se usa arte oficial de cada set principal y la ilustración de Annie, Fiery (OGS-001) para Proving Grounds: Origins. En Inicio, **Todas** encabeza la lista, seguida por Legacy con su portada y el aviso **Próximamente**. Los sets publicados aparecen del más nuevo al más antiguo. Para generar solo la portada de Legacy, agregá `LGC` al final del comando. Si usás `ART_PATH`, escribí las portadas en su subdirectorio `sets`. [Fuentes de las portadas](scripts/set-art-sources.json)

## Ejecutar con Docker

```sh
docker build -t myriftbox .
docker volume create myriftbox-data
docker run -d --name myriftbox --restart unless-stopped \
  --env-file .env -e HOST=0.0.0.0 -e DATABASE_PATH=/app/data/myriftbox.sqlite \
  -p 127.0.0.1:4173:4173 -v myriftbox-data:/app/data myriftbox
```

La base SQLite se conserva en el volumen. En un VPS, publicá ese puerto a través del proxy HTTPS y conservá las copias de seguridad del volumen fuera del repo. Los archivos de entorno quedan fuera de Git.

## Licencia

El código y la documentación propia usan [MIT](LICENSE). MyRiftBox es un proyecto no oficial. Las marcas, las fuentes y los recursos de terceros se rigen por sus términos. La compilación incluye las licencias de las fuentes. [Marca de acceso de Google](https://developers.google.com/identity/branding-guidelines)

Las ilustraciones y portadas pertenecen a Riot Games. MyRiftBox es un proyecto de fans independiente que usa recursos de Riot Games bajo su política Legal Jibber Jabber. Riot Games no respalda ni patrocina el proyecto. [Política de Riot Games](https://www.riotgames.com/en/legal)

[Convención para commits](AGENTS.md#commits)
