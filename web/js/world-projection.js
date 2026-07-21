import { worldCatalogText, worldPaletteColor } from './world-format.js';

const TEACHING_ROLES = {
  'tiger-capture': 'tigerCapture',
  'goat-block': 'goatBlock',
  'tiger-win': 'tigerWin',
  'goat-win': 'goatWin',
};

export function projectAhWorldV2({ manifest, catalogs: { en, kn } }) {
  const prefix = `${manifest.game}.${manifest.id}`;
  const banks = { tigerCapture: [], goatBlock: [], tigerWin: [], goatWin: [] };
  for (const contentId of manifest.content.teachingIds) {
    const role = Object.entries(TEACHING_ROLES).find(([slug]) =>
      contentId.startsWith(`${prefix}.teaching.${slug}-`))?.[1];
    if (!role) throw new TypeError(`AH projector: teaching id has no renderer role (${contentId})`);
    banks[role].push({ text: worldCatalogText(en, contentId), contentId });
  }
  for (const [role, items] of Object.entries(banks)) {
    if (!items.length) throw new TypeError(`AH projector: catalog missing ${role}`);
  }

  const render = manifest.render;
  const bg = worldPaletteColor(render, 'background', '#0c1408');
  const board = worldPaletteColor(render, 'board', worldPaletteColor(render, 'surface', '#1c2a12'));
  return {
    schema: 2,
    game: manifest.game,
    id: manifest.id,
    title: worldCatalogText(en, manifest.titleKey, 'title'),
    kannada: worldCatalogText(kn, manifest.kannadaTitleKey, 'Kannada title'),
    subtitle: worldCatalogText(en, manifest.content.aboutSummaryKey, 'about summary'),
    intent: worldCatalogText(en, `${prefix}.intent`, 'intent'),
    era: 'original',
    realistic: manifest.realistic,
    theme: {
      bg,
      board,
      node: worldPaletteColor(render, 'node', worldPaletteColor(render, 'line', '#8a6a2a')),
      tiger: worldPaletteColor(render, 'piece-0', '#c8641e'),
      goat: worldPaletteColor(render, 'piece-1', '#e6dcc2'),
      accent: worldPaletteColor(render, 'accent', '#c89b4a'),
      text: worldPaletteColor(render, 'text', '#f2e8d0'),
      fog: bg,
    },
    sides: {
      tiger: { name: worldCatalogText(en, `${prefix}.side.tiger`, 'side.tiger'), en: 'Tigers', glyph: '🐯' },
      goat: { name: worldCatalogText(en, `${prefix}.side.goat`, 'side.goat'), en: 'Goats', glyph: '🐐' },
    },
    voice: { web: 'en-IN', azure: null },
    teachings: banks,
    render: JSON.parse(JSON.stringify(render)),
    audio: JSON.parse(JSON.stringify(manifest.audio)),
    content: JSON.parse(JSON.stringify(manifest.content)),
    rulesetCompatibility: JSON.parse(JSON.stringify(manifest.rulesetCompatibility)),
  };
}
