import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Info,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";

const ToastContext = createContext(null);

const TOAST_DURATION_MS = 5000;
// An error worth reading gets longer than a "Saved" confirmation.
const ERROR_DURATION_MS = 9000;
// A confirmation the citizen is expected to act on needs to outlast a glance.
const CONFIRM_DURATION_MS = 12000;
let idCounter = 0;

const durationFor = (toastInput) => {
  if (toastInput.type === "error") return ERROR_DURATION_MS;
  // Only a confirmation that carries facts to read earns the extra seconds.
  if (toastInput.type === "success" && toastInput.guide) return CONFIRM_DURATION_MS;
  return TOAST_DURATION_MS;
};

export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const remove = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const schedule = useCallback((id, ms) => {
    const existing = timers.current.get(id);
    if (existing) clearTimeout(existing);
    timers.current.set(id, setTimeout(() => remove(id), ms));
  }, [remove]);

  useEffect(() => {
    const store = timers.current;
    return () => store.forEach((timer) => clearTimeout(timer));
  }, []);

  const push = useCallback((toastInput) => {
    const id = ++idCounter;
    setToasts((prev) => [...prev.slice(-4), { id, ...toastInput }]);
    schedule(id, toastInput.duration || durationFor(toastInput));
    return id;
  }, [schedule]);

  const toast = {
    success: (msg) => push({ type: "success", message: msg }),
    info: (msg) => push({ type: "info", message: msg }),
    /*
     * The confirmation half of the same contract as `error`. Pass a guide object
     * built by utils/successGuide and the toast renders the reference id and the
     * first two facts beside the headline, with one next-step button.
     *
     * `onAction` is a callback rather than a route because this provider sits
     * outside the router: whoever still has a navigate() hands it over here.
     */
    confirm: (guide, options = {}) =>
      push({
        type: "success",
        message: guide?.headline || "Done.",
        guide,
        onAction: options.onAction,
        duration: options.duration,
      }),
    /*
     * Still accepts a bare string, because every existing call site passes one.
     * Pass { diagnosis } to get the reason/solution breakdown, an inline
     * expander, and a retry affordance. Display only — whoever built the
     * diagnosis is responsible for reporting it, so a count means one failure.
     */
    error: (msg, options = {}) => {
      const diagnosis = options.diagnosis;
      return push({
        type: "error",
        message: msg || diagnosis?.what || "Something went wrong.",
        diagnosis,
        onRetry: options.onRetry,
        duration: options.duration,
      });
    },
    diagnosis: (diagnosis, options = {}) =>
      toast.error(diagnosis?.what, { ...options, diagnosis }),
  };

  const icons = { success: CheckCircle2, error: XCircle, info: Info };

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="toast-container" role="status" aria-live="polite">
        {toasts.map((t) => (
          <ToastItem
            key={t.id}
            toast={t}
            Icon={icons[t.type] || AlertTriangle}
            onDismiss={() => remove(t.id)}
            onToggle={(expanded) => {
              // Holding a toast open while it is being read is the difference
              // between a message and an ignored flicker.
              if (expanded) {
                const timer = timers.current.get(t.id);
                if (timer) clearTimeout(timer);
                timers.current.delete(t.id);
              } else {
                schedule(t.id, t.duration || durationFor(t));
              }
            }}
          />
        ))}
      </div>
    </ToastContext.Provider>
  );
};

const ToastItem = ({ toast, Icon, onDismiss, onToggle }) => {
  const [expanded, setExpanded] = useState(false);
  const hasDiagnosis = Boolean(toast.diagnosis);
  const detail = toast.diagnosis;
  const guide = toast.guide;
  // A confirmation earns the expander only when it actually has facts to show.
  const hasGuide = Boolean(guide && (guide.reference || guide.details?.length));
  const expandable = hasDiagnosis || hasGuide;
  // A callback action runs itself; a route action needs the caller's onAction,
  // since this provider renders outside the router.
  const nextStep = (() => {
    const withCallback = guide?.actions?.find((action) => typeof action.onClick === "function");
    if (withCallback) return withCallback;
    const withRoute = guide?.actions?.find((action) => action.to && typeof toast.onAction === "function");
    return withRoute || null;
  })();

  return (
    <div className={`toast toast-${toast.type}${expandable ? " toast-rich" : ""}`}>
      <div className="toast-icon-wrap">
        <Icon size={16} />
      </div>

      <div className="toast-main">
        <span className="toast-message">{toast.message}</span>
        {expanded && hasDiagnosis && (
          <div className="toast-detail">
            <p>
              <strong>{detail.featureLabel}</strong>
            </p>
            <p>
              <span className="toast-detail-key">Why</span>
              {detail.reason}
            </p>
            <p>
              <span className="toast-detail-key">How to fix it</span>
              {detail.solution}
            </p>
          </div>
        )}
        {expanded && hasGuide && (
          <div className="toast-detail toast-detail-confirm">
            {guide.reference && (
              <p>
                <span className="toast-detail-key">{guide.reference.label}</span>
                <code>{guide.reference.value}</code>
              </p>
            )}
            {guide.details.slice(0, 2).map((item) => (
              <p key={item.label}>
                <span className="toast-detail-key">{item.label}</span>
                {item.value}
              </p>
            ))}
            {guide.next?.[0]?.title && (
              <p>
                <span className="toast-detail-key">Next</span>
                {guide.next[0].title}
              </p>
            )}
          </div>
        )}
      </div>

      {expandable && (
        <button
          className="toast-close"
          onClick={() => {
            const next = !expanded;
            setExpanded(next);
            onToggle(next);
          }}
          aria-expanded={expanded}
        >
          <ChevronDown size={13} className={expanded ? "toast-chevron-open" : ""} />
        </button>
      )}

      {toast.onRetry && (
        <button
          className="toast-retry"
          onClick={() => {
            toast.onRetry();
            onDismiss();
          }}
        >
          <RefreshCw size={12} /> Retry
        </button>
      )}

      {nextStep && (
        <button
          className="toast-retry toast-next"
          onClick={() => {
            if (typeof nextStep.onClick === "function") nextStep.onClick();
            else toast.onAction(nextStep);
            onDismiss();
          }}
        >
          {nextStep.label} <ArrowRight size={12} />
        </button>
      )}

      <button className="toast-close" onClick={onDismiss} aria-label="Dismiss notification">
        <X size={13} />
      </button>

      {!expanded && (
        <div
          className="toast-progress"
          style={{ animationDuration: `${toast.duration || durationFor(toast)}ms` }}
        />
      )}
    </div>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    // Components outside the provider would otherwise throw a confusing
    // "toast.error is not a function" on the very path that shows an error.
    return {
      success: () => {},
      confirm: () => {},
      error: () => {},
      info: () => {},
      diagnosis: () => {},
    };
  }
  return context;
};

export default ToastContext;
