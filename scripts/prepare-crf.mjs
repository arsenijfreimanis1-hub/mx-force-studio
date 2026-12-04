/**
 * Bake the Sketchfab CRF 450 into one named mesh per studio part.
 *
 *   node scripts/prepare-crf.mjs            # print shells
 *   node scripts/prepare-crf.mjs --write    # write public/models/honda-crf-450.glb
 *
 * Source defaults to the desktop download. Fenders and plates are skinned;
 * everything else is rigid and parented to the armature. Both get baked into
 * bike space, then grounded on the frame.
 */

import fs from "node:fs";
import path from "node:path";

const SOURCE = process.argv.find((arg) => arg.endsWith(".glb") && !arg.startsWith("--")) ??
  "C:/Users/user/Desktop/free_honda_crf_450.glb";
const WRITE = process.argv.includes("--write");
const OUT = path.resolve("public/models/honda-crf-450.glb");

const buf = fs.readFileSync(SOURCE);
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
const bin = buf.subarray(20 + jsonLen + 8);
const nodes = json.nodes;

function parentOf(index) {
  for (let p = 0; p < nodes.length; p++) {
    if ((nodes[p].children || []).includes(index)) return p;
  }
  return -1;
}

function matMul(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}

function fromNode(node) {
  if (node.matrix) return Float64Array.from(node.matrix);
  const t = node.translation || [0, 0, 0];
  const r = node.rotation || [0, 0, 0, 1];
  const s = node.scale || [1, 1, 1];
  const [x, y, z, w] = r;
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;
  return Float64Array.from([
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ]);
}

const world = nodes.map(() => null);
function worldOf(index) {
  if (world[index]) return world[index];
  const parent = parentOf(index);
  const local = fromNode(nodes[index]);
  world[index] = parent < 0 ? local : matMul(worldOf(parent), local);
  return world[index];
}

function invert(m) {
  const a = m;
  const o = new Float64Array(16);
  const b00 = a[0] * a[5] - a[1] * a[4];
  const b01 = a[0] * a[6] - a[2] * a[4];
  const b02 = a[0] * a[7] - a[3] * a[4];
  const b03 = a[1] * a[6] - a[2] * a[5];
  const b04 = a[1] * a[7] - a[3] * a[5];
  const b05 = a[2] * a[7] - a[3] * a[6];
  const b06 = a[8] * a[13] - a[9] * a[12];
  const b07 = a[8] * a[14] - a[10] * a[12];
  const b08 = a[8] * a[15] - a[11] * a[12];
  const b09 = a[9] * a[14] - a[10] * a[13];
  const b10 = a[9] * a[15] - a[11] * a[13];
  const b11 = a[10] * a[15] - a[11] * a[14];
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-12) return Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  det = 1 / det;
  o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det;
  o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det;
  o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det;
  o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det;
  o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det;
  o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det;
  o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det;
  o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det;
  o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det;
  o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det;
  o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det;
  o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det;
  o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
  o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
  o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
  o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
  return o;
}

function mulPoint(m, x, y, z, w = 1) {
  const ox = m[0] * x + m[4] * y + m[8] * z + m[12] * w;
  const oy = m[1] * x + m[5] * y + m[9] * z + m[13] * w;
  const oz = m[2] * x + m[6] * y + m[10] * z + m[14] * w;
  const ow = m[3] * x + m[7] * y + m[11] * z + m[15] * w;
  return [ox / (ow || 1), oy / (ow || 1), oz / (ow || 1)];
}

function readAccessor(index) {
  const accessor = json.accessors[index];
  const view = json.bufferViews[accessor.bufferView];
  const start = (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[accessor.type];
  const size = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
  const stride = view.byteStride || size * components;
  const out = new Array(accessor.count);
  for (let i = 0; i < accessor.count; i++) {
    const offset = start + i * stride;
    const value = new Array(components);
    for (let c = 0; c < components; c++) {
      const p = offset + c * size;
      if (accessor.componentType === 5126) value[c] = bin.readFloatLE(p);
      else if (accessor.componentType === 5123) value[c] = bin.readUInt16LE(p);
      else if (accessor.componentType === 5121) value[c] = bin.readUInt8(p);
      else if (accessor.componentType === 5125) value[c] = bin.readUInt32LE(p);
      else if (accessor.componentType === 5122) value[c] = bin.readInt16LE(p);
    }
    out[i] = components === 1 ? value[0] : value;
  }
  return out;
}

function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], positions[i + k]);
      max[k] = Math.max(max[k], positions[i + k]);
    }
  }
  return {
    min,
    max,
    center: min.map((v, k) => (v + max[k]) / 2),
    size: min.map((v, k) => max[k] - v),
  };
}

function shellsOf(positions, indices) {
  const count = positions.length / 3;
  const weld = new Map();
  const rep = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(positions[i * 3] * 2000)},${Math.round(positions[i * 3 + 1] * 2000)},${Math.round(positions[i * 3 + 2] * 2000)}`;
    const seen = weld.get(key);
    if (seen === undefined) weld.set(key, i);
    rep[i] = seen === undefined ? i : seen;
  }
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;
  const find = (a) => {
    let n = a;
    while (parent[n] !== n) n = parent[n];
    while (parent[a] !== n) {
      const next = parent[a];
      parent[a] = n;
      a = next;
    }
    return n;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  const triCount = indices.length / 3;
  for (let t = 0; t < triCount; t++) {
    union(rep[indices[t * 3]], rep[indices[t * 3 + 1]]);
    union(rep[indices[t * 3 + 1]], rep[indices[t * 3 + 2]]);
  }
  const groups = new Map();
  for (let t = 0; t < triCount; t++) {
    const root = find(rep[indices[t * 3]]);
    const list = groups.get(root);
    if (list) list.push(t);
    else groups.set(root, [t]);
  }
  return [...groups.values()];
}

function takeTriangles(positions, normals, indices, tris) {
  const map = new Map();
  const outPos = [];
  const outNrm = [];
  const outIdx = [];
  const add = (v) => {
    let slot = map.get(v);
    if (slot === undefined) {
      slot = outPos.length / 3;
      map.set(v, slot);
      outPos.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
      outNrm.push(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
    }
    return slot;
  };
  for (const t of tris) {
    outIdx.push(add(indices[t * 3]), add(indices[t * 3 + 1]), add(indices[t * 3 + 2]));
  }
  return {
    positions: Float32Array.from(outPos),
    normals: Float32Array.from(outNrm),
    indices: Uint32Array.from(outIdx),
  };
}

function transformRigid(nodeIndex) {
  const node = nodes[nodeIndex];
  const prim = json.meshes[node.mesh].primitives[0];
  const pos = readAccessor(prim.attributes.POSITION);
  const nrm = prim.attributes.NORMAL != null ? readAccessor(prim.attributes.NORMAL) : null;
  const idx = readAccessor(prim.indices);
  const matrix = worldOf(nodeIndex);
  const positions = new Float32Array(pos.length * 3);
  const normals = new Float32Array(pos.length * 3);
  for (let i = 0; i < pos.length; i++) {
    const p = mulPoint(matrix, pos[i][0], pos[i][1], pos[i][2]);
    positions[i * 3] = p[0];
    positions[i * 3 + 1] = p[1];
    positions[i * 3 + 2] = p[2];
    if (nrm) {
      const n = mulPoint(matrix, nrm[i][0], nrm[i][1], nrm[i][2], 0);
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      normals[i * 3] = n[0] / len;
      normals[i * 3 + 1] = n[1] / len;
      normals[i * 3 + 2] = n[2] / len;
    }
  }
  return { positions, normals, indices: Uint32Array.from(idx) };
}

function transformSkinned(nodeIndex) {
  const prim = json.meshes[nodes[nodeIndex].mesh].primitives[0];
  const pos = readAccessor(prim.attributes.POSITION);
  const nrm = readAccessor(prim.attributes.NORMAL);
  const joints = readAccessor(prim.attributes.JOINTS_0);
  const weights = readAccessor(prim.attributes.WEIGHTS_0);
  const idx = readAccessor(prim.indices);
  const skin = json.skins[0];
  const ibms = readAccessor(skin.inverseBindMatrices);
  const meshWorld = worldOf(nodeIndex);
  const meshInv = invert(meshWorld);
  const jointWorld = skin.joints.map((joint) => worldOf(joint));
  const skinJoints = jointWorld.map((w, i) => matMul(matMul(meshInv, w), Float64Array.from(ibms[i])));
  const positions = new Float32Array(pos.length * 3);
  const normals = new Float32Array(pos.length * 3);
  for (let i = 0; i < pos.length; i++) {
    const acc = [0, 0, 0];
    const nacc = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = weights[i][k];
      if (!w) continue;
      const m = skinJoints[joints[i][k]];
      const p = mulPoint(m, pos[i][0], pos[i][1], pos[i][2]);
      const n = mulPoint(m, nrm[i][0], nrm[i][1], nrm[i][2], 0);
      acc[0] += w * p[0];
      acc[1] += w * p[1];
      acc[2] += w * p[2];
      nacc[0] += w * n[0];
      nacc[1] += w * n[1];
      nacc[2] += w * n[2];
    }
    const worldP = mulPoint(meshWorld, acc[0], acc[1], acc[2]);
    const worldN = mulPoint(meshWorld, nacc[0], nacc[1], nacc[2], 0);
    const len = Math.hypot(worldN[0], worldN[1], worldN[2]) || 1;
    positions[i * 3] = worldP[0];
    positions[i * 3 + 1] = worldP[1];
    positions[i * 3 + 2] = worldP[2];
    normals[i * 3] = worldN[0] / len;
    normals[i * 3 + 1] = worldN[1] / len;
    normals[i * 3 + 2] = worldN[2] / len;
  }
  return { positions, normals, indices: Uint32Array.from(idx) };
}

function pieceFrom(source, tris, positions, normals, indices) {
  const geo = takeTriangles(positions, normals, indices, tris);
  const box = boundsOf(geo.positions);
  return { source, ...geo, ...box, tris: tris.length };
}

const pieces = [];
for (let i = 0; i < nodes.length; i++) {
  if (nodes[i].mesh == null) continue;
  const name = nodes[i].name;
  const skinned = json.meshes[nodes[i].mesh].primitives[0].attributes.JOINTS_0 != null;
  const baked = skinned ? transformSkinned(i) : transformRigid(i);
  const groups = shellsOf(baked.positions, baked.indices);
  for (const tris of groups) {
    if (tris.length < 4) continue;
    pieces.push(pieceFrom(name, tris, baked.positions, baked.normals, baked.indices));
  }
}

const fmt = (v) => v.map((n) => n.toFixed(3)).join(",");

function mergedBounds(list) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let tris = 0;
  for (const piece of list) {
    tris += piece.tris;
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], piece.min[k]);
      max[k] = Math.max(max[k], piece.max[k]);
    }
  }
  return { tris, shells: list.length, min, max, center: min.map((v, k) => (v + max[k]) / 2), size: min.map((v, k) => max[k] - v) };
}

const bySource = new Map();
for (const piece of pieces) {
  const list = bySource.get(piece.source);
  if (list) list.push(piece);
  else bySource.set(piece.source, [piece]);
}

const INSPECT = new Set([
  "Circle.013_METAL_0",
  "FORK UPPERS.001_METAL_0",
  "FUEL CAP.003_SHROUDS_0",
  "FUEL CAP.006_BLACK PLASTICS_0",
  "FUEL CAP.007_BLACK PLASTICS_0",
  "FORK UPPERS_FORK_0",
  "FORK LOWERS_METAL_0",
  "NUMBER PLATES.001_BLACK PLASTICS_0",
  "Plane.002_METAL_0",
  "Plane.004_METAL_0",
  "Object_40",
  "Object_42",
]);

if (!WRITE) {
  for (const [name, list] of bySource) {
    if (!INSPECT.has(name)) continue;
    console.log("\n==", name, list.length);
    const big = [...list].sort((a, b) => b.tris - a.tris).slice(0, 8);
    for (const piece of big) {
      console.log(" ", String(piece.tris).padStart(5), "c", fmt(piece.center), "s", fmt(piece.size));
    }
  }
  const rows = [...bySource.entries()].map(([name, list]) => ({ name, ...mergedBounds(list) }));
  rows.sort((a, b) => a.center[2] - b.center[2]);
  for (const row of rows) {
    console.log(
      String(row.tris).padStart(6),
      String(row.shells).padStart(4),
      row.name.padEnd(36),
      "c",
      fmt(row.center),
      "s",
      fmt(row.size),
    );
  }
  console.log("nodes", rows.length, "shells", pieces.length);
  console.log("\n-- bar and peg shells --");
  for (const piece of pieces) {
    const bar = /HANDLE|BARPAD/.test(piece.source);
    const peg =
      piece.center[1] > 0.25 &&
      piece.center[1] < 0.75 &&
      Math.abs(piece.center[0]) > 0.07 &&
      piece.center[2] < 0.4 &&
      piece.center[2] > -0.5 &&
      piece.tris < 3000 &&
      piece.size[0] < 0.28;
    if (!bar && !peg) continue;
    console.log(String(piece.tris).padStart(5), piece.source.padEnd(34), "c", fmt(piece.center), "s", fmt(piece.size));
  }
  process.exit(0);
}

function shells(name) {
  return bySource.get(name) ?? [];
}

function mergeGeoms(list) {
  let verts = 0;
  let indexes = 0;
  for (const shell of list) {
    verts += shell.positions.length / 3;
    indexes += shell.indices.length;
  }
  const positions = new Float32Array(verts * 3);
  const normals = new Float32Array(verts * 3);
  const indices = new Uint32Array(indexes);
  let v = 0;
  let i = 0;
  for (const shell of list) {
    positions.set(shell.positions, v * 3);
    normals.set(shell.normals, v * 3);
    for (let k = 0; k < shell.indices.length; k++) indices[i + k] = shell.indices[k] + v;
    i += shell.indices.length;
    v += shell.positions.length / 3;
  }
  return { positions, normals, indices };
}

function clipTriangles(geom, keep) {
  const { positions, normals, indices } = geom;
  const tris = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t];
    const b = indices[t + 1];
    const c = indices[t + 2];
    const x = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3;
    const y = (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) / 3;
    const z = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3;
    if (keep(x, y, z)) tris.push(t / 3);
  }
  return takeTriangles(positions, normals, indices, tris);
}

const built = [];
const used = new Set();

function add(partId, finish, steer, list, variant = "full") {
  const shells = list.filter(Boolean);
  if (!shells.length) return;
  built.push({ partId, finish, steer, variant, ...mergeGeoms(shells) });
}

function take(name) {
  used.add(name);
  return shells(name);
}

function pair(name, id, finish, steer) {
  const list = take(name);
  add(`${id}_l`, finish, steer, list.filter((shell) => shell.center[0] < 0));
  add(`${id}_r`, finish, steer, list.filter((shell) => shell.center[0] >= 0));
}

const fenders = take("Object_40");
add("rear_fender", "nardo", false, fenders.filter((shell) => shell.center[2] < 0));
add("front_fender", "nardo", true, fenders.filter((shell) => shell.center[2] >= 0));

const plates = take("Object_42");
add("front_plate", "nardo", true, plates.filter((shell) => shell.center[2] > 0.2));
add("number_l", "nardo", false, plates.filter((shell) => shell.center[2] <= 0.2 && shell.center[0] < 0));
add("number_r", "nardo", false, plates.filter((shell) => shell.center[2] <= 0.2 && shell.center[0] >= 0));

const clampShells = take("FORK UPPERS.001_METAL_0");
add("lower_clamp", "frame", true, clampShells.filter((shell) => shell.center[1] < 1.15));
add("triple_clamp", "frame", true, [
  ...clampShells.filter((shell) => shell.center[1] >= 1.15),
  ...take("FORK UPPERS_FORK LOWERS_0"),
  ...take("Circle.012_METAL_0"),
]);

const tankBits = take("FUEL CAP.007_BLACK PLASTICS_0");
const capShells = take("Cylinder_BLACK PLASTICS_0");
const capOnly = mergeGeoms(capShells);
add("fuel_tank", "nardo", false, [
  ...take("FUEL CAP.006_BLACK PLASTICS_0"),
  ...tankBits.filter((shell) => shell.tris > 400),
]);
add("fuel_cap", "nardo", false, [...capShells, ...tankBits.filter((shell) => shell.tris <= 400)]);

pair("FUEL CAP.003_SHROUDS_0", "shroud", "nardo", false);
pair("NUMBER PLATES.001_BLACK PLASTICS_0", "side_panel", "black", false);
pair("RADIATOR_METAL_0", "radiator", "metal", false);
pair("FORK LOWERS.001_FORKGUARD_0", "fork_guard", "nardo", true);
pair("FORK UPPERS_FORK_0", "fork", "metal", true);
pair("FORK LOWERS_METAL_0", "fork_lower", "metal", true);
pair("FORK LOWERS_RIMS_0", "fork_lug", "metal", true);

const whole = [
  ["REAR TIRE_TIRE_0", "tyre_rear", "rubber", false],
  ["FRONT TIRE_TIRE_0", "tyre_front", "rubber", true],
  ["REAR RIM_RIMS_0", "wheel_rear", "chrome", false],
  ["REAR RIM.001_RIMS_0", "wheel_front", "chrome", true],
  ["REAR RIM_brakes_0", "disc_rear", "metal", false],
  ["REAR RIM.001_brakes_0", "disc_front", "metal", true],
  ["REAR RIM_FORK_0", "sprocket_rear", "chrome", false],
  ["FRONT SPROCKET_RIMS_0", "sprocket_front", "chrome", false],
  ["Circle.005_FORK_0", "chain", "chain", false],
  ["Circle.007_METAL_0", "wheel_rear", "chrome", false],
  ["Circle.010_METAL_0", "wheel_front", "chrome", true],
  ["Circle.011_METAL_0", "wheel_front", "chrome", true],
  ["SWINGARM_METAL_0", "swingarm", "metal", false],
  ["SWINGARM_BLACK PLASTICS_0", "chain_slider", "black", false],
  ["Circle.006_METAL_0", "swingarm", "metal", false],
  ["Circle.008_METAL_0", "swingarm", "metal", false],
  ["SWINGARM.001_METAL_0", "linkage", "metal", false],
  ["Circle.003_METAL_0", "linkage", "metal", false],
  ["Circle.004_METAL_0", "linkage", "metal", false],
  ["Circle.009_METAL_0", "linkage", "metal", false],
  ["Spiral_Honda Red_0", "shock_spring", "spring", false],
  ["Circle.014_RIMS_0", "rear_shock", "metal", false],
  ["Circle.014_EXHAUST FLAT_0", "rear_shock", "metal", false],
  ["Circle.002_RIMS_0", "rear_shock", "metal", false],
  ["Circle.002_EXHAUST FLAT_0", "rear_shock", "metal", false],
  ["FRAME_METAL_0", "frame_main", "frame", false],
  ["SUBFRAME_METAL_0", "subframe", "frame", false],
  ["FRAME.001_METAL_0", "steering_head", "frame", false],
  ["MOTOR MONTS_METAL_0", "motor_mounts", "frame", false],
  ["Circle.013_METAL_0", "frame_bolts", "metal", false],
  ["MOTOR_METAL_0", "engine", "metal", false],
  ["Plane.004_METAL_0", "engine_cover", "metal", false],
  ["Circle.001_METAL_0", "engine_cover", "metal", false],
  ["Circle_METAL_0", "engine_cover", "metal", false],
  ["Cylinder.003_METAL_0", "engine", "metal", false],
  ["EXHAUST_EXHAUST FLAT_0", "exhaust", "exhaust", false],
  ["EXHAUST_EXHAUST BLACK_0", "exhaust", "exhaust", false],
  ["BezierCurve_EXHAUST SHINE_0", "header", "exhaust", false],
  ["Plane.003_EXHAUST BLACK_0", "heat_shield", "exhaust", false],
  ["Plane.002_BLACK PLASTICS_0", "exhaust_mount", "black", false],
  ["FUEL CAP.005_SEAT_0", "seat", "seat", false],
  ["AIRBOX_BLACK PLASTICS_0", "airbox", "black", false],
  ["MUD GUARD_BLACK PLASTICS_0", "mud_flap", "black", false],
  ["BASH GAURD_BLACK PLASTICS_0", "bash_guard", "black", false],
  ["Cylinder.001_METAL_0", "caliper_front", "metal", true],
  ["Cylinder.002_METAL_0", "caliper_rear", "metal", false],
  ["Cylinder.002_BLACK PLASTICS_0", "caliper_rear", "black", false],
  ["BezierCurve.008_HOSE_0", "front_brake_line", "black", true],
  ["BezierCurve.007_HOSE_0", "front_brake_line", "black", true],
  ["BezierCurve.010_HOSE_0", "rear_brake_line", "black", false],
  ["BezierCurve.001_HOSE_0", "radiator_hose", "black", false],
  ["BezierCurve.004_HOSE_0", "radiator_hose", "black", false],
  ["BezierCurve.009_HOSE_0", "radiator_hose", "black", false],
  ["HANDLEBARS_HANDLEBAR_0", "handlebar", "black", true],
  ["HANDLEBARS.003_HANDLEBAR_0", "clutch_perch", "black", true],
  ["BARPAD_BARPAD_0", "bar_pad", "black", true],
  ["Plane.001_METAL_0", "footpegs", "metal", false],
  ["Plane_BLACK PLASTICS_0", "electronics", "black", false],
];

// Throttle cable, clutch hose, and the tank fuel line do not ship.
for (const name of [
  "BezierCurve.005_HOSE_0",
  "BezierCurve.006_HOSE_0",
  "BezierCurve.003_HOSE_0",
  "BezierCurve.002_HOSE_0",
]) {
  take(name);
}

const barHardware = take("HANDLEBARS.001_HANDLEBAR_0");
const leverShells = barHardware.filter((shell) => {
  const thin = Math.min(shell.size[0], shell.size[1], shell.size[2]);
  const long = Math.max(shell.size[0], shell.size[1], shell.size[2]);
  return thin < 0.025 && long > 0.1;
});
add("clutch_lever", "black", true, leverShells.filter((shell) => shell.center[0] < 0));
add("brake_lever", "black", true, leverShells.filter((shell) => shell.center[0] >= 0));
add(
  "handlebar",
  "black",
  true,
  barHardware.filter((shell) => !leverShells.includes(shell)),
);
pair("HANDLEBARS.002_HANDLEBAR_0", "grip", "black", true);

const brakeShells = take("Plane.002_METAL_0");
add(
  "rear_brake_pedal",
  "metal",
  false,
  brakeShells.filter((shell) => shell.size[2] > 0.15),
);
add(
  "exhaust_mount",
  "metal",
  false,
  brakeShells.filter((shell) => shell.size[2] <= 0.15),
);
add("shift_lever", "metal", false, take("Plane.005_METAL_0"));

for (const [name, partId, finish, steer] of whole) add(partId, finish, steer, take(name));

for (const name of bySource.keys()) {
  if (used.has(name)) continue;
  console.warn("unassigned", name);
  add(`extra_${name.replace(/[^a-z0-9]+/gi, "_").toLowerCase()}`, "metal", false, take(name));
}

const rear = built.find((part) => part.partId === "rear_fender");
const flap = built.find((part) => part.partId === "mud_flap");
if (!rear || !flap || capShells.length === 0) throw new Error("missing rear fender, mud flap, or fuel cap");

const rearBox = boundsOf(rear.positions);
const rearCutZ = rearBox.min[2] + 0.18;
const rearCut = clipTriangles(rear, (_x, _y, z) => z >= rearCutZ);
built.push({ partId: "rear_fender", finish: "nardo", steer: false, variant: "cut", ...rearCut });

const flapBox = boundsOf(flap.positions);
const flapCut = clipTriangles(flap, (_x, y) => y >= flapBox.center[1]);
built.push({ partId: "mud_flap", finish: "black", steer: false, variant: "cut", ...flapCut });

const capBox = boundsOf(capOnly.positions);
const sealY = capBox.min[1] + 0.004;
const sealR = Math.min(capBox.size[0], capBox.size[2]) * 0.42;
const segs = 28;
const sealPos = [capBox.center[0], sealY, capBox.center[2]];
const sealN = [0, 1, 0];
const sealPositions = [sealPos[0], sealPos[1], sealPos[2]];
const sealNormals = [...sealN];
for (let s = 0; s < segs; s++) {
  const a = (s / segs) * Math.PI * 2;
  sealPositions.push(sealPos[0] + Math.cos(a) * sealR, sealY, sealPos[2] + Math.sin(a) * sealR);
  sealNormals.push(0, 1, 0);
}
const sealIndices = [];
for (let s = 1; s <= segs; s++) sealIndices.push(0, s, s === segs ? 1 : s + 1);
built.push({
  partId: "fuel_seal",
  finish: "nardo",
  steer: false,
  variant: "seal",
  positions: Float32Array.from(sealPositions),
  normals: Float32Array.from(sealNormals),
  indices: Uint32Array.from(sealIndices),
});

const frame = built.find((part) => part.partId === "frame_main");
const frameBox = boundsOf(frame.positions);
let minY = Infinity;
for (let i = 1; i < frame.positions.length; i += 3) minY = Math.min(minY, frame.positions[i]);
let bikeMin = [Infinity, Infinity, Infinity];
let bikeMax = [-Infinity, -Infinity, -Infinity];
for (const part of built) {
  if (part.variant && part.variant !== "full") continue;
  const box = boundsOf(part.positions);
  for (let k = 0; k < 3; k++) {
    bikeMin[k] = Math.min(bikeMin[k], box.min[k]);
    bikeMax[k] = Math.max(bikeMax[k], box.max[k]);
  }
}
const shift = [-(bikeMin[0] + bikeMax[0]) / 2, -minY, -(bikeMin[2] + bikeMax[2]) / 2];
for (const part of built) {
  const p = part.positions;
  for (let i = 0; i < p.length; i += 3) {
    p[i] += shift[0];
    p[i + 1] += shift[1];
    p[i + 2] += shift[2];
  }
}

let tireMin = Infinity;
for (const part of built) {
  if (!part.partId.startsWith("tyre_")) continue;
  for (let i = 1; i < part.positions.length; i += 3) tireMin = Math.min(tireMin, part.positions[i]);
}
const wheelDrop = -tireMin;

function measureRails(parts) {
  const cloud = [];
  for (const part of parts) {
    if (part.partId !== "frame_main" && part.partId !== "subframe") continue;
    cloud.push(part.positions);
  }
  const slices = [];
  for (let z = -1.4; z <= 1.4; z += 0.05) {
    let low = Infinity;
    for (const positions of cloud) {
      for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i];
        const y = positions[i + 1];
        const zz = positions[i + 2];
        if (zz < z || zz >= z + 0.05 || Math.abs(x) < 0.05) continue;
        if (y < low) low = y;
      }
    }
    if (!Number.isFinite(low) || low > 0.12) continue;
    const xs = [];
    for (const positions of cloud) {
      for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i];
        const y = positions[i + 1];
        const zz = positions[i + 2];
        if (zz < z || zz >= z + 0.05 || Math.abs(x) < 0.05) continue;
        if (y > low + 0.012) continue;
        xs.push(Math.abs(x));
      }
    }
    if (xs.length < 4) continue;
    xs.sort((a, b) => a - b);
    slices.push({
      z: +(z + 0.025).toFixed(3),
      x: +xs[Math.floor(xs.length / 2)].toFixed(3),
      y: +low.toFixed(3),
      n: xs.length,
    });
  }
  return slices;
}

console.log("shift", shift.map((n) => n.toFixed(3)).join(","));
console.log("wheelDrop", wheelDrop.toFixed(3));
console.log("frame was", fmt(frameBox.center), "size", fmt(frameBox.size));
console.log("rails");
for (const slice of measureRails(built)) console.log(" ", JSON.stringify(slice));

const counts = new Map();
for (const part of built) {
  const key = `${part.partId}${part.variant === "full" ? "" : "#" + part.variant}`;
  counts.set(key, (counts.get(key) ?? 0) + part.indices.length / 3);
}
console.log("parts", [...counts.entries()].map(([id, tris]) => `${id}:${tris}`).join(" "));

function boxUv(positions, normals) {
  const uv = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    const ax = Math.abs(normals[i] || 0);
    const ay = Math.abs(normals[i + 1] || 0);
    const az = Math.abs(normals[i + 2] || 0);
    let u;
    let v;
    if (ax >= ay && ax >= az) {
      u = z;
      v = y;
    } else if (ay >= ax && ay >= az) {
      u = x;
      v = z;
    } else {
      u = x;
      v = y;
    }
    uv[(i / 3) * 2] = u * 7;
    uv[(i / 3) * 2 + 1] = v * 7;
  }
  return uv;
}

const FINISH = {
  nardo: { color: [0.155, 0.16, 0.15], metal: 0.06, rough: 0.22 },
  frame: { color: [0.27, 0.265, 0.26], metal: 0.82, rough: 0.38 },
  metal: { color: [0.22, 0.22, 0.22], metal: 0.72, rough: 0.42 },
  chrome: { color: [0.55, 0.56, 0.58], metal: 1, rough: 0.16 },
  rubber: { color: [0.01, 0.01, 0.01], metal: 0, rough: 0.96 },
  seat: { color: [0.012, 0.012, 0.012], metal: 0, rough: 0.9 },
  black: { color: [0.02, 0.02, 0.02], metal: 0.04, rough: 0.45 },
  exhaust: { color: [0.16, 0.09, 0.04], metal: 0.75, rough: 0.32 },
  spring: { color: [0.25, 0.03, 0.02], metal: 0.55, rough: 0.4 },
  chain: { color: [0.04, 0.04, 0.045], metal: 0.8, rough: 0.38 },
};

const finishes = [...new Set(built.map((part) => part.finish))];
const binParts = [];
const bufferViews = [];
const accessors = [];
let byteOffset = 0;

function pushBuffer(array, target) {
  const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  const pad = (4 - (byteOffset % 4)) % 4;
  if (pad) {
    binParts.push(Buffer.alloc(pad));
    byteOffset += pad;
  }
  const view = bufferViews.length;
  bufferViews.push({ buffer: 0, byteOffset, byteLength: bytes.length, target });
  binParts.push(bytes);
  byteOffset += bytes.length;
  return view;
}

function pushAccessor(view, type, componentType, count, min, max) {
  const accessor = { bufferView: view, componentType, count, type };
  if (min) accessor.min = min;
  if (max) accessor.max = max;
  accessors.push(accessor);
  return accessors.length - 1;
}

const meshes = [];
const meshNodes = [];
for (const part of built) {
  const box = boundsOf(part.positions);
  const posView = pushBuffer(part.positions, 34962);
  const nrmView = pushBuffer(part.normals, 34962);
  const uvView = pushBuffer(boxUv(part.positions, part.normals), 34962);
  const idxView = pushBuffer(part.indices, 34963);
  const pos = pushAccessor(posView, "VEC3", 5126, part.positions.length / 3, box.min, box.max);
  const nrm = pushAccessor(nrmView, "VEC3", 5126, part.normals.length / 3);
  const uv = pushAccessor(uvView, "VEC2", 5126, part.positions.length / 3);
  const idx = pushAccessor(idxView, "SCALAR", 5125, part.indices.length);
  meshes.push({
    name: part.partId,
    primitives: [
      {
        attributes: { POSITION: pos, NORMAL: nrm, TEXCOORD_0: uv },
        indices: idx,
        material: finishes.indexOf(part.finish),
      },
    ],
  });
  meshNodes.push({
    name: part.variant === "full" ? part.partId : `${part.partId}__${part.variant}`,
    mesh: meshes.length - 1,
    extras: {
      partId: part.partId,
      variant: part.variant,
      finish: part.finish,
      steer: part.steer,
    },
  });
}

const root = { name: "crf", children: meshNodes.map((_, index) => index + 1) };
const gltf = {
  asset: {
    version: "2.0",
    generator: "mx-force-studio prepare-crf",
    extras: {
      title: "(FREE) Honda CRF 450",
      author: "Jacobdesigns",
      license: "CC-BY-4.0",
      source: "https://sketchfab.com/3d-models/free-honda-crf-450-c80f0e732e844580af412958c9d67315",
    },
  },
  scene: 0,
  scenes: [
    {
      nodes: [0],
      extras: {
        wheelDrop,
        exhaustSide: -1,
      },
    },
  ],
  nodes: [root, ...meshNodes],
  meshes,
  materials: finishes.map((finish) => {
    const spec = FINISH[finish];
    return {
      name: finish,
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorFactor: [...spec.color, 1],
        metallicFactor: spec.metal,
        roughnessFactor: spec.rough,
      },
    };
  }),
  accessors,
  bufferViews,
  buffers: [{ byteLength: byteOffset }],
};

let jsonText = JSON.stringify(gltf);
const jsonPad = (4 - (jsonText.length % 4)) % 4;
jsonText += " ".repeat(jsonPad);
const jsonBuf = Buffer.from(jsonText);
const binBuf = Buffer.concat(binParts);
const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
const header = Buffer.alloc(12);
header.write("glTF", 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(total, 8);
const jsonHeader = Buffer.alloc(8);
jsonHeader.writeUInt32LE(jsonBuf.length, 0);
jsonHeader.write("JSON", 4);
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(binBuf.length, 0);
binHeader.write("BIN\0", 4);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binBuf]));
console.log("wrote", OUT, `${(total / 1e6).toFixed(1)} MB`, built.length, "meshes");
