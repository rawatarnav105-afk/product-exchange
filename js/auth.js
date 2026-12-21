/* ==========================================================================
   JECRC Hostel Exchange — Login, Sign Up & Email OTP Logic (js/auth.js)
   Handles:
   - Strict @jecrcu.edu.in validation
   - Hostel selection (BH-1, BH-2, BH-3, GIRLS HOSTEL)
   - 6-digit OTP input boxes with auto-advance & paste support
   - Password login, OTP login, and Forgot Password reset
   ========================================================================== */

(function () {
  const activeUsersText = document.getElementById("activeUsersText");
  const modeBanner = document.getElementById("modeBanner");
  const authAlert = document.getElementById("authAlert");
  const devOtpBanner = document.getElementById("devOtpBanner");

  const tabLogin = document.getElementById("tabLogin");
  const tabSignup = document.getElementById("tabSignup");

  const loginForm = document.getElementById("loginForm");
  const signupForm = document.getElementById("signupForm");
  const otpForm = document.getElementById("otpForm");
  const resetRequestForm = document.getElementById("resetRequestForm");

  const otpBoxes = Array.from(document.querySelectorAll(".otp-box"));
  const otpInstruction = document.getElementById("otpInstruction");
  const resetNewPwGroup = document.getElementById("resetNewPwGroup");
  const resendOtpBtn = document.getElementById("resendOtpBtn");

  // Track which OTP flow is currently active
  let otpContext = {
    purpose: "signup", // "signup" | "login" | "reset"
    email: "",
    password: "",
    hostel: ""
  };
  let resendTimerId = null;

  function showAlert(message, type = "error") {
    authAlert.textContent = message;
    authAlert.className = `alert alert-${type}`;
    authAlert.classList.remove("hidden");
  }

  function clearAlerts() {
    authAlert.classList.add("hidden");
    devOtpBanner.classList.add("hidden");
  }

  function showDevOtpIfPresent(response) {
    if (response && response.dev_otp) {
      devOtpBanner.innerHTML =
        `<strong>Local Test OTP:</strong> <code>${escapeHtml(response.dev_otp)}</code> ` +
        `(Shown only because SMTP email is not configured yet. Configure <code>backend/.env</code> to send real emails.)`;
      devOtpBanner.classList.remove("hidden");
    } else {
      devOtpBanner.classList.add("hidden");
    }
  }

  function setActivePanel(panel) {
    clearAlerts();
    loginForm.classList.add("hidden");
    signupForm.classList.add("hidden");
    otpForm.classList.add("hidden");
    resetRequestForm.classList.add("hidden");

    if (panel === "login") {
      tabLogin.classList.add("active");
      tabSignup.classList.remove("active");
      loginForm.classList.remove("hidden");
    } else if (panel === "signup") {
      tabSignup.classList.add("active");
      tabLogin.classList.remove("active");
      signupForm.classList.remove("hidden");
    } else if (panel === "otp") {
      otpForm.classList.remove("hidden");
    } else if (panel === "reset") {
      tabLogin.classList.add("active");
      tabSignup.classList.remove("active");
      resetRequestForm.classList.remove("hidden");
    }
  }

  function startResendCooldown(seconds = 60) {
    if (resendTimerId) clearInterval(resendTimerId);
    let left = seconds;
    resendOtpBtn.disabled = true;
    resendOtpBtn.textContent = `Resend OTP (${left}s)`;
    resendTimerId = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(resendTimerId);
        resendOtpBtn.disabled = false;
        resendOtpBtn.textContent = "Resend OTP";
      } else {
        resendOtpBtn.textContent = `Resend OTP (${left}s)`;
      }
    }, 1000);
  }

  function clearOtpBoxes() {
    otpBoxes.forEach((b) => (b.value = ""));
    otpBoxes[0].focus();
  }

  function readOtpValue() {
    return otpBoxes.map((b) => b.value.trim()).join("");
  }

  function openOtpStep(purpose, email, response) {
    otpContext.purpose = purpose;
    otpContext.email = email;
    setActivePanel("otp");
    clearOtpBoxes();
    resetNewPwGroup.classList.toggle("hidden", purpose !== "reset");
    otpInstruction.innerHTML =
      `Enter the 6-digit OTP sent to <strong>${escapeHtml(email)}</strong>.`;
    showDevOtpIfPresent(response);
    startResendCooldown(60);
    if (response && response.message) {
      showAlert(response.message, "success");
    }
  }

  // ---- Password Show/Hide Buttons ----
  document.querySelectorAll(".pw-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.dataset.target);
      const isHidden = input.type === "password";
      input.type = isHidden ? "text" : "password";
      btn.textContent = isHidden ? "Hide" : "Show";
    });
  });

  // ---- 6-Digit OTP Input UX ----
  otpBoxes.forEach((box, idx) => {
    box.addEventListener("input", () => {
      box.value = box.value.replace(/\D/g, "").slice(0, 1);
      if (box.value && idx < otpBoxes.length - 1) {
        otpBoxes[idx + 1].focus();
      }
    });
    box.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && !box.value && idx > 0) {
        otpBoxes[idx - 1].focus();
      }
    });
    box.addEventListener("paste", (e) => {
      e.preventDefault();
      const digits = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 6);
      digits.split("").forEach((d, i) => {
        if (otpBoxes[i]) otpBoxes[i].value = d;
      });
      const focusIdx = Math.min(digits.length, otpBoxes.length - 1);
      otpBoxes[focusIdx].focus();
    });
  });

  // ---- Tabs & Navigation Links ----
  tabLogin.addEventListener("click", () => setActivePanel("login"));
  tabSignup.addEventListener("click", () => setActivePanel("signup"));
  document.getElementById("forgotPwBtn").addEventListener("click", () => setActivePanel("reset"));
  document.getElementById("backToLoginBtn").addEventListener("click", () => setActivePanel("login"));
  document.getElementById("otpBackBtn").addEventListener("click", () => {
    if (otpContext.purpose === "signup") setActivePanel("signup");
    else if (otpContext.purpose === "reset") setActivePanel("reset");
    else setActivePanel("login");
  });

  // ---- Login with Password ----
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlerts();
    const email = document.getElementById("loginEmail").value.trim().toLowerCase();
    const password = document.getElementById("loginPassword").value;

    if (!isValidCollegeEmail(email)) {
      return showAlert("Only valid @jecrcu.edu.in college email IDs are allowed.");
    }
    if (!password) {
      return showAlert("Please enter your password or choose 'Log in with Email OTP'.");
    }

    const btn = document.getElementById("loginSubmitBtn");
    btn.disabled = true;
    try {
      await api.login(email, password);
      window.location.href = "index.html";
    } catch (err) {
      showAlert(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // ---- Login with Email OTP ----
  document.getElementById("switchToOtpLoginBtn").addEventListener("click", async () => {
    clearAlerts();
    const email = document.getElementById("loginEmail").value.trim().toLowerCase();
    if (!isValidCollegeEmail(email)) {
      return showAlert("Enter your @jecrcu.edu.in email above first, then click 'Log in with Email OTP'.");
    }
    try {
      const res = await api.loginRequestOtp(email);
      openOtpStep("login", email, res);
    } catch (err) {
      showAlert(err.message);
    }
  });

  // ---- Sign Up Step 1: Validate & Request OTP ----
  signupForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlerts();
    const email = document.getElementById("signupEmail").value.trim().toLowerCase();
    const hostel = document.getElementById("signupHostel").value;
    const password = document.getElementById("signupPassword").value;
    const confirm = document.getElementById("signupConfirm").value;

    if (!isValidCollegeEmail(email)) {
      return showAlert("Only valid @jecrcu.edu.in college email IDs are allowed.");
    }
    if (!ALLOWED_HOSTELS.includes(hostel)) {
      return showAlert("Please select your hostel: BH-1, BH-2, BH-3, or GIRLS HOSTEL.");
    }
    if (password.length < 8) {
      return showAlert("Password must be at least 8 characters long.");
    }
    if (password !== confirm) {
      return showAlert("Passwords do not match.");
    }

    const btn = document.getElementById("signupSubmitBtn");
    btn.disabled = true;
    try {
      otpContext.password = password;
      otpContext.hostel = hostel;
      const res = await api.signupRequestOtp(email, password, hostel);
      openOtpStep("signup", email, res);
    } catch (err) {
      showAlert(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // ---- Forgot Password Step 1: Request Reset OTP ----
  resetRequestForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlerts();
    const email = document.getElementById("resetEmail").value.trim().toLowerCase();
    if (!isValidCollegeEmail(email)) {
      return showAlert("Only valid @jecrcu.edu.in college email IDs are allowed.");
    }
    try {
      const res = await api.resetRequestOtp(email);
      openOtpStep("reset", email, res);
    } catch (err) {
      showAlert(err.message);
    }
  });

  // ---- Shared OTP Verify Submit ----
  otpForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    authAlert.classList.add("hidden");
    const otp = readOtpValue();
    if (!/^\d{6}$/.test(otp)) {
      return showAlert("Please enter all 6 digits of the OTP.");
    }

    const btn = document.getElementById("otpVerifyBtn");
    btn.disabled = true;
    try {
      if (otpContext.purpose === "signup") {
        await api.signupVerifyOtp(otpContext.email, otp);
        window.location.href = "index.html";
      } else if (otpContext.purpose === "login") {
        await api.loginVerifyOtp(otpContext.email, otp);
        window.location.href = "index.html";
      } else if (otpContext.purpose === "reset") {
        const newPw = document.getElementById("resetNewPassword").value;
        if (newPw.length < 8) {
          throw new Error("New password must be at least 8 characters long.");
        }
        await api.resetConfirm(otpContext.email, otp, newPw);
        setActivePanel("login");
        document.getElementById("loginEmail").value = otpContext.email;
        showAlert("Password updated successfully! Please log in with your new password.", "success");
      }
    } catch (err) {
      showAlert(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // ---- Resend OTP ----
  resendOtpBtn.addEventListener("click", async () => {
    authAlert.classList.add("hidden");
    try {
      let res;
      if (otpContext.purpose === "signup") {
        res = await api.signupRequestOtp(otpContext.email, otpContext.password, otpContext.hostel);
      } else if (otpContext.purpose === "login") {
        res = await api.loginRequestOtp(otpContext.email);
      } else {
        res = await api.resetRequestOtp(otpContext.email);
      }
      showDevOtpIfPresent(res);
      startResendCooldown(60);
      showAlert("A fresh 6-digit OTP has been generated.", "success");
    } catch (err) {
      showAlert(err.message);
    }
  });

  // ---- Init ----
  (async function init() {
    await api.init();
    if (api.mode === "local") {
      modeBanner.classList.remove("hidden");
    }
    try {
      const stats = await api.getStats();
      activeUsersText.textContent = formatActiveUsers(stats.active_users);
    } catch {
      activeUsersText.textContent = "0 active users";
    }
    // Jump straight to Sign Up tab if ?tab=signup
    if (new URLSearchParams(window.location.search).get("tab") === "signup") {
      setActivePanel("signup");
    }
  })();
})();

