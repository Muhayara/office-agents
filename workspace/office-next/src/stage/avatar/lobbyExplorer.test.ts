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
    expect(player.rig.config).toBe(profile);
    expect(player.rig.group.position.toArray()).toEqual([spawn.x, 0, spawn.z]);
    expect(player.rig.group.scale.y).toBe(profile.height);
    const eye = new THREE.Vector3();
    expect(player.camera.position.distanceTo(player.rig.eye.getWorldPosition(eye))).toBeGreaterThan(1);
    keyboard.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
    player.update(0.1, true, 1);
    expect(player.rig.group.position.z).toBeCloseTo(spawn.z - 0.14);
    expect(player.camera.position.distanceTo(player.rig.eye.getWorldPosition(eye))).toBeLessThan(0.001);
    keyboard.dispatchEvent(new Event('blur'));
    const stopped = player.rig.group.position.clone();
    player.update(0.1, false, 1);
    expect(player.rig.group.position.equals(stopped)).toBe(true);
  } finally {
    player.dispose();
    shared.dispose();
    vi.unstubAllGlobals();
  }
});
