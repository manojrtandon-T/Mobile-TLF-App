// PAGE 4: DRIVER TRIP OTP (LOCKED + FIXED)
// URL: /drivertripotp/{recordId}
// Opened ONLY from Dashboard: session otpEntryOk=1
// After OTP submit -> redirect to Dashboard
// Identity: prefer member session; fallback to storage ONLY if still logged-in in MemberProfiles
// ==========================================

import { session, local } from "wix-storage-frontend";
import wixLocation from "wix-location";
import wixData from "wix-data";
import wixWindow from "wix-window";
import { currentMember } from "wix-members-frontend";
import wixUsers from "wix-users";

// ✅ backend/driver.jsw
import { validateLockedTrip, submitLoadingOtp } from "backend/driver.jsw";

const TXT_STATUS = "#statusText";
const OTP_INPUT = "#otpInput";
const SUBMIT_BTN = "#submitBtn";
const CLIENT_MOBILE_TEXT = "#Cmobile";

const UI = {
  loadingDate: "#loadingDate",
  loadingPlace: "#loadingPlace",
  deliveryPlace: "#deliveryPlace",
  fromShortAdd: "#fromShortAdd",
  toShortAdd: "#toShortAdd",
  goodsType: "#goodsTypeDropdown",
  vehicleType: "#vehicleTypeInput",
  weightTruck: "#weightInput",
  driverRate: "#shipmentRate",
};

const MEMBER_PROFILES = "MemberProfiles";
const MOBILEAPP_COLLECTION = "MobileApp";

const STATUS_FIELD = "status"; // Draft/Confirmed/Paid/LOCKED/COMPLETED
const MOBILE_NO_FIELD = "mobileNo";

// ✅ OTP fields (per your final backend)
// generated OTP:
const LOADING_OTP_FIELD = "loadingOtp";
// driver-entered loading OTP stored here (existing field):
const DRIVER_LOADING_OTP_ENTERED_FIELD = "otp";

const LOGIN_PAGE = "/driverlogin";
const DASHBOARD_URL = (driverId) => `/driverdashboard/${encodeURIComponent(driverId)}`;

const MEMBER_PROFILE_KEY = "memberProfileId";
const P4_PAYLOAD_KEY = "p4Payload";
const OTP_ENTRY_OK_KEY = "otpEntryOk";

let DRIVER_ID = null;
let URL_RECORD_ID = null;
let ACTIVE_RECORD_ID = null;
let SUBMIT_IN_PROGRESS = false;

$w.onReady(async () => {
  wixWindow.scrollTo(0, 0);

  // ✅ Gate: only allow if dashboard set entry flag
  if (session.getItem(OTP_ENTRY_OK_KEY) !== "1") {
    setStatus("Access denied.");
    return;
  }

  URL_RECORD_ID = parseRecordIdFromUrl();
  DRIVER_ID = await resolveDriverIdLocked();

  safeElement(SUBMIT_BTN)?.onClick(submitOtp);

  if (!DRIVER_ID) {
    setStatus("Please login again...");
    wixLocation.to(LOGIN_PAGE);
    return;
  }

  if (!URL_RECORD_ID) {
    setStatus("No active trip.");
    return;
  }

  await loadAndValidateTrip();
});

// ------------------------
// Identity (LOCKED)
// Prefer member session; fallback to storage ONLY if MemberProfiles.isLoggedIn === true
// ------------------------
async function resolveDriverIdLocked() {
  // 1) member session
  try {
    const member = await currentMember.getMember();
    if (member?._id) {
      session.setItem(MEMBER_PROFILE_KEY, member._id);
      local.setItem(MEMBER_PROFILE_KEY, member._id);
      return member._id;
    }
  } catch (_) {}

  // 2) wixUsers fallback
  try {
    if (wixUsers.currentUser?.loggedIn && wixUsers.currentUser.id) {
      return wixUsers.currentUser.id;
    }
  } catch (_) {}

  // 3) storage fallback (only if still logged-in in MemberProfiles)
  const storedId = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);
  if (!storedId) return null;

  try {
    const profile = await wixData.get(MEMBER_PROFILES, storedId);
    if (profile?.isLoggedIn === true) return storedId;
  } catch (_) {}

  return null;
}

// ------------------------
// URL parsing
// ------------------------
function parseRecordIdFromUrl() {
  try {
    const path = wixLocation.path || [];
    const lastSeg = decodeURIComponent(String(path[path.length - 1] || "").trim());
    return lastSeg || null;
  } catch (_) {
    return null;
  }
}

// ------------------------
// UI helpers
// ------------------------
function safeElement(selector) {
  try {
    return $w(selector);
  } catch (_) {
    return null;
  }
}

function setStatus(msg) {
  const el = safeElement(TXT_STATUS);
  if (!el) return;
  el.text = msg || "";
  if (msg) el.show?.();
  else el.hide?.();
}

function showOtpUI(show) {
  const otp = safeElement(OTP_INPUT);
  const submit = safeElement(SUBMIT_BTN);
  if (otp) (show ? otp.show() : otp.hide());
  if (submit) (show ? submit.show() : submit.hide());
}

function setText(selector, value) {
  const el = safeElement(selector);
  if (!el) return;
  el.text = value == null ? "" : String(value);
}

function setElementValue(selector, value) {
  const el = safeElement(selector);
  if (!el) return;

  if ("value" in el) el.value = value ?? "";
  else if ("text" in el) el.text = String(value ?? "");
}

// ------------------------
// Payload binding (display only)
// ------------------------
function getP4Payload() {
  const raw = session.getItem(P4_PAYLOAD_KEY) || local.getItem(P4_PAYLOAD_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function bindUIFromPayload(payload) {
  if (!payload) return;

  setElementValue(UI.loadingDate, payload.loadingDate || "");
  setElementValue(UI.loadingPlace, payload.loadingPlace || "");
  setElementValue(UI.deliveryPlace, payload.deliveryPlace || "");
  setElementValue(UI.fromShortAdd, payload.fromShortAdd || "");
  setElementValue(UI.toShortAdd, payload.toShortAdd || "");
  setElementValue(UI.goodsType, payload.goodsType || "");
  setElementValue(UI.vehicleType, payload.vehicleType || "");
  setElementValue(UI.weightTruck, payload.weightTruck || "");
  setElementValue(UI.driverRate, payload.driverRate ?? payload.shipmentRate ?? "");
}

// ------------------------
// Load + Validate
// ------------------------
async function loadAndValidateTrip() {
  try {
    setStatus("Loading...");
    showOtpUI(false);
    ACTIVE_RECORD_ID = null;

    // ✅ backend validation (source of truth)
    const v = await validateLockedTrip(URL_RECORD_ID, DRIVER_ID);
    if (!v?.ok) {
      setStatus("No active trip.");
      return;
    }

    const rec = await wixData.get(MOBILEAPP_COLLECTION, URL_RECORD_ID);
    if (!rec) {
      setStatus("No active trip.");
      return;
    }

    const statusUpper = String(rec?.[STATUS_FIELD] || "").trim().toUpperCase();
    if (statusUpper === "COMPLETED") {
      setStatus("No active trip.");
      return;
    }

    bindUIFromPayload(getP4Payload());
    setText(CLIENT_MOBILE_TEXT, String(rec?.[MOBILE_NO_FIELD] || "").trim());

    // ✅ Payment must happen before OTPs exist
    const loadingOtp = String(rec?.[LOADING_OTP_FIELD] || "").trim();
    if (!loadingOtp) {
      setStatus("Waiting for payment (OTPs not generated yet).");
      showOtpUI(false);
      return;
    }

    // Requested flow: once loadingOtp exists, return to dashboard
    wixLocation.to(DASHBOARD_URL(DRIVER_ID));
    return;

    // ✅ if already submitted by driver, don’t show input again
    const alreadyEntered = String(rec?.[DRIVER_LOADING_OTP_ENTERED_FIELD] || "").trim();
    if (alreadyEntered) {
      setStatus("Loading OTP already submitted ✅");
      showOtpUI(false);
      return;
    }

    ACTIVE_RECORD_ID = rec._id;
    setStatus("Enter Loading OTP.");
    showOtpUI(true);
  } catch (e) {
    console.error("[P4] loadAndValidateTrip error:", e);
    setStatus("No active trip.");
    showOtpUI(false);
  }
}

// ------------------------
// Submit Loading OTP -> Redirect Dashboard ✅
// ------------------------
async function submitOtp() {
  if (SUBMIT_IN_PROGRESS) return;
  SUBMIT_IN_PROGRESS = true;

  try {
    if (!ACTIVE_RECORD_ID) {
      setStatus("No active trip.");
      return;
    }

    const otpVal = String(safeElement(OTP_INPUT)?.value || "").replace(/\D/g, "").trim();
    if (!otpVal) {
      setStatus("Please enter OTP.");
      return;
    }
    if (otpVal.length !== 6) {
      setStatus("Please enter 6-digit OTP.");
      return;
    }

    safeElement(SUBMIT_BTN)?.disable();

    const res = await submitLoadingOtp(ACTIVE_RECORD_ID, DRIVER_ID, otpVal);
    if (!res?.ok) {
      setStatus(res?.message || "OTP verification failed.");
      safeElement(SUBMIT_BTN)?.enable();
      return;
    }

    setStatus("Loading OTP verified ✅");
    showOtpUI(false);

    // clear entry + payload then go dashboard
    try {
      session.removeItem(P4_PAYLOAD_KEY);
      local.removeItem(P4_PAYLOAD_KEY);
      session.removeItem(OTP_ENTRY_OK_KEY);
    } catch (_) {}

    wixLocation.to(DASHBOARD_URL(DRIVER_ID));
  } catch (e) {
    console.error("[P4] OTP submit error:", e);
    setStatus("Error submitting OTP. Try again.");
    safeElement(SUBMIT_BTN)?.enable();
  } finally {
    SUBMIT_IN_PROGRESS = false;
  }
}
