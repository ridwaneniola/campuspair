/**
 * CampusPair — Live Lifestyle Profiling Quiz (js/quiz.js)
 * Loads and saves student preferences directly to Supabase (`preferences` table)
 * and updates `hostel_tier` and `department` in the `profiles` table.
 */

const SLIDER_LABELS = {
  sleep: {
    1: "Early Bird (9–10 PM)",
    2: "Early Sleeper (10:30 PM)",
    3: "Balanced (11:30 PM)",
    4: "Late Sleeper (1 AM)",
    5: "Night Owl (2 AM+)"
  },
  cleanliness: {
    1: "Very Casual",
    2: "Relaxed",
    3: "Balanced",
    4: "Tidy",
    5: "Spotless Daily"
  },
  study: {
    1: "Complete Silence",
    2: "Quiet Focus",
    3: "Low Background",
    4: "Music / Talking OK",
    5: "Group Study Hub"
  },
  guests: {
    1: "No Visitors",
    2: "Occasional",
    3: "Weekend Guests",
    4: "Regular Visitors",
    5: "Open Door / Social"
  },
  noise: {
    1: "Very Quiet",
    2: "Calm / Low",
    3: "Moderate",
    4: "Active",
    5: "Lively / Loud OK"
  }
};

const quizForm = document.getElementById("quiz-form");
const hostelTierEl = document.getElementById("hostel-tier");
const departmentEl = document.getElementById("department");
const vectorPreviewEl = document.getElementById("vector-preview");
const clusterLabelEl = document.getElementById("cluster-label");
const quizMessageEl = document.getElementById("quiz-message");
const submitBtn = quizForm.querySelector('button[type="submit"]');

const sliderIds = ["sleep", "cleanliness", "study", "guests", "noise"];
let currentUserId = null;

/** Convert raw 1–5 score to normalized 0.00–1.00 value */
function normalize(value) {
  return (Number(value) - 1) / 4;
}

/** Lightweight rule-based cluster label stored alongside preferences */
function predictCluster(raw) {
  if (raw.sleep <= 2 && raw.noise <= 2 && raw.study <= 2) {
    return "Quiet Early Riser";
  }
  if (raw.sleep >= 4 && raw.noise >= 4 && raw.guests >= 4) {
    return "Social Night Owl";
  }
  if (raw.cleanliness >= 4 && raw.study <= 2) {
    return "Structured & Tidy Studier";
  }
  return "Balanced & Flexible";
}

/** Refresh live badge labels, normalized vector box, and cluster preview */
function updateLivePreview() {
  const raw = {};
  const normalized = {};

  sliderIds.forEach((id) => {
    const val = Number(document.getElementById(id).value);
    raw[id] = val;
    normalized[id] = normalize(val);

    const badge = document.getElementById(`label-${id}`);
    if (badge && SLIDER_LABELS[id][val]) {
      badge.textContent = SLIDER_LABELS[id][val];
    }
  });

  vectorPreviewEl.innerHTML = [
    `sleep:       ${normalized.sleep.toFixed(2)}`,
    `cleanliness: ${normalized.cleanliness.toFixed(2)}`,
    `study:       ${normalized.study.toFixed(2)}`,
    `guests:      ${normalized.guests.toFixed(2)}`,
    `noise:       ${normalized.noise.toFixed(2)}`
  ].join("<br />");

  clusterLabelEl.textContent = predictCluster(raw);
}

function showMessage(text, type = "success") {
  quizMessageEl.textContent = text;
  quizMessageEl.className = `form-message ${type}`;
}

function setLoading(isLoading) {
  submitBtn.disabled = isLoading;
  submitBtn.textContent = isLoading ? "Saving to Database..." : "Save & Find My Matches";
}

/** Verify auth and pre-fill form from Supabase `profiles` & `preferences` */
async function initQuiz() {
  const user = await window.CampusAuth.requireAuth();
  if (!user) return;
  currentUserId = user.id;

  // Fetch existing profile fields
  const { data: profile } = await window.db
    .from("profiles")
    .select("department, hostel_tier")
    .eq("id", currentUserId)
    .maybeSingle();

  if (profile) {
    if (profile.department) departmentEl.value = profile.department;
    if (profile.hostel_tier) hostelTierEl.value = profile.hostel_tier;
  }

  // Fetch existing quiz preferences if returning to edit
  const { data: prefs } = await window.db
    .from("preferences")
    .select("sleep, cleanliness, study, guests, noise")
    .eq("user_id", currentUserId)
    .maybeSingle();

  if (prefs) {
    sliderIds.forEach((id) => {
      if (prefs[id] !== undefined && prefs[id] !== null) {
        document.getElementById(id).value = prefs[id];
      }
    });
  }

  updateLivePreview();
}

// Attach live slider listeners
sliderIds.forEach((id) => {
  document.getElementById(id).addEventListener("input", updateLivePreview);
});

// Save directly to Supabase on submit
quizForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUserId) return;

  setLoading(true);
  quizMessageEl.className = "form-message hidden";

  const raw = {};
  sliderIds.forEach((id) => {
    raw[id] = Number(document.getElementById(id).value);
  });

  const hostelTier = hostelTierEl.value;
  const department = departmentEl.value.trim();
  const clusterLabel = predictCluster(raw);

  // 1. Update hostel_tier & department in `profiles`
  const { error: profileError } = await window.db
    .from("profiles")
    .update({
      hostel_tier: hostelTier,
      department
    })
    .eq("id", currentUserId);

  if (profileError) {
    setLoading(false);
    showMessage(`Could not update profile: ${profileError.message}`, "error");
    return;
  }

  // 2. Upsert habits into `preferences`
  const { error: prefsError } = await window.db
    .from("preferences")
    .upsert(
      {
        user_id: currentUserId,
        sleep: raw.sleep,
        cleanliness: raw.cleanliness,
        study: raw.study,
        guests: raw.guests,
        noise: raw.noise,
        cluster_label: clusterLabel,
        updated_at: new Date().toISOString()
      },
      { onConflict: "user_id" }
    );

  if (prefsError) {
    setLoading(false);
    showMessage(`Could not save preferences: ${prefsError.message}`, "error");
    return;
  }

  showMessage("Preferences saved! Loading your matches...", "success");
  setTimeout(() => {
    window.location.href = "dashboard.html";
  }, 800);
});

initQuiz();