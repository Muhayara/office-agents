import { useEffect, useRef, type PointerEvent } from 'react';
import './explorerTouchControls.css';

interface Props {
  firstPerson: boolean;
  tapWalk: boolean;
  onTapWalk: () => void;
  onMove: (x: number, y: number) => void;
  onInteract: () => void;
  onCamera: () => void;
}

export function ExplorerTouchControls({ firstPerson, tapWalk, onTapWalk, onMove, onInteract, onCamera }: Props) {
  const pointer = useRef<number | null>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const reset = () => {
    pointer.current = null;
    if (knob.current) knob.current.style.transform = '';
    onMoveRef.current(0, 0);
  };
  useEffect(() => {
    window.addEventListener('blur', reset);
    return () => { window.removeEventListener('blur', reset); reset(); };
  }, []);
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const radius = rect.width * 0.32;
    const dx = event.clientX - rect.left - rect.width / 2;
    const dy = event.clientY - rect.top - rect.height / 2;
    const magnitude = Math.hypot(dx, dy);
    const limit = Math.max(1, magnitude / radius);
    const strength = magnitude < 6 ? 0 : Math.min(1, (magnitude - 6) / (radius - 6));
    if (knob.current) knob.current.style.transform = `translate(${dx / limit}px, ${dy / limit}px)`;
    onMove(magnitude ? strength * dx / magnitude : 0, magnitude ? -strength * dy / magnitude : 0);
  };
  return (
    <div className="explorer-touch">
      <button type="button" className="explorer-tap-walk" aria-pressed={tapWalk} onClick={onTapWalk}>Ketuk lantai</button>
      <div className="explorer-stick" aria-label="Joystick gerak" role="group"
        onPointerDown={event => {
          if (pointer.current !== null || event.button !== 0) return;
          pointer.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          move(event);
        }}
        onPointerMove={move}
        onPointerUp={event => { if (pointer.current === event.pointerId) reset(); }}
        onPointerCancel={event => { if (pointer.current === event.pointerId) reset(); }}
        onLostPointerCapture={event => { if (pointer.current === event.pointerId) reset(); }}
      >
        <span ref={knob} aria-hidden="true" />
      </div>
      <div className="explorer-touch-actions">
        <button type="button" aria-label="E Interaksi" onClick={onInteract}><b>E</b><small>Interaksi</small></button>
        <button type="button" aria-label="V Ganti kamera" onClick={onCamera}><b>V</b><small>{firstPerson ? 'FPV' : 'TPV'}</small></button>
      </div>
    </div>
  );
}
