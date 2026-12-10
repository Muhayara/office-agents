// Di konsol Vite setelah GLB termuat:
// (await import('/scripts/check-floor-routes.mjs')).checkFloorRoutes()
export function checkFloorRoutes(debug = window.__officeStageDebug) {
  const { collision, zones, spawn, pending, tickDoors } = debug.collisionMap();
  const [loaded, total] = debug.perf().loadedGlbs.split('/');
  if (pending || loaded !== total) throw new Error('Tunggu seluruh model dan grid selesai dimuat.');
  const previousAgents = collision.agents;
  const previousRestrictions = collision.restricted;
  // Skenario dasar yang dapat diulang: tanpa agen di jalur, Boardroom dan Studio tersedia.
  collision.agents = [];
  collision.restricted = [zones.server, zones.manager];
  try {
    const sensors = ['lobby', 'garden', 'focus', 'access', 'server', 'board', 'studio'].map(name => {
      const room = zones[name];
      return { x: (room.minX + room.maxX) / 2, z: name === 'board' || name === 'studio' ? room.maxZ : room.minZ };
    });
    tickDoors(2, sensors);
    const width = 380, height = 184, step = 0.1;
    const point = i => ({ x: -7 + (i % width + 0.5) * step, z: -5 + (Math.floor(i / width) + 0.5) * step });
    const start = Math.floor((spawn.x + 7) / step) + width * Math.floor((spawn.z + 5) / step);
    if (!collision.clear(spawn.x, spawn.z)) throw new Error('Spawn terhalang.');
    const queue = [start];
    const parents = new Int32Array(width * height).fill(-1);
    parents[start] = start;
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k];
      for (const delta of [-1, 1, -width, width]) {
        const j = i + delta;
        if (j < 0 || j >= parents.length || parents[j] !== -1) continue;
        const from = point(i), to = point(j);
        if (!collision.clear(to.x, to.z, 0.26, from)) continue;
        collision.move(from, to.x - from.x, to.z - from.z);
        if (Math.hypot(from.x - to.x, from.z - to.z) > 0.001) continue;
        parents[j] = i;
        queue.push(j);
      }
    }
    const walked = {};
    for (const [name, room] of Object.entries(zones)) {
      if (name === 'server' || name === 'manager') continue;
      let goal = -1, best = Infinity;
      for (const i of queue) {
        const p = point(i);
        if (p.x < room.minX + 0.6 || p.x > room.maxX - 0.6 || p.z < room.minZ + 0.6 || p.z > room.maxZ - 0.6) continue;
        const d = Math.hypot(p.x - (room.minX + room.maxX) / 2, p.z - (room.minZ + room.maxZ) / 2);
        if (d < best) { goal = i; best = d; }
      }
      if (goal < 0) throw new Error('Ruang terputus: ' + name);
      const path = [];
      for (let i = goal; i !== start; i = parents[i]) path.push(point(i));
      path.push(point(start));
      tickDoors(3, []);
      const p = { x: spawn.x, z: spawn.z };
      for (const waypoint of path.reverse()) {
        for (let t = 0; t < 80; t++) {
          tickDoors(1 / 30, [p]);
          const dx = waypoint.x - p.x, dz = waypoint.z - p.z;
          const scale = Math.min(1, 1.4 / 30 / Math.max(0.001, Math.hypot(dx, dz)));
          collision.move(p, dx * scale, dz * scale);
          if (Math.hypot(p.x - waypoint.x, p.z - waypoint.z) < 0.001) break;
          if (t === 79) throw new Error('Pemain tersangkut ke ' + name + ' di ' + JSON.stringify(p));
        }
      }
      walked[name] = Math.round(path.length * step * 10) / 10;
    }
    return walked;
  } finally {
    tickDoors(3, []);
    collision.agents = previousAgents;
    collision.restricted = previousRestrictions;
  }
}
