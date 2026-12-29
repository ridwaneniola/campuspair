/**
 * CampusPair — Supabase Client Configuration (js/config.js)
 * Loaded via CDN on every page; exposes `window.db` for Auth and PostgreSQL queries.
 */

const SUPABASE_URL = "https://shepxwyuwyxqfauxmgrq.supabase.co/rest/v1/";
const SUPABASE_ANON_KEY = "sb_publishable_urSehqDlO3ucc1CRqoADPg_mzQUEIkT";

if (!window.supabase) {
  console.error("Supabase CDN script did not load. Check your <script> tag order.");
}

// Initialize the client and expose globally as `window.db`
window.db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/** Helper: Get the currently logged-in user (or null) */
async function getCurrentAuthUser() {
  const { data, error } = await window.db.auth.getUser();
  if (error || !data?.user) return null;
  return data.user;
}

/** Helper: Redirect unauthenticated visitors back to index.html */
async function requireAuth() {
  const user = await getCurrentAuthUser();
  if (!user) {
    window.location.href = "index.html";
    return null;
  }
  return user;
}

window.CampusAuth = {
  getCurrentAuthUser,
  requireAuth
};