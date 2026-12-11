import { GAME, TRAINING } from '../config.js';
import { PongGame } from '../game/pong.js';
import { NeatAgent, heuristicAction } from './agent.js';
import { calculateFitness } from './fitness.js';

// Small seeded PRNG so every genome in a generation faces identical serves
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MILESTONES = [
  { id: 'return', text: 'First ball returned', test: g => g.maxHits >= 1 },
  { id: 'rally5', text: '5 returns in a row', test: g => g.maxRally >= 5 },
  { id: 'half', text: 'Half the population returns most balls', test: g => g.medianReturn >= 0.5 },
  { id: 'point', text: 'First point scored against the opponent', test: g => g.maxScore >= 1 },
  { id: 'rally20', text: '20 returns in a row', test: g => g.maxRally >= 20 },
  { id: 'flawless', text: 'A network got through a whole round without missing', test: g => g.flawless },
  { id: 'win', text: 'A network outscored the opponent over a full round', test: g => g.won },
];

// Evaluates the whole population at once: every genome plays its own game
// against the heuristic opponent, all games advancing in lockstep.
export class Trainer {
  constructor(population) {
    this.population = population;
    this.slots = [];
    this.focus = null;
    this.tickCount = 0;
    this.alive = 0;
    this.evaluating = false;
    this.events = [];      // hit / miss / point events for the arena to animate
    this.lastSummary = null;
    this.heatmapData = this._createHeatmap();
  }

  _createHeatmap() {
    const data = [];
    for (let r = 0; r < TRAINING.HEATMAP_ROWS; r++) {
      data.push(new Float32Array(TRAINING.HEATMAP_COLS));
    }
    return data;
  }

  decayHeatmap() {
    for (let r = 0; r < TRAINING.HEATMAP_ROWS; r++) {
      for (let c = 0; c < TRAINING.HEATMAP_COLS; c++) {
        this.heatmapData[r][c] *= TRAINING.HEATMAP_DECAY;
      }
    }
  }

  _recordBall(ball) {
    const col = Math.floor((ball.x / GAME.WIDTH) * (TRAINING.HEATMAP_COLS - 1));
    const row = Math.floor((ball.y / GAME.HEIGHT) * (TRAINING.HEATMAP_ROWS - 1));
    if (row >= 0 && row < TRAINING.HEATMAP_ROWS && col >= 0 && col < TRAINING.HEATMAP_COLS) {
      this.heatmapData[row][col] += 1;
    }
  }

  startEvaluation() {
    const seed = Math.floor(Math.random() * 4294967296);
    this.slots = this.population.genomes.map((genome, index) => {
      const game = new PongGame(mulberry32(TRAINING.SHARED_SERVES ? seed : seed + index * 7919));
      game.maxScore = TRAINING.MATCH_POINTS;
      // Always serve at the learner: twice as many test balls per round
      game.ball.serveDir = 1;
      game.ball.reset();
      return {
      index,
      genome,
      agent: new NeatAgent(genome),
      game,
      done: false,
      nearMiss: 0,
      rally: 0,
      maxRally: 0,
      fitness: 0,
      };
    });
    this.tickCount = 0;
    this.alive = this.slots.length;
    this.focus = this.slots[0] || null;
    this.evaluating = true;
  }

  // Advance every live game by one tick. Returns true when the generation
  // finished (the population has then already been evolved).
  tick() {
    if (!this.evaluating) return false;
    this.tickCount++;
    let alive = 0;

    for (const s of this.slots) {
      if (s.done) continue;
      const g = s.game;
      const state = g.getState();
      const ballY = g.ball.y;
      const conceded = g.leftScore;
      const scored = g.rightScore;
      const hits = g.rightHits;

      g.tick(
        heuristicAction(state, 'left') * TRAINING.OPPONENT_SPEED,
        s.agent.getAction(state, 'right')
      );

      if (g.rightHits > hits) {
        s.rally++;
        if (s.rally > s.maxRally) s.maxRally = s.rally;
        this._emit('hit', g.rightPaddle.x, g.ball.y, s);
      }
      if (g.leftScore > conceded) {
        const closeness = 1 - Math.min(1, Math.abs(ballY - g.rightPaddle.y) / GAME.HEIGHT);
        s.nearMiss += closeness * closeness;
        s.rally = 0;
        this._emit('miss', GAME.WIDTH, ballY, s);
      }
      if (g.rightScore > scored) {
        this._emit('point', 0, ballY, s);
      }

      s.fitness = calculateFitness({
        aiScore: g.rightScore,
        aiHits: g.rightHits,
        misses: g.leftScore,
        nearMiss: s.nearMiss,
      });

      if (g.over) {
        s.done = true;
      } else {
        alive++;
        this._recordBall(g.ball);
      }
    }
    this.alive = alive;

    if (alive === 0 || this.tickCount >= TRAINING.TICKS_PER_EVAL) {
      this._finishGeneration();
      return true;
    }

    // Spotlight the current leader; only re-pick now and then so the
    // network view doesn't flicker between genomes
    if (!this.focus || this.focus.done || this.tickCount % 200 === 0) {
      let best = null;
      for (const s of this.slots) {
        if (!s.done && (!best || s.fitness > best.fitness)) best = s;
      }
      this.focus = best;
    }
    return false;
  }

  _emit(kind, x, y, slot) {
    if (this.events.length < 120) {
      this.events.push({ kind, x, y, species: slot.genome.species, focus: slot === this.focus });
    }
  }

  _finishGeneration() {
    const pop = this.population;
    const gen = pop.generation;
    const rates = [];
    let champ = null;
    const g = { maxHits: 0, maxRally: 0, maxScore: 0, flawless: false, won: false, medianReturn: 0 };

    for (const s of this.slots) {
      s.genome.recordFitness(s.fitness);
      const hits = s.game.rightHits;
      const misses = s.game.leftScore;
      s.returnRate = hits + misses > 0 ? hits / (hits + misses) : 0;
      rates.push(s.returnRate);
      if (!champ || s.genome.fitness > champ.genome.fitness) champ = s;
      g.maxHits = Math.max(g.maxHits, hits);
      g.maxRally = Math.max(g.maxRally, s.maxRally);
      g.maxScore = Math.max(g.maxScore, s.game.rightScore);
      if (misses === 0 && hits >= 5) g.flawless = true;
      if (s.game.rightScore >= 3 && s.game.rightScore > misses) g.won = true;
    }
    rates.sort((a, b) => a - b);
    g.medianReturn = rates.length ? rates[Math.floor(rates.length / 2)] : 0;
    const avgRate = rates.reduce((a, b) => a + b, 0) / Math.max(rates.length, 1);

    this.decayHeatmap();
    pop.evolve();

    pop.history.returnBest.push(champ ? champ.returnRate : 0);
    pop.history.returnAvg.push(avgRate);

    for (const m of MILESTONES) {
      if (!pop.milestones.some(x => x.id === m.id) && m.test(g)) {
        pop.milestones.push({ id: m.id, gen, text: m.text });
      }
    }

    this.lastSummary = {
      gen,
      bestFitness: champ ? champ.fitness : 0,
      bestReturn: champ ? champ.returnRate : 0,
      avgReturn: avgRate,
      bestHits: champ ? champ.game.rightHits : 0,
      bestScore: champ ? champ.game.rightScore : 0,
      maxRally: g.maxRally,
    };
    this.evaluating = false;
  }

  getVizData() {
    const f = this.focus;
    return {
      genome: f ? f.agent.genome : null,
      inputs: f ? f.agent.lastInputs : [],
      outputs: f ? f.agent.lastOutputs : [],
      game: f ? f.game : null,
      slots: this.slots,
      focus: f,
      alive: this.alive,
      heatmap: this.heatmapData,
    };
  }
}
