import { CATEGORY_LABELS, STATUS_LABELS } from "./constants";
import { formatDate, formatDateTime } from "./helpers";

/*
 * A confirmation is not the mirror of an error. An error has to explain
 * something the user did not cause; a confirmation has to tell the user what
 * the platform *did* with their effort, and what to do next while the case is
 * still in front of them. So every builder here answers the same four
 * questions from the server's own response: what finished, what record proves
 * it, what happens now, and which button gets them there.
 *
 * Nothing is React and nothing is invented: every field comes from the payload
 * that was actually returned, and a field the operation did not produce is
 * simply absent from the card.
 */

/**
 * The single gate before any success UI renders.
 *
 * Backend handlers answer 200 with `success: true` on the happy path and raise
 * an HTTP error otherwise, so a 200 without the flag means the caller is
 * reading a shape nobody sanctioned. Failing closed here is the difference
 * between "your grievance was submitted" being true and being hopeful.
 */
export const isConfirmed = (response) =>
  Boolean(response) && response.success === true && !response.error;

/**
 * `details` is built from pairs the caller asserts are real, dropping any whose
 * value came back empty. A confirmation listing "Department: —" reads worse than
 * one that never mentions a department.
 */
const details = (pairs) =>
  pairs
    .filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== "")
    .map(([label, value]) => ({ label, value: String(value) }));

const humanStatus = (status) => STATUS_LABELS[status] || null;

const daysUntil = (value) => {
  if (!value) return null;
  const target = new Date(value).getTime();
  if (Number.isNaN(target)) return null;
  const days = Math.round((target - Date.now()) / 86400000);
  if (days <= 0) return "today";
  return days === 1 ? "tomorrow" : `in ${days} days`;
};

/**
 * A complaint has left the citizen's hands and landed on a desk. The ID is the
 * headline fact: it is what anyone at the department will ask for.
 */
export function grievanceSubmitted(grievance, { role = "citizen" } = {}) {
  const id = grievance?.grievance_id;
  const department = grievance?.department;
  const status = humanStatus(grievance?.status);
  const due = grievance?.sla_due_at;
  const dueIn = daysUntil(due);

  const next = [
    department
      ? {
          title: "Watch for the department",
          note: `${department} now owns this case. You are notified at every step, so there is nothing to check by hand.`,
        }
      : {
          title: "Wait for routing",
          note: "A department is assigned automatically. You will be told as soon as it happens.",
        },
    {
      title: "Keep your complaint ID",
      note: "It is how the department refers to your case, on the phone as much as in writing.",
    },
    dueIn
      ? {
          title: "Expect a response",
          note: `The target for this kind of case is ${dueIn}${
            grievance?.priority ? ` at ${String(grievance.priority).toLowerCase()} priority` : ""
          }. Past it, the case is escalated without you asking.`,
        }
      : null,
  ].filter(Boolean);

  return {
    kind: "grievance_submitted",
    icon: "check",
    headline: "Your grievance has been successfully submitted.",
    summary: grievance?.title ? `Filed as “${grievance.title}”.` : null,
    reference: id ? { label: "Complaint ID", value: id, copyable: true } : null,
    details: details([
      ["Submitted", grievance?.created_at ? formatDateTime(grievance.created_at) : null],
      ["Assigned department", department],
      ["Current status", status],
      ["Area", grievance?.district],
      ["Category", grievance?.category ? CATEGORY_LABELS[grievance.category] || grievance.category : null],
      ["Target resolution", due ? `${formatDate(due)}${dueIn ? ` (${dueIn})` : ""}` : null],
    ]),
    next,
    actions: id
      ? [
          { label: "View complaint details", to: `/${role}/grievances/${id}`, variant: "primary" },
          { label: "Track my complaints", to: `/${role}/grievances`, variant: "secondary" },
          { label: "Return to dashboard", to: `/${role}/dashboard`, variant: "ghost" },
        ]
      : [{ label: "Return to dashboard", to: `/${role}/dashboard`, variant: "primary" }],
  };
}

/**
 * Profile edits are quiet, so the useful part is naming what actually changed —
 * the citizen should see the new value, not just trust that it stuck.
 */
export function profileUpdated(user, changed = {}, { role = "citizen" } = {}) {
  const entries = Object.entries(changed).filter(([, value]) => value);

  return {
    kind: "profile_updated",
    icon: "user",
    headline: "Your profile information has been updated.",
    summary: entries.length
      ? `${entries.length === 1 ? "This field is" : "These fields are"} saved on your account.`
      : "Your account details are saved.",
    reference: null,
    details: details([
      ...entries,
      ["Updated", user?.updated_at ? formatDateTime(user.updated_at) : null],
    ]),
    next: [
      {
        title: "Carry on",
        note: "The change applies everywhere in the app, including on complaints you file from here on.",
      },
    ],
    actions: [
      { label: "View your profile", to: `/${role}/profile`, variant: "secondary" },
      { label: "Return to dashboard", to: `/${role}/dashboard`, variant: "ghost" },
    ],
  };
}

/** A photo change is the one profile edit worth its own wording. */
export function profilePhotoUpdated(user, { role = "citizen" } = {}) {
  return {
    kind: "profile_photo_updated",
    icon: "image",
    headline: "Your profile photo has been updated.",
    summary: "It now appears beside your name and on any case you handle.",
    reference: null,
    details: details([["Updated", user?.updated_at ? formatDateTime(user.updated_at) : null]]),
    next: [{ title: "Carry on", note: "It may take a moment to refresh on other screens." }],
    actions: [
      { label: "View your profile", to: `/${role}/profile`, variant: "secondary" },
      { label: "Return to dashboard", to: `/${role}/dashboard`, variant: "ghost" },
    ],
  };
}

/** A password change has no reference id; the reassurance is that it is immediate. */
export function passwordChanged(user, { role = "citizen" } = {}) {
  return {
    kind: "password_changed",
    icon: "shield",
    headline: "Your password has been changed successfully.",
    summary: "Use the new password the next time you sign in.",
    reference: null,
    details: details([["Changed", user?.updated_at ? formatDateTime(user.updated_at) : "just now"]]),
    next: [
      {
        title: "Other devices will ask you to sign in again",
        note: "That is expected. If a phone or laptop still opens your account, sign it out there.",
      },
    ],
    actions: [
      { label: "Continue to your dashboard", to: `/${role}/dashboard`, variant: "primary" },
    ],
  };
}

/**
 * An upload is only half a step: the photo is on the server but the complaint
 * is not filed yet, so the card points at finishing the report rather than
 * congratulating the citizen.
 */
export function imageUploaded(attachment, actions = {}) {
  return {
    kind: "image_uploaded",
    icon: "image",
    headline: "Your supporting image has been uploaded successfully.",
    summary: "It is attached to this report and will be visible to the officer handling it.",
    reference: attachment?.filename ? { label: "File", value: attachment.filename } : null,
    details: details([
      ["What the app saw", attachment?.ai_description],
    ]),
    next: [
      {
        title: "Check it reads clearly",
        note: attachment?.ai_description
          ? "If that description is wrong, the photo may be too blurry or dark to work as evidence."
          : "Make sure the photo shows the problem clearly enough for an officer to act on it.",
      },
      {
        title: "Finish your report",
        note: "The image reaches the department only once you submit the complaint.",
      },
    ],
    actions: [
      { label: "Review your complaint", onClick: actions.onReview, variant: "secondary" },
      { label: "Submit your complaint", onClick: actions.onSubmit, variant: "primary" },
    ].filter((action) => Boolean(action.onClick)),
  };
}

/**
 * Registration and the small admin writes already explain themselves in a
 * single toast line, so they have no builder here: a guide object only earns
 * its keep when there is a reference id or a next step to render.
 */
