/**
 * CampusPair — Algorithm Evaluation Script (evaluate.js)
 * Compares CampusPair's predictive pairing against Random Room Assignment
 * using `data/seed.json` (respecting same-gender & same-hostel-tier rules).
 *
 * Run with: node evaluate.js
 */

const fs = require("fs");
const path = require("path");

// Same weights and normalization used in js/matcher.js
const FEATURES = ["sleep", "cleanliness", "study", "guests", "noise"];
const WEIGHTS = [1.5, 1.2, 1.2, 1.0, 1.4];
const MAX_DIST = Math.sqrt(WEIGHTS.reduce((sum, w) => sum + w, 0));

function toVector(raw) {
  return FEATURES.map((key) => (Number(raw[key] ?? 3) - 1) / 4);
}

function compatibility(rawA, rawB) {
  const vecA = toVector(rawA);
  const vecB = toVector(rawB);
  let sumSq = 0;
  for (let i = 0; i < vecA.length; i++) {
    const diff = vecA[i] - vecB[i];
    sumSq += WEIGHTS[i] * diff * diff;
  }
  const score = (1 - Math.sqrt(sumSq) / MAX_DIST) * 100;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/** Group students by gender + hostelTier (hard constraints) */
function groupByConstraints(students) {
  const groups = {};
  for (const s of students) {
    const key = `${s.gender}__${s.hostelTier}`;
    if (!groups[key]) groups[key] = [];
    groups[key].push(s);
  }
  return Object.values(groups);
}

/** Method 1: CampusPair Greedy Compatibility Pairing */
function evaluateCampusPair(groups) {
  const scores = [];
  let conflicts = 0;

  for (const group of groups) {
    const pool = [...group];
    while (pool.length >= 2) {
      const studentA = pool.shift();
      let bestIdx = 0;
      let bestScore = -1;

      for (let i = 0; i < pool.length; i++) {
        const score = compatibility(studentA.raw, pool[i].raw);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }

      pool.splice(bestIdx, 1);
      scores.push(bestScore);
      if (bestScore < 65) conflicts++;
    }
  }

  return {
    avg: scores.reduce((a, b) => a + b, 0) / (scores.length || 1),
    pairs: scores.length,
    conflicts,
    conflictRate: (conflicts / (scores.length || 1)) * 100
  };
}

/** Fisher-Yates Shuffle for unbiased random pairing */
function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Method 2: Random Assignment (averaged across 100 trials) */
function evaluateRandom(groups, trials = 100) {
  let totalAvg = 0;
  let totalConflictRate = 0;
  let pairCount = 0;

  for (let t = 0; t < trials; t++) {
    const scores = [];
    let conflicts = 0;

    for (const group of groups) {
      const pool = shuffle(group);
      while (pool.length >= 2) {
        const a = pool.shift();
        const b = pool.shift();
        const score = compatibility(a.raw, b.raw);
        scores.push(score);
        if (score < 65) conflicts++;
      }
    }

    pairCount = scores.length;
    totalAvg += scores.reduce((a, b) => a + b, 0) / (scores.length || 1);
    totalConflictRate += (conflicts / (scores.length || 1)) * 100;
  }

  return {
    avg: totalAvg / trials,
    pairs: pairCount,
    conflictRate: totalConflictRate / trials
  };
}

// Load seed dataset & run comparison
const seedPath = path.join(__dirname, "data", "seed.json");
const students = JSON.parse(fs.readFileSync(seedPath, "utf-8"));
const groups = groupByConstraints(students);

const campusResult = evaluateCampusPair(groups);
const randomResult = evaluateRandom(groups, 100);
const improvement = campusResult.avg - randomResult.avg;

console.log("\n========================================================");
console.log("  CAMPUSPAIR EVALUATION: PREDICTIVE vs RANDOM PAIRING");
console.log("========================================================");
console.log(`Total Students Tested   : ${students.length}`);
console.log(`Valid Room Pairs Formed : ${campusResult.pairs}`);
console.log("--------------------------------------------------------");
console.log(`Random Avg Compatibility: ${randomResult.avg.toFixed(1)}% (100-trial average)`);
console.log(`Random Conflict Rate    : ${randomResult.conflictRate.toFixed(1)}% (< 65% score)`);
console.log("--------------------------------------------------------");
console.log(`CampusPair Avg Score    : ${campusResult.avg.toFixed(1)}%`);
console.log(`CampusPair Conflict Rate: ${campusResult.conflictRate.toFixed(1)}% (< 65% score)`);
console.log("--------------------------------------------------------");
console.log(`Net Harmony Improvement : +${improvement.toFixed(1)}% higher compatibility`);
console.log("========================================================\n");