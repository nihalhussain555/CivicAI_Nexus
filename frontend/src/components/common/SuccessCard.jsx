import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  Compass,
  Copy,
  Image as ImageIcon,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useToast } from "../../context/ToastContext";

/*
 * The counterpart to DiagnosticCard. One shape for every completed operation:
 * what finished, the record that proves it, what happens next, and a button for
 * each of the next steps a person would otherwise have to hunt for in the menu.
 *
 * The `guide` object comes from utils/successGuide, which builds it from the
 * server's own response — so a card here can only appear once an operation is
 * genuinely confirmed. Nothing on this component is invented or optimistic.
 */

const ICONS = {
  check: CheckCircle2,
  user: UserRound,
  shield: ShieldCheck,
  image: ImageIcon,
};

const NEXT_ICONS = [ClipboardList, Compass, Check];

const SuccessCard = ({ guide, variant = "card", onAction, children }) => {
  const navigate = useNavigate();
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  if (!guide) return null;

  const Icon = ICONS[guide.icon] || CheckCircle2;

  const follow = (action) => {
    // A caller-supplied handler wins: some confirmations live mid-flow (an
    // upload inside a form) where navigating away would discard the draft.
    if (typeof action.onClick === "function") {
      action.onClick();
      return;
    }
    if (typeof onAction === "function") onAction(action);
    if (action.to) navigate(action.to);
  };

  const copyReference = async () => {
    const value = guide.reference?.value;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access is routinely denied; the id stays on screen either way.
      toast.info("Your browser blocked copying — the reference is shown above.");
    }
  };

  return (
    <div className={`success success-${variant}`}>
      <div className="success-head">
        <span className="success-icon">
          <Icon size={22} />
        </span>
        <div className="success-head-text">
          <h3 className="success-headline">{guide.headline}</h3>
          {guide.summary && <p className="success-summary">{guide.summary}</p>}
        </div>
      </div>

      {guide.reference && (
        <div className="success-reference">
          <span className="success-reference-label">{guide.reference.label}</span>
          <code className="success-reference-value">{guide.reference.value}</code>
          {guide.reference.copyable && (
            <button type="button" className="success-copy" onClick={copyReference} aria-label="Copy reference">
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? "Copied" : "Copy"}
            </button>
          )}
        </div>
      )}

      {guide.details?.length > 0 && (
        <dl className="success-details">
          {guide.details.map((item) => (
            <div className="success-details-row" key={item.label}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {children}

      {guide.next?.length > 0 && (
        <div className="success-next">
          <p className="success-next-title">What's next</p>
          <ul className="success-next-list">
            {guide.next.map((item, index) => {
              const NextIcon = NEXT_ICONS[index] || Check;
              return (
                <li key={item.title}>
                  <span className="success-next-icon">
                    <NextIcon size={14} />
                  </span>
                  <div>
                    <strong>{item.title}</strong>
                    {item.note && <p>{item.note}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {guide.actions?.length > 0 && (
        <div className="success-actions">
          {guide.actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={`btn btn-${action.variant || "secondary"} btn-sm`}
              onClick={() => follow(action)}
            >
              {action.label}
              {action.variant === "primary" && <ArrowRight size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default SuccessCard;
