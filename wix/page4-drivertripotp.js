// ==========================================
// PAGE 4: DRIVER TRIP OTP
// URL: /drivertripotp/{recordId}
// ==========================================

import { session, local } from "wix-storage-frontend";
import wixLocation from "wix-location";
import wixData from "wix-data";
import wixWindow from "wix-window";
import { currentMember } from "wix-members-frontend";
import wixUsers from "wix-users";
import { validateAcceptedTrip, submitTripOtp } from "backend/drivertrips";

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
  shipmentRate: "#shipmentRate"
};


const MOBILEAPP_COLLECTION = "MobileApp";
const DRIVER_STATUS_FIELD = "driverStatus";
const DRIVERID_FIELD = "driverid";
const CLIENT_OWNER_FIELD = "memberProfileId";
const JOB_ID_FIELD = "jobId";
const MOBILE_NO_FIELD = "mobileNo";

const LOGIN_PAGE = "/driverlogin";
const ALL_TRIPS_PAGE = "/driveralltrips";
const MEMBER_PROFILE_KEY = "memberProfileId";
const P4_PAYLOAD_KEY = "p4Payload";
const OTP_DONE_RECORD_KEY = "otpDoneRecordId";

let DRIVER_ID = null;
let URL_RECORD_ID = null;
let ACTIVE_RECORD_ID = null;

$w.onReady(async () => {
  wixWindow.scrollTo(0, 0);

  URL_RECORD_ID = parseRecordIdFromUrl();
  DRIVER_ID = await resolveDriverId();

  console.log("[P4] memberProfileId(resolved)=", DRIVER_ID);
  console.log("[P4] url recordId=", URL_RECORD_ID);

  safeElement(SUBMIT_BTN)?.onClick(submitOtp);

  if (!DRIVER_ID) {
    setStatus("Please login again...");
    wixLocation.to(LOGIN_PAGE);
    return;
  }

  if (!URL_RECORD_ID) {
    setStatus("Trip recordId missing in URL.");
    wixLocation.to(ALL_TRIPS_PAGE);
    return;
  }

  await loadTripAndBindUI();
});

function setText(selector, value) {
  const el = safeElement(selector);
  if (!el) return;
  el.text = value == null ? "" : String(value);
}

async function populateClientMobileForAcceptedTrip(recordId, payload) {
  if (!recordId) return;

  try {
    const rec = await wixData.get(MOBILEAPP_COLLECTION, recordId);
    if (!rec) return;

    const status = String(rec?.[DRIVER_STATUS_FIELD] || "").trim();
    const assignedDriver = String(rec?.[DRIVERID_FIELD] || "").trim();
    const clientId = String(rec?.[CLIENT_OWNER_FIELD] || "").trim();
    const jobId = Number(rec?.[JOB_ID_FIELD]);
    const mobileNo = String(rec?.[MOBILE_NO_FIELD] || "").trim();

    const payloadJobId = Number(payload?.jobId);
    const payloadClientId = String(payload?.memberProfileId || payload?.clientId || "").trim();

    const sameDriver = assignedDriver && String(assignedDriver) === String(DRIVER_ID);
    const sameJob = Number.isFinite(payloadJobId) ? payloadJobId === jobId : true;
    const sameClient = payloadClientId ? payloadClientId === clientId : true;

    if (status !== "Accepted" || !sameDriver || !sameJob || !sameClient || !mobileNo) return;

    setText(CLIENT_MOBILE_TEXT, mobileNo);
    console.log("[P4] #Cmobile populated from MobileApp.mobileNo ✅");
  } catch (e) {
    console.log("[P4] populateClientMobileForAcceptedTrip failed:", e?.message || e);
  }
}

function safeElement(selector) {
  try {
    return $w(selector);
  } catch (_) {
    return null;
  }
}

function parseRecordIdFromUrl() {
  try {
    const path = wixLocation.path || [];
    const lastSeg = decodeURIComponent(String(path[path.length - 1] || "").trim());
    return lastSeg || null;
  } catch (_) {
    return null;
  }
}

async function resolveDriverId() {
  const s = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);
  if (s) {
    session.setItem(MEMBER_PROFILE_KEY, s);
    local.setItem(MEMBER_PROFILE_KEY, s);
    return s;
  }

  try {
    const member = await currentMember.getMember();
    if (member?._id) {
      session.setItem(MEMBER_PROFILE_KEY, member._id);
      local.setItem(MEMBER_PROFILE_KEY, member._id);
      return member._id;
    }
  } catch (e) {
    console.log("[P4] currentMember.getMember failed:", e?.message || e);
  }

  if (wixUsers.currentUser?.loggedIn && wixUsers.currentUser.id) {
    session.setItem(MEMBER_PROFILE_KEY, wixUsers.currentUser.id);
    local.setItem(MEMBER_PROFILE_KEY, wixUsers.currentUser.id);
    return wixUsers.currentUser.id;
  }

  return null;
}

function getP4Payload() {
  const raw = session.getItem(P4_PAYLOAD_KEY) || local.getItem(P4_PAYLOAD_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function setElementValue(selector, value) {
  const el = safeElement(selector);
  if (!el) return;

  // Some Wix elements are input-like (.value), others are text (.text).
  if ("value" in el) {
    el.value = value ?? "";
    return;
  }

  if ("text" in el) {
    el.text = String(value ?? "");
  }
}

function bindRequiredUIFromPayload(payload) {
  if (!payload) return;

  setElementValue(UI.loadingDate, payload.loadingDate || "");
  setElementValue(UI.loadingPlace, payload.loadingPlace || "");
  setElementValue(UI.deliveryPlace, payload.deliveryPlace || "");
  setElementValue(UI.fromShortAdd, payload.fromShortAdd || "");
  setElementValue(UI.toShortAdd, payload.toShortAdd || "");
  setElementValue(UI.goodsType, payload.goodsType || "");
  setElementValue(UI.vehicleType, payload.vehicleType || "");
  setElementValue(UI.weightTruck, payload.weightTruck || "");
  setElementValue(UI.shipmentRate, payload.shipmentRate ?? "");

  console.log("[P4] UI bound from payload ✅");
}

async function loadTripAndBindUI() {
  try {
    setStatus("Loading trip...");
    ACTIVE_RECORD_ID = null;

    const payload = getP4Payload();
    console.log("[P4] payload=", payload);
    bindRequiredUIFromPayload(payload);
    setText(CLIENT_MOBILE_TEXT, "");

    let v = await validateAcceptedTrip(URL_RECORD_ID, DRIVER_ID);
    console.log("[P4] validateAcceptedTrip(primary)=", v);

    if (!v?.ok && payload?.recordId) {
      v = await validateAcceptedTrip(payload.recordId, DRIVER_ID);
      console.log("[P4] validateAcceptedTrip(payload.recordId)=", v);
    }

    if (!v?.ok) {
      setStatus(v?.message || "Trip validation failed.");
      showOtpUI(false);
      return;
    }

    ACTIVE_RECORD_ID = v.recordId;
    await populateClientMobileForAcceptedTrip(ACTIVE_RECORD_ID, payload);

    const existingOtp = String(v.otp || "").trim();
    if (existingOtp) {
      setStatus("OTP already submitted ✅");
      showOtpUI(false);
      return;
    }

    setStatus("Enter OTP.");
    showOtpUI(true);
  } catch (e) {
    console.error("[P4] loadTripAndBindUI error:", e);
    setStatus("Error loading trip. Please refresh.");
    showOtpUI(false);
  }
}

async function submitOtp() {
  try {
    setStatus("");

    if (!ACTIVE_RECORD_ID) {
      setStatus("Trip not ready. Please refresh.");
      return;
    }

    const otpVal = String(safeElement(OTP_INPUT)?.value || "").trim();
    if (!otpVal) {
      setStatus("Please enter OTP.");
      return;
    }

    safeElement(SUBMIT_BTN)?.disable();

    const res = await submitTripOtp(ACTIVE_RECORD_ID, DRIVER_ID, otpVal);
    console.log("[P4] submitTripOtp=", res);

    if (!res?.ok) {
      setStatus(res?.message || "OTP save failed.");
      safeElement(SUBMIT_BTN)?.enable();
      return;
    }

    try {
      session.setItem(OTP_DONE_RECORD_KEY, ACTIVE_RECORD_ID);
      local.setItem(OTP_DONE_RECORD_KEY, ACTIVE_RECORD_ID);
      session.removeItem(P4_PAYLOAD_KEY);
      local.removeItem(P4_PAYLOAD_KEY);
    } catch (_) {}

    setStatus("OTP submitted ✅ Redirecting...");
    wixLocation.to(ALL_TRIPS_PAGE);
  } catch (e) {
    console.error("[P4] OTP submit error:", e);
    setStatus("Error submitting OTP. Try again.");
    safeElement(SUBMIT_BTN)?.enable();
  }
}

function showOtpUI(show) {
  const otp = safeElement(OTP_INPUT);
  const submit = safeElement(SUBMIT_BTN);

  if (otp) show ? otp.show() : otp.hide();
  if (submit) show ? submit.show() : submit.hide();
}

function setStatus(msg) {
  const el = safeElement(TXT_STATUS);
  if (!el) return;

  el.text = msg || "";
  if (msg) el.show?.();
  else el.hide?.();
}
