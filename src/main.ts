import { WaffleWobbleEngine } from './game/gameEngine';
import './style.css';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const shell = document.getElementById('game-shell') as HTMLElement | null;

if (canvas && shell) {
  const engine = new WaffleWobbleEngine(canvas, shell);
  window.addEventListener('beforeunload', () => engine.dispose());
}
