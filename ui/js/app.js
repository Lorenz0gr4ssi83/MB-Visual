// MB Desk - guscio dell'applicazione: schede, apertura file, trascinamento, scelta del visualizzatore, pagina formati.
import {
  api, baseName, button, confirmBox, dirName, el, extOf, fmtSize, isDesktop, modal, pickFiles, pickFolder,
  pickSavePath, readRange, toast, waitJob, WEB,
} from "./core.js";
import { licenseGate, showAccount, accountInfo, licenseReport, licenseChange, licenseNewKey, sendFeedback, autoReport } from "./license.js";
import { setupMobileQr } from "./mobileqr.js";
import { initTouch, afterMount } from "./touch.js";
import { attachSidePanels } from "./sidepanel.js";
import { initStats, track, trackError, showStatsSettings } from "./stats.js";
import { initComponents, isOn, compFor, inviteChip, needComp, showComponents, needsFirstRun, ICON as COMP_ICON } from "./components.js";
import { t as tr, tn, has as trHas, LANG, LANGS, LOCALE, MANUAL, keyName, setLanguage } from "./i18n.js";

const $ = id => document.getElementById(id);
// telefono (lato corto sotto i 600 px, classe decisa in index.html): guscio da app mobile in ui/js/phone.js
const PHONE = document.documentElement.classList.contains("phone");
let phoneUi = null;

// Mac: le scorciatoie si fanno con Cmd. I gestori dell'app guardano ctrlKey: prima di loro (fase di cattura) un Cmd
// premuto vale come Ctrl. Le funzioni native di WebKit (copia, incolla nei campi di testo) restano quelle del Mac.
if (/Mac/.test(navigator.platform || navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent)) {
  const asCtrl = e => { if (e.metaKey && !e.ctrlKey) Object.defineProperty(e, "ctrlKey", { get: () => true }); };
  for (const type of ["keydown", "keyup", "mousedown", "pointerdown", "click", "dblclick"]) window.addEventListener(type, asCtrl, true);
}

const VIEWER_NAMES = {
  pdf: "PDF", signed: tr("app.documento_firmato"), docx: "Word", sheet: tr("app.foglio_calcolo"), pptx: tr("app.presentazione"),
  office: tr("app.documento_office_libreoffice"), text: tr("app.testo_codice"), markdown: "Markdown", html: tr("app.pagina_web"),
  image: tr("app.immagine"), svg: "SVG", media: tr("app.audio_video"), cad2d: tr("app.disegno_cad_2d"), model3d: tr("app.modello_3d"), inventor: tr("app.documento_inventor"),
  external: tr("app.programma_esterno"), archive: tr("app.archivio"), email: tr("app.email"), epub: "eBook", font: "Font",
  dwf: tr("app.pubblicazione_dwf"), sqlite: tr("app.database_sqlite"), video: tr("app.montaggio_video"), publisher: tr("app.pubblicazione_publisher"), visio: tr("app.diagramma_visio"), project: tr("app.piano_progetto"), gis: tr("app.mappa_gis"), bcf: tr("app.segnalazioni_bim_bcf"), hex: tr("app.esadecimale_byte_grezzi"), oo: tr("app.word_excel_powerpoint_onlyoffice"), compare: tr("app.confronto_revisioni"),
  solidcad: tr("app.solidworks_solid_edge"), creo: "Creo", midi: "MIDI", recover: tr("feedback.file_non_supportato"),
  dicom: tr("app.immagine_medica_dicom"), calendar: tr("app.calendario"), contacts: tr("app.contatti"), cert: tr("app.certificato_digitale"),
  iwork: "Apple iWork", hpgl: tr("app.plotter_hpgl"), scidata: tr("app.dati_scientifici"), revit: "Revit",
  mail: tr("mail.posta"), mailcompose: tr("mail.nuovo_messaggio"),
};
// documenti che sul PC si aprono nell'editor ONLYOFFICE integrato (modifica completa come nei programmi originali)
const OO_EXTS = new Set(["docx", "docm", "dotx", "dotm", "doc", "dot", "rtf", "odt", "ott", "fodt", "xlsx", "xlsm", "xltx", "xltm", "xls", "xlt", "ods", "fods", "csv",
  "pptx", "pptm", "potx", "potm", "ppsx", "ppsm", "ppt", "pps", "pot", "odp", "otp", "fodp"]);
const TEXT_VIEWERS = new Set(["text", "markdown", "html", "svg"]);
const SNIFF_FAMILY = {
  pdf: ["pdf"], signed: ["signed"], media: ["media", "audio"], archive: ["archive"], image: ["image", "image-raw"],
  zip: ["word", "sheet", "pptx", "publisher", "visio", "office-lo", "archive", "mesh3d", "ebook"], sqlite: ["database"], ebook: ["ebook"],
  ole: ["publisher", "visio", "project", "office-lo", "sheet", "email", "archive", "image", "solidcad"], project: ["project"], cad2d: ["cad2d"], ifc: ["mesh3d"], cad3d: ["cad3d"],
  mesh3d: ["mesh3d"], pointcloud: ["pointcloud"], font: ["font"], svg: ["svg"], html: ["html"], email: ["email"], vis3d: ["vis3d"],
  dicom: ["dicom"], iwork: ["iwork"], scidata: ["scidata"], cert: ["cert"], creo: ["creo"], midi: ["midi"], piping: ["piping"],
};
const NAME_AS_EXT = { makefile: "makefile", dockerfile: "dockerfile", containerfile: "containerfile", license: "txt", readme: "txt",
  ".gitignore": "gitignore", ".gitattributes": "gitattributes", ".editorconfig": "editorconfig", ".env": "env", ".htaccess": "htaccess", dicomdir: "dcm" };

let REG = null;          // formats.json
let EXT = new Map();     // estensione -> [categorie]
let TOOLS = {};
const tabs = [];
const seen = [];         // schede in ordine di visualizzazione (per il tasto indietro)
let active = null;

// ------------------------------------------------------------------ registro formati
async function loadRegistry() {
  REG = await (await fetch("formats.json")).json();
  for (const c of REG.categories) for (const e of c.exts) {
    if (!EXT.has(e)) EXT.set(e, []);
    if (!EXT.get(e).includes(c)) EXT.get(e).push(c);
  }
  try { TOOLS = (await api("tools")).tools; } catch { TOOLS = {}; }
  await initComponents(); // componenti scelti all'installazione (ui/js/components.js)
}

// Creo / Pro/ENGINEER salva ogni versione con un numero in fondo: pezzo.prt.3, assieme.asm.12
const CREO_VERSIONED = /\.(prt|asm|drw|frm)\.\d+$/;
function extFor(name) {
  const low = name.toLowerCase();
  if (NAME_AS_EXT[low]) return NAME_AS_EXT[low];
  const cv = low.match(CREO_VERSIONED);
  if (cv) return cv[1];
  return extOf(name);
}

export function resolveCategory(name, sniff) {
  const ext = extFor(name);
  const cands = EXT.get(ext) || [];
  // immagini DICOM senza estensione (IM000001 dei CD medici, o con UID numerici come nome): riconosciute dal contenuto
  if (!cands.length && (!ext || /^\d+$/.test(ext)) && sniff?.kind === "dicom") return { cat: REG.categories.find(c => c.id === "dicom") || null, ext };
  if (!cands.length) return { cat: null, ext };
  if (cands.length === 1) return { cat: cands[0], ext };
  // dati geografici: precedenza alla mappa GIS (TIFF e ZIP solo se georeferenziati / con shapefile: vedi gisViewer)
  const gis = cands.find(c => c.id === "gis");
  if (gis && !["tif", "tiff", "zip"].includes(ext)) return { cat: gis, ext };
  const kind = sniff && sniff.kind;
  const fam = SNIFF_FAMILY[kind] || [];
  let best = cands[0], score = -1;
  for (const c of cands) {
    let s = 0;
    if (fam.includes(c.id)) s += 2;
    const texty = TEXT_VIEWERS.has(c.viewer);
    if (kind === "text" && texty) s += 1;
    if (kind && kind !== "text" && !texty) s += 1;
    // contenuto binario non riconosciuto (es. .sln audio grezzo di Asterisk e non soluzione di Visual Studio): mai l'editor di testo
    if (sniff && !kind && !texty) s += 1;
    if (s > score) { score = s; best = c; }
  }
  return { cat: best, ext };
}

// estensione che l'app non conosce: il tipo si riconosce dal contenuto (firme e poi i motori stessi, Pillow/FFmpeg/7-Zip:
// mbvisual/recover.py probe_open). null se nessuno lo sa leggere: allora "File non supportato". Nella web app solo le firme.
const TEXTISH = new Set(["text", "svg", "html", "project", "cad2d", "pointcloud"]);
const KIND_EXT = { pdf: "pdf", text: "txt", svg: "svg", html: "html", zip: "zip", sqlite: "sqlite", archive: "7z", image: "png", media: "mp4", cad2d: "dwg",
  mesh3d: "glb", ifc: "ifc", cad3d: "step", project: "xml", signed: "p7m", piping: "c2", midi: "mid", pointcloud: "las", email: "eml", font: "ttf" };
async function contentType(path, info) {
  let ext = null, label = null;
  if (WEB) { ext = KIND_EXT[info.sniff?.kind] || null; label = info.sniff?.descr; }
  else {
    const r = await api("recover", { op: "probe", path }, { allowFail: true }).catch(() => null);
    const g = r?.guesses?.find(x => x.certezza !== "bassa" && EXT.has(x.ext));
    if (g) { ext = g.ext; label = g.label; }
    else if (r?.probe) { ext = EXT.has(r.probe.ext) ? r.probe.ext : { image: "tga", media: "mkv", archive: "7z" }[r.probe.kind]; label = r.probe.label; } // tga = immagine decodificata dal motore
  }
  if (!ext || !EXT.has(ext)) return null;
  const { cat } = resolveCategory("x." + ext, info.sniff);
  return cat ? { cat, ext, label: label || ext.toUpperCase() } : null;
}

// ------------------------------------------------------------------ badge per tipo di file
const BADGE_COLOR = { pdf: "pdf", signed: "sig", word: "doc", "office-lo": "doc", sheet: "xls", pptx: "ppt", publisher: "cad", visio: "doc", project: "xls", cad2d: "cad",
  cad3d: "3d", mesh3d: "3d", pointcloud: "3d", navisworks: "3d", inventor: "3d", "inventor-doc": "cad", solidcad: "3d", creo: "3d", vis3d: "3d", piping: "3d", sketchup: "3d", image: "img", "image-raw": "img", svg: "img", media: "av", audio: "av", midi: "av", videoproject: "av", bcf: "3d",
  archive: "zip", email: "mail", text: "code", markdown: "code", html: "code", ebook: "code", font: "code", database: "db", gis: "img",
  dicom: "img", calendar: "mail", contacts: "mail", cert: "sig", iwork: "doc", hpgl: "cad", scidata: "db", revit: "3d" };
export function badgeFor(name, isDir = false) {
  if (isDir) return el("span", { class: "badge" }, "DIR");
  const { cat, ext } = resolveCategory(name, null);
  const label = (ext || "?").slice(0, 4).toUpperCase();
  const b = el("span", { class: "badge" }, label);
  b.style.setProperty("--c", `var(--t-${cat ? BADGE_COLOR[cat.id] || "bin" : "bin"})`); // badge tenue del colore del tipo (app.css)
  return b;
}

// ------------------------------------------------------------------ schede
const ICON_HOME = '<svg viewBox="0 0 24 24"><path d="M4 11l8-6 8 6v9H4zM10 20v-5h4v5"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICON_MAIL = '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/></svg>';
const ICON_MAIL_NEW = '<svg viewBox="0 0 24 24"><path d="M20 12.5V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h8.5"/><path d="M3.5 6.5l8.5 6.5 3-2.3M18 3.5l2.5 2.5-5 5H13V8.5z"/></svg>';
const ICON_FORMATS = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>';
function renderTabs() {
  const box = $("tabs");
  box.innerHTML = "";
  // la linguetta Home (pagina per trascinare e aprire i file) all'estrema sinistra, "Chiudi tutto" all'estrema destra
  const fmtOpen = !$("formats").hidden;
  const atHome = !active && !fmtOpen;
  box.append(el("div", { class: "tab home-tab" + (atHome ? " active" : ""), role: "tab", title: tr("app.home_trascina_qui_i_file"), onclick: () => activate(null) },
    el("span", { html: ICON_HOME }), el("span", { class: "name" }, tr("app.home"))));
  for (const t of tabs) {
    const b = el("div", { class: "tab" + (t === active && !fmtOpen ? " active" : ""), role: "tab", title: t.path.startsWith("mail://") ? t.name : t.path, onclick: () => activate(t) },
      t.path.startsWith("mail://") ? el("span", { html: t.viewer === "mail" ? ICON_MAIL : ICON_MAIL_NEW }) : badgeFor(t.info?.nome || t.name),
      el("span", { class: "name" }, t.name + (t.forced && !t.path.startsWith("mail://") ? "  ·  " + VIEWER_NAMES[t.viewer] : "")),
      t.dirty ? el("span", { class: "dot", title: tr("app.modifiche_non_salvate") }) : null,
      el("button", { class: "x", title: tr("common.chiudi"), html: ICON_X, onclick: e => { e.stopPropagation(); closeTab(t); } }));
    b.addEventListener("auxclick", e => { if (e.button === 1) closeTab(t); });
    box.append(b);
  }
  // l'elenco dei formati si consulta in una scheda a parte
  if (fmtOpen) box.append(el("div", { class: "tab active", role: "tab", title: tr("idx.elenco_completo_formati_supportati") },
    el("span", { html: ICON_FORMATS }), el("span", { class: "name" }, tr("idx.formati")),
    el("button", { class: "x", title: tr("common.chiudi"), html: ICON_X, onclick: e => { e.stopPropagation(); toggleFormats(); } })));
  box.append(el("button", { class: "tab-closeall", title: tr("app.chiudi_tutti_i_file_aperti"), disabled: !tabs.length || undefined, onclick: closeAll },
    el("span", { html: ICON_X }))); // solo icona: piu' spazio ai nomi dei file (il testo e' nel suggerimento)
  box.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  const has = !!active;
  const isFile = has && !active.path.startsWith("mail://");
  for (const id of ["btn-as", "btn-folder", "btn-external", "btn-info", "btn-convert"]) $(id).disabled = !isFile;
  if (active?.viewer === "recover") $("btn-as").disabled = true; // file non supportato: nessun altro modo di aprirlo
  $("home").hidden = has || fmtOpen;
  $("views").hidden = !has || fmtOpen;
  document.body.classList.toggle("at-home", atHome);
  $("btn-home").classList.toggle("on", atHome);
  $("btn-mail")?.classList.toggle("on", !!active && active.viewer === "mail" && !fmtOpen);
  updateStatus();
  try { window.pywebview?.api?.set_dirty?.(tabs.filter(t => t.dirty).length); } catch { /* */ } // per la domanda alla chiusura
  if (phoneUi) window.dispatchEvent(new Event("mbv-tabs")); // telefono: barra del documento e schermate
}

function updateStatus() {
  const t = active;
  const virt = t && (t.path.startsWith("web://") || t.path.startsWith("mail://"));
  $("st-path").textContent = t ? (virt ? t.info?.nome || t.name : t.path) : tr("app.pronto");
  $("st-path").title = t && !virt ? t.path : ""; // percorsi lunghi: completi al passaggio del mouse
  $("st-type").textContent = t ? VIEWER_NAMES[t.viewer] + (t.info?.sniff?.descr ? " · " + t.info.sniff.descr : "") : "";
  $("st-size").textContent = t && !t.path.startsWith("mail://") ? fmtSize(t.info?.size) : "";
  $("st-extra").textContent = t?.extra || "";
  // percorso del file attivo a destra nella barra comandi: due cartelle e il nome
  const cr = $("crumb");
  cr.innerHTML = "";
  const fmt = !$("formats").hidden;
  const parts = t && !fmt && !virt && !t.untitled ? t.path.split(/[\\/]/).filter(Boolean) : [];
  const segs = parts.length ? parts.slice(-3) : [fmt ? tr("idx.formati") : t ? t.name : tr("app.home")];
  if (!parts.length) segs.unshift("MB Desk");
  segs.forEach((s, i) => {
    if (i) cr.insertAdjacentHTML("beforeend", '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>');
    cr.append(el(i === segs.length - 1 ? "b" : "i", {}, s));
  });
  cr.title = t?.path || "";
}

function activate(t) {
  if (!$("formats").hidden) { $("formats").hidden = true; $("btn-formats").classList.remove("on"); }
  active = t;
  if (t) { const i = seen.indexOf(t); if (i >= 0) seen.splice(i, 1); seen.push(t); }
  for (const x of tabs) x.view.hidden = x !== t;
  renderTabs();
  if (t?.api?.onShow) try { t.api.onShow(); } catch { /* */ }
  document.title = t ? t.name + " - MB Desk" : "MB Desk";
}

// "Vuoi salvare?" per un file modificato (o nuovo mai salvato): true = si puo' chiudere
async function settle(t) {
  if (!t.dirty) return true;
  activate(t);
  const r = await modal(tr("app.vuoi_salvare"), el("p", {}, t.untitled ? tr("app.0_file_nuovo_non_ancora", t.name) : tr("app.vuoi_salvare_modifiche_0", t.name)),
    [{ label: tr("common.annulla"), value: null }, { label: tr("app.non_salvare"), value: "no" }, { label: tr("common.salva"), value: "si", primary: true }]);
  if (!r) return false;
  if (r === "no") return true;
  await save(false);
  return !t.dirty;
}
// chiusura della finestra dell'app (app.py la ferma se ci sono file non salvati e chiama questa funzione)
async function askQuit() {
  for (const t of tabs.filter(x => x.dirty)) if (!(await settle(t))) return;
  window.pywebview?.api?.quit?.();
}

async function closeAll() {
  for (const t of tabs.filter(x => x.dirty)) if (!(await settle(t))) return;
  for (const t of [...tabs]) { try { t.api?.dispose?.(); } catch { /* */ } t.view.remove(); }
  tabs.length = 0;
  seen.length = 0;
  activate(null);
}

async function closeTab(t) {
  if (!(await settle(t))) return;
  try { t.api?.dispose?.(); } catch { /* */ }
  t.view.remove();
  const i = tabs.indexOf(t);
  tabs.splice(i, 1);
  if (seen.includes(t)) seen.splice(seen.indexOf(t), 1);
  if (active === t) active = seen[seen.length - 1] || tabs[i] || tabs[i - 1] || null;
  activate(active);
}

// ------------------------------------------------------------------ recenti (nel menu Apri)
function recentList() {
  try { return JSON.parse(localStorage.getItem("mbv-recent") || "[]"); } catch { return []; }
}

function remember(path) {
  if (/[\\/]MBVisual[\\/](estratti|archivi|email|caricati|office|media|immagini)[\\/]/i.test(path)) return; // file temporanei
  try {
    const list = recentList().filter(r => r.path !== path);
    list.unshift({ path, name: baseName(path), t: Date.now() });
    localStorage.setItem("mbv-recent", JSON.stringify(list.slice(0, 20)));
  } catch { /* */ }
}

const ICON_FILE = '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v4h4"/></svg>';
const ICON_NEW = '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6"/></svg>';
const ICON_FOLDER = '<svg viewBox="0 0 24 24"><path d="M3 4h7v16H3zM14 4h7v7h-7zM14 14h7v6h-7z"/></svg>';

function closeMenus() { for (const id of ["menu-open", "menu-as", "menu-file"]) $(id).hidden = true; }
function placeMenu(m, anchor) {
  // dentro lo schermo anche sul telefono: larghezza vera del menu (prima su schermi stretti finiva a sinistra fuori schermo)
  const r = anchor.getBoundingClientRect();
  m.style.maxWidth = Math.min(470, innerWidth - 16) + "px";
  m.style.left = "8px";
  m.style.top = r.bottom + 4 + "px";
  m.hidden = false;
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px";
  m.style.maxHeight = Math.max(160, innerHeight - r.bottom - 12) + "px";
}

function openMenu(anchor) {
  const m = $("menu-open");
  if (!m.hidden) { m.hidden = true; return; }
  closeMenus();
  m.innerHTML = "";
  const item = (icon, text, hint, fn) => { const b = el("button", { onclick: () => { m.hidden = true; fn(); } }); b.insertAdjacentHTML("beforeend", icon); b.append(el("span", {}, text)); if (hint) b.append(el("span", { class: "hint" }, hint)); return b; };
  m.append(item(ICON_FILE, tr("app.apri_file"), "Ctrl+O", doOpen));
  if (!WEB) m.append(item(ICON_FOLDER, tr("app.cartella_progetto"), "", chooseExplorerFolder));
  if (WEB) m.append(item(ICON_SCAN, tr("scanner.menu"), "", doScan));
  m.append(el("hr"), el("div", { class: "sec label" }, tr("app.recenti")));
  // nella web app i file non restano disponibili dopo la chiusura: i recenti non si possono riaprire
  const list = WEB ? [] : recentList();
  if (!list.length) m.append(el("div", { class: "empty" }, WEB ? tr("app.web_app_i_file_restano") : tr("app.nessun_file_aperto_recente")));
  for (const r of list) {
    m.append(el("button", { class: "rec", title: r.path, onclick: () => { m.hidden = true; openPaths([r.path]); } },
      badgeFor(r.name), el("span", { class: "nm" }, r.name), el("span", { class: "pt" }, dirName(r.path))));
  }
  if (list.length) m.append(el("hr"), item("", tr("app.svuota_l_elenco_recenti"), "", () => { try { localStorage.removeItem("mbv-recent"); } catch { /* */ } }));
  placeMenu(m, anchor);
}

const ICON_SAVE = '<svg viewBox="0 0 24 24"><path d="M5 3h11l3 3v15H5zM8 3v6h8V3M8 21v-7h8v7"/></svg>';
const ICON_CONVERT = '<svg viewBox="0 0 24 24"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>';
const ICON_SAVEAS = '<svg viewBox="0 0 24 24"><path d="M5 3h11l3 3v6M5 3v18h7M8 3v6h8V3M17 15v6M14 18h6"/></svg>';
const ICON_UPD = '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>';
// menu File: nuovo, salva, salva con nome, aggiornamenti (le voci di apertura stanno nel menu Apri)
const ICON_COMPONENTS = '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M17 13.5v7M13.5 17h7"/></svg>';
const ICON_ACCOUNT = '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>';
// stampa professionale (ui/js/print.js, mbvisual/stampa.py): solo app per PC
const ICON_PRINT = '<svg viewBox="0 0 24 24"><path d="M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z"/></svg>';
async function doPrint(batch = false) {
  if (WEB) return toast(tr("app.stampa_solo_pc"), true);
  track("fn", batch ? "stampa_lotti" : "stampa");
  if (batch && !(await needComp("cad"))) return;
  const m = await import("./print.js");
  if (batch) m.openBatchPrint();
  else if (active) m.openPrint(active);
  else m.openBatchPrint();
}
const ICON_STATS = '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>';
function fileMenu(anchor) {
  const m = $("menu-file");
  if (!m.hidden) { m.hidden = true; return; }
  closeMenus();
  m.innerHTML = "";
  const item = (icon, text, hint, fn, disabled = false) => { const b = el("button", { disabled: disabled || undefined, onclick: () => { m.hidden = true; fn(); } }); b.insertAdjacentHTML("beforeend", icon); b.append(el("span", {}, text)); if (hint) b.append(el("span", { class: "hint" }, hint)); return b; };
  const gated = (comp, b) => (isOn(comp) ? [b] : []);
  m.append(item(ICON_NEW, tr("app.crea_nuovo"), "Ctrl+N", doNew),
    item(ICON_SAVE, tr("common.salva"), "Ctrl+S", () => save(false), !active),
    item(ICON_SAVEAS, tr("app.salva_nome"), keysText("Ctrl+Shift+S"), () => save(true), !active),
    ...(WEB ? [] : [item(ICON_CONVERT, tr("app.converti_in"), "", () => save(true, true), !active || active.path?.startsWith("mail://"))]),
    ...(WEB ? [] : [item(ICON_PHONE, tr("link.invia_telefono"), "", () => window.MBLink?.sendTab(active), !active || !window.MBLink)]),
    ...(window.MBCloud && isOn("tools") ? [item('<svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z"/></svg>', tr("cloud.salva_nel_cloud"), "", () => window.MBCloud.saveToCloud(), !active)] : []), // ui/js/cloud.js
    ...(WEB ? [] : [item(ICON_PRINT, tr("app.stampa"), "Ctrl+P", () => doPrint(), !active), ...gated("cad", item(ICON_PRINT, tr("app.stampa_lotti"), keysText("Ctrl+Shift+P"), () => doPrint(true)))]),
    item('<svg viewBox="0 0 24 24"><path d="M3 6h18v12H3zM6 9h2M10 9h2M14 9h2M18 9h0M6 13h12"/></svg>', tr("app.scorciatoie_tastiera"), "F1", showShortcuts),
    item('<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>', tr("lang.impostazioni") + " › " + tr("lang.titolo") + "...", LANG.toUpperCase(), showLanguage),
    ...(WEB ? [] : [item(ICON_STATS, tr("lang.impostazioni") + " › " + tr("stat.titolo") + "...", "", showStatsSettings)]));
  if (!WEB && isOn("sign")) m.append(item('<svg viewBox="0 0 24 24"><path d="M3 17c3-1 4-7 6-7s1 6 3 6 3-4 5-4 2 3 4 3M3 21h18"/></svg>', tr("app.firma_digitale"), "", () => import("./firma.js").then(f => f.signDialog({ path: active.path, openFile })), !active?.path)); // ui/js/firma.js
  // confronto tra revisioni (PDF, DWG/DXF, IFC): ui/js/viewers/compare.js
  if (isOn("bim")) m.append(item('<svg viewBox="0 0 24 24"><path d="M4 4h7v16H4zM13 4h7v16h-7M8 9l-2 2 2 2M16 9l2 2-2 2"/></svg>', tr("app.confronta_con"), "", compareWith, !active || active.viewer === "compare" || !COMPARE_EXT.test(extOf(active.info?.nome || active.name))));
  if (WEB && window.MBV_MOBILE) m.append(el("hr"), item(ICON_ACCOUNT, tr("app.account_licenza"), "", showAccount)); // app per cellulari con licenza
  if (!WEB) {
    // conversione a lotti (ui/js/batch.js): cartella del pannello Esplora gia' proposta
    if (isOn("cad")) m.append(item(ICON_TODRAW, tr("todrawing.converti_disegno_menu"), "", () => toDrawing(), !canToDrawing(active)));
    if (isOn("tools")) m.append(item('<svg viewBox="0 0 24 24"><path d="M4 4h10v10H4zM10 10h10v10H10M17 6l3 3-3 3"/></svg>', tr("app.conversione_lotti"), "",
      () => import("./batch.js").then(b => b.openBatch({ paths: exDir && !$("explorer").hidden ? [exDir] : [] }))));
    m.append(el("hr"), item(ICON_COMPONENTS, tr("comp.menu"), "", () => openComponents()),
      item(ICON_ACCOUNT, tr("app.account_licenza"), "", showAccount), item(ICON_UPD, tr("app.verifica_aggiornamenti"), "", () => checkUpdates(true)));
    if (!TOOLS.mac) m.append(item('<svg viewBox="0 0 24 24"><path d="M3 5h8v6H3zM13 5h8v6h-8zM3 13h8v6H3zM13 13h8v6h-8z"/></svg>', tr("app.integrazione_windows"), "", () => import("./shellint.js").then(x => x.showShellIntegration())));
    if (updInfo?.installabile && !updInfo.installata) m.append(item("", tr(TOOLS.mac ? "app.installa_mac_menu" : "app.installa_questo_pc"), "", askInstall));
  }
  placeMenu(m, anchor);
}

// ---- Impostazioni > Lingua: automatica (Windows) o scelta a mano; si applica ricaricando l'interfaccia
async function showLanguage() {
  const box = el("div", { style: { display: "grid", gap: "6px", minWidth: "320px" } });
  const opts = [["", tr(TOOLS.mac ? "lang.automatica_sistema" : "lang.automatica")], ...LANGS];
  for (const [code, name] of opts) {
    const r = el("input", { type: "radio", name: "mbv-lang", value: code });
    r.checked = MANUAL ? code === LANG : code === "";
    box.append(el("label", { style: { display: "flex", gap: "8px", alignItems: "center" } }, r, name));
  }
  box.append(el("p", { class: "note", style: { margin: "6px 0 0", color: "var(--muted)" } }, tr("lang.nota")));
  const ok = await modal(tr("lang.titolo"), box, [{ label: tr("common.annulla"), value: false }, { label: tr("common.ok"), value: true, primary: true }]);
  if (!ok) return;
  const code = box.querySelector("input:checked")?.value ?? "";
  if ((MANUAL ? code === LANG : code === "")) return;
  setLanguage(code);
  if (!tabs.length) return location.reload();
  const now = await modal(tr("lang.titolo"), el("p", {}, tr("lang.ricarica")), [{ label: tr("lang.dopo"), value: false }, { label: tr("lang.ricarica_ora"), value: true, primary: true }]);
  if (!now) return toast(tr("lang.al_prossimo_avvio"));
  for (const t of tabs.filter(x => x.dirty)) if (!(await settle(t))) return;
  for (const t of tabs) t.dirty = false;
  location.reload();
}

// ---- aggiornamento automatico dalla cartella "App per PC" su OneDrive (mbvisual/update.py)
let updInfo = null, updAsked = "";
// aggiornamento rimandato ("Piu' tardi") o trovato con l'app gia' aperta: resta visibile nella barra di stato, cliccabile
function showUpdBadge(r) {
  const s = $("st-version");
  s.textContent = `v${r.attuale.versione} → ${r.disponibile.versione}`;
  s.classList.add("upd-avail");
  s.title = tr("app.aggiornamento_disponibile");
  s.onclick = () => checkUpdates(true);
}
const fmtVer = v => v ? `${v.versione}${v.build && v.build !== "sviluppo" ? " del " + v.build.slice(0, 16).split(" ").map((x, i) => i ? x : x.split("-").reverse().join("/")).join(" ") : ""}` : "";
async function checkUpdates(manual = false) {
  let r;
  try { r = updInfo = await api("update_check"); } catch (e) { if (manual) toast(tr("app.controllo_non_riuscito") + e.message, true); return; }
  updInfo.installata = !r.da_onedrive && r.stato !== "sviluppo" && /\\Programs\\MB Desk\\?$/i.test(r.cartella || "");
  $("st-version").textContent = "v" + r.attuale.versione;
  $("st-version").title = "MB Desk " + fmtVer(r.attuale);
  if (r.stato === "nuova") {
    // controllo periodico: la domanda si fa una volta per versione, poi resta l'avviso nella barra di stato
    if (!manual && updAsked === r.disponibile?.build) return showUpdBadge(r);
    updAsked = r.disponibile?.build || "";
    const ok = await modal(tr("app.aggiornamento_disponibile"), el("div", {},
      el("p", {}, tr("app.disponibile_mb_visual_0", fmtVer(r.disponibile))), el("p", { class: "note" }, tr("app.uso_0_l_app_si", fmtVer(r.attuale)))),
      [{ label: tr("app.piu_tardi"), value: false }, { label: tr("app.aggiorna_ora"), value: true, primary: true }]);
    if (!ok) return showUpdBadge(r);
    if (tabs.some(t => t.dirty) && !(await confirmBox(tr("app.file_non_salvati"), tr("app.ci_sono_modifiche_non_salvate"), tr("app.aggiorna"), true))) return;
    await runUpdateJob("update_apply", tr("app.aggiornamento_mb_visual"), tr("app.aggiornamento_pronto_mb_visual_si"));
    return;
  }
  if (r.stato === "sincronizzazione") {
    if (manual || r.da_onedrive) toast(tr("app.onedrive_sta_ancora_scaricando_mb", r.disponibile?.versione || ""), true, 12000);
    return;
  }
  if (r.da_onedrive && !manual) {
    let asked = false;
    try { asked = localStorage.getItem("mbv-install-asked") === "1"; localStorage.setItem("mbv-install-asked", "1"); } catch { /* */ }
    if (!asked) askInstall();
    return;
  }
  if (!manual) return;
  if (r.stato === "sviluppo") return toast(tr("app.versione_sviluppo_aggiornamenti_valgono_solo"));
  if (r.stato === "nessuna_fonte") {
    const ok = await modal(tr("app.aggiornamenti"), el("p", {}, tr("app.non_trovo_questo_pc_cartella")),
      [{ label: tr("common.annulla"), value: false }, { label: tr("app.scegli_cartella"), value: true, primary: true }]);
    if (!ok) return;
    const folder = await pickFolder();
    if (!folder) return;
    try { await api("update_source", { folder }); return checkUpdates(true); } catch (e) { return toast(e.message, true, 8000); }
  }
  toast(tr("app.hai_gia_l_ultima_versione", fmtVer(r.attuale)));
}
async function askInstall() {
  if (TOOLS.mac) { // Mac: copia in /Applicazioni e riapertura da li' (mbvisual/update.py _install_mac)
    const ok = await modal(tr("app.installa_mac_menu"), el("p", {}, tr("app.installa_mac_testo")),
      [{ label: tr("app.non_ora"), value: false }, { label: tr("app.installa"), value: true, primary: true }]);
    if (ok) await runUpdateJob("update_install", tr("app.installazione_mb_visual"), tr("app.installata_mb_visual_si_riapre"), {});
    return;
  }
  const integ = el("input", { type: "checkbox", checked: true });
  const ok = await modal(tr("app.installa_mb_visual_questo_pc"), el("div", {},
    el("p", {}, tr("app.stai_usando_l_app_direttamente")),
    el("p", {}, tr("app.installandola_questo_pc_senza_diritti")),
    el("label", { style: { display: "flex", gap: "8px" } }, integ, tr("app.integra_esplora_installa"))),
    [{ label: tr("app.non_ora"), value: false }, { label: tr("app.installa"), value: true, primary: true }]);
  if (!ok) return;
  await runUpdateJob("update_install", tr("app.installazione_mb_visual"), tr("app.installata_mb_visual_si_riapre"), { integrazione: integ.checked ? 1 : 0 });
}
// installazione / aggiornamento con finestra di avanzamento (la copia scarica da OneDrive i file "solo online": puo' richiedere minuti)
async function runUpdateJob(route, title, doneText, params = {}) {
  const bar = el("div", { class: "progress" }, el("span"));
  const msg = el("p", {}, tr("app.avvio"));
  const back = $("modal"), body = $("modal-body");
  body.innerHTML = "";
  body.append(el("h3", {}, title), msg, bar, el("p", { class: "note" }, tr("app.non_chiudere_mb_visual_fine")));
  back.hidden = false;
  try {
    const { job } = await api(route, params);
    await waitJob(job, (p, m) => { bar.firstChild.style.width = Math.round(p * 100) + "%"; if (m) msg.textContent = m; });
    bar.firstChild.style.width = "100%";
    msg.textContent = doneText;
  } catch (e) {
    back.hidden = true;
    await modal(title + tr("app.non_riuscita"), el("div", {}, el("p", {}, e.message), el("p", { class: "note" }, tr("app.dettagli_file_mbvisual_aggiornamento_log"))));
  }
}

// nuovo file vuoto (Word, Excel, PowerPoint, PDF, DXF, testo, immagini, database), aperto subito nel suo editor
// ext: tipo scelto da una scorciatoia della home (senza passare dalla galleria)
async function doNew(ext) {
  track("fn", "crea_nuovo");
  const { createNew } = await import("./newfile.js");
  await createNew({ dir: exDir || "", openFile: (p, v, x) => openFile(p, v, x), ext: typeof ext === "string" ? ext : null });
}

// app per telefono: scansione di documenti con la fotocamera -> PDF (ui/js/scanner.js)
const ICON_PHONE = '<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/></svg>';
const ICON_SCAN = '<svg viewBox="0 0 24 24"><path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4M7 9h10M7 12h10M7 15h6"/></svg>';
async function doScan() {
  const { openScanner } = await import("./scanner.js");
  openScanner({ openPdf: f => openFile(window.MBV_API.register(f, f.name)) });
}

async function doOpen() { const ps = await pickFiles(); if (ps?.length) openPaths(ps); }

// ------------------------------------------------------------------ confronto tra due revisioni
const COMPARE_EXT = /^(pdf|dwg|dxf|ifc)$/;
const cmpFam = n => ({ pdf: "pdf", dwg: "cad", dxf: "cad", ifc: "ifc" })[extOf(n)];
async function compareWith() {
  const t = active;
  if (!t || t.viewer === "compare") return;
  const ps = await pickFiles();
  if (!ps?.length) return;
  if (cmpFam(ps[0]) !== cmpFam(t.info?.nome || t.name)) return toast(tr("app.confronto_stesso_tipo"), true, 6000);
  openCompare(t.path, ps[0]);
}
function openCompare(a, b) {
  return openFile(a, "compare", { compareWith: b, fresh: true, displayName: `${baseName(a)} ↔ ${baseName(b)}` });
}

// ------------------------------------------------------------------ esplora cartella di progetto
let exDir = null, exItems = [];
async function chooseExplorerFolder() {
  const d = await pickFolder();
  if (!d) return;
  $("explorer").hidden = false;
  $("btn-explorer").classList.add("on");
  await loadDir(d);
}
async function loadDir(d) {
  try {
    const r = await api("list_dir", { path: d });
    exDir = r.path;
    exItems = r.items;
    try { localStorage.setItem("mbv-exdir", exDir); } catch { /* */ }
    $("ex-path").textContent = exDir;
    $("ex-path").title = exDir;
    renderDir();
  } catch (e) { toast(tr("app.cartella_non_accessibile") + e.message, true); }
}
function renderDir() {
  const q = $("ex-filter").value.trim().toLowerCase();
  const box = $("ex-list");
  box.innerHTML = "";
  const items = exItems.filter(i => !q || i.name.toLowerCase().includes(q));
  for (const i of items) {
    box.append(el("button", { class: "ex-item" + (i.dir ? " dir" : ""), title: i.name, "data-path": i.path, onclick: () => (i.dir ? loadDir(i.path) : openPaths([i.path])) },
      badgeFor(i.name, i.dir), el("span", { class: "nm" }, i.name),
      el("span", { class: "sz", title: i.nuvola ? tr("app.solo_onedrive_verra_scaricato_all") : "" }, (i.nuvola ? "☁ " : "") + (i.dir ? "" : fmtSize(i.size)))));
  }
  if (!items.length) box.append(el("div", { class: "note", style: { padding: "8px 12px", color: "var(--muted)" } }, q ? tr("app.nessun_file_corrisponde_filtro") : tr("app.cartella_vuota")));
}
function toggleExplorer() {
  const ex = $("explorer");
  if (ex.hidden && !exDir) {
    let d = null;
    try { d = localStorage.getItem("mbv-exdir"); } catch { /* */ }
    if (d) { ex.hidden = false; $("btn-explorer").classList.add("on"); loadDir(d); } else chooseExplorerFolder();
    return;
  }
  ex.hidden = !ex.hidden;
  $("btn-explorer").classList.toggle("on", !ex.hidden);
  window.dispatchEvent(new Event("resize"));
}

// ------------------------------------------------------------------ proprieta' del file
async function showProperties() {
  const t = active;
  if (!t) return;
  const i = await api("info", { path: t.path });
  const dl = el("dl", { class: "kv" });
  const add = (k, v, mono) => dl.append(el("dt", {}, k), el("dd", { class: mono ? "mono" : "" }, v));
  add(tr("common.nome"), i.nome);
  add(tr("app.cartella"), i.cartella);
  add(tr("app.dimensione"), `${fmtSize(i.size)} (${i.size.toLocaleString(LOCALE)} ${tr("units.byte")})`);
  add(tr("app.modificato"), new Date(i.modificato * 1000).toLocaleString(LOCALE));
  add(tr("app.creato"), new Date(i.creato * 1000).toLocaleString(LOCALE));
  add(tr("app.tipo_rilevato_contenuto"), i.sniff?.descr || "-");
  add(tr("app.aperto"), VIEWER_NAMES[t.viewer]);
  add(tr("app.scrivibile"), i.scrivibile ? tr("common.si") : tr("app.no_sola_lettura"));
  const hash = el("dd", { class: "mono" }, tr("app.calcolo_corso"));
  dl.append(el("dt", {}, tr("app.impronta_sha_256")), hash);
  const copy = el("button", { class: "btn", onclick: () => navigator.clipboard?.writeText(hash.textContent).then(() => toast(tr("app.impronta_copiata"))) }, tr("app.copia_impronta"));
  api("file_hash", { path: t.path }).then(r => (hash.textContent = r.sha256)).catch(e => (hash.textContent = tr("app.non_disponibile") + e.message));
  await modal(tr("app.proprieta_file"), el("div", { style: { display: "grid", gap: "12px" } }, dl,
    el("p", { class: "note", style: { margin: 0, color: "var(--muted)" } }, tr("app.l_impronta_sha_256_identifica")), copy));
}

// ------------------------------------------------------------------ apertura
// file arrivati da fuori (doppio clic su un file in Esplora, anche con l'app gia' aperta): coda nel motore (app.py)
let draining = false;
async function drainOpenQueue() {
  if (WEB || draining) return;
  draining = true;
  try {
    const r = await api("open_queue", {}, { allowFail: true });
    if (r.paths?.length) await openPaths(r.paths);
  } catch (e) { console.error(e); } finally { draining = false; }
}

async function openPaths(paths, fromDrop = false) {
  if (fromDrop) { $("dragover").hidden = true; document.body.classList.remove("dragging"); }
  // un visualizzatore puo' accettare i file trascinati (es. aggiungerli a un archivio)
  if (fromDrop && active && $("formats").hidden && active.api?.acceptDrop && (await active.api.acceptDrop(paths))) return;
  // due revisioni dello stesso tipo trascinate insieme: si puo' aprire subito il confronto
  if (fromDrop && paths.length === 2 && cmpFam(paths[0]) && cmpFam(paths[0]) === cmpFam(paths[1])) {
    const r = await modal(tr("app.confronto_due_file"), el("p", {}, tr("app.confronto_domanda", baseName(paths[0]), baseName(paths[1]))),
      [{ label: tr("app.apri_separatamente"), value: "open" }, { label: tr("app.confronta"), value: "cmp", primary: true }]);
    if (r === "cmp") return openCompare(paths[0], paths[1]);
    if (!r) return;
  }
  for (const p of paths) await openFile(p);
}

async function openFile(path, forcedViewer = null, extraCtx = {}) {
  await READY; // il registro dei formati deve essere caricato prima di scegliere il visualizzatore
  const existing = tabs.find(t => t.path === path && (!forcedViewer || t.viewer === forcedViewer));
  if (existing && !extraCtx.fresh) return activate(existing);
  let info;
  if (path.startsWith("mail://")) info = { nome: extraCtx.displayName || tr("mail.posta"), size: 0, modificato: 0, scrivibile: true }; // posta: scheda senza file (ui/js/mail)
  else try { info = await api("info", { path }); } catch (e) { return toast(tr("app.impossibile_aprire") + e.message, true); }
  if (info.nuvola) {
    // file solo su OneDrive: si scarica solo con conferma; se il download viene annullato l'apertura si ferma
    const ok = await confirmBox(tr("app.file_solo_onedrive"), tr("app.0_1_non_ancora_questo", info.nome, fmtSize(info.size)), tr("app.scarica_apri"));
    if (!ok) return;
    toast(tr("app.download_0_onedrive", info.nome), false, 60000);
    try { info = await api("info", { path, scarica: 1 }); } catch (e) { return toast(e.message, true, 6000); }
    toast(tr("app.file_scaricato"), false, 1500);
  }
  const name = extraCtx.displayName || info.nome;
  let { cat } = resolveCategory(extraCtx.displayName && !extOf(extraCtx.displayName) ? info.nome : name, info.sniff);
  let ext = extFor(info.nome), byContent = null;
  if (!cat && !forcedViewer && !path.startsWith("mail://")) byContent = await contentType(path, info);
  // estensione di testo ma contenuto binario (stessa estensione usata da un altro programma): decide il contenuto, se un motore lo legge
  else if (cat?.viewer === "text" && !forcedViewer && info.sniff && !TEXTISH.has(info.sniff.kind)) {
    byContent = await contentType(path, info);
    if (!byContent && info.sniff.kind == null) cat = null; // binario che nessun motore legge: "File non supportato", non caratteri a caso
  }
  if (byContent) { // aperto per quello che c'e' dentro, con il visualizzatore di quel tipo
    ({ cat, ext } = byContent);
    info.sniff = { ...(info.sniff || {}), descr: tr("app.dal_contenuto", byContent.label) };
  }
  // nessun motore lo legge: "File non supportato" (ui/js/unsupported.js)
  let viewer = forcedViewer || (cat ? cat.viewer : "recover");
  if (!forcedViewer && !WEB && TOOLS.onlyoffice && isOn("office") && OO_EXTS.has(ext) && ["docx", "sheet", "pptx", "office"].includes(viewer)) viewer = "oo";
  // Navisworks senza Navisworks: NWD e NWC si aprono nel visualizzatore 3D (lettore nwd2mbv)
  if (!forcedViewer && !WEB && TOOLS.nwdreader && ["nwd", "nwc", "nwf"].includes(ext)) viewer = "model3d";
  else if (!WEB && ["nwd", "nwc", "nwf"].includes(ext)) autoReport(ext, "lettore NWD (nwd2mbv) non trovato in questa installazione");
  if (!forcedViewer) viewer = await gisViewer(path, ext, viewer);
  const view = el("div", { class: "view" });
  const tb = el("div", { class: "tb" });
  const body = el("div", { class: "body" });
  view.append(tb, body);
  $("views").append(view);
  const tab = { path, name, viewer, forced: !!forcedViewer, info, view, dirty: false, extra: "", cat, compareWith: extraCtx.compareWith };
  tabs.push(tab);
  activate(tab);
  if (!extraCtx.untitled && !path.startsWith("mail://")) remember(path);
  const ctx = {
    path, name, ext, info, cat, el: body, tb, tab, tools: TOOLS, registry: REG,
    reason: !cat && !forcedViewer ? "unlisted" : null, ...extraCtx,
    setDirty(v) { if (tab.dirty !== v) { tab.dirty = v; renderTabs(); } },
    status(text) { tab.extra = text || ""; if (active === tab) updateStatus(); },
    openPaths, openAs: v => openFile(tab.path, v), openFile,
    fillBody(fill = true) { body.classList.toggle("fill", fill); },
  };
  try {
    const mod = await import(`./viewers/${viewer}.js`);
    tab.api = (await mod.mount(ctx)) || {};
    track("ext", cat ? ext : "altro"); track("fn", "v." + viewer); // statistiche anonime (solo con consenso): estensione, mai il nome
    addOfficeButton(tab, tb);
    addDrawingButton(tab, tb);
    lockIfNeeded(tab, ext, tb);
    afterMount(ctx); // tablet: pannello laterale a scomparsa
    attachSidePanels(ctx.el, viewer); // con il mouse: pannello laterale ridimensionabile e richiudibile
    phoneUi?.afterMount(ctx); // telefono: strumenti e pannello in fogli dal basso, recenti
    if (extraCtx.untitled) { tab.untitled = true; tab.dirty = true; renderTabs(); } // file nuovo: si salva quando e dove si vuole
  } catch (e) {
    console.error(e);
    showError(ctx, e);
  }
}

// anteprima di un file dentro un pannello di un altro visualizzatore (es. allegati nella lettura della posta): stesso
// visualizzatore delle schede, senza aprire una scheda. host deve essere posizionato (position: relative).
export async function mountPreview(path, host, extra = {}) {
  await READY;
  const info = await api("info", { path });
  let { cat } = resolveCategory(info.nome, info.sniff);
  let ext = extFor(info.nome);
  if (!cat) { const bc = await contentType(path, info); if (bc) ({ cat, ext } = bc); }
  let viewer = cat ? cat.viewer : "recover";
  if (!WEB && TOOLS.onlyoffice && isOn("office") && OO_EXTS.has(ext) && ["docx", "sheet", "pptx", "office"].includes(viewer)) viewer = "oo";
  if (!WEB && TOOLS.nwdreader && ["nwd", "nwc", "nwf"].includes(ext)) viewer = "model3d";
  viewer = await gisViewer(path, ext, viewer);
  host.innerHTML = "";
  const tb = el("div", { class: "tb" });
  const body = el("div", { class: "body" });
  const view = el("div", { class: "view preview-view" }, tb, body);
  host.append(view);
  const tab = { path, name: info.nome, viewer, info, view: extra.ownerView || view, dirty: false, extra: "", cat, preview: true };
  const ctx = {
    path, name: info.nome, ext, info, cat, el: body, tb, tab, tools: TOOLS, registry: REG, reason: cat ? null : "unlisted", ...extra,
    setDirty() { /* anteprima: niente salvataggi */ }, status() { /* */ }, openPaths, openAs: v => openFile(path, v), openFile,
    fillBody(fill = true) { body.classList.toggle("fill", fill); },
  };
  try {
    const mod = await import(`./viewers/${viewer}.js`);
    tab.api = (await mod.mount(ctx)) || {};
  } catch (e) { console.error(e); showError(ctx, e); }
  return { tab, viewer, name: VIEWER_NAMES[viewer] || viewer, dispose() { try { tab.api?.dispose?.(); } catch { /* */ } view.remove(); } };
}

// posta elettronica (ui/js/mail): una scheda sola, riattivata se gia' aperta
export function openMail(opts = {}) {
  if (!isOn("mail")) return needComp("mail").then(ok => ok && openMail(opts));
  const t = tabs.find(x => x.viewer === "mail");
  if (t) { activate(t); if (opts.go) t.api?.go?.(opts.go); return t; }
  return openFile("mail://posta", "mail", { displayName: tr("mail.posta"), ...opts });
}

// GeoTIFF e zip con shapefile si aprono nella mappa GIS (ui/js/viewers/gis.js); gli altri TIFF e ZIP restano immagini e archivi
async function gisViewer(path, ext, viewer) {
  if (!["tif", "tiff", "zip"].includes(ext)) return viewer;
  try {
    const gis = await import("./gisio.js");
    if (ext === "zip") return gis.isGisZip((await api("archive_list", { path })).items) ? "gis" : viewer;
    return (await gis.isGeoTiff((a, b) => readRange(path, a, b))) ? "gis" : viewer;
  } catch { return viewer; }
}

export function showError(ctx, e) {
  trackError(ctx.tab?.viewer, e, ctx.cat ? ctx.ext : ""); // statistiche anonime: solo visualizzatore, tipo di errore ed estensione
  // formati che dipendono da lettori esterni o dal PC (Navisworks, IFC): motivo tecnico mandato da solo a MB Desk Admin
  if (["nwd", "nwc", "nwf", "ifc"].includes(ctx.ext)) import("./unsupported.js").then(u => autoReport(ctx.ext, (e?.name || "Errore") + ": " + u.cleanDetail(e, ctx.name))).catch(() => {});
  // al posto del messaggio di errore: schermata di recupero (cosa e' successo, cosa si e' salvato, Apri il recuperato...)
  return import("./viewers/recover.js").then(m => m.showRecovery(ctx, e)).then(a => { if (ctx.tab) ctx.tab.api = a || {}; }).catch(err => { console.error(err); showErrorPlain(ctx); });
}

function showErrorPlain(ctx) {
  ctx.el.innerHTML = "";
  ctx.el.append(el("div", { class: "center" }, el("h3", {}, tr("feedback.file_non_supportato"))));
}

// ------------------------------------------------------------------ componenti (ui/js/components.js)
// file che richiede un componente spento: si apre in visualizzazione, con l'invito discreto ad attivarlo
function lockIfNeeded(t, ext, tb) {
  if (WEB || t.preview || ["recover", "hex", "text"].includes(t.viewer)) return;
  const need = t.viewer === "compare" ? "bim" : ["mail", "mailcompose"].includes(t.viewer) ? "mail" : compFor(t.cat?.id, ext);
  if (!need || isOn(need)) return;
  t.lockedComp = need;
  t.invite = inviteChip(need);
  tb.prepend(t.invite);
}
const openComponents = (opts = {}) => showComponents(opts);
// dopo un cambio: i file aperti in visualizzazione del componente appena acceso si riaprono con tutte le funzioni
function componentsChanged() {
  for (const t of [...tabs]) {
    if (!t.lockedComp || !isOn(t.lockedComp)) continue;
    t.invite?.remove();
    t.lockedComp = null;
    if (!t.dirty) reloadTab(t);
  }
  startMailBadge();
  renderTabs();
}
let mailBadge = false;
function startMailBadge() {
  if (WEB || mailBadge || !isOn("mail")) return;
  mailBadge = true;
  import("./mail/mailbadge.js").then(m => m.setupMailBadge()).catch(e => console.error(e)); // posta in background: messaggi da leggere, avvisi
}

// ------------------------------------------------------------------ salvataggio
async function save(asNew, conv = false) {
  const t = active;
  if (!t) return;
  track("fn", conv ? "converti_in" : asNew ? "salva_con_nome" : "salva");
  const a = t.api || {};
  // file aperto in visualizzazione perche' il suo componente e' spento: si propone di attivarlo
  if (t.lockedComp && !isOn(t.lockedComp)) return needComp(t.lockedComp);
  // file nuovo mai salvato: Salva chiede subito dove (nella cartella Documenti, non in quella temporanea)
  if (t.untitled && !asNew && !WEB) {
    const target = await pickSavePath(t.name, "");
    if (!target) return;
    const ext = extOf(target);
    if (a.save && ((ext === extOf(t.path) && !a.saveFormats) || (a.saveFormats || []).includes(ext))) return doSave(t, a, target);
    return convertTo(t, a, target);
  }
  // "Salva con nome" sul PC: prima il formato (quelli del visualizzatore piu' quelli del convertitore), poi il nome
  if (!WEB && !t.path.startsWith("web://") && (asNew || !a.save)) {
    const fmt = await chooseFormat(t, a, conv);
    if (!fmt) return;
    const target = await pickSavePath(t.name.replace(/.[^.]+$/, "") + "." + fmt, t.untitled ? "" : dirName(t.path));
    if (!target) return;
    const ext = extOf(target);
    if (a.save && ((ext === extOf(t.path) && !a.saveFormats) || (a.saveFormats || []).includes(ext))) return doSave(t, a, target);
    return convertTo(t, a, target);
  }
  if (!a.save) return toast(tr("app.questo_tipo_file_sola_lettura"), true);
  let target = t.path;
  if (asNew || a.saveInPlace === false || !t.info.scrivibile) {
    const suggested = a.saveAsName ? a.saveAsName() : t.name;
    target = await pickSavePath(suggested, dirName(t.path));
    if (!target) return;
  }
  return doSave(t, a, target);
}

async function doSave(t, a, target) {
  if (t.path.startsWith("mail://")) { // messaggio in composizione: "salva" = bozza (ui/js/mail/compose.js)
    try { await a.save(target); t.dirty = false; renderTabs(); } catch (e) { toast(e.message, true, 6000); }
    return;
  }
  try {
    const res = (await a.save(target)) || {};
    t.dirty = false;
    await syncStat(t); // il salvataggio fatto da MB Desk non deve sembrare una modifica esterna
    if (target !== t.path && (res.switchTo === true || (res.switchTo !== false && extOf(target) === extOf(t.path))) && !target.startsWith("download://")) {
      t.path = target;
      t.name = baseName(target);
      t.untitled = false;
      try { t.info = await api("info", { path: target }); } catch { /* */ }
      if (t.api.renamed) t.api.renamed(target);
    }
    renderTabs();
    toast(tr("app.salvato") + baseName(target));
  } catch (e) {
    console.error(e);
    toast(tr("app.salvataggio_non_riuscito") + e.message, true, 6000);
  }
}

// formati in cui si puo' salvare il file aperto: scelta da un elenco
async function chooseFormat(t, a, converting = false) {
  const src = extOf(t.path);
  const own = [...new Set([...(a.save && (!a.saveFormats || a.saveFormats.includes(src)) ? [src] : []), ...(a.saveFormats || [])])];
  let conv = [];
  if (!a.noConvert) try { const r = await api("convert_targets", { path: t.path, utente: 1 }); conv = r.targets || []; conv.family = r.family; } catch { /* */ }
  const list = el("select", { size: 14, id: "fmt-choice", class: "field", style: { width: "100%", minWidth: "340px" } });
  if (own.length) {
    const g = el("optgroup", { label: tr("app.formati_dell_editor") });
    own.forEach(e => g.append(el("option", { value: e }, e.toUpperCase() + (a.saveLabels?.[e] ? " - " + a.saveLabels[e] : "") + (e === src ? tr("app.formato_attuale") : ""))));
    list.append(g);
  }
  const extra = conv.filter(c => !own.includes(c.ext));
  if (extra.length) {
    const g = el("optgroup", { label: tr("app.conversione_altri_formati") });
    extra.forEach(c => g.append(el("option", { value: c.ext }, `${c.ext.toUpperCase()} - ${c.label}`)));
    list.append(g);
  }
  if (!list.options.length) { toast(tr("app.questo_tipo_file_non_ci"), true); return null; }
  list.selectedIndex = 0;
  list.addEventListener("dblclick", () => document.querySelector("#modal .btn.primary")?.click());
  // "Converti in...": il formato attuale non si propone
  if (converting) [...list.querySelectorAll("option")].forEach(o => { if (o.value === src) o.remove(); });
  [...list.querySelectorAll("optgroup")].forEach(g => { if (!g.children.length) g.remove(); });
  if (!list.options.length) { toast(tr("app.questo_tipo_file_non_ci"), true); return null; }
  list.selectedIndex = 0;
  const ok = await modal(tr(converting ? "app.converti_scegli_formato" : "app.salva_nome_scegli_formato"), el("div", { style: { display: "grid", gap: "8px" } }, list,
    el("p", { class: "note", style: { margin: 0, color: "var(--muted)" } }, a.saveNote || ((TOOLS.word || TOOLS.excel) && /^(word|sheet|slides)$/.test(conv.family || "") ? tr("app.i_documenti_office_vengono_convertiti") : ""))),
  [{ label: tr("common.annulla"), value: false }, { label: tr("common.avanti"), value: true, primary: true }]);
  return ok ? list.value : null;
}

async function convertTo(t, a, target) {
  track("fn", "converti." + (/^[a-z0-9]{1,8}$/.test(extOf(target)) ? extOf(target) : "altro"));
  // PDF e immagini in DXF/DWG: la finestra "Converti in disegno" (scala, layer, pulizia, anteprima) con il nome gia' scelto
  if (/^(dxf|dwg)$/.test(extOf(target)) && canToDrawing(t)) return toDrawing(t, target);
  try {
    let src = t.path;
    // modifiche non ancora salvate: prima si salva una copia temporanea, poi si converte quella
    if (t.dirty && a.save) {
      const tmp = (await api("temp_path", { name: t.info?.nome || t.name })).path;
      await a.save(tmp);
      src = tmp;
    }
    toast(tr("app.conversione_0", extOf(target).toUpperCase()), false, 600000);
    const { job } = await api("convert", { path: src, utente: 1 }, { json: { out: target } });
    const r = await waitJob(job, (p, m) => { if (active === t) $("st-extra").textContent = `${m || tr("app.conversione")} ${Math.round(p * 100)}%`; });
    toast(tr("app.salvato") + baseName(target) + (r?.files ? tr("app.0_file", r.files.length) : r?.cartella ? tr("app.cartella_0", baseName(r.cartella)) : ""));
    updateStatus();
  } catch (e) {
    console.error(e);
    $("toast").hidden = true; // toglie l'avviso "Conversione in corso"
    const un = await import("./unsupported.js"), from = extOf(t.info?.nome || t.path);
    if (await modal(tr("feedback.operazione_non_supportata"), el("p", { style: { margin: 0, maxWidth: "480px", overflowWrap: "anywhere" } }, e.message),
      [{ label: tr("common.chiudi"), value: false }, { label: tr("feedback.segnala"), value: true, primary: true }])) un.reportUnsupported(from, `${from} -> ${extOf(target)}: ${un.cleanDetail(e, baseName(target))}`);
  }
}

// ------------------------------------------------------------------ PDF e immagini -> disegno DXF/DWG (ui/js/todrawing.js, mbvisual/todrawing.py)
const ICON_TODRAW = '<svg viewBox="0 0 24 24"><path d="M4 4h9l4 4v5M13 4v4h4M4 4v16h7"/><path d="M14 17h7M14 21l7-8M17.5 21a3.5 3.5 0 0 0 0-7"/></svg>';
const TODRAW_EXT = /^(pdf|png|jpe?g|jpe|jfif|tiff?|bmp|dib|gif|webp|avif|heic|heif|jp2|j2k|jpx|tga|pcx|ppm|pgm|pbm|pnm|qoi)$/;
const canToDrawing = t => !!t && !WEB && isOn("cad") && !!t.path && !t.path.startsWith("web://") && !t.path.startsWith("download://") && TODRAW_EXT.test(extOf(t.info?.nome || t.path));
function toDrawing(t = active, out = null) {
  if (!canToDrawing(t)) return;
  import("./todrawing.js").then(m => m.openToDrawing({ path: t.path, out, openFile }));
}
function addDrawingButton(t, tb) {
  if (!canToDrawing(t) || !["pdf", "image"].includes(t.viewer)) return;
  const b = button(tr("todrawing.converti_disegno"), ICON_TODRAW, () => toDrawing(t), { title: tr("todrawing.converti_disegno_aiuto") });
  b.classList.add("td-btn");
  b.dataset.comp = "cad";
  tb.prepend(b, el("span", { class: "sep" }));
}

// ------------------------------------------------------------------ modifica nei programmi Office e ricarica automatica
const OFFICE_EXT = { excel: /^(xlsx|xlsm|xlsb|xls|xltx|xltm|csv|ods)$/, word: /^(docx|docm|doc|dotx|dotm|rtf|odt)$/, powerpoint: /^(pptx|pptm|ppt|ppsx|potx|odp)$/ };
const OFFICE_NAME = { excel: "Excel", word: "Word", powerpoint: "PowerPoint" };
function addOfficeButton(t, tb) {
  if (WEB || t.path.startsWith("web://")) return;
  const app = Object.keys(OFFICE_EXT).find(a => OFFICE_EXT[a].test(extOf(t.path)) && TOOLS[a]);
  if (!app) return;
  const b = button(tr("app.modifica_0", OFFICE_NAME[app]), "open", () => api("open_external", { path: t.path, app })
    .then(() => toast(tr("app.aperto_0_quando_salvi_mb", OFFICE_NAME[app]), false, 5000)).catch(e => toast(e.message, true)),
  { title: tr("app.apre_file_0_salvataggio_mb", OFFICE_NAME[app]) });
  tb.prepend(b, el("span", { class: "sep" }));
}

async function syncStat(t) {
  try { const s = await api("stat", { path: t.path }); t.info.modificato = s.modificato; t.info.size = s.size; } catch { /* */ }
}

// un file aperto e salvato da un altro programma (Excel, Word, AutoCAD...) si ricarica da solo
async function checkExternalChange(t) {
  if (!t || WEB || !t.info || t.reloading || t.checking || t.path.startsWith("web://") || t.path.startsWith("download://") || t.path.startsWith("mail://")) return;
  t.checking = true;
  try {
    let s;
    try { s = await api("stat", { path: t.path }); } catch { return; }
    if (s.modificato === t.info.modificato) return;
    t.info.modificato = s.modificato;
    t.info.size = s.size;
    if (t.dirty && !(await confirmBox(tr("app.file_modificato_altro_programma"), tr("app.0_stato_salvato_altro_programma", t.name), tr("app.ricarica"), true))) return;
    await reloadTab(t);
    toast(tr("app.0_aggiornato_modifiche_salvate_fuori", t.name));
  } finally { t.checking = false; }
}

async function reloadTab(t) {
  t.reloading = true;
  const before = tabs.length;
  await openFile(t.path, t.forced ? t.viewer : null, { fresh: true, ...(t.compareWith ? { compareWith: t.compareWith, displayName: t.name } : {}) });
  if (tabs.length === before) { t.reloading = false; return; }
  const nt = tabs[tabs.length - 1];
  tabs.splice(tabs.indexOf(nt), 1);
  tabs.splice(tabs.indexOf(t), 0, nt);
  try { t.api?.dispose?.(); } catch { /* */ }
  t.view.remove();
  tabs.splice(tabs.indexOf(t), 1);
  if (seen.includes(t)) seen.splice(seen.indexOf(t), 1);
  activate(nt);
}

// ------------------------------------------------------------------ menu "Apri come"
function openAsMenu(anchor) {
  const m = $("menu-as");
  if (!m.hidden) { m.hidden = true; return; }
  closeMenus();
  m.innerHTML = "";
  m.append(el("div", { class: "sec label" }, tr("app.visualizzatori_adatti_0", extFor(active.info?.nome || active.name) || "?")));
  for (const v of compatibleViewers(active)) {
    const cur = v === active.viewer;
    m.append(el("button", { class: cur ? "current" : "", onclick: () => { m.hidden = true; if (!cur) openFile(active.path, v, { fresh: true }); } },
      VIEWER_NAMES[v], cur ? el("span", { class: "hint" }, tr("app.uso")) : null));
  }
  const ext = extFor(active.info?.nome || active.name);
  if (!WEB && TOOLS.navisworks && ["nwd", "nwc", "nwf"].includes(ext)) m.append(el("button", { onclick: () => { m.hidden = true; api("open_external", { path: active.path, app: "navisworks" }); } }, "Navisworks Freedom", el("span", { class: "hint" }, tr("app.esterno"))));
  if (!WEB && TOOLS.trueview && ["dwg", "dxf", "dwf"].includes(ext)) m.append(el("button", { onclick: () => { m.hidden = true; api("open_external", { path: active.path, app: "trueview" }); } }, "DWG TrueView", el("span", { class: "hint" }, tr("app.esterno"))));
  placeMenu(m, anchor);
}

// visualizzatori che sanno davvero leggere il file aperto (per tipo e contenuto), nell'ordine in cui conviene proporli
const TEXT_LIKE = new Set(["ifc", "step", "stp", "iges", "igs", "dxf", "obj", "gltf", "dae", "x3d", "wrl", "vrml", "ply", "stl", "svg", "csv", "tsv", "eml", "html", "htm",
  "xml", "json", "md", "markdown", "txt", "log", "ini", "cfg", "cii", "yaml", "yml", "rtf", "fodt", "fods", "fodp", "kml", "gpx", "geojson", "sql"]);
const ZIP_BASED = new Set(["docx", "docm", "dotx", "xlsx", "xlsm", "xltx", "pptx", "pptm", "potx", "ppsx", "odt", "ott", "ods", "odp", "otp", "epub", "3mf", "kmz", "jar", "apk", "vsdx", "vsdm", "vstx", "vstm", "xps", "oxps", "idml", "sketch", "ifczip"]);
function compatibleViewers(t) {
  const ext = extFor(t.info?.nome || t.name);
  const kind = t.info?.sniff?.kind;
  const out = [];
  const add = v => { if (v && VIEWER_NAMES[v] && !out.includes(v)) out.push(v); };
  add(t.viewer);
  for (const c of EXT.get(ext) || []) add(c.viewer);
  if (!WEB && TOOLS.onlyoffice && isOn("office") && OO_EXTS.has(ext)) add("oo");
  if (ext === "svg") { add("svg"); add("image"); }
  if (["html", "htm", "xhtml"].includes(ext)) add("html");
  if (["md", "markdown"].includes(ext)) add("markdown");
  if (ext === "pdf" || kind === "pdf") add("pdf");
  if (kind === "text" || TEXT_LIKE.has(ext)) add("text");
  if (kind === "zip" || ZIP_BASED.has(ext)) add("archive");
  return out;
}

// ------------------------------------------------------------------ pagina formati
// nome e descrizioni di una categoria del registro nella lingua scelta (chiavi fmt.<id>.name/view/edit; nella web app
// fmt.<id>.webview se esiste, perche' tools/build_web.py cambia alcune descrizioni); se manca la chiave, il testo di formats.json
function catText(c, field) {
  if (WEB && field === "view" && trHas(`fmt.${c.id}.webview`)) return tr(`fmt.${c.id}.webview`);
  const k = `fmt.${c.id}.${field}`;
  return trHas(k) ? tr(k) : c[field];
}

function renderFormats() {
  const outer = $("formats");
  outer.innerHTML = "";
  const box = el("div", { class: "wrap" });
  outer.append(box);
  const all = new Set(REG.categories.flatMap(c => c.exts));
  const search = el("input", { class: "search", type: "search", id: "fmt-search", placeholder: tr("app.cerca_estensione_es_dwg_p7m") });
  const answer = el("div", { class: "answer", id: "fmt-answer" });
  const list = el("div", { class: "fcats" });
  box.append(
    el("h1", {}, WEB ? tr("app.formati_supportati_web_app") : tr("app.formati_supportati_mb_visual")),
    ...(WEB ? [el("p", { class: "lead" }, tr("app.versione_pc_apre_piu_formati"))] : []),
    el("p", { class: "lead" }, tr("app.0_estensioni_1_categorie_si", all.size, REG.categories.length) +
      tr("app.questo_elenco_generato_dallo_stesso") +
      tr("app.file_si_apre_solo_come")),
    search, answer, list);
  const draw = () => {
    const q = search.value.trim().toLowerCase().replace(/^\*?\./, "");
    list.innerHTML = "";
    answer.textContent = "";
    if (q) {
      const hits = EXT.get(q);
      if (hits) {
        answer.innerHTML = "";
        answer.append(el("span", { class: "chip ok" }, tr("common.si")), " ." + q + tr("app.si_apre_come") + hits.map(c => catText(c, "name")).join(tr("app.oppure")));
        const req = hits.find(c => c.requires && !TOOLS[c.requires]);
        if (req) answer.append(el("div", { class: "err", style: { fontWeight: 400 } }, tr("app.attenzione_richiede_0_non_presente", REG.requirements[req.requires].name)));
      } else {
        answer.innerHTML = "";
        answer.append(el("span", { class: "chip bad" }, tr("common.no")), tr("app.0_non_nell_elenco_si", q));
      }
    }
    for (const c of REG.categories) {
      const exts = q ? c.exts.filter(e => e.includes(q)) : c.exts;
      if (q && !exts.length && !catText(c, "name").toLowerCase().includes(q)) continue;
      const req = c.requires ? REG.requirements[c.requires] : null;
      const status = req ? (TOOLS[c.requires] ? el("span", { class: "chip ok" }, tr("app.0_presente", req.name)) : el("span", { class: "chip warn" }, tr("app.richiede_0_gratuito", req.name))) : null;
      list.append(el("section", { class: "fcat" },
        el("header", {}, el("h2", {}, catText(c, "name")), el("span", { class: "n" }, tn("app.n_estensioni", c.exts.length)), status),
        el("p", {}, el("b", {}, tr("app.visualizza")), catText(c, "view")),
        el("p", {}, el("b", {}, tr("app.modifica")), catText(c, "edit")),
        el("div", { class: "exts" }, [...new Set(c.exts)].sort().map(e => el("code", { class: q && e === q ? "hit" : "" }, "." + e)))));
    }
    const fb = REG.fallback;
    list.append(el("section", { class: "fcat" }, el("header", {}, el("h2", {}, catText(fb, "name"))),
      el("p", {}, el("b", {}, tr("app.visualizza")), catText(fb, "view")), el("p", {}, el("b", {}, tr("app.modifica")), catText(fb, "edit"))));
  };
  search.addEventListener("input", draw);
  draw();
}

function toggleFormats() {
  const f = $("formats");
  if (f.hidden) {
    renderFormats();
    f.hidden = false;
    $("btn-formats").classList.add("on");
    renderTabs(); // scheda "Formati" accanto ai file aperti
    if (!PHONE) $("fmt-search").focus(); // sul telefono la tastiera coprirebbe l'elenco
  } else {
    f.hidden = true;
    $("btn-formats").classList.remove("on");
    activate(active);
  }
}

// ------------------------------------------------------------------ tasto indietro (telefono, browser, mouse)
// L'app tiene sempre una voce di cronologia in piu': il tasto indietro la consuma, l'app torna alla schermata
// precedente e la rimette. Nella schermata iniziale non succede nulla: l'app non si chiude mai.
function goBack() {
  if (window.MBV_BACK?.()) return; // schermate a tutto schermo (scanner, realta' aumentata) gestiscono da sole il tasto indietro
  if (!$("modal").hidden) return document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  if (phoneUi?.back()) return; // telefono: fogli, pannelli, barre nascoste, schede della barra in basso
  if (!$("menu-open").hidden || !$("menu-as").hidden || !$("menu-file").hidden) return closeMenus();
  if (!$("dragover").hidden) { $("dragover").hidden = true; document.body.classList.remove("dragging"); return; }
  if (document.fullscreenElement) return document.exitFullscreen?.();
  if (!$("formats").hidden) return toggleFormats();
  if (!$("explorer").hidden) return toggleExplorer();
  if (!active) return;
  try { if (active.api?.onBack?.()) return; } catch { /* */ }
  closeTab(active); // torna al file visto prima o alla schermata iniziale; chiede conferma se ci sono modifiche
}

function setupBack() {
  const arm = () => { if (history.state?.mbv !== "guard") history.pushState({ mbv: "guard" }, ""); };
  history.replaceState({ mbv: "base" }, "");
  arm();
  // Chrome salta le voci aggiunte senza un tocco dell'utente: la protezione si rimette anche al primo tocco
  document.addEventListener("pointerdown", arm, true);
  document.addEventListener("keydown", arm, true);
  window.addEventListener("popstate", () => { arm(); goBack(); });
}

// ------------------------------------------------------------------ scorciatoie da tastiera (F1)
// ogni editor dichiara i suoi tasti (ui/js/shortcuts.js), con gli stessi del programma originale.
// Le combinazioni arrivano con i nomi inglesi o italiani dei tasti ("Ctrl+Shift+S", "Maiusc+Invio"; piu' combinazioni
// separate da "|", " / " o " oppure ") e si mostrano con i nomi della lingua scelta (keys.* in ui/i18n).
const keyCombos = keys => String(keys).split(/\s*\|\s*|\s+oppure\s+|\s*\/\s*(?=\S)/).filter(Boolean).map(c => c === "+" ? c : c.split(/\+(?!$)/).map(keyName).join("+"));
const keysText = keys => keyCombos(keys).join(" / ");
function showShortcuts() {
  const sc = active?.shortcuts;
  const table = rows => {
    const t = el("table", { class: "kv-table", style: { borderCollapse: "collapse", width: "100%", fontSize: "12.5px" } });
    let group = null;
    for (const r of rows) {
      if (r.group && r.group !== group) { group = r.group; t.append(el("tr", {}, el("td", { colspan: 2, style: { padding: "10px 0 4px", fontWeight: 600 } }, group))); }
      t.append(el("tr", {}, el("td", { style: { padding: "3px 14px 3px 0", whiteSpace: "nowrap" } }, ...keyCombos(r.keys).flatMap((k, i) => [i ? " / " : "", el("kbd", { style: { fontFamily: "Consolas, monospace", border: "1px solid var(--line-strong)", borderBottomWidth: "2px", borderRadius: "4px", padding: "0 5px", background: "var(--panel)" } }, k)])),
        el("td", { style: { padding: "3px 0", color: "var(--fg)" } }, r.desc)));
    }
    return t;
  };
  const box = el("div", { style: { maxHeight: "65vh", overflow: "auto", minWidth: "min(560px, 80vw)" } });
  if (sc?.list?.length) box.append(el("p", { class: "note", style: { margin: "0 0 4px" } }, tr("app.tasti_come_0_1", sc.program, active ? " · " + active.name : "")), table(sc.list));
  else box.append(el("p", { class: "note" }, active ? tr("app.questo_visualizzatore_non_ha_scorciatoie") : tr("app.apri_file_vedere_scorciatoie_suo")));
  box.append(el("hr", { style: { border: 0, borderTop: "1px solid var(--line)", margin: "12px 0 0" } }), table([
    { group: "MB Desk", keys: "Ctrl+O", desc: tr("app.apri_file_2") }, { group: "MB Desk", keys: "Ctrl+N", desc: tr("app.crea_nuovo_2") },
    { group: "MB Desk", keys: "Ctrl+S", desc: tr("common.salva") }, { group: "MB Desk", keys: "Ctrl+Shift+S", desc: tr("app.salva_nome_anche_altri_formati") },
    { group: "MB Desk", keys: "Ctrl+P", desc: tr("app.stampa_desc") }, { group: "MB Desk", keys: "Ctrl+Shift+P", desc: tr("app.stampa_lotti_desc") },
    { group: "MB Desk", keys: "Ctrl+W", desc: tr("app.chiudi_file") }, { group: "MB Desk", keys: "Ctrl+Shift+F", desc: tr("search.scorciatoia") }, { group: "MB Desk", keys: "Ctrl+Tab", desc: tr("app.file_successivo") }, { group: "MB Desk", keys: "F1", desc: tr("app.questo_elenco") },
  ]));
  modal(tr("app.scorciatoie_tastiera"), box);
}

// ------------------------------------------------------------------ palette dei comandi (Ctrl+K o la ricerca nella barra del titolo)
// comandi dell'app, file aperti, recenti ed estensioni (come si apre un formato); la finestra e' in ui/js/palette.js
function editorOwnsCtrlK(e) {
  if (e.target.closest?.("input, textarea, [contenteditable=''], [contenteditable='true'], .monaco-editor")) return true;
  return !!(active && $("formats").hidden && active.shortcuts?.list?.some(r => keyCombos(r.keys).some(c => /^(ctrl|control)\+k$/i.test(c.replace(/\s/g, "")))));
}
const ICON_I = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
function openPalette() {
  track("fn", "palette");
  const has = !!active;
  const c = (icon, label, keys, run, ok = true) => ({ icon, label, keys: keys ? keysText(keys) : "", run, ok });
  const commands = [
    c(ICON_FILE, tr("app.apri_file"), "Ctrl+O", doOpen),
    c(ICON_NEW, tr("app.crea_nuovo"), "Ctrl+N", doNew),
    c(ICON_SAVE, tr("common.salva"), "Ctrl+S", () => save(false), has),
    c(ICON_SAVEAS, tr("app.salva_nome"), "Ctrl+Shift+S", () => save(true), has),
    c(ICON_CONVERT, tr("app.converti_in"), "", () => save(true, true), has && !WEB),
    c(ICON_PRINT, tr("app.stampa"), "Ctrl+P", () => doPrint(), has && !WEB),
    c(ICON_PRINT, tr("app.stampa_lotti"), "Ctrl+Shift+P", () => doPrint(true), !WEB && isOn("cad")),
    c(ICON_COMPONENTS, tr("comp.menu"), "", () => openComponents(), !WEB),
    c(ICON_I("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.5"), tr("idx.proprieta"), "", showProperties, has),
    c(ICON_I("M3 6h6l2 2h10v11H3zM3 10h18"), tr("app.cartella_progetto"), "", chooseExplorerFolder, !WEB),
    c(ICON_I("M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM16 16l4.5 4.5"), tr("search.cerca_titolo"), "Ctrl+Shift+F", () => import("./search.js").then(m => m.toggle(true)), !WEB && isOn("tools")),
    c(ICON_FORMATS, tr("idx.elenco_completo_formati_supportati"), "", () => { if ($("formats").hidden) toggleFormats(); }),
    c(ICON_MAIL, tr("mail.posta_titolo"), "", () => openMail(), !WEB && isOn("mail")),
    c(ICON_MAIL_NEW, tr("mail.nuovo_messaggio"), "", () => import("./mail/mailapp.js").then(m => m.newMessage()), !WEB && isOn("mail")),
    c(ICON_I("M3 17c3-1 4-7 6-7s1 6 3 6 3-4 5-4 2 3 4 3M3 21h18"), tr("app.firma_digitale"), "", () => import("./firma.js").then(f => f.signDialog({ path: active.path, openFile })), !WEB && isOn("sign") && !!active?.path),
    c(ICON_TODRAW, tr("todrawing.converti_disegno_menu"), "", () => toDrawing(), canToDrawing(active)),
    c(ICON_I("M4 4h7v16H4zM13 4h7v16h-7M8 9l-2 2 2 2M16 9l2 2-2 2"), tr("app.confronta_con"), "", compareWith, isOn("bim") && has && active.viewer !== "compare" && COMPARE_EXT.test(extOf(active.info?.nome || active.name))),
    c(ICON_I("M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z"), tr("idx.tema_chiaro_scuro"), "", () => $("btn-theme").click()),
    c(ICON_I("M3 6h18v12H3zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"), tr("app.scorciatoie_tastiera"), "F1", showShortcuts),
    c(ICON_I("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"), tr("lang.impostazioni") + " › " + tr("lang.titolo"), "", showLanguage),
    c(ICON_STATS, tr("lang.impostazioni") + " › " + tr("stat.titolo"), "", showStatsSettings, !WEB),
    c(ICON_ACCOUNT, tr("app.account_licenza"), "", showAccount, !WEB || !!window.MBV_MOBILE),
    c(ICON_UPD, tr("app.verifica_aggiornamenti"), "", () => checkUpdates(true), !WEB),
    c(ICON_X, tr("app.chiudi_tutto"), "", closeAll, tabs.length > 0),
  ].filter(x => x.ok);
  const fileItem = (name, path, run) => ({ name, path, badge: () => badgeFor(name), run });
  import("./palette.js").then(m => m.openPalette({
    commands,
    tabs: tabs.map(t => fileItem(t.name, t.path.startsWith("web://") ? "" : t.path, () => activate(t))),
    recent: WEB ? [] : recentList().filter(r => !tabs.some(t => t.path === r.path)).slice(0, 8).map(r => fileItem(r.name, r.path, () => openPaths([r.path]))),
    format(q) {
      const e = q.trim().toLowerCase().replace(/^\*?\./, "");
      if (!/^[a-z0-9_-]{1,12}$/.test(e)) return null;
      const hits = EXT.get(e);
      if (!hits && !q.trim().startsWith(".")) return null;
      return { ext: e, names: hits ? hits.map(x => catText(x, "name")) : null, badge: () => badgeFor("x." + e),
        run: () => { if ($("formats").hidden) toggleFormats(); const s = $("fmt-search"); s.value = e; s.dispatchEvent(new Event("input")); } };
    },
  }));
}

// ------------------------------------------------------------------ trascinamento
function setupDrop() {
  // "Rilascia per aprire": acceso finche' arrivano gli eventi dragover (ogni ~50 ms mentre si trascina sopra la
  // finestra) e spento poco dopo l'ultimo. Il vecchio conteggio entra/esci si sballava passando sopra i documenti
  // aperti (iframe) o uscendo dalla finestra senza rilasciare, e l'avviso restava acceso.
  let timer = 0;
  const show = v => { $("dragover").hidden = !v; document.body.classList.toggle("dragging", v); }; // nella home si illumina il riquadro del logo
  const isFiles = e => [...(e.dataTransfer?.types || [])].includes("Files");
  const keep = () => { show(true); clearTimeout(timer); timer = setTimeout(() => show(false), 250); };
  window.addEventListener("dragenter", e => { if (isFiles(e)) keep(); });
  window.addEventListener("dragover", e => { e.preventDefault(); if (isFiles(e)) keep(); });
  window.addEventListener("dragleave", e => { if (!e.relatedTarget) { clearTimeout(timer); timer = setTimeout(() => show(false), 80); } });
  window.addEventListener("dragend", () => { clearTimeout(timer); show(false); });
  window.addEventListener("drop", async e => {
    e.preventDefault();
    clearTimeout(timer);
    show(false);
    if (isDesktop()) return; // nell'app desktop i percorsi arrivano dal motore (on_drop)
    // modalita' browser: carica i file in una cartella temporanea
    const paths = [];
    for (const f of e.dataTransfer.files) paths.push((await api("upload", { name: f.name }, { body: f })).path);
    await openPaths(paths, true);
  });
}

// ------------------------------------------------------------------ tema
function setupTheme() {
  let t = null;
  try { t = localStorage.getItem("mbv-theme"); } catch { /* */ }
  if (t) document.documentElement.dataset.theme = t;
  $("btn-theme").addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("mbv-theme", next); } catch { /* */ }
    window.dispatchEvent(new CustomEvent("mbv-theme"));
  });
}

// ------------------------------------------------------------------ avvio
async function boot() {
  await loadRegistry();
  if (WEB) {
    document.documentElement.classList.add("web");
    $("drop").querySelector("h1").textContent = tr("app.apri_i_file_visualizzare");
    $("drop").querySelector("p").textContent = tr("app.i_file_restano_tuo_dispositivo");
  }
  // home: il logo al centro; i tipi di file aperti si consultano nella scheda Formati
  const total = new Set(REG.categories.flatMap(c => c.exts)).size;
  $("home-note").append(el("i"), el("button", { class: "link", onclick: toggleFormats }, tr("app.0_estensioni_supportate_vedi_l", total)));
  const keyHint = (k, text) => el("span", {}, ...keyCombos(k).map(x => el("kbd", {}, x)), text);
  $("home-keys").append(keyHint("Ctrl+K", tr("pal.cerca_breve")), keyHint("Ctrl+Tab", tr("app.file_successivo")), keyHint("F1", tr("app.scorciatoie_tastiera")));
  setupDrop();
  setupTheme();
  setupBack();
  initTouch();
  if (PHONE) {
    phoneUi = await import("./phone.js");
    phoneUi.initPhone({
      goBack, doOpen, doNew, doScan, save, compareWith, openFile, showProperties, compatibleViewers, toggleFormats, openCompare, badgeFor,
      viewerName: v => VIEWER_NAMES[v] || "", accountInfo, licenseReport, licenseChange, licenseNewKey,
    });
  }
  if (!WEB) import("./cloud.js").then(m => m.setupCloud()).catch(e => console.error(e)); // archivi cloud (SharePoint, Drive, Dropbox, Autodesk)
  if (!WEB) import("./link/linkpc.js").then(m => m.setupLinkPc()).catch(e => console.error(e)); // collegamento con il telefono (QR, file, appunti, telecomando)
  startMailBadge(); // posta in background (solo con il componente Posta e PEC)
  window.addEventListener("mbv-components", componentsChanged);
  if (!WEB) licenseGate(); // licenza dell'app per PC: senza attivazione copre l'app con la schermata della chiave
  if (!WEB) drainOpenQueue(); // file passati all'avvio (doppio clic in Esplora) o arrivati da un altro avvio
  if (!WEB) initStats(); // statistiche d'uso anonime: chiede il consenso la prima volta, senza consenso non conta e non invia
  if (!WEB) setupMobileQr(); // QR nella home per installare l'app sul cellulare (posti liberi della licenza)
  if (!WEB) { setTimeout(() => checkUpdates(false), 3000); setInterval(() => checkUpdates(false), 2 * 3600 * 1000); }
  setInterval(() => { if (!document.hidden) checkExternalChange(active); }, 2000);
  window.addEventListener("focus", () => tabs.forEach(checkExternalChange));
  $("btn-open").addEventListener("click", e => openMenu(e.currentTarget));
  $("home-open").addEventListener("click", doOpen);
  $("home-new").addEventListener("click", doNew);
  if (WEB) $("home-new").after(el("button", { class: "btn", id: "home-scan", html: ICON_SCAN + tr("scanner.home"), onclick: doScan }));
  $("home-folder").addEventListener("click", chooseExplorerFolder);
  $("btn-explorer").addEventListener("click", toggleExplorer);
  $("btn-info").addEventListener("click", showProperties);
  $("btn-convert").addEventListener("click", () => save(true, true));
  $("ex-pick").addEventListener("click", chooseExplorerFolder);
  $("ex-up").addEventListener("click", () => exDir && dirName(exDir) && loadDir(dirName(exDir)));
  $("ex-filter").addEventListener("input", renderDir);
  $("ex-search").addEventListener("click", () => import("./search.js").then(m => m.toggle(true)));
  // clic destro nel pannello Esplora: conversione a lotti della cartella (o a partire dal file)
  $("ex-list").addEventListener("contextmenu", e => {
    if (WEB || !exDir || !isOn("tools")) return;
    e.preventDefault();
    const b = e.target.closest(".ex-item");
    import("./batch.js").then(m => m.explorerMenu(e, b ? b.dataset.path : exDir, b ? b.classList.contains("dir") : true, p => openPaths([p])));
  });
  $("btn-file").addEventListener("click", e => fileMenu(e.currentTarget));
  $("btn-as").addEventListener("click", e => openAsMenu(e.currentTarget));
  $("btn-folder").addEventListener("click", () => active && api("reveal", { path: active.path }));
  $("btn-feedback").addEventListener("click", () => sendFeedback({ topic: "idea", title: tr("feedback.migliorie_richieste"), placeholder: tr("feedback.descrivi_miglioria") }));
  $("btn-external").addEventListener("click", () => active && api("open_external", { path: active.path }).catch(e => toast(e.message, true)));
  $("btn-formats").addEventListener("click", toggleFormats);
  $("btn-home").addEventListener("click", () => activate(null));
  $("btn-search").addEventListener("click", () => import("./search.js").then(m => m.toggle()));
  $("btn-mail").addEventListener("click", () => openMail());
  $("btn-keys").addEventListener("click", showShortcuts);
  $("btn-palette").addEventListener("click", openPalette);
  document.addEventListener("click", e => { if (!e.target.closest(".menu-wrap")) closeMenus(); });
  document.addEventListener("keydown", e => {
    const k = e.key.toLowerCase();
    // palette dei comandi; Ctrl+K resta all'editor se il programma originale lo usa (Premiere, Publisher, Office) o nei testi
    if (e.ctrlKey && !e.shiftKey && !e.altKey && k === "k" && !editorOwnsCtrlK(e)) { e.preventDefault(); openPalette(); }
    else if (e.ctrlKey && e.shiftKey && k === "f" && !WEB && isOn("tools")) { e.preventDefault(); import("./search.js").then(m => m.toggle()); } // ricerca nel progetto
    else if (e.ctrlKey && k === "o") { e.preventDefault(); doOpen(); }
    else if (e.ctrlKey && k === "n") { e.preventDefault(); doNew(); }
    else if (e.ctrlKey && k === "s") { e.preventDefault(); save(e.shiftKey); }
    else if (e.ctrlKey && k === "p" && !WEB) { e.preventDefault(); doPrint(e.shiftKey); }
    else if (e.ctrlKey && k === "w") { e.preventDefault(); if (active) closeTab(active); }
    else if (e.ctrlKey && k === "tab" && tabs.length) { e.preventDefault(); activate(tabs[(tabs.indexOf(active) + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length]); }
    else if (e.key === "F1") { e.preventDefault(); showShortcuts(); }
  });
  window.addEventListener("beforeunload", e => { if (tabs.some(t => t.dirty)) { e.preventDefault(); e.returnValue = ""; } });
  renderTabs();
  if (needsFirstRun()) showComponents({ welcome: true }); // Mac: il .dmg non ha pagine di installazione, si sceglie al primo avvio
}

window.MB = { openPaths, drainOpenQueue, openFile, reloadTab, openMail, openComponents, mountPreview, closeTab, resolveCategory, get tabs() { return tabs; }, get active() { return active; }, get exDir() { return exDir; }, activate, modal, askQuit, print: doPrint, save: asNew => save(!!asNew) };
const READY = boot();
READY.then(() => { window.MBV_READY = true; }, e => { (window.MBV_BOOT_ERRS || []).push(String((e && (e.stack || e.message)) || e)); console.error(e); }); // guardia d'avvio della web app (tools/build_web.py)
