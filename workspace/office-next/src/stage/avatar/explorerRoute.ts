import { AVATAR_RADIUS, AVATAR_SEPARATION, visitorStepFraction, type BuildingNav, type Pt } from '@office/world';
import { FLOOR_GRID_BOUNDS, type FloorCollision } from '../floorCollision';

export function clearRouteSegment(collision: FloorCollision, from: Pt, to: Pt, radius = AVATAR_RADIUS) {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.05);
  let previous = from;
  for (let i = 1; i <= steps; i++) {
    const x = from.x + (to.x - from.x) * i / steps;
    const z = from.z + (to.z - from.z) * i / steps;
    if (!collision.clearTerrain(x, z, radius, previous)) return false;
    previous = { x, z };
  }
  return true;
}

/** Titik interaksi bersama masih bisa dicapai dari sisi agen yang sedang memakainya. */
export function nearOccupiedExplorerGoal(collision: FloorCollision, from: Pt, goal: Pt) {
  if (Math.hypot(goal.x - from.x, goal.z - from.z) > AVATAR_SEPARATION + 0.18) return false;
  return collision.agents.some(agent => Math.hypot(goal.x - agent.x, goal.z - agent.z) < AVATAR_SEPARATION)
    && clearRouteSegment(collision, from, goal);
}

/** Sambung kembali rute dari sisi agen yang menghalangi, tanpa mencari ulang seluruh lantai. */
export function detourExplorerRoute(collision: FloorCollision, from: Pt, route: readonly Pt[]): Pt[] | null {
  const first = route[0];
  if (!first) return null;
  const separation = AVATAR_SEPARATION + 0.02;
  const agents = collision.agents.filter(agent => Math.hypot(agent.x - from.x, agent.z - from.z) < 4);
  const blocker = agents.find(agent => Math.hypot(agent.x - from.x, agent.z - from.z) < 1.15
    && visitorStepFraction(from, first, agent, separation) < 1);
  if (!blocker) return null;

  const clear = (a: Pt, b: Pt) => agents.every(agent => visitorStepFraction(a, b, agent, separation) === 1)
    && clearRouteSegment(collision, a, b);
  const dx = first.x - from.x, dz = first.z - from.z;
  const firstLength = Math.hypot(dx, dz);
  const blockerAlong = ((blocker.x - from.x) * dx + (blocker.z - from.z) * dz) / firstLength;
  // Kembali ke rute di depan penghalang supaya penjelajah tidak mengulang tikungan yang sama.
  const minimumProgress = Math.max(0, Math.min(firstLength, blockerAlong)) + 0.55;
  const nodes: Array<{ point: Pt; remaining?: Pt[] }> = [{ point: from }];
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const point = { x: blocker.x + Math.cos(angle) * 0.72, z: blocker.z + Math.sin(angle) * 0.72 };
    if (collision.clearTerrain(point.x, point.z)) nodes.push({ point });
  }
  let start = from, budget = 2.8;
  for (let i = 0; i < route.length && budget > 0; i++) {
    const end = route[i]!;
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    const limit = Math.min(length, budget);
    const samples = Math.ceil(limit / 0.25);
    for (let j = 1; j <= samples; j++) {
      const t = (j / samples) * (limit / length);
      const point = { x: start.x + (end.x - start.x) * t, z: start.z + (end.z - start.z) * t };
      if (2.8 - budget + t * length < minimumProgress || Math.hypot(point.x - blocker.x, point.z - blocker.z) < 0.66
        || !collision.clearTerrain(point.x, point.z)
        || agents.some(agent => Math.hypot(point.x - agent.x, point.z - agent.z) < separation)) continue;
      nodes.push({ point, remaining: route.slice(t === 1 ? i + 1 : i) });
    }
    budget -= length;
    start = end;
  }

  const previous = new Map<number, number>([[0, -1]]);
  const queue = [0];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const index = queue[cursor]!;
    const node = nodes[index]!;
    if (node.remaining) {
      const path: Pt[] = [];
      for (let i = index; i !== 0; i = previous.get(i)!) path.push(nodes[i]!.point);
      return [...path.reverse(), ...node.remaining];
    }
    for (let i = 1; i < nodes.length; i++) {
      if (previous.has(i) || !clear(node.point, nodes[i]!.point)) continue;
      previous.set(i, index);
      queue.push(i);
    }
  }
  return null;
}

/** Gunakan graf ruangan, lalu cari jalur di grid jika titik rute agen terhalang perabot. */
export function planExplorerRoute(nav: BuildingNav, collision: FloorCollision, from: Pt, goal: Pt): Pt[] {
  if (!collision.clearTerrain(goal.x, goal.z)) return [];
  // Sisakan ruang untuk belokan dan langkah X/Z di sisi rak, kusen, atau perabot.
  const padded = AVATAR_RADIUS + 0.045;
  if (collision.clearTerrain(from.x, from.z, padded) && collision.clearTerrain(goal.x, goal.z, padded)) {
    const path = searchRoute(nav, collision, from, goal, padded);
    if (path.length) return path;
  }
  return searchRoute(nav, collision, from, goal, AVATAR_RADIUS);
}

function searchRoute(nav: BuildingNav, collision: FloorCollision, from: Pt, goal: Pt, radius: number): Pt[] {
  const clear = (a: Pt, b: Pt) => clearRouteSegment(collision, a, b, radius);
  if (clear(from, goal)) return [goal];
  const route = nav.path(from, goal);
  if (route.length > 1 && route.slice(1).every((point, i) => clear(route[i]!, point))) return route.slice(1);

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
    if (Math.hypot(goal.x - pos.x, goal.z - pos.z) <= step * 1.5 && clear(pos, goal)) {
      const path = [goal];
      for (let k = i; k !== start; k = previous[k]!) path.push(at(k));
      path.reverse();
      // Rapikan tangga grid selama garis langsung masih menyisakan ruang untuk avatar.
      const compact: Pt[] = [];
      let anchor = from;
      for (let j = 0; j < path.length; j++) {
        const point = path[j]!;
        if (j === path.length - 1 || !clear(anchor, path[j + 1]!)) {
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
      if (!collision.clearTerrain(point.x, point.z, radius)) { visited[next] = 1; continue; }
      if (!clear(pos, point)) continue;
      previous[next] = i;
      queue.push(next);
    }
  }
  return [];
}
