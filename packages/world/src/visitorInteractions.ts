import type { Pt, Spot } from './layout';
import type { Floor1Spots } from './spots';

export const INTERACTION_RANGE = 1.2;

export interface VisitorSeat {
  id: string;
  kind: 'sofa' | 'stool' | 'commons' | 'garden' | 'workshop' | 'pod' | 'focus';
  index: number;
  spot: Spot;
  approach: Pt;
}

export function visitorSeats(spots: Floor1Spots): VisitorSeat[] {
  const groups = {
    sofa: spots.sofa, commons: spots.commons, garden: spots.garden, workshop: spots.workshop,
    pod: spots.pods, focus: spots.focus,
    stool: spots.stools.map(({ seat, approach }) => ({ spot: seat, approach })),
  };
  return (Object.keys(groups) as VisitorSeat['kind'][]).flatMap(kind =>
    groups[kind].map((seat, index) => ({ ...seat, kind, index, id: `${kind}:${index}` })));
}

export type VisitorInteraction =
  | { kind: 'sit'; seat: string }
  | { kind: 'coffee' }
  | { kind: 'cancel' };

export type VisitorActivity =
  | { kind: 'idle' | 'brewing' | 'coffee' | 'unavailable' }
  | { kind: 'sitting'; seat: string }
  | { kind: 'queue'; place: number };

export function parseVisitorInteraction(raw: unknown): VisitorInteraction | null {
  if (!raw || typeof raw !== 'object' || !('kind' in raw)) return null;
  if (raw.kind === 'coffee' || raw.kind === 'cancel') return { kind: raw.kind };
  if (raw.kind === 'sit' && 'seat' in raw && typeof raw.seat === 'string' && raw.seat.length <= 24) {
    return { kind: 'sit', seat: raw.seat };
  }
  return null;
}

export function parseVisitorActivity(raw: unknown): VisitorActivity | null {
  if (!raw || typeof raw !== 'object' || !('kind' in raw)) return null;
  switch (raw.kind) {
    case 'idle': case 'brewing': case 'coffee': case 'unavailable': return { kind: raw.kind };
    case 'sitting': return 'seat' in raw && typeof raw.seat === 'string' ? {kind:'sitting', seat:raw.seat} : null;
    case 'queue': return 'place' in raw && typeof raw.place === 'number' && Number.isInteger(raw.place) && raw.place > 0
      ? { kind: 'queue', place: raw.place } : null;
    default: return null;
  }
}
