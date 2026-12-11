import { GAME, TRAINING } from './config.js';
import { PongGame } from './game/pong.js';
import { InputHandler } from './game/input.js';
import { Population } from './neat/population.js';
import { Genome } from './neat/genome.js';
import { Species } from './neat/species.js';
import { NeatAgent, computeDecisionGrid, createDecisionGrid } from './ai/agent.js';
import { Trainer } from './ai/trainer.js';
import { Dashboard } from './viz/dashboard.js';
import { Arena } from './viz/arena.js';
import { saveState, loadState, clearState } from './persistence/storage.js';

// --- State ---
let mode = 'train'; // 'train' (whole population on screen) or 'human'
let population;
let trainer;
let dashboard;
let arena;
let gameCanvas, gameCtx;
let input;
let ticksPerFrame = TRAINING.TURBO_TICKS_PER_FRAME;
let showOverlay = true;
const decisionGrid = createDecisionGrid(TRAINING.HEATMAP_COLS, TRAINING.HEATMAP_ROWS);

// Human vs AI mode state
let humanGame;
let aiAgent;
let humanGameResetting = false;

let lastSave = 0;

function init() {
  gameCanvas = document.getElementById('game-canvas');
  gameCtx = gameCanvas.getContext('2d');
  input = new InputHandler(gameCanvas);
  dashboard = new Dashboard();
  arena = new Arena(gameCtx);

  const saved = loadState();
  if (saved && saved.population) {
    try {
      population = Population.fromJSON(saved.population);
    } catch (e) {
      console.warn('Failed to restore population, starting fresh:', e);
      population = null;
    }
  }
  if (!population) {
    population = new Population();
    population.initialize();
  }

  trainer = new Trainer(population);

  if (saved && saved.heatmap) {
    for (let r = 0; r < saved.heatmap.length && r < TRAINING.HEATMAP_ROWS; r++) {
      trainer.heatmapData[r] = saved.heatmap[r];
    }
  }

  setupControls();
  requestAnimationFrame(loop);
}

function setupHumanMode() {
  humanGame = new PongGame();
  humanGameResetting = false;
  const best = population.getBestGenome();
  aiAgent = best ? new NeatAgent(best.clone()) : null;
}

function setupControls() {
  const btnHuman = document.getElementById('btn-human');
  const btnAI = document.getElementById('btn-ai');
  const speedSlider = document.getElementById('speed-slider');
  const speedLabel = document.getElementById('speed-label');
  const btnReset = document.getElementById('btn-reset');
  const overlayToggle = document.getElementById('overlay-toggle');

  btnHuman.addEventListener('click', () => {
    mode = 'human';
    btnHuman.classList.add('active');
    btnAI.classList.remove('active');
    setupHumanMode();
  });

  btnAI.addEventListener('click', () => {
    mode = 'train';
    btnAI.classList.add('active');
    btnHuman.classList.remove('active');
  });

  const readSpeed = () => {
    ticksPerFrame = parseInt(speedSlider.value, 10);
    speedLabel.textContent = `${ticksPerFrame}x`;
  };
  readSpeed();
  speedSlider.addEventListener('input', readSpeed);

  showOverlay = overlayToggle.checked;
  overlayToggle.addEventListener('change', () => { showOverlay = overlayToggle.checked; });

  btnReset.addEventListener('click', () => {
    if (!confirm('Reset all training progress?')) return;
    clearState();
    Genome.resetIdCounter();
    Species.resetIdCounter();
    population = new Population();
    population.initialize();
    trainer = new Trainer(population);
    if (mode === 'human') setupHumanMode();
  });

  window.addEventListener('beforeunload', () => {
    saveState(population, trainer.heatmapData);
  });
}

function loop(timestamp) {
  if (mode === 'human') {
    updateHumanMode();
  } else {
    updateTrainMode();
  }

  if (timestamp - lastSave > TRAINING.AUTO_SAVE_INTERVAL) {
    saveState(population, trainer.heatmapData);
    lastSave = timestamp;
  }

  requestAnimationFrame(loop);
}

function updateHumanMode() {
  const leftAction = input.getAction(humanGame.leftPaddle.y);

  let rightAction = 0;
  if (aiAgent) rightAction = aiAgent.getAction(humanGame.getState(), 'right');

  humanGame.tick(leftAction, rightAction);

  if (humanGame.over && !humanGameResetting) {
    humanGameResetting = true;
    setTimeout(() => {
      humanGame.reset();
      humanGameResetting = false;
      const best = population.getBestGenome();
      if (best) aiAgent = new NeatAgent(best.clone());
    }, 1000);
  }

  const now = humanGame.getState();
  if (aiAgent) computeDecisionGrid(aiAgent, now, 'right', decisionGrid);

  humanGame.draw(gameCtx);
  if (showOverlay && aiAgent) {
    arena.drawDecisionOverlay(decisionGrid, 0.1);
    humanGame.leftPaddle.draw(gameCtx);
    humanGame.rightPaddle.draw(gameCtx);
    humanGame.ball.draw(gameCtx);
  }

  gameCtx.fillStyle = '#555';
  gameCtx.font = '12px monospace';
  gameCtx.textAlign = 'left';
  gameCtx.fillText('YOU (mouse or W/S)', 10, GAME.HEIGHT - 10);
  gameCtx.textAlign = 'right';
  gameCtx.fillText(`CHAMPION (Gen ${population.generation})`, GAME.WIDTH - 10, GAME.HEIGHT - 10);

  dashboard.update({
    genome: aiAgent ? aiAgent.genome : null,
    inputs: aiAgent ? aiAgent.lastInputs : [],
    outputs: aiAgent ? aiAgent.lastOutputs : [],
    heatmap: trainer.heatmapData,
    decision: aiAgent ? decisionGrid : null,
    state: now,
    slots: null,
    focus: null,
  }, population);
  dashboard.updateStats(population);
}

function updateTrainMode() {
  if (!trainer.evaluating) trainer.startEvaluation();

  for (let i = 0; i < ticksPerFrame; i++) {
    if (trainer.tick()) {
      const s = trainer.lastSummary;
      arena.showBanner(
        `GENERATION ${s.gen} DONE`,
        `champion returned ${Math.round(s.bestReturn * 100)}% of balls, population average ${Math.round(s.avgReturn * 100)}%`
      );
      trainer.startEvaluation();
    }
  }

  const viz = trainer.getVizData();
  const focus = trainer.focus;
  if (focus) {
    viz.state = focus.game.getState();
    computeDecisionGrid(focus.agent, viz.state, 'right', decisionGrid);
    viz.decision = decisionGrid;
  }

  arena.drawTraining(trainer, population, decisionGrid, showOverlay && !!focus);

  dashboard.update(viz, population);
  dashboard.updateStats(population);
}

// --- Start ---
init();
