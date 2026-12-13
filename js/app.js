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

const RUBRICA = [
  { id: "oral", etiqueta: "Expresión oral", detalle: "Se escucha, vocaliza y mantiene un ritmo claro." },
  { id: "tecnico", etiqueta: "Lenguaje técnico", detalle: "Usa los términos del tema con propiedad." },
  { id: "lectura", etiqueta: "Explicación propia", detalle: "Explica con sus palabras. Leer baja la nota." },
  { id: "dominio", etiqueta: "Dominio del tema", detalle: "Entiende lo que dice y puede sostenerlo." },
  { id: "organizacion", etiqueta: "Organización", detalle: "Ordena las ideas y usa el tiempo de su parte." },
];

function rubricaValida(valor, items = RUBRICA) {
  if (!valor || typeof valor !== "object") return {};
  const limpia = {};
  for (const criterio of items) {
    const nota = notaValida(valor[criterio.id]);
    if (nota != null) limpia[criterio.id] = nota;
  }
  return limpia;
}

function promedioRubrica(rubrica, items = RUBRICA) {
  return promedioNumero(items.map((criterio) => rubrica?.[criterio.id] ?? null));
}

const CRITERIOS_GRUPO = [
  {
    id: "diapositivas",
    campo: "notaDiapositivas",
    notaRemota: "nota_diapositivas",
    rubrica: "rubricaDiapositivas",
    remoto: "rubrica_diapositivas",
    etiqueta: "Diapositivas",
    items: [
      { id: "contenido", etiqueta: "Contenido", detalle: "El fenómeno y las ideas del tema están en las láminas." },
      { id: "lectura_visual", etiqueta: "Se leen", detalle: "Poco texto, buen contraste y se ven de lejos." },
      { id: "orden", etiqueta: "Orden", detalle: "La secuencia arma el argumento." },
      { id: "figuras", etiqueta: "Figuras", detalle: "Esquemas, fórmulas o imágenes ayudan a explicar." },
      { id: "cuidado", etiqueta: "Cuidado", detalle: "Ortografía y redacción cuidadas." },
    ],
  },
  {
    id: "cuadernillo",
    campo: "notaCuadernillo",
    notaRemota: "nota_cuadernillo",
    rubrica: "rubricaCuadernillo",
    remoto: "rubrica_cuadernillo",
    etiqueta: "Cuadernillo",
    items: [
      { id: "desarrollo", etiqueta: "Desarrollo", detalle: "El tema queda explicado por escrito." },
      { id: "rigor", etiqueta: "Rigor", detalle: "Fórmulas, unidades y razonamiento están cuidados." },
      { id: "ejemplos", etiqueta: "Ejemplos", detalle: "Hay ejemplos o ejercicios del tema." },
      { id: "figuras_texto", etiqueta: "Figuras", detalle: "Diagramas o gráficas acompañan el texto." },
      { id: "presentacion", etiqueta: "Presentación", detalle: "Orden, portada y redacción se pueden seguir." },
    ],
  },
  {
    id: "grupal",
    campo: "notaGrupal",
    notaRemota: "nota_grupal",
    rubrica: "rubricaGrupal",
    remoto: "rubrica_grupal",
    etiqueta: "Exposición grupal",
    items: [
      { id: "reparto", etiqueta: "Reparto", detalle: "Todos participan y se nota el trabajo del grupo." },
      { id: "cobertura", etiqueta: "Cobertura", detalle: "Entre todos cubren el tema." },
      { id: "enlaces", etiqueta: "Enlaces", detalle: "El paso de una persona a otra se entiende." },
      { id: "material", etiqueta: "Uso del material", detalle: "Usan diapositivas o cuadernillo para explicar, no para leerlos." },
      { id: "cierre", etiqueta: "Cierre", detalle: "El grupo termina con una idea o conclusión." },
    ],
  },
];

const SIMULADOR = {
  id: "simulador",
  campo: "notaSimulador",
  notaRemota: "nota_simulador",
  rubrica: "rubricaSimulador",
  remoto: "rubrica_simulador",
  etiqueta: "Simulador",
  items: [
    { id: "modelo", etiqueta: "Modelo", detalle: "Representa el fenómeno físico." },
    { id: "interaccion", etiqueta: "Interacción", detalle: "Se puede cambiar algo y ver el efecto." },
    { id: "claridad", etiqueta: "Claridad", detalle: "Se entiende qué está mostrando." },
    { id: "acuerdo", etiqueta: "Acuerdo", detalle: "Coincide con lo que el grupo expone." },
    { id: "funcionamiento", etiqueta: "Funcionamiento", detalle: "Abre y corre durante la exposición." },
  ],
};

function definicionGrupo(id) {
  return CRITERIOS_GRUPO.find((criterio) => criterio.id === id) || (id === "simulador" ? SIMULADOR : null);
}

function criteriosGrupo(clase) {
  const lista = CRITERIOS_GRUPO.slice();
  if (clase?.evaluaSimulador) lista.push(SIMULADOR);
  return lista;
}

function leerParRubrica(rubricaCruda, notaCruda, items) {
  const rubrica = rubricaValida(rubricaCruda, items);
  if (Object.keys(rubrica).length) {
    return { rubrica, nota: promedioRubrica(rubrica, items) };
  }
  return { rubrica: {}, nota: notaValida(notaCruda) };
}

function promedioNumero(valores) {
  const puestos = valores.filter((nota) => nota != null);
  if (!puestos.length) return null;
  return Math.round((puestos.reduce((suma, nota) => suma + nota, 0) / puestos.length) * 10) / 10;
}

function valoresPromedio(tema, clase, cedula) {
  const valores = criteriosGrupo(clase).map((criterio) => tema[criterio.campo] ?? null);
  if (cedula) valores.push(tema.notas?.[cedula] ?? null);
  return valores;
}

function htmlPromedio(valores, total) {
  const numero = promedioNumero(valores);
  if (numero == null) return `<span class="promedio-nota">—</span>`;
  const puestos = valores.filter((nota) => nota != null).length;
  return `<span class="promedio-nota">${numero.toFixed(1)}</span><span class="fraccion-nota">${puestos}/${total}</span>`;
}

function temaDelAlumno(cedula) {
  return tableroActual().temas.find((tema) => tema.capitan === cedula || tema.alumnos.includes(cedula)) || null;
}

function filasNotas() {
  const clase = claseActual();
  return clase.estudiantes
    .map((estudiante) => {
      const tema = temaDelAlumno(estudiante.id);
      const nota = tema ? promedioNumero(valoresPromedio(tema, clase, estudiante.id)) : null;
      return {
        nombre: estudiante.nombre,
        nota,
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
}

function xmlExcel(valor) {
  return String(valor)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function crc32(datos) {
  let crc = ~0;
  for (let i = 0; i < datos.length; i += 1) {
    crc ^= datos[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (~crc) >>> 0;
}

function unirBytes(partes) {
  const total = partes.reduce((suma, parte) => suma + parte.length, 0);
  const salida = new Uint8Array(total);
  let cursor = 0;
  partes.forEach((parte) => {
    salida.set(parte, cursor);
    cursor += parte.length;
  });
  return salida;
}

function zipAlmacenado(archivos) {
  const encoder = new TextEncoder();
  const bloques = [];
  const centrales = [];
  let offset = 0;
  archivos.forEach((archivo) => {
    const nombre = encoder.encode(archivo.nombre);
    const datos = encoder.encode(archivo.texto);
    const crc = crc32(datos);
    const local = new Uint8Array(30 + nombre.length);
    const vistaLocal = new DataView(local.buffer);
    vistaLocal.setUint32(0, 0x04034b50, true);
    vistaLocal.setUint16(4, 20, true);
    vistaLocal.setUint32(14, crc, true);
    vistaLocal.setUint32(18, datos.length, true);
    vistaLocal.setUint32(22, datos.length, true);
    vistaLocal.setUint16(26, nombre.length, true);
    local.set(nombre, 30);
    bloques.push(local, datos);
    const central = new Uint8Array(46 + nombre.length);
    const vistaCentral = new DataView(central.buffer);
    vistaCentral.setUint32(0, 0x02014b50, true);
    vistaCentral.setUint16(4, 20, true);
    vistaCentral.setUint16(6, 20, true);
    vistaCentral.setUint32(16, crc, true);
    vistaCentral.setUint32(20, datos.length, true);
    vistaCentral.setUint32(24, datos.length, true);
    vistaCentral.setUint16(28, nombre.length, true);
    vistaCentral.setUint32(42, offset, true);
    central.set(nombre, 46);
    centrales.push(central);
    offset += local.length + datos.length;
  });
  const directorio = unirBytes(centrales);
  const cierre = new Uint8Array(22);
  const vistaCierre = new DataView(cierre.buffer);
  vistaCierre.setUint32(0, 0x06054b50, true);
  vistaCierre.setUint16(8, archivos.length, true);
  vistaCierre.setUint16(10, archivos.length, true);
  vistaCierre.setUint32(12, directorio.length, true);
  vistaCierre.setUint32(16, offset, true);
  return unirBytes(bloques.concat(directorio, cierre));
}

function hojaNotas(filas) {
  const encabezado = ["Nombre", "Nota final"].map((texto, indice) => {
    const columna = "AB"[indice];
    return `<c r="${columna}1" t="inlineStr" s="1"><is><t>${xmlExcel(texto)}</t></is></c>`;
  }).join("");
  const cuerpo = filas.map((fila, indice) => {
    const n = indice + 2;
    const nota = fila.nota == null
      ? ""
      : `<c r="B${n}" s="2"><v>${fila.nota.toFixed(1)}</v></c>`;
    return `<row r="${n}"><c r="A${n}" t="inlineStr"><is><t>${xmlExcel(fila.nombre)}</t></is></c>${nota}</row>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>
    <col min="1" max="1" width="42" customWidth="1"/>
    <col min="2" max="2" width="14" customWidth="1"/>
  </cols>
  <sheetData>
    <row r="1">${encabezado}</row>
    ${cuerpo}
  </sheetData>
</worksheet>`;
}

function libroNotas(filas) {
  const archivos = [
    {
      nombre: "[Content_Types].xml",
      texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
    },
    {
      nombre: "_rels/.rels",
      texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    },
    {
      nombre: "xl/workbook.xml",
      texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Notas" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
    },
    {
      nombre: "xl/_rels/workbook.xml.rels",
      texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    },
    {
      nombre: "xl/styles.xml",
      texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts>
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`,
    },
    { nombre: "xl/worksheets/sheet1.xml", texto: hojaNotas(filas) },
  ];
  return zipAlmacenado(archivos);
}

function nombreArchivoNotas() {
  const etiqueta = (claseActual().etiqueta || "clase").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  return `Notas ${etiqueta}.xlsx`;
}

function descargarNotas() {
  if (sesion?.rol !== "admin") return;
  const filas = filasNotas();
  if (!filas.length) {
    toast("Esta clase no tiene estudiantes.");
    return;
  }
  const blob = new Blob([libroNotas(filas)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombreArchivoNotas();
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function htmlPromedioGrupo(tema, clase, personas) {
  const numeros = personas
    .map((persona) => promedioNumero(valoresPromedio(tema, clase, persona.id)))
    .filter((nota) => nota != null);
  if (!numeros.length) {
    return htmlPromedio(criteriosGrupo(clase).map((criterio) => tema[criterio.campo] ?? null), criteriosGrupo(clase).length);
  }
  const media = Math.round((numeros.reduce((suma, nota) => suma + nota, 0) / numeros.length) * 10) / 10;
  return `<span class="promedio-nota">${media.toFixed(1)}</span><span class="fraccion-nota">${numeros.length} est.</span>`;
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
      const rubricas = {};
      if (tema.notas && typeof tema.notas === "object") {
        for (const id of presentes) {
          const nota = notaValida(tema.notas[id]);
          if (nota != null) notas[id] = nota;
        }
      }
      if (tema.rubricas && typeof tema.rubricas === "object") {
        for (const id of presentes) {
          const rubrica = rubricaValida(tema.rubricas[id]);
          if (!Object.keys(rubrica).length) continue;
          rubricas[id] = rubrica;
          const promedio = promedioRubrica(rubrica);
          if (promedio == null) delete notas[id];
          else notas[id] = promedio;
        }
      }
      const partesGrupo = [CRITERIOS_GRUPO, SIMULADOR].flat().map((definicion) => [
        definicion.id,
        leerParRubrica(tema[definicion.rubrica], tema[definicion.campo], definicion.items),
      ]);
      const porCriterio = Object.fromEntries(partesGrupo);
      temas.push({
        id: tema.id,
        token,
        nombre: tema.nombre.trim() || "Sin nombre",
        limite: normalizarCupo(tema.limite),
        color: PALETA.includes(tema.color) ? tema.color : PALETA[temas.length % PALETA.length],
        capitan,
        alumnos,
        cerrado: Boolean(tema.cerrado),
        notaGrupal: porCriterio.grupal.nota,
        notaDiapositivas: porCriterio.diapositivas.nota,
        notaCuadernillo: porCriterio.cuadernillo.nota,
        notaSimulador: porCriterio.simulador.nota,
        rubricaGrupal: porCriterio.grupal.rubrica,
        rubricaDiapositivas: porCriterio.diapositivas.rubrica,
        rubricaCuadernillo: porCriterio.cuadernillo.rubrica,
        rubricaSimulador: porCriterio.simulador.rubrica,
        notas,
        rubricas,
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
      notaDiapositivas: null,
      notaCuadernillo: null,
      notaSimulador: null,
      rubricaDiapositivas: {},
      rubricaCuadernillo: {},
      rubricaGrupal: {},
      rubricaSimulador: {},
      notas: {},
      rubricas: {},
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
  const clase = claseActual();
  const valores = valoresPromedio(grupo, clase, sesion.cedula);
  const total = criteriosGrupo(clase).length + 1;
  const numero = promedioNumero(valores);
  const puestos = valores.filter((nota) => nota != null).length;
  const promedio = numero == null ? "sin promedio" : `${numero.toFixed(1)} (${puestos}/${total})`;
  const partes = criteriosGrupo(clase).map((criterio) => {
    const nota = grupo[criterio.campo];
    return `${criterio.etiqueta} ${nota == null ? "—" : nota.toFixed(1)}`;
  });
  const propia = grupo.notas?.[sesion.cedula];
  partes.push(`Tu exposición ${propia == null ? "—" : propia.toFixed(1)}`);
  nodo.textContent = `${grupo.nombre} · Promedio ${promedio} · ${partes.join(" · ")}`;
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
  document.querySelector("#panel-calificar").hidden = pestanaAdmin !== "calificar";
  document.querySelector("#panel-kanban").hidden = pestanaAdmin !== "kanban";
}

function personasDelTema(tema) {
  const ids = [];
  if (tema.capitan) ids.push(tema.capitan);
  for (const id of tema.alumnos) ids.push(id);
  return ids.map((id) => estudiantePorId(id)).filter(Boolean);
}

function botonRubrica(tema, criterioId, alumno, nota) {
  const alumnoAttr = alumno ? ` data-alumno="${alumno}"` : "";
  return `<button type="button" class="btn btn-sec btn-chico btn-rubrica" data-action="rubrica" data-criterio="${criterioId}" data-tema="${tema.id}"${alumnoAttr}>${nota == null ? "Calificar" : Number(nota).toFixed(1)}</button>`;
}

function htmlHoja(tema, clase) {
  const criterios = criteriosGrupo(clase);
  const personas = personasDelTema(tema);
  const totalEstudiante = criterios.length + 1;
  const cabezas = criterios.map((criterio) => `<th>${criterio.etiqueta}</th>`).join("");
  const celdasGrupo = criterios.map((criterio) => `<td>${botonRubrica(tema, criterio.id, "", tema[criterio.campo])}</td>`).join("");
  const filas = personas.map((persona) => {
    const marca = persona.id === tema.capitan ? ` <span class="detalle">capitán</span>` : "";
    const comunes = criterios.map((criterio) => `<td class="nota-comun">${tema[criterio.campo] == null ? "—" : tema[criterio.campo].toFixed(1)}</td>`).join("");
    return `<tr>
      <td class="nombre-integrante">${escapeHtml(persona.nombre)}${marca}</td>
      ${comunes}
      <td>${botonRubrica(tema, "individual", persona.id, tema.notas?.[persona.id])}</td>
      <td>${htmlPromedio(valoresPromedio(tema, clase, persona.id), totalEstudiante)}</td>
    </tr>`;
  }).join("");
  return `<article class="hoja-calificar" style="--tema:${tema.color}">
    <header class="hoja-cabeza">
      <h3>${escapeHtml(tema.nombre)}</h3>
      <span class="detalle">${personas.length} / ${tema.limite}</span>
    </header>
    <table class="tabla-notas">
      <thead>
        <tr>
          <th>Integrante</th>
          ${cabezas}
          <th>Exposición individual</th>
          <th>Promedio</th>
        </tr>
      </thead>
      <tbody>
        <tr class="fila-grupo">
          <th scope="row">Todo el grupo</th>
          ${celdasGrupo}
          <td>—</td>
          <td>${htmlPromedioGrupo(tema, clase, personas)}</td>
        </tr>
        ${filas || `<tr><td class="detalle" colspan="${criterios.length + 3}">Nadie en el grupo.</td></tr>`}
      </tbody>
    </table>
  </article>`;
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
        <span>${ocupacion(tema)} / ${tema.limite} · promedio ${promedioNumero(valoresPromedio(tema, clase, null)) == null ? "—" : promedioNumero(valoresPromedio(tema, clase, null)).toFixed(1)}</span>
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
      const filaCapitan = capitan
        ? `<article class="admin-persona">
            <p class="alumno-nombre">${escapeHtml(capitan.nombre)}</p>
            <span class="acciones-persona">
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
        <p class="capitan-etiqueta">Capitán</p>
        ${filaCapitan}
        <p class="capitan-etiqueta">Integrantes</p>
        ${filas || `<p class="detalle">Nadie más en el grupo.</p>`}
        ${htmlPresentacion(tema, true, true)}
      </article>`;
    }).join("");

  const simulador = document.querySelector("#evalua-simulador");
  if (simulador && document.activeElement !== simulador) simulador.checked = Boolean(clase.evaluaSimulador);
  const hojas = document.querySelector("#hojas-calificar");
  if (hojas) {
    const scrollHoja = document.querySelector("#panel-calificar")?.scrollTop || 0;
    hojas.innerHTML = temas.length === 0
      ? `<p class="vacio">Esta clase no tiene grupos.</p>`
      : temas.map((tema) => htmlHoja(tema, clase)).join("");
    const panelHoja = document.querySelector("#panel-calificar");
    if (panelHoja && pestanaAdmin === "calificar") panelHoja.scrollTop = scrollHoja;
  }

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
      if (cuerpo.code === "PGRST202" && (nombre === "guardar_nota" || nombre === "definir_simulador" || nombre === "guardar_rubrica")) {
        mensaje = "Falta la hoja de notas en Supabase. Ejecuta sql/010_calificacion.sql.";
      } else if (cuerpo.code === "PGRST202") mensaje = "Falta activar el tablero en Supabase. Ejecuta sql/004_tablero.sql.";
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
  const rubricas = {};
  if (item.notas && typeof item.notas === "object") {
    for (const [id, valor] of Object.entries(item.notas)) {
      const nota = Number(valor);
      if (Number.isFinite(nota)) notas[id] = nota;
    }
  }
  if (item.rubricas && typeof item.rubricas === "object") {
    for (const [id, valor] of Object.entries(item.rubricas)) {
      const rubrica = rubricaValida(valor);
      if (!Object.keys(rubrica).length) continue;
      rubricas[id] = rubrica;
      const promedio = promedioRubrica(rubrica);
      if (promedio == null) delete notas[id];
      else notas[id] = promedio;
    }
  }
  const porCriterio = Object.fromEntries([CRITERIOS_GRUPO, SIMULADOR].flat().map((definicion) => [
    definicion.id,
    leerParRubrica(item[definicion.remoto], item[definicion.notaRemota], definicion.items),
  ]));
  return {
    id: item.id,
    token: item.token,
    nombre: item.nombre,
    limite: normalizarCupo(item.limite),
    color: item.color || PALETA[0],
    capitan: item.capitan || null,
    alumnos: Array.isArray(item.alumnos) ? item.alumnos.filter(Boolean) : [],
    cerrado: Boolean(item.cerrado),
    notaGrupal: porCriterio.grupal.nota,
    notaDiapositivas: porCriterio.diapositivas.nota,
    notaCuadernillo: porCriterio.cuadernillo.nota,
    notaSimulador: porCriterio.simulador.nota,
    rubricaDiapositivas: porCriterio.diapositivas.rubrica,
    rubricaCuadernillo: porCriterio.cuadernillo.rubrica,
    rubricaGrupal: porCriterio.grupal.rubrica,
    rubricaSimulador: porCriterio.simulador.rubrica,
    notas,
    rubricas,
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
    let clasesRes = await fetch(`${window.SUPABASE_URL}/rest/v1/clases?select=id,etiqueta,evalua_simulador&order=id`, { headers: cabeceras });
    if (!clasesRes.ok) {
      clasesRes = await fetch(`${window.SUPABASE_URL}/rest/v1/clases?select=id,etiqueta&order=id`, { headers: cabeceras });
    }
    const estudiantesRes = await fetch(`${window.SUPABASE_URL}/rest/v1/estudiantes?select=cedula,nombre,clase_id&order=nombre`, { headers: cabeceras });
    if (!clasesRes.ok || !estudiantesRes.ok) return;
    const clases = await clasesRes.json();
    const estudiantes = await estudiantesRes.json();
    if (!Array.isArray(clases) || clases.length === 0 || !Array.isArray(estudiantes)) return;
    listas = clases.map((clase) => ({
      id: clase.id,
      etiqueta: clase.etiqueta,
      evaluaSimulador: Boolean(clase.evalua_simulador),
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
      },
      body: archivo,
    });
    if (!respuesta.ok) {
      let mensaje = "No se pudo subir el archivo.";
      try {
        const cuerpo = await respuesta.json();
        mensaje = cuerpo.message || cuerpo.error || mensaje;
      } catch {
        /* La respuesta no vino en JSON. */
      }
      const yaEstaba = respuesta.status === 409 || /already exists|duplicate|keyalreadyexists/i.test(mensaje);
      if (!yaEstaba) throw new Error(mensaje);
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
    notaDiapositivas: null,
    notaCuadernillo: null,
    notaSimulador: null,
    rubricaDiapositivas: {},
    rubricaCuadernillo: {},
    rubricaGrupal: {},
    rubricaSimulador: {},
    notas: {},
    rubricas: {},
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

function notaDelCampo(tema, criterio, alumno) {
  if (criterio === "diapositivas") return tema.notaDiapositivas;
  if (criterio === "cuadernillo") return tema.notaCuadernillo;
  if (criterio === "grupal") return tema.notaGrupal;
  if (criterio === "simulador") return tema.notaSimulador;
  return tema.notas?.[alumno];
}

function guardarNota(campo) {
  if (sesion?.rol !== "admin") return;
  const tema = buscarTema(campo.dataset.tema);
  const criterio = campo.dataset.criterio;
  if (!tema || !criterio) return;
  const vacio = campo.value.trim() === "";
  const valor = vacio ? null : notaValida(campo.value);
  if (!vacio && valor == null) {
    toast("La nota va de 0.0 a 5.0.");
    campo.value = textoNota(notaDelCampo(tema, criterio, campo.dataset.alumno));
    return;
  }
  if (criterio === "diapositivas") tema.notaDiapositivas = valor;
  else if (criterio === "cuadernillo") tema.notaCuadernillo = valor;
  else if (criterio === "grupal") tema.notaGrupal = valor;
  else if (criterio === "simulador") tema.notaSimulador = valor;
  else {
    if (!tema.notas) tema.notas = {};
    if (valor == null) delete tema.notas[campo.dataset.alumno];
    else tema.notas[campo.dataset.alumno] = valor;
  }
  campo.value = textoNota(valor);
  guardar();
  const panel = document.querySelector("#panel-calificar");
  const scroll = panel ? panel.scrollTop : 0;
  pintarAdmin();
  const panelNuevo = document.querySelector("#panel-calificar");
  if (panelNuevo) panelNuevo.scrollTop = scroll;
  persistirRemoto(() => rpc("guardar_nota", {
    p_cedula: sesion.cedula,
    p_grupo: tema.id,
    p_alumno: criterio === "individual" ? campo.dataset.alumno : null,
    p_nota: valor,
    p_criterio: criterio,
  }));
}

function itemsRubrica(criterioId) {
  if (!criterioId || criterioId === "individual") return RUBRICA;
  return definicionGrupo(criterioId)?.items || RUBRICA;
}

function pintarPromedioRubrica() {
  const items = itemsRubrica(document.querySelector("#form-rubrica").dataset.criterio);
  const valores = items.map((criterio) => {
    const campo = document.querySelector(`[data-rubrica="${criterio.id}"]`);
    return campo ? notaValida(campo.value) : null;
  });
  const numero = promedioNumero(valores);
  const puestos = valores.filter((nota) => nota != null).length;
  document.querySelector("#rubrica-promedio").textContent = numero == null ? "—" : `${numero.toFixed(1)} · ${puestos}/${items.length}`;
}

function abrirRubrica(temaId, alumno, criterioId) {
  const tema = buscarTema(temaId);
  if (!tema || sesion?.rol !== "admin") return;
  const individual = !criterioId || criterioId === "individual";
  const definicion = individual ? null : definicionGrupo(criterioId);
  const estudiante = individual ? estudiantePorId(alumno) : null;
  if (individual && !estudiante) return;
  if (!individual && !definicion) return;
  const items = individual ? RUBRICA : definicion.items;
  const actual = individual ? (tema.rubricas?.[alumno] || {}) : (tema[definicion.rubrica] || {});
  const titulo = individual ? estudiante.nombre : definicion.etiqueta;
  document.querySelector("#rubrica-tipo").textContent = individual ? "Exposición individual" : "Nota del grupo";
  document.querySelector("#rubrica-titulo").textContent = titulo;
  document.querySelector("#rubrica-tema").textContent = tema.nombre;
  document.querySelector("#rubrica-nota-etiqueta").textContent = individual ? "Nota individual" : definicion.etiqueta;
  document.querySelector("#rubrica-criterios").innerHTML = items.map((criterio) => `<label class="rubrica-fila">
      <span>
        <strong>${criterio.etiqueta}</strong>
        <p class="detalle">${criterio.detalle}</p>
      </span>
      <input class="nota-input rubrica-input" type="number" min="0" max="5" step="0.1" inputmode="decimal" data-rubrica="${criterio.id}" value="${textoNota(actual[criterio.id])}" placeholder="—" aria-label="${escapeHtml(criterio.etiqueta)} de ${escapeHtml(titulo)}">
    </label>`).join("");
  const form = document.querySelector("#form-rubrica");
  form.dataset.tema = tema.id;
  form.dataset.alumno = individual ? alumno : "";
  form.dataset.criterio = individual ? "individual" : definicion.id;
  pintarPromedioRubrica();
  document.querySelector("#modal-rubrica").showModal();
}

function guardarRubrica(evento) {
  evento.preventDefault();
  if (sesion?.rol !== "admin") return;
  const form = evento.target;
  const tema = buscarTema(form.dataset.tema);
  const criterioId = form.dataset.criterio || "individual";
  const alumno = form.dataset.alumno;
  const items = itemsRubrica(criterioId);
  const definicion = criterioId === "individual" ? null : definicionGrupo(criterioId);
  if (!tema || (criterioId === "individual" && !alumno) || (criterioId !== "individual" && !definicion)) return;
  const rubrica = {};
  for (const criterio of items) {
    const campo = form.querySelector(`[data-rubrica="${criterio.id}"]`);
    const vacio = campo.value.trim() === "";
    const valor = vacio ? null : notaValida(campo.value);
    if (!vacio && valor == null) {
      toast("La nota va de 0.0 a 5.0.");
      campo.focus();
      return;
    }
    if (valor != null) rubrica[criterio.id] = valor;
  }
  const promedio = promedioRubrica(rubrica, items);
  if (criterioId === "individual") {
    if (!tema.rubricas) tema.rubricas = {};
    if (!tema.notas) tema.notas = {};
    if (!Object.keys(rubrica).length) {
      delete tema.rubricas[alumno];
      delete tema.notas[alumno];
    } else {
      tema.rubricas[alumno] = rubrica;
      tema.notas[alumno] = promedio;
    }
  } else if (!Object.keys(rubrica).length) {
    tema[definicion.rubrica] = {};
    tema[definicion.campo] = null;
  } else {
    tema[definicion.rubrica] = rubrica;
    tema[definicion.campo] = promedio;
  }
  document.querySelector("#modal-rubrica").close();
  guardar();
  const panel = document.querySelector("#panel-calificar");
  const scroll = panel ? panel.scrollTop : 0;
  pintarAdmin();
  const panelNuevo = document.querySelector("#panel-calificar");
  if (panelNuevo) panelNuevo.scrollTop = scroll;
  persistirRemoto(() => rpc("guardar_rubrica", {
    p_cedula: sesion.cedula,
    p_grupo: tema.id,
    p_alumno: criterioId === "individual" ? alumno : null,
    p_rubrica: rubrica,
    p_criterio: criterioId,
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
    const rubrica = evento.target.closest("[data-action='rubrica']");
    if (rubrica) abrirRubrica(rubrica.dataset.tema, rubrica.dataset.alumno || "", rubrica.dataset.criterio || "individual");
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
    if (nota && !nota.dataset.rubrica) {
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

  document.querySelector("#form-rubrica").addEventListener("submit", guardarRubrica);
  document.querySelector("#rubrica-cerrar").addEventListener("click", () => {
    document.querySelector("#modal-rubrica").close();
  });
  document.querySelector("#rubrica-criterios").addEventListener("input", (evento) => {
    if (evento.target.matches("[data-rubrica]")) pintarPromedioRubrica();
  });

  document.querySelector("#descargar-notas").addEventListener("click", descargarNotas);
  document.querySelector("#evalua-simulador").addEventListener("change", (evento) => {
    if (sesion?.rol !== "admin") return;
    const clase = claseActual();
    clase.evaluaSimulador = evento.target.checked;
    pintarAdmin();
    if (!usaRemoto()) return;
    persistirRemoto(() => rpc("definir_simulador", {
      p_cedula: sesion.cedula,
      p_clase: clase.id,
      p_evalua: clase.evaluaSimulador,
    }));
  });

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
    if (document.querySelector("#modal-rubrica")?.open) return;
    const activo = document.activeElement;
    if (activo && activo.matches("input, textarea, select")) return;
    sincronizarTablero();
  }, 5000);
}

cargarDesdeSupabase().finally(iniciar);
