// First, so its listeners are the window's first: once play fails, they keep input from everything but the error screen.
import { fatal, onFatal } from './fatal';
import { createRoot } from 'react-dom/client';
import App, { ErrorScreen, NoWebGL } from './App';
import { installCursor } from './cursor';
import { NO_WEBGL } from './ui';
import { DEV } from './dev';
// The UI's fonts, served from the site rather than Google's: only the weights the UI uses, each split by script so a
// page loads only the scripts it shows.
import '@fontsource/silkscreen/400.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import './styles.css';
import './ui/fx.css';

installCursor();
// The sound audition panel, in dev only, and only while some event is unsettled.
if (DEV && new URLSearchParams(location.search).get('sfx') === 'lab') void import('./audio/lab').then(m => m.mountLab());
// No StrictMode: its double-mounted effects would start two Pixi applications.
// A render's throw that no boundary catches takes App's whole tree down: the one React error play can't go on from.
createRoot(document.getElementById('root')!, {
  onUncaughtError: error => { console.error(error); fatal(error); },
}).render(NO_WEBGL ? <NoWebGL /> : <App />);
// The error screen in a root of its own, so it shows even when the error took App's tree down.
onFatal(() => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  createRoot(host).render(<ErrorScreen />);
});
