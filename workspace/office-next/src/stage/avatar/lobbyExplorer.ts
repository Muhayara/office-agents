import * as THREE from 'three';
import type { AvatarConfig } from '@office/shared';
import { BOB_X, BOB_Y } from '../camera/eyeCam';
import type { FloorCollision } from '../floorCollision';
import { type Pt, type Spot } from '../layout';
import { detourExplorerRoute, nearOccupiedExplorerGoal } from './explorerRoute';
import { AvatarRig, type AvatarShared } from './rig';
import { poseWalk, poseStand, poseSit, armFK, approachAngle, type SitParams } from './poses';

const CAMERA_RADIUS = 0.08;
const CAMERA_CLEARANCE = 0.65;
const TPV_FOV = 60;
const FPV_FOV = 70;
const TPV_FADE_DISTANCE = 0.6;

/** Pemain muncul di Lobi dan bergerak dalam grid lantai. */
export function spawnLobbyExplorer(config: AvatarConfig, spawn: Spot, shared: AvatarShared, canvas: HTMLCanvasElement, collision: FloorCollision, onFloorTap?: (x: number, y: number) => void) {
  const rig = new AvatarRig(config, {}, shared);
  rig.group.position.set(spawn.x, 0, spawn.z);
  poseStand(rig);
  const standingEye = rig.eye.getWorldPosition(new THREE.Vector3()).sub(rig.group.position);
  const camera = new THREE.PerspectiveCamera(TPV_FOV, 1, 0.05, 60);
  const nearMaterial = shared.material.clone();
  nearMaterial.transparent = true;
  nearMaterial.opacity = 0.5;
  nearMaterial.depthWrite = false;
  const cup = new THREE.Mesh(shared.cupGeo, shared.cupMat);
  cup.position.y = 0.02;
  cup.visible = false;
  rig.socketR.add(cup);
  let seat: { spot: Spot; pose: SitParams; origin: THREE.Vector3 } | null = null;
  let sitting = 0, wantsSeat = false;
  let screen: THREE.Vector3 | null = null;
  let brewing = false, brewTime = 0;
  let interactionPressed = false;
  const keys = new Set<string>();
  const target = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const eyeOffset = new THREE.Vector3();
  const smoothedEyeOffset = new THREE.Vector3();
  const lastEyeRotation = new THREE.Quaternion();
  const boomForward = new THREE.Vector3();
  const desired = new THREE.Vector3();
  let boomDistance: number | undefined;
  let boomYaw = spawn.rotY, boomPitch = 0;
  let yaw = spawn.rotY, pitch = 0, phase = 0;
  let followingEye = false, bobAmount = 0;
  let drag: number | null = null;
  let touch: { id: number; look: boolean; x: number; y: number; travel: number } | null = null;
  let stickX = 0, stickY = 0, blockedFor = 0;
  let route: Pt[] = [];
  let triedDetour = false;
  let trackedWaypoint: Pt | undefined;
  let bestWaypointDistance = Infinity;
  let lastActiveAt = -Infinity;
  const cancelRoute = () => { route = []; blockedFor = 0; triedDetour = false; trackedWaypoint = undefined; };
  const turn = (dx: number, dy: number) => {
    if (dx || dy) lastActiveAt = performance.now();
    yaw -= dx * 0.004;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.004, -1.15, 1.15);
  };
  const down = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable=true]')) return;
    if (event.code === 'KeyE' && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      interactionPressed = true;
    }
    keys.add(event.code);
  };
  const up = (event: KeyboardEvent) => { keys.delete(event.code); };
  const clear = () => {
    keys.clear(); drag = null; touch = null; stickX = 0; stickY = 0; interactionPressed = false;
    cancelRoute();
  };
  const start = (event: PointerEvent) => {
    if (event.pointerType === 'touch') {
      if (touch) return;
      const bounds = canvas.getBoundingClientRect();
      touch = { id: event.pointerId, look: event.clientX >= bounds.left + bounds.width / 2,
        x: event.clientX, y: event.clientY, travel: 0 };
    } else drag = event.pointerId;
    canvas.setPointerCapture(event.pointerId);
    if (event.pointerType === 'mouse') canvas.requestPointerLock?.()?.catch(() => {});
  };
  const move = (event: PointerEvent) => {
    if (touch?.id === event.pointerId) {
      const dx = event.clientX - touch.x, dy = event.clientY - touch.y;
      touch.travel += Math.hypot(dx, dy);
      touch.x = event.clientX;
      touch.y = event.clientY;
      if (touch.look && touch.travel > 7) turn(dx, dy);
      return;
    }
    if (document.pointerLockElement === canvas || drag === event.pointerId) turn(event.movementX, event.movementY);
  };
  const end = (event: PointerEvent) => {
    if (touch?.id === event.pointerId) {
      const tap = event.type === 'pointerup' && touch.travel + Math.hypot(event.clientX - touch.x, event.clientY - touch.y) < 8;
      touch = null;
      if (tap && !seat && !screen && !brewing) onFloorTap?.(event.clientX, event.clientY);
    }
    if (drag === event.pointerId) drag = null;
  };
  canvas.addEventListener('pointerdown', start);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('lostpointercapture', end);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', clear);
  return {
    rig, camera,
    moveStick(x: number, y: number) {
      stickX = x;
      stickY = y;
      if (x || y) cancelRoute();
    },
    pressInteraction() { interactionPressed = true; cancelRoute(); },
    followRoute(path: Pt[]) { cancelRoute(); route = path; },
    cancelRoute,
    get walkingToTap() { return route.length > 0; },
    isActive(now: number, holdMs: number) {
      return route.length > 0 || stickX !== 0 || stickY !== 0
        || ['KeyW', 'KeyA', 'KeyS', 'KeyD'].some(key => keys.has(key)) || now - lastActiveAt < holdMs;
    },
    takeInteraction() {
      const pressed = interactionPressed;
      interactionPressed = false;
      return pressed;
    },
    seated(spot: Spot, pose: SitParams) {
      if (wantsSeat) return;
      seat = { spot, pose, origin: rig.group.position.clone() };
      wantsSeat = true;
    },
    stand() { wantsSeat = false; },
    get sitting() { return seat !== null; },
    viewScreen(point: THREE.Vector3 | null) { screen = point; },
    brew(active: boolean, hasCoffee: boolean) {
      brewing = active;
      if (!active) brewTime = 0;
      cup.visible = hasCoffee || (active && brewTime > 1.25);
    },
    update(dt: number, firstPerson: boolean, aspect: number, headBob = false) {
      const pos = rig.group.position;
      const f = Number(keys.has('KeyW')) - Number(keys.has('KeyS')) + stickY;
      const r = Number(keys.has('KeyD')) - Number(keys.has('KeyA')) + stickX;
      const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.6 : 1.4;
      const step = dt * speed / Math.max(1, Math.hypot(f, r));
      const oldX = pos.x, oldZ = pos.z;
      if (seat) {
        const goal = wantsSeat ? 1 : 0;
        sitting += Math.sign(goal - sitting) * Math.min(Math.abs(goal - sitting), dt * 2.5);
        pos.set(seat.origin.x + (seat.spot.x - seat.origin.x) * sitting, 0,
          seat.origin.z + (seat.spot.z - seat.origin.z) * sitting);
        yaw = approachAngle(yaw, seat.spot.rotY, dt * 9);
        if (!wantsSeat && sitting === 0) {
          const free = collision.spawn(seat.origin);
          if (free) pos.set(free.x, 0, free.z);
          seat = null;
        }
      } else if (!screen && !brewing) {
        if (f || r) cancelRoute();
        const waypoint = route[0];
        if (waypoint) {
          const dx = waypoint.x - pos.x, dz = waypoint.z - pos.z;
          const distance = Math.hypot(dx, dz);
          if (trackedWaypoint !== waypoint) {
            trackedWaypoint = waypoint;
            bestWaypointDistance = distance;
            blockedFor = 0;
            triedDetour = false;
          }
          if (distance < 0.001) route.shift();
          else {
            const fraction = Math.min(1, step / distance);
            if (!touch) yaw = approachAngle(yaw, Math.atan2(dx, dz), dt * 8);
            collision.move(pos, dx * fraction, dz * fraction);
            const remaining = Math.hypot(pos.x - waypoint.x, pos.z - waypoint.z);
            // Posisi bisa dikoreksi server sebelum frame berikutnya. Hitung kemajuan
            // menuju waypoint agar langkah yang berulang tidak menunda pemulihan.
            if (remaining < bestWaypointDistance - 0.002 || remaining < 0.001) {
              bestWaypointDistance = remaining;
              blockedFor = 0;
              triedDetour = false;
            } else {
              blockedFor += dt;
              if (blockedFor > 0.55 && !triedDetour) {
                triedDetour = true;
                if (route.length === 1 && nearOccupiedExplorerGoal(collision, pos, waypoint)) cancelRoute();
                else route = detourExplorerRoute(collision, pos, route) ?? route;
              }
            }
            if (blockedFor > 2.5) cancelRoute();
          }
        } else {
          collision.move(pos, (Math.sin(yaw) * f - Math.cos(yaw) * r) * step, (Math.cos(yaw) * f + Math.sin(yaw) * r) * step);
        }
      } else cancelRoute();
      const distance = Math.hypot(pos.x-oldX,pos.z-oldZ);
      const walking = !seat && distance > 0.0001;
      if (distance > 0.001) lastActiveAt = performance.now();
      if (brewing) yaw = approachAngle(yaw, -Math.PI / 2, dt * 9);
      rig.group.rotation.y = yaw;
      rig.resetPose();
      rig.setFirstPerson(firstPerson);
      phase += distance * 6;
      if (seat) poseSit(rig, seat.pose, sitting);
      else if (walking) poseWalk(rig, phase);
      else poseStand(rig);
      if (brewing) {
        brewTime += dt;
        const reach = Math.sin(Math.min(1, brewTime / 2.4) * Math.PI);
        armFK(rig, 'R', -0.82 - 0.35 * reach, 0.12, -0.8);
        armFK(rig, 'L', -0.35 - reach * 0.45, 0.13, -0.65);
      } else if (cup.visible) armFK(rig, 'R', -0.45, 0.08, -0.95);
      rig.eye.getWorldPosition(target);
      const followEye = firstPerson && !screen;
      if (followEye) {
        // Redam offset mata relatif terhadap badan agar posisi kamera tetap mengikuti avatar.
        if (seat) eyeOffset.copy(target).sub(pos);
        else eyeOffset.copy(standingEye).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
        if (!followingEye) smoothedEyeOffset.copy(eyeOffset);
        const timeConstant = walking ? 0.12 : 0.08;
        smoothedEyeOffset.lerp(eyeOffset, 1 - Math.exp(-dt / timeConstant));
        target.copy(pos).add(smoothedEyeOffset);
        bobAmount = headBob ? THREE.MathUtils.damp(bobAmount, Number(walking), 12, dt) : 0;
        target.y += BOB_Y * Math.sin(2 * phase) * bobAmount;
        const sway = BOB_X * Math.sin(phase) * bobAmount;
        target.x -= Math.cos(yaw) * sway;
        target.z += Math.sin(yaw) * sway;
      } else bobAmount = 0;
      forward.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      camera.position.copy(target);
      let seatView = false;
      let hardDistance = 0;
      if (!firstPerson) {
        // Redam laju sapuan lengan kamera di tikungan agar sensor sempat menariknya dari dinding.
        boomYaw = approachAngle(boomYaw, yaw, dt * 4.5);
        boomPitch = THREE.MathUtils.damp(boomPitch, pitch, 13, dt);
        boomForward.set(Math.sin(boomYaw) * Math.cos(boomPitch), Math.sin(boomPitch), Math.cos(boomYaw) * Math.cos(boomPitch));
        desired.copy(target).addScaledVector(boomForward, -2.2);
        desired.x -= Math.cos(boomYaw) * 0.26;
        desired.z += Math.sin(boomYaw) * 0.26;
        desired.y = THREE.MathUtils.clamp(desired.y + 0.35, 0.35, 2.95);
        const length = desired.distanceTo(target);
        const steps = Math.ceil(length / 0.04);
        hardDistance = length;
        let preferredDistance = length;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const x = target.x + (desired.x-target.x)*t, z = target.z + (desired.z-target.z)*t;
          if (!collision.clear(x, z, CAMERA_RADIUS)) {
            hardDistance = length * (i - 1) / steps;
            break;
          }

          // Tarik kamera saat rintangan mendekati jalurnya agar perubahan di sudut tidak mendadak.
          const along = t * length;
          const padding = CAMERA_CLEARANCE * Math.min(1, along / 0.7);
          if (along >= preferredDistance || collision.clear(x, z, CAMERA_RADIUS + padding)) continue;
          let clearRadius = CAMERA_RADIUS, blockedRadius = CAMERA_RADIUS + padding;
          for (let probe = 0; probe < 4; probe++) {
            const radius = (clearRadius + blockedRadius) / 2;
            if (collision.clear(x, z, radius)) clearRadius = radius;
            else blockedRadius = radius;
          }
          const clearance = (clearRadius + blockedRadius) / 2 - CAMERA_RADIUS;
          const fraction = THREE.MathUtils.smoothstep(clearance, 0, padding);
          preferredDistance = Math.min(preferredDistance, along + (length - along) * fraction);
        }
        preferredDistance = Math.min(preferredDistance, hardDistance);
        const previous = boomDistance ?? preferredDistance;
        const damping = preferredDistance < previous ? 27 : 5;
        // Batas fisik tetap berlaku pada frame ini, termasuk jika pintu atau agen baru menghalangi.
        boomDistance = Math.min(hardDistance, THREE.MathUtils.damp(previous, preferredDistance, damping, dt));
        camera.position.lerpVectors(target, desired, boomDistance / length);
      } else {
        boomDistance = undefined;
        boomYaw = yaw;
        boomPitch = pitch;
      }
      if (!firstPerson && seat && hardDistance < 0.55
        && collision.clear(seat.origin.x, seat.origin.z, 0.12)) {
        // Aisle tempat pemain berdiri menjadi sudut TPV jika sandaran atau dinding
        // menghalangi kamera belakang. Kamera tetap dapat melihat avatar yang duduk.
        const dx = seat.origin.x - target.x, dz = seat.origin.z - target.z;
        const length = Math.hypot(dx, dz);
        if (length > 0.2) {
          camera.position.set(seat.origin.x, target.y + 0.32, seat.origin.z);
          for (let step = 0.04; step <= 0.76; step += 0.04) {
            const x = seat.origin.x + dx * step / length, z = seat.origin.z + dz * step / length;
            if (!collision.clear(x, z, 0.12)) break;
            camera.position.x = x;
            camera.position.z = z;
          }
          seatView = true;
        }
      }
      if (screen) {
        boomDistance = undefined;
        const dx = screen.x - target.x, dz = screen.z - target.z;
        const range = Math.hypot(dx, dz);
        // Dekati layar dari sisi pemain, dengan ruang untuk lensa dan raycast kamera.
        const advance = Math.max(0, (range - 0.52) * 0.85);
        if (range > 0 && advance > 0) {
          const point = { x: target.x, z: target.z };
          collision.move(point, dx / range * advance, dz / range * advance);
          camera.position.set(point.x, target.y + (screen.y - target.y) * 0.55, point.z);
        }
        camera.lookAt(screen);
      }
      const fade = !firstPerson && camera.position.distanceToSquared(target) < TPV_FADE_DISTANCE ** 2;
      rig.mesh.material = fade ? nearMaterial : shared.material;
      if (!screen) camera.lookAt(seatView ? target : target.addScaledVector(forward, 0.8));
      if (followEye && followingEye) {
        camera.quaternion.slerp(lastEyeRotation, Math.exp(-dt / 0.15));
      }
      lastEyeRotation.copy(camera.quaternion);
      followingEye = followEye;
      const fov = firstPerson ? FPV_FOV : TPV_FOV;
      if (camera.fov !== fov || camera.aspect !== aspect) {
        camera.fov = fov;
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
    },
    dispose() {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      canvas.removeEventListener('pointerdown', start);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('lostpointercapture', end);
      canvas.removeEventListener('pointerup', end);
      canvas.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
      rig.dispose();
      nearMaterial.dispose();
    },
  };
}
