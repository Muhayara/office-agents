import { AVATAR_RADIUS as radius } from '@office/world';
import * as THREE from 'three';
import { collisionDoors } from './rooms/doors';
import type { Pt } from './layout';
import type { WalkZone } from './camera/wallFade';

export const CELL = 0.05;
const X = -7, Z = -5, W = 760, H = 368;
export const FLOOR_GRID_BOUNDS = { x: X, z: Z, width: W * CELL, depth: H * CELL };
const CELL_COUNT = W * H;
const GRID_WORDS = Math.ceil(CELL_COUNT / 16);
// Rentang menyimpan indeks awal, panjang dikurangi satu (10 bit), dan tipe sel (2 bit).
const RUN_SHIFT = 12;
const RUN_LIMIT = 1024;
const col = (x: number) => Math.floor((x - X) / CELL);
const row = (z: number) => Math.floor((z - Z) / CELL);
type Door = { group: THREE.Object3D; point: Pt; span: WalkZone; open: () => number; leaves: THREE.Object3D[] };

function touches(x: number, z: number, r: number, box: WalkZone, from?: Pt) {
  const dx = Math.max(box.minX - Math.max(x, from?.x ?? x), 0, Math.min(x, from?.x ?? x) - box.maxX);
  const dz = Math.max(box.minZ - Math.max(z, from?.z ?? z), 0, Math.min(z, from?.z ?? z) - box.maxZ);
  return dx * dx + dz * dz <= r * r;
}

// Potong segitiga di batas tinggi, lalu potong proyeksinya per baris grid.
// Rentang X hasil potongan juga mencakup segitiga dinding yang tegak lurus.
function clip(points: THREE.Vector3[], axis: 'y' | 'z', edge: number, greater: boolean) {
  const result: THREE.Vector3[] = [];
  let a = points.at(-1);
  for (const b of points) {
    if (a) {
      const inside = greater ? b[axis] >= edge : b[axis] <= edge;
      if (inside !== (greater ? a[axis] >= edge : a[axis] <= edge)) {
        result.push(a.clone().lerp(b, (edge - a[axis]) / (b[axis] - a[axis])));
      }
      if (inside) result.push(b);
    }
    a = b;
  }
  return result;
}

function readCell(cells: Uint32Array, index: number) {
  return (cells[index >>> 4]! >>> ((index & 15) * 2)) & 3;
}

function writeCell(cells: Uint32Array, index: number, kind: number) {
  const word = index >>> 4, shift = (index & 15) * 2;
  cells[word] = (cells[word]! & ~(3 << shift)) | (kind << shift);
}

function encodeLayer(cells: Uint32Array) {
  const runs: number[] = [];
  for (let start = 0; start < CELL_COUNT;) {
    const kind = readCell(cells, start);
    let end = start + 1;
    while (end < CELL_COUNT && end - start < RUN_LIMIT && readCell(cells, end) === kind) end++;
    if (kind) runs.push((start << RUN_SHIFT) | ((end - start - 1) << 2) | kind);
    start = end;
  }
  return Uint32Array.from(runs);
}

function raster(cells: Uint32Array, triangle: THREE.Vector3[], kind: number) {
  const [a, b, c] = triangle as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const low = Math.min(a.y, b.y, c.y), high = Math.max(a.y, b.y, c.y);
  if (high < 0.1 || low > 1.8) return;
  let poly = triangle;
  if (low < 0.1) poly = clip(poly, 'y', 0.1, true);
  if (high > 1.8) poly = clip(poly, 'y', 1.8, false);
  const first = Math.max(0, row(Math.min(...poly.map(p => p.z))));
  const last = Math.min(H - 1, row(Math.max(...poly.map(p => p.z))));
  for (let j = first; j <= last; j++) {
    const strip = first === last ? poly : clip(clip(poly, 'z', Z + j * CELL, true), 'z', Z + (j + 1) * CELL, false);
    const left = Math.max(0, col(Math.min(...strip.map(p => p.x))));
    const right = Math.min(W - 1, col(Math.max(...strip.map(p => p.x))));
    for (let i = left; i <= right; i++) {
      const n = j * W + i;
      if (readCell(cells, n) !== 1) writeCell(cells, n, kind);
    }
  }
}

export class FloorCollision {
  private readonly cells = new Uint32Array(GRID_WORDS);
  private readonly layers = new Map<THREE.Object3D, Uint32Array>();
  private doors = new Map<THREE.Object3D, Door[]>();
  private activeDoors: Door[] = [];
  get doorSources(): readonly Door[] { return this.activeDoors; }
  private leafBoxes: WalkZone[] = [];
  agents: readonly Pt[] = [];
  restricted: WalkZone[] = [];
  unready: WalkZone[] = [];

  constructor(private zones: readonly WalkZone[] = []) { }

  get gridBytes() {
    let bytes = this.cells.byteLength;
    for (const layer of this.layers.values()) bytes += layer.byteLength;
    return bytes;
  }

  bake(root: THREE.Object3D) {
    for (const _ of this.bakeSteps(root)) { /* sinkron untuk pengujian geometri */ }
  }

  *bakeSteps(root: THREE.Object3D): Generator<void> {
    const layer = new Uint32Array(GRID_WORDS);
    const doors: Door[] = [];
    root.updateWorldMatrix(true, true);
    const verts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let triangles = 0;
    function* visit(obj: THREE.Object3D): Generator<void> {
      if (!obj.visible || obj.userData.collisionLeaf) return;
      const gate = collisionDoors.get(obj);
      if (gate) {
        const box = new THREE.Box3(new THREE.Vector3(gate.min, 0, gate.z - 0.07), new THREE.Vector3(gate.max, 1.8, gate.z + 0.07)).applyMatrix4(obj.matrixWorld);
        doors.push({ group: obj, point: { x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2 }, span: { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z }, open: gate.open, leaves: gate.leaves });
      }
      if (obj instanceof THREE.Mesh && !(obj instanceof THREE.SkinnedMesh)) {
        const geometry = obj.geometry;
        const pos = geometry.getAttribute('position');
        const index = geometry.index;
        const material = Array.isArray(obj.material) ? obj.material : [obj.material];
        const kind = material.every(m => m.userData.collisionGlass ?? (m.transparent && m.opacity < 0.8)) ? 2 : 1;
        if (pos && material.some(m => m.visible)) {
          const matrix = new THREE.Matrix4();
          const count = obj instanceof THREE.InstancedMesh ? obj.count : 1;
          for (let k = 0; k < count; k++) {
            if (obj instanceof THREE.InstancedMesh) { obj.getMatrixAt(k, matrix); matrix.premultiply(obj.matrixWorld); }
            else matrix.copy(obj.matrixWorld);
            for (let i = 0; i + 2 < (index?.count ?? pos.count); i += 3) {
              for (let v = 0; v < 3; v++) verts[v]!.fromBufferAttribute(pos, index ? index.getX(i + v) : i + v).applyMatrix4(matrix);
              raster(layer, verts, kind);
              if (++triangles % 1024 === 0) yield;
            }
          }
        }
      }
      for (const child of obj.children.slice()) yield* visit(child);
    }
    yield* visit(root);
    this.layers.set(root, encodeLayer(layer));
    this.doors.set(root, doors);
    this.activeDoors = [...this.doors.values()].flat();
    this.cells.fill(0);
    for (const runs of this.layers.values()) {
      for (const run of runs) {
        const start = run >>> RUN_SHIFT;
        const length = ((run >>> 2) & (RUN_LIMIT - 1)) + 1;
        const kind = run & 3;
        for (let i = start; i < start + length; i++) {
          if (kind === 1 || !readCell(this.cells, i)) writeCell(this.cells, i, kind);
        }
      }
    }
    for (const { span } of this.activeDoors) {
      for (let j = Math.max(0, row(span.minZ)); j <= Math.min(H - 1, row(span.maxZ)); j++) {
        for (let i = Math.max(0, col(span.minX)); i <= Math.min(W - 1, col(span.maxX)); i++) {
          const index = j * W + i;
          if (!readCell(this.cells, index)) writeCell(this.cells, index, 3);
        }
      }
    }
  }

  updateLeaves() {
    this.leafBoxes = [];
    for (const door of this.activeDoors) {
      for (const leaf of door.leaves) {
        leaf.updateWorldMatrix(true, true);
        const b = new THREE.Box3().setFromObject(leaf);
        this.leafBoxes.push({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z });
      }
    }
  }

  clear(x: number, z: number, r = radius, from?: Pt) {
    if (!this.clearTerrain(x, z, r, from)) return false;
    return !this.activeDoors.some(d => d.open() < 0.6 && touches(x, z, r, d.span, from))
      && !this.leafBoxes.some(b => touches(x, z, r, b, from))
      && !this.agents.some(p => {
        if (from && Math.hypot(p.x - from.x, p.z - from.z) < radius + r
          && Math.hypot(p.x - x, p.z - z) > Math.hypot(p.x - from.x, p.z - from.z)) return false;
        return touches(x, z, radius + r, { minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z }, from);
      });
  }

  /** Perencanaan rute memakai dinding, perabot, dan akses ruang. Pintu sensor dan agen diperiksa saat bergerak. */
  clearTerrain(x: number, z: number, r = radius, from?: Pt) {
    if (this.zones.length && !this.zones.some(b => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ)) return false;
    if (this.unready.some(b => touches(x, z, r, b))) return false;
    if (this.restricted.some(b => touches(x, z, r, b) && !(from && touches(from.x, from.z, r, b)))) return false;
    for (let j = row(Math.min(z, from?.z ?? z) - r); j <= row(Math.max(z, from?.z ?? z) + r); j++) for (let i = col(Math.min(x, from?.x ?? x) - r); i <= col(Math.max(x, from?.x ?? x) + r); i++) {
      if (i < 0 || j < 0 || i >= W || j >= H) return false;
      const cell = readCell(this.cells, j * W + i);
      if ((cell === 1 || cell === 2) && touches(x, z, r, { minX: X + i * CELL, maxX: X + (i + 1) * CELL, minZ: Z + j * CELL, maxZ: Z + (j + 1) * CELL }, from)) return false;
    }
    return true;
  }

  move(p: Pt, dx: number, dz: number) {
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.04);
    for (let i = 0; i < steps; i++) {
      if (this.clear(p.x + dx / steps, p.z, radius, p)) p.x += dx / steps;
      if (this.clear(p.x, p.z + dz / steps, radius, p)) p.z += dz / steps;
    }
  }

  // Cari posisi bebas terdekat pada karpet jika spawn ditempati agen.
  spawn(point: Pt): Pt | null {
    if (this.clear(point.x, point.z)) return point;
    for (let ring = 1; ring <= 20; ring++) {
      for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const x = point.x + i * CELL, z = point.z + j * CELL;
        if (this.clear(x, z)) return { x, z };
      }
    }
    return null;
  }

  opaqueBetween(a: Pt, b: Pt) {
    const dx = b.x - a.x, dz = b.z - a.z;
    let i = col(a.x), j = row(a.z);
    const endI = col(b.x), endJ = row(b.z);
    const sx = Math.sign(dx), sz = Math.sign(dz);
    let tx = dx ? (X + (i + (sx > 0 ? 1 : 0)) * CELL - a.x) / dx : Infinity;
    let tz = dz ? (Z + (j + (sz > 0 ? 1 : 0)) * CELL - a.z) / dz : Infinity;
    while (i !== endI || j !== endJ) {
      if (j === endJ || (i !== endI && tx < tz)) { i += sx; tx += CELL / Math.abs(dx); }
      else { j += sz; tz += CELL / Math.abs(dz); }
      if (i < 0 || j < 0 || i >= W || j >= H || readCell(this.cells, j * W + i) === 1) return true;
    }
    return false;
  }

  overlay() {
    const colors = [0x00000000, 0xd52c43bb, 0x42cadfbb, 0xf7b240dd];
    const pixels = new Uint8Array(W * H * 4);
    for (let i = 0; i < CELL_COUNT; i++) {
      const color = colors[readCell(this.cells, i)]!;
      pixels.set([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255], i * 4);
    }
    const texture = new THREE.DataTexture(pixels, W, H);
    texture.flipY = true;
    texture.needsUpdate = true;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W * CELL, H * CELL), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(X + W * CELL / 2, 0.08, Z + H * CELL / 2);
    mesh.renderOrder = 100;
    return mesh;
  }
}
