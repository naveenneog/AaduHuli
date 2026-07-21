// Aadu Huli deterministic mini-board for share cards.
import { buildBoard } from './logic.js';

export function ahBoardModel(state) {
  const rows = Number.isSafeInteger(state?.rows) ? state.rows : (state?.board?.rows ?? 6);
  const board = buildBoard(rows);
  const cells = Array.isArray(state?.cells) ? state.cells : [];
  const edges = [];
  board.adj.forEach((neighbors, from) => {
    neighbors.forEach((to) => { if (from < to) edges.push([from, to]); });
  });
  const pieces = board.nodes
    .map((node) => ({ node: node.id, kind: cells[node.id], x: node.x, y: node.y }))
    .filter(({ kind }) => kind === 'T' || kind === 'G');
  return { rows, nodes: board.nodes.map(({ id, x, y }) => ({ id, x, y })), edges, pieces };
}

export function drawShareBoard(ctx, box, { world = {} } = {}) {
  const { state, x = 0, y = 0, width = 0, height = 0 } = box || {};
  const model = ahBoardModel(state);
  const theme = world.theme || {};
  const size = Math.min(width, height);
  const pad = size * 0.1;
  const span = size - pad * 2;
  const ox = x + (width - size) / 2 + size / 2;
  const oy = y + (height - size) / 2 + pad;
  const maxRow = Math.max(1, model.rows - 1);
  const px = (node) => ox + (node.x / maxRow) * span;
  const py = (node) => oy + (node.y / maxRow) * span;

  ctx.save();
  ctx.fillStyle = theme.board || '#4a3218';
  ctx.fillRect(x + (width - size) / 2, y + (height - size) / 2, size, size);
  ctx.strokeStyle = theme.node || theme.accent || '#c89b4a';
  ctx.lineWidth = Math.max(1.5, size * 0.008);
  ctx.lineCap = 'round';
  for (const [from, to] of model.edges) {
    ctx.beginPath();
    ctx.moveTo(px(model.nodes[from]), py(model.nodes[from]));
    ctx.lineTo(px(model.nodes[to]), py(model.nodes[to]));
    ctx.stroke();
  }
  for (const node of model.nodes) {
    ctx.beginPath();
    ctx.fillStyle = theme.node || '#8a6a2a';
    ctx.arc(px(node), py(node), Math.max(2, size * 0.012), 0, Math.PI * 2);
    ctx.fill();
  }
  for (const piece of model.pieces) {
    const node = model.nodes[piece.node];
    ctx.beginPath();
    ctx.fillStyle = piece.kind === 'T' ? (theme.tiger || '#c8641e') : (theme.goat || '#e6dcc2');
    ctx.arc(px(node), py(node), size * (piece.kind === 'T' ? 0.042 : 0.03), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = Math.max(1, size * 0.004);
    ctx.stroke();
  }
  ctx.restore();
  return model;
}
