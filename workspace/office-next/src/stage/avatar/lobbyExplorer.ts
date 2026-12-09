import * as THREE from 'three';
import type { AvatarConfig } from '@office/shared';
import type { FloorCollision } from '../floorCollision';
import { type Spot } from '../layout';
import { AvatarRig, type AvatarShared } from './rig';
import { poseWalk, poseStand } from './poses';

/** Pemain muncul di Lobi dan bergerak dalam grid lantai. */
export function spawnLobbyExplorer(config: AvatarConfig, spawn: Spot, shared: AvatarShared, canvas: HTMLCanvasElement, collision: FloorCollision) {
  const rig = new AvatarRig(config, {}, shared);
  rig.group.position.set(spawn.x, 0, spawn.z);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60);
  const keys = new Set<string>();
  const target = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const desired = new THREE.Vector3();
  let yaw = spawn.rotY, pitch = 0, phase = 0;
  let drag: number | null = null;
  const down = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable=true]')) return;
    keys.add(event.code);
  };
  const up = (event: KeyboardEvent) => { keys.delete(event.code); };
  const clear = () => { keys.clear(); drag = null; };
  const start = (event: PointerEvent) => {
    drag = event.pointerId;
    canvas.setPointerCapture(event.pointerId);
    if (event.pointerType === 'mouse') canvas.requestPointerLock?.()?.catch(() => {});
  };
  const move = (event: PointerEvent) => {
    if (document.pointerLockElement !== canvas && drag !== event.pointerId) return;
    yaw -= event.movementX * 0.004;
    pitch = THREE.MathUtils.clamp(pitch - event.movementY * 0.004, -1.15, 1.15);
  };
  const end = () => { drag = null; };
  canvas.addEventListener('pointerdown', start);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('lostpointercapture', end);
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', clear);
  return {
    rig, camera,
    update(dt: number, firstPerson: boolean, aspect: number) {
      const pos = rig.group.position;
      const f = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
      const r = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
      const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.6 : 1.4;
      const step = dt * speed / Math.max(1, Math.hypot(f, r));
      const oldX = pos.x, oldZ = pos.z;
      collision.move(pos,(Math.sin(yaw)*f-Math.cos(yaw)*r)*step,(Math.cos(yaw)*f+Math.sin(yaw)*r)*step);
      const distance = Math.hypot(pos.x-oldX,pos.z-oldZ);
      rig.group.rotation.y = yaw;
      rig.resetPose();
      rig.setFirstPerson(firstPerson);
      phase += distance * 6;
      if (distance > 0.0001) poseWalk(rig, phase);
      else poseStand(rig);
      rig.eye.getWorldPosition(target);
      forward.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      camera.position.copy(target);
      if (!firstPerson) {
        desired.copy(target).addScaledVector(forward, -2.2);
        desired.x -= Math.cos(yaw) * 0.26;
        desired.z += Math.sin(yaw) * 0.26;
        desired.y = THREE.MathUtils.clamp(desired.y + 0.35, 0.35, 2.95);
        const steps = Math.ceil(desired.distanceTo(target) / 0.04);
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const x = target.x + (desired.x-target.x)*t, z = target.z + (desired.z-target.z)*t;
          if (!collision.clear(x,z,0.08)) break;
          camera.position.lerpVectors(target,desired,t);
        }
      }
      camera.lookAt(target.addScaledVector(forward, 0.8));
      if (camera.aspect !== aspect) { camera.aspect = aspect; camera.updateProjectionMatrix(); }
    },
    dispose() {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      canvas.removeEventListener('pointerdown', start);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('lostpointercapture', end);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
      rig.dispose();
    },
  };
}
