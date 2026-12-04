// Modelli 3D: CAD (STEP/IGES/BREP con OpenCascade), BIM (IFC con web-ifc), mesh (STL, OBJ, GLB, FBX...).
// Navigazione orbitale, albero parti, nascondi/isola, sezioni, misure, filo di ferro, proprieta' BIM, esportazione.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { api, button, confirmBox, dirName, el, fileUrl, loadScript, loading, pickFiles, readBytes, saveBlobAs, toast, waitJob, WEB, withExt } from "../core.js";
import { isDark } from "../monaco.js";
import { fmtNum, t as tr, LOCALE } from "../i18n.js";
import { measureBtn, mbmisOf } from "../measure/mbutton.js";

const LOADERS = {
  stl: ["STLLoader", "STLLoader"], obj: ["OBJLoader", "OBJLoader"], ply: ["PLYLoader", "PLYLoader"], gltf: ["GLTFLoader", "GLTFLoader"],
  glb: ["GLTFLoader", "GLTFLoader"], fbx: ["FBXLoader", "FBXLoader"], "3ds": ["TDSLoader", "TDSLoader"], dae: ["ColladaLoader", "ColladaLoader"],
  "3mf": ["3MFLoader", "ThreeMFLoader"], amf: ["AMFLoader", "AMFLoader"], wrl: ["VRMLLoader", "VRMLLoader"], vrml: ["VRMLLoader", "VRMLLoader"],
  vtk: ["VTKLoader", "VTKLoader"], vtp: ["VTKLoader", "VTKLoader"], pcd: ["PCDLoader", "PCDLoader"], xyz: ["XYZLoader", "XYZLoader"],
  usdz: ["USDZLoader", "USDZLoader"], lwo: ["LWOLoader", "LWOLoader"], md2: ["MD2Loader", "MD2Loader"], pdb: ["PDBLoader", "PDBLoader"],
  kmz: ["KMZLoader", "KMZLoader"], bvh: ["BVHLoader", "BVHLoader"], vox: ["VOXLoader", "VOXLoader"],
  "3dm": ["3DMLoader", "Rhino3dmLoader"],
};
const NAVIS = { nwd: 1, nwc: 1, nwf: 1 }; // Navisworks letto da nwd2mbv (senza Navisworks)
const NEUTRAL = { jt: 1, u3d: 1 }; // lettori propri in un Web Worker, con cache (ui/js/neutral3d.js)
// nuvole di punti da rilievo (ui/js/pointcloud.js); i PLY si aprono come nuvola se non hanno facce
const PCLOUD = { las: 1, laz: 1, e57: 1, pts: 1, ptx: 1, xyz: 1, txt: 1, asc: 1, csv: 1, ply: 1, rcs: 1, rcp: 1 };
const INVENTOR = { ipt: 1, iam: 1 }; // Inventor letto da mbvisual/inventor.py (senza Inventor)
const OCCT = { step: "step", stp: "step", p21: "step", stpz: "step", iges: "iges", igs: "iges", brep: "brep", brp: "brep" };

// ---------------------------------------------------------------- caricamento
function occtRead(format, buffer) {
  return new Promise((resolve, reject) => {
    const w = new Worker("/vendor/occt/dist/occt-import-js-worker.js");
    w.onmessage = ev => { w.terminate(); ev.data && ev.data.success !== false ? resolve(ev.data) : reject(new Error(tr("v_model3d.opencascade_non_riuscito_leggere_modello"))); };
    w.onerror = e => { w.terminate(); reject(new Error(e.message || tr("v_model3d.errore_lettore_cad"))); };
    w.postMessage({ format, buffer, params: { linearUnit: "millimeter", linearDeflectionType: "bounding_box_ratio", linearDeflection: 0.001, angularDeflection: 0.5 } });
  });
}

async function loadOcct(ctx, bytes, ld) {
  let buf = bytes;
  if (ctx.ext === "stpz") buf = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  ld.set(0.2, tr("v_model3d.lettura_modello_cad_opencascade_puo"));
  const res = await occtRead(OCCT[ctx.ext], buf);
  const root = new THREE.Group();
  const meshes = res.meshes.map((m, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(m.attributes.position.array, 3));
    if (m.attributes.normal) g.setAttribute("normal", new THREE.Float32BufferAttribute(m.attributes.normal.array, 3));
    if (m.index) g.setIndex(m.index.array);
    if (!m.attributes.normal) g.computeVertexNormals();
    const c = m.color ? new THREE.Color(m.color[0], m.color[1], m.color[2]) : new THREE.Color(0.72, 0.74, 0.76);
    const mat = new THREE.MeshStandardMaterial({ color: c, metalness: 0.15, roughness: 0.55, side: THREE.DoubleSide });
    // colori per faccia (brep_faces)
    if (m.brep_faces && m.brep_faces.some(f => f.color) && m.index) {
      const groupsMats = [mat];
      for (const f of m.brep_faces) {
        let mi = 0;
        if (f.color) { groupsMats.push(new THREE.MeshStandardMaterial({ color: new THREE.Color(...f.color), metalness: 0.15, roughness: 0.55, side: THREE.DoubleSide })); mi = groupsMats.length - 1; }
        g.addGroup(f.first * 3, (f.last - f.first + 1) * 3, mi);
      }
      const mesh = new THREE.Mesh(g, groupsMats);
      mesh.name = m.name || tr("v_model3d.parte_0", i + 1);
      return mesh;
    }
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = m.name || tr("v_model3d.parte_0", i + 1);
    return mesh;
  });
  const tree = [];
  function walk(node, parent, out) {
    const grp = new THREE.Group();
    grp.name = node.name || tr("v_model3d.assieme");
    parent.add(grp);
    const item = { name: grp.name, obj: grp, children: [] };
    for (const mi of node.meshes || []) { const m = meshes[mi]; grp.add(m); item.children.push({ name: m.name, obj: m, children: [] }); }
    for (const ch of node.children || []) walk(ch, grp, item.children);
    out.push(item);
  }
  if (res.root) walk(res.root, root, tree);
  else meshes.forEach(m => { root.add(m); tree.push({ name: m.name, obj: m, children: [] }); });
  return { root, tree };
}

// STEP/IGES grandi nell'app per PC: OpenCascade nativo su tutti i core con archivio delle conversioni (mbvisual/stepnative.py).
// Il motore restituisce un GLB (millimetri, Z in alto) con la struttura dell'assieme, i nomi e i colori; la seconda apertura
// dello stesso file lo prende dall'archivio. null = motore nativo assente o non riuscito (si usa il lettore WebAssembly).
const NATIVE_MIN = 5 * 1048576;
async function loadOcctNative(ctx, ld, info) {
  if (WEB || OCCT[ctx.ext] === "brep" || ctx.ext === "stpz" || (ctx.info?.size || 0) < NATIVE_MIN) return null;
  let res;
  try {
    const r = await api("step3d", { path: ctx.path }, { allowFail: true });
    if (!r.ok) return null;
    res = await waitJob(r.job, (p, m) => ld.set(0.05 + 0.8 * p, m || tr("v_model3d.lettura_modello_cad_opencascade_puo")));
  } catch (e) {
    console.warn("STEP nativo non riuscito, uso il lettore WebAssembly", e);
    return null;
  }
  ld.set(0.88, tr("v_model3d.caricamento_geometria"));
  const buf = await (await fetch(fileUrl(res.glb))).arrayBuffer();
  const { GLTFLoader } = await import("/vendor/three/examples/jsm/loaders/GLTFLoader.js");
  const loader = new GLTFLoader();
  const gltf = await new Promise((ok, ko) => loader.parse(buf, "", ok, ko));
  const assoc = gltf.parser.associations;
  // materiali come quelli del lettore WebAssembly (stesso aspetto); grigio dove il file non da' un colore
  const mats = new Map();
  const matFor = m => {
    const c = m && m.color ? m.color : new THREE.Color(0.72, 0.74, 0.76);
    const a = m ? m.opacity : 1;
    const k = c.getHexString() + "|" + a.toFixed(3);
    if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c.clone(), metalness: 0.15, roughness: 0.55, side: THREE.DoubleSide, opacity: a, transparent: a < 0.999, depthWrite: a >= 0.999 }));
    return mats.get(k);
  };
  const scene = gltf.scene;
  const jnodes = gltf.parser.json.nodes || [];
  scene.traverse(o => { const a = assoc.get(o); if (a && a.nodes !== undefined && jnodes[a.nodes]) o.name = jnodes[a.nodes].name || ""; }); // nomi originali (GLTFLoader cambia gli spazi in "_")
  scene.traverse(o => {
    if (!o.isMesh) return;
    const own = m => (m && assoc.get(m)?.materials !== undefined ? m : null); // senza materiale = predefinito di GLTFLoader
    o.material = Array.isArray(o.material) ? o.material.map(m => matFor(own(m))) : matFor(own(o.material));
    const a = assoc.get(o);
    if (!(a && a.nodes !== undefined) && o.parent) { o.name = o.parent.name; o.userData.pickParent = true; } // primitive (una per colore): la parte
  });
  // pezzi di un solido diviso tra i processi: il clic seleziona la parte intera
  scene.traverse(o => { if (o.userData.mbvFrammento) o.userData.pickParent = true; });
  // albero: un elemento per nodo dell'assieme; primitive e pezzi restano dentro la loro parte
  const isNode = o => { const a = assoc.get(o); return !!a && a.nodes !== undefined && !o.userData.mbvFrammento; };
  const tree = [];
  const walk = (o, out) => {
    const item = { name: o.name || tr("v_model3d.assieme"), obj: o, children: [] };
    out.push(item);
    for (const c of o.children) if (isNode(c)) walk(c, item.children);
  };
  for (const c of scene.children) walk(c, tree);
  const root = new THREE.Group();
  root.add(scene);
  const inf = res.info || {};
  info.status = res.cache ? tr("v_model3d.step_nativo_archivio") : tr("v_model3d.step_nativo", fmtNum(inf.totale_s || 0, 0), inf.parti || 1);
  return { root, tree };
}

async function loadIfc(ctx, bytes, ld, info) {
  ld.set(0.15, tr("v_model3d.apertura_modello_bim"));
  let ifc = info.ifc;
  if (!ifc) {
    const WEBIFC = await import("/vendor/web-ifc/web-ifc-api.js");
    info.WEBIFC = WEBIFC;
    ifc = new WEBIFC.IfcAPI();
    ifc.SetWasmPath("/vendor/web-ifc/", true);
    // thread singolo: la pagina e' isolata (COOP/COEP per ONLYOFFICE) e web-ifc sceglierebbe la versione multi-thread,
    // i cui worker non partono dal pacchetto unico: Init() restava in attesa per sempre e nessun IFC si apriva
    await ifc.Init(undefined, true);
  }
  let modelID, shift = null;
  ld.set(0.2, tr("v_model3d.lettura_struttura_bim_0_mb", (bytes.length / 1048576).toFixed(0)));
  await new Promise(r => setTimeout(r, 30)); // lascia disegnare il messaggio prima del lavoro lungo
  if (info.coordMatrix) {
    // modelli federati: stesso spostamento verso l'origine del primo modello, cosi' restano allineati
    modelID = ifc.OpenModel(bytes, { COORDINATE_TO_ORIGIN: false });
    shift = new THREE.Matrix4().fromArray(info.coordMatrix);
  } else {
    modelID = ifc.OpenModel(bytes, { COORDINATE_TO_ORIGIN: true });
  }
  const root = new THREE.Group();
  const byType = new Map();
  const mats = new Map();
  const matFor = c => {
    const k = [c.x, c.y, c.z, c.w].map(v => v.toFixed(3)).join();
    if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: new THREE.Color(c.x, c.y, c.z), opacity: c.w, transparent: c.w < 0.999, side: THREE.DoubleSide, metalness: 0.05, roughness: 0.7, depthWrite: c.w >= 0.999 }));
    return mats.get(k);
  };
  let count = 0;
  // modelli grandi: geometria disegnata unita per colore (poche chiamate di disegno, fluida con milioni di triangoli);
  // ogni elemento ha una copia invisibile che condivide i vertici del blocco (per evidenziarlo, inquadrarlo, misurarlo)
  const MERGE = bytes.length > 15 * 1048576;
  const batches = new Map();
  const tmpN = new THREE.Matrix3(), tmpM = new THREE.Matrix4();
  const onMesh = fm => {
    const id = fm.expressID;
    const grp = new THREE.Group();
    grp.userData.expressID = id;
    grp.userData.modelID = modelID;
    const pgs = fm.geometries;
    for (let k = 0; k < pgs.size(); k++) {
      const pg = pgs.get(k);
      const geom = ifc.GetGeometry(modelID, pg.geometryExpressID);
      const v = ifc.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
      const idx = ifc.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
      const mat = matFor(pg.color);
      tmpM.fromArray(pg.flatTransformation);
      if (shift) tmpM.premultiply(shift);
      if (MERGE) {
        // dati gia' nella posizione finale, nel blocco del suo colore; la copia per la selezione li condivide
        const e = tmpM.elements, nm = tmpN.getNormalMatrix(tmpM).elements;
        const n = v.length / 6, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
        const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (let q = 0, a = 0, b = 0; q < n; q++, a += 6, b += 3) {
          const x = v[a], y = v[a + 1], z = v[a + 2], nx = v[a + 3], ny = v[a + 4], nz = v[a + 5];
          const X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14];
          pos[b] = X; pos[b + 1] = Y; pos[b + 2] = Z;
          if (X < box[0]) box[0] = X; if (Y < box[1]) box[1] = Y; if (Z < box[2]) box[2] = Z;
          if (X > box[3]) box[3] = X; if (Y > box[4]) box[4] = Y; if (Z > box[5]) box[5] = Z;
          nrm[b] = nm[0] * nx + nm[3] * ny + nm[6] * nz;
          nrm[b + 1] = nm[1] * nx + nm[4] * ny + nm[7] * nz;
          nrm[b + 2] = nm[2] * nx + nm[5] * ny + nm[8] * nz;
        }
        if (!batches.has(mat)) batches.set(mat, { kind: "t", parts: [] });
        batches.get(mat).parts.push({ pos, nrm, idx: new Uint32Array(idx), owner: grp, box, mat, shared: true });
      } else {
        const g = new THREE.BufferGeometry();
        const inter = new THREE.InterleavedBuffer(new Float32Array(v), 6);
        g.setAttribute("position", new THREE.InterleavedBufferAttribute(inter, 3, 0));
        g.setAttribute("normal", new THREE.InterleavedBufferAttribute(inter, 3, 3));
        g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
        const mesh = new THREE.Mesh(g, mat);
        mesh.matrix.copy(tmpM);
        mesh.matrixAutoUpdate = false;
        mesh.userData.expressID = id;
        grp.add(mesh);
      }
      geom.delete?.();
    }
    let tname = tr("v_model3d.elemento");
    try { tname = ifc.GetNameFromTypeCode(ifc.GetLineType(modelID, id)); } catch { /* */ }
    grp.name = tname;
    if (!byType.has(tname)) byType.set(tname, []);
    byType.get(tname).push(grp);
    root.add(grp);
    count++;
  };
  // elementi letti a blocchi: avanzamento reale e interfaccia che resta viva anche con modelli da centinaia di MB
  let ids = null;
  try {
    const W = info.WEBIFC;
    const skip = new Set([W.IFCOPENINGELEMENT, W.IFCSPACE, W.IFCOPENINGSTANDARDCASE].filter(Boolean));
    const all = ifc.GetLineIDsWithType(modelID, W.IFCPRODUCT, true);
    ids = [];
    for (let k = 0; k < all.size(); k++) { const id = all.get(k); if (!skip.has(ifc.GetLineType(modelID, id))) ids.push(id); }
  } catch (e) { console.warn("IFC: elenco elementi non disponibile, lettura in un passo", e); ids = null; }
  if (ids && ids.length) {
    const STEP = 1500;
    for (let s = 0; s < ids.length; s += STEP) {
      ifc.StreamMeshes(modelID, ids.slice(s, s + STEP), onMesh);
      ld.set(0.3 + 0.55 * Math.min(1, (s + STEP) / ids.length), tr("v_model3d.geometria_0_1_elementi", Math.min(ids.length, s + STEP).toLocaleString(LOCALE), ids.length.toLocaleString(LOCALE)));
      await new Promise(r => setTimeout(r, 0));
    }
  } else ifc.StreamAllMeshes(modelID, onMesh);
  if (MERGE && batches.size) {
    ld.set(0.9, tr("v_model3d.preparazione_vista"));
    await new Promise(r => setTimeout(r, 0));
    const { buildBatches, sharedProxy } = await import("../navis.js");
    buildBatches(root, batches);
    for (const b of batches.values()) for (const p of b.parts) { const m = sharedProxy(p, p.mat); m.userData.expressID = p.owner.userData.expressID; p.owner.add(m); }
  }
  // la matrice di coordinamento e' nota solo dopo aver letto la geometria del primo modello
  if (!info.coordMatrix) { try { info.coordMatrix = Array.from(ifc.GetCoordinationMatrix(modelID)); } catch { /* */ } }
  // nomi leggibili degli elementi: letti solo quando la voce dell'albero viene mostrata
  const nameOf = id => { try { const l = ifc.GetLine(modelID, id, false); return (l.Name?.value || l.ObjectType?.value || "") + "  #" + id; } catch { return "#" + id; } };
  const leaf = g => { let n; return { get name() { return (n ??= nameOf(g.userData.expressID)); }, obj: g, children: [] }; };
  const tree = [...byType.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([t, list]) => ({
    name: `${t} (${list.length})`, obj: null, objs: list, children: list.map(leaf),
  }));
  info.ifc = ifc;
  if (info.modelID === undefined) info.modelID = modelID;
  (info.modelIDs = info.modelIDs || []).push(modelID);
  info.status = tr("v_model3d.0_elementi_bim", count);
  return { root, tree };
}

async function loadMesh(ctx, bytes, ld) {
  // VRML: chevrotain contiene una libreria UMD che, se c'e' il caricatore AMD di Monaco (window.define, dopo aver aperto un
  // file di testo), si registra li' invece di esportare ("RegExpParser is not a constructor"): define nascosto durante la lettura
  const amd = ["wrl", "vrml"].includes(ctx.ext) && window.define ? window.define : null;
  if (amd) window.define = undefined;
  try { return await loadMeshInner(ctx, bytes, ld); } finally { if (amd) window.define = amd; }
}

async function loadMeshInner(ctx, bytes, ld) {
  const [file, cls] = LOADERS[ctx.ext];
  ld.set(0.3, tr("v_model3d.lettura_modello_3d"));
  const mod = await import(`/vendor/three/examples/jsm/loaders/${file}.js`);
  const manager = new THREE.LoadingManager();
  const dir = dirName(ctx.path);
  manager.setURLModifier(u => {
    if (/^(data:|blob:|\/api\/|\/vendor\/)/.test(u) || (window.MBV_ROOT && u.startsWith(window.MBV_ROOT))) return u;
    const rel = decodeURIComponent(u.replace(/^https?:\/\/[^/]+\//, "").replace(/^\.\//, "")).replace(/\//g, "\\");
    return fileUrl(dir + "\\" + rel);
  });
  const loader = new mod[cls](manager);
  if (ctx.ext === "gltf" || ctx.ext === "glb") {
    const { DRACOLoader } = await import("/vendor/three/examples/jsm/loaders/DRACOLoader.js");
    const d = new DRACOLoader();
    d.setDecoderPath("/vendor/three/examples/jsm/libs/draco/");
    loader.setDRACOLoader(d);
  }
  // AMF: il lettore vuole i byte (anche zippato); BVH: il testo
  const textual = ["obj", "ply", "wrl", "vrml", "vtk", "xyz", "pdb", "dae", "bvh"].includes(ctx.ext) && !(bytes[0] === 0x50 && bytes[1] === 0x4b);
  // VTK: il lettore di three.js legge sempre i primi 250 byte per capire il tipo: i file piu' corti si allungano con spazi
  if (ctx.ext === "vtk" && bytes.length < 250) { const b = new Uint8Array(250).fill(32); b.set(bytes); bytes = b; }
  const input = textual && ctx.ext !== "ply" && ctx.ext !== "vtk" ? new TextDecoder().decode(bytes) : bytes.buffer;
  if (ctx.ext === "3dm") loader.setLibraryPath("/vendor/three/examples/jsm/libs/rhino3dm/"); // Rhino (libreria ufficiale rhino3dm)
  let out = await new Promise((resolve, reject) => {
    try {
      if (ctx.ext === "gltf" || ctx.ext === "glb") loader.parse(bytes.buffer, "", resolve, reject);
      // copia: il lettore trasferisce il buffer al suo worker, e i byte servono ancora per ricostruire i solidi
      else if (ctx.ext === "3dm") loader.parse(bytes.slice().buffer, resolve, e => reject(new Error(e?.message || String(e))));
      else resolve(loader.parse(input, ""));
    } catch (e) { reject(e); }
  });
  if (out instanceof Promise) out = await out;
  let obj;
  const std = () => new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.15, roughness: 0.55, side: THREE.DoubleSide, vertexColors: false });
  if (out.isBufferGeometry) {
    if (out.index === null && !out.attributes.normal) out.computeVertexNormals();
    if (["pcd", "xyz"].includes(ctx.ext)) obj = new THREE.Points(out, new THREE.PointsMaterial({ size: 0.01, vertexColors: !!out.attributes.color, color: out.attributes.color ? 0xffffff : 0x6aa7d8 }));
    else { if (!out.attributes.normal) out.computeVertexNormals(); const m = std(); if (out.attributes.color) m.vertexColors = true; obj = new THREE.Mesh(out, m); }
  } else if (out.scene) obj = out.scene;
  else if (out.isObject3D) obj = out;
  else if (out.skeleton) { obj = new THREE.Group(); const h = new THREE.SkeletonHelper(out.skeleton.bones[0]); obj.add(out.skeleton.bones[0], h); }
  else if (ctx.ext === "pdb") {
    obj = new THREE.Group();
    const g = out.geometryAtoms;
    obj.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 0.6, vertexColors: true })));
    obj.add(new THREE.LineSegments(out.geometryBonds, new THREE.LineBasicMaterial({ color: 0x999999 })));
  } else if (Array.isArray(out.meshes)) { obj = new THREE.Group(); out.meshes.forEach(m => obj.add(m)); // LightWave: { materials, meshes }
  } else if (ctx.ext === "vox" && Array.isArray(out)) { obj = new THREE.Group(); out.forEach(ch => obj.add(new mod.VOXMesh(ch))); // MagicaVoxel: un blocco di voxel per modello
  } else if (Array.isArray(out)) { obj = new THREE.Group(); out.forEach(c => obj.add(c.isMesh || c.isObject3D ? c : new THREE.Mesh(c, std()))); }
  else if (out.chunks || out.length) { obj = new THREE.Group(); }
  else throw new Error(tr("v_model3d.formato_modello_non_interpretabile"));
  obj.name = obj.name || ctx.name;
  const root = new THREE.Group();
  root.add(obj);
  if (ctx.ext === "3dm") {
    // solidi senza mesh di visualizzazione: ricostruiti dalla geometria esatta (ui/js/rhino.js)
    ld.set(0.6, tr("v_model3d.ricostruzione_solidi_rhino"));
    try {
      const { addMissingSolids } = await import("../rhino.js");
      const n = await addMissingSolids(bytes, obj);
      if (n) ctx.solidsRebuilt = n;
    } catch (e) { console.warn("3dm: ricostruzione dei solidi non riuscita", e); }
    return { root, tree: rhinoTree(obj), animations: [] };
  }
  const tree = [];
  const walk = (o, outList, depth) => {
    const item = { name: o.name || o.type, obj: o, children: [] };
    outList.push(item);
    if (depth < 6) o.children.forEach(c => { if (c.isMesh || c.isGroup || c.isObject3D && c.children.length) walk(c, item.children, depth + 1); });
  };
  walk(obj, tree, 0);
  return { root, tree, animations: out.animations };
}

// Rhino: albero per layer (come nel pannello Livelli di Rhino), con il nome del layer su ogni oggetto
function rhinoTree(obj) {
  const layers = obj.userData.layers || [];
  const byLayer = new Map();
  for (const c of obj.children) {
    const li = c.userData.attributes?.layerIndex;
    const L = layers[li];
    const lname = L?.fullPath || L?.name || tr("v_model3d.senza_layer");
    c.userData.layerName = lname;
    if (!byLayer.has(lname)) byLayer.set(lname, []);
    byLayer.get(lname).push(c);
  }
  const kind = { Curve: tr("v_model3d.curva"), Point: tr("v_model3d.punto"), Brep: tr("v_model3d.solido"), Extrusion: tr("v_model3d.estrusione"), Mesh: "Mesh", SubD: "SubD", InstanceReference: tr("v_model3d.blocco"), TextDot: tr("v_model3d.etichetta"), Annotation: tr("v_model3d.quota") };
  return [...byLayer.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, list]) => ({
    name: `${name} (${list.length})`, obj: null, objs: list,
    children: list.map(c => ({ name: c.name || kind[c.userData.objectType] || c.userData.objectType || c.type, obj: c, children: [] })),
  }));
}

// ---------------------------------------------------------------- visualizzatore
export async function loadAny(c, ld, info) {
  // Navisworks, Inventor, nuvole e STEP/IGES grandi nell'app per PC: li legge il motore nativo
  if (OCCT[c.ext] && !WEB && !c.info?.size && !c.preloaded) { try { c.info = { ...(c.info || {}), size: (await api("stat", { path: c.path })).size }; } catch { /* lettore WebAssembly */ } }
  const nativeCad = OCCT[c.ext] && !WEB && (c.info?.size || 0) >= NATIVE_MIN;
  const bytes = c.innerBytes || NAVIS[c.ext] || INVENTOR[c.ext] || PCLOUD[c.ext] || NEUTRAL[c.ext] || c.preloaded || nativeCad ? null : await readBytes(c.path);
  let loaded;
  if (c.preloaded) loaded = await c.preloaded(ld); // geometria gia' letta da un altro visualizzatore (es. modelli 3D dei DWF)
  else if (PCLOUD[c.ext]) {
    const { loadPointCloud } = await import("../pointcloud.js");
    loaded = await loadPointCloud(c, ld, info);
    if (loaded) { loaded.root.name = c.name; return loaded; }
    loaded = await loadMesh(c, await readBytes(c.path), ld); // PLY con facce
  } else if (OCCT[c.ext]) loaded = (await loadOcctNative(c, ld, info)) || await loadOcct(c, bytes || await readBytes(c.path), ld);
  else if (c.ext === "ifc") loaded = await loadIfc(c, bytes, ld, info);
  else if (NAVIS[c.ext]) { const { loadNavis } = await import("../navis.js"); loaded = await loadNavis(c, ld); if (c.navisInfo) info.status = c.navisInfo; }
  else if (NEUTRAL[c.ext]) { const { loadNeutral } = await import("../neutral3d.js"); loaded = await loadNeutral(c, bytes, ld, info); }
  else if (c.ext === "skp") { const { loadSkp } = await import("../sketchup.js"); loaded = await loadSkp(c, bytes, ld); if (c.skpInfo) info.status = c.skpInfo; } // SketchUp senza SketchUp (OpenSKP)
  else if (c.ext === "cii") { const { loadCii } = await import("../cii.js"); loaded = loadCii(c, bytes, ld); if (c.ciiInfo) info.status = c.ciiInfo; } // tubazioni: millimetri, Y in alto
  else if (c.ext === "off") { const { loadOff } = await import("../off.js"); loaded = loadOff(c, bytes); info.status = c.offInfo; } // Object File Format (Geomview, MeshLab)
  else if (c.ext === "pcf") { const { loadPcf } = await import("../pcf.js"); loaded = loadPcf(c, bytes, ld); if (c.pcfInfo) info.status = c.pcfInfo; } // tubazioni ISOGEN: mm, Z in alto
  else if (c.ext === "c2") { // archivio di CAESAR II: si legge il listato dei dati di ingresso (c2parse.js), poi come i .cii
    const [{ loadCii }, { parseC2 }] = await Promise.all([import("../cii.js"), import("../c2parse.js")]);
    ld.set(0.2, tr("cii.lettura"));
    const P = await parseC2(bytes).catch(() => { throw new Error(tr("cii.c2_illeggibile")); });
    if (!P) throw new Error(tr("cii.c2_senza_listato"));
    loaded = loadCii(c, null, ld, P); if (c.ciiInfo) info.status = c.ciiInfo;
  }
  else if (INVENTOR[c.ext]) { const { loadInventor } = await import("../inventor3d.js"); loaded = await loadInventor(c, ld, info); }
  else if (LOADERS[c.ext]) loaded = await loadMesh(c, bytes, ld);
  else throw new Error(tr("v_model3d.formato_0_non_modello_3d", c.ext));
  // asse Z verso l'alto per CAD e mesh tecniche (convenzione ingegneristica)
  if (OCCT[c.ext] || ["stl", "3mf", "amf", "ply", "obj", "3ds", "3dm", "pcf"].includes(c.ext) || NAVIS[c.ext] || NEUTRAL[c.ext]) loaded.root.rotation.x = -Math.PI / 2;
  loaded.root.name = c.name;
  return loaded;
}

// IFC compresso (.ifczip, buildingSMART): si apre l'.ifc contenuto. Nell'app per PC lo estrae il motore in una cartella temporanea
// (cosi' le funzioni che lavorano sul file, come IFC -> STEP, hanno un .ifc vero); nella web app lo legge JSZip.
async function unzipIfc(ctx) {
  if (!WEB) {
    const l = await api("archive_list", { path: ctx.path });
    const e = (l.items || []).filter(i => !i.dir && /\.ifc$/i.test(i.path)).sort((a, b) => b.size - a.size)[0];
    if (!e) throw new Error(tr("v_model3d.ifczip_vuoto"));
    const r = await api("archive_extract", { path: ctx.path }, { json: { entry: e.path } });
    Object.assign(ctx, { zipPath: ctx.path, path: r.path, ext: "ifc" });
    return;
  }
  await loadScript("/vendor/jszip/dist/jszip.min.js");
  const z = await window.JSZip.loadAsync(await readBytes(ctx.path));
  const f = Object.values(z.files).filter(x => !x.dir && /\.ifc$/i.test(x.name))[0];
  if (!f) throw new Error(tr("v_model3d.ifczip_vuoto"));
  Object.assign(ctx, { innerBytes: await f.async("uint8array"), ext: "ifc" });
}

// formati d'origine con solidi veri (B-rep) che il motore sa rileggere per scrivere i 3DSOLID dei DXF/DWG
const SOLID_SRC = new Set(["step", "stp", "p21", "iges", "igs", "brep", "brp", "stpz", "ipt", "iam", "sldprt", "sldasm", "par", "psm", "asm",
  "x_t", "x_b", "xmt_txt", "xmt_bin", "p_t", "p_b", "ifc"]);

export async function mount(ctx) {
  if (ctx.ext === "ifczip" && !ctx.preloaded) await unzipIfc(ctx);
  if (ctx.ext === "ifcxml" && !ctx.preloaded) { // ifcXML: il motore lo traduce in un IFC (mbvisual/ifcxml.py), poi come qualsiasi IFC
    const r = await waitJob((await api("ifcxml_ifc", { path: ctx.path })).job);
    Object.assign(ctx, { zipPath: ctx.path, path: r.path, ext: "ifc" });
  }
  if (ctx.ext === "cii" && !ctx.preloaded) { // .cii senza tratti leggibili (altra struttura): resta aperto come testo
    const { ciiHasGeometry } = await import("../cii.js");
    if (!ciiHasGeometry(new TextDecoder().decode(await readBytes(ctx.path)))) {
      ctx.tab.viewer = "text";
      return (await import("./text.js")).mount(ctx);
    }
  }
  const ld = loading(ctx.el, tr("v_model3d.lettura_modello"));
  const info = {};
  const first = await loadAny(ctx, ld, info);
  const parts = [{ name: ctx.info?.nome || ctx.name, loaded: first }];
  for (const p of ctx.extraPaths || []) {
    const name = p.split(/[\\/]/).pop();
    ld.set(0.5, tr("v_model3d.lettura") + name);
    try { parts.push({ name, loaded: await loadAny({ path: p, name, ext: name.split(".").pop().toLowerCase() }, ld, info) }); }
    catch (e) { toast(`${name}: ${e.message}`, true, 6000); }
  }
  const loaded = { root: new THREE.Group(), tree: [], animations: first.animations };
  const addPart = pt => {
    loaded.root.add(pt.loaded.root);
    loaded.tree.push({ name: pt.name, obj: pt.loaded.root, children: pt.loaded.tree });
  };
  if (parts.length === 1) { loaded.root.add(first.root); loaded.tree = first.tree; }
  else parts.forEach(addPart);
  if (parts.length > 1) info.status = tr("v_model3d.modello_federato_0_file", parts.length);
  ld.set(0.9, tr("v_model3d.preparazione_scena"));
  ctx.el.innerHTML = "";

  // ---- scena
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(devicePixelRatio || 1);
  renderer.localClippingEnabled = true;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1e7);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.screenSpacePanning = true;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xffffff, 0.6);
  scene.add(fill);
  const model = loaded.root;
  scene.add(model);
  model.updateMatrixWorld(true);
  ctx.tab.three = { THREE, scene, model, camera, renderer, controls, info }; // per diagnostica

  const setBg = () => { scene.background = new THREE.Color(isDark() ? 0x1e2021 : 0xeef0ed); };
  setBg();
  window.addEventListener("mbv-theme", setBg);

  let mixer = null;
  if (loaded.animations?.length) { mixer = new THREE.AnimationMixer(model); loaded.animations.forEach(a => mixer.clipAction(a).play()); }

  // ---- interfaccia
  const treeBox = el("div", { class: "tree" });
  const props = el("div", { style: { padding: "8px 10px", borderTop: "1px solid var(--line)", fontSize: "12.5px", maxHeight: "48vh", overflow: "auto" } });
  const side = el("div", { style: { display: "grid", gridTemplateRows: "minmax(0, 1fr) auto", minHeight: 0, overflow: "hidden" } }, el("div", { style: { overflow: "auto", minHeight: 0 } }, treeBox), props);
  const host = el("div", { style: { position: "relative", overflow: "hidden" } }, renderer.domElement);
  ctx.el.append(el("div", { class: "side", style: { gridTemplateColumns: "300px 1fr" } }, side, host));
  ctx.fillBody(true);
  renderer.domElement.style.display = "block";

  // ---- inquadratura
  const box = new THREE.Box3();
  function bounds(objs) { box.makeEmpty(); for (const o of objs) box.expandByObject(o); return box; }
  function fit(dir = new THREE.Vector3(1, 0.8, 1)) {
    const b = bounds([model]);
    if (b.isEmpty()) return;
    const c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3()).length() || 1;
    const dist = size / (2 * Math.tan((camera.fov * Math.PI) / 360)) * 1.05;
    camera.position.copy(c).add(dir.normalize().multiplyScalar(dist));
    camera.near = size / 2000;
    camera.far = size * 200;
    camera.updateProjectionMatrix();
    controls.target.copy(c);
    sun.position.copy(c).add(new THREE.Vector3(size, size * 1.5, size * 0.8));
    fill.position.copy(c).add(new THREE.Vector3(-size, size * 0.4, -size));
    controls.update();
    sectionRange = [b.min.clone(), b.max.clone()];
  }
  let sectionRange = null;

  function resize() {
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    renderer.domElement.style.width = r.width + "px";
    renderer.domElement.style.height = r.height + "px";
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);

  let running = true;
  const tmpSize = new THREE.Vector2();
  const clock = new THREE.Clock();
  (function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    if (ctx.tab.view.hidden) return;
    controls.update();
    if (info.clouds) { const h = renderer.getSize(tmpSize).y; for (const cl of info.clouds) cl.update(camera, h, renderer.clippingPlanes); }
    if (mixer) mixer.update(clock.getDelta());
    renderer.render(scene, camera);
  })();

  // ---- selezione (una o piu' parti), collegata all'albero nei due sensi
  const selColor = new THREE.Color(0xff9f1a);
  let selection = [];
  const saved = new Map();
  let propsToken = 0;
  function select(list, { scroll = true } = {}) {
    for (const [m, mat] of saved) { m.material = mat; if (m.userData.proxy) m.visible = false; }
    saved.clear();
    selection = [...new Set(list.filter(Boolean))];
    for (const obj of selection) obj.traverse(m => {
      if (!m.isMesh || saved.has(m)) return;
      saved.set(m, m.material);
      // modelli uniti (Navisworks grandi): la copia dell'elemento si mostra sopra il blocco unito
      if (m.userData.proxy) { m.visible = true; if (!m.geometry.attributes.normal && !m.material?.flatShading) m.geometry.computeVertexNormals(); }
      const mk = mt => { const c = mt.clone(); c.emissive = selColor; c.emissiveIntensity = 0.55; if (m.userData.proxy) { c.polygonOffset = true; c.polygonOffsetFactor = -2; c.polygonOffsetUnits = -2; } return c; };
      m.material = Array.isArray(m.material) ? m.material.map(mk) : mk(m.material);
    });
    markTree(scroll);
    showProps();
  }
  const toggleIn = (list, objs) => (objs.every(o => list.includes(o)) ? list.filter(o => !objs.includes(o)) : [...list, ...objs]);

  async function showProps() {
    const token = ++propsToken;
    props.innerHTML = "";
    const objs = selection;
    if (!objs.length) return;
    const one = objs.length === 1 ? objs[0] : null;
    const b = bounds(objs), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const dl = el("dl", { class: "kv stack" });
    const add = (k, v) => v !== undefined && v !== null && v !== "" && dl.append(el("dt", {}, k), el("dd", {}, String(v)));
    if (one) add(tr("common.nome"), one.name);
    else add(tr("v_model3d.elementi_selezionati"), objs.length.toLocaleString(LOCALE));
    add("Ingombro (X × Y × Z)", `${fmt(s.x)} × ${fmt(s.y)} × ${fmt(s.z)}`);
    add(tr("v_model3d.centro"), `${fmt(c.x)} ; ${fmt(c.y)} ; ${fmt(c.z)}`);
    let tri = 0;
    for (const o of objs) o.traverse(m => { if (m.isMesh && m.geometry) tri += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; });
    add(tr("v_model3d.triangoli"), Math.round(tri).toLocaleString(LOCALE));
    if (one) {
      const path = [];
      for (let p = one.parent; p && p !== model; p = p.parent) if (p.name) path.unshift(p.name);
      add(tr("v_model3d.percorso_nell_assieme"), path.join(" › "));
      const at = one.userData.attributes;
      if (one.userData.navisProps || one.userData.navisId !== undefined) {
        if (one.userData.classe) add(tr("v_model3d.tipo"), one.userData.classe);
      } else if (at) {
        // oggetto Rhino: layer, tipo, identificativo e testi utente (chiave = valore)
        add(tr("v_model3d.layer"), one.userData.layerName);
        add(tr("v_model3d.tipo_rhino"), one.userData.objectType);
        add(tr("v_model3d.nome_rhino"), at.name);
        add("ID", at.id);
        const col = at.drawColor || at.objectColor;
        if (col) add(tr("common.colore"), `RGB ${col.r}, ${col.g}, ${col.b}`);
        for (const [k, v] of at.userStrings || []) add(k, v);
        const g = one.geometry;
        if (one.isLine && g?.attributes?.position) {
          const p = g.attributes.position;
          let len = 0;
          for (let i = 1; i < p.count; i++) len += Math.hypot(p.getX(i) - p.getX(i - 1), p.getY(i) - p.getY(i - 1), p.getZ(i) - p.getZ(i - 1));
          add(tr("v_model3d.lunghezza"), fmt(len));
        }
        if (one.isPoints && g?.attributes?.position) add(tr("v_model3d.coordinate"), `${fmt(g.attributes.position.getX(0))} ; ${fmt(g.attributes.position.getY(0))} ; ${fmt(g.attributes.position.getZ(0))}`);
      } else {
        for (const [k, v] of Object.entries(one.userData || {})) if (!["expressID", "modelID"].includes(k) && (typeof v !== "object" || v === null)) add(k, v);
        if (one.userData && typeof one.userData === "object") for (const [k, v] of Object.entries(one.userData)) if (v && typeof v === "object" && !Array.isArray(v)) for (const [k2, v2] of Object.entries(v)) if (typeof v2 !== "object") add(`${k} · ${k2}`, v2);
      }
    }
    const cpick = el("input", { type: "color", value: "#b8bcc0", title: tr("v_model3d.colore_selezione") });
    cpick.addEventListener("input", () => {
      for (const [m] of saved) { const mk = () => new THREE.MeshStandardMaterial({ color: cpick.value, metalness: 0.15, roughness: 0.55, side: THREE.DoubleSide }); saved.set(m, Array.isArray(m.material) ? m.material.map(mk) : mk()); }
      ctx.setDirty(true);
    });
    props.append(el("div", { style: { display: "flex", gap: "6px", alignItems: "center", marginBottom: "6px", flexWrap: "wrap" } },
      el("b", {}, tr("v_model3d.selezione")), el("span", { style: { flex: 1 } }), cpick,
      el("button", { class: "btn", onclick: () => { objs.forEach(o => (o.visible = false)); select([]); visibilityChanged(); } }, tr("v_model3d.nascondi")),
      el("button", { class: "btn", onclick: () => isolate(objs) }, tr("v_model3d.isola")),
      el("button", { class: "btn", onclick: () => zoomTo(objs) }, tr("v_model3d.inquadra")),
      el("button", { class: "btn", onclick: () => select([]) }, tr("v_model3d.deseleziona"))), dl);
    if (one?.userData.navisProps) {
      const { navisSheet } = await import("../navis.js");
      if (token === propsToken) props.append(navisSheet(one.userData.navisProps, el, toast));
    }
    const id = one?.userData.expressID;
    if (one && info.ifc && id !== undefined) {
      const wait = el("p", { class: "note" }, tr("v_model3d.lettura_informazioni_bim"));
      props.append(wait);
      try {
        const { bimSheet } = await import("../bim.js");
        const sheet = await bimSheet(info, one.userData.modelID ?? info.modelID, id, fmt);
        if (token === propsToken) wait.replaceWith(sheet);
      } catch (e) { if (token === propsToken) wait.textContent = tr("v_model3d.proprieta_bim_non_disponibili") + e.message; }
    }
  }

  function isolate(objs) {
    model.traverse(o => { if (o.isMesh || o.isPoints || o.isLine || o.userData.navisId !== undefined) o.visible = false; });
    for (const obj of objs) {
      obj.traverse(o => { o.visible = true; });
      for (let p = obj.parent; p; p = p.parent) p.visible = true;
    }
    visibilityChanged();
  }
  function showAll() { model.traverse(o => (o.visible = true)); visibilityChanged(); }
  // dopo ogni cambio di visibilita': le copie degli elementi tornano invisibili (tranne i selezionati) e i blocchi
  // uniti si ricostruiscono senza gli elementi nascosti
  function visibilityChanged() {
    const roots = [];
    model.traverse(o => { if (o.userData.proxy) o.visible = saved.has(o); if (o.userData.refresh) roots.push(o); });
    roots.forEach(r => r.userData.refresh());
    refreshTree();
  }

  // ---- albero: le righe si creano quando un ramo viene aperto (anche decine di migliaia di elementi BIM)
  const rows = [];
  const itemOf = new Map(); // oggetto 3D -> voce dell'albero
  function indexTree(items, parent) {
    for (const it of items) { it.parent = parent; if (it.obj) itemOf.set(it.obj, it); indexTree(it.children, it); }
  }
  function drawItems(items, depth, box) {
    for (const it of items) {
      const cb = el("input", { type: "checkbox", checked: true });
      const node = el("div", { class: "node", style: { paddingLeft: 8 + depth * 14 + "px" } });
      const kids = el("div", { hidden: true });
      const twist = el("span", { style: { width: "12px", display: "inline-block", cursor: "pointer", color: "var(--muted)" } }, it.children.length ? "▸" : "");
      Object.assign(it, { depth, node, kids, twist, drawn: false });
      twist.addEventListener("click", e => { e.stopPropagation(); expand(it, kids.hidden); });
      node.append(twist, cb, el("span", { style: { overflow: "hidden", textOverflow: "ellipsis" } }, it.name));
      const objs = it.obj ? [it.obj] : it.objs || [];
      cb.addEventListener("change", () => { objs.forEach(o => (o.visible = cb.checked)); visibilityChanged(); });
      node.addEventListener("click", e => {
        if (e.target === cb || e.target === twist) return;
        if (objs.length > 5000) return toast(tr("v_model3d.troppi_elementi_selezionare_insieme_apri"), true);
        const multi = e.ctrlKey || e.metaKey;
        select(multi ? toggleIn(selection, objs) : objs, { scroll: false });
        if (!it.obj && objs.length) node.classList.add("sel"); // classe BIM: selezionati tutti i suoi elementi
      });
      node.addEventListener("dblclick", () => { if (objs.length) zoomTo(objs); });
      rows.push({ node, cb, objs });
      box.append(node, kids);
      if (depth === 0 && it.children.length && it.children.length <= 12) expand(it, true);
    }
  }
  function expand(it, open) {
    if (!it.children.length || !it.kids) return;
    if (open && !it.drawn) { it.drawn = true; drawItems(it.children, it.depth + 1, it.kids); refreshTree(); markTree(false); }
    it.kids.hidden = !open;
    it.twist.textContent = open ? "▾" : "▸";
  }
  function itemFor(obj) { let o = obj, it; while (o && !(it = itemOf.get(o))) o = o.parent; return it; }
  // evidenzia nell'albero gli elementi selezionati sul modello, aprendo i rami che li contengono
  function markTree(scroll) {
    for (const r of rows) r.node.classList.remove("sel");
    let last = null;
    for (const obj of selection) {
      const it = itemFor(obj);
      if (!it) continue;
      if (scroll && selection.length <= 50) { const chain = []; for (let p = it.parent; p; p = p.parent) chain.unshift(p); chain.forEach(p => expand(p, true)); }
      if (it.node) { it.node.classList.add("sel"); last = it.node; }
    }
    if (scroll && last) last.scrollIntoView({ block: "nearest" });
  }
  function refreshTree() { for (const r of rows) r.cb.checked = r.objs.some(o => o.visible); }
  function addToTree(items) { indexTree(items, null); drawItems(items, 0, treeBox); }
  treeBox.append(el("div", { style: { padding: "4px 10px 6px", display: "flex", gap: "6px" } }, el("b", {}, OCCT[ctx.ext] ? tr("v_model3d.parti") : ctx.ext === "ifc" ? tr("v_model3d.classi_bim") : tr("v_model3d.oggetti")), el("span", { style: { flex: 1 } }), el("button", { class: "btn", onclick: showAll }, tr("v_model3d.mostra_tutto"))));
  addToTree(loaded.tree);

  function zoomTo(objs) {
    const b = bounds(Array.isArray(objs) ? objs : [objs]);
    if (b.isEmpty()) return;
    const c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3()).length() || 1;
    const dir = camera.position.clone().sub(controls.target).normalize();
    controls.target.copy(c);
    camera.position.copy(c).add(dir.multiplyScalar(size * 1.4));
  }

  // ---- selezione e misura con il mouse
  const ray = new THREE.Raycaster();
  let measure = false, mpts = [];
  const mGroup = new THREE.Group();
  scene.add(mGroup);
  // elemento selezionabile: per i modelli BIM l'intero elemento IFC, altrimenti la parte colpita
  const unitOf = o => {
    while (o.parent && o.parent !== model && o.userData.expressID !== undefined && o.userData.expressID === o.parent.userData.expressID) o = o.parent;
    if (o.userData.navisId !== undefined && o.parent?.userData.navisId === o.userData.navisId) o = o.parent; // Navisworks: il nodo, non la singola mesh
    if (o.userData.neutralShape && o.parent && o.parent !== model) o = o.parent; // JT/U3D: la parte, non la singola forma
    while (o.userData.pickParent && o.parent) o = o.parent; // SketchUp: il gruppo o componente, non la faccia o lo spigolo; STEP nativo: la parte
    return o;
  };
  const band = el("div", { hidden: true, style: { position: "absolute", border: "1px dashed #ff9f1a", background: "rgba(255,159,26,.12)", pointerEvents: "none" } });
  host.append(band);
  let down = null;
  renderer.domElement.addEventListener("pointerdown", e => (down = [e.clientX, e.clientY, e.button === 0 && effectiveNav() === "select" && !measure && !bcfHost.measureActive]));
  renderer.domElement.addEventListener("pointermove", e => {
    if (!down || !down[2] || !(e.buttons & 1)) return;
    const r = host.getBoundingClientRect();
    if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 4) return;
    Object.assign(band.style, { left: Math.min(down[0], e.clientX) - r.left + "px", top: Math.min(down[1], e.clientY) - r.top + "px", width: Math.abs(e.clientX - down[0]) + "px", height: Math.abs(e.clientY - down[1]) + "px" });
    band.hidden = false;
  });
  renderer.domElement.addEventListener("pointerup", e => {
    if (!down) return;
    const [x0, y0, boxing] = down;
    down = null;
    band.hidden = true;
    const moved = Math.hypot(e.clientX - x0, e.clientY - y0) > 4;
    const multi = e.ctrlKey || e.metaKey;
    if (boxing && moved) return boxSelect(x0, y0, e.clientX, e.clientY, multi);
    if (moved || e.button !== 0) return;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    // linee e punti (modelli analitici, assi): il clic li prende entro circa 8 pixel sullo schermo
    const pxWorld = 2 * camera.position.distanceTo(controls.target) * Math.tan((camera.fov * Math.PI) / 360) / r.height;
    ray.params.Line.threshold = ray.params.Points.threshold = pxWorld * 8;
    const hits = ray.intersectObject(model, true).filter(h => h.object.visible && isVisibleChain(h.object) && !clippedOut(h.point));
    const hit = hits[0];
    if (bcfHost.pickHook?.(e, hits)) return; // pannello Misure (ui/js/measure/m3d.js)
    if (measure) {
      if (!hit) return;
      if (mpts.length === 2) { mpts = []; mGroup.clear(); }
      mpts.push(snapOf(hits));
      const size = bounds([model]).getSize(new THREE.Vector3()).length() / 250;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff9f1a, depthTest: false }));
      dot.position.copy(mpts[mpts.length - 1]);
      dot.renderOrder = 10;
      mGroup.add(dot);
      if (mpts.length === 2) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(mpts), new THREE.LineBasicMaterial({ color: 0xff9f1a, depthTest: false }));
        line.renderOrder = 10;
        mGroup.add(line);
        const d = mpts[0].distanceTo(mpts[1]);
        // scena con Y verso l'alto: dislivello e distanza in pianta (utili sui rilievi)
        const dv = Math.abs(mpts[1].y - mpts[0].y), dh = Math.hypot(mpts[1].x - mpts[0].x, mpts[1].z - mpts[0].z);
        const u = OCCT[ctx.ext] || ctx.ext === "cii" || ctx.ext === "c2" || ctx.ext === "pcf" ? " mm" : info.clouds ? " m" : "";
        ctx.status(tr("v_model3d.distanza_stato", fmt(d), OCCT[ctx.ext] ? ": mm" : "", fmt(dh), fmt(dv)));
        distLabel.textContent = tr("v_model3d.distanza_etichetta", fmt(d) + u, fmt(dh) + u, fmt(dv) + u);
        distLabel.hidden = false;
      }
      return;
    }
    if (hit?.object.userData.pcCloud) return showPoint(hits);
    const pick = hit?.object.userData.merged ? hit.object.parent?.userData.pick : null;
    const fi = hit ? (hit.faceIndex ?? (hit.index != null ? Math.floor(hit.index / (hit.object.userData.merged?.per || 1)) : null)) : null;
    const target = pick ? pick(hit.object, fi) : hit ? unitOf(hit.object) : null;
    if (multi) { if (target) select(toggleIn(selection, [target])); }
    else select(target ? [target] : []);
  });
  // selezione a riquadro: gli elementi visibili con il centro dentro il riquadro
  function boxSelect(x0, y0, x1, y1, multi) {
    const r = renderer.domElement.getBoundingClientRect();
    const nx = x => ((x - r.left) / r.width) * 2 - 1, ny = y => -((y - r.top) / r.height) * 2 + 1;
    const [ax, bx] = [nx(Math.min(x0, x1)), nx(Math.max(x0, x1))], [by, ay] = [ny(Math.max(y0, y1)), ny(Math.min(y0, y1))];
    const found = new Set(), v = new THREE.Vector3(), bb = new THREE.Box3();
    model.traverse(m => {
      if (!(m.isMesh || m.isPoints) || m.userData.merged || m.userData.pcNode || m.userData.pcHelper || !isVisibleChain(m.userData.proxy ? m.parent : m)) return;
      bb.setFromObject(m).getCenter(v);
      if (clippedOut(v)) return;
      v.project(camera);
      if (v.z < 1 && v.x >= ax && v.x <= bx && v.y >= by && v.y <= ay) found.add(unitOf(m));
    });
    const list = [...found];
    select(multi ? [...selection, ...list] : list);
    ctx.status(tr("v_model3d.0_elementi_selezionati", selection.length.toLocaleString(LOCALE)));
  }
  // nuvole di punti: il clic prende il punto vero (non il punto del raggio) tra quelli vicini al raggio, il piu' vicino
  // al raggio tra quelli in primo piano; per le altre geometrie il punto della superficie colpita
  const nearHits = hits => hits.filter(h => h.distance <= hits[0].distance + (ray.params.Points.threshold || 0) * 3);
  function bestPoint(hits) {
    let best = hits[0];
    for (const h of nearHits(hits)) if (h.object.isPoints && h.index != null && h.distanceToRay < best.distanceToRay) best = h;
    return best;
  }
  function snapOf(hits) {
    if (!hits[0].object.isPoints || hits[0].index == null) return hits[0].point.clone();
    const b = bestPoint(hits);
    return new THREE.Vector3().fromBufferAttribute(b.object.geometry.attributes.position, b.index).applyMatrix4(b.object.matrixWorld);
  }
  const snapMark = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3)),
    new THREE.PointsMaterial({ color: 0xff9f1a, size: 11, sizeAttenuation: false, depthTest: false }));
  snapMark.renderOrder = 11;
  snapMark.visible = false;
  snapMark.raycast = () => {};
  scene.add(snapMark);
  // misura sulle nuvole: il punto agganciato si vede gia' passando con il mouse
  let snapT = 0;
  renderer.domElement.addEventListener("pointermove", e => {
    if (!measure || e.buttons || !info.clouds || performance.now() - snapT < 80) return;
    snapT = performance.now();
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    ray.params.Line.threshold = ray.params.Points.threshold = 2 * camera.position.distanceTo(controls.target) * Math.tan((camera.fov * Math.PI) / 360) / r.height * 8;
    const hs = ray.intersectObject(model, true).filter(h => isVisibleChain(h.object) && (!clipPlane || clipPlane.distanceToPoint(h.point) >= 0));
    snapMark.visible = !!hs.length;
    if (hs.length) snapMark.position.copy(snapOf(hs));
  });
  // clic su un punto della nuvola: coordinate e attributi nel pannello
  function showPoint(hits) {
    const best = bestPoint(hits), cl = best.object.userData.pcCloud;
    select([]);
    snapMark.position.copy(snapOf(hits));
    snapMark.visible = true;
    const dl = el("dl", { class: "kv stack" });
    for (const [k, v] of cl.pointInfo(best.object, best.index)) dl.append(el("dt", {}, k), el("dd", {}, v));
    props.innerHTML = "";
    props.append(el("div", { style: { marginBottom: "6px" } }, el("b", {}, tr("pc.punto_di", cl.name))), dl);
  }
  const isVisibleChain = o => { while (o) { if (!o.visible) return false; o = o.parent; } return true; };
  const distLabel = el("div", { hidden: true, style: { position: "absolute", left: "12px", bottom: "12px", padding: "6px 12px", background: "rgba(0,0,0,.75)", color: "#fff", borderRadius: "6px", fontWeight: 600 } });
  host.append(distLabel);

  // ---- sezione
  let clipPlane = null;
  const axisSel = el("select", { id: "sec-axis-" + ctx.tab.name, title: tr("v_model3d.asse_sezione") }, el("option", { value: "" }, tr("v_model3d.sezione_no")), el("option", { value: "x" }, tr("v_model3d.sezione_x")), el("option", { value: "y" }, tr("v_model3d.sezione_y_alto")), el("option", { value: "z" }, tr("v_model3d.sezione_z")));
  const slider = el("input", { type: "range", min: "0", max: "1000", value: "500", id: "sec-pos-" + ctx.tab.name, title: tr("v_model3d.posizione_sezione") });
  const flipBtn = button("", "flipH", () => { flip = -flip; updateClip(); }, { iconOnly: true, title: tr("v_model3d.inverti_lato_sezione") });
  let flip = 1;
  function updateClip() {
    const a = axisSel.value;
    if (a === "bcf") return; // sezione (anche a scatola) di un punto di vista BCF: resta finche' non si sceglie un asse

    if (!a || !sectionRange) { clipPlane = null; renderer.clippingPlanes = []; return; }
    const t = slider.value / 1000;
    const pos = sectionRange[0][a] + (sectionRange[1][a] - sectionRange[0][a]) * t;
    const n = new THREE.Vector3(a === "x" ? -1 : 0, a === "y" ? -1 : 0, a === "z" ? -1 : 0).multiplyScalar(flip);
    clipPlane = new THREE.Plane(n, -n.dot(new THREE.Vector3(a === "x" ? pos : 0, a === "y" ? pos : 0, a === "z" ? pos : 0)));
    renderer.clippingPlanes = [clipPlane];
  }
  axisSel.addEventListener("change", updateClip);
  slider.addEventListener("input", updateClip);
  // piani di sezione impostati da fuori (punti di vista BCF): uno o piu' piani, visibile cio' che sta dentro tutti
  const clippedOut = p => renderer.clippingPlanes.some(pl => pl.distanceToPoint(p) < 0);
  function setClip(planes) {
    renderer.clippingPlanes = planes;
    clipPlane = planes[0] || null;
    let o = axisSel.querySelector('option[value="bcf"]');
    if (planes.length) { if (!o) axisSel.append(o = el("option", { value: "bcf" }, tr("v_model3d.sezione_punto_vista"))); axisSel.value = "bcf"; }
    else { o?.remove(); axisSel.value = ""; }
  }

  // ---- filo di ferro, viste, esportazione
  let wire = false;
  const wireBtn = button(tr("v_model3d.filo_ferro"), "wire", () => {
    wire = !wire;
    wireBtn.classList.toggle("on", wire);
    model.traverse(m => { if (m.isMesh) (Array.isArray(m.material) ? m.material : [m.material]).forEach(mt => (mt.wireframe = wire)); });
  });
  const mBtn = button(tr("v_model3d.misura"), "ruler", () => { measure = !measure; mBtn.classList.toggle("on", measure); mpts = []; mGroup.clear(); distLabel.hidden = true; snapMark.visible = false; });
  const views = el("select", { id: "view-" + ctx.tab.name, title: tr("v_model3d.vista"), onchange: e => { const v = { iso: [1, 0.8, 1], top: [0, 1, 0.0001], front: [0, 0, 1], right: [1, 0, 0], back: [0, 0, -1], left: [-1, 0, 0] }[e.target.value]; if (v) fit(new THREE.Vector3(...v)); e.target.value = ""; } },
    el("option", { value: "" }, tr("v_model3d.vista_2")), el("option", { value: "iso" }, tr("v_model3d.isometrica")), el("option", { value: "top" }, tr("v_model3d.dall_alto")), el("option", { value: "front" }, tr("v_model3d.frontale")),
    el("option", { value: "right" }, tr("v_model3d.destra")), el("option", { value: "left" }, tr("v_model3d.sinistra")), el("option", { value: "back" }, tr("v_model3d.posteriore")));
  // viste salvate nel file (scene di SketchUp)
  const savedViews = parts.length === 1 ? first.views || [] : [];
  if (savedViews.length) {
    views.append(el("optgroup", { label: tr("skp.scene_modello") }, ...savedViews.map((v, i) => el("option", { value: "s" + i }, v.name))));
    views.addEventListener("change", e => { const v = savedViews[+e.target.value.slice(1)]; if (e.target.value[0] === "s" && v) { v.apply({ camera, controls, model }); visibilityChanged(); } e.target.value = ""; }, true);
  }
  const exp = el("select", { id: "exp-" + ctx.tab.name, title: tr("v_model3d.esporta"), onchange: e => { const v = e.target.value; e.target.value = ""; if (v) doExport(v); } },
    el("option", { value: "" }, tr("v_model3d.esporta_2")), el("option", { value: "glb" }, tr("v_model3d.glb_gltf_binario")), el("option", { value: "stl" }, "STL"), el("option", { value: "obj" }, "OBJ"), el("option", { value: "png" }, tr("v_model3d.immagine_png")));
  // ---- modalita' del tasto sinistro: Ruota / Sposta / Seleziona (Maiusc tenuto premuto: Ruota e Sposta si scambiano,
  // in Seleziona si ruota; Ctrl non cambia la navigazione ma aggiunge o toglie elementi dalla selezione)
  let navMode = "rotate";
  const rotBtn = el("button", { type: "button", title: tr("v_model3d.tasto_sinistro_ruota_modello") }, tr("v_model3d.ruota"));
  const panBtn = el("button", { type: "button", title: tr("v_model3d.tasto_sinistro_sposta_modello") }, tr("v_model3d.sposta"));
  const selBtn = el("button", { type: "button", title: tr("v_model3d.tasto_sinistro_seleziona_clic_elemento") }, tr("v_model3d.seleziona"));
  const seg = el("span", { class: "seg", title: tr("v_model3d.tieni_premuto_maiusc_passare_temporaneamente") }, rotBtn, panBtn, selBtn);
  let shiftDown = false;
  function effectiveNav() { return shiftDown ? (navMode === "rotate" ? "pan" : "rotate") : navMode; }
  const applyNav = () => {
    const eff = effectiveNav();
    rotBtn.classList.toggle("on", eff === "rotate");
    panBtn.classList.toggle("on", eff === "pan");
    selBtn.classList.toggle("on", eff === "select");
    // OrbitControls con Maiusc premuto scambia da se' Ruota e Sposta: il pulsante si imposta perche' il risultato sia quello mostrato
    controls.mouseButtons.LEFT = navMode === "rotate" ? THREE.MOUSE.ROTATE : navMode === "pan" || shiftDown ? THREE.MOUSE.PAN : -1;
    renderer.domElement.style.cursor = eff === "select" ? "crosshair" : eff === "pan" ? "move" : "grab";
  };
  const setNav = m => { navMode = m; applyNav(); };
  rotBtn.addEventListener("click", () => setNav("rotate"));
  panBtn.addEventListener("click", () => setNav("pan"));
  selBtn.addEventListener("click", () => setNav("select"));
  setNav("rotate");
  // OrbitControls inverte la modalita' con Ctrl, Meta o Maiusc: lasciamo solo Maiusc
  host.addEventListener("pointerdown", e => {
    if (e.ctrlKey) Object.defineProperty(e, "ctrlKey", { value: false });
    if (e.metaKey) Object.defineProperty(e, "metaKey", { value: false });
  }, true);
  const onKey = e => {
    if (e.key === "Shift" && shiftDown !== (e.type === "keydown")) { shiftDown = e.type === "keydown"; applyNav(); }
    if (e.type === "keydown" && e.key === "Escape" && !ctx.tab.view.hidden && selection.length) select([]);
  };
  const onBlur = () => { shiftDown = false; applyNav(); };
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);
  window.addEventListener("blur", onBlur);

  // ---- modello federato: aggiunta di altri file nella stessa scena (stesse coordinate per i file IFC)
  async function addModels(ps) {
    for (const p of ps || []) {
      const name = p.split(/[\\/]/).pop();
      toast(tr("v_model3d.caricamento") + name + "...");
      try {
        const part = await loadAny({ path: p, name, ext: name.split(".").pop().toLowerCase() }, { set() {} }, info);
        model.add(part.root);
        model.updateMatrixWorld(true);
        parts.push({ name, loaded: part });
        sharedBr?.reset();
        navUi?.modelsChanged();
        addToTree([{ name, obj: part.root, children: part.tree }]);
        cloudUi();
        fit();
        ctx.status(tr("v_model3d.modello_federato_aggiunto_0", name));
      } catch (e) { toast(`${name}: ${e.message}`, true, 6000); }
    }
  }
  const addBtn = button(tr("v_model3d.aggiungi_modello"), "plus", async () => addModels(await pickFiles()), { title: tr("v_model3d.carica_altro_modello_ifc_step") });

  // modifica con il modellatore 3D (ui/js/modeler): B-rep esatto per STEP/IGES/BREP, Inventor, SolidWorks/Parasolid e i solidi
  // ACIS dei DWG; per le mesh e gli altri formati i triangoli della scena (Z in alto, millimetri)
  const editBtn = WEB ? null : button(tr("v_model3d.modifica_modello"), '<svg viewBox="0 0 24 24"><path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M8 16l1-3 6-6 2 2-6 6z"/></svg>', async () => {
    try {
      const base = ctx.name.replace(/\.[^.]+$/, "");
      let importFrom;
      if (OCCT[ctx.ext] || INVENTOR[ctx.ext] || ctx.solidSource) importFrom = { path: ctx.solidSource || ctx.path };
      else {
        const { meshParts } = await import("../modeler/mmesh.js");
        const steps = [], meshPartsAll = [];
        for (const pt of parts) {
          const r = pt.loaded.root, solids = info.cad3dSolids || {};
          r.updateMatrixWorld(true);
          const inv = new THREE.Matrix4().copy(r.matrixWorld).invert();
          // solidi ACIS dei DWG: STEP esatto con la posizione dell'entita'
          r.traverse(o => {
            const k = o.userData?.cad3dAcis;
            if (k === undefined || !solids[k]?.step) return;
            const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld).elements;
            steps.push({ step: solids[k].step, m: [m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14]] });
          });
          const inAcis = o => { for (let x = o; x; x = x.parent) if (x.userData?.cad3dAcis !== undefined && solids[x.userData.cad3dAcis]?.step) return true; return false; };
          meshPartsAll.push(...meshParts(r, pt.name ? pt.name.split(".").pop().toLowerCase() : ctx.ext, { skip: inAcis }));
        }
        importFrom = { path: ctx.path, steps: steps.length ? steps : null, meshParts: meshPartsAll.length ? meshPartsAll : null };
        if (!importFrom.steps && !importFrom.meshParts) throw new Error(tr("v_model3d.nessun_oggetto_visibile_salvare"));
      }
      ctx.openFile(ctx.path, "modeler", { displayName: base + ".mbmod", importFrom, untitled: true, fresh: true });
    } catch (e) { toast(e.message, true, 6000); }
  }, { title: tr("v_model3d.modifica_modello_titolo"), comp: "mech" });

  // controlli delle nuvole di punti (colori, dimensione, dettaglio) quando nella scena ce n'e' almeno una
  const cloudBox = el("span", { style: { display: "contents" } });
  async function cloudUi() {
    if (!info.clouds || cloudBox.childNodes.length) return;
    const { cloudControls } = await import("../pointcloud.js");
    cloudBox.append(el("span", { class: "sep" }), cloudControls(info, () => {}));
  }
  cloudUi();
  ctx.tb.append(seg, el("span", { class: "sep" }), addBtn, editBtn, button(tr("v_model3d.adatta"), "fit", () => fit()), views, el("span", { class: "sep" }), wireBtn, mBtn, axisSel, slider, flipBtn, cloudBox,
    el("span", { class: "sep" }), exp, el("span", { class: "grow" }), el("span", { class: "note" }, tr("v_model3d.maiusc_cambia_modalita_destro_sposta")));
  // app per telefono: realta' aumentata (WebXR su Android, Quick Look su iPhone) - ui/js/ar.js
  if (window.MBV_WEB) ctx.tb.prepend(button(tr("ar.vedi"), '<svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>', async () => {
    try { (await import("../ar.js")).openAR({ model, ext: ctx.ext, name: ctx.name }); } catch (e) { toast(tr("ar.errore", e.message), true); }
  }, { title: tr("ar.vedi_titolo") }));

  // ---- segnalazioni BCF (ui/js/bcfpanel.js + bcfview.js): pannello sopra la vista, punti di vista salvati e ripristinati
  const bcfHost = { THREE, ctx, info, model, scene, camera, controls, renderer, box: host, select, isolate, showAll, visibilityChanged, zoomTo, isVisibleChain, setClip,
    get selection() { return selection; }, render: () => renderer.render(scene, camera), partNames: () => parts.map(p => p.name), unitOf, bcf: () => bcfGet(), addModels };
  // ponte BCF unico (punti di vista, colori): lo usano le segnalazioni e le viste salvate
  let sharedBr = null;
  const getBridge = async () => (sharedBr ??= (await import("../bcfview.js")).bridge(bcfHost));
  let bcfUi = null;
  const bcfGet = async () => (bcfUi ??= (await import("../bcfpanel.js")).attach3d(bcfHost, v => { bcfBtn.classList.toggle("on", v); if (v) navUi?.close(); }, await getBridge()));
  const bcfBtn = button(tr("v_model3d.segnalazioni"), '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M3.5 14V2.5h8l-1.6 3 1.6 3h-8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    async () => (await bcfGet()).toggle(), { title: tr("v_model3d.segnalazioni_titolo"), comp: "bim" });
  exp.after(bcfBtn);

  // ---- funzioni di Navisworks Manage (ui/js/navmanage.js): Clash Detective, viste salvate, computo; dati nel file .mbvnav
  let navUi = null, navP = null;
  // promessa memorizzata: due clic ravvicinati non creano due pannelli
  const navGet = () => (navP ??= import("../navmanage.js").then(m => (navUi = m.attachNav(bcfHost, getBridge, tab => {
    for (const [k, b] of Object.entries(navBtns)) b.classList.toggle("on", k === tab);
    if (tab && bcfUi && !bcfUi.panel.el.hidden) bcfUi.toggle(false);
  }))));
  const navIcon = k => ({ clash: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.5" y="5" width="8" height="8" rx="1"/><circle cx="10.5" cy="6" r="4"/></svg>',
    views: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M1.5 4.5h3l1-1.5h5l1 1.5h3v8.5h-13z"/><circle cx="8" cy="8.5" r="2.5"/></svg>',
    qto: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="1.5" width="12" height="13" rx="1"/><path d="M4.5 4.5h7M4.5 7.5h2M8 7.5h3.5M4.5 10.5h2M8 10.5h3.5"/></svg>' })[k];
  const navBtns = {
    clash: button(tr("v_model3d.interferenze"), navIcon("clash"), async () => (await navGet()).toggle("clash"), { title: tr("v_model3d.interferenze_titolo"), comp: "bim" }),
    views: button(tr("v_model3d.viste"), navIcon("views"), async () => (await navGet()).toggle("views"), { title: tr("v_model3d.viste_titolo"), comp: "bim" }),
    qto: button(tr("v_model3d.computo"), navIcon("qto"), async () => (await navGet()).toggle("qto"), { title: tr("v_model3d.computo_titolo"), comp: "bim" }),
  };
  bcfBtn.after(navBtns.clash, navBtns.views, navBtns.qto);
  // ---- misure ed estrazioni (pannello comune a PDF, CAD e 3D: ui/js/measure/m3d.js; misure nel file .mbmis accanto)
  let meas = null, measP = null;
  const measGet = () => (measP ??= import("../measure/m3d.js").then(async m => (meas = await m.attach3d(bcfHost))));
  const measBtn = measureBtn(async () => { const m = await measGet(); m.toggle(); measBtn.classList.toggle("on", m.open); });
  navBtns.qto.after(measBtn);
  // ---- SAMB: calcolo delle tubazioni .cii (ui/js/samb/sambpanel.js)
  // Nascosto finche' i risultati non sono confrontati con CAESAR II (per le prove: localStorage mbv-samb = 1)
  let sambOn = false;
  try { sambOn = localStorage.getItem("mbv-samb") === "1"; } catch {}
  if (ctx.ext === "cii" && sambOn) {
    let samb = null;
    const sambBtn = button("SAMB", '<svg viewBox="0 0 24 24"><path d="M3 8h9a4 4 0 014 4v9M3 13h7a1 1 0 011 1v7M18 3l3 3-3 3M21 6h-6"/></svg>', async () => {
      samb ??= (await import("../samb/sambpanel.js")).attachSamb(bcfHost, v => sambBtn.classList.toggle("on", v));
      if (samb.visible) samb.close(); else { navUi?.close(); await samb.open(); }
    }, { title: tr("samb.apri") });
    measBtn.after(sambBtn);
  }
  if (!WEB && ctx.path) api("stat", { path: mbmisOf(ctx.path) }, { allowFail: true }).then(r => { if (r?.ok) measGet(); }).catch(() => {});
  // viste e test gia' salvati accanto al modello: si segnala sui pulsanti
  if (!WEB && ctx.path) api("stat", { path: ctx.path.replace(/\.[^.\\/]+$/, "") + ".mbvnav" }, { allowFail: true }).then(r => {
    if (!r?.ok) return;
    for (const b of [navBtns.clash, navBtns.views]) { b.style.boxShadow = "inset 0 -2px 0 var(--accent)"; b.title += " · " + tr("v_model3d.mbvnav_presente"); }
    navGet().then(ui => ui.offerModels()); // modelli federati salvati nel .mbvnav (come un NWF)
  }).catch(() => {});

  async function doExport(kind) {
    const base = dirName(ctx.path);
    if (kind === "png") {
      renderer.render(scene, camera);
      const blob = await new Promise(r => renderer.domElement.toBlob(r, "image/png"));
      return saveBlobAs(withExt(ctx.name, "png"), blob, base);
    }
    const visibleCopy = model.clone(true);
    visibleCopy.traverse(o => { if (!isVisibleChain(o)) o.visible = false; });
    if (kind === "stl") {
      const { STLExporter } = await import("three/addons/exporters/STLExporter.js");
      const data = new STLExporter().parse(visibleCopy, { binary: true });
      return saveBlobAs(withExt(ctx.name, "stl"), new Blob([data]), base);
    }
    if (kind === "obj") {
      const { OBJExporter } = await import("three/addons/exporters/OBJExporter.js");
      return saveBlobAs(withExt(ctx.name, "obj"), new Blob([new OBJExporter().parse(visibleCopy)]), base);
    }
    const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
    const glb = await new GLTFExporter().parseAsync(visibleCopy, { binary: true, onlyVisible: true });
    return saveBlobAs(withExt(ctx.name, "glb"), new Blob([glb]), base);
  }

  requestAnimationFrame(() => { resize(); fit(); });
  let tri = 0;
  model.traverse(m => { if (m.isMesh && m.geometry && !m.userData.merged) tri += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; });
  ctx.status((info.status ? info.status + (tri || !info.clouds ? " · " : "") : "") + (tri || !info.clouds ? tr("v_model3d.0_triangoli", Math.round(tri).toLocaleString(LOCALE)) : ""));
  if (info.inventor) import("../inventor3d.js").then(({ inventorWarnings }) => { const w = inventorWarnings(info.inventor); if (w.length) toast(w.join(" · "), true, 12000); });
  const disposeAll = () => { meas?.dispose(); bcfUi?.dispose(); navUi?.dispose(); running = false; window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKey); window.removeEventListener("blur", onBlur); (info.clouds || []).forEach(c => c.dispose()); renderer.dispose(); (info.modelIDs || []).forEach(m => info.ifc?.CloseModel?.(m)); };
  // nuvola di punti aperta come documento: Salva con nome nei formati delle nuvole (tutti i punti, non solo quelli mostrati)
  const firstCloud = first.cloud;
  if (firstCloud && !WEB) {
    const fmts = ["las", "laz", "e57", "ply", "pts", "xyz", "txt"];
    return {
      onShow() { resize(); },
      saveInPlace: false,
      saveFormats: fmts,
      saveLabels: Object.fromEntries(fmts.map(f => [f, tr("v_model3d.pc_" + f)])),
      saveNote: tr("v_model3d.pc_nota"),
      saveAsName: () => withExt(ctx.name, ctx.ext === "las" ? "laz" : "las"),
      async save(target) {
        const ext = target.split(".").pop().toLowerCase();
        if (!fmts.includes(ext)) throw new Error(tr("v_model3d.pc_formati", fmts.join(", ").toUpperCase()));
        let clip = null;
        if (clipPlane && await confirmBox(tr("v_model3d.sezione_attiva"), tr("v_model3d.pc_solo_sezione"), tr("v_model3d.solo_parte_visibile"))) clip = [firstCloud.planeToFile(clipPlane)];
        const { job } = await api("pc_export", { path: ctx.path }, { json: { out: target, clip } });
        const r = await waitJob(job, (p, m) => ctx.status(tr("v_model3d.pc_salvataggio", Math.round(p * 100), m || "")));
        ctx.status(tr("v_model3d.pc_salvati", fmtNum(r.n), target));
        return { switchTo: false };
      },
      dispose: disposeAll,
    };
  }

  return {
    onShow() { resize(); },
    _bcf: { get: bcfGet, async load(store, path) { (await bcfGet()).load(store, path); } }, // usato da ui/js/viewers/bcf.js
    _meas: { get: measGet }, // misure (collaudo dalla console: (await MB.active.api._meas.get()).M)
    _nav: { get: navGet }, // funzioni di Navisworks Manage (collaudo dalla console: (await api._nav.get()).nav)
    // ricerca nel progetto (ui/js/search.js): seleziona e inquadra l'elemento IFC trovato
    selectExpressId(id) {
      let o = null;
      model.traverse(m => { if (!o && m.userData.expressID === id) o = m; });
      if (!o) return false;
      o = unitOf(o);
      select([o]);
      zoomTo(o);
      return true;
    },
    saveInPlace: false,
    // formati tecnici (ui/js/export3d.js) + formati mesh di three.js
    saveFormats: ["stp", "step", "ifc", "glb", "gltf", "stl", "obj", "3mf", "dxf", ...(WEB ? [] : ["dwg"]), "ply", "wrl", "usdz"],
    saveLabels: { stp: tr("v_model3d.step_cad_solidworks_inventor_creo"), step: tr("v_model3d.step_cad"), ifc: tr("v_model3d.ifc_4_bim_revit_archicad"), glb: tr("v_model3d.gltf_binario_web_realta_aumentata"),
      gltf: tr("v_model3d.gltf_testo"), stl: tr("v_model3d.stl_stampa_3d"), obj: tr("v_model3d.obj_mesh_universale"), "3mf": tr("v_model3d.3mf_stampa_3d_colori"), dxf: tr("v_model3d.dxf_3d_facce_layer_autocad"), dwg: tr("v_model3d.dwg_3d_facce_layer_autocad"), ply: tr("v_model3d.ply_nuvola_mesh"),
      wrl: "VRML", usdz: tr("v_model3d.usdz_apple_realta_aumentata") },
    saveNote: tr("v_model3d.step_ifc_contengono_superfici_facce"),
    saveAsName: () => withExt(ctx.name, "glb"),
    async save(target) {
      const ext = target.split(".").pop().toLowerCase();
      if (!this.saveFormats.includes(ext)) throw new Error(tr("v_model3d.formati_modello_3d") + this.saveFormats.join(", ").toUpperCase());
      const src = (ctx.ext || "").toLowerCase();
      const hasHidden = () => { // elementi nascosti dall'utente (le copie di selezione dei modelli uniti sono invisibili di proposito)
        let h = false;
        model.traverse(o => { if (!h && o.isMesh && !o.userData.proxy) for (let x = o; x && x !== model; x = x.parent) if (!x.visible) { h = true; break; } });
        return h;
      };
      // IFC -> STEP nell'app per PC: il motore rilegge l'IFC con IfcOpenShell e scrive solidi esatti (mbvisual/ifcstep.py),
      // con struttura, nomi, GlobalId e colori; qui solo se non ci sono elementi nascosti (altrimenti si esporta il visibile)
      if (!WEB && src === "ifc" && (ext === "stp" || ext === "step") && !hasHidden()) {
        const r = await api("ifc_step", { path: ctx.path }, { json: { out: target }, allowFail: true });
        if (r.ok && r.job) {
          const rep = await waitJob(r.job, (p, m) => ctx.status(m || tr("v_model3d.ifc_step_corso", Math.round(p * 100))));
          ctx.status(tr("v_model3d.ifc_step_fatto", rep.convertiti, rep.attesi));
          if (rep.approssimati?.length) toast(tr("v_model3d.ifc_step_approssimati", rep.approssimati.length, rep.approssimati.slice(0, 3).map(f => f.n || f.c).join(", ")), false, 8000);
          if (rep.falliti?.length) toast(tr("v_model3d.ifc_step_non_convertiti", rep.falliti.length, rep.falliti.slice(0, 3).map(f => f.n || f.c).join(", ")), true, 8000);
          return { switchTo: false };
        }
      }
      // DXF/DWG da un modello CAD o IFC nell'app per PC: veri solidi di AutoCAD (3DSOLID) scritti dal motore leggendo il file
      // d'origine (mbvisual/acis_write.py), non i triangoli della vista; se non riesce si ripiega sulle facce
      if (!WEB && (ext === "dxf" || ext === "dwg") && SOLID_SRC.has(src) && ctx.path && !hasHidden()) {
        if (ext === "dwg" && !(await api("dxf_dwg", { check: 1 })).oda) throw new Error(tr("v_model3d.dwg_serve_oda"));
        try {
          const r = await api("modeler", { op: "solid_dxf" }, { json: { path: ctx.path, out: target }, allowFail: true });
          if (r.ok && r.job) {
            const rep = await waitJob(r.job, (p, m) => ctx.status(m || tr("v_model3d.solidi_corso", Math.round(p * 100))));
            ctx.status(tr("v_model3d.solidi_fatto", rep.esatti || 0, rep.a_facce || 0));
            return { switchTo: false };
          }
        } catch (e) {
          console.error(e);
          toast(tr("v_model3d.solidi_ripiego", e.message), true, 8000);
        }
      }
      const { saveChunks } = await import("../bigout.js");
      // DWG = lo stesso DXF 3D convertito da ODA File Converter (formato chiuso di Autodesk: MB Desk non lo scrive da solo)
      if (ext === "dwg") {
        const chk = await api("dxf_dwg", { check: 1 });
        if (!chk.oda) throw new Error(tr("v_model3d.dwg_serve_oda"));
        const tmp = target.replace(/\.dwg$/i, "") + ".mbv-dwg.dxf";
        await this.save(tmp);
        const r = await api("dxf_dwg", {}, { json: { src: tmp, out: target } });
        await waitJob(r.job, (p, m) => ctx.status(m || tr("v_model3d.dwg_conversione")));
        return { switchTo: false };
      }
      if (["stp", "step", "ifc", "3mf", "dxf", "wrl", "obj"].includes(ext)) {
        // unita' della scena secondo il formato d'origine: IFC, Navisworks e glTF in metri, CAD e mesh in millimetri
        const mpu = ["ifc", "nwd", "nwc", "nwf", "glb", "gltf", "usdz", "vrm", "skp"].includes(src) ? 1 : 0.001;
        const X = await import("../export3d.js");
        const els = X.collectElements(model, mpu);
        if (!els.length) throw new Error(tr("v_model3d.nessun_oggetto_visibile_salvare"));
        // scrittura a pezzi (ui/js/bigout.js): nessun limite di dimensione delle stringhe
        await saveChunks(target, X.exportChunks(ext, els, ctx.name.replace(/\.[^.]+$/, ""), 1 / mpu),
          n => ctx.status(tr("v_model3d.salvataggio_mb", fmtNum(Math.round(n / 1048576)))));
        return { switchTo: false };
      }
      // si esporta solo cio' che e' visibile (niente elementi nascosti, niente copie di servizio dei modelli uniti)
      const copy = model.clone(true);
      const drop = [];
      copy.traverse(o => { if (!o.visible) drop.push(o); });
      drop.forEach(o => o.parent?.remove(o));
      let data;
      if (ext === "stl") { const { STLExporter } = await import("three/addons/exporters/STLExporter.js"); data = new STLExporter().parse(copy, { binary: true }); }
      else if (ext === "ply") { const { PLYExporter } = await import("three/addons/exporters/PLYExporter.js"); data = await new Promise(r => new PLYExporter().parse(copy, r, { binary: true })); }
      else if (ext === "usdz") { const { USDZExporter } = await import("three/addons/exporters/USDZExporter.js"); data = await new USDZExporter().parseAsync(copy); }
      else {
        // glTF: sempre il binario di three.js (il testo con i dati in base64 dentro il JSON non ha limiti pratici);
        // .gltf = JSON + file .bin accanto
        const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
        data = await new GLTFExporter().parseAsync(copy, { binary: true, onlyVisible: true, embedImages: true });
        if (ext === "gltf") {
          const { json, bin } = glbSplit(data);
          const binName = target.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "") + ".bin";
          if (bin) {
            json.buffers = [{ ...(json.buffers?.[0] || {}), byteLength: bin.byteLength, uri: encodeURI(binName) }];
            await saveChunks(target.replace(/\.[^.]+$/, "") + ".bin", [bin]);
          }
          await saveChunks(target, [JSON.stringify(json)]);
          return { switchTo: false };
        }
      }
      await saveChunks(target, [data]);
      return { switchTo: false };
    },
    dispose: disposeAll,
  };
}

const fmt = v => Number(v).toLocaleString(LOCALE, { maximumFractionDigits: 3 });

// GLB -> { json, bin }: intestazione di 12 byte, poi blocchi [lunghezza, tipo] (JSON = 0x4E4F534A, BIN = 0x004E4942)
function glbSplit(buf) {
  const dv = new DataView(buf);
  let o = 12, json = null, bin = null;
  while (o + 8 <= dv.byteLength) {
    const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
    if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, o + 8, len)));
    else if (type === 0x004E4942) bin = new Uint8Array(buf, o + 8, len);
    o += 8 + len;
  }
  return { json, bin };
}
