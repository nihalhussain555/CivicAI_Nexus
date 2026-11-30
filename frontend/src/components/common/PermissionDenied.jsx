import {
  BellOff,
  ChevronDown,
  Info,
  MapPinOff,
  MicOff,
  RefreshCw,
  Settings2,
  ShieldX,
  VideoOff,
} from "lucide-react";
import { useState } from "react";
import { denialCopy, enableSteps } from "../../utils/permissionKit";

/*
 * The recovery half of the permission flow. Three things it has to get right:
 *
 * - never blame the citizen. A blocked permission is often a browser the citizen
 *   never chose to configure, and "you denied access" reads like an accusation;
 * - only offer the retry button when the browser will actually re-prompt. Once a
 *   site is denied, Chrome and Safari answer silently, and a dead button is worse
 *   than no button;
 * - always leave the manual path on screen, so the report is never blocked by a
 *   decision the citizen already made.
 */

const ICONS = {
  location: MapPinOff,
  microphone: MicOff,
  camera: VideoOff,
  notifications: BellOff,
};

const PermissionDenied = ({
  permission,
  reason = "unknown",
  retryable = true,
  onRetry,
  retryLabel = null,
  onAlternative,
  variant = "card",
  children,
}) => {
  const [showSteps, setShowSteps] = useState(false);

  if (!permission) return null;

  // A closed dialog is a choice, so it gets a neutral mark; the "device is off"
  // icons are for reasons the citizen may never have chosen.
  const declined = reason === "declined";
  const Icon = declined ? Info : ICONS[permission.id] || ShieldX;
  const copy = denialCopy(permission.id, reason);
  const blocked = reason === "blocked";
  const steps = blocked ? enableSteps(permission.id) : [];
  const alt = permission.alternative;
  const retryText = retryLabel || "Try again";

  if (variant === "inline") {
    return (
      <div className={`perm-denied perm-denied-inline ${blocked ? "perm-blocked" : ""} ${declined ? "perm-declined" : ""}`}>
        <Icon size={13} className="perm-denied-icon" />
        <span className="perm-denied-text">
          {copy.what} <span className="perm-denied-fix">{retryable ? copy.fix : "Here is how to turn it back on."}</span>
        </span>
        {retryable && onRetry && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            <RefreshCw size={12} /> {retryText}
          </button>
        )}
        {blocked && steps.length > 0 && (
          <button type="button" className="perm-steps-toggle" onClick={() => setShowSteps((v) => !v)}>
            <Settings2 size={12} /> How to allow it
          </button>
        )}
        {blocked && showSteps && (
          <ol className="perm-steps">
            {steps.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
        )}
        {onAlternative && alt && (
          <button type="button" className="perm-alt-link" onClick={onAlternative}>
            {alt.title} <ChevronDown size={12} />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={`perm-denied ${blocked ? "perm-blocked" : ""} ${declined ? "perm-declined" : ""}`}>
      <div className="perm-denied-head">
        <span className="perm-denied-icon-wrap">
          <Icon size={18} />
        </span>
        <div className="perm-denied-head-text">
          <h3 className="perm-denied-what">{copy.what}</h3>
          <p className="perm-denied-fix">{blocked ? "Your report does not need it — and it is quick to turn back on." : copy.fix}</p>
        </div>
      </div>

      {children}

      <div className="perm-denied-actions">
        {retryable && onRetry && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            <RefreshCw size={13} /> {retryText}
          </button>
        )}
        {blocked && steps.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowSteps((v) => !v)}
            aria-expanded={showSteps}
          >
            <Settings2 size={13} /> How to allow {permission.label.toLowerCase()}
            <ChevronDown size={12} className={showSteps ? "perm-chevron-open" : ""} />
          </button>
        )}
        {onAlternative && alt && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onAlternative}>
            {alt.title}
          </button>
        )}
      </div>

      {blocked && showSteps && (
        <div className="perm-steps-block">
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
            Nothing you already filled in is lost. Once it is allowed, press Try again.
          </p>
        </div>
      )}
    </div>
  );
};

export default PermissionDenied;
