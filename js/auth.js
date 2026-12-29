/**
 * CampusPair — Live Authentication (js/auth.js)
 * Wires index.html login, registration, and logout to Supabase Auth
 * and the `profiles` table using `window.db` from js/config.js.
 */

const tabLogin = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");
const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const formMessage = document.getElementById("form-message");

function showMessage(text, type = "success") {
  if (!formMessage) return;
  formMessage.textContent = text;
  formMessage.className = `form-message ${type}`;
}

function clearMessage() {
  if (!formMessage) return;
  formMessage.className = "form-message hidden";
  formMessage.textContent = "";
}

function setLoading(button, isLoading, defaultText, loadingText) {
  if (!button) return;
  button.disabled = isLoading;
  button.textContent = isLoading ? loadingText : defaultText;
}

/** Route user based on their role and whether they completed the quiz */
async function redirectByRole(userId) {
  const { data: profile } = await window.db
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();

  if (profile?.role === "admin") {
    window.location.href = "admin.html";
    return;
  }

  // Check if student has already submitted preferences
  const { data: prefs } = await window.db
    .from("preferences")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();

  window.location.href = prefs ? "dashboard.html" : "quiz.html";
}

/** Sign out and return to landing page */
async function logout() {
  await window.db.auth.signOut();
  localStorage.removeItem("campuspair_user");
  window.location.href = "index.html";
}

// Expose logout helper alongside js/config.js helpers
if (window.CampusAuth) {
  window.CampusAuth.logout = logout;
}

// Tab switching (Log In / Register)
if (tabLogin && tabRegister && loginForm && registerForm) {
  tabLogin.addEventListener("click", () => {
    tabLogin.classList.add("active");
    tabLogin.setAttribute("aria-selected", "true");
    tabRegister.classList.remove("active");
    tabRegister.setAttribute("aria-selected", "false");
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");
    clearMessage();
  });

  tabRegister.addEventListener("click", () => {
    tabRegister.classList.add("active");
    tabRegister.setAttribute("aria-selected", "true");
    tabLogin.classList.remove("active");
    tabLogin.setAttribute("aria-selected", "false");
    registerForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
    clearMessage();
  });
}

// Handle Login Form
if (loginForm) {
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearMessage();

    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    const submitBtn = loginForm.querySelector('button[type="submit"]');

    setLoading(submitBtn, true, "Log In to CampusPair", "Signing in...");

    const { data, error } = await window.db.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      setLoading(submitBtn, false, "Log In to CampusPair", "Signing in...");
      showMessage(error.message, "error");
      return;
    }

    showMessage("Signed in! Redirecting...", "success");
    await redirectByRole(data.user.id);
  });
}

// Handle Registration Form
if (registerForm) {
  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearMessage();

    const fullName = document.getElementById("reg-name").value.trim();
    const matricNo = document.getElementById("reg-matric").value.trim();
    const gender = document.getElementById("reg-gender").value;
    const email = document.getElementById("reg-email").value.trim();
    const password = document.getElementById("reg-password").value;
    const submitBtn = registerForm.querySelector('button[type="submit"]');

    setLoading(submitBtn, true, "Create Student Account", "Creating account...");

    // Step 1: Create Supabase Auth account
    const { data, error } = await window.db.auth.signUp({
      email,
      password
    });

    if (error) {
      setLoading(submitBtn, false, "Create Student Account", "Creating account...");
      showMessage(error.message, "error");
      return;
    }

    // If email confirmation is enabled in Supabase, data.session will be null
    if (!data.session) {
      setLoading(submitBtn, false, "Create Student Account", "Creating account...");
      showMessage(
        "Account created! Please check your email to confirm before logging in.",
        "success"
      );
      return;
    }

    // Step 2: Insert student record into the `profiles` table
    const { error: profileError } = await window.db.from("profiles").insert({
      id: data.user.id,
      full_name: fullName,
      matric_no: matricNo,
      gender,
      role: "student"
    });

    if (profileError) {
      setLoading(submitBtn, false, "Create Student Account", "Creating account...");
      showMessage(
        `Account created, but profile failed to save: ${profileError.message}`,
        "error"
      );
      return;
    }

    showMessage(`Welcome, ${fullName}! Taking you to the lifestyle quiz...`, "success");
    window.location.href = "quiz.html";
  });
}

// Auto-redirect if user already has an active session on index.html
(async () => {
  if (!window.db) return;
  const user = await window.CampusAuth.getCurrentAuthUser();
  if (user && loginForm) {
    await redirectByRole(user.id);
  }
})();