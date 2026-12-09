import * as THREE from 'three';
import type { AvatarConfig } from '@office/shared';
import { AGENT_UNIFORM, DEFAULT_AVATAR } from './config';
import { POLE, poseSit, poseStand, poseWalk, solveArm, wrist } from './poses';
import { AvatarRig, type AvatarShared } from './rig';
import { SEAT_CALIB } from './seats';

export type StudioPose = 'stand' | 'walk' | 'type';
export interface StudioPreview {
  config: AvatarConfig;
  pose: StudioPose;
  angle: number;
  agentColor?: string;
}

export function createStudioPreview(environment: THREE.Scene['environment'], shared: AvatarShared) {
  const scene = new THREE.Scene();
  scene.environment = environment;
  scene.environmentIntensity = 0.9;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 12);
  camera.position.set(0, 1.65, 4);
  camera.lookAt(0, 0.85, 0);

  const backdrop = document.createElement('canvas');
  backdrop.width = 128;
  backdrop.height = 128;
  const ctx = backdrop.getContext('2d')!;
  const gradient = ctx.createRadialGradient(64, 52, 3, 64, 56, 86);
  gradient.addColorStop(0, '#345163');
  gradient.addColorStop(1, '#101d28');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(backdrop);
  texture.colorSpace = THREE.SRGBColorSpace;
  scene.background = texture;

  const light = new THREE.DirectionalLight(0xffeedb, 2.4);
  light.position.set(2, 4, 3);
  scene.add(light);

  const platform = new THREE.Mesh(
    new THREE.CylinderGeometry(1.12, 1.16, 0.12, 64),
    new THREE.MeshStandardMaterial({ color: 0x344d5b, roughness: 0.83 }),
  );
  platform.position.y = -0.066;
  scene.add(platform);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(1.07, 0.007, 6, 64),
    new THREE.MeshBasicMaterial({ color: 0x70a4b7, transparent: true, opacity: 0.65 }),
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = -0.003;
  scene.add(rim);

  const turntable = new THREE.Group();
  scene.add(turntable);
  const rig = new AvatarRig(DEFAULT_AVATAR, {}, shared);
  turntable.add(rig.group);
  const furniture = new THREE.Group();
  turntable.add(furniture);
  const wood = new THREE.MeshStandardMaterial({ color: 0x426175, roughness: 0.66 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x273745, roughness: 0.55 });
  const box = (size: [number, number, number], position: [number, number, number], material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    furniture.add(mesh);
  };
  box([0.42, 0.045, 0.39], [0, 0.4275, -0.045], wood);
  box([0.06, 0.45, 0.06], [0, 0.225, -0.095], metal);
  box([0.34, 0.04, 0.24], [0, 0.02, -0.095], metal);
  box([0.67, 0.035, 0.26], [0, 0.75, 0.48], wood);
  box([0.04, 0.74, 0.11], [-0.30, 0.37, 0.51], metal);
  box([0.04, 0.74, 0.11], [0.30, 0.37, 0.51], metal);
  box([0.34, 0.014, 0.11], [0, 0.775, 0.385], metal);

  const hand = new THREE.Vector3();
  let previous: StudioPreview | null | undefined;
  let geometryKey = '';
  let time = 0;
  return {
    resize(width: number, height: number) {
      const aspect = width / height;
      const halfHeight = Math.max(1.23, 0.97 / aspect);
      camera.left = -halfHeight * aspect;
      camera.right = halfHeight * aspect;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.updateProjectionMatrix();
    },
    render(renderer: THREE.WebGLRenderer, preview: StudioPreview | null, dt: number, reducedMotion: boolean) {
      if (preview !== previous) {
        const { name, title, ...appearance } = preview?.config ?? DEFAULT_AVATAR;
        const key = JSON.stringify([appearance, preview?.agentColor]);
        if (geometryKey !== key) {
          geometryKey = key;
          rig.setConfig({ ...appearance, name, title }, preview?.agentColor
            ? { trim: AGENT_UNIFORM.trim, idColor: new THREE.Color(preview.agentColor).getHex() }
            : {});
        }
        if (previous?.pose !== preview?.pose) time = 0;
        previous = preview;
      }
      const pose = preview?.pose ?? 'stand';
      turntable.rotation.y = preview?.angle ?? 0.34;
      furniture.visible = pose === 'type';
      if (!reducedMotion) time += dt;
      else time = 0;
      rig.resetPose();
      if (pose === 'walk') {
        poseWalk(rig, time * 9 + 0.6);
      } else if (pose === 'type') {
        const seat = SEAT_CALIB.desk;
        poseSit(rig, { ...seat, top: seat.top / rig.scale }, 1);
        for (const side of ['L', 'R'] as const) {
          const lift = reducedMotion ? 0 : 0.012 * Math.max(0, Math.sin(time * 16 + (side === 'L' ? 0 : 1.6)));
          solveArm(rig, side, hand.set(side === 'L' ? 0.13 : -0.13, (0.795 + lift) / rig.scale, 0.37 / rig.scale), POLE[side]);
          wrist(rig, side, 0.25);
        }
      } else {
        poseStand(rig, Math.sin(time * 1.6) * 0.004);
      }
      renderer.render(scene, camera);
    },
    dispose() {
      rig.dispose();
      platform.geometry.dispose();
      platform.material.dispose();
      rim.geometry.dispose();
      rim.material.dispose();
      furniture.traverse((object) => {
        if (object instanceof THREE.Mesh) object.geometry.dispose();
      });
      wood.dispose();
      metal.dispose();
      texture.dispose();
    },
  };
}
