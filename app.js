"use strict";

/* Configuración del tablero */
const taskPrefix = "savia.tarea.v1.";
const initializedKey = "organizador.tablero.iniciado.v1";
const states = {
  pending: { title: "Pendientes", label: "Pendiente" },
  active: { title: "En curso", label: "En curso" },
  done: { title: "Completadas", label: "Completada" }
};
const priorities = { none: "", high: "Alta", medium: "Media", low: "Baja" };
const tasks = new Map();
const board = document.querySelector("#board");
const filter = document.querySelector("#board-filter");
const dialog = document.querySelector("#task-dialog");
const form = document.querySelector("#task-form");
const fields = form.elements;
const notice = document.querySelector("#notice");
let editingId = null;
let deletedTask = null;
let draggingId = null;
let opener = null;
let dayKey = "";

/* Utilidades de interfaz y fechas */
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function announce(message) {
  document.querySelector("#live").textContent = message;
}

function notify(message, allowUndo = false) {
  document.querySelector("#notice-text").textContent = message;
  document.querySelector("#undo").hidden = !allowUndo;
  notice.hidden = false;
  announce(message);
}

function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function dateAfter(days, from = Date.now()) {
  const date = new Date(from);
  date.setDate(date.getDate() + days);
  return localDate(date);
}

/* Almacenamiento de tareas */
function readTask(key, value) {
  if (!value) return null;
  try {
    const task = JSON.parse(value);
    if (!task || typeof task.id !== "string" || taskPrefix + task.id !== key ||
        typeof task.name !== "string" || !task.name.trim()) return null;
    const status = Object.hasOwn(states, task.status) ? task.status : task.done ? "done" : "pending";
    return {
      id: task.id, name: task.name, status,
      description: typeof task.description === "string" ? task.description : "",
      assignee: typeof task.assignee === "string" ? task.assignee : "",
      priority: Object.hasOwn(priorities, task.priority) ? task.priority : "none",
      due: /^\d{4}-\d{2}-\d{2}$/.test(task.due) && Number.isFinite(Date.parse(task.due)) ? task.due : "",
      created: Number.isFinite(task.created) ? task.created : 0
    };
  } catch {
    return null;
  }
}

function saveTask(task) {
  tasks.set(task.id, task);
  try {
    localStorage.setItem(taskPrefix + task.id, JSON.stringify({ ...task, done: task.status === "done" }));
  } catch {
    notify("El navegador no pudo guardar el cambio. La tarea sigue disponible en esta sesión.");
  }
}

function loadTasks() {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(taskPrefix)) continue;
    const task = readTask(key, localStorage.getItem(key));
    if (task) tasks.set(task.id, task);
  }
}

/* Tarjetas iniciales */
const examples = [
  {
    id: "entrevista", name: "Repasar la entrevista técnica", priority: "high", status: "pending", offset: 1,
    description: "Resolver dos ejercicios en voz alta y explicar las decisiones de diseño.",
    previous: ["torneo", "Organizar el torneo del equipo", "Confirmar los participantes y definir los cruces de la primera ronda."]
  },
  {
    id: "readme", name: "Actualizar el README de GitHub", priority: "low", status: "pending", offset: 3,
    description: "Documentar cómo instalar el proyecto y añadir una captura del resultado.",
    previous: ["audio", "Revisar la configuración de audio", "Probar el micrófono y ajustar el volumen del chat de voz."]
  },
  {
    id: "sql", name: "Estudiar bases de datos relacionales", priority: "medium", status: "active", offset: 2,
    description: "Practicar consultas con JOIN y repasar claves primarias y foráneas.",
    previous: ["portada", "Diseñar la portada del canal", "Preparar dos bocetos y elegir la paleta para la ilustración final."]
  },
  {
    id: "linkedin", name: "Actualizar LinkedIn", priority: "low", status: "done", offset: 0,
    description: "Revisar el titular profesional y destacar los proyectos más recientes.",
    previous: ["controles", "Configurar los controles", "Guardar el perfil de teclado y probar los atajos en una partida."]
  }
];

function initialize() {
  try {
    loadTasks();
    const version = localStorage.getItem(initializedKey);
    if (version === "2") return;
    const firstVisit = !version && !tasks.size;
    const now = Date.now();
    examples.forEach((example, index) => {
      const { id, name, priority, status, description, offset, previous } = example;
      if (firstVisit) {
        saveTask({ id: "ejemplo-" + id, name, description, priority, status, assignee: "", due: dateAfter(offset), created: now - index });
        return;
      }
      const [oldId, oldName, oldDescription] = previous;
      const old = tasks.get("ejemplo-" + oldId);
      if (old?.name === oldName && old.description === oldDescription && old.status === status &&
          old.priority === priority && !old.assignee && old.due === dateAfter(offset, old.created)) {
        saveTask({ ...old, name, description });
      }
    });
    localStorage.setItem(initializedKey, "2");
  } catch {
    announce("El tablero está disponible en esta sesión.");
  }
}

/* Tarjetas y columnas */
function calendarIcon() {
  const icon = element("i", "calendar-icon");
  icon.setAttribute("aria-hidden", "true");
  return icon;
}

function statusSelect(task) {
  const label = element("label", "status-control");
  const select = element("select");
  select.setAttribute("aria-label", "Estado de " + task.name);
  for (const [value, state] of Object.entries(states)) select.add(new Option(state.label, value));
  select.value = task.status;
  label.append(select);
  return label;
}

function priorityBadge(priority) {
  const badge = element("span", "badge priority-" + priority);
  const bars = element("span", "priority-bars");
  bars.setAttribute("aria-hidden", "true");
  bars.append(element("i"), element("i"), element("i"));
  badge.append(bars, "Prioridad " + priorities[priority].toLowerCase());
  return badge;
}

const shortDate = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });
const longDate = new Intl.DateTimeFormat("es", { dateStyle: "long" });

function dueLabel(task) {
  const node = element(task.due ? "time" : "span", "due");
  node.append(calendarIcon());
  if (!task.due) {
    node.append("Sin fecha");
    return node;
  }
  const date = new Date(task.due + "T12:00:00");
  const overdue = task.status !== "done" && task.due < dayKey;
  node.dateTime = task.due;
  node.title = "Fecha de entrega · " + longDate.format(date);
  node.classList.toggle("overdue", overdue);
  const label = task.due === dayKey ? "Hoy" : shortDate.format(date);
  node.append(overdue ? "Vencida · " + label : label);
  return node;
}

function taskCard(task) {
  const card = element("li", "task");
  card.dataset.id = task.id;
  card.draggable = true;

  const top = element("div", "card-top");
  if (task.priority !== "none") top.append(priorityBadge(task.priority));
  const edit = element("button", "icon-button edit");
  edit.type = "button";
  edit.dataset.edit = task.id;
  edit.setAttribute("aria-label", "Editar " + task.name);
  edit.title = "Editar tarea";
  edit.append(element("i", "pencil"));
  top.append(edit);

  const heading = element("h4");
  const title = element("button", "title-button", task.name);
  title.type = "button";
  title.dataset.edit = task.id;
  heading.append(title);
  card.append(top, heading);
  if (task.description) card.append(element("p", "description", task.description));
  if (task.assignee) {
    const person = element("p", "assignee");
    const initials = task.assignee.trim().split(/\s+/u).slice(0, 2).map(word => Array.from(word)[0]).join("").toLocaleUpperCase("es");
    const avatar = element("span", "avatar", initials);
    avatar.setAttribute("aria-hidden", "true");
    person.append(avatar, element("span", "sr-only", "Responsable: "), element("span", "assignee-name", task.assignee));
    card.append(person);
  }
  const footer = element("div", "card-footer");
  footer.append(dueLabel(task), statusSelect(task));
  card.append(footer);
  return card;
}

function lane(status, items) {
  const column = element("section", "lane state-" + status);
  column.dataset.state = status;
  const heading = element("div", "lane-heading");
  const title = element("h3", "", states[status].title);
  title.id = "heading-" + status;
  column.setAttribute("aria-labelledby", title.id);
  heading.append(element("i", "state-icon"), title, element("span", "lane-count", items.length));
  const list = element("ul", "cards");
  list.setAttribute("aria-label", "Tareas · " + states[status].title);
  list.append(...items.map(taskCard));
  column.append(heading, list);
  if (!items.length) column.append(element("p", "empty-lane", "Sin tareas"));
  const add = element("button", "lane-add");
  add.type = "button";
  add.dataset.add = status;
  add.setAttribute("aria-label", "Añadir tarea en " + states[status].title);
  const plus = element("span", "", "+");
  plus.setAttribute("aria-hidden", "true");
  add.append(plus, "Añadir tarea");
  column.append(add);
  return column;
}

function render() {
  const ordered = [...tasks.values()].sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
  const columns = Object.keys(states).filter(state => filter.value === "all" || filter.value === state);
  board.replaceChildren(...columns.map(state => lane(state, ordered.filter(task => task.status === state))));
  const completed = ordered.filter(task => task.status === "done").length;
  document.querySelector("#summary").textContent = ordered.length
    ? ordered.length + (ordered.length === 1 ? " tarea en el tablero" : " tareas en el tablero") +
      "  ·  " + completed + (completed === 1 ? " completada" : " completadas")
    : "Añade tu primera tarea al tablero.";
  refreshTaskPicker(ordered);
}

function focusCard(id) {
  const card = [...board.querySelectorAll(".task")].find(node => node.dataset.id === id);
  (card?.querySelector(".title-button") || document.querySelector("#new-task")).focus();
}

/* Formulario de tareas */
function openEditor(status, task = null) {
  opener = document.activeElement;
  editingId = task?.id || null;
  form.reset();
  fields.name.setCustomValidity("");
  fields.name.value = task?.name || "";
  fields.description.value = task?.description || "";
  fields.priority.value = task?.priority || "none";
  fields.status.value = task?.status || status;
  fields.assignee.value = task?.assignee || "";
  fields.due.min = localDate();
  fields.due.setCustomValidity("");
  fields.due.value = task?.due || "";
  document.querySelector("#dialog-title").textContent = task ? "Editar tarea" : "Nueva tarea";
  document.querySelector("#save-task").textContent = task ? "Guardar cambios" : "Crear tarea";
  document.querySelector("#delete-task").hidden = !task;
  dialog.showModal();
  fields.name.focus();
}

function closeEditor() {
  dialog.close();
  if (opener?.isConnected) opener.focus();
  else document.querySelector("#new-task").focus();
  editingId = null;
}

document.querySelector("#new-task").addEventListener("click", () => {
  openEditor(filter.value === "all" ? "pending" : filter.value);
});
board.addEventListener("click", event => {
  const add = event.target.closest("[data-add]");
  if (add) openEditor(add.dataset.add);
  const edit = event.target.closest("[data-edit]");
  const task = edit && tasks.get(edit.dataset.edit);
  if (task) openEditor(task.status, task);
});
filter.addEventListener("change", render);
document.querySelector("#cancel").addEventListener("click", closeEditor);
document.querySelector(".close").addEventListener("click", closeEditor);
dialog.addEventListener("cancel", event => { event.preventDefault(); closeEditor(); });
fields.name.addEventListener("input", () => fields.name.setCustomValidity(""));
function validateDueDate() {
  fields.due.min = localDate();
  const past = fields.due.value && fields.due.value < fields.due.min;
  fields.due.setCustomValidity(past ? "Elige hoy o una fecha posterior." : "");
  return fields.due.validity.valid;
}
fields.due.addEventListener("input", validateDueDate);
fields.due.addEventListener("invalid", validateDueDate);
form.addEventListener("submit", event => {
  event.preventDefault();
  const name = fields.name.value.trim();
  if (!name) {
    fields.name.setCustomValidity("Escribe un título para la tarea.");
    fields.name.reportValidity();
    return;
  }
  if (!validateDueDate()) {
    fields.due.reportValidity();
    return;
  }
  const previous = editingId && tasks.get(editingId);
  if (editingId && !previous) {
    closeEditor();
    notify("Esta tarea se eliminó en otra pestaña.");
    return;
  }
  const task = {
    id: previous?.id || Array.from(crypto.getRandomValues(new Uint32Array(4)), number => number.toString(16).padStart(8, "0")).join(""),
    created: previous?.created ?? Date.now(), name, description: fields.description.value.trim(),
    assignee: fields.assignee.value.trim(), status: fields.status.value, priority: fields.priority.value, due: fields.due.value
  };
  saveTask(task);
  if (filter.value !== "all" && filter.value !== task.status) filter.value = task.status;
  closeEditor();
  render();
  focusCard(task.id);
  announce(previous ? "Cambios guardados." : "Tarea creada.");
});

/* Estados y movimiento de tarjetas */
function changeStatus(id, status, focus) {
  const task = tasks.get(id);
  if (!task || !Object.hasOwn(states, status) || task.status === status) return;
  saveTask({ ...task, status });
  if (filter.value !== "all") filter.value = status;
  render();
  if (focus) focusCard(id);
  announce(task.name + " · " + states[status].label);
}
board.addEventListener("change", event => {
  if (event.target.matches(".status-control select")) changeStatus(event.target.closest(".task").dataset.id, event.target.value, true);
});
board.addEventListener("dragstart", event => {
  const card = event.target.closest(".task");
  if (!card || event.target.closest("select")) return;
  draggingId = card.dataset.id;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", draggingId);
  card.classList.add("dragging");
});
function clearDrag() {
  draggingId = null;
  board.querySelectorAll(".dragging,.drag-over").forEach(node => node.classList.remove("dragging", "drag-over"));
}
board.addEventListener("dragover", event => {
  const column = event.target.closest(".lane");
  if (!draggingId || !column) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  board.querySelectorAll(".lane").forEach(node => node.classList.toggle("drag-over", node === column));
});
board.addEventListener("dragleave", event => {
  if (!board.contains(event.relatedTarget)) board.querySelector(".drag-over")?.classList.remove("drag-over");
});
board.addEventListener("drop", event => {
  const column = event.target.closest(".lane");
  if (!draggingId || !column) return;
  event.preventDefault();
  const id = draggingId;
  clearDrag();
  changeStatus(id, column.dataset.state, false);
});
board.addEventListener("dragend", clearDrag);

/* Eliminación y restauración */
document.querySelector("#delete-task").addEventListener("click", () => {
  const task = tasks.get(editingId);
  if (!task) return;
  try {
    localStorage.removeItem(taskPrefix + task.id);
  } catch {
    notify("No se pudo guardar la eliminación. Inténtalo otra vez.");
    closeEditor();
    return;
  }
  tasks.delete(task.id);
  deletedTask = task;
  closeEditor();
  render();
  document.querySelector("#new-task").focus();
  notify("Tarea eliminada.", true);
});
document.querySelector("#undo").addEventListener("click", () => {
  if (!deletedTask) return;
  const task = deletedTask;
  deletedTask = null;
  notice.hidden = true;
  saveTask(task);
  if (filter.value !== "all") filter.value = task.status;
  render();
  focusCard(task.id);
  announce("Tarea restaurada.");
});
document.querySelector("#dismiss").addEventListener("click", () => {
  notice.hidden = true;
  document.querySelector("#new-task").focus();
});

/* Sincronización entre pestañas */
window.addEventListener("storage", event => {
  if (event.key === timerKey || event.key === null) {
    timer = loadTimer();
    drawTimer();
    if (event.key !== null) { refreshTaskPicker([...tasks.values()]); return; }
  }
  if (event.key !== null && !event.key.startsWith(taskPrefix)) return;
  try {
    if (event.key === null) {
      tasks.clear();
      loadTasks();
    } else {
      const task = readTask(event.key, localStorage.getItem(event.key));
      if (task) tasks.set(task.id, task);
      else tasks.delete(event.key.slice(taskPrefix.length));
    }
    render();
  } catch {
    notify("El navegador no pudo actualizar el tablero.");
  }
});

/* Calendario */
function updateDate() {
  const now = new Date();
  dayKey = localDate(now);
  fields.due.min = dayKey;
  if (dialog.open) validateDueDate();
  const today = document.querySelector("#today");
  today.dateTime = dayKey;
  const format = window.matchMedia("(max-width: 750px)").matches
    ? { day: "numeric", month: "short" }
    : { weekday: "short", day: "numeric", month: "long", year: "numeric" };
  today.replaceChildren(calendarIcon(), new Intl.DateTimeFormat("es", format).format(now));
}

/* Ilustración de la cabecera */
function drawSkyline() {
  const canvas = document.querySelector("#skyline");
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.clientHeight) return;
  const h = 124;
  const w = Math.round(canvas.clientWidth / canvas.clientHeight * h);
  canvas.width = w;
  canvas.height = h;
  let seed = 83017;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function rect(x, y, width, height, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
  }

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#211932");
  sky.addColorStop(.50, "#55416f");
  sky.addColorStop(.79, "#b074a7");
  sky.addColorStop(1, "#443458");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < w / 3; i++) {
    const x = Math.floor(random() * w);
    const y = Math.floor(random() * 76);
    rect(x, y, 1, 1, random() < .35 ? "#ded2ed" : "#8f78a6");
    if (i % 21 === 0) {
      rect(x - 1, y, 3, 1, "#e9d9ff");
      rect(x, y - 1, 1, 3, "#e9d9ff");
    }
  }

  const sunX = w * (w < 350 ? .82 : .74);
  const sunY = 50;
  const radius = 30;
  const bands = ["#ffdeae", "#ffcbab", "#ffb5b0", "#f49fba", "#e88abd", "#d27fba"];
  for (let y = -radius; y <= radius; y++) {
    if (y > 4 && (y + 2) % 6 < (y > 17 ? 3 : 1)) continue;
    const half = Math.floor(Math.sqrt(radius * radius - y * y));
    const color = bands[Math.min(5, Math.floor((y + radius) / 10))];
    rect(sunX - half, sunY + y, half * 2, 1, color);
  }

  for (let x = 0; x < w; x += 3) {
    const ridge = 81 + Math.sin(x / 29) * 6 + Math.sin(x / 16 + .5) * 6 + Math.sin(x / 47) * 7;
    rect(x, ridge, 3, h - ridge, "#615279");
  }
  for (let x = 0; x < w; x += 2) {
    const ridge = 90 + Math.sin(x / 21 + 2) * 8 + Math.sin(x / 41) * 7;
    rect(x, ridge, 2, h - ridge, "#493b62");
  }

  function buildings(start, ground, far) {
    const faces = far ? ["#413650", "#453954", "#4b3c5c"] : ["#252337", "#2d293d", "#322b43"];
    const light = far ? ["#937298", "#786586"] : ["#d88da9", "#956c9f", "#e2af98", "#89a4b7"];
    let x = start;
    while (x < w) {
      const bw = Math.floor(7 + random() * (far ? 11 : 17));
      const bh = Math.floor((far ? 7 : 13) + random() * (far ? 18 : 27));
      const y = ground - bh;
      const face = faces[Math.floor(random() * faces.length)];
      rect(x, y, bw, bh, face);
      rect(x + 2, y - 2, bw - 5, 3, face);
      rect(x, y, bw, 1, far ? "#6a5478" : "#7f6580");
      if (random() < .45) {
        rect(x + 3, y - 5, 4, 5, face);
        rect(x + 4, y - 9, 1, 5, face);
      }
      if (!far) rect(x + bw - 3, y + 1, 3, bh - 1, "#242031");
      for (let yy = y + 4; yy < ground - 2; yy += 4) {
        for (let xx = x + 2; xx < x + bw - 3; xx += 4) {
          if (random() < (far ? .20 : .34)) rect(xx, yy, far ? 1 : 2, 1, light[Math.floor(random() * light.length)]);
        }
      }
      x += bw + Math.floor(random() * 5) + 1;
    }
  }
  buildings(w * .18, 105, true);
  buildings(w * .30, 113, false);

  const tower = Math.round(w * .87);
  rect(tower - 7, 66, 15, 48, "#282538");
  rect(tower - 4, 55, 9, 15, "#393046");
  rect(tower - 11, 53, 23, 5, "#352a47");
  rect(tower - 8, 51, 17, 2, "#ac8da9");
  rect(tower - 10, 55, 21, 1, "#d59ab1");
  rect(tower - 3, 47, 7, 5, "#46364f");
  rect(tower, 33, 1, 17, "#ac8ca9");
  rect(tower, 32, 1, 2, "#ffb5b0");
  for (let y = 71; y < 110; y += 5) rect(tower + 3, y, 2, 2, "#95769d");

  rect(0, 112, w, 12, "#201d2e");
  rect(0, 113, w, 1, "#55425d");
  for (let i = 0; i < w * .36; i++) {
    const x = random() * w;
    const y = 115 + random() * 9;
    rect(x, y, 1 + random() * 8, 1, ["#2e283d", "#3e3046", "#5c425a"][i % 3]);
  }
}

/* Pomodoro */
const timerKey = "organizador.pomodoro.v1";
const durations = { focus: 25 * 60_000, break: 5 * 60_000 };
const modeInput = document.querySelector("#timer-mode");
const taskInput = document.querySelector("#timer-task");
const clockFace = document.querySelector("#timer-clock");
const toggleTimer = document.querySelector("#timer-toggle");
const resetTimer = document.querySelector("#timer-reset");
const pageTitle = document.title;
let tick = null;

function newTimer(mode = "focus", taskId = "") {
  return { mode, remaining: durations[mode], endsAt: null, taskId };
}

function loadTimer() {
  try {
    const saved = JSON.parse(localStorage.getItem(timerKey));
    if (saved && Object.hasOwn(durations, saved.mode) && Number.isFinite(saved.remaining) &&
        saved.remaining > 0 && saved.remaining <= durations[saved.mode] &&
        (saved.endsAt === null || Number.isFinite(saved.endsAt) && saved.endsAt > 0)) {
      return { ...saved, taskId: typeof saved.taskId === "string" ? saved.taskId : "" };
    }
  } catch {
    return newTimer();
  }
  return newTimer();
}

let timer = loadTimer();

function saveTimer() {
  try {
    localStorage.setItem(timerKey, JSON.stringify(timer));
  } catch {
    announce("El temporizador seguirá activo en esta pestaña.");
  }
}

function refreshTaskPicker(ordered) {
  if (timer.taskId && !tasks.has(timer.taskId)) {
    timer.taskId = "";
    saveTimer();
  }
  const options = [new Option("Sin tarea asignada", "")];
  for (const task of ordered) {
    if (task.status !== "done" || task.id === timer.taskId) {
      options.push(new Option(task.name, task.id));
    }
  }
  taskInput.replaceChildren(...options);
  taskInput.value = timer.taskId;
}

function drawTimer() {
  if (timer.endsAt !== null && timer.endsAt <= Date.now()) {
    const finishedFocus = timer.mode === "focus";
    timer = newTimer(finishedFocus ? "break" : "focus", timer.taskId);
    saveTimer();
    notify(finishedFocus ? "Enfoque terminado. Tu descanso de 5 minutos está listo." : "Descanso terminado. Puedes empezar otro bloque de enfoque.");
  }
  const running = timer.endsAt !== null;
  const seconds = Math.ceil((running ? Math.max(0, timer.endsAt - Date.now()) : timer.remaining) / 1000);
  const minutesText = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secondsText = String(seconds % 60).padStart(2, "0");
  const time = minutesText + ":" + secondsText;
  const action = running ? "Pausar" : timer.remaining < durations[timer.mode] ? "Continuar" : "Iniciar";
  if (clockFace.textContent !== time) clockFace.textContent = time;
  toggleTimer.classList.toggle("running", running);
  toggleTimer.lastElementChild.textContent = action;
  modeInput.value = timer.mode;
  modeInput.disabled = running;
  resetTimer.disabled = !running && timer.remaining === durations[timer.mode];
  document.title = running ? time + " · " + (timer.mode === "focus" ? "Enfoque" : "Descanso") + " | " + pageTitle : pageTitle;
  if (running && tick === null) tick = window.setInterval(drawTimer, 250);
  if (!running && tick !== null) {
    clearInterval(tick);
    tick = null;
  }
}

toggleTimer.addEventListener("click", () => {
  drawTimer();
  if (timer.endsAt === null) {
    timer.endsAt = Date.now() + timer.remaining;
  } else {
    timer.remaining = Math.max(1, timer.endsAt - Date.now());
    timer.endsAt = null;
  }
  saveTimer();
  drawTimer();
});
resetTimer.addEventListener("click", () => {
  timer = newTimer(timer.mode, timer.taskId);
  saveTimer();
  drawTimer();
});
modeInput.addEventListener("change", () => {
  timer = newTimer(modeInput.value, timer.taskId);
  saveTimer();
  drawTimer();
});
taskInput.addEventListener("change", () => {
  timer.taskId = taskInput.value;
  saveTimer();
});

/* Inicio */
function scheduleDateUpdate() {
  const next = new Date();
  next.setHours(24, 0, 0, 0);
  window.setTimeout(() => {
    updateDate();
    render();
    scheduleDateUpdate();
  }, Math.max(1, next.getTime() - Date.now()));
}

initialize();
updateDate();
render();
drawSkyline();
drawTimer();
scheduleDateUpdate();
window.addEventListener("resize", () => { drawSkyline(); updateDate(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (dayKey !== localDate()) { updateDate(); render(); }
  drawTimer();
});
