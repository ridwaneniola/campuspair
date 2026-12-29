/**
 * CampusPair — Predictive Matching Engine (js/matcher.js)
 * Pure Vanilla JavaScript implementation of:
 * 1. Feature normalization (1–5 scale -> 0.0–1.0 vector)
 * 2. Hard-constraint filtering (gender & hostel tier)
 * 3. Weighted Euclidean Distance compatibility scoring
 * 4. K-Means Clustering (groups students into lifestyle clusters)
 * 5. Explainability layer (human-readable match reasons)
 */

const FEATURES = ["sleep", "cleanliness", "study", "guests", "noise"];

// Dealbreakers (sleep & noise) carry heavier weight in compatibility scoring
const FEATURE_WEIGHTS = {
  sleep: 1.5,
  cleanliness: 1.2,
  study: 1.2,
  guests: 1.0,
  noise: 1.4
};

const WEIGHT_ARRAY = FEATURES.map((f) => FEATURE_WEIGHTS[f]);
const MAX_WEIGHTED_DIST = Math.sqrt(WEIGHT_ARRAY.reduce((sum, w) => sum + w, 0));

/** Normalize raw 1–5 habit score to 0.00–1.00 */
function normalizeValue(val) {
  return (Number(val) - 1) / 4;
}

/** Convert a student's raw habit object into a normalized numeric vector */
function toVector(raw) {
  return FEATURES.map((key) => normalizeValue(raw[key] ?? 3));
}

/** Calculate Weighted Euclidean Distance between two normalized vectors */
function weightedEuclideanDistance(vecA, vecB) {
  let sumSq = 0;
  for (let i = 0; i < vecA.length; i++) {
    const diff = vecA[i] - vecB[i];
    sumSq += WEIGHT_ARRAY[i] * diff * diff;
  }
  return Math.sqrt(sumSq);
}

/** Convert distance into a 0–100% compatibility score */
function calculateCompatibility(rawA, rawB) {
  const vecA = toVector(rawA);
  const vecB = toVector(rawB);
  const dist = weightedEuclideanDistance(vecA, vecB);
  const score = (1 - dist / MAX_WEIGHTED_DIST) * 100;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/** Assign a readable label to a cluster centroid */
function labelCentroid(centroid) {
  const [sleep, cleanliness, study, guests, noise] = centroid;

  if (sleep <= 0.35 && noise <= 0.35 && study <= 0.35) {
    return "Quiet Early Riser";
  }
  if (sleep >= 0.65 && noise >= 0.6 && guests >= 0.6) {
    return "Social Night Owl";
  }
  if (cleanliness >= 0.7 && study <= 0.4) {
    return "Structured & Tidy Studier";
  }
  return "Balanced & Flexible";
}

/**
 * K-Means Clustering Algorithm
 * Groups students into `k` distinct clusters based on normalized vectors.
 */
function runKMeans(students, k = 4, maxIterations = 20) {
  if (!students.length) return [];

  const clusterCount = Math.min(k, students.length);
  const vectors = students.map((s) => toVector(s.raw));

  // Deterministic initialization: spread initial centroids evenly across the dataset
  let centroids = [];
  for (let i = 0; i < clusterCount; i++) {
    const idx = Math.floor((i * vectors.length) / clusterCount);
    centroids.push([...vectors[idx]]);
  }

  let assignments = new Array(students.length).fill(0);

  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false;

    // Step 1: Assign each student to the nearest centroid
    for (let i = 0; i < vectors.length; i++) {
      let bestCluster = 0;
      let bestDist = Infinity;

      for (let c = 0; c < clusterCount; c++) {
        const dist = weightedEuclideanDistance(vectors[i], centroids[c]);
        if (dist < bestDist) {
          bestDist = dist;
          bestCluster = c;
        }
      }

      if (assignments[i] !== bestCluster) {
        assignments[i] = bestCluster;
        changed = true;
      }
    }

    if (!changed) break;

    // Step 2: Recalculate centroids as the mean of assigned vectors
    const sums = Array.from({ length: clusterCount }, () =>
      new Array(FEATURES.length).fill(0)
    );
    const counts = new Array(clusterCount).fill(0);

    for (let i = 0; i < vectors.length; i++) {
      const c = assignments[i];
      counts[c]++;
      for (let f = 0; f < FEATURES.length; f++) {
        sums[c][f] += vectors[i][f];
      }
    }

    for (let c = 0; c < clusterCount; c++) {
      if (counts[c] > 0) {
        centroids[c] = sums[c].map((val) => val / counts[c]);
      }
    }
  }

  const labels = centroids.map((centroid) => labelCentroid(centroid));

  return students.map((student, i) => ({
    ...student,
    vector: vectors[i],
    clusterId: assignments[i],
    clusterLabel: labels[assignments[i]]
  }));
}

/** Generate plain-English match explanations for a pair of students */
function generateReasons(rawA, rawB) {
  const reasons = [];

  if (Math.abs(rawA.sleep - rawB.sleep) <= 1) {
    reasons.push("Aligned sleep schedule");
  }
  if (Math.abs(rawA.cleanliness - rawB.cleanliness) <= 1) {
    reasons.push("Similar cleanliness standards");
  }
  if (Math.abs(rawA.study - rawB.study) <= 1) {
    reasons.push("Compatible study environment");
  }
  if (Math.abs(rawA.noise - rawB.noise) <= 1) {
    reasons.push("Matching noise tolerance");
  }
  if (Math.abs(rawA.guests - rawB.guests) <= 1) {
    reasons.push("Same guest/visitor preference");
  }

  // Flag major conflicts if any exist
  const warnings = [];
  if (Math.abs(rawA.sleep - rawB.sleep) >= 3) {
    warnings.push("Opposite sleep schedules");
  }
  if (Math.abs(rawA.noise - rawB.noise) >= 3) {
    warnings.push("Noise tolerance clash");
  }

  return { reasons, warnings };
}

/**
 * Main Entry Point: Get ranked roommate matches for a target student
 */
function getRankedMatches(currentUser, allStudents, options = {}) {
  const { enforceHostelTier = true, minScore = 0 } = options;

  // Hard-constraint filter: respect same gender & optional hostel tier
  const filteredPool = allStudents.filter((candidate) => {
    if (candidate.id === currentUser.id) return false;
    if (currentUser.gender && candidate.gender !== currentUser.gender) {
      return false;
    }
    if (
      enforceHostelTier &&
      currentUser.hostelTier &&
      candidate.hostelTier !== currentUser.hostelTier
    ) {
      return false;
    }
    return true;
  });

  // Cluster the filtered pool
  const clustered = runKMeans([currentUser, ...filteredPool], 4);
  const currentClustered = clustered[0];
  const candidatesClustered = clustered.slice(1);

  // Score and explain every candidate
  return candidatesClustered
    .map((candidate) => {
      const score = calculateCompatibility(currentUser.raw, candidate.raw);
      const { reasons, warnings } = generateReasons(
        currentUser.raw,
        candidate.raw
      );

      return {
        ...candidate,
        score,
        sameCluster: candidate.clusterId === currentClustered.clusterId,
        reasons,
        warnings
      };
    })
    .filter((m) => m.score >= minScore)
    .sort((a, b) => b.score - a.score);
}

// Expose globally for plain HTML/JS pages
window.CampusMatcher = {
  FEATURES,
  FEATURE_WEIGHTS,
  normalizeValue,
  toVector,
  calculateCompatibility,
  runKMeans,
  generateReasons,
  getRankedMatches
};