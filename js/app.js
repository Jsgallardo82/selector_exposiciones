const STORAGE_KEY = "selector-exposiciones-v1";
const SESION_KEY = "selector-exposiciones-sesion";
const UNIRSE_KEY = "selector-exposiciones-unirse";
const ADMIN_CEDULA = window.ADMIN_CEDULA || "1143460794";
const PALETA = ["#1e6b52", "#1d4e89", "#8c4a2f", "#0e7490", "#9a3412", "#3f6212", "#6b3f69", "#8a5a12"];
let listas = typeof CLASES === "undefined" ? [] : CLASES;

const state = {
  claseId: listas[0]?.id || "calixto-lunes",
  cupoNuevo: 6,
  tableros: {},
  respaldoLocal: {},
};

let sesion = null;
let arrastrandoId = null;
let colaRemota = Promise.resolve();
let revision = 0;
let avisoRemoto = "";
let scrollAlFinal = false;
let entregasAbiertas = new Set();
let avisoTimer = 0;
let pestanaAdmin = "kanban";
let grupoKanban = "";

function nuevoId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return `t-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function tokenNuevo() {
  return nuevoId().replace(/-/g, "").slice(0, 10);
}

function tokenValido(valor) {
  return typeof valor === "string" && /^[a-zA-Z0-9_-]{4,40}$/.test(valor);
}

function normalizarCupo(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return 4;
  return Math.min(30, Math.max(1, Math.round(n)));
}

function notaValida(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = Number(String(valor).trim().replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const redondeada = Math.round(n * 10) / 10;
  if (redondeada < 0 || redondeada > 5) return null;
  return redondeada;
}

function textoNota(nota) {
  return nota == null ? "" : Number(nota).toFixed(1);
}

function claseActual() {
  return listas.find((clase) => clase.id === state.claseId) || listas[0] || {
    id: state.claseId,
    etiqueta: "",
    estudiantes: [],
  };
}

function tableroActual() {
  if (!state.tableros[state.claseId]) state.tableros[state.claseId] = { temas: [] };
  return state.tableros[state.claseId];
}

function buscarTema(id) {
  return tableroActual().temas.find((tema) => tema.id === id) || null;
}

function buscarTemaPorToken(token) {
  for (const clase of listas) {
    const temas = state.tableros[clase.id]?.temas || [];
    const tema = temas.find((item) => item.token === token);
    if (tema) return { tema, clase };
  }
  return null;
}

function enlaceDe(tema) {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("grupo", tema.token);
  return url.toString();
}

function escapeHtml(texto) {
  return String(texto)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function ocupacion(tema) {
  return tema.alumnos.length + (tema.capitan ? 1 : 0);
}

function sinAsignar() {
  const ocupados = new Set();
  for (const tema of tableroActual().temas) {
    if (tema.capitan) ocupados.add(tema.capitan);
    for (const id of tema.alumnos) ocupados.add(id);
  }
  return claseActual().estudiantes.filter((estudiante) => !ocupados.has(estudiante.id));
}

function estudiantePorId(id) {
  return claseActual().estudiantes.find((estudiante) => estudiante.id === id) || null;
}

function cedulaLimpia(valor) {
  return String(valor).replace(/\D/g, "");
}

function buscarPorCedula(cedula) {
  for (const clase of listas) {
    const estudiante = clase.estudiantes.find((item) => item.id === cedula);
    if (estudiante) return { estudiante, clase };
  }
  return null;
}

function sanitizar(tableros) {
  const limpio = {};
  const tokens = new Set();
  if (!tableros || typeof tableros !== "object") return limpio;

  for (const clase of listas) {
    const guardado = tableros[clase.id];
    if (!guardado || !Array.isArray(guardado.temas)) continue;

    const validos = new Set(clase.estudiantes.map((estudiante) => estudiante.id));
    const usados = new Set();
    const temas = [];

    for (const tema of guardado.temas) {
      if (!tema || typeof tema.nombre !== "string" || typeof tema.id !== "string") continue;
      let capitan = null;
      if (typeof tema.capitan === "string" && validos.has(tema.capitan) && !usados.has(tema.capitan)) {
        usados.add(tema.capitan);
        capitan = tema.capitan;
      }
      const alumnos = [];
      for (const id of tema.alumnos || []) {
        if (validos.has(id) && !usados.has(id)) {
          usados.add(id);
          alumnos.push(id);
        }
      }
      let token = tokenValido(tema.token) && !tokens.has(tema.token) ? tema.token : tokenNuevo();
      while (tokens.has(token)) token = tokenNuevo();
      tokens.add(token);
      const presentes = new Set(alumnos);
      if (capitan) presentes.add(capitan);
      const notas = {};
      if (tema.notas && typeof tema.notas === "object") {
        for (const id of presentes) {
          const nota = notaValida(tema.notas[id]);
          if (nota != null) notas[id] = nota;
        }
      }
      temas.push({
        id: tema.id,
        token,
        nombre: tema.nombre.trim() || "Sin nombre",
        limite: normalizarCupo(tema.limite),
        color: PALETA.includes(tema.color) ? tema.color : PALETA[temas.length % PALETA.length],
        capitan,
        alumnos,
        cerrado: Boolean(tema.cerrado),
        notaGrupal: notaValida(tema.notaGrupal),
        notas,
        diapositiva: typeof tema.diapositiva === "string" ? tema.diapositiva : null,
        cuadernillo: typeof tema.cuadernillo === "string" ? tema.cuadernillo : null,
        html: typeof tema.html === "string" ? tema.html : null,
      });
    }

    limpio[clase.id] = {
      temas,
      sembrado: Boolean(guardado.sembrado),
      semilla: typeof guardado.semilla === "string" ? guardado.semilla : "",
    };
  }

  return limpio;
}

const SEMILLA = "llenos-v1";

function mezclar(lista, semilla) {
  const copia = lista.slice();
  let estado = semilla >>> 0;
  for (let i = copia.length - 1; i > 0; i -= 1) {
    estado = (Math.imul(estado, 1664525) + 1013904223) >>> 0;
    const j = estado % (i + 1);
    const tmp = copia[i];
    copia[i] = copia[j];
    copia[j] = tmp;
  }
  return copia;
}

function gruposDeClase(clase) {
  const lunes = clase.id === "calixto-lunes";
  const nombres = lunes
    ? ["Ley de Ohm", "Circuitos en serie y paralelo", "Ley de Coulomb", "Campo eléctrico", "Capacitores", "Leyes de Kirchhoff"]
    : ["Resistencia eléctrica", "Potencia eléctrica", "Magnetismo", "Inducción electromagnética", "Circuitos RC"];
  const cupo = lunes ? 6 : 5;
  const ids = mezclar(clase.estudiantes.map((estudiante) => estudiante.id), lunes ? 20261102 : 20261130);
  return nombres.map((nombre, indice) => {
    const trozo = ids.splice(0, cupo);
    return {
      id: `${clase.id}-grupo-${indice + 1}`,
      token: `${lunes ? "lunes" : "martes"}-${indice + 1}`,
      nombre,
      limite: cupo,
      color: PALETA[indice % PALETA.length],
      capitan: trozo[0] || null,
      alumnos: trozo.slice(1),
      cerrado: false,
      notaGrupal: null,
      notas: {},
    };
  });
}

function asegurarGrupos() {
  for (const clase of listas) {
    const tablero = state.tableros[clase.id];
    if (tablero && tablero.semilla === SEMILLA) continue;
    state.tableros[clase.id] = { sembrado: true, semilla: SEMILLA, temas: gruposDeClase(clase) };
  }
}

function cargar() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && typeof data === "object") {
        if (listas.some((clase) => clase.id === data.claseId)) state.claseId = data.claseId;
        state.cupoNuevo = normalizarCupo(data.cupoNuevo);
        const guardado = sanitizar(data.tableros);
        if (usaRemoto()) state.respaldoLocal = guardado;
        else state.tableros = guardado;
      }
    }
  } catch {
    /* Si el navegador bloquea el almacenamiento, el tablero sigue en memoria. */
  }
  if (usaRemoto()) return;
  asegurarGrupos();
  guardar();
}

function guardar() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      claseId: state.claseId,
      cupoNuevo: state.cupoNuevo,
      tableros: state.tableros,
    }));
  } catch {
    /* Sin persistencia la sesión actual igual funciona. */
  }
}

function toast(mensaje) {
  const aviso = document.querySelector("#aviso");
  aviso.textContent = mensaje;
  aviso.classList.add("visible");
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => aviso.classList.remove("visible"), 2800);
}

function pintarCuentas() {
  const libres = sinAsignar().length;
  const total = claseActual().estudiantes.length;
  const temas = tableroActual().temas.length;
  document.querySelector("#cuenta-libres").textContent = String(libres);
  document.querySelector("#de-total").textContent = `de ${total}`;
  if (sesion?.rol === "estudiante") {
    document.title = `Exposiciones · ${claseActual().etiqueta}`;
  }
  document.querySelector("#pista").textContent = sesion?.rol === "estudiante"
    ? "Arrástrate al grupo en el que te quieras anotar."
    : temas === 0
      ? "Añade temas: cada columna es un grupo."
      : `${temas} ${temas === 1 ? "tema" : "temas"} · la columna es el grupo.`;
  pintarNotasEstudiante();
}

function pintarNotasEstudiante() {
  const nodo = document.querySelector("#notas-estudiante");
  if (!nodo) return;
  if (sesion?.rol !== "estudiante") {
    nodo.textContent = "";
    return;
  }
  const grupo = tableroActual().temas.find((tema) => tema.capitan === sesion.cedula || tema.alumnos.includes(sesion.cedula));
  if (!grupo) {
    nodo.textContent = "Todavía no estás en un grupo.";
    return;
  }
  const grupal = grupo.notaGrupal == null ? "sin nota" : grupo.notaGrupal.toFixed(1);
  const propia = grupo.notas?.[sesion.cedula] == null ? "sin nota" : grupo.notas[sesion.cedula].toFixed(1);
  nodo.textContent = `${grupo.nombre} · Nota del grupo ${grupal} · Tu nota ${propia}`;
}

function tarjeta(estudiante, tema, puesto) {
  const capitanFijo = puesto === "capitan" && sesion?.rol !== "admin";
  const ajena = sesion?.rol === "estudiante" && estudiante.id !== sesion.cedula;
  const bloqueado = Boolean(tema?.cerrado && sesion?.rol !== "admin") || capitanFijo || ajena;
  const quitar = tema && !bloqueado
    ? `<button type="button" class="quitar" draggable="false" data-action="quitar" data-alumno="${estudiante.id}" aria-label="Quitar a ${escapeHtml(estudiante.nombre)} del tema">×</button>`
    : "";
  const posicion = typeof puesto === "number" ? `<span class="pos">${puesto}</span>` : "";
  const clase = `${puesto === "capitan" ? "alumno alumno-capitan" : "alumno"}${ajena ? " ajena" : ""}`;
  return `<article class="${clase}" draggable="${bloqueado ? "false" : "true"}" data-alumno="${estudiante.id}" title="Identificación ${estudiante.id}">
    <span class="agarre" aria-hidden="true"></span>
    ${posicion}
    <p class="alumno-nombre">${escapeHtml(estudiante.nombre)}</p>
    ${quitar}
  </article>`;
}

function pintarLista() {
  const lista = document.querySelector("#lista");
  const scroll = lista.scrollTop;
  const libres = sinAsignar();

  lista.closest(".bandeja").classList.toggle("vacia", libres.length === 0);
  lista.innerHTML = libres.length === 0
    ? ""
    : libres.map((estudiante) => tarjeta(estudiante, null)).join("");

  lista.scrollTop = scroll;
}

const ENTREGAS = [
  { tipo: "diapositiva", etiqueta: "Diapositiva", accept: ".ppt,.pptx", extensiones: ["ppt", "pptx"], aviso: "PowerPoint (.ppt o .pptx)." },
  { tipo: "cuadernillo", etiqueta: "Cuadernillo", accept: ".pdf,.doc,.docx", extensiones: ["pdf", "doc", "docx"], aviso: "Word o PDF." },
  { tipo: "html", etiqueta: "Archivo HTML", accept: ".html,.htm,text/html", extensiones: ["html", "htm"], aviso: "Archivo .html." },
];

function htmlEntrega(tema, entrega, puedePublicar) {
  const valor = typeof tema[entrega.tipo] === "string" ? tema[entrega.tipo] : "";
  const esEnlace = valor.startsWith("https://");
  if (!valor && !puedePublicar) return "";
  const actual = !valor
    ? `<p class="detalle">Sin archivo.</p>`
    : esEnlace
      ? `<a class="btn btn-sec btn-chico" href="${escapeHtml(valor)}" target="_blank" rel="noopener">Abrir enlace</a>`
      : `<button type="button" class="btn btn-sec btn-chico" data-action="abrir-presentacion" data-tema="${tema.id}" data-tipo="${entrega.tipo}">Descargar</button>`;
  const publicar = puedePublicar
    ? `<form class="form-presentacion" data-tema="${tema.id}" data-tipo="${entrega.tipo}">
        <input class="enlace-presentacion" type="url" inputmode="url" placeholder="https://enlace" maxlength="500" aria-label="Enlace de ${entrega.etiqueta} de ${escapeHtml(tema.nombre)}">
        <button class="btn btn-sec btn-chico" type="submit">Guardar enlace</button>
      </form>
      <label class="btn btn-sec btn-chico archivo-presentacion">Subir ${entrega.etiqueta.toLowerCase()}
        <input type="file" data-action="subir-presentacion" data-tema="${tema.id}" data-tipo="${entrega.tipo}" accept="${entrega.accept}">
      </label>
      ${valor ? `<button type="button" class="btn btn-sec btn-chico" data-action="quitar-presentacion" data-tema="${tema.id}" data-tipo="${entrega.tipo}">Quitar</button>` : ""}`
    : "";
  return `<div class="entrega">
    <span class="capitan-etiqueta">${entrega.etiqueta}</span>
    ${actual}
    ${valor && !esEnlace ? `<span class="detalle">${escapeHtml(valor.split("/").pop())}</span>` : ""}
    ${puedePublicar ? `<span class="detalle">${entrega.aviso}</span>` : ""}
    ${publicar}
  </div>`;
}

function recordarEntregas() {
  entregasAbiertas = new Set(
    [...document.querySelectorAll("details.entregas[open]")].map((nodo) => nodo.dataset.tema)
  );
}

function htmlPresentacion(tema, puedePublicar, alFinal = false) {
  const bloques = ENTREGAS.map((entrega) => htmlEntrega(tema, entrega, puedePublicar)).filter(Boolean);
  if (bloques.length === 0) return "";
  if (!alFinal) return `<div class="entregas">${bloques.join("")}</div>`;
  const hayArchivo = ENTREGAS.some((entrega) => typeof tema[entrega.tipo] === "string" && tema[entrega.tipo]);
  const abierto = entregasAbiertas.has(tema.id) ? " open" : "";
  return `<details class="entregas entregas-pie" data-tema="${tema.id}"${abierto}>
    <summary class="entregas-toggle${hayArchivo ? " con-archivo" : ""}">Entregas</summary>
    <div class="entregas-lista">${bloques.join("")}</div>
  </details>`;
}

function pintarTablero(tablero, temas) {
  const scrollLeft = tablero.scrollLeft;
  const cuerpos = {};
  tablero.querySelectorAll(".columna").forEach((columna) => {
    cuerpos[columna.dataset.drop] = columna.querySelector(".cuerpo").scrollTop;
  });

  if (temas.length === 0) {
    const admin = sesion?.rol === "admin";
    tablero.innerHTML = admin
      ? `<div class="vacio-tablero">
          <h2>Todavía no hay grupos</h2>
          <p>Créalos en la pestaña Grupos. Cada grupo es una columna de este kanban, con su propio cupo.</p>
        </div>`
      : `<div class="vacio-tablero">
          <h2>Todavía no hay grupos</h2>
          <p>Cuando el profesor los cree, arrástrate al que quieras. El cupo y el cierre los ves en cada columna.</p>
        </div>`;
    tablero.classList.remove("uno");
    return;
  }
  tablero.classList.toggle("uno", temas.length === 1);

  tablero.innerHTML = temas.map((tema) => {
    const total = ocupacion(tema);
    const lleno = total >= tema.limite;
    const excedido = total > tema.limite;
    const admin = sesion?.rol === "admin";
    const soyCapitan = sesion?.rol === "estudiante" && tema.capitan === sesion.cedula;
    const clase = `columna${lleno ? " llena" : ""}${excedido ? " excedida" : ""}${tema.cerrado ? " cerrada" : ""}`;
    const integrantes = tema.alumnos.map((id, indice) => {
      const estudiante = estudiantePorId(id);
      return estudiante ? tarjeta(estudiante, tema, indice + 1) : "";
    }).join("");
    const capitan = tema.capitan ? estudiantePorId(tema.capitan) : null;
    const fichaCapitan = capitan
      ? tarjeta(capitan, tema, "capitan")
      : `<p class="soltar soltar-capitan">${admin ? "Suelta al capitán" : "Lo elige el administrador"}</p>`;
    const hueco = tema.alumnos.length === 0
      ? `<p class="soltar">${tema.cerrado ? "Grupo cerrado" : (admin ? "Suelta integrantes aquí" : "Arrástrate aquí para anotarte")}</p>`
      : "";
    const botonCerrar = admin
      ? `<button type="button" class="btn btn-sec btn-chico" data-action="cerrar" data-tema="${tema.id}" data-cerrado="${tema.cerrado ? "0" : "1"}">${tema.cerrado ? "Abrir grupo" : "Cerrar grupo"}</button>`
      : soyCapitan && !tema.cerrado
        ? `<button type="button" class="btn btn-sec btn-chico" data-action="cerrar" data-tema="${tema.id}" data-cerrado="1">Cerrar grupo</button>`
        : "";
    const marcaCerrado = tema.cerrado ? `<span class="chip-cerrado">Cerrado</span>` : "";
    const zonaCapitan = admin ? ` data-drop="${tema.id}" data-rol="capitan"` : "";

    return `<article class="${clase}" ${tema.cerrado && !admin ? "" : `data-drop="${tema.id}" data-rol="miembro"`} style="--tema:${tema.color}">
      <header class="col-cabeza">
        <input class="nombre-tema" type="text" maxlength="80" value="${escapeHtml(tema.nombre)}" data-tema="${tema.id}" aria-label="Nombre del tema"${admin ? "" : " disabled"}>
        <div class="cupo" title="Integrantes, incluido el capitán, y cupo máximo">
          <span class="ocupacion">${total}</span>
          <span>/</span>
          <input class="cupo-input" type="number" min="1" max="30" value="${tema.limite}" data-tema="${tema.id}" aria-label="Cantidad de alumnos de ${escapeHtml(tema.nombre)}"${admin ? "" : " disabled"}>
          <span class="cupo-leyenda">alumnos</span>
        </div>
        ${admin ? `<button type="button" class="icono" data-action="eliminar" data-tema="${tema.id}" aria-label="Eliminar tema ${escapeHtml(tema.nombre)}">×</button>` : ""}
      </header>
      <p class="aviso-cupo"${excedido ? "" : " hidden"}>El grupo supera el cupo. Quita integrantes o súbelo.</p>
      <div class="cierre-fila">${marcaCerrado}${botonCerrar}</div>
      ${admin ? "" : htmlPresentacion(tema, soyCapitan)}
      <div class="capitan"${zonaCapitan}>
        <span class="capitan-etiqueta">Capitán</span>
        ${fichaCapitan}
      </div>
      <div class="cuerpo">${integrantes}${hueco}</div>
      ${admin ? htmlPresentacion(tema, true, true) : ""}
    </article>`;
  }).join("");

  if (scrollAlFinal) {
    tablero.scrollLeft = tablero.scrollWidth;
    scrollAlFinal = false;
  } else {
    tablero.scrollLeft = scrollLeft;
  }

  tablero.querySelectorAll(".columna").forEach((columna) => {
    const previo = cuerpos[columna.dataset.drop];
    if (previo != null) columna.querySelector(".cuerpo").scrollTop = previo;
  });
}

function render() {
  const cupo = document.querySelector("#cupo-nuevo");
  if (document.activeElement !== cupo) cupo.value = state.cupoNuevo;
  if (sesion?.rol === "admin") {
    document.querySelector("#tablero").replaceChildren();
    pintarAdmin();
    return;
  }
  document.querySelector("#admin-tablero").replaceChildren();
  document.querySelector("#admin-lista").replaceChildren();
  pintarLista();
  pintarTablero(document.querySelector("#tablero"), tableroActual().temas);
  pintarCuentas();
}

function opcionesClase(idSeleccionado) {
  return listas.map((item) => {
    const marca = item.id === idSeleccionado ? " selected" : "";
    return `<option value="${item.id}"${marca}>${escapeHtml(item.etiqueta)} (${item.estudiantes.length})</option>`;
  }).join("");
}

function aplicarPestana() {
  document.querySelectorAll("[data-pestana]").forEach((boton) => {
    boton.setAttribute("aria-selected", String(boton.dataset.pestana === pestanaAdmin));
  });
  document.querySelector("#panel-resumen").hidden = pestanaAdmin !== "resumen";
  document.querySelector("#panel-grupos").hidden = pestanaAdmin !== "grupos";
  document.querySelector("#panel-kanban").hidden = pestanaAdmin !== "kanban";
}

function pintarAdmin() {
  recordarEntregas();
  const clase = claseActual();
  const temas = tableroActual().temas;
  const libres = sinAsignar();
  const conCapitan = temas.filter((tema) => tema.capitan).length;
  const anotados = clase.estudiantes.length - libres.length;
  const cupo = document.querySelector("#admin-cupo");
  if (document.activeElement !== cupo) cupo.value = state.cupoNuevo;
  document.querySelector("#admin-clase").value = state.claseId;
  aplicarPestana();

  const cerrados = temas.filter((tema) => tema.cerrado).length;
  document.querySelector("#admin-resumen").innerHTML = [
    ["Estudiantes", clase.estudiantes.length],
    ["Anotados", anotados],
    ["Sin grupo", libres.length],
    ["Grupos", temas.length],
    ["Con capitán", conCapitan],
    ["Cerrados", cerrados],
  ].map(([etiqueta, valor]) => `<article class="dato"><strong>${valor}</strong><span>${etiqueta}</span></article>`).join("");

  document.querySelector("#admin-lista-resumen").innerHTML = temas.length === 0
    ? `<p class="vacio">Esta clase todavía no tiene grupos.</p>`
    : `<ul class="lista-resumen">${temas.map((tema) => {
      const capitan = tema.capitan ? estudiantePorId(tema.capitan) : null;
      return `<li>
        <strong>${escapeHtml(tema.nombre)}</strong>
        <span>${ocupacion(tema)} / ${tema.limite} · grupal ${tema.notaGrupal == null ? "—" : tema.notaGrupal.toFixed(1)}</span>
        <span>${capitan ? `Capitán: ${escapeHtml(capitan.nombre)}` : "Sin capitán"}</span>
        <span>${tema.cerrado ? "Cerrado" : "Abierto"}</span>
      </li>`;
    }).join("")}</ul>`;

  const opciones = temas.map((tema) => {
    const nombre = escapeHtml(tema.nombre);
    return `<option value="miembro:${tema.id}">${nombre}</option><option value="capitan:${tema.id}">${nombre} · capitán</option>`;
  }).join("");

  document.querySelector("#admin-libres").innerHTML = libres.length === 0
    ? `<p class="vacio">Todos tienen grupo.</p>`
    : libres.map((estudiante) => `<article class="admin-persona">
        <p class="alumno-nombre">${escapeHtml(estudiante.nombre)}</p>
        <select data-action="asignar" data-alumno="${estudiante.id}" aria-label="Asignar a ${escapeHtml(estudiante.nombre)}" ${temas.length ? "" : "disabled"}>
          <option value="">Asignar…</option>
          ${opciones}
        </select>
      </article>`).join("");

  document.querySelector("#admin-grupos").innerHTML = temas.length === 0
    ? `<p class="vacio">Esta clase no tiene grupos. Escribe el nombre arriba y pulsa Crear grupo.</p>`
    : temas.map((tema) => {
      const total = ocupacion(tema);
      const excedido = total > tema.limite;
      const capitan = tema.capitan ? estudiantePorId(tema.capitan) : null;
      const campoNota = (estudiante) => `<label class="nota-individual">Nota
          <input class="nota-input" type="number" min="0" max="5" step="0.1" inputmode="decimal" data-nota="alumno" data-tema="${tema.id}" data-alumno="${estudiante.id}" value="${textoNota(tema.notas?.[estudiante.id])}" placeholder="0.0" aria-label="Nota individual de ${escapeHtml(estudiante.nombre)}">
        </label>`;
      const filaCapitan = capitan
        ? `<article class="admin-persona">
            <p class="alumno-nombre">${escapeHtml(capitan.nombre)}</p>
            <span class="acciones-persona">
              ${campoNota(capitan)}
              <button type="button" class="btn btn-sec btn-chico" data-action="quitar" data-alumno="${capitan.id}">Quitar</button>
            </span>
          </article>`
        : `<p class="detalle">Sin capitán</p>`;
      const filas = tema.alumnos.map((id) => {
        const estudiante = estudiantePorId(id);
        if (!estudiante) return "";
        return `<article class="admin-persona">
          <p class="alumno-nombre">${escapeHtml(estudiante.nombre)}</p>
          <span class="acciones-persona">
            ${campoNota(estudiante)}
            <button type="button" class="btn btn-sec btn-chico" data-action="capitan" data-alumno="${estudiante.id}" data-tema="${tema.id}">Hacer capitán</button>
            <button type="button" class="btn btn-sec btn-chico" data-action="quitar" data-alumno="${estudiante.id}">Quitar</button>
          </span>
        </article>`;
      }).join("");
      return `<article class="grupo${excedido ? " excedida" : ""}${tema.cerrado ? " cerrada" : ""}" style="--tema:${tema.color}">
        <header class="col-cabeza">
          <input class="nombre-tema" type="text" maxlength="80" value="${escapeHtml(tema.nombre)}" data-tema="${tema.id}" aria-label="Nombre del grupo">
          <div class="cupo" title="Cantidad de alumnos del tema, incluido el capitán">
            <span class="ocupacion">${total}</span>
            <span>/</span>
            <input class="cupo-input" type="number" min="1" max="30" value="${tema.limite}" data-tema="${tema.id}" aria-label="Cantidad de alumnos de ${escapeHtml(tema.nombre)}">
            <span class="cupo-leyenda">alumnos</span>
          </div>
          <button type="button" class="icono" data-action="eliminar" data-tema="${tema.id}" aria-label="Eliminar grupo ${escapeHtml(tema.nombre)}">×</button>
        </header>
        <p class="aviso-cupo"${excedido ? "" : " hidden"}>El grupo supera la cantidad de alumnos.</p>
        <div class="cierre-fila">
          ${tema.cerrado ? `<span class="chip-cerrado">Cerrado</span>` : `<span class="estado-grupo">Abierto</span>`}
          <button type="button" class="btn btn-sec btn-chico" data-action="cerrar" data-tema="${tema.id}" data-cerrado="${tema.cerrado ? "0" : "1"}">${tema.cerrado ? "Abrir grupo" : "Cerrar grupo"}</button>
        </div>
        <label class="nota-grupal">Nota grupal
          <input class="nota-input" type="number" min="0" max="5" step="0.1" inputmode="decimal" data-nota="grupo" data-tema="${tema.id}" value="${textoNota(tema.notaGrupal)}" placeholder="0.0" aria-label="Nota grupal de ${escapeHtml(tema.nombre)}">
        </label>
        <p class="capitan-etiqueta">Capitán</p>
        ${filaCapitan}
        <p class="capitan-etiqueta">Integrantes</p>
        ${filas || `<p class="detalle">Nadie más en el grupo.</p>`}
        ${htmlPresentacion(tema, true, true)}
      </article>`;
    }).join("");

  const ver = document.querySelector("#admin-ver-grupo");
  if (!temas.some((tema) => tema.id === grupoKanban)) grupoKanban = "";
  ver.innerHTML = `<option value="">Todos los grupos</option>${temas.map((tema) => {
    const marca = tema.id === grupoKanban ? " selected" : "";
    return `<option value="${tema.id}"${marca}>${escapeHtml(tema.nombre)}</option>`;
  }).join("")}`;
  ver.value = grupoKanban;

  const visibles = grupoKanban ? temas.filter((tema) => tema.id === grupoKanban) : temas;
  document.querySelector("#admin-cuenta-libres").textContent = String(libres.length);
  const lista = document.querySelector("#admin-lista");
  const scroll = lista.scrollTop;
  lista.closest(".bandeja").classList.toggle("vacia", libres.length === 0);
  lista.innerHTML = libres.length === 0
    ? ""
    : libres.map((estudiante) => tarjeta(estudiante, null)).join("");
  lista.scrollTop = scroll;
  pintarTablero(document.querySelector("#admin-tablero"), visibles);
}

function guardarSesion() {
  if (!sesion) {
    sessionStorage.removeItem(SESION_KEY);
    return;
  }
  sessionStorage.setItem(SESION_KEY, JSON.stringify(sesion));
}

function leerSesion() {
  try {
    const data = JSON.parse(sessionStorage.getItem(SESION_KEY) || "null");
    if (!data || (data.rol !== "admin" && data.rol !== "estudiante")) return null;
    if (data.rol === "admin" && data.cedula !== ADMIN_CEDULA) return null;
    if (data.rol === "estudiante" && !buscarPorCedula(data.cedula)) return null;
    return data;
  } catch {
    return null;
  }
}

function aplicarSesion() {
  document.querySelector("#ingreso").hidden = Boolean(sesion);
  document.querySelector("#vista-estudiante").hidden = sesion?.rol !== "estudiante";
  document.querySelector("#vista-admin").hidden = sesion?.rol !== "admin";
  const selector = document.querySelector("#clase");
  if (sesion?.rol === "estudiante") {
    const propio = buscarPorCedula(sesion.cedula);
    state.claseId = propio.clase.id;
    selector.value = state.claseId;
    selector.disabled = true;
    document.querySelector("#sesion-estudiante").textContent = propio.estudiante.nombre;
    document.title = `Exposiciones · ${propio.estudiante.nombre}`;
  } else {
    selector.disabled = false;
    document.querySelector("#sesion-estudiante").textContent = "";
  }
  if (sesion?.rol === "admin") {
    document.title = "Exposiciones · Administración";
    document.querySelector("#admin-clase").value = state.claseId;
  }
  if (!sesion) document.title = "Exposiciones";
  render();
  if (usaRemoto()) sincronizarTablero();
  else anotarDesdeEnlace();
}

function guardarEnlacePendiente() {
  const token = new URLSearchParams(location.search).get("grupo");
  if (tokenValido(token)) sessionStorage.setItem(UNIRSE_KEY, token);
}

function limpiarEnlace() {
  sessionStorage.removeItem(UNIRSE_KEY);
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has("grupo")) return;
    url.searchParams.delete("grupo");
    const consulta = url.searchParams.toString();
    history.replaceState(null, "", url.pathname + (consulta ? `?${consulta}` : "") + url.hash);
  } catch {
    /* En file:// el historial a veces no deja reemplazar la dirección. */
  }
}

function anotarDesdeEnlace() {
  const token = sessionStorage.getItem(UNIRSE_KEY);
  if (!token || !sesion) return;
  const hallado = buscarTemaPorToken(token);
  if (!hallado) {
    limpiarEnlace();
    toast("Ese enlace de grupo ya no existe.");
    return;
  }
  if (sesion.rol === "admin") {
    limpiarEnlace();
    toast(`Enlace de «${hallado.tema.nombre}». Para anotarse hay que entrar con la cédula del estudiante.`);
    return;
  }
  const propio = buscarPorCedula(sesion.cedula);
  if (hallado.clase.id !== propio.clase.id) {
    limpiarEnlace();
    toast(`Ese grupo es de ${hallado.clase.etiqueta}. Esta cuenta es de ${propio.clase.etiqueta}.`);
    return;
  }
  const tema = hallado.tema;
  const id = propio.estudiante.id;
  if (tema.cerrado) {
    limpiarEnlace();
    toast(`«${tema.nombre}» está cerrado.`);
    return;
  }
  if (tema.capitan === id || tema.alumnos.includes(id)) {
    limpiarEnlace();
    toast(`Ya estás en «${tema.nombre}».`);
    return;
  }
  if (ocupacion(tema) >= tema.limite) {
    limpiarEnlace();
    cupoLleno(tema);
    return;
  }
  limpiarEnlace();
  mover(id, tema.id, "miembro");
  toast(`Quedaste anotado en «${tema.nombre}».`);
}

function copiarEnlace(url, boton) {
  const campo = boton.closest(".enlace-grupo")?.querySelector("input");
  if (campo) {
    campo.focus();
    campo.select();
  }
  const hecho = () => toast("Enlace copiado.");
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(hecho).catch(() => {
      toast("Selecciona el enlace y cópialo.");
    });
    return;
  }
  toast("Selecciona el enlace y cópialo.");
}

function cabecerasSupabase() {
  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return null;
  return {
    apikey: window.SUPABASE_ANON_KEY,
    Authorization: `Bearer ${window.SUPABASE_ANON_KEY}`,
  };
}

function usaRemoto() {
  return Boolean(window.SUPABASE_URL && window.SUPABASE_ANON_KEY);
}

function encolar(trabajo) {
  const siguiente = colaRemota.then(trabajo, trabajo);
  colaRemota = siguiente.then(() => {}, () => {});
  return siguiente;
}

async function rpc(nombre, args) {
  const cabeceras = cabecerasSupabase();
  if (!cabeceras) throw new Error("Sin conexión con Supabase.");
  const respuesta = await fetch(`${window.SUPABASE_URL}/rest/v1/rpc/${nombre}`, {
    method: "POST",
    headers: { ...cabeceras, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const texto = await respuesta.text();
  if (!respuesta.ok) {
    let mensaje = "No se pudo guardar en la clase.";
    try {
      const cuerpo = JSON.parse(texto);
      if (cuerpo.code === "PGRST202") mensaje = "Falta activar el tablero en Supabase. Ejecuta sql/004_tablero.sql.";
      else if (cuerpo.message) mensaje = cuerpo.message;
    } catch {
      /* La respuesta no vino en JSON. */
    }
    throw new Error(mensaje);
  }
  return texto ? JSON.parse(texto) : null;
}

function temaDesdeRemoto(item) {
  const notas = {};
  if (item.notas && typeof item.notas === "object") {
    for (const [id, valor] of Object.entries(item.notas)) {
      const nota = Number(valor);
      if (Number.isFinite(nota)) notas[id] = nota;
    }
  }
  const grupal = item.nota_grupal == null ? null : Number(item.nota_grupal);
  return {
    id: item.id,
    token: item.token,
    nombre: item.nombre,
    limite: normalizarCupo(item.limite),
    color: item.color || PALETA[0],
    capitan: item.capitan || null,
    alumnos: Array.isArray(item.alumnos) ? item.alumnos.filter(Boolean) : [],
    cerrado: Boolean(item.cerrado),
    notaGrupal: Number.isFinite(grupal) ? grupal : null,
    notas,
    diapositiva: typeof item.diapositiva === "string" ? item.diapositiva : null,
    cuadernillo: typeof item.cuadernillo === "string" ? item.cuadernillo : null,
    html: typeof item.html === "string" ? item.html : null,
  };
}

function serializarTema(tema) {
  return {
    id: tema.id,
    token: tema.token,
    nombre: tema.nombre,
    limite: tema.limite,
    color: tema.color,
    cerrado: Boolean(tema.cerrado),
    nota_grupal: tema.notaGrupal,
    capitan: tema.capitan,
    alumnos: tema.alumnos,
    notas: tema.notas || {},
  };
}

function mostrarRespaldoLocal() {
  if (sesion?.rol !== "admin" || !state.respaldoLocal) return;
  for (const [id, tablero] of Object.entries(state.respaldoLocal)) {
    if (!state.tableros[id]?.temas?.length && tablero?.temas?.length) {
      state.tableros[id] = tablero;
    }
  }
  render();
}

function temasLocales(claseId) {
  const actual = state.tableros[claseId]?.temas || [];
  const respaldo = state.respaldoLocal?.[claseId]?.temas || [];
  return actual.length >= respaldo.length ? actual : respaldo;
}

async function publicarClasesVacias(visto) {
  if (sesion?.rol !== "admin") return;
  for (const clase of listas) {
    if (visto !== revision) return;
    const remoto = await rpc("tablero", { p_cedula: sesion.cedula, p_clase: clase.id });
    if (!Array.isArray(remoto) || remoto.length > 0) continue;
    const temas = temasLocales(clase.id);
    if (!temas.length) continue;
    await rpc("importar_grupos", {
      p_cedula: sesion.cedula,
      p_clase: clase.id,
      p_grupos: temas.map(serializarTema),
    });
    if (state.respaldoLocal) delete state.respaldoLocal[clase.id];
  }
}

async function traerTablero() {
  if (!usaRemoto() || !sesion) return;
  const visto = revision;
  const claseId = state.claseId;
  await publicarClasesVacias(visto);
  if (visto !== revision || claseId !== state.claseId) return;
  let remoto = await rpc("tablero", { p_cedula: sesion.cedula, p_clase: claseId });
  if (visto !== revision || claseId !== state.claseId) return;
  if (!Array.isArray(remoto)) remoto = [];
  const temas = remoto.map(temaDesdeRemoto);
  if (sesion.rol === "admin" && temas.length === 0 && temasLocales(claseId).length > 0) {
    mostrarRespaldoLocal();
    return;
  }
  const previo = state.tableros[claseId]?.temas || [];
  if (JSON.stringify(previo) === JSON.stringify(temas)) return;
  state.tableros[claseId] = {
    temas,
    sembrado: true,
    semilla: "remoto",
  };
  guardar();
  render();
}

function sincronizarTablero() {
  if (!usaRemoto() || !sesion) return Promise.resolve();
  return encolar(async () => {
    try {
      await traerTablero();
      avisoRemoto = "";
    } catch (error) {
      mostrarRespaldoLocal();
      if (avisoRemoto !== error.message) {
        avisoRemoto = error.message;
        toast(error.message);
      }
    }
  });
}

function persistirRemoto(trabajo) {
  if (!usaRemoto() || !sesion) return;
  revision += 1;
  encolar(async () => {
    try {
      await trabajo();
    } catch (error) {
      toast(error.message);
      try {
        await traerTablero();
      } catch {
        mostrarRespaldoLocal();
      }
    }
  });
}

async function cargarDesdeSupabase() {
  const cabeceras = cabecerasSupabase();
  if (!cabeceras) return;
  try {
    const [clasesRes, estudiantesRes] = await Promise.all([
      fetch(`${window.SUPABASE_URL}/rest/v1/clases?select=id,etiqueta&order=id`, { headers: cabeceras }),
      fetch(`${window.SUPABASE_URL}/rest/v1/estudiantes?select=cedula,nombre,clase_id&order=nombre`, { headers: cabeceras }),
    ]);
    if (!clasesRes.ok || !estudiantesRes.ok) return;
    const clases = await clasesRes.json();
    const estudiantes = await estudiantesRes.json();
    if (!Array.isArray(clases) || clases.length === 0 || !Array.isArray(estudiantes)) return;
    listas = clases.map((clase) => ({
      id: clase.id,
      etiqueta: clase.etiqueta,
      estudiantes: estudiantes
        .filter((item) => item.clase_id === clase.id)
        .map((item) => ({ id: item.cedula, nombre: item.nombre })),
    }));
    if (!listas.some((clase) => clase.id === state.claseId)) state.claseId = listas[0].id;
  } catch {
    /* La página sigue con las listas locales si la red falla. */
  }
}

async function esAdminRemoto(cedula) {
  const cabeceras = cabecerasSupabase();
  if (!cabeceras) return false;
  try {
    const respuesta = await fetch(`${window.SUPABASE_URL}/rest/v1/rpc/soy_admin`, {
      method: "POST",
      headers: { ...cabeceras, "Content-Type": "application/json" },
      body: JSON.stringify({ p_cedula: cedula }),
    });
    if (!respuesta.ok) return false;
    return Boolean(await respuesta.json());
  } catch {
    return false;
  }
}

async function entrar(cedula) {
  const error = document.querySelector("#error-ingreso");
  error.hidden = true;
  if (cedula === ADMIN_CEDULA || await esAdminRemoto(cedula)) {
    sesion = { rol: "admin", cedula };
  } else {
    const propio = buscarPorCedula(cedula);
    if (!propio) {
      error.textContent = "Esa cédula no está en las listas.";
      error.hidden = false;
      return;
    }
    sesion = { rol: "estudiante", cedula };
    state.claseId = propio.clase.id;
  }
  guardarSesion();
  guardar();
  aplicarSesion();
}

function salir() {
  sesion = null;
  guardarSesion();
  aplicarSesion();
  document.querySelector("#cedula").value = "";
  document.querySelector("#cedula").focus();
}

function cupoLleno(destino) {
  const nombre = destino.nombre.trim() || "Este tema";
  toast(`«${nombre}» ya tiene ${destino.limite} ${destino.limite === 1 ? "integrante" : "integrantes"}.`);
  const columna = document.querySelector(`.columna[data-drop="${CSS.escape(destino.id)}"]`);
  if (columna) {
    columna.classList.remove("temblor");
    void columna.offsetWidth;
    columna.classList.add("temblor");
  }
}

function quitarDeTodos(alumnoId) {
  for (const tema of tableroActual().temas) {
    if (tema.capitan === alumnoId) tema.capitan = null;
    tema.alumnos = tema.alumnos.filter((id) => id !== alumnoId);
  }
}

function mover(alumnoId, temaId, rol = "miembro") {
  if (!estudiantePorId(alumnoId)) return;
  const destino = temaId ? buscarTema(temaId) : null;
  if (temaId && !destino) return;

  if (rol === "capitan" && sesion?.rol !== "admin") {
    toast("El capitán lo elige el administrador.");
    return;
  }

  const yaCapitan = Boolean(destino && destino.capitan === alumnoId);
  const yaMiembro = Boolean(destino && destino.alumnos.includes(alumnoId));
  if (rol === "capitan" && yaCapitan) return;
  if (rol !== "capitan" && yaMiembro) return;

  if (sesion?.rol === "estudiante" && alumnoId !== sesion.cedula) {
    toast("Solo puedes anotarte tú.");
    return;
  }

  if (sesion?.rol !== "admin") {
    const origen = tableroActual().temas.find((tema) => tema.capitan === alumnoId || tema.alumnos.includes(alumnoId));
    if (origen?.cerrado || destino?.cerrado) {
      toast(`«${(destino?.cerrado ? destino : origen).nombre}» está cerrado.`);
      return;
    }
  }

  if (destino && !yaCapitan && !yaMiembro && ocupacion(destino) >= destino.limite) {
    cupoLleno(destino);
    return;
  }

  const capitanPrevio = destino && rol === "capitan" ? destino.capitan : null;
  quitarDeTodos(alumnoId);
  if (!destino) {
    guardar();
    render();
    persistirMovimiento(alumnoId, null);
    return;
  }

  if (rol === "capitan") {
    if (capitanPrevio && capitanPrevio !== alumnoId && !destino.alumnos.includes(capitanPrevio)) {
      destino.alumnos.unshift(capitanPrevio);
    }
    destino.capitan = alumnoId;
  } else {
    destino.alumnos.push(alumnoId);
  }
  guardar();
  render();
  persistirMovimiento(alumnoId, destino.id, rol);
}

function persistirMovimiento(alumnoId, destinoId, rol = "integrante") {
  persistirRemoto(() => rpc("mover_persona", {
    p_actor: sesion.cedula,
    p_alumno: alumnoId,
    p_grupo: destinoId,
    p_rol: rol === "capitan" ? "capitan" : "integrante",
  }));
}

const MIME_PRESENTACION = {
  pdf: "application/pdf",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  html: "text/html",
  htm: "text/html",
};

function entregaPorTipo(tipo) {
  return ENTREGAS.find((entrega) => entrega.tipo === tipo) || null;
}

function publicarEnlace(tema, tipo, valor) {
  const entrega = entregaPorTipo(tipo);
  if (!tema || !sesion || !entrega) return;
  const enlace = valor.trim();
  if (enlace && !enlace.startsWith("https://")) {
    toast("El enlace tiene que empezar por https://");
    return;
  }
  persistirRemoto(async () => {
    await rpc("publicar_presentacion_cedula", {
      p_cedula: sesion.cedula,
      p_grupo: tema.id,
      p_tipo: entrega.tipo,
      p_valor: enlace || null,
    });
    toast(enlace ? `Se guardó la entrega de ${entrega.etiqueta.toLowerCase()}.` : `Se quitó la entrega de ${entrega.etiqueta.toLowerCase()}.`);
    await traerTablero();
  });
}

function subirArchivoPresentacion(tema, tipo, archivo) {
  const entrega = entregaPorTipo(tipo);
  if (!tema || !sesion || !entrega || !archivo) return;
  const extension = (archivo.name.split(".").pop() || "").toLowerCase();
  if (!entrega.extensiones.includes(extension)) {
    toast(entrega.aviso);
    return;
  }
  if (archivo.size > 20 * 1024 * 1024) {
    toast("El archivo puede pesar hasta 20 MB.");
    return;
  }
  persistirRemoto(async () => {
    const ruta = await rpc("reservar_subida", {
      p_cedula: sesion.cedula,
      p_grupo: tema.id,
      p_tipo: entrega.tipo,
      p_nombre: archivo.name,
    });
    const respuesta = await fetch(`${window.SUPABASE_URL}/storage/v1/object/presentaciones/${encodeURI(ruta)}`, {
      method: "POST",
      headers: {
        ...cabecerasSupabase(),
        "Content-Type": MIME_PRESENTACION[extension],
        "x-upsert": "true",
      },
      body: archivo,
    });
    if (!respuesta.ok) {
      let mensaje = "No se pudo subir el archivo.";
      try {
        mensaje = (await respuesta.json()).message || mensaje;
      } catch {
        /* La respuesta no vino en JSON. */
      }
      throw new Error(mensaje);
    }
    await rpc("publicar_presentacion_cedula", {
      p_cedula: sesion.cedula,
      p_grupo: tema.id,
      p_tipo: entrega.tipo,
      p_valor: ruta,
    });
    toast(`Se subió la entrega de ${entrega.etiqueta.toLowerCase()}.`);
    await traerTablero();
  });
}

async function abrirPresentacion(tema, tipo) {
  if (!tema || !sesion || !entregaPorTipo(tipo)) return;
  try {
    const ruta = await rpc("reservar_lectura", {
      p_cedula: sesion.cedula,
      p_grupo: tema.id,
      p_tipo: tipo,
    });
    const respuesta = await fetch(`${window.SUPABASE_URL}/storage/v1/object/presentaciones/${encodeURI(ruta)}`, {
      headers: cabecerasSupabase(),
    });
    if (!respuesta.ok) throw new Error("No se pudo descargar el archivo.");
    const blob = await respuesta.blob();
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = String(ruta).split("/").pop() || tipo;
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    toast(error.message);
  }
}

function agregarTema(nombre) {
  if (sesion?.rol === "estudiante") return;
  const limpio = nombre.trim();
  if (!limpio) return;
  const temas = tableroActual().temas;
  const usados = new Set(temas.map((tema) => tema.color));
  temas.push({
    id: nuevoId(),
    token: tokenNuevo(),
    nombre: limpio,
    limite: state.cupoNuevo,
    color: PALETA.find((color) => !usados.has(color)) || PALETA[temas.length % PALETA.length],
    capitan: null,
    alumnos: [],
    cerrado: false,
    notaGrupal: null,
    notas: {},
  });
  const creado = temas[temas.length - 1];
  guardar();
  scrollAlFinal = true;
  render();
  persistirRemoto(() => rpc("crear_grupo", {
    p_cedula: sesion.cedula,
    p_clase: state.claseId,
    p_id: creado.id,
    p_nombre: creado.nombre,
    p_limite: creado.limite,
    p_color: creado.color,
    p_token: creado.token,
  }));
}

function guardarNota(campo) {
  if (sesion?.rol !== "admin") return;
  const tema = buscarTema(campo.dataset.tema);
  if (!tema) return;
  const vacio = campo.value.trim() === "";
  const valor = vacio ? null : notaValida(campo.value);
  if (!vacio && valor == null) {
    toast("La nota va de 0.0 a 5.0.");
    const previa = campo.dataset.nota === "grupo" ? tema.notaGrupal : tema.notas?.[campo.dataset.alumno];
    campo.value = textoNota(previa);
    return;
  }
  if (campo.dataset.nota === "grupo") {
    tema.notaGrupal = valor;
  } else {
    if (!tema.notas) tema.notas = {};
    if (valor == null) delete tema.notas[campo.dataset.alumno];
    else tema.notas[campo.dataset.alumno] = valor;
  }
  campo.value = textoNota(valor);
  guardar();
  pintarAdmin();
  persistirRemoto(() => rpc("guardar_nota", {
    p_cedula: sesion.cedula,
    p_grupo: tema.id,
    p_alumno: campo.dataset.nota === "grupo" ? null : campo.dataset.alumno,
    p_nota: valor,
  }));
}

function cerrarGrupo(id, cerrado) {
  const tema = buscarTema(id);
  if (!tema) return;
  if (sesion?.rol === "estudiante") {
    if (!cerrado || tema.capitan !== sesion.cedula) return;
  } else if (sesion?.rol !== "admin") {
    return;
  }
  if (tema.cerrado === cerrado) return;
  tema.cerrado = cerrado;
  guardar();
  render();
  toast(cerrado ? `«${tema.nombre}» quedó cerrado.` : `«${tema.nombre}» volvió a abrirse.`);
  persistirGrupo(tema);
}

function persistirGrupo(tema) {
  if (!tema) return;
  persistirRemoto(() => rpc("actualizar_grupo", {
    p_cedula: sesion.cedula,
    p_grupo: tema.id,
    p_nombre: tema.nombre,
    p_limite: tema.limite,
    p_cerrado: Boolean(tema.cerrado),
  }));
}

function eliminarTema(id) {
  if (sesion?.rol !== "admin") return;
  const tema = buscarTema(id);
  if (!tema) return;
  const nombre = tema.nombre.trim() || "Sin nombre";
  const total = ocupacion(tema);
  const mensaje = total
    ? `Se eliminará «${nombre}». ${total} ${total === 1 ? "estudiante volverá" : "estudiantes volverán"} a Sin tema.`
    : `Se eliminará «${nombre}».`;
  if (!window.confirm(mensaje)) return;
  tableroActual().temas = tableroActual().temas.filter((item) => item.id !== id);
  guardar();
  render();
  persistirRemoto(() => rpc("eliminar_grupo", {
    p_cedula: sesion.cedula,
    p_grupo: id,
  }));
}

function zonaDe(evento) {
  return evento.target.closest ? evento.target.closest("[data-drop]") : null;
}

function iniciar() {
  guardarEnlacePendiente();
  cargar();

  const clase = document.querySelector("#clase");
  clase.innerHTML = opcionesClase(state.claseId);
  document.querySelector("#admin-clase").innerHTML = opcionesClase(state.claseId);

  clase.addEventListener("change", () => {
    state.claseId = clase.value;
    guardar();
    render();
  });

  document.querySelector("#form-tema").addEventListener("submit", (evento) => {
    evento.preventDefault();
    const nombre = document.querySelector("#nombre-tema");
    state.cupoNuevo = normalizarCupo(document.querySelector("#cupo-nuevo").value);
    document.querySelector("#cupo-nuevo").value = state.cupoNuevo;
    agregarTema(nombre.value);
    nombre.value = "";
    nombre.focus();
  });

  document.querySelector("#cupo-nuevo").addEventListener("change", (evento) => {
    state.cupoNuevo = normalizarCupo(evento.target.value);
    evento.target.value = state.cupoNuevo;
    guardar();
  });

  document.querySelector("#reiniciar").addEventListener("click", () => {
    if (sesion?.rol !== "admin") return;
    const temas = tableroActual().temas;
    if (temas.length === 0) {
      toast("Esta clase ya está vacía.");
      return;
    }
    const etiqueta = claseActual().etiqueta;
    if (!window.confirm(`Se quitarán los temas y las asignaciones de ${etiqueta}. La otra clase no cambia.`)) return;
    const claseId = state.claseId;
    state.tableros[claseId] = { temas: [], sembrado: true, semilla: "remoto" };
    if (state.respaldoLocal) delete state.respaldoLocal[claseId];
    guardar();
    render();
    persistirRemoto(() => rpc("vaciar_clase", {
      p_cedula: sesion.cedula,
      p_clase: claseId,
    }));
  });

  document.addEventListener("click", (evento) => {
    const quitar = evento.target.closest("[data-action='quitar']");
    if (quitar) {
      mover(quitar.dataset.alumno, null);
      return;
    }
    const copiar = evento.target.closest("[data-action='copiar']");
    if (copiar) {
      copiarEnlace(copiar.dataset.enlace, copiar);
      return;
    }
    const cerrar = evento.target.closest("[data-action='cerrar']");
    if (cerrar) {
      cerrarGrupo(cerrar.dataset.tema, cerrar.dataset.cerrado !== "0");
      return;
    }
    const abrir = evento.target.closest("[data-action='abrir-presentacion']");
    if (abrir) {
      abrirPresentacion(buscarTema(abrir.dataset.tema), abrir.dataset.tipo);
      return;
    }
    const quitarPresentacion = evento.target.closest("[data-action='quitar-presentacion']");
    if (quitarPresentacion) {
      publicarEnlace(buscarTema(quitarPresentacion.dataset.tema), quitarPresentacion.dataset.tipo, "");
      return;
    }
    const eliminar = evento.target.closest("[data-action='eliminar']");
    if (eliminar) eliminarTema(eliminar.dataset.tema);
    const capitan = evento.target.closest("[data-action='capitan']");
    if (capitan) mover(capitan.dataset.alumno, capitan.dataset.tema, "capitan");
  });

  document.addEventListener("change", (evento) => {
    if (evento.target.matches("[data-action='subir-presentacion']")) {
      const archivo = evento.target.files?.[0];
      const tipo = evento.target.dataset.tipo;
      evento.target.value = "";
      if (archivo) subirArchivoPresentacion(buscarTema(evento.target.dataset.tema), tipo, archivo);
      return;
    }
    const nota = evento.target.closest(".nota-input");
    if (nota) {
      guardarNota(nota);
      return;
    }
    if (evento.target.matches(".cupo-input") && sesion?.rol === "admin") {
      persistirGrupo(buscarTema(evento.target.dataset.tema));
      return;
    }
    const asignar = evento.target.closest("[data-action='asignar']");
    if (!asignar || !asignar.value) return;
    const valor = asignar.value;
    asignar.value = "";
    const [rol, temaId] = valor.split(":");
    mover(asignar.dataset.alumno, temaId, rol === "capitan" ? "capitan" : "miembro");
  });

  document.querySelector("#form-ingreso").addEventListener("submit", (evento) => {
    evento.preventDefault();
    entrar(cedulaLimpia(document.querySelector("#cedula").value));
  });

  document.addEventListener("submit", (evento) => {
    const form = evento.target.closest(".form-presentacion");
    if (!form) return;
    evento.preventDefault();
    publicarEnlace(
      buscarTema(form.dataset.tema),
      form.dataset.tipo,
      form.querySelector(".enlace-presentacion").value,
    );
  });

  document.querySelector("#salir-estudiante").addEventListener("click", salir);
  document.querySelector("#salir-admin").addEventListener("click", salir);

  document.querySelector("#admin-clase").addEventListener("change", (evento) => {
    state.claseId = evento.target.value;
    guardar();
    render();
    sincronizarTablero();
  });

  document.querySelector("#admin-form").addEventListener("submit", (evento) => {
    evento.preventDefault();
    const nombre = document.querySelector("#admin-nombre");
    state.cupoNuevo = normalizarCupo(document.querySelector("#admin-cupo").value);
    document.querySelector("#admin-cupo").value = state.cupoNuevo;
    agregarTema(nombre.value);
    nombre.value = "";
    nombre.focus();
  });

  document.querySelector("#admin-reiniciar").addEventListener("click", () => {
    document.querySelector("#reiniciar").click();
  });

  document.querySelector(".pestanas").addEventListener("click", (evento) => {
    const boton = evento.target.closest("[data-pestana]");
    if (!boton) return;
    pestanaAdmin = boton.dataset.pestana;
    pintarAdmin();
  });

  document.querySelector("#admin-ver-grupo").addEventListener("change", (evento) => {
    grupoKanban = evento.target.value;
    pintarAdmin();
  });

  document.addEventListener("input", (evento) => {
    if (evento.target.matches(".cupo-input")) {
      if (sesion?.rol !== "admin") return;
      const tema = buscarTema(evento.target.dataset.tema);
      const n = Number(evento.target.value);
      if (!tema || !Number.isInteger(n) || n < 1 || n > 30) return;
      tema.limite = n;
      guardar();
      const lleno = ocupacion(tema) >= tema.limite;
      const excedido = ocupacion(tema) > tema.limite;
      document.querySelectorAll(".columna, .grupo").forEach((panel) => {
        const input = panel.querySelector(".cupo-input");
        if (!input || input.dataset.tema !== tema.id) return;
        if (input !== evento.target) input.value = String(tema.limite);
        panel.classList.toggle("llena", lleno);
        panel.classList.toggle("excedida", excedido);
        const aviso = panel.querySelector(".aviso-cupo");
        if (aviso) aviso.hidden = !excedido;
        const ocupacionNodo = panel.querySelector(".ocupacion");
        if (ocupacionNodo) ocupacionNodo.textContent = String(ocupacion(tema));
      });
      return;
    }

    if (evento.target.matches(".nombre-tema")) {
      if (sesion?.rol !== "admin") return;
      const tema = buscarTema(evento.target.dataset.tema);
      if (!tema || !evento.target.value.trim()) return;
      tema.nombre = evento.target.value;
      guardar();
      evento.target.closest(".columna, .grupo")
        ?.querySelector("[data-action='eliminar']")
        ?.setAttribute("aria-label", `Eliminar tema ${evento.target.value.trim()}`);
    }
  });

  document.addEventListener("focusin", (evento) => {
    if (evento.target.matches(".nombre-tema")) {
      evento.target.dataset.previo = evento.target.value.trim() || "Sin nombre";
    }
  });

  document.addEventListener("focusout", (evento) => {
    if (!evento.target.matches(".nombre-tema")) return;
    const tema = buscarTema(evento.target.dataset.tema);
    if (!tema) return;
    const limpio = evento.target.value.trim();
    tema.nombre = limpio || evento.target.dataset.previo || "Sin nombre";
    evento.target.value = tema.nombre;
    guardar();
    if (sesion?.rol === "admin") persistirGrupo(tema);
  });

  document.addEventListener("dragstart", (evento) => {
    const tarjetaEstudiante = evento.target.closest(".alumno");
    if (!tarjetaEstudiante || evento.target.closest("button") || tarjetaEstudiante.dataset.alumno == null) {
      evento.preventDefault();
      return;
    }
    if (sesion?.rol === "estudiante" && tarjetaEstudiante.dataset.alumno !== sesion.cedula) {
      evento.preventDefault();
      return;
    }
    arrastrandoId = tarjetaEstudiante.dataset.alumno;
    tarjetaEstudiante.classList.add("origen");
    document.body.classList.add("en-arrastre");
    evento.dataTransfer.effectAllowed = "move";
    evento.dataTransfer.setData("text/plain", arrastrandoId);
  });

  document.addEventListener("dragover", (evento) => {
    const zona = zonaDe(evento);
    if (!zona || !arrastrandoId) return;
    evento.preventDefault();
    evento.dataTransfer.dropEffect = "move";
    document.querySelectorAll(".sobre, .rechazo").forEach((elemento) => {
      if (elemento !== zona) elemento.classList.remove("sobre", "rechazo");
    });
    zona.classList.add("sobre");
    if (zona.dataset.drop !== "pool") {
      const tema = buscarTema(zona.dataset.drop);
      const yaEsta = tema && (tema.capitan === arrastrandoId || tema.alumnos.includes(arrastrandoId));
      const lleno = tema && !yaEsta && ocupacion(tema) >= tema.limite;
      const cerrado = tema && tema.cerrado && sesion?.rol !== "admin";
      zona.classList.toggle("rechazo", Boolean(lleno || cerrado));
    }
  });

  document.addEventListener("drop", (evento) => {
    const zona = zonaDe(evento);
    if (!zona || !arrastrandoId) return;
    evento.preventDefault();
    const destino = zona.dataset.drop === "pool" ? null : zona.dataset.drop;
    const rol = zona.dataset.rol === "capitan" ? "capitan" : "miembro";
    const id = arrastrandoId;
    arrastrandoId = null;
    mover(id, destino, rol);
  });

  document.addEventListener("dragend", () => {
    arrastrandoId = null;
    document.body.classList.remove("en-arrastre");
    document.querySelectorAll(".sobre, .rechazo, .origen").forEach((elemento) => {
      elemento.classList.remove("sobre", "rechazo", "origen");
    });
  });

  document.addEventListener("wheel", (evento) => {
    if (evento.target.matches('input[type="number"]') && document.activeElement === evento.target) {
      evento.target.blur();
    }
  }, { passive: true });

  sesion = leerSesion();
  aplicarSesion();

  setInterval(() => {
    if (!sesion || !usaRemoto() || document.hidden || arrastrandoId) return;
    const activo = document.activeElement;
    if (activo && activo.matches("input, textarea, select")) return;
    sincronizarTablero();
  }, 5000);
}

cargarDesdeSupabase().finally(iniciar);
