import * as THREE from 'three';
import type { BuildingNav } from '@office/world';
import { describe, expect, it } from 'vitest';
import { FloorCollision } from '../floorCollision';
import { clearRouteSegment, planExplorerRoute } from './explorerRoute';

describe('Ketuk lantai', () => {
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
