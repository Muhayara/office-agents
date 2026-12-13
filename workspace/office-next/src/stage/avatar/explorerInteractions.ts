import * as THREE from 'three';
import { COFFEE_SERVE_RANGE, INTERACTION_RANGE, visitorSeatAccess, type BuildingNav, type Floor1Spots, type Pt, type VisitorSeat } from '@office/world';
import type { WorldFeed } from '../../state/worldFeed';
import type { FloorCollision } from '../floorCollision';
import type { spawnLobbyExplorer } from './lobbyExplorer';
import { visitorGreeting } from '../officeDialogues';
import { seatCalibAt } from './seats';
import { planExplorerRoute } from './explorerRoute';

export interface ExplorerScreen {
  label: string;
  point: () => THREE.Vector3;
  front: () => THREE.Vector3;
}

type Explorer = ReturnType<typeof spawnLobbyExplorer>;
type Action = { distance: number; label: string } & (
  { kind: 'seat'; seat: VisitorSeat } |
  { kind: 'coffee' } |
  { kind: 'screen'; point: THREE.Vector3 } |
  { kind: 'greet'; agent: string }
);

export class ExplorerInteractions {
  greeting: { agent: string; text: string; until: number } | null = null;
  private screen: Action & { kind: 'screen' } | null = null;
  private coffee = false;
  private previousActivity = 'idle';
  private queuePlace = 0;
  private feedbackUntil = 0;
  private feedback = '';

  constructor(private readonly seats: readonly VisitorSeat[], private readonly spots: Floor1Spots,
    private readonly screens: readonly ExplorerScreen[], private readonly collision: FloorCollision,
    private readonly nav: BuildingNav) {}

  reset() {
    this.greeting = null;
    this.screen = null;
    this.coffee = false;
    this.previousActivity = 'idle';
    this.queuePlace = 0;
    this.feedbackUntil = 0;
  }

  update(player: Explorer, feed: WorldFeed | null, agents: readonly { id: string; name: string; position: Pt }[], time: number) {
    const position = player.rig.group.position;
    const activity = feed?.visitorActivity() ?? { kind: 'idle' };
    const pressed = player.takeInteraction();
    if (activity.kind === 'unavailable' && this.previousActivity !== 'unavailable') {
      this.feedback = 'Kursi atau antrean sedang tidak tersedia';
      this.feedbackUntil = time + 2;
    }
    const joinedQueue = this.previousActivity !== 'queue';
    this.previousActivity = activity.kind;
    if (activity.kind === 'coffee' && !this.coffee) {
      this.coffee = true;
      this.feedback = 'Kopi siap';
      this.feedbackUntil = time + 2;
    }
    player.brew(activity.kind === 'brewing', this.coffee);
    if (this.greeting && time >= this.greeting.until) this.greeting = null;
    if (activity.kind === 'sitting') {
      const seat = this.seats.find(s => s.id === activity.seat);
      if (seat && !player.sitting) {
        const { spot } = visitorSeatAccess(seat, position);
        player.seated(spot, seatCalibAt(seat.kind, spot.x, spot.z, this.spots));
      }
      if (pressed) feed?.interactVisitor({ kind: 'cancel' });
      return 'E · Berdiri';
    }
    player.stand();
    if (player.sitting) return '';
    if (activity.kind === 'brewing') {
      if (pressed) feed?.interactVisitor({ kind: 'cancel' });
      return 'Menyeduh kopi… · E Batal';
    }
    if (activity.kind === 'queue') {
      if (pressed) {
        player.cancelRoute();
        feed?.interactVisitor({ kind: 'cancel' });
      } else if (activity.place === 1 && (joinedQueue || this.queuePlace > 1)) {
        const machine = this.spots.coffeeQueue[0]!;
        if (Math.hypot(machine.x - position.x, machine.z - position.z) > COFFEE_SERVE_RANGE) {
          player.followRoute(planExplorerRoute(this.nav, this.collision, position, machine));
        }
      }
      this.queuePlace = activity.place;
      return activity.place === 1 ? 'Giliranmu. Dekati mesin kopi · E Batal' : `Antrean kopi #${activity.place} · E Batal`;
    }
    if (this.screen) {
      if (!pressed) return `${this.screen.label} · E Kembali`;
      this.screen = null;
      player.viewScreen(null);
      return '';
    }
    if (!pressed && time < this.feedbackUntil) return this.feedback;
    if (!pressed && this.greeting) return this.greeting.text;

    const range = (point: Pt) => Math.hypot(point.x - position.x, point.z - position.z);
    const clearTo = (point: Pt, inset = 0) => {
      const distance = range(point);
      const fraction = distance ? Math.max(0, 1 - inset / distance) : 0;
      return distance <= INTERACTION_RANGE && !this.collision.opaqueBetween(position, {
        x: position.x + (point.x - position.x) * fraction,
        z: position.z + (point.z - position.z) * fraction,
      });
    };
    const candidates: Action[] = [];
    for (const seat of this.seats) {
      const { approach } = visitorSeatAccess(seat, position);
      if (clearTo(approach) && !agents.some(agent => Math.hypot(agent.position.x - seat.spot.x, agent.position.z - seat.spot.z) < 0.35)) {
        candidates.push({ kind: 'seat', seat, label: 'Duduk', distance: range(approach) });
      }
    }
    for (const slot of this.spots.coffeeQueue) {
      if (clearTo(slot)) candidates.push({ kind: 'coffee', label: 'Ambil kopi', distance: range(slot) });
    }
    for (const screen of this.screens) {
      const point = screen.point();
      const front = screen.front();
      const facing = (position.x - point.x) * front.x + (position.z - point.z) * front.z > 0;
      if (facing && clearTo(point, 0.58)) candidates.push({ kind: 'screen', point, label: `Lihat ${screen.label}`, distance: range(point) });
    }
    for (const agent of agents) {
      if (clearTo(agent.position, 0.35)) candidates.push({ kind: 'greet', agent: agent.id, label: `Sapa ${agent.name}`, distance: range(agent.position) });
    }
    const selected = candidates.sort((a, b) => a.distance - b.distance)[0];
    if (!selected) return '';
    if (pressed) {
      if (selected.kind === 'seat') feed?.interactVisitor({ kind: 'sit', seat: selected.seat.id });
      if (selected.kind === 'coffee') feed?.interactVisitor({ kind: 'coffee' });
      if (selected.kind === 'screen') { this.screen = selected; player.viewScreen(selected.point); }
      if (selected.kind === 'greet') {
        this.greeting = { agent: selected.agent, text: visitorGreeting(player.rig.config.name), until: time + 3.5 };
      }
    }
    return `E · ${selected.label}`;
  }
}
