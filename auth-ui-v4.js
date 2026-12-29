/*
 * Tech-X-Ventures shared login UI: email code and Google sign-in.
 * Reel-pattern state machine, recreated in each app's own branding:
 *   welcome -> sending -> check your email (6 boxes, resend countdown)
 *   -> checking (boxes morph into a rotating petal ring)
 *   -> error (red borders, clear, refocus) / success seal -> app.
 *
 * Vanilla JS, plain <script> tag, works from file:// (Android WebView)
 * and on github.io. Pure English UI, no emoji.
 *
 * Usage:
 *   var login = TechXAuthUI.create({
 *     auth: auth,                    // TechXAuth instance (or compatible)
 *     theme: "preppilot",            // preppilot | pocket | family | codevault
 *     mode: "auto",                  // auto | light | dark (see below)
 *     appName: "PrepPilot",
 *     logoText: "P",                 // initial/mark shown in the logo square
 *     tagline: "Your AI Study Copilot",
 *     allowGuest: true,
 *     googleRedirectUrl: "https://tech-x-ventures.github.io/Pocket/",
 *     onSuccess: function (session) {},
 *     onGuest: function () {}
 *   });
 *   login.open(); // login.open("error text") shows that error
 */
(function (global) {
  "use strict";

  var ENVELOPE_SVG =
    '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<rect x="4" y="14" width="56" height="38" rx="6" fill="none" ' +
    'stroke="currentColor" stroke-width="4"/>' +
    '<path d="M6 18 L32 38 L58 18" fill="none" stroke="currentColor" ' +
    'stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="50" cy="44" r="9" fill="currentColor"/>' +
    '<path d="M46 44 l3 3 l5 -6" fill="none" stroke="#fff" stroke-width="2.6" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var GOOGLE_SVG =
    '<svg viewBox="0 0 48 48" aria-hidden="true">' +
    '<path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/>' +
    '<path fill="#FF3D00" d="m6.306 14.691 6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"/>' +
    '<path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.3-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/>' +
    '<path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/></svg>';

  var SEAL_SVG =
    '<svg viewBox="0 0 120 120" aria-hidden="true">' +
    '<circle class="txa-seal-edge" cx="60" cy="60" r="52"/>' +
    '<circle class="txa-seal-disc" cx="60" cy="60" r="46"/>' +
    '<path class="txa-seal-check" d="M40 62 L54 76 L82 46"/></svg>';

  function el(html) {
    var wrap = document.createElement("div");
    wrap.innerHTML = html;
    return wrap.firstElementChild;
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function create(config) {
    if (!config || !config.auth) {
      throw new Error("TechXAuthUI.create needs { auth, theme, appName, ... }");
    }
    var auth = config.auth;
    var theme = config.theme || "preppilot";
    var appName = config.appName || "Tech-X-Ventures";
    var logoText = config.logoText || appName.charAt(0);
    var tagline = config.tagline || "";
    var allowGuest = config.allowGuest !== false;
    // Google button shows only when the app passes its return URL
    // and the auth client can start the redirect.
    var googleRedirectUrl = config.googleRedirectUrl || "";
    var googleEnabled = !!googleRedirectUrl &&
      typeof auth.signInWithGoogle === "function";
    var onSuccess = config.onSuccess || function () {};
    var onGuest = config.onGuest || function () {};
    var reducedMotion = typeof global.matchMedia === "function" &&
      global.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Mode blending: "auto" follows the app itself — CodeVault's
    // body.dark class, a data-theme/class on <html>, then the system
    // scheme for the apps that follow it (PrepPilot, Family Health).
    // Pocket has no dark mode, so it always stays light.
    var modeOption = config.mode || "auto";
    var SYSTEM_DARK_THEMES = { preppilot: true, family: true };

    function resolveMode() {
      if (theme === "pocket") return "light";
      if (modeOption === "light" || modeOption === "dark") return modeOption;
      var body = document.body;
      var html = document.documentElement;
      if ((body && body.classList.contains("dark")) ||
          html.classList.contains("dark") ||
          html.getAttribute("data-theme") === "dark" ||
          html.getAttribute("data-mode") === "dark") return "dark";
      if (SYSTEM_DARK_THEMES[theme] &&
          typeof global.matchMedia === "function" &&
          global.matchMedia("(prefers-color-scheme: dark)").matches) {
        return "dark";
      }
      return "light";
    }

    function applyMode() {
      root.setAttribute("data-mode", resolveMode());
    }

    var state = "welcome"; // welcome|sending|code|checking|error|success
    var email = "";
    var session = null;
    var resendTimer = null;
    var resendLeft = 0;
    var errorTimer = null;
    var destroyed = false;

    var root = el(
      '<div class="txa" data-theme="' + escapeHtml(theme) + '" data-mode="light" data-state="welcome" ' +
      'role="dialog" aria-modal="true" aria-label="Sign in to ' + escapeHtml(appName) + '" hidden>' +
        '<div class="txa-card">' +
          // Welcome view
          '<section class="txa-view txa-view-welcome">' +
            '<div class="txa-wordmark"><span class="txa-logo" aria-hidden="true"><img src="icon-192.png?v=logo2" alt=""></span><span>' + escapeHtml(appName) + '</span></div>' +
            (tagline ? '<p class="txa-promise">' + escapeHtml(tagline) + '</p>' : '') +
            '<h1 class="txa-title">Log in</h1>' +
            '<p class="txa-subtitle">' +
              
              'Sign in with your Tech-X-Ventures account. ' +
              'We will email you a 6-digit code &mdash; no password needed' +
              (googleEnabled ? ', or continue with Google.' : '.') + '</p>' +
            '<form class="txa-email-form" novalidate>' +
              '<div class="txa-field">' +
                '<input type="text" class="txa-name" placeholder=" " ' +
                'autocomplete="name" autocapitalize="words" ' +
                'spellcheck="false" aria-label="Your name" aria-required="true">' +
                '<label>Your name</label>' +
              '</div>' +
              '<div class="txa-field">' +
                '<input type="tel" class="txa-phone" placeholder=" " ' +
                'autocomplete="tel" inputmode="tel" ' +
                'spellcheck="false" aria-label="Phone number" aria-required="true">' +
                '<label>Phone number</label>' +
              '</div>' +
              '<div class="txa-field">' +
                '<input type="email" class="txa-email" placeholder=" " ' +
                'autocomplete="email" inputmode="email" autocapitalize="none" ' +
                'spellcheck="false" aria-label="Email address" aria-required="true">' +
                '<label>Email address</label>' +
              '</div>' +
              '<button type="submit" class="txa-btn txa-continue">Continue</button>' +
              '<p class="txa-form-error" role="alert"></p>' +
            '</form>' +
            (googleEnabled
              ? '<div class="txa-divider" aria-hidden="true"><span>or</span></div>' +
                '<button type="button" class="txa-google">' + GOOGLE_SVG +
                '<span>Continue with Google</span></button>'
              : "") +
            (allowGuest
              ? '<button type="button" class="txa-link-btn txa-guest">Continue as guest</button>'
              : "") +
            '<p class="txa-account-note">One Tech-X-Ventures account works in ' +
            'PrepPilot, Pocket, Family Health, CodeVault and DevDeck.</p>' +
          '</section>' +
          // Code view (code / checking / error / success share the stage)
          '<section class="txa-view txa-view-code" hidden>' +
            '<button type="button" class="txa-back">&larr; Back</button>' +
            '<div style="clear:both"></div>' +
            '<div class="txa-envelope">' + ENVELOPE_SVG + '</div>' +
            '<div class="txa-seal" hidden>' + SEAL_SVG + '</div>' +
            '<h1 class="txa-title txa-code-title">Check your email</h1>' +
            '<p class="txa-subtitle txa-code-subtitle"></p>' +
            '<div class="txa-boxes"><div class="txa-ring"></div></div>' +
            '<div class="txa-spinner" aria-hidden="true"></div>' +
            '<div class="txa-resend"></div>' +
            '<button type="button" class="txa-btn txa-done" hidden>Continue to ' +
              escapeHtml(appName) + '</button>' +
          '</section>' +
          // Phone step: shown after Google sign-in (or on return to
          // a signed-in session) when the account has no phone
          // number saved yet. A phone number is required for the
          // account, so this step must be completed before the app
          // opens. Same card, fields and button as the welcome view.
          '<section class="txa-view txa-view-phone" hidden>' +
            '<div class="txa-wordmark"><span class="txa-logo" aria-hidden="true"><img src="icon-192.png?v=logo2" alt=""></span><span>' + escapeHtml(appName) + '</span></div>' +
            '<p class="txa-promise">' + (tagline ? escapeHtml(tagline) : '') + '</p>' +
            '<h1 class="txa-title">Add your phone number</h1>' +
            '<p class="txa-subtitle">A phone number is required for your ' +
            'Tech-X-Ventures account. Enter your mobile number to ' +
            'continue to ' + escapeHtml(appName) + '.</p>' +
            '<form class="txa-phone-form" novalidate>' +
              '<div class="txa-field">' +
                '<input type="tel" class="txa-phone-step" placeholder=" " ' +
                'autocomplete="tel" inputmode="tel" ' +
                'spellcheck="false" aria-label="Phone number" aria-required="true">' +
                '<label>Phone number</label>' +
              '</div>' +
              '<button type="submit" class="txa-btn txa-phone-continue">Continue</button>' +
              '<p class="txa-form-error txa-phone-error" role="alert"></p>' +
            '</form>' +
            (allowGuest
              ? '<button type="button" class="txa-link-btn txa-phone-guest">' +
                'Sign out</button>'
              : "") +
            '<p class="txa-account-note">One Tech-X-Ventures account works in ' +
            'PrepPilot, Pocket, Family Health, CodeVault and DevDeck.</p>' +
          '</section>' +
          '<p class="txa-visually-hidden txa-live" aria-live="polite"></p>' +
        '</div>' +
      '</div>'
    );

    var welcomeView = root.querySelector(".txa-view-welcome");
    var codeView = root.querySelector(".txa-view-code");
    var emailForm = root.querySelector(".txa-email-form");
    var nameInput = root.querySelector(".txa-name");
    var phoneInput = root.querySelector(".txa-phone");
    var emailInput = root.querySelector(".txa-email");
    var continueBtn = root.querySelector(".txa-continue");
    var formError = root.querySelector(".txa-form-error");
    var guestBtn = root.querySelector(".txa-guest");
    var googleBtn = root.querySelector(".txa-google");
    var backBtn = root.querySelector(".txa-back");
    var envelope = root.querySelector(".txa-envelope");
    var seal = root.querySelector(".txa-seal");
    var codeTitle = root.querySelector(".txa-code-title");
    var codeSubtitle = root.querySelector(".txa-code-subtitle");
    var ring = root.querySelector(".txa-ring");
    var resendBox = root.querySelector(".txa-resend");
    var doneBtn = root.querySelector(".txa-done");
    var phoneView = root.querySelector(".txa-view-phone");
    var phoneForm = root.querySelector(".txa-phone-form");
    var phoneStepInput = root.querySelector(".txa-phone-step");
    var phoneContinueBtn = root.querySelector(".txa-phone-continue");
    var phoneError = root.querySelector(".txa-phone-error");
    var phoneGuestBtn = root.querySelector(".txa-phone-guest");
    var live = root.querySelector(".txa-live");

    var boxes = [];
    for (var i = 0; i < 6; i++) {
      var box = el(
        '<div class="txa-box" style="--i:' + i + '">' +
          '<span class="txa-box-digit" aria-hidden="true"></span>' +
          '<input type="text" inputmode="numeric" pattern="[0-9]*" ' +
          'autocomplete="' + (i === 0 ? "one-time-code" : "off") + '" ' +
          'maxlength="1" aria-label="Digit ' + (i + 1) + ' of 6">' +
        '</div>'
      );
      ring.appendChild(box);
      boxes.push({
        root: box,
        input: box.querySelector("input"),
        digit: box.querySelector(".txa-box-digit")
      });
    }

    // Name and phone are both required at sign-in (phone made
    // mandatory by Prateek, 26 Dec 2026): email stays the verified
    // login, name/phone are saved locally and written to the
    // profiles row by syncProfile so the user can be reached later.
    var NAME_KEY = "techx.profile.name";
    var PHONE_KEY = "techx.profile.phone";
    var OWNER_KEY = "techx.profile.owner";
    var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    function profileStore(key, value) {
      try {
        if (!global.localStorage) return null;
        if (value === undefined) return global.localStorage.getItem(key);
        if (value) global.localStorage.setItem(key, value);
        else global.localStorage.removeItem(key);
      } catch (e) { /* storage blocked: fields still work this session */ }
      return null;
    }

    // A phone number is required for every account. Accepts an
    // Indian 10-digit mobile number, with or without +91 (a
    // leading 0 or a bare 91 prefix also works), and returns it
    // normalized as +91 followed by the 10 digits, or null when
    // missing/invalid. The auth client carries the same rule; use
    // it when present so both always agree.
    function normalizePhone(phone) {
      if (typeof auth.normalizePhone === "function") {
        return auth.normalizePhone(phone);
      }
      var raw = String(phone == null ? "" : phone).trim();
      if (!raw || !/^\+?[\d\s\-()]+$/.test(raw)) return null;
      var digits = raw.replace(/\D/g, "");
      if (raw.charAt(0) === "+") {
        if (digits.length !== 12 || digits.indexOf("91") !== 0) return null;
        digits = digits.slice(2);
      } else if (digits.length === 12 && digits.indexOf("91") === 0) {
        digits = digits.slice(2);
      } else if (digits.length === 11 && digits.charAt(0) === "0") {
        digits = digits.slice(1);
      }
      if (!/^[6-9]\d{9}$/.test(digits)) return null;
      return "+91" + digits;
    }

    // Prefill only when the saved name/phone provably belong to
    // the user with the stored session on this device. On a shared
    // device a previous user's name/phone must never be shown to,
    // or carried into, the next user's sign-in.
    function prefillProfile() {
      var owner = profileStore(OWNER_KEY);
      var stored = null;
      try {
        stored = typeof auth.getSession === "function"
          ? auth.getSession() : null;
      } catch (e) { stored = null; }
      var ownId = stored && stored.user && stored.user.id;
      if (!owner || !ownId || owner !== ownId) {
        nameInput.value = "";
        phoneInput.value = "";
        return;
      }
      var savedName = profileStore(NAME_KEY);
      var savedPhone = normalizePhone(profileStore(PHONE_KEY));
      if (savedName && !nameInput.value) nameInput.value = savedName;
      if (savedPhone && !phoneInput.value) phoneInput.value = savedPhone;
    }

    function announce(msg) { live.textContent = msg; }

    function setState(next) {
      state = next;
      root.setAttribute("data-state", next);
    }

    function showWelcome() {
      stopResend();
      clearCode();
      setState("welcome");
      codeView.hidden = true;
      phoneView.hidden = true;
      welcomeView.hidden = false;
      continueBtn.disabled = false;
      continueBtn.textContent = "Continue";
      if (googleBtn) {
        googleBtn.disabled = false;
        var label = googleBtn.querySelector("span");
        if (label) label.textContent = "Continue with Google";
      }
    }

    function showCode(animateEnvelope) {
      welcomeView.hidden = true;
      phoneView.hidden = true;
      codeView.hidden = false;
      seal.hidden = true;
      envelope.hidden = false;
      doneBtn.hidden = true;
      backBtn.hidden = false;
      codeTitle.textContent = "Check your email";
      codeSubtitle.className = "txa-subtitle txa-code-subtitle";
      codeSubtitle.innerHTML =
        "Enter the code sent to <strong>" + escapeHtml(email) + "</strong>";
      setState("code");
      if (animateEnvelope && !reducedMotion) {
        envelope.classList.remove("txa-envelope-in");
        void envelope.offsetWidth; // restart animation
        envelope.classList.add("txa-envelope-in");
      }
      startResendCountdown();
      focusBox(0);
    }

    function focusBox(index) {
      boxes.forEach(function (b, j) {
        b.root.classList.toggle("txa-box-active", j === index);
      });
      if (boxes[index]) {
        try { boxes[index].input.focus({ preventScroll: true }); }
        catch (e) { boxes[index].input.focus(); }
      }
    }

    function setDigit(index, digit) {
      var b = boxes[index];
      b.input.value = digit;
      b.digit.textContent = digit;
      if (digit && !reducedMotion) {
        b.digit.classList.remove("txa-roll");
        void b.digit.offsetWidth;
        b.digit.classList.add("txa-roll");
      }
    }

    function clearCode() {
      boxes.forEach(function (b, j) { setDigit(j, ""); });
    }

    function currentCode() {
      return boxes.map(function (b) { return b.input.value; }).join("");
    }

    function startResendCountdown() {
      stopResend();
      resendLeft = 30;
      renderResend();
      resendTimer = setInterval(function () {
        resendLeft -= 1;
        if (resendLeft <= 0) stopResend();
        renderResend();
      }, 1000);
    }

    function stopResend() {
      if (resendTimer) { clearInterval(resendTimer); resendTimer = null; }
    }

    function renderResend() {
      if (state !== "code" && state !== "error") { resendBox.innerHTML = ""; return; }
      if (resendLeft > 0) {
        resendBox.textContent = "Resend code in " + resendLeft + "s";
      } else {
        resendBox.innerHTML = 'Didn\'t get it? <button type="button" ' +
          'class="txa-resend-btn">Resend code</button>';
        resendBox.querySelector(".txa-resend-btn")
          .addEventListener("click", resend);
      }
    }

    function resend() {
      resendBox.textContent = "Sending a new code...";
      auth.sendOtp(email).then(function () {
        announce("A new code was sent to " + email + ".");
        clearCode();
        startResendCountdown();
        focusBox(0);
      }, function (err) {
        announce(err.message || "Could not resend the code.");
        resendLeft = 0;
        renderResend();
      });
    }

    function submitCode() {
      var code = currentCode();
      if (code.length !== 6 || state === "checking") return;
      setState("checking");
      codeTitle.textContent = "Checking your code";
      codeSubtitle.className = "txa-subtitle txa-code-subtitle";
      codeSubtitle.textContent = "";
      resendBox.innerHTML = "";
      backBtn.hidden = true;
      announce("Checking your code.");
      boxes.forEach(function (b) { b.input.blur(); });

      auth.verifyOtp(email, code).then(function (result) {
        session = result;
        showSuccess();
      }, function (err) {
        showError(err);
      });
    }

    function showError(err) {
      setState("error");
      backBtn.hidden = false;
      codeTitle.textContent = "Let's try again";
      codeSubtitle.className = "txa-subtitle txa-code-subtitle txa-is-error";
      var msg = (err && err.code === "expired_code")
        ? "That code has expired."
        : (err && err.code === "rate_limited")
          ? "Too many attempts. Please wait a little."
          : (err && err.code === "network")
            ? "Could not reach the server. Check your connection."
            : "That code isn't right.";
      codeSubtitle.textContent = msg;
      announce(msg);
      renderResend();
      // Hold the red boxes briefly (digits visible), then clear + refocus.
      if (errorTimer) clearTimeout(errorTimer);
      errorTimer = setTimeout(function () {
        if (destroyed || state !== "error") return;
        clearCode();
        setState("code");
        codeTitle.textContent = "Check your email";
        codeSubtitle.className = "txa-subtitle txa-code-subtitle";
        codeSubtitle.innerHTML =
          "Enter the code sent to <strong>" + escapeHtml(email) + "</strong>";
        renderResend();
        focusBox(0);
      }, reducedMotion ? 400 : 1100);
    }

    function showSuccess() {
      stopResend();
      setState("success");
      envelope.hidden = true;
      seal.hidden = false;
      if (!reducedMotion) {
        seal.classList.remove("txa-seal-in");
        void seal.offsetWidth;
        seal.classList.add("txa-seal-in");
      }
      codeTitle.textContent = "You're verified";
      codeSubtitle.className = "txa-subtitle txa-code-subtitle";
      codeSubtitle.textContent = "Your email is confirmed.";
      resendBox.innerHTML = "";
      doneBtn.hidden = false;
      announce("You're verified. Your email is confirmed.");
      doneBtn.focus();
    }

    // ---- events ----
    emailForm.addEventListener("submit", function (e) {
      e.preventDefault();
      if (state === "sending") return;
      var name = nameInput.value.trim().replace(/\s+/g, " ");
      var phone = phoneInput.value.trim();
      email = emailInput.value.trim().toLowerCase();
      formError.textContent = "";
      nameInput.removeAttribute("aria-invalid");
      phoneInput.removeAttribute("aria-invalid");
      emailInput.removeAttribute("aria-invalid");
      if (!name) {
        formError.textContent = "Please enter your name.";
        nameInput.setAttribute("aria-invalid", "true");
        announce(formError.textContent);
        nameInput.focus();
        return;
      }
      // Phone is required and checked before any code is sent:
      // no valid phone number, no OTP.
      var normalizedPhone = normalizePhone(phone);
      if (!normalizedPhone) {
        formError.textContent = !phone
          ? "Please enter your phone number."
          : "Please enter a valid 10-digit mobile number, " +
            "with or without +91.";
        phoneInput.setAttribute("aria-invalid", "true");
        announce(formError.textContent);
        phoneInput.focus();
        return;
      }
      phone = normalizedPhone;
      phoneInput.value = normalizedPhone;
      if (!EMAIL_RE.test(email)) {
        formError.textContent = "That email address doesn't look valid.";
        emailInput.setAttribute("aria-invalid", "true");
        announce(formError.textContent);
        emailInput.focus();
        return;
      }
      profileStore(NAME_KEY, name);
      profileStore(PHONE_KEY, phone);
      // Not yet attributed to an account: clear any previous
      // owner's marker so an abandoned form can never attach this
      // name/phone to that user. onSuccess sets the real owner.
      profileStore(OWNER_KEY, "");
      setState("sending");
      continueBtn.disabled = true;
      continueBtn.textContent = "Sending code...";
      auth.sendOtp(email).then(function () {
        clearCode();
        showCode(true);
        announce("Code sent to " + email + ".");
      }, function (err) {
        setState("welcome");
        continueBtn.disabled = false;
        continueBtn.textContent = "Continue";
        formError.textContent = (err && err.message) ||
          "Could not send the code. Please try again.";
        announce(formError.textContent);
      });
    });

    if (googleBtn) {
      googleBtn.addEventListener("click", function () {
        if (state === "sending") return;
        formError.textContent = "";
        googleBtn.disabled = true;
        var label = googleBtn.querySelector("span");
        if (label) label.textContent = "Redirecting to Google...";
        announce("Redirecting to Google to sign in.");
        try {
          auth.signInWithGoogle(googleRedirectUrl);
        } catch (err) {
          googleBtn.disabled = false;
          if (label) label.textContent = "Continue with Google";
          formError.textContent =
            "Google sign-in is not available right now. " +
            "Sign in with the 6-digit code we email you.";
          announce(formError.textContent);
        }
      });
    }

    if (guestBtn) {
      guestBtn.addEventListener("click", function () {
        close();
        onGuest();
      });
    }

    // ---- phone step (account has no phone saved yet) ----
    // requirePhone({ session, onComplete, onCancel }): shows the
    // phone step and keeps the app covered until a valid phone
    // number has been saved to the account profile. onComplete
    // receives the normalized number; onCancel fires when the
    // user chooses to sign out and continue as guest instead.
    var phoneGate = null; // { session, onComplete, onCancel }
    var phoneSaving = false;

    function requirePhone(options) {
      options = options || {};
      phoneGate = {
        session: options.session || null,
        onComplete: options.onComplete || function () {},
        onCancel: options.onCancel || function () {}
      };
      applyMode();
      if (root.parentNode !== document.body) document.body.appendChild(root);
      root.hidden = false;
      stopResend();
      welcomeView.hidden = true;
      codeView.hidden = true;
      phoneView.hidden = false;
      setState("phone");
      phoneError.textContent = "";
      phoneStepInput.removeAttribute("aria-invalid");
      phoneContinueBtn.disabled = false;
      phoneContinueBtn.textContent = "Continue";
      // Prefill only this user's own saved number (owner marker
      // must match the signed-in user). A previous user's number
      // on a shared device is never shown or reused here.
      var gateId = phoneGate.session && phoneGate.session.user &&
        phoneGate.session.user.id;
      var ownPhone = (gateId && profileStore(OWNER_KEY) === gateId)
        ? normalizePhone(profileStore(PHONE_KEY)) : null;
      phoneStepInput.value = ownPhone || "";
      announce("Add your phone number to continue to " + appName + ".");
      setTimeout(function () { phoneStepInput.focus(); }, 50);
    }

    phoneForm.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!phoneGate || phoneSaving) return;
      var raw = phoneStepInput.value.trim();
      var normalized = normalizePhone(raw);
      phoneError.textContent = "";
      phoneStepInput.removeAttribute("aria-invalid");
      if (!normalized) {
        phoneError.textContent = !raw
          ? "Please enter your phone number."
          : "Please enter a valid 10-digit mobile number, " +
            "with or without +91.";
        phoneStepInput.setAttribute("aria-invalid", "true");
        announce(phoneError.textContent);
        phoneStepInput.focus();
        return;
      }
      phoneStepInput.value = normalized;
      phoneSaving = true;
      phoneContinueBtn.disabled = true;
      phoneContinueBtn.textContent = "Saving...";
      var gate = phoneGate;
      var save = typeof auth.updateProfilePhone === "function"
        ? auth.updateProfilePhone(normalized, config.appKey || theme)
        : Promise.resolve(false);
      Promise.resolve(save).then(function (ok) {
        phoneSaving = false;
        if (!ok) {
          // Not saved, not entering: stay on this step.
          phoneContinueBtn.disabled = false;
          phoneContinueBtn.textContent = "Continue";
          phoneError.textContent =
            "We could not save your phone number. " +
            "Please check your connection and try again.";
          announce(phoneError.textContent);
          phoneStepInput.focus();
          return;
        }
        profileStore(PHONE_KEY, normalized);
        if (gate.session && gate.session.user && gate.session.user.id) {
          profileStore(OWNER_KEY, gate.session.user.id);
        }
        phoneGate = null;
        close();
        gate.onComplete(normalized);
      }, function () {
        phoneSaving = false;
        phoneContinueBtn.disabled = false;
        phoneContinueBtn.textContent = "Continue";
        phoneError.textContent =
          "We could not save your phone number. " +
          "Please check your connection and try again.";
        announce(phoneError.textContent);
      });
    });

    if (phoneGuestBtn) {
      phoneGuestBtn.addEventListener("click", function () {
        if (phoneSaving) return;
        var gate = phoneGate;
        phoneGate = null;
        close();
        if (gate) gate.onCancel();
      });
    }

    backBtn.addEventListener("click", showWelcome);

    doneBtn.addEventListener("click", function () {
      close();
      onSuccess(session);
    });

    boxes.forEach(function (b, index) {
      b.input.addEventListener("focus", function () {
        boxes.forEach(function (other, j) {
          other.root.classList.toggle("txa-box-active", j === index);
        });
        b.input.select();
      });
      b.input.addEventListener("input", function () {
        if (state !== "code") return;
        var digit = b.input.value.replace(/\D/g, "").slice(-1);
        setDigit(index, digit);
        if (digit && index < 5) focusBox(index + 1);
        if (currentCode().length === 6) submitCode();
      });
      b.input.addEventListener("keydown", function (e) {
        if (e.key === "Backspace") {
          e.preventDefault();
          if (b.input.value) {
            setDigit(index, "");
            focusBox(index);
          } else if (index > 0) {
            setDigit(index - 1, "");
            focusBox(index - 1);
          }
        } else if (e.key === "ArrowLeft" && index > 0) {
          focusBox(index - 1);
        } else if (e.key === "ArrowRight" && index < 5) {
          focusBox(index + 1);
        }
      });
      b.input.addEventListener("paste", function (e) {
        e.preventDefault();
        if (state !== "code") return;
        var text = "";
        if (e.clipboardData) text = e.clipboardData.getData("text") || "";
        var digits = text.replace(/\D/g, "").slice(0, 6);
        if (!digits) return;
        clearCode();
        digits.split("").forEach(function (d, j) { setDigit(j, d); });
        if (digits.length === 6) submitCode();
        else focusBox(digits.length);
      });
    });

    applyMode();
    var modeObserver = null;
    if (typeof MutationObserver !== "undefined" && document.body) {
      modeObserver = new MutationObserver(applyMode);
      modeObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
      modeObserver.observe(document.documentElement,
        { attributes: true, attributeFilter: ["class", "data-theme", "data-mode"] });
    }
    var schemeQuery = null;
    if (typeof global.matchMedia === "function") {
      schemeQuery = global.matchMedia("(prefers-color-scheme: dark)");
      if (schemeQuery.addEventListener) schemeQuery.addEventListener("change", applyMode);
    }

    function setMode(mode) {
      modeOption = mode || "auto";
      applyMode();
    }

    function open(errorMessage) {
      applyMode();
      if (root.parentNode !== document.body) document.body.appendChild(root);
      root.hidden = false;
      prefillProfile();
      showWelcome();
      if (errorMessage) {
        formError.textContent = errorMessage;
        announce(errorMessage);
      }
      setTimeout(function () {
        (nameInput.value ? emailInput : nameInput).focus();
      }, 50);
    }

    function close() {
      stopResend();
      if (errorTimer) clearTimeout(errorTimer);
      root.hidden = true;
    }

    function destroy() {
      destroyed = true;
      if (modeObserver) modeObserver.disconnect();
      if (schemeQuery && schemeQuery.removeEventListener) {
        schemeQuery.removeEventListener("change", applyMode);
      }
      close();
      if (root.parentNode) root.parentNode.removeChild(root);
    }

    return {
      open: open, close: close, destroy: destroy, element: root,
      requirePhone: requirePhone,
      setMode: setMode,
      getMode: function () { return root.getAttribute("data-mode"); }
    };
  }

  global.TechXAuthUI = { create: create };
})(typeof window !== "undefined" ? window : this);
