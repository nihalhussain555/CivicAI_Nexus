import { BellRing, Camera, Check, Info, MapPin, Mic, ShieldCheck } from "lucide-react";
import Modal from "./Modal";

/*
 * Shown before the browser's own prompt, never after. A citizen who knows why
 * the lock icon is about to appear answers it once instead of dismissing it and
 * then finding the feature "not working".
 *
 * Every entry states that the permission is not required, because in this app
 * every one of them genuinely is not: each has a manual path to the same result.
 */

const ICONS = {
  location: MapPin,
  microphone: Mic,
  camera: Camera,
  notifications: BellRing,
};

const PermissionModal = ({ open, permission, onAllow, onAlternative, onClose }) => {
  if (!open || !permission) return null;

  const Icon = ICONS[permission.id] || ShieldCheck;
  const alt = permission.alternative;

  return (
    <Modal
      open={open}
      title={permission.heading}
      onClose={onClose}
      footer={
        <div className="perm-footer">
          <div className="perm-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Not now
            </button>
            {alt && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onAlternative}>
                {alt.title}
              </button>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={onAllow}>
              Continue
            </button>
          </div>
          <p className="perm-footnote">
            Your browser will ask you to confirm before {permission.label.toLowerCase()} is used. You can
            change this later in the address bar.
          </p>
        </div>
      }
    >
      <div className="perm-head">
        <span className="perm-icon">
          <Icon size={20} />
        </span>
        <div className="perm-head-text">
          <h3 className="perm-ask">{permission.ask}</h3>
          <p className="perm-why">{permission.why}</p>
        </div>
      </div>

      {permission.uses?.length > 0 && (
        <div className="perm-block">
          <div className="perm-key">What it is used for</div>
          <ul className="perm-uses">
            {permission.uses.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {permission.benefit && (
        <p className="perm-benefit">
          <Check size={14} />
          <span>{permission.benefit}</span>
        </p>
      )}

      {permission.note && (
        <p className="perm-note">
          <Info size={13} />
          <span>{permission.note}</span>
        </p>
      )}

      {alt && (
        <div className="perm-optional">
          <span className="perm-tag">Not required</span>
          <div className="perm-optional-text">
            <strong>{alt.title}</strong>
            <p>{alt.note}</p>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default PermissionModal;
