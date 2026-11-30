import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  BellRing,
  Camera,
  Check,
  ChevronDown,
  Loader2,
  MapPin,
  Mic,
  RefreshCw,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import {
  PERMISSIONS,
  STATUS,
  canPrompt,
  enableSteps,
  isRequestable,
} from "../../utils/permissionKit";
import { usePermissionGate, usePermissionStatus } from "../../hooks/usePermission";
import { useToast } from "../../context/ToastContext";

/*
 * The permission list on Settings.
 *
 * Two things make this page different from every other permission call site. It
 * runs outside a task, so nothing here may ask the browser for anything until the
 * citizen presses a button — reading a status is passive and always safe, `query`
 * never raises a prompt. And it is the one place a citizen comes looking for a
 * switch they expect to be able to turn off, so the honest answer has to be on the
 * screen: the browser owns the grant, this page reports what the browser says, and
 * taking it away happens in the address bar.
 *
 * The copy is read straight off the permission registry so the modal a citizen sees
 * mid-report can never disagree with what Settings told them.
 */

const ORDER = ["location", "microphone", "camera", "notifications"];

const ICONS = { location: MapPin, microphone: Mic, camera: Camera, notifications: BellRing };

const PRESENTATION = {
  [STATUS.GRANTED]: { label: "Granted", tone: "ok" },
  [STATUS.DENIED]: { label: "Denied", tone: "bad" },
  [STATUS.PROMPT]: { label: "Not requested", tone: "info" },
  [STATUS.UNSUPPORTED]: { label: "Unavailable", tone: "muted" },
  [STATUS.UNKNOWN]: { label: "Unknown", tone: "muted" },
};

const HINTS = {
  [STATUS.GRANTED]: "Your browser will let this app use it whenever a feature needs it.",
  [STATUS.DENIED]: "Your browser has stopped asking for this site. It takes a few seconds to turn back on.",
  [STATUS.PROMPT]: "Nothing has been asked yet. This app only asks when you use the feature.",
  [STATUS.UNKNOWN]: "This browser won't say how it's set. Your choice is still made when the feature runs.",
};

/*
 * "Unavailable" has two causes and they need different sentences: a page served
 * over plain http, where the browser withholds every device on purpose, or a
 * browser that simply has no such API. isSecureContext tells them apart, so the
 * row can name the real reason instead of leaving the citizen to hunt for it.
 */
const INSECURE =
  typeof window !== "undefined" && window.isSecureContext === false;

const SECURE_ONLY = {
  location: "Browsers only allow location over a secure (https) connection.",
  microphone: "Browsers only allow a microphone over a secure (https) connection.",
  camera: "Browsers only allow a camera over a secure (https) connection.",
  notifications: "Browsers only allow notifications over a secure (https) connection.",
};

const NO_API = {
  location: "This browser has no location API at all.",
  microphone: "This browser doesn't give web pages a microphone.",
  camera: "This browser doesn't give web pages a camera.",
  notifications: "This browser can't show notifications from a web page.",
};

const unsupportedHint = (id) =>
  (INSECURE ? SECURE_ONLY : NO_API)[id] || "This browser or device doesn't offer it.";

const namedError = (name, message) => Object.assign(new Error(message), { name });

/*
 * Pressing "Allow" has to reach the browser's real prompt, and the only way to
 * raise one is to ask for the thing itself. So each probe is the shortest possible
 * use of the permission: one position fix that is thrown away, one microphone
 * stream stopped the instant it opens. Nothing is uploaded, recorded or kept, and
 * the copy on the row says exactly that — a promise the code has to keep.
 */
const PROBES = {
  location: () =>
    new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        timeout: 15000,
        maximumAge: 60000,
        enableHighAccuracy: false,
      });
    }),
  microphone: async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
  },
  notifications: async () => {
    const result = await Notification.requestPermission();
    // "denied" is permanent until site settings change it; "default" means the
    // prompt was closed without deciding, which another press can undo.
    if (result === "denied") throw namedError("NotAllowedError", "Notifications blocked");
    if (result !== "granted") throw namedError("AbortError", "Dismissed");
  },
};

// Camera is deliberately absent: isRequestable() already says the page never asks.
const DEVICE_TEXT = {
  camera: "Opens when you take a photo",
};

const SETTINGS_NOTES = {
  notifications: "To start or stop the alerts themselves, use the switch in the Notifications section above.",
};

/*
 * Where the manual path actually lives, per role. Officers and admins never file a
 * report, so pointing them at a report screen would be a dead link; they get the
 * assistant instead, which takes typed input all the same.
 */
const alternativeTarget = (id, role) => {
  if (id === "notifications") return { to: `/${role}/notifications`, label: "Open notifications" };
  if (role === "citizen") return { to: "/citizen/report", label: "Open the report screen" };
  if (id === "microphone") return { to: `/${role}/assistant`, label: "Open the assistant" };
  return null;
};

const PermissionRow = ({ id, role }) => {
  const meta = PERMISSIONS[id];
  const toast = useToast();
  const navigate = useNavigate();
  const [state, refresh] = usePermissionStatus(id);
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState(false);
  const [showSteps, setShowSteps] = useState(false);

  const gate = usePermissionGate(id, {
    variant: "inline",
    onAlternative: () => toast.info(`${meta.alternative.title} — ${meta.alternative.note}`),
  });

  const Icon = ICONS[id] || ShieldCheck;
  const probe = PROBES[id];
  const checking = state === null;
  const granted = state === STATUS.GRANTED;
  const blocked = state === STATUS.DENIED;
  const unavailable = state === STATUS.UNSUPPORTED;
  const requestable = isRequestable(id);
  const canAsk = !checking && requestable && !granted && !unavailable && canPrompt(state);
  const shown = PRESENTATION[state] || PRESENTATION[STATUS.UNKNOWN];
  const alt = meta.alternative;
  const altTarget = alternativeTarget(id, role);
  const steps = blocked ? enableSteps(id) : [];

  // Exactly one state is ever true, so the row carries one status line.
  let statusNote = null;
  if (unavailable) statusNote = unsupportedHint(id);
  else if (blocked) statusNote = HINTS[STATUS.DENIED];
  else if (state === STATUS.UNKNOWN) statusNote = HINTS[STATUS.UNKNOWN];
  else if (state === STATUS.PROMPT) statusNote = HINTS[STATUS.PROMPT];
  else if (granted) statusNote = HINTS[STATUS.GRANTED];

  const ask = () => {
    if (!probe) return;
    setWorking(false);
    gate.ensure(() => {
      setBusy(true);
      probe()
        .then(() => setWorking(true))
        .catch((error) => {
          // A dead GPS, a held microphone, a dismissed prompt: only the ones that
          // are genuinely about permission get the recovery card. Anything else
          // keeps its own message rather than blaming the citizen.
          if (!gate.reject(error)) {
            toast.error("We couldn't reach it just now. Try again in a moment.");
          }
        })
        .finally(() => {
          setBusy(false);
          refresh();
        });
    });
  };

  return (
    <div className="perm-row">
      <div className="perm-row-main">
        <span className="settings-icon-box">
          <Icon size={20} />
        </span>

        <div className="perm-row-text">
          <div className="perm-row-title">
            <h3>{meta.label}</h3>
            <span className={`perm-status perm-status-${checking ? "muted" : shown.tone}`}>
              {checking ? "Checking" : shown.label}
            </span>
          </div>

          <p>{meta.why}</p>

          <p className="perm-row-used">
            <span>Used for</span> {meta.usedOn}
          </p>

          {meta.note && <p className="perm-row-note">{meta.note}</p>}
          {SETTINGS_NOTES[id] && <p className="perm-row-note">{SETTINGS_NOTES[id]}</p>}

          {/* One status line per row, since exactly one state is ever true. Hidden
              once the citizen has pressed something, because the card that appears
              then carries the same message with a way out of it. */}
          {statusNote && !gate.denial && (
            <p className="perm-row-note perm-row-warn">
              {statusNote}
              {blocked && steps.length > 0 && (
                <button
                  type="button"
                  className="perm-steps-toggle perm-row-steps-toggle"
                  onClick={() => setShowSteps((prev) => !prev)}
                  aria-expanded={showSteps}
                >
                  <Settings2 size={12} /> How to allow it
                  <ChevronDown size={12} className={showSteps ? "perm-chevron-open" : ""} />
                </button>
              )}
            </p>
          )}
          {working && (
            <p className="perm-row-ok">
              <Check size={13} /> It's working now — nothing you just did was saved or sent.
            </p>
          )}
        </div>

        <div className="perm-row-actions">
          {granted && (
            <span className="perm-row-ready">
              <Check size={14} /> Ready
            </span>
          )}

          {!checking && !unavailable && !requestable && !granted && (
            <span className="perm-row-muted">{DEVICE_TEXT[id] || "Your device handles this"}</span>
          )}

          {!checking && !unavailable && requestable && !granted && (
            <button
              type="button"
              className={`btn ${canAsk ? "btn-primary" : "btn-secondary"} btn-sm`}
              onClick={canAsk ? ask : refresh}
              disabled={busy}
            >
              {busy ? (
                <>
                  <Loader2 size={13} className="spin" /> Asking…
                </>
              ) : canAsk ? (
                `Allow ${meta.label.toLowerCase()}`
              ) : (
                <>
                  <RefreshCw size={13} /> Check again
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {blocked && !gate.denial && showSteps && (
        <div className="perm-steps-block perm-row-steps">
          <div className="perm-key">Turn it back on</div>
          <ol className="perm-steps">
            {steps.map((line, i) => (
              <li key={line}>
                <span className="perm-step-num">{i + 1}</span>
                <span>{line}</span>
              </li>
            ))}
          </ol>
          <p className="perm-steps-note">
            Once it's allowed, press Check again — this app can't change a browser setting for you.
          </p>
        </div>
      )}

      {gate.modal}
      {gate.denied}

      {alt && (
        <div className="perm-row-alt">
          <span className="perm-tag">Not required</span>
          <div className="perm-optional-text">
            <strong>{alt.title}</strong>
            <p>{alt.note}</p>
          </div>
          {altTarget && (
            <button
              type="button"
              className="perm-alt-link"
              onClick={() => navigate(altTarget.to)}
            >
              {altTarget.label} <ChevronDown size={12} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const PermissionSettings = ({ role = "citizen" }) => (
  <section className="settings-section">
    <div className="settings-section-heading">
      <div>
        <h2>Permissions</h2>
        <p>What this app may ask your browser for, what each one is used for, and where you stand today.</p>
      </div>
    </div>

    <div className="settings-card permissions-card">
      {ORDER.map((id) => (
        <PermissionRow key={id} id={id} role={role} />
      ))}
    </div>

    <p className="permissions-footnote">
      None of these are required. Every feature above has a way to do the same thing by hand, nothing
      is asked for until you press a button, and once you've answered your browser's own prompt only
      the address bar can change it.
    </p>
  </section>
);

export default PermissionSettings;
