// Must be the first import: it records when the JavaScript started (startup timing).
import './src/lib/startup';

import { registerRootComponent } from 'expo';

import App from './App';
import { initMonitoring } from './src/lib/monitoring';

initMonitoring();
registerRootComponent(App);
