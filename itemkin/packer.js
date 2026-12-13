// Itemkin free atlas packer: PNG icons in, atlas.png + atlas.json + one Godot 4 AtlasTexture (.tres) per icon out.
// Runs only in the browser: files are never uploaded. Same layout and file formats as Itemkin's paid sets
// (web/src/lib/atlas.ts): row-major cells, 2 px transparent gutter, ids from file names.
"use strict";

const GUTTER = 2;
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
const $ = (s) => document.querySelector(s);
let items = []; // {id, name, img}

function itemId(text) {
  let id = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48).replace(/_+$/, "");
  if (!/^[a-z]/.test(id)) id = `item_${id}`.slice(0, 48).replace(/_+$/, "");
  return RESERVED.test(id) ? `${id}_item` : id;
}

function resDir(dir) {
  const d = dir.trim().replace(/\\/g, "/").replace(/^res:\/\//, "").replace(/^\/+|\/+$/g, "");
  if (d.split("/").some((p) => p === ".." || /[^A-Za-z0-9_\-. ]/.test(p))) throw new Error("Use letters, digits, _ - . and / in the folder.");
  return `res://${d ? `${d}/` : ""}`;
}

function layout(n, cell) {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const step = cell + GUTTER * 2;
  return { cols, width: cols * step, height: Math.ceil(n / cols) * step, step };
}

function tres(r, dir) {
  return [
    '[gd_resource type="AtlasTexture" load_steps=2 format=3]', "",
    `[ext_resource type="Texture2D" path="${dir}atlas.png" id="1_atlas"]`, "",
    "[resource]",
    `resource_name = "${r.name.replace(/["\\]/g, "")}"`,
    'atlas = ExtResource("1_atlas")',
    `region = Rect2(${r.x}, ${r.y}, ${r.w}, ${r.h})`,
    "filter_clip = true", "",
  ].join("\n");
}

function draw() {
  const cell = Number($("#cell").value);
  const pixel = $("#pixel").checked;
  const { cols, width, height, step } = layout(items.length, cell);
  const c = $("#atlas");
  c.width = width; c.height = height;
  const g = c.getContext("2d");
  g.clearRect(0, 0, width, height);
  g.imageSmoothingEnabled = !pixel;
  g.imageSmoothingQuality = "high";
  const regions = items.map((it, i) => {
    const x = (i % cols) * step + GUTTER, y = Math.floor(i / cols) * step + GUTTER;
    const s = Math.min(cell / it.img.width, cell / it.img.height);
    const w = Math.max(1, Math.round(it.img.width * s)), h = Math.max(1, Math.round(it.img.height * s));
    g.drawImage(it.img, x + Math.floor((cell - w) / 2), y + Math.floor((cell - h) / 2), w, h);
    return { id: it.id, name: it.name, x, y, w: cell, h: cell };
  });
  c.classList.toggle("px", pixel);
  return { regions, width, height, cell };
}

function render() {
  const seen = new Map();
  items.forEach((it) => seen.set(it.id, (seen.get(it.id) || 0) + 1));
  const dups = [...seen].filter(([, n]) => n > 1).map(([id]) => id);
  $("#list").innerHTML = items.map((it) =>
    `<li${dups.includes(it.id) ? ' class="bad"' : ""}><code>${it.id}</code> <span class="muted">${it.name}</span></li>`).join("");
  $("#msg").textContent = !items.length ? "" : dups.length
    ? `Two files give the same id (${dups.join(", ")}): rename one.` : `${items.length} icons.`;
  $("#out").hidden = !items.length;
  $("#download").disabled = !items.length || dups.length > 0;
  if (items.length) draw();
}

async function addFiles(files) {
  for (const f of files) {
    if (f.type !== "image/png" && !f.name.toLowerCase().endsWith(".png")) continue;
    const img = await createImageBitmap(f);
    const name = f.name.replace(/\.png$/i, "");
    items.push({ id: itemId(name), name, img });
  }
  items.sort((a, b) => a.id.localeCompare(b.id));
  render();
}

// --- minimal zip writer (stored entries; PNGs are already compressed) ---
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b) { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(files) { // [{name, data: Uint8Array}]
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [14, crc, 4], [18, n, 4], [22, n, 4], [26, name.length, 2]]
      .forEach(([o, v, s]) => (s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true)));
    const c = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [16, crc, 4], [20, n, 4], [24, n, 4],
      [28, name.length, 2], [42, off, 4]].forEach(([o, v, s]) => (s === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true)));
    parts.push(new Uint8Array(h.buffer), name, f.data);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + n;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, size, 4], [16, off, 4]]
    .forEach(([o, v, s]) => (s === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true)));
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/zip" });
}

async function download() {
  let dir;
  try { dir = resDir($("#dir").value); } catch (err) { $("#msg").textContent = err.message; return; }
  const { regions, width, height, cell } = draw();
  const png = new Uint8Array(await (await new Promise((r) => $("#atlas").toBlob(r, "image/png"))).arrayBuffer());
  const enc = new TextEncoder();
  const json = { atlas: "atlas.png", width, height, cell, gutter: GUTTER, items: regions };
  const readme = `${regions.length} icons, ${cell} px cells, made with the free Itemkin atlas packer.

Godot 4
  1. Copy atlas.png and the .tres files into ${dir} in your project.
  2. Use an icon as a texture: preload("${dir}<id>.tres"), or drag the .tres into a TextureRect or Sprite2D.
  3. Keep mipmaps off for atlas.png (the 2D default). Pixel art: set the texture filter to Nearest.

Other engines
  atlas.json lists every icon's id, name and region (x, y, w, h in px) inside atlas.png.
`;
  const files = [
    { name: "atlas.png", data: png },
    { name: "atlas.json", data: enc.encode(JSON.stringify(json, null, 2)) },
    ...regions.map((r) => ({ name: `${r.id}.tres`, data: enc.encode(tres(r, dir)) })),
    { name: "README.txt", data: enc.encode(readme) },
  ];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(zip(files));
  a.download = "atlas.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$("#files").addEventListener("change", (e) => addFiles(e.target.files));
const drop = $("#drop");
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); });
$("#cell").addEventListener("change", render);
$("#pixel").addEventListener("change", render);
$("#clear").addEventListener("click", () => { items = []; $("#files").value = ""; render(); });
$("#download").addEventListener("click", download);
