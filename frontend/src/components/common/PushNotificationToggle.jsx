import { useEffect, useState } from "react";
import { BellOff, BellRing } from "lucide-react";
import { getVapidPublicKey, subscribePush, unsubscribePush } from "../../services/pushService";
import { useToast } from "../../context/ToastContext";
import { usePermissionGate } from "../../hooks/usePermission";

// The browser's pushManager.subscribe() needs the VAPID public key as raw
// bytes, not the base64url string the backend hands out.
const urlBase64ToUint8Array = (base64String) => {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
};

const isSupported = () => "serviceWorker" in navigator && "PushManager" in window;

const PushNotificationToggle = () => {
  const [status, setStatus] = useState("checking"); // checking | unsupported | denied | off | on
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  /*
   * Notifications are the one permission the citizen can decline forever with no
   * way back from inside the page, so the explanation runs first and the refusal
   * is answered with the browser's own steps. Nothing else here changes: a
   * citizen who never enables push still sees every status on the tracking page.
   */
  const gate = usePermissionGate("notifications", {
    variant: "inline",
    onAlternative: () =>
      toast.info("No problem — any complaint's latest status is on its tracking page."),
  });

  useEffect(() => {
    if (!isSupported()) { setStatus("unsupported"); return; }
    if (typeof Notification === "undefined" || Notification.permission === "denied") {
      // Deliberately no recovery card here: the citizen has not asked for
      // anything yet, and a blocked-permission warning sitting on Settings from
      // the moment the page loads is nagging, not helping. `gate.ensure` raises
      // the same card the instant they press Enable.
      setStatus("denied");
      return;
    }

    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setStatus(sub ? "on" : "off"))
      .catch(() => setStatus("off"));
    // The gate's handlers are stable; running this once is the intent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const askBrowser = async () => {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        // "denied" is permanent until the citizen changes it in site settings, so
        // the card carries the steps; "default" means the prompt was dismissed
        // without deciding, which one more press can undo.
        if (permission === "denied") {
          setStatus("denied");
          gate.deny("blocked");
        } else {
          setStatus("off");
          gate.deny("cancelled", true);
        }
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      const keyRes = await getVapidPublicKey();
      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyRes.data.public_key),
      });

      const raw = subscription.toJSON();
      await subscribePush({ endpoint: raw.endpoint, keys: raw.keys });

      setStatus("on");
      gate.clear();
      toast.success("Push notifications enabled");
    } catch {
      toast.error("Couldn't enable push notifications — please try again.");
    } finally {
      setBusy(false);
    }
  };

  const enable = () => {
    if (typeof Notification === "undefined" || typeof Notification.requestPermission !== "function") {
      gate.deny("unsupported");
      return;
    }
    gate.ensure(askBrowser);
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const subscription = await reg.pushManager.getSubscription();
      if (subscription) {
        await unsubscribePush(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setStatus("off");
      toast.success("Push notifications turned off");
    } catch {
      toast.error("Couldn't turn off push notifications.");
    } finally {
      setBusy(false);
    }
  };

  if (status === "unsupported") {
    return <p className="form-hint">Push notifications aren't supported in this browser.</p>;
  }

  return (
    <>
      <button
        className={`btn ${status === "on" ? "btn-secondary" : "btn-primary"}`}
        disabled={busy}
        onClick={status === "on" ? disable : enable}
      >
        {status === "on" ? <><BellOff size={14} /> Turn off</> : <><BellRing size={14} /> Enable</>}
      </button>
      {gate.modal}
      {status !== "on" && gate.denied}
    </>
  );
};

export default PushNotificationToggle;
