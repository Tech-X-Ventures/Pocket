/* Tech-X-Ventures account sign-in for Pocket.
   One account works in PrepPilot, Pocket, Family Health, CodeVault
   and DevDeck: sign in with Google or with a 6-digit code emailed to
   you. A phone number is required for the account (the email form
   asks for it up front; after Google sign-in it is collected before
   the app opens if the account has none saved). Signing in itself
   is optional: guest mode needs no phone number and keeps every
   feature and all existing data on this device exactly as before. */
(function () {
  "use strict";
  // Guest is session-only: every fresh open signed-out shows sign-in first.
  var GUEST_KEY = "techx.guest.pocket.session";
  // Phone privacy: delete any account phone number an older
  // version saved on this device; it is never stored or shown.
  try {
    localStorage.removeItem("techx.profile.phone");
    localStorage.removeItem("techx.profile.pendingPhone");
    localStorage.removeItem("techx.profile.name");
    localStorage.removeItem("techx.profile.email");
    localStorage.removeItem("techx.profile.pendingName");
    localStorage.removeItem("techx.profile.pendingEmail");
  } catch (e) {}
  try { localStorage.removeItem("techx.guest.pocket.v2"); localStorage.removeItem("techx.guest.pocket"); } catch (e) {}
  // Google sends the browser back to exactly this address (capital P).
  var GOOGLE_REDIRECT_URL = "https://tech-x-ventures.github.io/Pocket/";
  var auth = TechXAuth.create({
    projectUrl: "https://bsszivjcccknkutkeoau.supabase.co",
    publishableKey: "sb_publishable_nai9TbGZrLz_az-K4Xc2bA_h_FGR1Oh",
  storageKey: "techx.auth.session.pocket.v1"
  });

  var statusEl = document.getElementById("techxAccountStatus");
  var buttonEl = document.getElementById("techxAccountBtn");
  var currentSession = null;
  var phoneSaved = false; // account status shows words, never digits

  function render(session) {
    currentSession = session || null;
    if (!currentSession) phoneSaved = false;
    var email = currentSession && currentSession.user &&
      currentSession.user.email;
    if (statusEl) {
      statusEl.textContent = statusEl.getAttribute("data-account-short")
        ? (email ? email + (phoneSaved ? " · Phone saved" : "") : "Not signed in")
        : email
        ? "Signed in as " + email + (phoneSaved ? " · Phone saved" : "")
        : "Sign in to continue. Your data stays private to your account.";
    }
    if (buttonEl) {
      buttonEl.textContent = email ? "Sign out" : "Sign in";
      buttonEl.title = email
        ? "Signed in as " + email
        : "Sign in with your Tech-X-Ventures account";
    }
  }

  var login = TechXAuthUI.create({
    auth: auth,
    theme: "pocket",
    mode: "auto",
    appName: "Pocket",
    logoText: "P",
    tagline: "Expense Tracker",
    allowGuest: false,
    appKey: "pocket",
    googleRedirectUrl: GOOGLE_REDIRECT_URL,
    onSuccess: function (session) {
      phoneSaved = true; // phone was typed in the sign-in form
      try { sessionStorage.removeItem(GUEST_KEY); } catch (e) {}
      try {
        if (session && session.user && session.user.id) {
          localStorage.setItem("techx.profile.owner", session.user.id);
        }
      } catch (e) {}
      render(session);
      auth.syncProfile("pocket"); // user database row, fire-and-forget
      auth.startDataSync("pocket"); // app data sync
    },
    onGuest: function () {
      try { sessionStorage.setItem(GUEST_KEY, "1"); } catch (e) {}
      render(null);
    }
  });

  if (buttonEl) {
    buttonEl.addEventListener("click", function () {
      if (currentSession) {
        auth.signOut().then(function () {
          // Sign-in page shows again after sign out.
          try { sessionStorage.removeItem(GUEST_KEY); } catch (e) {}
          render(null);
          login.open(); // sign-in page shows again after sign out
        });
      } else {
        login.open();
      }
    });
  }

  auth.onAuthChange(function (session) { render(session); });

  function startSignedIn(session) {
    phoneSaved = true;
    try { sessionStorage.removeItem(GUEST_KEY); } catch (e) {}
    render(session);
    auth.syncProfile("pocket"); // user database row, fire-and-forget
    // Existing shared-device guard inside startDataSync: a different
    // user's local data is cleared, never shown or uploaded, and a
    // new user starts fresh from their own account.
    auth.startDataSync("pocket"); // app data sync
  }

  function signOutAsGuest() {
    auth.signOut().then(function () {
      try { sessionStorage.removeItem(GUEST_KEY); } catch (e) {}
      render(null);
      login.open(); // sign-in page shows again after sign out
    });
  }

  // A phone number is required for the account. Before the app
  // opens or any sync starts for a signed-in user, check the
  // account profile: a saved valid phone goes straight in, no
  // extra step. Without one, the phone step collects it and saves
  // it to the profile first; only then does startSignedIn run.
  // freshLogin marks a just-completed Google sign-in, which always
  // checks the profile. On a plain app start with a stored
  // session, this user's own already-collected number on this
  // device (owner marker must match) is enough to enter, and
  // syncProfile in startSignedIn saves it to the profile; that
  // keeps a signed-in user from being locked out while offline.
  // A previous user's stored number is never used here.
  function ensurePhoneThenStart(session, freshLogin) {
    var user = (session && session.user) || {};
    if (!user.id || typeof auth.getProfile !== "function" ||
        typeof login.requirePhone !== "function") {
      startSignedIn(session);
      return;
    }
    render(session);
    auth.getProfile("pocket").then(function (profile) {
      var saved = typeof auth.normalizePhone === "function"
        ? auth.normalizePhone(profile && profile.phone) : null;
      if (saved) {
        if (auth.setPendingPhone) auth.setPendingPhone(saved);
        try {
          localStorage.setItem("techx.profile.owner", user.id);
        } catch (e) {}
        startSignedIn(session);
        return;
      }
      // Phone privacy: no number is kept on this device, so only
      // the phone saved on the account passes this gate silently.
      login.requirePhone({
        session: session,
        onComplete: function () { startSignedIn(session); },
        onCancel: signOutAsGuest
      });
    }, function () {
      login.requirePhone({
        session: session,
        onComplete: function () { startSignedIn(session); },
        onCancel: signOutAsGuest
      });
    });
  }

  function stripReturnHash() {
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) {}
  }

  // Never lock anyone out: a stored session (even one due for refresh)
  // guest choice in this session goes straight into the app.
  function startNormally() {
    var stored = null;
    try { stored = auth.getSession(); } catch (e) {}
    try { sessionStorage.removeItem(GUEST_KEY); } catch (e) {}
    render(stored);
    if (!stored) login.open();
    document.body.classList.remove('techx-booting'); var _b=document.getElementById('techx-boot'); if(_b)_b.remove(); // techxBootDone: reveal only after auth decision
    auth.getValidSession().then(function (session) {
      if (session) {
        // Phone gate first (no-op when the account already has a
        // phone saved); sync starts only after it passes.
        ensurePhoneThenStart(session, false);
      }
    });
  }

  // Returning from Google: the session arrives in the URL hash.
  // Consume it before the normal start so the login screen never
  // flashes and sync starts exactly once for this sign-in.
  var storedBefore = null;
  try { storedBefore = auth.getSession(); } catch (e) {}
  render(storedBefore);
  auth.consumeOAuthReturn().then(function (result) {
    if (result && result.error) {
      stripReturnHash();
      if (storedBefore) { startNormally(); return; }
      render(null);
      login.open("Google sign-in did not complete. Please try again, " +
        "or sign in with the 6-digit code we email you.");
      return;
    }
    if (result && result.session) {
      stripReturnHash();
      var session = result.session;
      var finish = function (ready) {
        var user = (ready && ready.user) || {};
        // Name from the Google profile follows the account, and the
        // profile owner marker keeps a shared device from writing
        // one user's name or phone to another user's row.
        var name = user.name ||
          (user.email ? String(user.email).split("@")[0] : "");
        try {
          // A different user on this shared device: drop the
          // previous user's stored phone before the owner marker
          // changes, so it can never be shown to or saved for
          // this user. This user's own saved phone stays.
          if (user.id &&
              localStorage.getItem("techx.profile.owner") !== user.id) {
            localStorage.removeItem("techx.profile.phone");
          }
          // Name privacy: never save the name/email on this device.
          localStorage.removeItem("techx.profile.name");
          localStorage.removeItem("techx.profile.email");
          if (user.id) localStorage.setItem("techx.profile.owner", user.id);
        } catch (e) {}
        // Phone gate: if the account has no phone saved, collect
        // and save it before the app opens or sync starts.
        ensurePhoneThenStart(ready, true);
      };
      if (session.user && session.user.id) {
        finish(session);
      } else if (typeof auth.refreshSession === "function") {
        // The profile lookup on return did not complete; one refresh
        // fills in the user before profile and data sync start.
        auth.refreshSession().then(finish, function () { finish(session); });
      } else {
        finish(session);
      }
      return;
    }
    startNormally();
  }, function () {
    startNormally();
  });
})();
