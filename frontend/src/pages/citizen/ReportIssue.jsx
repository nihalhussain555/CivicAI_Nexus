import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Loader2, Sparkles, ArrowLeft, Send, AlertCircle, Check, Users } from "lucide-react";
import { previewAnalysis, submitGrievance, getNearbyReports } from "../../services/grievanceService";
import { uploadImage } from "../../services/uploadService";
import { reverseGeocode } from "../../services/geocodeService";
import { LANGUAGES, DISTRICTS, DISTRICT_CENTERS, STATE_CENTER, STATUS_LABELS } from "../../utils/constants";
import { useToast } from "../../context/ToastContext";
import { toDisplayText, formatRelative } from "../../utils/helpers";
import { useDiagnostics, useErrorToast } from "../../hooks/useDiagnostics";
import { usePermissionGate } from "../../hooks/usePermission";
import AIAnalysisPanel from "../../components/ai/AIAnalysisPanel";
import AIProcessingAnimation from "../../components/ai/AIProcessingAnimation";
import DiagnosticCard from "../../components/common/DiagnosticCard";
import SuccessCard from "../../components/common/SuccessCard";
import { grievanceSubmitted, isConfirmed } from "../../utils/successGuide";
import ImageUploader from "../../components/grievances/ImageUploader";
import LocationPicker from "../../components/grievances/LocationPicker";
import VoiceCapture from "../../components/voice/VoiceCapture";

// Keep the citizen's title in sync with their description until they
// deliberately edit the title themselves — the conversational flow only
// asks "tell us what happened", so the title is derived rather than a
// separate field they have to fill in.
const deriveTitle = (description) => {
  const words = description.trim().split(/\s+/).slice(0, 10).join(" ");
  return words.length > 0 ? (words.length < description.trim().length ? `${words}...` : words) : "";
};

const STEPS = ["Describe", "AI Review", "Submitted"];

const formatNearbyDistance = (km) =>
  km < 1 ? `${Math.max(Math.round(km * 1000), 1)} m` : `${km.toFixed(1)} km`;

const ReportIssue = () => {
  const routerLocation = useLocation();
  const prefill = routerLocation.state || {};

  const [step, setStep] = useState(0);
  const [manualTitle, setManualTitle] = useState("");
  const [description, setDescription] = useState(prefill.prefillDescription || "");
  // Auto is the only value that cannot be wrong: the account's stored language
  // says "English" for every citizen who never chose one, and sending that as a
  // hint is what labels a Tamil report English. A citizen who does pick a
  // language here gets exactly that bias.
  const [language, setLanguage] = useState("Auto");
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceAudioUrl, setVoiceAudioUrl] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const [prefillUploading, setPrefillUploading] = useState(!!prefill.prefillFile);
  const [location, setLocation] = useState(null); // { latitude, longitude, address, district }
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState(null);
  const [resolvingPin, setResolvingPin] = useState(false);
  const [districtWasGuessed, setDistrictWasGuessed] = useState(false);
  // Once the citizen picks a district from the list themselves, stop letting a
  // reverse-geocode guess overwrite it — their choice is the routing key, and
  // silently changing it after they set it is how reports go to the wrong office.
  const [districtConfirmed, setDistrictConfirmed] = useState(false);
  // Other citizens' open reports at the pinned spot, keyed to the pin they were
  // looked up for so a stale answer is never shown against a moved pin.
  const [nearby, setNearby] = useState(null); // { key, reports, total }
  const [analysis, setAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisReady, setAnalysisReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(null);
  // A failed submission stays on the page until the citizen retries or starts
  // again — a toast would expire while they were still reading it.
  const [submitError, setSubmitError] = useState(null);

  const toast = useToast();
  const { capture, diagnose } = useDiagnostics();
  const fail = useErrorToast();

  const districtRef = useRef(null);

  /*
   * Location is explained before the browser is asked, and refusing it always
   * leaves a way through: the district select and the map are the manual path, so
   * focusing the district is what "enter it yourself" means here.
   */
  const enterManually = () => {
    districtRef.current?.scrollIntoView({ block: "center" });
    districtRef.current?.focus();
  };

  const gps = usePermissionGate("location", {
    onAlternative: enterManually,
    variant: "inline",
  });

  // Derived, not stored: an untouched title field follows the description, and
  // the citizen's own words take over the moment they type one.
  const title = manualTitle.trim() ? manualTitle : deriveTitle(description);

  // A photo attached from the dashboard's quick-start box arrives as a raw
  // File — upload it the same way ImageUploader would, once, on mount.
  useEffect(() => {
    if (!prefill.prefillFile) return;
    uploadImage(prefill.prefillFile)
      .then((res) => setAttachments((prev) => [...prev, res.data]))
      .catch((err) => fail(err, {
        feature: "file_upload",
        message: "Couldn't attach the photo from your quick note — please add it again below.",
      }))
      .finally(() => setPrefillUploading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { latitude: pinLat, longitude: pinLng, district: pinDistrict } = location || {};
  const pinKey = pinLat ? `${pinLat.toFixed(5)},${pinLng.toFixed(5)},${pinDistrict || ""}` : null;

  // What else is already open at this exact spot. Debounced and keyed to the
  // pin, because a drag would otherwise fire a lookup per pixel — and an answer
  // for a pin the citizen has since moved is worse than no answer at all.
  useEffect(() => {
    if (!pinKey) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      getNearbyReports({ latitude: pinLat, longitude: pinLng, district: pinDistrict })
        .then((res) => { if (!cancelled) setNearby({ key: pinKey, ...res.data }); })
        // An empty list here reads as "nobody has reported this", so the
        // failure is recorded and said out loud instead of shown as a zero.
        .catch((err) => {
          if (cancelled) return;
          capture(err, { feature: "grievance_list" });
          setNearby({ key: pinKey, reports: [], total_nearby: 0, failed: true });
        });
    }, 600);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [pinKey, pinLat, pinLng, pinDistrict]);

  const nearbyReports = nearby?.key === pinKey ? nearby.reports : [];

  // What the citizen approves in the preview is what goes into the form; the
  // machine's verbatim words and the recording behind them travel alongside it
  // as separate fields, so an officer can see how it was reported without ever
  // replacing the citizen's statement. Whether the server keeps either of them
  // is the account's retention setting, decided there, not here.
  const acceptVoiceNote = (voice) => {
    setDescription((prev) => (prev ? `${prev.trim()} ${voice.text}` : voice.text));
    setVoiceTranscript(voice.originalText);
    setVoiceAudioUrl(voice.audioUrl);
    if (voice.language && voice.language !== language) setLanguage(voice.language);
  };

  // Location is mandatory: an officer can only be matched to a report
  // through its district, so we can't let one through without both a
  // pinned point and a confirmed, canonical district.
  const isLocationComplete = !!(location?.latitude && location?.district);

  // Before a pin exists the map still opens — on the middle of whichever
  // district they've chosen, so the first thing they see is their own area
  // rather than the whole state.
  const pin = location?.latitude ? [location.latitude, location.longitude] : null;
  const mapCenter = pin || DISTRICT_CENTERS[location?.district] || STATE_CENTER;

  const resolveAddress = async (latitude, longitude, keepDistrict, method) => {
    setResolvingPin(true);
    try {
      const { label, district, city, state, pincode } = await reverseGeocode(latitude, longitude);
      setLocation((prev) => ({
        latitude,
        longitude,
        address: label,
        city: city ?? prev?.city ?? null,
        state: state ?? prev?.state ?? null,
        pincode: pincode ?? prev?.pincode ?? null,
        district: keepDistrict || district || prev?.district || "",
        detection_method: method ?? prev?.detection_method ?? "manual",
      }));
      if (!keepDistrict && district) setDistrictWasGuessed(true);
    } catch (err) {
      // Coordinates are what the report needs; an address is a convenience.
      // Falling back quietly though leaves raw numbers in the address box and
      // no explanation, so the failure is recorded and said out loud.
      capture(err, { feature: "geocode" });
      setLocateError(
        "We could not turn that pin into an address, so the coordinates are saved instead. Search for your area, or type the district below."
      );
      setLocation((prev) => ({
        ...(prev || {}),
        latitude,
        longitude,
        address: prev?.address || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
        district: prev?.district || "",
        detection_method: method ?? prev?.detection_method ?? "manual",
      }));
    } finally {
      setResolvingPin(false);
    }
  };

  const readPosition = () => {
    setLocating(true);
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setLocating(false);
        setLocation((prev) => ({ ...prev, latitude, longitude, detection_method: "gps" }));
        resolveAddress(latitude, longitude, null, "gps");
      },
      (error) => {
        setLocating(false);
        /*
         * Every PositionError is about the permission or the device, so the
         * recovery card carries it instead of a flat line: it names the cause,
         * offers the manual path, and only shows "Try again" where the browser
         * will really prompt again.
         *
         * Code 1 stays out of the diagnostics count — it is the citizen's
         * decision, and counting it measures how many people press "Don't
         * allow", not how often the platform fails.
         */
        const denial = gps.reject(error);
        if (denial?.reason === "blocked") {
          diagnose(error, { feature: "location", category: "location" });
        } else {
          capture(error, { feature: "location", category: "location" });
        }
        if (!denial) setLocateError("Couldn't read your location.");
      },
      // Without `timeout` a browser that never answers the request leaves this
      // call pending forever — the spinner spins and no map ever appears.
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      // Nothing to ask for, so nothing to retry: the card explains and points at
      // the search box and the map.
      gps.deny("unsupported");
      capture(null, {
        feature: "location",
        category: "location",
        message: "navigator.geolocation unavailable in this browser",
      });
      return;
    }
    // The explanation comes first; the browser is only asked after the citizen
    // says Continue.
    gps.ensure(readPosition);
  };

  // The pin moved by tap, drag or search — re-resolve the address for the new
  // spot, but never overrule a district the citizen selected by hand.
  const handlePick = (lat, lng, source, place) => {
    const locked = districtConfirmed ? location?.district || "" : "";
    const method = source === "search" ? "search" : "manual";

    if (place) {
      setLocation({
        latitude: lat,
        longitude: lng,
        address: place.label,
        city: place.city ?? location?.city ?? null,
        state: place.state ?? location?.state ?? null,
        pincode: place.pincode ?? location?.pincode ?? null,
        district: locked || place.district || location?.district || "",
        detection_method: method,
      });
      if (!locked && place.district) setDistrictWasGuessed(true);
      return;
    }

    setLocation((prev) => ({ ...(prev || {}), latitude: lat, longitude: lng }));
    resolveAddress(lat, lng, locked, method);
  };

  const handleDistrictChange = (value) => {
    setLocation((prev) => ({ ...(prev || {}), district: value }));
    setDistrictConfirmed(!!value);
    setDistrictWasGuessed(false); // citizen took over — no longer just a guess
    gps.clear(); // the manual path is being used, so the recovery note is spent
  };

  const runAnalysis = async () => {
    if (title.trim().length < 3 || description.trim().length < 5) {
      toast.error("Please add a little more detail — at least a few words describing the issue.");
      return;
    }
    if (!isLocationComplete) {
      toast.error("Please share your location and confirm the district before continuing.");
      return;
    }
    setAnalyzing(true);
    setAnalysisReady(false);
    try {
      const res = await previewAnalysis({ title, description, language });
      setAnalysis(res.data);
      setAnalysisReady(true);
      // Let the processing animation land on "done" for a beat before
      // advancing, so it doesn't feel like it was skipped.
      setTimeout(() => {
        setStep(1);
        setAnalyzing(false);
      }, 500);
    } catch (error) {
      setAnalyzing(false);
      // The AI pre-check is a convenience on the way to a complaint: losing it
      // must not read as losing the report.
      fail(error, {
        feature: "ai_chat",
        message: "The automatic check could not run — you can still send your report.",
        onRetry: runAnalysis,
      });
    }
  };

  const startNewReport = () => {
    setStep(0);
    setManualTitle("");
    setDescription("");
    setAnalysis(null);
    setSubmitted(null);
    setAttachments([]);
    setVoiceTranscript("");
    setVoiceAudioUrl(null);
    setLocation(null);
    setDistrictWasGuessed(false);
    setSubmitError(null);
    setLocateError(null);
    gps.clear();
  };

  const handleSubmit = async () => {
    if (!isLocationComplete) {
      toast.error("Please share your location and confirm the district before submitting.");
      setStep(0);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const payload = {
        title, description, language,
        voice_transcript: voiceTranscript || undefined,
        voice_audio_url: voiceAudioUrl || undefined,
        attachments: attachments.map((a) => ({
          url: a.url, type: a.type, filename: a.filename, ai_description: a.ai_description,
        })),
        location: {
          latitude: location.latitude,
          longitude: location.longitude,
          address: location.address,
          district: location.district,
          city: location.city || undefined,
          state: location.state || undefined,
          pincode: location.pincode || undefined,
          detection_method: location.detection_method || "manual",
        },
      };
      const res = await submitGrievance(payload);
      // The confirmation is built from what the server actually filed. A 200
      // that did not say "success" leaves the citizen on the review step with
      // their draft intact, rather than being thanked for a report nobody stored.
      if (!isConfirmed(res) || !res.data) {
        setSubmitError({
          category: "internal",
          categoryLabel: "Platform",
          severity: "blocking",
          feature: "grievance_submit",
          featureLabel: "Submitting your report",
          what: "We could not confirm your report was received.",
          reason: "The server accepted the request but did not return a filed complaint.",
          solution: "Try submitting once more. If it happens again, report the problem and keep this text.",
          retryable: true,
          technical: { message: res?.message || "no success flag" },
        });
        return;
      }
      setSubmitted(res.data);
      setStep(2);
      // No toast here: step 2 renders the same confirmation as a full card, and
      // announcing one completion twice only trains people to ignore both.
    } catch (error) {
      // A failed submission is the one error on this page that must not live
      // only in a toast: the citizen needs it on screen while they decide
      // whether to retry, and the draft has to stay put.
      setSubmitError(capture(error, { feature: "grievance_submit" }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 720, margin: "0 auto" }}>
      {gps.modal}
      <div className="tabs">
        {STEPS.map((label, i) => (
          <div key={label} className={`tab ${step === i ? "active" : ""}`} style={{ cursor: "default" }}>
            {i + 1}. {label}
          </div>
        ))}
      </div>

      {step === 0 && !analyzing && (
        <div className="card ai-assistant-card" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <Sparkles size={17} color="var(--accent-ink)" />
            <strong style={{ fontSize: 15.5 }}>CivicAI Assistant</strong>
          </div>
          <p style={{ fontSize: 13.5, color: "var(--text-muted)", marginBottom: 10 }}>Tell me what happened.</p>

          <div className="form-group">
            <textarea id="description" className="textarea" value={description} rows={4}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Describe what's wrong, where exactly, and since when." maxLength={5000} />
          </div>

          <VoiceCapture language={language} onAccept={acceptVoiceNote} disabled={prefillUploading} />

          {prefillUploading && (
            <p className="form-hint" style={{ textAlign: "center" }}>
              <Loader2 size={12} className="spin" style={{ verticalAlign: "-2px" }} /> Attaching your photo...
            </p>
          )}

          <div className="form-group" style={{ marginTop: 6 }}>
            <label className="form-label" htmlFor="title">
              Title <span style={{ fontWeight: 400, color: "var(--text-faint)" }}>(auto-filled from your description — edit if you'd like)</span>
            </label>
            <input id="title" className="input" value={title}
                   onChange={(e) => setManualTitle(e.target.value)}
                   placeholder="e.g. Overflowing garbage bin near market" maxLength={200} />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Language</label>
              <select className="select" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
                <option value="Auto">Auto-detect</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">
                District <span style={{ color: "var(--danger-ink)" }}>*</span>
              </label>
              <select
                ref={districtRef}
                className="select"
                value={location?.district || ""}
                onChange={(e) => handleDistrictChange(e.target.value)}
              >
                <option value="">Select your district</option>
                {DISTRICTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              {location?.district && districtWasGuessed && (
                <p className="form-hint">Auto-detected from your location — change it if this isn't right.</p>
              )}
              {!location?.district && (
                <p className="form-hint" style={{ color: "var(--danger-ink)", display: "flex", alignItems: "center", gap: 5 }}>
                  <AlertCircle size={12} /> Required — this decides which officer receives your report.
                </p>
              )}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              Exact location <span style={{ color: "var(--danger-ink)" }}>*</span>
              {resolvingPin && <Loader2 size={12} className="spin" style={{ color: "var(--text-faint)" }} />}
            </label>
            <LocationPicker
              center={mapCenter}
              hasPin={!!pin}
              nearby={nearbyReports}
              onPick={handlePick}
              onLocate={useCurrentLocation}
              locating={locating}
              locateError={locateError}
              busy={resolvingPin}
            />
            {gps.denied}
            <p className="form-hint" style={{ marginTop: 6 }}>
              {pin
                ? <>Pinned at <strong>{toDisplayText(location?.address, `${pin[0].toFixed(5)}, ${pin[1].toFixed(5)}`)}</strong></>
                : "Search for your street, tap the map where the problem is, or use the location button. Nothing needs to be exact to the metre — a few streets away is enough for a field visit."}
            </p>
            {nearbyReports.length > 0 && (
              <div className="nearby-callout">
                <Users size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong style={{ fontSize: 12.5 }}>
                    {nearbyReports.length} {nearbyReports.length === 1 ? "report is" : "reports are"} already open here
                  </strong>
                  <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "3px 0 0" }}>
                    Nearest: “{nearbyReports[0].title}” {formatNearbyDistance(nearbyReports[0].distance_km)} away,
                    {" "}{STATUS_LABELS[nearbyReports[0].status] || "being worked on"} · reported {formatRelative(nearbyReports[0].created_at)}.
                    Reporting it too is fine and helps — the extra confirmations make the case harder to ignore.
                  </p>
                </div>
              </div>
            )}
            {nearby?.key === pinKey && nearby.failed && (
              <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>
                We could not check for similar reports here just now — that says nothing about
                whether others have reported it. Submit anyway.
              </p>
            )}
          </div>

          <div className="form-group">
            <label className="form-label">Photos (optional)</label>
            <ImageUploader
              attachments={attachments}
              onChange={setAttachments}
              onReview={() => setStep(1)}
              onSubmit={handleSubmit}
            />
          </div>

          <button className="btn btn-primary btn-block" onClick={runAnalysis} disabled={analyzing || !isLocationComplete}>
            <Sparkles size={16} /> Analyze with AI
          </button>
          {!isLocationComplete && (
            <p className="form-hint" style={{ textAlign: "center", marginTop: 6 }}>
              Add your location and confirm the district to continue.
            </p>
          )}
        </div>
      )}

      {step === 0 && analyzing && (
        <AIProcessingAnimation done={analysisReady} />
      )}

      {step === 1 && analysis && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card" style={{ borderColor: "var(--accent)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
              <Sparkles size={16} color="var(--accent-ink)" />
              <strong style={{ fontSize: 14 }}>AI Understanding</strong>
            </div>
            <div className="ai-understanding-list">
              <div className="ai-understanding-row">
                <span className="ai-understanding-check"><Check size={12} /></span>
                <span className="ai-understanding-label">Language</span>
                <span className="ai-understanding-value">
                  {toDisplayText(analysis.detected_language || language)}
                </span>
              </div>
              <div className="ai-understanding-row">
                <span className="ai-understanding-check"><Check size={12} /></span>
                <span className="ai-understanding-label">Department</span>
                <span className="ai-understanding-value">{toDisplayText(analysis.department || analysis.recommended_department)}</span>
              </div>
              <div className="ai-understanding-row">
                <span className="ai-understanding-check"><Check size={12} /></span>
                <span className="ai-understanding-label">Priority</span>
                <span className="ai-understanding-value">{toDisplayText(analysis.priority)}</span>
              </div>
              <div className="ai-understanding-row">
                <span className="ai-understanding-check"><Check size={12} /></span>
                <span className="ai-understanding-label">Location</span>
                <span className="ai-understanding-value">{toDisplayText(location?.address)} · {toDisplayText(location?.district)}</span>
              </div>
            </div>
          </div>

          <AIAnalysisPanel analysis={analysis} />

          <div className="card">
            <div className="section-title">Your report</div>
            <p style={{ fontWeight: 700, marginBottom: 6 }}>{title}</p>
            <p style={{ fontSize: 13.5, color: "var(--text-muted)" }}>{description}</p>
          </div>

          {submitError && (
            <div style={{ marginBottom: 14 }}>
              <DiagnosticCard
                variant="inline"
                diagnosis={submitError}
                onRetry={handleSubmit}
                retryLabel="Submit again"
              >
                <p className="diagnosis-value">
                  Your report has not been sent, and everything you typed is still here.
                </p>
              </DiagnosticCard>
            </div>
          )}

          <div style={{ display: "flex", gap: 10 }}>
            <button className="btn btn-secondary" onClick={() => setStep(0)}>
              <ArrowLeft size={15} /> Edit
            </button>
            <button className="btn btn-primary btn-block" onClick={handleSubmit} disabled={submitting}>
              {submitting
                ? <><Loader2 size={16} className="spin" /> Submitting...</>
                : <><Send size={15} /> Confirm & submit</>}
            </button>
          </div>
        </div>
      )}

      {step === 2 && submitted && (
        <SuccessCard
          variant="full"
          guide={grievanceSubmitted(submitted, { role: "citizen" })}
        >
          <div className="success-extra">
            <button type="button" className="btn btn-ghost btn-sm" onClick={startNewReport}>
              <ArrowLeft size={14} /> Report another issue
            </button>
          </div>
        </SuccessCard>
      )}
    </div>
  );
};

export default ReportIssue;