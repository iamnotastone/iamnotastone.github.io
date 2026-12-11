import { FITNESS } from '../config.js';

// Fitness is measured per ball faced, not per tick. A good player gets few
// balls per round (long rallies) and a bad one gets many (quick misses), so
// anything that simply adds up over time would reward the wrong thing.
//
//  - aiHits / balls faced is the core signal: the return rate.
//  - nearMiss gives partial credit for a miss by how close the paddle was, so
//    even a random network gets a gradient (no flat "everyone scores 0" start).
//  - aiScore is a small bonus for actually beating the opponent.
export function calculateFitness({ aiScore = 0, aiHits = 0, misses = 0, nearMiss = 0 }) {
  const balls = aiHits + misses;
  if (balls === 0) return 0;
  return (
    FITNESS.RETURN_WEIGHT * (aiHits + FITNESS.NEAR_MISS_CREDIT * nearMiss) / balls +
    FITNESS.SCORE_WEIGHT * aiScore
  );
}
