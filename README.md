# MyRiftBox

MyRiftBox is an open-source PWA for tracking a physical Riftbound collection.

MyRiftBox es una PWA de código abierto para llevar tu colección física de Riftbound. Incluye ingreso con Google, progreso por set, carga manual y escaneo de cartas. Desde el detalle de una carta podés agregar copias, quitarlas o registrar una venta.

## Ejecutar en local

Requiere Node.js 24.15 o superior y pnpm 11.25.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Abrí [http://localhost:4173](http://localhost:4173). El servidor puede abrir la pantalla inicial mientras se configura Google.

### Configurar el ingreso con Google

1. Creá un cliente OAuth de tipo **Aplicación web** en Google Cloud y autorizá el URI `http://localhost:4173/api/auth/google/callback`. Si la aplicación de Google está en modo de prueba, agregá tu cuenta como usuario de prueba.
2. Copiá `.env.example` a `.env` y completá `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `GOOGLE_ALLOWED_EMAIL`. El último valor es el correo de la única cuenta habilitada para esta instalación.
3. Reiniciá el servidor y elegí **Continuar con Google**. En producción configurá `APP_ORIGIN` con el origen HTTPS registrado en Google y autorizá ese mismo origen seguido de `/api/auth/google/callback`.

La aplicación usa un cliente web con flujo de autorización en el servidor. [Configuración de OpenID Connect de Google](https://developers.google.com/identity/openid-connect/openid-connect)

### Compilar y probar

```sh
pnpm test
pnpm build
pnpm start
```

Probá la instalación de la PWA con la compilación de producción en un navegador compatible. El service worker guarda la interfaz y los recursos públicos. El acceso al inventario requiere conexión con el servidor.

## Colección y progreso

Cada variante se registra por set, número de coleccionista, idioma y acabado. Inicio cuenta una vez cada número base en un set. Las versiones con sufijo, como `021A`, aportan al mismo número base. Las cartas con numeración especial o por encima del total base se guardan en Colección. La primera versión incluye los cinco sets principales publicados hasta Radiance y Proving Grounds. [Numeración de los sets](https://riftbound.org/learn/sets/all-sets)

El valor estimado suma las referencias manuales en USD. Las copias sin referencia se cuentan aparte. La importación de mazos corresponde a una próxima entrega. [Plan del MVP](docs/requisitos.md)

## Escanear cartas

Al entrar en **Escáner** se abre la cámara y empieza a leer el código de la carta en vivo. Si el navegador pide permiso, aceptalo y encuadrá la carta con buena luz, con el número al pie dentro del marco. La cámara funciona con HTTPS o en localhost. También podés elegir una foto o ingresar el set y el número a mano. La lectura de la imagen se hace en el navegador. Revisá la coincidencia y seleccioná idioma y acabado para ver cuántas copias tenés. Desde el resultado podés agregar copias o confirmar una venta.

El escáner muestra el precio de referencia guardado para la variante. Podés configurar `JUSTTCG_API_KEY` en el servidor de una instalación personal para consultar el catálogo y un precio actual de mercado en USD para Near Mint. Para esa consulta se envía el código de la carta. Buscamos integrar las listas de TCGplayer, incluida Listed Median, cuando haya una fuente autorizada. [API de JustTCG](https://justtcg.com/docs/api/cards) · [Términos de JustTCG](https://justtcg.com/terms)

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

[Convención para commits](AGENTS.md#commits)
