import type { AgentFrame, Pt } from '@office/world';
import type { FloorCollision } from '../floorCollision';
import { type Emitter, type OfficeAudio, type Sound } from './officeAudio';

type Footstep = { point: Pt; distance: number };

export class SceneAudio {
  private steps = new Map<string, Footstep>();
  private doors = new WeakMap<object, { open: number; direction: number }>();
  private lift = false;
  private meeting = false;
  private mixAt = 0;

  constructor(
    private readonly audio: OfficeAudio,
    private readonly collision: FloorCollision,
    private readonly roomAt: (point: Pt) => string,
    private readonly readers: ReadonlySet<object>,
    private readonly locations: { fountain: Pt; server: Pt; coffee: Pt; lift: Pt; board: Pt },
  ) {}

  update(input: {
    time: number; listener?: Pt; right: Pt; player?: Pt; agents: readonly AgentFrame[];
    brewing: boolean; lift: boolean; meeting: boolean; overview: boolean;
  }) {
    const { audio, locations } = this;
    const listener = input.listener;
    audio.setListener(listener ? { point: listener, right: input.right, blocked: (a, b) => this.collision.opaqueBetween(a, b) } : undefined);
    for (const door of this.collision.doorSources) {
      const open = door.open();
      const last = this.doors.get(door);
      const direction = last ? Math.sign(open - last.open) : 0;
      if (last && direction && direction !== last.direction) {
        if (door.leaves.length > 1) audio.play('door', 0.38, door.point);
        const playerNear = input.player && Math.hypot(input.player.x - door.point.x, input.player.z - door.point.z) < 1.8;
        if (direction > 0 && this.readers.has(door.group) && !playerNear) audio.play('granted', 0.3, door.point);
      }
      this.doors.set(door, { open, direction });
    }
    if (input.lift && !this.lift) audio.play('lift', 0.45, locations.lift);
    if (input.meeting && !this.meeting) {
      if (listener) audio.play('meeting', 0.5, locations.board);
      else if (input.overview) audio.play('meeting', 0.2);
    }
    this.lift = input.lift;
    this.meeting = input.meeting;

    if (input.player) {
      this.footstep('visitor', input.player, 0.62);
      for (const agent of input.agents) {
        if (agent.vis && agent.state.startsWith('walk_')) {
          this.footstep(agent.id, { x: agent.x, z: agent.z }, 0.24);
        } else this.steps.delete(agent.id);
      }
    } else this.steps.clear();

    if (!listener || !audio.playing || input.time < this.mixAt) return;
    this.mixAt = input.time + 0.08;
    const room = this.roomAt(listener);
    const emitters: Emitter[] = [{ id: 'fountain', sound: 'water', point: locations.fountain, gain: 0.43, range: 7 }];
    if (room === 'server') emitters.push({ id: 'server', sound: 'server', point: locations.server, gain: 0.34 });
    if (input.brewing || input.agents.some(agent => agent.vis && agent.state === 'brewing')) {
      emitters.push({ id: 'espresso', sound: 'espresso', point: locations.coffee, gain: 0.5 });
    }
    for (const agent of input.agents) {
      const point = { x: agent.x, z: agent.z };
      if (!agent.vis || Math.hypot(point.x - listener.x, point.z - listener.z) >= 4) continue;
      const agentRoom = this.roomAt(point);
      if ((agent.state === 'working' && ['main', 'manager'].includes(agentRoom))
        || (agent.pose === 'type' && ['focus', 'server', 'studio'].includes(agentRoom))) {
        emitters.push({ id: 'typing:' + agent.id, sound: 'typing', point, gain: 0.23, range: 4 });
      }
    }
    audio.syncLoops(emitters);
  }

  private footstep(id: string, point: Pt, gain: number) {
    const last = this.steps.get(id);
    const step = last ? Math.hypot(point.x - last.point.x, point.z - last.point.z) : 0;
    let distance = step > 0.45 ? 0 : (last?.distance ?? 0) + step;
    if (distance >= 0.63) {
      const room = this.roomAt(point);
      const sound: Sound = room === 'garden' ? 'gravel' : ['main', 'manager', 'lounge', 'focus', 'studio', 'boardroom'].includes(room) ? 'carpet' : 'marble';
      this.audio.play(sound, gain, point);
      distance %= 0.63;
    }
    this.steps.set(id, { point: { x: point.x, z: point.z }, distance });
  }
}
