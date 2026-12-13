import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FloorCollision } from './floorCollision';
import { slidingGlassDoor, swingSteelDoor, withCardReader } from './rooms/doors';

function box(x: number, y: number, z: number, w: number, h: number, d: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
  mesh.position.set(x, y, z);
  return mesh;
}

describe('Tabrakan penjelajah', () => {
  it('menahan lingkaran di dinding tipis, meluncur, dan mengikuti penggantian furnitur', () => {
    const room = new THREE.Group();
    room.add(box(0, -0.1, 0, 4, 0.2, 4), box(0, 2.5, 0, 4, 0.1, 4));
    const wall = box(0, 0.9, 0, 0.01, 1.8, 3);
    room.add(wall);
    const grid = new FloorCollision();
    grid.bake(room);
    const p = { x: -1, z: 0 };
    grid.move(p, 2, 0.7);
    expect(p.x).toBeLessThan(-0.25);
    expect(p.z).toBeCloseTo(0.7);
    room.remove(wall);
    room.add(box(1, 0.75, 0, 0.65, 0.03, 1));
    grid.bake(room);
    expect(grid.clear(0, 0)).toBe(true);
    expect(grid.clear(1, 0)).toBe(false);
    expect(grid.clear(-7, 0)).toBe(false);
    grid.agents = [{ x: 0.4, z: 0 }];
    expect(grid.clear(0, 0)).toBe(false);
  });

  it('mempertahankan kaca saat pemanggangan ulang menghapus dinding yang menutupinya', () => {
    const grid = new FloorCollision();
    const emptyBytes = grid.gridBytes;
    const glass = box(0, 0.9, 0, 0.01, 1.8, 3);
    glass.material.transparent = true;
    glass.material.opacity = 0.5;
    const room = new THREE.Group();
    room.add(box(0, 0.9, 0, 0.01, 1.8, 3));
    const a = { x: -1, z: 0 }, b = { x: 1, z: 0 };
    grid.bake(room);
    grid.bake(glass);
    expect(grid.gridBytes).toBeLessThan(emptyBytes + 1024);
    expect(grid.clear(0, 0)).toBe(false);
    expect(grid.opaqueBetween(a, b)).toBe(true);
    room.clear();
    grid.bake(room);
    expect(grid.clear(0, 0)).toBe(false);
    expect(grid.opaqueBetween(a, b)).toBe(false);
  });

  it('menolak tamu satu kali per pendekatan dan membuka untuk agen atau pengunjung yang berhak', () => {
    const room = new THREE.Group();
    const options = { name: 'Akses', span: { xMin: -0.7, xMax: 0.7 }, wallZ: 0, sense: 1.45, parent: room };
    const door = withCardReader(slidingGlassDoor(options), options);
    room.add(door.group);
    const player = { x: 0, z: -1 };
    expect(door.updateAccess(1, [], player, false, false)).toBe('denied');
    expect(door.open).toBe(0);
    expect(door.updateAccess(1, [player], player, false, false)).toBeNull();
    expect(door.open).toBe(1);
    expect(door.updateAccess(1, [], player, true, false)).toBe('granted');
    expect(door.updateAccess(3, [], undefined, false, false)).toBeNull();
    expect(door.open).toBe(0);
    expect(door.updateAccess(1, [], { x: 0, z: 1 }, false, true)).toBe('granted');
  });

  for (const build of [slidingGlassDoor, swingSteelDoor]) {
    it('mengikuti sensor dan posisi daun ' + build.name, () => {
      const room = new THREE.Group();
      const door = build({ name: 'Test', span: { xMin: -0.85, xMax: 0.85 }, wallZ: 0, sense: 1.5, parent: room });
      room.add(door.group);
      const grid = new FloorCollision();
      grid.bake(room);
      grid.updateLeaves();
      expect(grid.clear(0, 0)).toBe(false);
      door.update(0.2, [{ x: 0, z: -1 }]);
      grid.updateLeaves();
      expect(door.open).toBeLessThan(0.6);
      expect(grid.clear(0, 0)).toBe(false);
      door.update(0.4, [{ x: 0, z: -1 }]);
      grid.updateLeaves();
      expect(grid.clear(0, 0)).toBe(true);
      door.update(2, []);
      grid.updateLeaves();
      expect(grid.clear(0, 0)).toBe(false);
    });
  }
});
