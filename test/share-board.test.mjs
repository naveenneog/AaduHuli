import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame } from '../web/js/logic.js';
import { ahBoardModel, drawShareBoard } from '../web/js/share-board.js';

function mockContext() {
  const operations = [];
  const ctx = {
    operations,
    save: () => operations.push('save'),
    restore: () => operations.push('restore'),
    fillRect: (...args) => operations.push(['fillRect', ...args]),
    beginPath: () => operations.push('beginPath'),
    moveTo: (...args) => operations.push(['moveTo', ...args]),
    lineTo: (...args) => operations.push(['lineTo', ...args]),
    stroke: () => operations.push('stroke'),
    arc: (...args) => operations.push(['arc', ...args]),
    fill: () => operations.push('fill'),
  };
  for (const property of ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap']) {
    Object.defineProperty(ctx, property, { set: (value) => operations.push([property, value]) });
  }
  return ctx;
}

test('AH share board model contains the triangular graph and public pieces only', () => {
  const state = newGame();
  const model = ahBoardModel(state);
  assert.equal(model.rows, 6);
  assert.equal(model.nodes.length, 21);
  assert.equal(model.pieces.filter(({ kind }) => kind === 'T').length, 3);
  assert.equal(model.pieces.filter(({ kind }) => kind === 'G').length, 0);
  assert.equal(model.edges.every(([a, b]) => a < b), true);
});

test('AH share board drawing is deterministic and uses theme colours', () => {
  const state = newGame();
  const first = mockContext();
  const second = mockContext();
  const box = { state, x: 10, y: 20, width: 400, height: 300 };
  const world = { theme: { board: '#111111', node: '#222222', tiger: '#333333', goat: '#444444' } };
  drawShareBoard(first, box, { world });
  drawShareBoard(second, box, { world });
  assert.deepEqual(first.operations, second.operations);
  assert.equal(first.operations.some((item) => Array.isArray(item) && item[1] === '#333333'), true);
});
