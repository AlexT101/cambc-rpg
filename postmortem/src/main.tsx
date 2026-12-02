import { createRoot } from 'react-dom/client';
import App from './App';
import { installCursor } from './cursor';
// The UI's fonts, served from the site rather than Google's: only the weights the UI uses, each split by script so a
// page loads only the scripts it shows.
import '@fontsource/silkscreen/400.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import './styles.css';
import './fx.css';

installCursor();
// No StrictMode: its double-mounted effects would start two Pixi applications.
createRoot(document.getElementById('root')!).render(<App />);
