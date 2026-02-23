// PAGE: DELIVERY STATUS (LOCKED)
// URL: /delivery-status/{jobId}
// Rules:
// - Allow only if trip is Accepted AND driverid == currentDriverId
// - If loading OTP not submitted (field "otp") -> "Please submit OTP first."
// - If COMPLETED -> "No active trip."
// - Submit Delivery OTP -> backend completes trip
// ==========================================

import wixData from "wix-data";
import wixLocation from "wix-location";
import wixUsers from "wix-users";
import { currentMember } from "wix-members-frontend";
import { session, local } from "wix-storage-frontend";

// ✅ UPDATED: use driver.jsw
import { validateAcceptedTrip, submitDeliveryOtpAndComplete } from "backend/driver.jsw";

const MOBILEAPP = "MobileApp";

const MEMBER_PROFILE_KEY = "memberProfileId";

// ✅ New lifecycle field
const DRIVER_STATUS_FIELD = "driverStatus";
const DRIVER_ASSIGN_FIELD = "driverid";
const DRIVER_LOADING_OTP_ENTERED_FIELD = "otp";

const JOBID_FIELD = "jobId";

const STATUS_TEXT = "#statusMsg";
const DEBUG_TEXT = "#debugText";

// Delivery OTP UI elements
const DELIVERY_OTP_INPUT = "#deliveryOtpInput"; // ensure exists
const DELIVERY_SUBMIT_BTN = "#deliverySubmitBtn"; // ensure exists

const LOGIN_PAGE = "/driverlogin";
const DASHBOARD_URL = (driverId) => `/driverdashboard/${encodeURIComponent(driverId)}`;

// UX-only entry flag (set from dashboard before navigation)
const DELIVERY_ENTRY_OK_KEY = "deliveryEntryOk";

let DRIVER_ID = null;
let JOB_ID = null; // string-safe
let ACTIVE_RECORD_ID = null;

$w.onReady(async () => {
  JOB_ID = parseJobIdFromUrlAsString();
  DRIVER_ID = await resolveDriverId();

  log(`onReady jobId=${JOB_ID} driverId=${DRIVER_ID}`);

  if (!DRIVER_ID) {
    setStatus("Please login again.");
    wixLocation.to(LOGIN_PAGE);
    return;
  }

  if (!JOB_ID) {
    setStatus("Invalid job id.");
    return;
  }

  // Optional UX enforcement: only allow if came from dashboard button
  const entryOk = session.getItem(DELIVERY_ENTRY_OK_KEY);
  if (entryOk !== "1") {
    setStatus("No active trip.");
    return;
  }
  session.removeItem(DELIVERY_ENTRY_OK_KEY);

  // wire submit
  safeOnClick(DELIVERY_SUBMIT_BTN, submitDeliveryOtp);

  await loadAndValidateDeliveryStatus();
});

// ------------------------
// URL parsing (string-safe)
// ------------------------
function parseJobIdFromUrlAsString() {
  try {
    const path = wixLocation.path || [];
    const lastSeg = decodeURIComponent(String(path[path.length - 1] || "")).trim();
    return lastSeg || null;
  } catch (_) {
    return null;
  }
}

// ------------------------
// Identity (storage-first assist)
// ------------------------
async function resolveDriverId() {
  const stored = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);
  if (stored) return String(stored);

  try {
    const member = await currentMember.getMember();
    if (member?._id) {
      session.setItem(MEMBER_PROFILE_KEY, member._id);
      local.setItem(MEMBER_PROFILE_KEY, member._id);
      return member._id;
    }
  } catch (_) {}

  if (wixUsers.currentUser?.loggedIn && wixUsers.currentUser.id) {
    return wixUsers.currentUser.id;
  }

  return null;
}

// ------------------------
// Main
// ------------------------
async function loadAndValidateDeliveryStatus() {
  try {
    setStatus("Loading...");

    // Find trip record by jobId (jobId can be number or text)
    const jobNum = Number(JOB_ID);
    let res = null;

    if (Number.isFinite(jobNum)) {
      res = await wixData.query(MOBILEAPP).eq(JOBID_FIELD, jobNum).limit(50).find({ suppressAuth: true });
    }
    if (!res?.items?.length) {
      res = await wixData.query(MOBILEAPP).eq(JOBID_FIELD, JOB_ID).limit(50).find({ suppressAuth: true });
    }

    const items = res?.items || [];
    if (items.length === 0) {
      setStatus("No active trip.");
      return;
    }

    // Match record assigned to this driver
    const match = items.find(
      (it) => String(it?.[DRIVER_ASSIGN_FIELD] || "").trim() === String(DRIVER_ID)
    );

    if (!match?._id) {
      setStatus("No active trip.");
      return;
    }

    ACTIVE_RECORD_ID = match._id;

    const status = String(match?.[DRIVER_STATUS_FIELD] || "").trim();

    if (status === "Completed") {
      setStatus("No active trip.");
      return;
    }

    const existingDeliveryOtp = String(match?.deliveryOtp || "").trim();
    if (existingDeliveryOtp) {
      setStatus("Delivery already submitted ✅");
      wixLocation.to(DASHBOARD_URL(DRIVER_ID));
      return;
    }

    // Must be Accepted and assigned to me (backend source of truth)
    const v = await validateAcceptedTrip(ACTIVE_RECORD_ID, DRIVER_ID);
    if (!v?.ok) {
      setStatus("No active trip.");
      return;
    }

    // Must have loading OTP submitted first (driver-entered loading OTP stored in "otp")
    const enteredLoading = String(match?.[DRIVER_LOADING_OTP_ENTERED_FIELD] || "").trim();
    if (!enteredLoading) {
      setStatus("Please submit OTP first.");
      return;
    }

    setStatus("Enter delivery OTP.");
    log(`Delivery status allowed for recordId=${ACTIVE_RECORD_ID}`);
  } catch (e) {
    log(`loadAndValidateDeliveryStatus error: ${e?.message || e}`);
    setStatus("Error loading delivery status.");
  }
}

// ------------------------
// Submit Delivery OTP
// ------------------------
async function submitDeliveryOtp() {
  try {
    if (!ACTIVE_RECORD_ID) {
      setStatus("No active trip.");
      return;
    }

    const otp = String($w(DELIVERY_OTP_INPUT)?.value || "").replace(/\D/g, "").trim();
    if (!otp) {
      setStatus("Please enter delivery OTP.");
      return;
    }
    if (otp.length !== 6) {
      setStatus("Please enter 6-digit delivery OTP.");
      return;
    }

    $w(DELIVERY_SUBMIT_BTN)?.disable?.();
    setStatus("Saving...");

    const res = await submitDeliveryOtpAndComplete(ACTIVE_RECORD_ID, DRIVER_ID, otp);

    if (!res?.ok) {
      setStatus(res?.message || "Failed to complete delivery.");
      $w(DELIVERY_SUBMIT_BTN)?.enable?.();
      return;
    }

    setStatus("Delivery completed ✅");
    $w(DELIVERY_OTP_INPUT)?.disable?.();
    wixLocation.to(DASHBOARD_URL(DRIVER_ID));
  } catch (e) {
    console.error("[P5] submitDeliveryOtp error:", e);
    setStatus("Error saving delivery OTP.");
    $w(DELIVERY_SUBMIT_BTN)?.enable?.();
  }
}

// ------------------------
// UI helpers
// ------------------------
function setStatus(msg) {
  try {
    const el = $w(STATUS_TEXT);
    if (!el) return;
    el.text = msg || "";
    if (msg) el.expand?.();
    else el.collapse?.();
  } catch (_) {}
}

function log(msg) {
  console.log("[P5 DELIVERY STATUS]", msg);
  try {
    const el = $w(DEBUG_TEXT);
    if (el) {
      el.text = String(msg);
      el.show?.();
    }
  } catch (_) {}
}

function safeOnClick(selector, handler) {
  try {
    const el = $w(selector);
    if (el?.onClick) el.onClick(handler);
  } catch (_) {}
}
