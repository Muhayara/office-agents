import type { Pt } from './layout';

export const AVATAR_RADIUS = 0.25;
export const AVATAR_SEPARATION = 2 * AVATAR_RADIUS;

/** Bagian langkah sebelum dua lingkaran bersentuhan. Izinkan berpisah jika posisi awal bertumpuk. */
export function visitorStepFraction(from: Pt, to: Pt, visitor: Pt, separation = AVATAR_SEPARATION) {
  const dx = to.x - from.x, dz = to.z - from.z;
  const ox = from.x - visitor.x, oz = from.z - visitor.z;
  const toward = -(ox * dx + oz * dz);
  if (toward <= 0) return 1;
  const lengthSq = dx * dx + dz * dz;
  const outside = ox * ox + oz * oz - separation * separation;
  if (outside <= 0) return 0;
  const discriminant = toward * toward - lengthSq * outside;
  if (discriminant <= 0) return 1;
  return Math.min(1, outside / (toward + Math.sqrt(discriminant)));
}
