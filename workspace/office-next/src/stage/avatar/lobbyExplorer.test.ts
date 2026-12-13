import { FloorCollision } from '../floorCollision';
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_AVATAR } from './config';
import { spawnLobbyExplorer } from './lobbyExplorer';
import { createAvatarShared } from './rig';

it('menempatkan rig profil di karpet, menggerakkan pemain dan beralih ke soket mata', () => {
  const keyboard = new EventTarget();
  vi.stubGlobal('window', keyboard);
  vi.stubGlobal('document', { pointerLockElement: null });
  vi.stubGlobal('HTMLElement', class {});
  const shared = createAvatarShared();
  const profile = { ...DEFAULT_AVATAR, height: 1.06, skin: 7, name: 'Nara' };
  const spawn = { x: 1.5, z: 10.95, rotY: Math.PI };
  const player = spawnLobbyExplorer(profile, spawn, shared, new EventTarget() as HTMLCanvasElement, new FloorCollision());
  try {
    player.update(0, false, 1);
    expect(player.camera.fov).toBe(60);
    expect(player.rig.config).toBe(profile);
    expect(player.rig.group.position.toArray()).toEqual([spawn.x, 0, spawn.z]);
    expect(player.rig.group.scale.y).toBe(profile.height);
    const eye = new THREE.Vector3();
    expect(player.camera.position.distanceTo(player.rig.eye.getWorldPosition(eye))).toBeGreaterThan(1);
    player.update(0, true, 1);
    const standingHeight = player.camera.position.y;
    expect(player.isActive(performance.now(), 1500)).toBe(false);
    keyboard.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
    expect(player.isActive(performance.now(), 1500)).toBe(true);
    player.update(0.1, true, 1);
    expect(player.camera.fov).toBe(70);
    expect(player.rig.group.position.z).toBeCloseTo(spawn.z - 0.14);
    expect(player.camera.position.y).toBeCloseTo(standingHeight);
    const offsets: number[] = [];
    for (let i = 0; i < 12; i++) {
      player.update(1 / 30, true, 1, true);
      offsets.push(Math.abs(player.camera.position.y - standingHeight));
    }
    expect(Math.max(...offsets)).toBeGreaterThan(0.01);
    expect(Math.max(...offsets)).toBeLessThanOrEqual(0.02);
    player.update(0, true, 1, false);
    expect(player.camera.position.y).toBeCloseTo(standingHeight);
    keyboard.dispatchEvent(new Event('blur'));
    expect(player.isActive(performance.now() + 1501, 1500)).toBe(false);
    const stopped = player.rig.group.position.clone();
    player.update(0.1, false, 1);
    expect(player.rig.group.position.equals(stopped)).toBe(true);
  } finally {
    player.dispose();
    shared.dispose();
    vi.unstubAllGlobals();
  }
});

it('menghentikan rute yang terus dikoreksi ke tempat semula oleh server', () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { pointerLockElement: null });
  const shared = createAvatarShared();
  const player = spawnLobbyExplorer(DEFAULT_AVATAR, { x: 0, z: 0, rotY: 0 }, shared,
    new EventTarget() as HTMLCanvasElement, new FloorCollision());
  try {
    player.followRoute([{ x: 1, z: 0 }]);
    for (let i = 0; i < 30; i++) {
      player.rig.group.position.x = 0;
      player.update(0.1, true, 1);
    }
    expect(player.walkingToTap).toBe(false);
  } finally {
    player.dispose();
    shared.dispose();
    vi.unstubAllGlobals();
  }
});

it('membuat hanya avatar pemain transparan pada jarak TPV di bawah 60 cm', () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { pointerLockElement: null });
  const shared = createAvatarShared();
  const collision = new FloorCollision();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 0.1), new THREE.MeshBasicMaterial());
  wall.position.set(-1.5, 1, -0.43);
  collision.bake(wall);
  const player = spawnLobbyExplorer(DEFAULT_AVATAR, { x: -0.3, z: 0, rotY: 0 }, shared,
    new EventTarget() as HTMLCanvasElement, collision);
  const eye = new THREE.Vector3();
  try {
    player.update(1 / 30, false, 1);
    expect(player.camera.position.distanceTo(player.rig.eye.getWorldPosition(eye))).toBeLessThan(0.6);
    expect(player.rig.mesh.material).toMatchObject({ opacity: 0.5, transparent: true });
    expect(shared.material).toMatchObject({ opacity: 1, transparent: false });

    player.update(1 / 30, true, 1);
    expect(player.rig.mesh.material).toBe(shared.material);

    player.rig.group.position.x = 1;
    player.update(1 / 30, false, 1);
    expect(player.camera.position.distanceTo(player.rig.eye.getWorldPosition(eye))).toBeGreaterThan(0.6);
    expect(player.rig.mesh.material).toBe(shared.material);
  } finally {
    player.dispose();
    shared.dispose();
    wall.geometry.dispose();
    wall.material.dispose();
    vi.unstubAllGlobals();
  }
});

it('meredam perubahan jarak TPV saat menyusuri sudut dan tetap di depan dinding', () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { pointerLockElement: null });
  const shared = createAvatarShared();
  const collision = new FloorCollision();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 0.1), new THREE.MeshBasicMaterial());
  wall.position.set(-1.5, 1, -1.2);
  collision.bake(wall);
  const player = spawnLobbyExplorer(DEFAULT_AVATAR, { x: -0.3, z: 0, rotY: 0 }, shared,
    new EventTarget() as HTMLCanvasElement, collision);
  const eye = new THREE.Vector3();
  const distance = () => player.camera.position.distanceTo(player.rig.eye.getWorldPosition(eye));
  try {
    player.update(1 / 30, false, 1);
    expect(distance()).toBeLessThan(1.16);
    const crossCorner = (direction: number) => {
      let previous = distance();
      for (let i = 0; i < 40; i++) {
        player.rig.group.position.x += direction * 0.03;
        player.update(1 / 30, false, 1);
        expect(Math.abs(distance() - previous)).toBeLessThan(0.28);
        expect(collision.clear(player.camera.position.x, player.camera.position.z, 0.08)).toBe(true);
        previous = distance();
      }
    };
    crossCorner(1);
    for (let i = 0; i < 15; i++) player.update(1 / 30, false, 1);
    expect(distance()).toBeGreaterThan(2);
    crossCorner(-1);
    expect(distance()).toBeLessThan(1.16);
  } finally {
    player.dispose();
    shared.dispose();
    wall.geometry.dispose();
    wall.material.dispose();
    vi.unstubAllGlobals();
  }
});
