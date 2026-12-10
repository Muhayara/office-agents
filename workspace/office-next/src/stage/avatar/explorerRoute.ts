import { AVATAR_RADIUS, type BuildingNav, type Pt } from '@office/world';
import { FLOOR_GRID_BOUNDS, type FloorCollision } from '../floorCollision';

export function clearRouteSegment(collision: FloorCollision, from: Pt, to: Pt) {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.05);
  let previous = from;
  for (let i = 1; i <= steps; i++) {
    const x = from.x + (to.x - from.x) * i / steps;
    const z = from.z + (to.z - from.z) * i / steps;
    if (!collision.clearTerrain(x, z, AVATAR_RADIUS, previous)) return false;
    previous = { x, z };
  }
  return true;
}

/** Gunakan graf ruangan, lalu cari jalur di grid jika titik rute agen terhalang perabot. */
export function planExplorerRoute(nav: BuildingNav, collision: FloorCollision, from: Pt, goal: Pt): Pt[] {
  if (!collision.clearTerrain(goal.x, goal.z)) return [];
  if (clearRouteSegment(collision, from, goal)) return [goal];
  const route = nav.path(from, goal);
  if (route.slice(1).every((point, i) => clearRouteSegment(collision, route[i]!, point))) return route.slice(1);

  const step = 0.15;
  const bounds = FLOOR_GRID_BOUNDS;
  const width = Math.floor(bounds.width / step) + 1;
  const height = Math.floor(bounds.depth / step) + 1;
  const index = (p: Pt) => Math.round((p.x - bounds.x) / step) + width * Math.round((p.z - bounds.z) / step);
  const at = (i: number): Pt => i === start ? from : { x: bounds.x + (i % width) * step, z: bounds.z + Math.floor(i / width) * step };
  const start = index(from);
  const queue = [start];
  const previous = new Int32Array(width * height).fill(-1);
  previous[start] = start;
  const visited = new Uint8Array(width * height);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const i = queue[cursor]!;
    const pos = at(i);
    if (Math.hypot(goal.x - pos.x, goal.z - pos.z) <= step * 1.5 && clearRouteSegment(collision, pos, goal)) {
      const path = [goal];
      for (let k = i; k !== start; k = previous[k]!) path.push(at(k));
      path.reverse();
      // Rapikan tangga grid selama garis langsung masih menyisakan ruang untuk avatar.
      const compact: Pt[] = [];
      let anchor = from;
      for (let j = 0; j < path.length; j++) {
        const point = path[j]!;
        if (j === path.length - 1 || !clearRouteSegment(collision, anchor, path[j + 1]!)) {
          compact.push(point);
          anchor = point;
        }
      }
      return compact;
    }
    const neighbors = [
      i % width > 0 ? i - 1 : -1,
      i % width < width - 1 ? i + 1 : -1,
      i - width, i + width,
    ];
    for (const next of neighbors) {
      if (next < 0 || next >= previous.length || previous[next] !== -1 || visited[next]) continue;
      const point = at(next);
      if (!collision.clearTerrain(point.x, point.z)) { visited[next] = 1; continue; }
      if (!clearRouteSegment(collision, pos, point)) continue;
      previous[next] = i;
      queue.push(next);
    }
  }
  return [];
}
