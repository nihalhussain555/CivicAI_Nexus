/*
 * Everything the app knows about browser permissions.
 *
 * Three rules this module exists to enforce, because every call site used to
 * break them in its own way:
 *
 * 1. The citizen is told why before the browser asks. A permission prompt that
 *    appears from nowhere is answered "No" out of caution, and the feature then
 *    looks broken.
 * 2. Nothing is asked for that the feature can do without. Every entry here is
 *    `optional: true` and carries a manual alternative that reaches the same
 *    outcome — so the copy must never read like a requirement.
 * 3. A refusal is a decision, not a fault. Denials are explained and reversible;
 *    they are not filed as platform errors.
 */

export const PERMISSIONS = {
  location: {
    id: "location",
    label: "Location",
    heading: "Location access",
    usedOn: "Putting the issue on the map when you report it",
    ask: "Use your location for this report?",
    why: "We need your location to identify the approximate area where the civic issue occurred and help route your complaint to the relevant department.",
    uses: [
      "Fill in the area and district on your report",
      "Drop a pin so the department can see where the problem is",
      "Route the complaint to the body responsible for that area",
    ],
    benefit: "Your report reaches the right department sooner, without you describing where you are.",
    alternative: {
      title: "Enter the location yourself",
      note: "Search your area, tap the map, or type the district. The report is exactly as strong.",
    },
    denials: {
      unavailable: {
        what: "Your device could not get a location fix just now.",
        fix: "Turn the device's location on or move near a window — or set the pin yourself below.",
      },
      timeout: {
        what: "Getting your location took too long.",
        fix: "Try once more, or place the pin by hand. Near a window it is usually quicker.",
      },
    },
  },
  microphone: {
    id: "microphone",
    label: "Microphone",
    heading: "Microphone access",
    usedOn: "Speaking a complaint instead of typing it",
    ask: "Speak your complaint instead of typing it?",
    why: "We need microphone access to convert your spoken complaint into text.",
    uses: [
      "Record what you saw in your own words",
      "Recognise the language you spoke in",
      "Show you the text so you can correct it before anything is sent",
    ],
    benefit: "Filing a report hands-free, in the language you think in. Nothing is sent until you approve the words.",
    alternative: {
      title: "Type your complaint",
      note: "The text box does the same job. Voice only saves the typing.",
    },
  },
  camera: {
    id: "camera",
    label: "Camera",
    heading: "Camera access",
    usedOn: "Photographing the issue while filing a report",
    ask: "Take a photo of the issue now?",
    why: "Camera access allows you to take a photo of the issue directly from your device and attach it to your complaint.",
    uses: [
      "Photograph the problem as it looks right now",
      "Attach the photo to your complaint as evidence",
    ],
    benefit: "A photo taken at the spot is the strongest evidence a department can act on.",
    // Says so out loud because the app never calls getUserMedia for video: the
    // device's own camera app is what asks for the camera, and refusing there
    // costs the citizen nothing.
    note: "This app does not ask for the camera itself — your device's camera opens, and you decide there.",
    /*
     * A settings screen can only prompt for something the page itself requests.
     * Nothing here does: `<input capture>` hands off to the device camera, which
     * asks in its own app. Offering an "Allow camera" button would raise a prompt
     * for a permission this app never uses — exactly the unnecessary request the
     * kit exists to prevent — so the row explains instead.
     */
    requestable: false,
    alternative: {
      title: "Upload a photo you already have",
      note: "Choose from your gallery or files instead. It attaches the same way.",
    },
  },
  notifications: {
    id: "notifications",
    label: "Notifications",
    heading: "Notifications",
    usedOn: "Alerting you on this device when a complaint moves",
    ask: "Get notified when your complaints change?",
    why: "We use browser notifications to tell you when a complaint is assigned, resolved, or needs more information from you.",
    uses: [
      "Hear about status changes without opening the app",
      "Know when a department asks you for a detail",
    ],
    benefit: "You keep up with your complaints without checking back every day.",
    alternative: {
      title: "Check inside the app",
      note: "Your tracking page always shows the latest status. Notifications are only a shortcut.",
    },
  },
};

/*
 * The name the Permissions API knows this feature by. `microphone` and `camera`
 * are queryable in Chrome and Firefox; Safari answers "granted" for camera
 * without ever having asked, so a state read is treated as a hint, never as
 * proof that a prompt can be skipped.
 */
const QUERY_NAMES = {
  location: "geolocation",
  microphone: "microphone",
  camera: "camera",
  notifications: "notifications",
};

export const STATUS = {
  GRANTED: "granted",
  DENIED: "denied",
  PROMPT: "prompt",
  UNSUPPORTED: "unsupported",
  UNKNOWN: "unknown",
};

const has = (id) => Object.prototype.hasOwnProperty.call(PERMISSIONS, id);

/*
 * `Notification.permission` spells the never-asked state "default" while the
 * Permissions API spells it "prompt". Both are flattened to one vocabulary here,
 * or a status list meets a value it has no label for.
 */
const normalize = (state) => (state === "default" ? STATUS.PROMPT : state);

/*
 * A feature with no API behind it — no geolocation object, no mediaDevices on an
 * insecure origin, no Notification constructor — cannot be granted from this page
 * at all. It is reported as unavailable rather than as something the citizen
 * refused, which is the difference between an explanation and an accusation.
 */
const CAPABLE = {
  location: () => typeof navigator !== "undefined" && !!navigator.geolocation,
  microphone: () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia,
  camera: () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia,
  notifications: () => typeof Notification !== "undefined",
};

export const isCapable = (id) => (CAPABLE[id] ? CAPABLE[id]() : true);

export const describe = (id) => {
  if (!has(id)) {
    throw new Error(`Unknown permission "${id}" — add it to PERMISSIONS before requesting it.`);
  }
  return PERMISSIONS[id];
};

/*
 * Consent is remembered, refusals are not. Once a citizen has said "Allow", the
 * explanation has done its job and the browser's own prompt is what stands
 * between them and the feature — re-showing our modal on every tap would only
 * train them to press through it. A refusal is deliberately not stored: pressing
 * the microphone again means they changed their mind, and the explanation is
 * exactly what they need at that moment.
 */
const STORAGE_KEY = "civicai.permission.consent";

const readConsent = () => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
};

export const hasConsent = (id) => readConsent().has(id);

export const rememberConsent = (id) => {
  const set = readConsent();
  if (set.has(id)) return;
  set.add(id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    // Private mode or a full quota: the only cost is being asked again.
  }
};

export const forgetConsent = (id) => {
  const set = readConsent();
  if (!set.has(id)) return;
  set.delete(id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    // Same as above.
  }
};

export const readStatus = async (id) => {
  const name = QUERY_NAMES[id];
  if (!name) return STATUS.UNKNOWN;
  if (!isCapable(id)) return STATUS.UNSUPPORTED;

  if (id === "notifications") {
    return normalize(Notification.permission);
  }

  try {
    if (!navigator.permissions?.query) return STATUS.UNKNOWN;
    const result = await navigator.permissions.query({ name });
    return normalize(result.state);
  } catch {
    // An unqueryable name is not a denial — assume the prompt is available.
    return STATUS.UNKNOWN;
  }
};

/*
 * The live half of readStatus. A `PermissionStatus` object is a subscription, not
 * a snapshot: `onchange` fires when the citizen answers the browser prompt, when
 * they revoke from the address bar, and when they change it in another tab.
 * A settings screen that reads once on mount would sit there showing a state the
 * browser moved past seconds later, so every caller gets the current value
 * immediately and every value after that as it happens.
 *
 * Browsers differ on how faithfully `onchange` fires (Safari least of all), so the
 * page also re-reads whenever it regains focus. Returns the unsubscribe.
 */
export const watchStatus = (id, onChange) => {
  let alive = true;
  let live = null;

  const emit = (next) => {
    if (alive) onChange(next);
  };
  const recheck = () => {
    readStatus(id).then(emit, () => emit(STATUS.UNKNOWN));
  };

  recheck();

  const name = QUERY_NAMES[id];
  if (name && isCapable(id) && navigator.permissions?.query) {
    navigator.permissions
      .query({ name })
      .then((status) => {
        if (!alive) return;
        live = status;
        status.onchange = () => emit(normalize(status.state));
        emit(normalize(status.state));
      })
      .catch(() => {
        // Nothing to subscribe to — the focus re-read below still keeps it fresh.
      });
  }

  const onVisible = () => {
    if (document.visibilityState === "visible") recheck();
  };
  const onFocus = () => recheck();
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onFocus);

  return () => {
    alive = false;
    if (live) live.onchange = null;
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onFocus);
  };
};

/*
 * Whether a settings screen may offer a button that raises this prompt at all.
 * Camera is false: the app hands off to the device's camera app, so a page-level
 * request would ask for something the app never uses.
 */
export const isRequestable = (id) => describe(id).requestable !== false;

/*
 * A browser that has already been told "No" will not show the prompt again for
 * geolocation, microphone or camera. Offering "Try again" there sends the
 * citizen pressing a button that does nothing, so the retry control is only
 * offered while a prompt is still possible.
 */
export const canPrompt = (status) =>
  status !== STATUS.DENIED && status !== STATUS.UNSUPPORTED;

/*
 * A silent geolocation failure with no prompt ever shown (an embedded webview,
 * a managed browser) is common enough that the recovery copy must not assume the
 * citizen refused anything.
 */
/*
 * Not every failure inside a permission-using feature is a permission failure.
 * A recognition `network` error, a `no-speech` silence, or an upload timeout must
 * keep their own messaging — so a caller can ask "is this about the permission?"
 * and get `null` instead of a wrong recovery card.
 */
const PERMISSION_SHAPED_NAMES = new Set([
  "NotAllowedError",
  "SecurityError",
  "NotFoundError",
  "NotReadableError",
  "TrackStartError",
  "AbortError",
  "OverconstrainedError",
  "TimeoutError",
]);

const PERMISSION_SHAPED_SPEECH = new Set([
  "not-allowed",
  "service-not-allowed",
  "audio-capture",
]);

export const isPermissionFailure = (error) => {
  if (!error || typeof error !== "object") return false;
  if (PERMISSION_SHAPED_NAMES.has(error.name)) return true;
  // PositionError carries only a numeric code; HTTP-shaped objects carry a status.
  if (typeof error.code === "number" && error.code >= 1 && error.code <= 3 && !error.status) return true;
  return PERMISSION_SHAPED_SPEECH.has(error.error);
};

export const classifyDenial = (id, error) => {
  const name = error?.name;
  const code = error?.code;
  const speech = error?.error;

  if (name === "NotFoundError" || speech === "audio-capture") {
    return { reason: "unavailable", retryable: true };
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return { reason: "busy", retryable: true };
  }
  if (name === "NotAllowedError" || name === "SecurityError" || code === 1 || speech === "not-allowed") {
    return { reason: "blocked", retryable: false };
  }
  if (speech === "service-not-allowed") {
    return { reason: "unsupported", retryable: false };
  }
  if (code === 3 || speech === "timeout" || name === "TimeoutError") {
    return { reason: "timeout", retryable: true };
  }
  if (code === 2) {
    return { reason: "unavailable", retryable: true };
  }
  if (name === "AbortError") {
    return { reason: "cancelled", retryable: true };
  }
  if (id === "notifications" && name === "TypeError") {
    // Older Safari needs the callback form; a throw here means "unsupported",
    // not "you did something wrong".
    return { reason: "unsupported", retryable: false };
  }
  return { reason: "unknown", retryable: true };
};

export const DENIAL_HEADLINES = {
  /*
   * Shown when the citizen closes our explanation dialog. It must not read as a
   * consequence or a loss: nothing was refused at the browser yet, the feature
   * still works by hand, and the offer to allow it stays open.
   */
  declined: {
    what: "{feature} stays off — nothing needs it.",
    fix: "Finish it the way below, or allow it whenever you want. The button still works.",
  },
  blocked: {
    what: "Your browser has {feature} turned off for this site.",
    fix: "You can switch it back on in a few seconds — the steps are below.",
  },
  unavailable: {
    what: "This device has no {feature} available to the browser.",
    fix: "Connect one, or close whatever else is holding it, then try again.",
  },
  busy: {
    what: "Something else is using your {feature}.",
    fix: "Close the other app — a video call, the camera app, another tab — and try again.",
  },
  timeout: {
    what: "The device did not answer in time.",
    fix: "Try again, or use the option below. Going near a window usually helps.",
  },
  unsupported: {
    what: "This browser cannot do that here.",
    fix: "The app does not need it — use the option below instead.",
  },
  cancelled: {
    what: "That was closed before anything came back.",
    fix: "Open it again, or use the option below.",
  },
  unknown: {
    what: "That did not go through.",
    fix: "Try once more, or use the option below instead.",
  },
};

const fill = (template, values) =>
  template.replace(/\{(\w+)\}/g, (m, key) => values[key] ?? m);

/*
 * A permission entry can answer a cause better than the generic line can — "no
 * location available" is not a missing device — so a per-permission override wins
 * and everything else falls through to the shared wording.
 */
export const denialCopy = (id, reason) => {
  const meta = describe(id);
  const entry = meta.denials?.[reason] || DENIAL_HEADLINES[reason] || DENIAL_HEADLINES.unknown;
  const values = { feature: meta.label.toLowerCase() };
  return {
    what: fill(entry.what, values),
    fix: fill(entry.fix, values),
  };
};

/*
 * "How do I un-block it" differs by engine, not by app, so it is keyed off a
 * coarse read of the user agent. Anything unrecognised gets the generic path,
 * which is still actionable: every browser exposes site permissions somewhere
 * reachable from the address bar.
 */
export const browserFamily = () => {
  try {
    const ua = navigator.userAgent || "";
    const mobile =
      /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints || 0) > 1;
    // Chromium forks (Edge, Opera, Samsung) take the same site-settings path.
    if (/Edg\/|OPR\/|SamsungBrowser|Chrome\//i.test(ua)) return { family: "chrome", mobile };
    if (/Firefox\//i.test(ua)) return { family: "firefox", mobile };
    if (/Safari\//i.test(ua)) return { family: "safari", mobile };
    return { family: "unknown", mobile };
  } catch {
    return { family: "unknown", mobile: false };
  }
};

const SITE_SETTINGS = {
  chrome: [
    "Look just left of the address — tap the lock or the sliders icon.",
    "Choose Site settings.",
    "Set {feature} to Allow.",
    "Come back here and try again.",
  ],
  safari: [
    "In the address bar, choose Safari > Settings for This Website (on iPhone, tap aA in the URL bar).",
    "Find {feature} in the list of website permissions.",
    "Change it from Deny to Allow.",
    "Reload this page and try again.",
  ],
  firefox: [
    "Click the padlock to the left of the address bar.",
    "Choose View page permissions (or Clear the protections for this site).",
    "Set {feature} to Allow.",
    "Close that panel and try again.",
  ],
  unknown: [
    "Open your browser's site or page settings for this address — usually behind the lock icon.",
    "Find {feature} in the permissions list.",
    "Change it to Allow.",
    "Return here and try again.",
  ],
};

const MOBILE_OS = [
  "If the browser still says no, allow location for the browser in your phone's Settings > Apps > Chrome > Permissions.",
  "Turn the phone's own location switch on — a browser cannot read a GPS that is off.",
];

export const enableSteps = (id) => {
  const meta = describe(id);
  const { family, mobile } = browserFamily();
  const steps = SITE_SETTINGS[family].map((line) =>
    line.replace("{feature}", meta.label)
  );
  if (id === "location" && mobile) steps.push(...MOBILE_OS);
  return steps;
};

export default PERMISSIONS;
