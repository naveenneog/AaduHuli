import { readFile } from 'node:fs/promises';
import path from 'node:path';

const exact = (value, fields, label) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  for (const key of Object.keys(value)) if (!fields.includes(key)) throw new TypeError(`${label} has unknown field ${key}`);
  for (const key of fields) if (!Object.hasOwn(value, key)) throw new TypeError(`${label} is missing ${key}`);
};

export async function validateFactorySemantic({ root, game, worldId, compatibility, fixture }) {
  const rulesetPath = path.join(root, 'AaduHuli', 'web', 'rulesets', 'ah.base.json');
  const ruleset = JSON.parse(await readFile(rulesetPath, 'utf8'));
  if (game !== 'ah' || ruleset.id !== compatibility.ruleset.id
    || ruleset.version !== compatibility.ruleset.version || ruleset.game !== game) {
    throw new TypeError('AH renderer compatibility does not match the registered ruleset');
  }
  exact(fixture, ['schema', 'game', 'worldId', 'ruleset', 'board'], 'AH semantic fixture');
  exact(fixture.ruleset, ['id', 'version'], 'AH semantic ruleset');
  exact(fixture.board, ['kind', 'nodeCount', 'edgeCount', 'jumpCount'], 'AH semantic board');
  const actual = {
    kind: ruleset.board.kind,
    nodeCount: ruleset.board.nodes.length,
    edgeCount: ruleset.board.edges.length,
    jumpCount: ruleset.board.jumps.length,
  };
  if (fixture.schema !== 1 || fixture.game !== game || fixture.worldId !== worldId
    || fixture.ruleset.id !== ruleset.id || fixture.ruleset.version !== ruleset.version
    || JSON.stringify(fixture.board) !== JSON.stringify(actual)) {
    throw new TypeError('AH semantic fixture does not match the base engine ruleset');
  }
  return {
    ruleset: { id: ruleset.id, version: ruleset.version },
    rendererContentIds: [
      `${game}.${worldId}.intent`,
      `${game}.${worldId}.side.tiger`,
      `${game}.${worldId}.side.goat`,
    ],
    toolFiles: [
      { name: 'ruleset-definition', version: String(ruleset.version), path: rulesetPath },
    ],
  };
}
