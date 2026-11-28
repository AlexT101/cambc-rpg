import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './fx.css';

// No StrictMode: its double-mounted effects would start two Pixi applications.
createRoot(document.getElementById('root')!).render(<App />);
