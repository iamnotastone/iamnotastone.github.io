import { GAME } from '../config.js';

// Build the 7 network inputs from a game state, mirrored so the network
// always sees the world as if the ball approaches with negative X velocity.
export function buildInputs(gameState, side) {
  const isRight = side === 'right';

  const ownPaddleY = isRight ? gameState.rightPaddleY : gameState.leftPaddleY;
  const opponentPaddleY = isRight ? gameState.leftPaddleY : gameState.rightPaddleY;

  const ballX = isRight ? (1 - gameState.ballX) : gameState.ballX;
  const ballVX = isRight ? -gameState.ballVX : gameState.ballVX;

  const dx = gameState.ballX - (isRight ?
    (GAME.WIDTH - GAME.PADDLE_MARGIN) / GAME.WIDTH :
    GAME.PADDLE_MARGIN / GAME.WIDTH);
  const dy = gameState.ballY - ownPaddleY;
  const dist = Math.sqrt(dx * dx + dy * dy);

  return [
    ballX,
    gameState.ballY,
    ballVX,
    gameState.ballVY,
    ownPaddleY,
    opponentPaddleY,
    dist,
  ];
}

// Argmax over [up, down, stay]; ties fall back to "stay"
export function pickAction(outputs) {
  const [up, down, stay] = outputs;
  if (up > down && up > stay) return -1;
  if (down > up && down > stay) return 1;
  return 0;
}

export class NeatAgent {
  constructor(genome) {
    this.genome = genome;
    this.lastInputs = [];
    this.lastOutputs = [];
    this.lastAction = 0;
  }

  // side: 'left' or 'right' (determines which paddle is "ours")
  getAction(gameState, side) {
    this.lastInputs = buildInputs(gameState, side);
    this.lastOutputs = this.genome.activate(this.lastInputs);
    this.lastAction = pickAction(this.lastOutputs);
    return this.lastAction;
  }
}

// Ask the network "what would you do if the ball were HERE?" for every cell
// of the field, keeping paddles and ball velocity as they are right now.
// Fills grid.actions (-1 up / 0 stay / 1 down) and grid.conf (0..1).
export function computeDecisionGrid(agent, gameState, side, grid) {
  const { cols, rows, actions, conf } = grid;
  const probe = { ...gameState };
  for (let r = 0; r < rows; r++) {
    probe.ballY = (r + 0.5) / rows;
    for (let c = 0; c < cols; c++) {
      probe.ballX = (c + 0.5) / cols;
      const out = agent.genome.activate(buildInputs(probe, side));
      const sorted = [...out].sort((a, b) => b - a);
      actions[r * cols + c] = pickAction(out);
      conf[r * cols + c] = sorted[0] - sorted[1];
    }
  }
  // Probing overwrote node activations; restore the real ones for the network view
  if (agent.lastInputs.length) agent.genome.activate(agent.lastInputs);
  grid.valid = true;
}

export function createDecisionGrid(cols = 40, rows = 25) {
  return {
    cols, rows,
    actions: new Int8Array(cols * rows),
    conf: new Float32Array(cols * rows),
    valid: false,
  };
}

// Simple ball-tracking heuristic for the opponent during training
export function heuristicAction(gameState, side) {
  const isRight = side === 'right';
  const paddleY = isRight ? gameState.rightPaddleY : gameState.leftPaddleY;
  const diff = gameState.ballY - paddleY;
  const threshold = 0.02;

  if (diff > threshold) return 1;
  if (diff < -threshold) return -1;
  return 0;
}
