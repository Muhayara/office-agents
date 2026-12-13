import * as THREE from 'three';
import { AVATAR_SEPARATION, visitorStepFraction, type BuildingNav } from '@office/world';
import { describe, expect, it } from 'vitest';
import { FloorCollision } from '../floorCollision';
import { clearRouteSegment, detourExplorerRoute, nearOccupiedExplorerGoal, planExplorerRoute } from './explorerRoute';

describe('Ketuk lantai', () => {
  it('memilih belokan dengan jarak bebas dari sudut rak', () => {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(1, 1.8, 2), new THREE.MeshBasicMaterial());
    rack.position.y = 0.9;
    const grid = new FloorCollision([{ minX: -2, maxX: 2, minZ: -2, maxZ: 2 }]);
    grid.bake(rack);
    const start = { x: 0.65, z: -1.55 }, goal = { x: 0.65, z: 1.55 };
    const narrow = [start, { x: 0.82, z: -1.3 }, { x: 0.82, z: 1.3 }, goal];
    const nav: BuildingNav = { path: () => narrow, roomAt: () => 'server' };
    expect(narrow.slice(1).every((p, i) => clearRouteSegment(grid, narrow[i]!, p))).toBe(true);
    const path = planExplorerRoute(nav, grid, start, goal);
    expect(path.at(-1)).toEqual(goal);
    expect(path.every((p, i) => clearRouteSegment(grid, i ? path[i - 1]! : start, p, 0.295))).toBe(true);
    rack.geometry.dispose();
    rack.material.dispose();
  });

  it('menerima pendekatan ke titik yang sedang dipakai agen jika jalur ke titik itu terbuka', () => {
    const grid = new FloorCollision();
    const start = { x: 0, z: 0 }, goal = { x: 0, z: 0.6 };
    grid.agents = [goal];
    expect(nearOccupiedExplorerGoal(grid, start, goal)).toBe(true);
    grid.restricted = [{ minX: -1, maxX: 1, minZ: 0.46, maxZ: 1 }];
    expect(nearOccupiedExplorerGoal(grid, start, goal)).toBe(false);
  });

  it('mencari jalan mengitari perabot dan menolak tujuan di ruang terkunci', () => {
    const room = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.8, 1.8), new THREE.MeshBasicMaterial());
    wall.position.y = 0.9;
    room.add(wall);
    const grid = new FloorCollision([{ minX: -2, maxX: 2, minZ: -2, maxZ: 2 }]);
    grid.bake(room);
    const start = { x: -1.25, z: 0 }, goal = { x: 1.25, z: 0 };
    const nav: BuildingNav = { path: () => [start, goal], roomAt: () => 'room' };
    const path = planExplorerRoute(nav, grid, start, goal);
    expect(path.length).toBeGreaterThan(1);
    expect(path.at(-1)).toEqual(goal);
    expect(path.every((p, i) => clearRouteSegment(grid, i ? path[i - 1]! : start, p))).toBe(true);
    grid.restricted = [{ minX: 0.5, maxX: 2, minZ: -2, maxZ: 2 }];
    expect(planExplorerRoute(nav, grid, start, goal)).toEqual([]);
  });
});

it('menyambungkan rute melalui sisi agen yang menghalangi tikungan Jalan Utama', () => {
  const collision = new FloorCollision([{ minX: 10, maxX: 24, minZ: 5, maxZ: 7.4 }]);
  const visitor = { x: 16, z: 6.7076 };
  const agent = { x: 16, z: 6.1975 };
  const goal = { x: 20, z: 6.2 };
  const route = [{ x: 16, z: 6.2 }, goal];
  collision.agents = [agent];

  const detour = detourExplorerRoute(collision, visitor, route);
  expect(detour?.at(-1)).toEqual(goal);
  expect(detour).toBeDefined();
  expect(detour).not.toBeNull();
  for (const [i, point] of detour!.entries()) {
    const previous = i === 0 ? visitor : detour![i - 1]!;
    expect(visitorStepFraction(previous, point, agent, AVATAR_SEPARATION)).toBe(1);
    expect(clearRouteSegment(collision, previous, point)).toBe(true);
  }
});
