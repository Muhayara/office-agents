import { describe, expect, it } from 'vitest';
import { AGENT_3D_POSITIONS, ROOM_BOARDROOM } from './layout';
import { WorldSim, type WorldAgentInfo, type WorldFrame } from './sim';
import { PUBLIC_MEETING_TOPIC, PUBLIC_REDACTED_LINES, WorldEncoder, decodeAgent, type FrameMsg } from './wire';
import { worldEventsFrom } from './events';

const AGENTS: WorldAgentInfo[] = Object.keys(AGENT_3D_POSITIONS).map((id) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), title: 'Agen' }));

function run(sim: WorldSim, seconds: number, dt = 0.05, each?: (f: WorldFrame) => void) {
  for (let s = 0; s < seconds; s += dt) {
    sim.step(dt);
    if (each) each(sim.frame());
  }
}

const inBoardroom = (x: number, z: number) => Math.abs(x - ROOM_BOARDROOM.origin.x) <= 4 && Math.abs(z - ROOM_BOARDROOM.origin.z) <= 4;

describe('@office/world WorldSim (F2)', () => {
  it('deterministik: seed + input sama → posisi & keadaan identik; seed lain → berbeda', () => {
    const a = new WorldSim({ agents: AGENTS, seed: 42, live: false });
    const b = new WorldSim({ agents: AGENTS, seed: 42, live: false });
    const c = new WorldSim({ agents: AGENTS, seed: 7, live: false });
    run(a, 300); run(b, 300); run(c, 300);
    expect(JSON.stringify(a.frame())).toBe(JSON.stringify(b.frame()));
    expect(JSON.stringify(a.frame().agents)).not.toBe(JSON.stringify(c.frame().agents));
  });

  it('demo 640 dtk: semua agen hadir dari Lobi, rutinitas berjalan, posisi selalu terhingga', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 1, live: false });
    const seen = new Set<string>();
    const kinds = new Set<string>();
    run(sim, 640, 0.05, (f) => {
      for (const ag of f.agents) {
        seen.add(ag.state);
        if (ag.pose) kinds.add(ag.pose);
        expect(Number.isFinite(ag.x) && Number.isFinite(ag.z) && Number.isFinite(ag.rotY)).toBe(true);
      }
    });
    for (const st of ['walk_in_from_lobby', 'working', 'brewing', 'errand_stay', 'walk_to_errand']) expect(seen.has(st)).toBe(true);
    expect(kinds.size).toBeGreaterThanOrEqual(3);
    expect(sim.frame().agents.every((a) => a.vis || a.state === 'away')).toBe(true);
  });

  it('rapat: semua agen hadir duduk di Boardroom, sesi, lalu bubar dan kembali ke meja', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 3, live: true });
    for (const ag of AGENTS) sim.setStatus(ag.id, 'idle');
    run(sim, 2);
    sim.handleEvent({ kind: 'meeting', host: 'raka', text: '/rapat Evaluasi sprint rahasia' });
    let session = false, maxSeated = 0;
    run(sim, 60, 0.05, (f) => {
      if (f.props.meeting?.phase === 'session') session = true;
      maxSeated = Math.max(maxSeated, f.agents.filter((a) => a.state === 'in_meeting' && inBoardroom(a.x, a.z)).length);
    });
    expect(session).toBe(true);
    expect(maxSeated).toBe(AGENTS.length);
    run(sim, 60);
    expect(sim.frame().props.meeting).toBeNull();
    expect(sim.frame().agents.filter((a) => a.state === 'in_meeting')).toHaveLength(0);
  });

  it('antrean kopi tertib & door mutex: tidak pernah dua agen melewati pintu rapat dalam 0,8 dtk', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 5, live: false, arriveFromLobby: false });
    run(sim, 1);
    expect(sim.debug.coffee('sari')).toBe(true);
    expect(sim.debug.coffee('dimas')).toBe(true);
    expect(sim.debug.coffee('bima')).toBe(true);
    expect(sim.debug.pantryState().queue).toEqual(['sari', 'dimas', 'bima']);
    sim.debug.meeting('raka', 'Uji mutex');
    // Hitung agen yang melewati garis pintu rapat (z = origin + 4) dari luar ke dalam.
    const lastZ = new Map<string, number>();
    const crossings: number[] = [];
    run(sim, 40, 0.02, (f) => {
      for (const a of f.agents) {
        const prev = lastZ.get(a.id);
        const doorZ = ROOM_BOARDROOM.origin.z + 4.0;
        if (prev !== undefined && prev > doorZ && a.z <= doorZ && Math.abs(a.x - ROOM_BOARDROOM.origin.x) < 1.2) crossings.push(f.time);
        lastZ.set(a.id, a.z);
      }
    });
    expect(crossings.length).toBeGreaterThan(3);
    crossings.sort((a, b) => a - b);
    for (let i = 1; i < crossings.length; i++) expect(crossings[i]! - crossings[i - 1]!).toBeGreaterThanOrEqual(0.75);
  });

  it('live: offline → pulang ke Lobi & hilang; online → datang lagi; ucapan asli ditandai real', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 9, live: true });
    for (const ag of AGENTS) sim.setStatus(ag.id, ag.id === 'satria' ? 'offline' : 'working');
    run(sim, 1);
    expect(sim.frame().agents.find((a) => a.id === 'satria')!.state).toBe('away');
    sim.setStatus('satria', 'idle');
    run(sim, 0.2);
    expect(sim.frame().agents.find((a) => a.id === 'satria')!.state).toBe('walk_in_from_lobby');
    sim.handleEvent({ kind: 'say', agentId: 'bima', text: 'Token rahasia ada di file X' });
    const bima = sim.frame().agents.find((a) => a.id === 'bima')!;
    expect(bima.bubble).toContain('Token rahasia');
    expect(bima.bubbleReal).toBe(true);
  });

  it('agen mengosongkan pintu Ruang Kerja dan melanjutkan perjalanan ketika pemain lewat', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 7, live: true });
    sim.setStatus('bima', 'working');
    run(sim, 1);
    const bima = () => sim.frame().agents.find(a => a.id === 'bima')!;
    const visitor = { x: 3.25, z: 5.15 };
    sim.setVisitors([visitor]);
    sim.setStatus('bima', 'offline');
    let yielded = false;
    run(sim, 20, 0.05, () => {
      const agent = bima();
      if (!agent.vis) return;
      expect(Math.hypot(agent.x - visitor.x, agent.z - visitor.z)).toBeGreaterThanOrEqual(0.5);
      if (agent.gateWait && agent.x > 4.8 && agent.z < 4.3) yielded = true;
    });
    expect(yielded).toBe(true);
    expect(bima().state).toBe('walk_out_to_lobby');

    sim.setVisitors([{ x: 3.25, z: 2.6 }]);
    run(sim, 20);
    expect(bima().state).toBe('away');
  });

  it('agen dari Lobi menjauh sebelum menyamping di Jalan Utama saat pemain mendekati pintu timur', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 7, live: true });
    sim.setStatus('bima', 'working');
    run(sim, 1);
    sim.debug.arrive('bima');

    const visitor = { x: 3.25, z: 6.665 };
    sim.setVisitors([visitor]);
    const bima = () => sim.frame().agents.find(a => a.id === 'bima')!;
    run(sim, 15, 0.05, () => {
      expect(Math.hypot(bima().x - visitor.x, bima().z - visitor.z)).toBeGreaterThanOrEqual(0.5);
    });
    expect(bima()).toMatchObject({ gateWait: true, state: 'walk_in_from_lobby' });
    expect(bima().x).toBeGreaterThan(4.8);
    expect(bima().z).toBeLessThan(6.2);

    const waiting = bima();
    sim.setVisitors([{ x: 0, z: 1 }]);
    run(sim, 0.6);
    expect(bima().gateWait).toBe(false);
    expect(Math.hypot(bima().x - waiting.x, bima().z - waiting.z)).toBeGreaterThan(1);
  });

  it('Bima memberi jalan kepada pengunjung yang pulang lewat tengah Jalan Utama', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 17, live: true });
    for (const agent of AGENTS) sim.setStatus(agent.id, 'working');
    sim.step(0.05);
    sim.setStatus('bima', 'idle');
    expect(sim.debug.lounge('bima')).toBe(true);
    const bima = () => sim.frame().agents.find(agent => agent.id === 'bima')!;
    let visitor = { x: 4.19, z: 6.2 };
    sim.setVisitors([visitor]);
    run(sim, 9, 0.05, () => {
      expect(Math.hypot(bima().x - visitor.x, bima().z - visitor.z)).toBeGreaterThanOrEqual(0.5 - 1e-9);
    });
    expect(bima().gateWait).toBe(true);
    expect(Math.abs(bima().z - visitor.z)).toBeGreaterThan(0.6);

    run(sim, 5, 0.05, () => {
      visitor = sim.acceptVisitor(visitor, { x: Math.max(1.5, visitor.x - 0.1), z: 6.2 })!;
      sim.setVisitors([visitor]);
      expect(Math.hypot(bima().x - visitor.x, bima().z - visitor.z)).toBeGreaterThanOrEqual(0.5 - 1e-9);
    });
    expect(visitor).toEqual({ x: 1.5, z: 6.2 });
    expect(bima().gateWait).toBe(false);
    expect(bima().x).toBeGreaterThan(8);
  });

  it('agen yang keluar Pantry menepi agar pengunjung bisa masuk pada percobaan pertama', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 17, live: true });
    for (const agent of AGENTS) sim.setStatus(agent.id, 'working');
    sim.step(0.05);
    sim.setStatus('bima', 'idle');
    expect(sim.debug.coffee('bima')).toBe(true);
    const bima = () => sim.frame().agents.find(agent => agent.id === 'bima')!;
    const atDoor = () => bima().state === 'walk_from_trash' && bima().z < 8.2 && bima().z > 7.7;
    for (let i = 0; i < 1200 && !atDoor(); i++) sim.step(0.05);
    expect(atDoor()).toBe(true);

    let visitor = { x: 6.5, z: 7.02 };
    sim.setVisitors([visitor]);
    run(sim, 1.2);
    expect(bima().gateWait).toBe(true);
    expect(Math.abs(bima().x - visitor.x)).toBeGreaterThan(0.65);
    run(sim, 4, 0.05, () => {
      visitor = sim.acceptVisitor(visitor, { x: 6.5, z: Math.min(10.2, visitor.z + 0.08) })!;
      sim.setVisitors([visitor]);
      expect(Math.hypot(bima().x - visitor.x, bima().z - visitor.z)).toBeGreaterThanOrEqual(0.5 - 1e-9);
    });
    expect(visitor.z).toBe(10.2);
    expect(bima().z).toBeLessThan(7.4);
  });

  it('agen yang berbelok masuk Access Hub menunggu pengunjung keluar ke Jalan Utama', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 17, live: true });
    for (const agent of AGENTS) sim.setStatus(agent.id, 'working');
    sim.step(0.05);
    sim.setStatus('fajar', 'idle');
    expect(sim.debug.access('fajar')).toBe(true);
    const fajar = () => sim.frame().agents.find(agent => agent.id === 'fajar')!;
    let visitor = { x: 29, z: 6.7071 };
    sim.setVisitors([visitor]);
    for (let i = 0; i < 1600 && !fajar().gateWait; i++) sim.step(0.05);
    expect(fajar()).toMatchObject({ gateWait: true, state: 'walk_to_errand' });
    expect(fajar().x).toBeGreaterThan(29.7);

    run(sim, 4, 0.05, () => {
      const target = visitor.z > 6.2 ? { x: 29, z: Math.max(6.2, visitor.z - 0.08) }
        : { x: Math.max(26, visitor.x - 0.08), z: 6.2 };
      visitor = sim.acceptVisitor(visitor, target)!;
      sim.setVisitors([visitor]);
      expect(Math.hypot(fajar().x - visitor.x, fajar().z - visitor.z)).toBeGreaterThanOrEqual(0.5 - 1e-9);
    });
    expect(visitor).toEqual({ x: 26, z: 6.2 });
    expect(fajar().z).toBeGreaterThan(7.4);
  });

  it('kursi pengunjung memakai okupansi yang sama dan tersedia lagi setelah dilepas', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 7, live: true });
    const approach = sim.spots.sofa[0]!.approach;
    const action = { kind: 'sit', seat: 'sofa:0' } as const;
    expect(sim.interactVisitor('visitor:1', approach, action)).toEqual({ kind: 'sitting', seat: 'sofa:0' });
    expect(sim.debug.errandState().sofa[0]).toBe('visitor:1');
    expect(sim.interactVisitor('visitor:2', approach, action)).toEqual({ kind: 'unavailable' });
    sim.releaseVisitorActivity('visitor:1');
    expect(sim.interactVisitor('visitor:2', approach, action)).toEqual({ kind: 'sitting', seat: 'sofa:0' });
  });

  it('kopi pengunjung menunggu antrean agen dan membebaskan slot setelah menyeduh', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 7, live: true });
    sim.setStatus('bima', 'idle');
    run(sim, 1);
    expect(sim.debug.coffee('bima')).toBe(true);
    const head = sim.spots.coffeeQueue[0]!;
    expect(sim.interactVisitor('visitor:1', head, { kind: 'coffee' })).toEqual({ kind: 'queue', place: 2 });
    expect(sim.debug.pantryState().queue).toEqual(['bima', 'visitor:1']);
    run(sim, 2.5);
    expect(sim.visitorActivity('visitor:1').kind).toBe('queue');
    const states = new Set<string>();
    run(sim, 45, 0.05, () => states.add(sim.visitorActivity('visitor:1').kind));
    expect(states.has('brewing')).toBe(true);
    expect(sim.visitorActivity('visitor:1').kind).toBe('coffee');
    expect(sim.debug.pantryState().queue).not.toContain('visitor:1');
  });

  it('pengunjung dapat menyeduh dari jarak prompt di depan mesin kopi', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 7, live: true });
    const head = sim.spots.coffeeQueue[0]!;
    const position = { x: head.x + 0.35, z: head.z - 0.85 };
    expect(sim.interactVisitor('visitor:1', position, { kind: 'coffee' }).kind).toBe('queue');
    run(sim, 0.1);
    expect(sim.visitorActivity('visitor:1').kind).toBe('brewing');
    run(sim, 2.5);
    expect(sim.visitorActivity('visitor:1').kind).toBe('coffee');
  });

  it('kedua sisi bangku Garden berbagi satu reservasi', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 7, live: true });
    const seat = sim.spots.garden[1]!;
    const rear = { x: seat.spot.x, z: seat.spot.z - 0.9 };
    const action = { kind: 'sit', seat: 'garden:1' } as const;
    expect(sim.interactVisitor('visitor:1', rear, action).kind).toBe('sitting');
    expect(sim.interactVisitor('visitor:2', seat.approach, action).kind).toBe('unavailable');
    sim.releaseVisitorActivity('visitor:1');
    expect(sim.interactVisitor('visitor:2', seat.approach, action).kind).toBe('sitting');
  });

  it('langkah pemain yang terlambat tidak dapat melewati agen di server', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 7, live: true });
    const agent = sim.frame().agents.find(a => a.id === 'bima')!;
    const from = { x: agent.x - 0.8, z: agent.z };
    const target = { x: agent.x + 1, z: agent.z };
    const accepted = sim.acceptVisitor(from, target)!;
    expect(accepted.x).toBeCloseTo(agent.x - 0.5, 2);
    expect(sim.acceptVisitor(null, agent)).toBeNull();
    expect(sim.acceptVisitor(accepted, from)).toEqual(from);
  });

  it('kabel: hello + frame delta merekonstruksi posisi; publik tidak menerima ucapan asli / topik rapat', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 11, live: true });
    for (const ag of AGENTS) sim.setStatus(ag.id, 'idle');
    const enc = new WorldEncoder(AGENTS);
    const hello = enc.hello(sim.frame(), 0, 'public');
    const state = hello.a.map(decodeAgent);
    sim.handleEvent({ kind: 'say', agentId: 'raka', text: 'Isi repo: kunci API xyz' });
    sim.handleEvent({ kind: 'meeting', host: 'raka', text: 'Rencana akuisisi rahasia' });
    const publicTexts: string[] = [], fullTexts: string[] = [];
    let publicTopic = '', fullTopic = '';
    let bytes = 0, msgs = 0;
    for (let i = 0; i < 300; i++) {
      sim.step(0.05);
      if (i % 2 === 1) {
        const out = enc.tick(sim.frame(), i * 50);
        if (out.public) {
          bytes += out.public.length; msgs++;
          const m = JSON.parse(out.public) as FrameMsg;
          for (const r of m.a ?? []) state[r[0]] = decodeAgent(r);
          for (const b of m.b ?? []) publicTexts.push(b[1]);
          if (m.p?.meeting) publicTopic = m.p.meeting.topic;
        }
        if (out.full) {
          const m = JSON.parse(out.full) as FrameMsg;
          for (const b of m.b ?? []) fullTexts.push(b[1]);
          if (m.p?.meeting) fullTopic = m.p.meeting.topic;
        }
      }
    }
    const f = sim.frame();
    f.agents.forEach((a, i) => {
      expect(Math.abs(state[i]!.x - a.x)).toBeLessThan(0.011);
      expect(Math.abs(state[i]!.z - a.z)).toBeLessThan(0.011);
      expect(state[i]!.state).toBe(a.state);
    });
    expect(fullTexts.some((t) => t.includes('kunci API'))).toBe(true);
    expect(publicTexts.some((t) => t.includes('kunci API') || t.includes('akuisisi'))).toBe(false);
    expect(publicTexts.some((t) => (PUBLIC_REDACTED_LINES as readonly string[]).includes(t))).toBe(true);
    expect(fullTopic).toContain('akuisisi');
    expect(publicTopic).toBe(PUBLIC_MEETING_TOPIC);
    // Puncak (10 agen berjalan ke rapat bersamaan): < 4 KB/dtk JSON mentah sebelum permessage-deflate.
    expect(bytes / 15).toBeLessThan(4096);
    expect(msgs).toBeGreaterThan(0);
  });

  it('bandwidth rata-rata rutinitas harian < 2 KB/dtk per penonton (anggaran §5)', () => {
    const sim = new WorldSim({ agents: AGENTS, seed: 21, live: false });
    const enc = new WorldEncoder(AGENTS);
    run(sim, 30);
    let bytes = 0;
    const seconds = 600;
    for (let i = 0; i < seconds * 20; i++) {
      sim.step(0.05);
      if (i % 2 === 1) bytes += enc.tick(sim.frame(), i * 50).public?.length ?? 0;
    }
    expect(bytes / seconds).toBeLessThan(2048);
  });

  it('event server → event dunia (rapat dari /rapat, kunjungan antar-agen, bicara)', () => {
    const ids = new Set(AGENTS.map((a) => a.id));
    const at = new Date().toISOString();
    const msg = (sender: string, recipient: string, body: string, kind = 'chat') => ({
      type: 'message.created' as const, at,
      message: { id: 'm1', sender, recipient, kind, body, meta: {}, createdAt: at },
    });
    expect(worldEventsFrom(msg('ceo', 'all', '/rapat Evaluasi') as never, ids)).toEqual([{ kind: 'meeting', host: 'raka', text: 'Evaluasi' }]);
    expect(worldEventsFrom(msg('bima', 'laras', 'Tolong review', 'review') as never, ids)).toEqual([{ kind: 'visit', from: 'bima', to: 'laras', text: 'Tolong review', carryDoc: true }]);
    expect(worldEventsFrom({ type: 'agent.say', agentId: 'gita', text: 'Halo', emotion: 'neutral', at } as never, ids)).toEqual([{ kind: 'say', agentId: 'gita', text: 'Halo' }]);
    expect(worldEventsFrom({ type: 'agent.say', agentId: 'orang-asing', text: 'x', emotion: 'neutral', at } as never, ids)).toEqual([]);
  });
});
