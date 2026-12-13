import { expect, it, vi } from 'vitest';
import { FloorCollision } from '../floorCollision';
import type { OfficeAudio } from './officeAudio';
import { SceneAudio } from './sceneAudio';

it('menyuarakan kejadian sekali, memilih lantai langkah, dan mengirim penapis dinding ke audio', () => {
  const collision = new FloorCollision();
  const play = vi.fn(), syncLoops = vi.fn(), setListener = vi.fn();
  const audio = { play, syncLoops, setListener, playing: true } as unknown as OfficeAudio;
  const point = { x: 2, z: 10 };
  const locations = { fountain: { x: 24, z: 11 }, server: { x: 20, z: 11 }, coffee: { x: 6, z: 11 },
    lift: { x: 29, z: 10 }, board: { x: 11, z: 2 } };
  const scene = new SceneAudio(audio, collision, () => 'garden', new Set(), locations);
  const initial = { time: 0, right: { x: 1, z: 0 }, agents: [], brewing: false, lift: false,
    meeting: false, overview: true, listener: point, player: point };
  const wall = vi.spyOn(collision, 'opaqueBetween').mockReturnValue(true);

  scene.update(initial);
  scene.update({ ...initial, time: 0.1, player: { ...point, x: 2.34 }, brewing: true, lift: true });
  scene.update({ ...initial, time: 0.2, player: { ...point, x: 2.67 }, brewing: true, lift: true });

  expect(play.mock.calls.map(([sound]) => sound)).toEqual(['lift', 'gravel']);
  expect(play).toHaveBeenCalledWith('lift', expect.any(Number), locations.lift);
  expect(syncLoops).toHaveBeenLastCalledWith(expect.arrayContaining([
    expect.objectContaining({ sound: 'water' }),
    expect.objectContaining({ sound: 'espresso' }),
  ]));
  expect(setListener.mock.lastCall?.[0].blocked(point, locations.fountain)).toBe(true);
  expect(wall).toHaveBeenCalledWith(point, locations.fountain);

  scene.update({ ...initial, time: 0.3, player: undefined, listener: undefined, meeting: true });
  expect(setListener).toHaveBeenLastCalledWith(undefined);
  expect(play).toHaveBeenLastCalledWith('meeting', 0.2);
});
