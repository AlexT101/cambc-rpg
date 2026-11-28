import { useEffect, useRef, useState } from 'react';
import { Game } from './game/Game';
import type { Entity } from './game/world';

/** Splash art per speaker: where the face sits in the 1920x1080 image (fractions) and how far to zoom. */
const PORTRAITS: Record<string, { src: string; x: number; y: number; zoom: number }> = {
  Tavi: { src: '/assets/splash/tavi.png', x: 0.7, y: 0.3, zoom: 3.4 },
  Altar: { src: '/assets/splash/prism.png', x: 0.27, y: 0.2, zoom: 2.4 },
};
const PORTRAIT_SIZE = 112;

function Portrait({ src, x, y, zoom }: (typeof PORTRAITS)[string]) {
  const h = PORTRAIT_SIZE * zoom, w = (h * 16) / 9;
  return (
    <div className="portrait">
      <img src={src} alt="" style={{ width: w, height: h, left: PORTRAIT_SIZE / 2 - x * w, top: PORTRAIT_SIZE / 2 - y * h }} />
    </div>
  );
}

function useTypewriter(text: string, speed = 28) {
  // Keyed by the text, so a new line starts from nothing on its first render.
  const [state, setState] = useState({ text, count: 0 });
  const count = state.text === text ? state.count : 0;
  const done = count >= text.length;
  useEffect(() => {
    if (done) return;
    const id = setTimeout(() => setState({ text, count: count + 1 }), speed);
    return () => clearTimeout(id);
  }, [text, count, done, speed]);
  return { shown: text.slice(0, count), done, finish: () => setState({ text, count: text.length }) };
}

function Dialogue({ entity, onClose }: { entity: Entity; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const lines = entity.lines ?? [];
  const { shown, done, finish } = useTypewriter(lines[index] ?? '');
  const portrait = PORTRAITS[entity.label ?? ''];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!['e', ' ', 'enter', 'escape'].includes(e.key.toLowerCase())) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === 'Escape') return onClose();
      if (!done) return finish();
      if (index + 1 < lines.length) setIndex(index + 1);
      else onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [done, finish, index, lines.length, onClose]);

  return (
    <div className="dialogue">
      {portrait && <Portrait {...portrait} />}
      <div className="speech">
        <div className="speaker">{entity.label}</div>
        <p>{shown}</p>
        {done && <span className="next">{index + 1 < lines.length ? '▼' : '■'}</span>}
      </div>
    </div>
  );
}

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Game | null>(null);
  const [status, setStatus] = useState<string | null>('Starting…');
  const [prompt, setPrompt] = useState<Entity | null>(null);
  const [talking, setTalking] = useState<Entity | null>(null);

  useEffect(() => {
    const g = new Game(host.current!, {
      onStatus: setStatus,
      onPrompt: setPrompt,
      onInteract: e => { g.setPaused(true); setTalking(e); },
    });
    game.current = g;
    return () => g.destroy();
  }, []);

  const close = () => { setTalking(null); game.current?.setPaused(false); };

  return (
    <>
      <div ref={host} className="stage" />
      <div className="vignette" />
      {status && <div className="loading"><span>{status}</span></div>}
      {!status && (
        <div className="hud">
          <div className="title">Pantheon <span>· Cambridge Battlecode Autumn 2026</span></div>
          <div className="keys">WASD to move · E to talk · F to toggle fog · +/− to zoom</div>
        </div>
      )}
      {prompt && !talking && <div className="prompt"><kbd>E</kbd> {prompt.label}</div>}
      {talking && <Dialogue entity={talking} onClose={close} />}
    </>
  );
}
