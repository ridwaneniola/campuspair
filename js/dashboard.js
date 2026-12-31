/**
 * CampusPair — Live Student Match Dashboard (js/dashboard.js)
 * Pulls real student profiles and preferences from Supabase,
 * runs CampusMatcher.getRankedMatches(), persists roommate
 * requests inside `match_requests`, shows incoming requests with
 * Accept/Decline actions, renders the QR Code Hostel Pass,
 * powers live in-app chat with timestamps & typing indicator via Supabase Realtime,
 * and handles logout.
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
let incomingRequests = [];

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

/** Render incoming roommate requests sent TO the current user */
function renderIncomingRequests() {
  const section = document.getElementById("incoming-requests-section");
  const listEl = document.getElementById("incoming-requests-list");
  const badgeEl = document.getElementById("incoming-count-badge");
  if (!section || !listEl || !badgeEl) return;

  const pending = incomingRequests.filter((r) => r.status === "pending");

  if (!incomingRequests.length) {
    section.style.display = "none";
    return;
  }

  section.style.display = "block";
  badgeEl.textContent = pending.length;

  listEl.innerHTML = incomingRequests
    .map((req) => {
      const sender = allStudents.find((s) => s.id === req.sender_id);
      const name = sender ? sender.name : "Student";
      const meta = sender
        ? `${sender.department} · ${sender.level} · ${sender.hostelTier}`
        : "Roommate candidate";

      if (req.status === "accepted") {
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; padding:12px; background:#0d0d12; border:1px solid #10b981; border-radius:10px;">
            <div>
              <strong style="display:block;">${name}</strong>
              <small style="color:#a1a1aa;">${meta}</small>
            </div>
            <span class="tag emerald">Accepted</span>
          </div>
        `;
      }

      if (req.status === "declined") {
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; padding:12px; background:#0d0d12; border:1px solid #27272a; border-radius:10px; opacity:0.65;">
            <div>
              <strong style="display:block;">${name}</strong>
              <small style="color:#a1a1aa;">${meta}</small>
            </div>
            <span class="tag danger">Declined</span>
          </div>
        `;
      }

      return `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; padding:12px; background:#0d0d12; border:1px solid #27272a; border-radius:10px;">
          <div>
            <strong style="display:block;">${name}</strong>
            <small style="color:#a1a1aa;">${meta}</small>
          </div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-primary" style="width:auto; padding:8px 16px;" onclick="respondToRequest('${req.id}', 'accepted', this)">Accept</button>
            <button type="button" class="btn btn-secondary" style="width:auto; padding:8px 16px;" onclick="respondToRequest('${req.id}', 'declined', this)">Decline</button>
          </div>
        </div>
      `;
    })
    .join("");
}

/** Update a match_requests row to accepted or declined */
async function respondToRequest(requestId, newStatus, btnEl) {
  if (!requestId || !currentUser) return;
  if (btnEl) btnEl.disabled = true;

  const { error } = await window.db
    .from("match_requests")
    .update({ status: newStatus })
    .eq("id", requestId)
    .eq("receiver_id", currentUser.id);

  if (error) {
    alert(`Could not update request: ${error.message}`);
    if (btnEl) btnEl.disabled = false;
    return;
  }

  incomingRequests = incomingRequests.map((r) =>
    r.id === requestId ? { ...r, status: newStatus } : r
  );

  renderIncomingRequests();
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

      const safeName = match.name.replace(/'/g, "\\'");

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

          <div style="display:flex; gap:8px; margin-top:8px;">
            <button
              type="button"
              class="btn ${isRequested ? "btn-secondary" : "btn-primary"}"
              style="flex:1;"
              data-request-id="${match.id}"
              ${reqInfo?.status === "accepted" ? "disabled" : ""}
            >
              ${buttonText}
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              style="width:auto; padding-inline:16px;"
              onclick="openChat('${match.id}', '${safeName}')"
            >
              Chat
            </button>
          </div>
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

// --- A. GENERATE QR CODE HOSTEL PASS ---
function renderQRPass(profile, roomCode, hostelTier) {
  const card = document.getElementById("qr-pass-card");
  const info = document.getElementById("qr-pass-info");
  const box = document.getElementById("qr-code-box");
  if (!card || !roomCode || !window.QRCode) return;

  const displayName = profile.full_name || profile.name;
  const matricNo = profile.matric_no || profile.matricNo || "N/A";

  info.textContent = `${displayName} (${matricNo}) • Room ${roomCode} • ${hostelTier}`;
  box.innerHTML = "";

  new QRCode(box, {
    text: JSON.stringify({
      name: displayName,
      matric: matricNo,
      room: roomCode,
      hostel: hostelTier,
      status: "ALLOCATED"
    }),
    width: 140,
    height: 140
  });

  card.style.display = "block";
}

// --- B. LIVE SUPABASE REALTIME CHAT + TIMESTAMPS + TYPING INDICATOR ---
let activeChatUserId = null;
let chatChannel = null;
let typingTimeout = null;
let sendTypingTimer = null;

async function openChat(otherUserId, otherName) {
  activeChatUserId = otherUserId;
  document.getElementById("chat-title").textContent = otherName;
  document.getElementById("chat-modal").classList.add("is-open");

  const typingEl = document.getElementById("typing-indicator");
  if (typingEl) typingEl.style.display = "none";

  const myUser = await window.CampusAuth.getCurrentAuthUser();
  if (!myUser) return;

  const box = document.getElementById("chat-messages");
  box.innerHTML = "";

  // Load existing conversation
  const { data } = await window.db
    .from("messages")
    .select("*")
    .or(
      `and(sender_id.eq.${myUser.id},receiver_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},receiver_id.eq.${myUser.id})`
    )
    .order("created_at", { ascending: true });

  (data || []).forEach((msg) => appendMessage(msg, myUser.id));

  // Shared channel name so both users receive each other's messages & typing events
  const roomName = `chat-${[myUser.id, otherUserId].sort().join("-")}`;
  if (chatChannel) window.db.removeChannel(chatChannel);

  chatChannel = window.db
    .channel(roomName)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages" },
      (payload) => {
        const m = payload.new;
        const isBetweenUs =
          (m.sender_id === myUser.id && m.receiver_id === otherUserId) ||
          (m.sender_id === otherUserId && m.receiver_id === myUser.id);
        if (isBetweenUs) {
          appendMessage(m, myUser.id);
          if (m.sender_id === otherUserId && typingEl) {
            typingEl.style.display = "none";
          }
        }
      }
    )
    .on("broadcast", { event: "typing" }, ({ payload }) => {
      if (payload.userId !== otherUserId || !typingEl) return;
      typingEl.textContent = `${otherName} is typing...`;
      typingEl.style.display = "block";

      clearTimeout(typingTimeout);
      typingTimeout = setTimeout(() => {
        typingEl.style.display = "none";
      }, 2000);
    })
    .subscribe();
}

function appendMessage(msg, myId) {
  const box = document.getElementById("chat-messages");
  const isMe = msg.sender_id === myId;

  const wrap = document.createElement("div");
  wrap.className = `chat-bubble-wrap ${isMe ? "is-me" : "is-them"}`;

  const bubble = document.createElement("div");
  bubble.className = "chat-bubble";
  bubble.textContent = msg.content;

  const time = document.createElement("span");
  time.className = "chat-time";
  const created = msg.created_at ? new Date(msg.created_at) : new Date();
  time.textContent = created.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });

  wrap.appendChild(bubble);
  wrap.appendChild(time);
  box.appendChild(wrap);
  box.scrollTop = box.scrollHeight;
}

async function sendChatMessage() {
  const input = document.getElementById("chat-input");
  const text = input.value.trim();
  if (!text || !activeChatUserId) return;

  const myUser = await window.CampusAuth.getCurrentAuthUser();
  if (!myUser) return;

  input.value = "";
  const { error } = await window.db.from("messages").insert({
    sender_id: myUser.id,
    receiver_id: activeChatUserId,
    content: text
  });

  if (error) {
    alert(`Could not send message: ${error.message}`);
  }
}

function closeChat() {
  document.getElementById("chat-modal").classList.remove("is-open");
  const typingEl = document.getElementById("typing-indicator");
  if (typingEl) typingEl.style.display = "none";
  if (chatChannel) window.db.removeChannel(chatChannel);
}

// Broadcast "typing" & support pressing Enter to send
const chatInputEl = document.getElementById("chat-input");
if (chatInputEl) {
  chatInputEl.addEventListener("input", () => {
    if (!chatChannel || !currentUser || sendTypingTimer) return;
    chatChannel.send({
      type: "broadcast",
      event: "typing",
      payload: { userId: currentUser.id }
    });
    sendTypingTimer = setTimeout(() => {
      sendTypingTimer = null;
    }, 1000);
  });

  chatInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      sendChatMessage();
    }
  });
}

/** Load auth user, profiles + preferences, sent/incoming match_requests, and assigned room */
async function initDashboard() {
  const authUser = await window.CampusAuth.requireAuth();
  if (!authUser) return;

  // 1. Fetch all profiles joined with preferences
  const { data: profiles, error: profileError } = await window.db
    .from("profiles")
    .select(
      "id, full_name, matric_no, department, level, gender, hostel_tier, preferences ( sleep, cleanliness, study, guests, noise, cluster_label )"
    );

  if (profileError) {
    matchesGrid.innerHTML = `
      <div class="card empty-state">
        Could not load student profiles: ${profileError.message}
      </div>
    `;
    return;
  }

  const formattedStudents = [];

  for (const row of profiles || []) {
    const prefs = Array.isArray(row.preferences)
      ? row.preferences[0]
      : row.preferences;

    if (!prefs) continue;

    const studentObj = {
      id: row.id,
      name: row.full_name,
      matricNo: row.matric_no,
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

  // 2b. Fetch incoming requests sent TO this user
  const { data: incoming } = await window.db
    .from("match_requests")
    .select("id, sender_id, status")
    .eq("receiver_id", authUser.id);

  incomingRequests = incoming || [];
  renderIncomingRequests();

  // 3. Check if this student has been assigned a room and render QR pass
  const { data: assignedRoom } = await window.db
    .from("rooms")
    .select("room_code, hostel_tier")
    .or(`student_a_id.eq.${authUser.id},student_b_id.eq.${authUser.id}`)
    .maybeSingle();

  if (assignedRoom && assignedRoom.room_code) {
    renderQRPass(
      currentUser,
      assignedRoom.room_code,
      assignedRoom.hostel_tier || currentUser.hostelTier
    );
  }

  userClusterEl.textContent = currentUser.clusterLabel;
  welcomeSubtitle.textContent = `Showing live matches for ${currentUser.name} (${currentUser.hostelTier} tier).`;

  renderMatches();
}

searchInput.addEventListener("input", renderMatches);
minScoreFilter.addEventListener("change", renderMatches);
tierToggle.addEventListener("change", renderMatches);

const logoutBtn = document.getElementById("logout-btn");
if (logoutBtn) {
  logoutBtn.addEventListener("click", async () => {
    logoutBtn.disabled = true;
    logoutBtn.textContent = "Logging out...";

    if (window.CampusAuth && typeof window.CampusAuth.signOut === "function") {
      await window.CampusAuth.signOut();
    } else if (window.db) {
      await window.db.auth.signOut();
    }

    window.location.href = "index.html";
  });
}

initDashboard();