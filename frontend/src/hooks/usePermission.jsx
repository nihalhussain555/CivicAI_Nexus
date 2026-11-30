import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  STATUS,
  canPrompt,
  classifyDenial,
  describe,
  forgetConsent,
  hasConsent,
  isPermissionFailure,
  readStatus,
  rememberConsent,
  watchStatus,
} from "../utils/permissionKit";
import PermissionModal from "../components/common/PermissionModal";
import PermissionDenied from "../components/common/PermissionDenied";

/**
 * The permission flow for one feature.
 *
 * `ensure(action)` is the whole contract: explain first, then run the browser
 * call the caller passed in. It resolves to true only when the action fired
 * immediately, so a caller that needs to know "did nothing happen" can read it.
 *
 * `{gate.modal}` and `{gate.denied}` are rendered by the caller so each feature
 * keeps its own layout — the modal belongs at page level, the recovery note
 * belongs beside the button that failed.
 *
 * `direct: true` is for features that never raise a browser prompt of their own
 * (the camera capture input opens the device's camera app). Their stored state
 * says nothing about what the citizen is about to do, so it is not consulted.
 */
export function usePermissionGate(id, options = {}) {
  const meta = useMemo(() => describe(id), [id]);
  const { direct = false, variant = "card", onAlternative } = options;

  const actionRef = useRef(null);
  const [asking, setAsking] = useState(false);
  const [status, setStatus] = useState(null);
  const [denial, setDenial] = useState(null);
  /*
   * Pressing "Not now" is the citizen's answer to *our* explanation, not a
   * browser failure, so it is held apart from `denial`. Left unhandled it was the
   * worst hole in the flow: the dialog closed, nothing else appeared, and the
   * button they had just pressed looked dead — which reads as "this feature
   * needs a permission I refused" exactly when the feature has a manual path.
   */
  const [declined, setDeclined] = useState(false);
  // Whether a retry has anything to retry. Mirrored into state because the retry
  // button's visibility is render-time, and reading a ref there is a lie React
  // will not keep up with.
  const [armed, setArmed] = useState(false);

  const run = useCallback(() => {
    setDenial(null);
    setDeclined(false);
    setAsking(false);
    actionRef.current?.();
  }, []);

  const ensure = useCallback(async (action) => {
    actionRef.current = action;
    setArmed(true);
    setDeclined(false);

    if (direct) {
      if (hasConsent(id)) {
        run();
        return true;
      }
      setAsking(true);
      return false;
    }

    const state = await readStatus(id);
    setStatus(state);

    if (state === STATUS.DENIED) {
      // The browser will not show the prompt again, so handing the citizen a
      // button that cannot work would be the worst possible reply.
      forgetConsent(id);
      setDenial({ reason: "blocked", retryable: false });
      return false;
    }

    if (state === STATUS.GRANTED || hasConsent(id)) {
      run();
      return true;
    }

    setAsking(true);
    return false;
  }, [direct, id, run]);

  const accept = useCallback(() => {
    rememberConsent(id);
    run();
  }, [id, run]);

  const chooseAlternative = useCallback(() => {
    actionRef.current = null;
    setArmed(false);
    setAsking(false);
    setDeclined(false);
    setDenial(null);
    onAlternative?.();
  }, [onAlternative]);

  const close = useCallback(() => {
    // The action stays armed: "Allow microphone" on the recovery card has to
    // reach the same dialog, and the citizen may simply have mis-tapped.
    setDeclined(true);
    setAsking(false);
  }, []);

  /*
   * A permission refused mid-call is not a platform failure; it is classified for
   * the citizen and left out of the diagnostics count by the caller.
   *
   * Returns null when the error is not about the permission at all, so the caller
   * keeps its own error UI for a timeout or a dead transcription service.
   */
  const reject = useCallback((error) => {
    if (!isPermissionFailure(error)) return null;
    const next = classifyDenial(id, error);
    if (next.reason === "blocked") forgetConsent(id);
    setStatus(next.reason === "blocked" ? STATUS.DENIED : null);
    setDenial(next);
    return next;
  }, [id]);

  const clear = useCallback(() => {
    setDenial(null);
    setDeclined(false);
  }, []);

  // For a device with nothing to ask: no geolocation API, no Notification
  // constructor. There is no prompt to retry, so the card only explains and
  // offers the manual path.
  const deny = useCallback((reason, retryable = false) => {
    // A real attempt happened, so the earlier decline is no longer the story.
    setDeclined(false);
    setDenial({ reason, retryable });
  }, []);

  const retry = useCallback(() => {
    if (declined) {
      // Re-explain rather than re-prompt: the browser dialog is what they have
      // not seen yet, and going straight to it is the surprise this flow exists
      // to prevent.
      setDeclined(false);
      setAsking(true);
      return;
    }
    setDenial(null);
    if (!direct) setStatus(null);
    actionRef.current?.();
  }, [declined, direct]);

  const shown = denial || (declined ? { reason: "declined", retryable: true } : null);

  const modal = (
    <PermissionModal
      open={asking}
      permission={meta}
      onAllow={accept}
      onAlternative={onAlternative ? chooseAlternative : null}
      onClose={close}
    />
  );

  const denied = shown && shown.reason ? (
    <PermissionDenied
      permission={meta}
      reason={shown.reason}
      retryable={shown.retryable && canPrompt(status)}
      onRetry={armed ? retry : null}
      retryLabel={shown.reason === "declined" ? `Allow ${meta.label.toLowerCase()}` : null}
      // chooseAlternative, not the raw handler: taking the manual path from the
      // recovery card has to retire the card as well.
      onAlternative={onAlternative ? chooseAlternative : null}
      variant={variant}
    />
  ) : null;

  return { ensure, accept, chooseAlternative, close, reject, deny, clear, retry, denial: shown, status, modal, denied };
}

/*
 * The live status of one permission, for screens that display it rather than gate
 * an action on it. Reading is passive: `permissions.query` never raises a prompt,
 * which is what lets a settings list show four states on load without asking for
 * anything. `null` means "still reading", so a row never flashes a status the
 * browser has not actually reported.
 */
export function usePermissionStatus(id) {
  const [state, setState] = useState(null);

  useEffect(() => watchStatus(id, setState), [id]);

  const refresh = useCallback(() => {
    readStatus(id).then(setState, () => setState(STATUS.UNKNOWN));
  }, [id]);

  return [state, refresh];
}

export default usePermissionGate;
