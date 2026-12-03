// First, so its listeners are the window's first: once play fails, they keep input from everything but the error screen.
import { fatal, onFatal } from './fatal';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorScreen, NoWebGL } from './ui/screens';
import { installCursor } from './ui/cursor';
import { NO_WEBGL } from './ui';
// The UI's fonts, served from the site rather than Google's: only the weights the UI uses, each split by script so a
// page loads only the scripts it shows.
import '@fontsource/silkscreen/400.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import './ui/styles.css';
import './ui/fx.css';

installCursor();
// Dev tools from scripts/, on the dev server only: `import.meta.env.DEV` is false in a build, so the bundler drops them.
const search = new URLSearchParams(location.search);
// The sound audition panel, only while some event is unsettled.
if (import.meta.env.DEV && search.get('sfx') === 'lab') void import('../scripts/sound/lab.ts').then(m => m.mountLab());
// No StrictMode: its double-mounted effects would start two Pixi applications.
// A render's throw that no boundary catches takes App's whole tree down: the one React error play can't go on from.
const play = () => createRoot(document.getElementById('root')!, {
  onUncaughtError: error => { console.error(error); fatal(error); },
}).render(NO_WEBGL ? <NoWebGL /> : <App />);
// The batching check, loaded before play so it sees the outdoor layer from its first frame.
if (import.meta.env.DEV && search.has('runcheck')) void import('../scripts/perf/runcheck.ts').then(play);
else play();
// The error screen in a root of its own, so it shows even when the error took App's tree down.
onFatal(() => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  createRoot(host).render(<ErrorScreen />);
});
