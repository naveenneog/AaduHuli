// Shared lobby/session config for Aadu Huli. The lobby writes the chosen setup
// to sessionStorage under 'ah.game'; the 3D game reads it (or URL params).
export const WORLDS = [
  { id: 'parampare',    title: 'Parampare',    kannada: 'ಪರಂಪರೆ',     tag: 'The heritage board — realistic wood &amp; figurines', era: 'realistic', accent: '#c89b4a', tiger: '#c8641e', goat: '#e6dcc2', bg: '#1a1206' },
  { id: 'aranya',       title: 'Aranya',        kannada: 'ಅರಣ್ಯ',      tag: 'The forest — glowing 3D',   era: 'original', accent: '#e8c24a', tiger: '#f08a1e', goat: '#f4ead2', bg: '#0c1408' },
  { id: 'sahakara',     title: 'Sahakara',      kannada: 'ಸಹಕಾರ',      tag: 'The cooperative — a modern reading', era: 'modern', accent: '#54b8ff', tiger: '#e5484d', goat: '#39c07a', bg: '#0a1016' },
  { id: 'panchatantra', title: 'Panchatantra',  kannada: 'ಪಂಚತಂತ್ರ',   tag: 'The fable — the clever herd',  era: 'fable',    accent: '#ff6bd6', tiger: '#ffb02e', goat: '#8be0ff', bg: '#140a18' },
];

export const worldById = (id) => WORLDS.find((w) => w.id === id) || WORLDS[0];

export function saveGame(cfg) {
  try { sessionStorage.setItem('ah.game', JSON.stringify(cfg)); } catch { /* ignore */ }
}
export function loadGame() {
  try { return JSON.parse(sessionStorage.getItem('ah.game') || '{}'); } catch { return {}; }
}
