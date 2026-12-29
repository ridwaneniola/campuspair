/**
 * CampusPair — Live Student Match Dashboard (js/dashboard.js)
 * Pulls real student profiles and preferences from Supabase,
 * runs CampusMatcher.getRankedMatches(), and persists roommate
 * requests inside the `match_requests` table.
 */

const matchesGrid = document.getElementById("matches-grid");
const welcomeSubtitle = document.getElementById("welcome-subtitle");
const userClusterEl = document.getElementById("user-cluster");
const matchCountEl = document.getElementById("match-count");
const requestCountEl = document.getElementById("request-count");

const searchInput = document.getElementById("search-input");
const minScoreFilter = document.getElementById("min-score-filter");
const tierToggle = document.getElementById("tier-toggle");

let allStudents = [];
let currentUser = null;
// Map of receiver_id -> { id, status } for requests sent by currentUser
let sentRequestsMap = new Map();

/** Pick ring color based on compatibility percentage */
function getScoreColor(score) {
  if (score >= 85) return "#10b981"; // Emerald
  if (score >= 65) return "#d4af37"; // Gold
  return "#ef4444";                  // Coral / Warning
}

/** Send a new roommate request or cancel an existing one in Supabase */
async function toggleRequest(receiverId, buttonEl) {
  if (!currentUser || !receiverId) return;

  buttonEl.disabled = true;
  const existing = sentRequestsMap.get(receiverId);

  if (existing) {
    // Cancel pending request
    const { error } = await window.db
      .from("match_requests")
      .delete()
      .eq("id", existing.id)
      .eq("sender_id", currentUser.id);

    if (error) {
      alert(`Could not cancel request: ${error.message}`);
      buttonEl.disabled = false;
      return;
    }

    sentRequestsMap.delete(receiverId);
  } else {
    // Insert new pending request
    const { data, error } = await window.db
      .from("match_requests")
      .insert({
        sender_id: currentUser.id,
        receiver_id: receiverId,
        status: "pending"
      })
      .select("id, status")
      .single();

    if (error) {
      alert(`Could not send request: ${error.message}`);
      buttonEl.disabled = false;
      return;
    }

    sentRequestsMap.set(receiverId, { id: data.id, status: data.status });
  }

  renderMatches();
}

/** Render habit alignment mini-bars comparing currentUser vs candidate */
function buildHabitBars(userRaw, candRaw) {
  const features = window.CampusMatcher.FEATURES;
  return features
    .map((key) => {
      const diff = Math.abs((userRaw[key] ?? 3) - (candRaw[key] ?? 3));
      const pct = Math.max(10, Math.round((1 - diff / 4) * 100));
      return `
        <div class="habit-row">
          <span>${key}</span>
          <div class="bar-track">
            <div class="bar-fill" style="width: ${pct}%;"></div>
          </div>
          <span>${pct}%</span>
        </div>
      `;
    })
    .join("");
}

/** Main render loop: filters, scores, and builds match cards */
function renderMatches() {
  if (!currentUser) return;

  const query = searchInput.value.trim().toLowerCase();
  const minScore = Number(minScoreFilter.value);
  const enforceHostelTier = tierToggle.checked;

  let ranked = window.CampusMatcher.getRankedMatches(currentUser, allStudents, {
    enforceHostelTier,
    minScore
  });

  if (query) {
    ranked = ranked.filter(
      (m) =>
        m.name.toLowerCase().includes(query) ||
        m.department.toLowerCase().includes(query)
    );
  }

  matchCountEl.textContent = ranked.length;
  requestCountEl.textContent = sentRequestsMap.size;

  if (!ranked.length) {
    matchesGrid.innerHTML = `
      <div class="card empty-state">
        No live matches found yet for those filters. Try turning off "Same hostel tier only" or invite more students to register and complete the quiz.
      </div>
    `;
    return;
  }

  matchesGrid.innerHTML = ranked
    .map((match) => {
      const reqInfo = sentRequestsMap.get(match.id);
      const isRequested = Boolean(reqInfo);
      const ringColor = getScoreColor(match.score);

      const reasonTags = match.reasons
        .slice(0, 3)
        .map((r) => `<span class="tag emerald">${r}</span>`)
        .join("");

      const warningTags = match.warnings
        .map((w) => `<span class="tag danger">${w}</span>`)
        .join("");

      const buttonText = isRequested
        ? reqInfo.status === "accepted"
          ? "Match Accepted"
          : "Request Sent — Cancel"
        : "Send Roommate Request";

      return `
        <article class="card match-card">
          <div class="match-top">
            <div class="match-identity">
              <h3>${match.name}</h3>
              <p class="match-meta">${match.department} · ${match.level}</p>
            </div>
            <div class="score-ring" style="--score: ${match.score}; --ring-color: ${ringColor};">
              <span>${match.score}%</span>
            </div>
          </div>

          <div class="badge-row">
            <span class="tag gold">${match.clusterLabel}</span>
            <span class="tag">${match.hostelTier}</span>
          </div>

          <div class="habit-bars">
            ${buildHabitBars(currentUser.raw, match.raw)}
          </div>

          <div class="badge-row">
            ${reasonTags}
            ${warningTags}
          </div>

          <button
            type="button"
            class="btn ${isRequested ? "btn-secondary" : "btn-primary"}"
            data-request-id="${match.id}"
            ${reqInfo?.status === "accepted" ? "disabled" : ""}
          >
            ${buttonText}
          </button>
        </article>
      `;
    })
    .join("");

  matchesGrid.querySelectorAll("[data-request-id]").forEach((btn) => {
    if (!btn.disabled) {
      btn.addEventListener("click", () =>
        toggleRequest(btn.dataset.requestId, btn)
      );
    }
  });
}

/** Load auth user, profiles + preferences, and sent match_requests from Supabase */
async function initDashboard() {
  const authUser = await window.CampusAuth.requireAuth();
  if (!authUser) return;

  // 1. Fetch all profiles joined with preferences
  const { data: profiles, error: profileError } = await window.db
    .from("profiles")
    .select(
      "id, full_name, department, level, gender, hostel_tier, preferences ( sleep, cleanliness, study, guests, noise, cluster_label )"
    );

  if (profileError) {
    matchesGrid.innerHTML = `
      <div class="card empty-state">
        Could not load student profiles: ${profileError.message}
      </div>
    `;
    return;
  }

  // Normalize Supabase rows into the format CampusMatcher expects
  const formattedStudents = [];

  for (const row of profiles || []) {
    const prefs = Array.isArray(row.preferences)
      ? row.preferences[0]
      : row.preferences;

    if (!prefs) continue; // Skip students who haven't completed the quiz yet

    const studentObj = {
      id: row.id,
      name: row.full_name,
      department: row.department || "Computer Science",
      level: row.level || "ND 1",
      gender: row.gender,
      hostelTier: row.hostel_tier || "standard",
      clusterLabel: prefs.cluster_label || "Balanced & Flexible",
      raw: {
        sleep: prefs.sleep,
        cleanliness: prefs.cleanliness,
        study: prefs.study,
        guests: prefs.guests,
        noise: prefs.noise
      }
    };

    if (row.id === authUser.id) {
      currentUser = studentObj;
    } else {
      formattedStudents.push(studentObj);
    }
  }

  // If the logged-in user hasn't taken the quiz yet, send them to quiz.html
  if (!currentUser) {
    window.location.href = "quiz.html";
    return;
  }

  allStudents = formattedStudents;

  // 2. Fetch requests already sent by this user
  const { data: requests } = await window.db
    .from("match_requests")
    .select("id, receiver_id, status")
    .eq("sender_id", authUser.id);

  sentRequestsMap = new Map(
    (requests || []).map((r) => [r.receiver_id, { id: r.id, status: r.status }])
  );

  userClusterEl.textContent = currentUser.clusterLabel;
  welcomeSubtitle.textContent = `Showing live matches for ${currentUser.name} (${currentUser.hostelTier} tier).`;

  renderMatches();
}

searchInput.addEventListener("input", renderMatches);
minScoreFilter.addEventListener("change", renderMatches);
tierToggle.addEventListener("change", renderMatches);

initDashboard();