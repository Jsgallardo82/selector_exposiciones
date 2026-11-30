# Qué falta para desplegarlo

El código de las tablas ya está en Supabase. El tablero, en cambio, sigue guardando los grupos en el navegador de cada persona. Subir el proyecto a GitHub publica esa versión. Para que el lunes y el martes vean el mismo tablero, hacen falta las cuentas y un alojamiento, y después conectar la página con Supabase.

## 1. Repositorio en GitHub

- Crea un repositorio nuevo y sube esta carpeta.
- El archivo `.env` no se sube: ya está en `.gitignore`. Ahí están la URL del proyecto y la clave pública.
- Las listas de estudiantes tampoco se suben. Siguen en tu carpeta y en la tabla `estudiantes` de Supabase. Fuera del repositorio quedan `js/data.js`, `js/local.js`, `sql/002_estudiantes.sql` y los CSV.
- No hace falta la clave secret para publicar el sitio.

## 2. Tu usuario de administrador en Supabase

En el proyecto de Supabase:

1. Entra a **Authentication** y crea un usuario con tu correo y una contraseña.
2. Si el proyecto pide confirmar el correo, ábrelo y confirma la cuenta.
3. En el **SQL Editor**, ejecuta esto cambiando el correo por el que acabas de crear:

```sql
insert into public.admins (user_id, nombre)
select id, 'Docente'
from auth.users
where email = 'tu-correo@ejemplo.com'
on conflict (user_id) do nothing;
```

Con eso tu correo queda como la única cuenta que administra clases, grupos, notas y presentaciones. Los estudiantes no necesitan usuario en Authentication: entran con la cédula que ya está en la tabla `estudiantes`.

## 3. Dónde publicar la página

La página es HTML, CSS y JavaScript, sin compilación. Estas dos variables tienen que existir en el alojamiento, con los mismos valores del `.env`:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Sirve Netlify, Vercel o Cloudflare Pages. En el panel del alojamiento se pegan esas dos variables. La clave del `.env` es la publishable: puede ir en el sitio público.

GitHub Pages no lee el `.env`. Si lo usas, las dos variables hay que inyectarlas en un paso de publicación.

## 4. Lo que sigue en el código

Todavía no está hecho, y sin esto el sitio publicado no usa las tablas:

- Entrar como administrador con correo y contraseña.
- Entrar como estudiante con la cédula.
- Leer y guardar grupos, cupos, capitán, cierre, notas y la presentación en Supabase.

Cuando eso esté conectado, el enlace del alojamiento es el que se comparte. Cada quien entra con su cuenta y ve la misma información.
