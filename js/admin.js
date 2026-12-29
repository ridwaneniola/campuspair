/**
 * CampusPair — Live Admin Allocation & Analytics (js/admin.js)
 * Reads real students from Supabase (`profiles` + `preferences`),
 * runs K-Means clustering, greedily auto-pairs compatible roommates,
 * and saves allocated rooms into the Supabase `rooms` table.
 */

const kpiTotal = document.getElementById("kpi-total");
const kpiHarmony = document.getElementById("kpi-harmony");
const kpiRooms = document.getElementById("kpi-rooms");
const kpiConflicts = document.getElementById("kpi-conflicts");
const clusterBarsEl = document.getElementById("cluster-bars");
const allocationTbody = document.getElementById("allocation-tbody");
const rerunBtn = document.getElementById("rerun-btn");

let studentsPool = [];

/** Group students by gender + hostelTier and greedily pair highest compatibility */
function autoPairStudents(clusteredStudents) {
  const groups = {};

  clusteredStudents.forEach((student) => {
    const key = `${student.gender}__${student.hostelTier}`;
    if (!groups[key]) groups[key] = [];
    groups[key].push(student);
  });

  const rooms = [];
  let roomNumber = 101;

  Object.entries(groups).forEach(([key, group]) => {
    const [gender, tier] = key.split("__");
    const blockPrefix = gender === "female" ? "F" : "M";
    const unassigned = [...group];

    while (unassigned.length >= 2) {
      const studentA = unassigned.shift();

      let bestIdx = 0;
      let bestScore = -1;

      for (let i = 0; i < unassigned.length; i++) {
        const score = window.CampusMatcher.calculateCompatibility(
          studentA.raw,
          unassigned[i].raw
        );
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }

      const studentB = unassigned.splice(bestIdx, 1)[0];
      const { warnings } = window.CampusMatcher.generateReasons(
        studentA.raw,
        studentB.raw
      );

      rooms.push({
        room: `${blockPrefix}-${roomNumber++}`,
        gender,
        tier,
        studentA,
        studentB,
        score: bestScore,
        conflict: bestScore < 65 || warnings.length > 0
      });
    }

    if (unassigned.length === 1) {
      rooms.push({
        room: "WAIT",
        gender,
        tier,
        studentA: unassigned[0],
        studentB: null,
        score: null,
        conflict: false
      });
    }
  });

  return rooms;
}

/** Save allocated room pairs into the Supabase `rooms` table */
async function saveRoomsToSupabase(rooms) {
  const rowsToSave = rooms
    .filter((r) => r.studentB !== null)
    .map((r) => ({
      room_code: r.room,
      hostel_tier: r.tier,
      gender: r.gender,
      student_a_id: r.studentA.id,
      student_b_id: r.studentB.id,
      compatibility_score: r.score,
      has_conflict: r.conflict,
      assigned_at: new Date().toISOString()
    }));

  if (!rowsToSave.length) return;

  const { error } = await window.db
    .from("rooms")
    .upsert(rowsToSave, { onConflict: "room_code" });

  if (error) {
    console.error("Failed to save rooms:", error);
    alert(`Allocations calculated, but saving to Supabase failed: ${error.message}`);
  }
}

/** Render cluster distribution bars */
function renderClusters(clustered) {
  const counts = {};
  clustered.forEach((s) => {
    counts[s.clusterLabel] = (counts[s.clusterLabel] || 0) + 1;
  });

  const total = clustered.length || 1;
  clusterBarsEl.innerHTML = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([label, count]) => {
      const pct = Math.round((count / total) * 100);
      return `
        <div>
          <div class="cluster-row-head">
            <strong>${label}</strong>
            <span>${count} students (${pct}%)</span>
          </div>
          <div class="bar-track" style="height: 8px;">
            <div class="bar-fill" style="width: ${pct}%;"></div>
          </div>
        </div>
      `;
    })
    .join("");
}

/** Render auto-paired room allocation table */
function renderAllocations(rooms) {
  if (!rooms.length) {
    allocationTbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align: center; color: var(--text-secondary); padding: 2rem;">
          No students have completed the lifestyle quiz yet.
        </td>
      </tr>
    `;
    return;
  }

  allocationTbody.innerHTML = rooms
    .map((item) => {
      if (!item.studentB) {
        return `
          <tr>
            <td><strong>${item.room}</strong></td>
            <td>
              ${item.studentA.name}
              <small>Awaiting matching partner (${item.studentA.clusterLabel})</small>
            </td>
            <td><span class="tag">${item.tier}</span></td>
            <td>—</td>
            <td><span class="tag gold">Waitlist</span></td>
          </tr>
        `;
      }

      const scoreClass =
        item.score >= 85 ? "good" : item.score >= 65 ? "mid" : "low";
      const statusBadge = item.conflict
        ? `<span class="tag danger">Review Conflict</span>`
        : `<span class="tag emerald">Paired</span>`;

      return `
        <tr>
          <td><strong>${item.room}</strong></td>
          <td>
            ${item.studentA.name} &amp; ${item.studentB.name}
            <small>${item.studentA.department} / ${item.studentB.department}</small>
          </td>
          <td><span class="tag">${item.tier}</span></td>
          <td><span class="score-pill ${scoreClass}">${item.score}%</span></td>
          <td>${statusBadge}</td>
        </tr>
      `;
    })
    .join("");
}

/** Run clustering, pair students, update KPIs, and persist to Supabase */
async function runPipeline(persist = false) {
  if (!studentsPool.length) {
    renderAllocations([]);
    return;
  }

  const clustered = window.CampusMatcher.runKMeans(studentsPool, 4);
  const rooms = autoPairStudents(clustered);

  const pairedRooms = rooms.filter((r) => r.studentB !== null);
  const conflicts = pairedRooms.filter((r) => r.conflict).length;
  const avgHarmony = pairedRooms.length
    ? Math.round(
        pairedRooms.reduce((sum, r) => sum + r.score, 0) / pairedRooms.length
      )
    : 0;

  kpiTotal.textContent = clustered.length;
  kpiHarmony.textContent = `${avgHarmony}%`;
  kpiRooms.textContent = pairedRooms.length;
  kpiConflicts.textContent = conflicts;

  renderClusters(clustered);
  renderAllocations(rooms);

  if (persist) {
    rerunBtn.disabled = true;
    rerunBtn.textContent = "Saving Allocations...";
    await saveRoomsToSupabase(rooms);
    rerunBtn.disabled = false;
    rerunBtn.textContent = "Re-Run Clustering & Auto-Pair";
  }
}

/** Load auth user and live students from Supabase */
async function initAdmin() {
  const authUser = await window.CampusAuth.requireAuth();
  if (!authUser) return;

  const { data: profiles, error } = await window.db
    .from("profiles")
    .select(
      "id, full_name, department, level, gender, hostel_tier, preferences ( sleep, cleanliness, study, guests, noise, cluster_label )"
    );

  if (error) {
    allocationTbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align: center; color: #fca5a5; padding: 2rem;">
          Could not load students from Supabase: ${error.message}
        </td>
      </tr>
    `;
    return;
  }

  studentsPool = [];

  for (const row of profiles || []) {
    const prefs = Array.isArray(row.preferences)
      ? row.preferences[0]
      : row.preferences;

    if (!prefs) continue;

    studentsPool.push({
      id: row.id,
      name: row.full_name,
      department: row.department || "Computer Science",
      level: row.level || "ND 1",
      gender: row.gender,
      hostelTier: row.hostel_tier || "standard",
      raw: {
        sleep: prefs.sleep,
        cleanliness: prefs.cleanliness,
        study: prefs.study,
        guests: prefs.guests,
        noise: prefs.noise
      }
    });
  }

  await runPipeline(false);
}

rerunBtn.addEventListener("click", () => runPipeline(true));
initAdmin();