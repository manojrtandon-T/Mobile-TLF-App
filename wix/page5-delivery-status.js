// ==========================================
// PAGE 5: DELIVERY STATUS (Dynamic)
// URL: /delivery-status/{jobId}
// ==========================================

import wixData from "wix-data";
import wixLocation from "wix-location";
import wixUsers from "wix-users";
import { currentMember } from "wix-members-frontend";
import { session, local } from "wix-storage-frontend";

const MOBILEAPP = "MobileApp";
const MEMBER_PROFILE_KEY = "memberProfileId";
const DRIVER_STATUS_FIELD = "driverStatus";
const OTP_FIELD = "otp";
const JOBID_FIELD = "jobId";
const MEMBER_PROFILE_FIELD = "memberProfileId";

const STATUS_TEXT = "#statusText";
const DEBUG_TEXT = "#debugText";
const ALL_TRIPS_PAGE = "/driveralltrips";
const PAGE4_URL = (recordId) => `/drivertripotp/${encodeURIComponent(recordId)}`;

let DRIVER_ID = null;
let JOB_ID = null;

$w.onReady(async () => {
  JOB_ID = parseJobIdFromUrl();
  DRIVER_ID = await resolveDriverId();

  log(`onReady jobId=${JOB_ID} driverId=${DRIVER_ID}`);

  if (!DRIVER_ID) {
    setStatus("Please login again.");
    wixLocation.to("/driverlogin");
    return;
  }

  if (!JOB_ID) {
    setStatus("Invalid job id.");
    return;
  }

  await validateDeliveryStatusAccess();
});

function parseJobIdFromUrl() {
  try {
    const path = wixLocation.path || [];
    const seg = Number(path[path.length - 1]);
    return Number.isFinite(seg) && seg > 0 ? seg : null;
  } catch (_) {
    return null;
  }
}

async function resolveDriverId() {
  const fromStorage = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);
  if (fromStorage) {
    session.setItem(MEMBER_PROFILE_KEY, fromStorage);
    local.setItem(MEMBER_PROFILE_KEY, fromStorage);
    return fromStorage;
  }

  try {
    const member = await currentMember.getMember();
    if (member?._id) {
      session.setItem(MEMBER_PROFILE_KEY, member._id);
      local.setItem(MEMBER_PROFILE_KEY, member._id);
      return member._id;
    }
  } catch (_) {}

  if (wixUsers.currentUser?.loggedIn && wixUsers.currentUser.id) {
    session.setItem(MEMBER_PROFILE_KEY, wixUsers.currentUser.id);
    local.setItem(MEMBER_PROFILE_KEY, wixUsers.currentUser.id);
    return wixUsers.currentUser.id;
  }

  return null;
}

function getIdFromRefOrString(refOrString) {
  if (!refOrString) return null;
  if (typeof refOrString === "string") return refOrString;
  if (typeof refOrString === "object" && refOrString._id) return refOrString._id;
  return null;
}

async function validateDeliveryStatusAccess() {
  try {
    const res = await wixData
      .query(MOBILEAPP)
      .eq(JOBID_FIELD, JOB_ID)
      .eq(DRIVER_STATUS_FIELD, "Accepted")
      .limit(10)
      .find();

    const match = (res?.items || []).find((item) => {
      const acceptedBy = getIdFromRefOrString(item?.[MEMBER_PROFILE_FIELD]);
      return acceptedBy && String(acceptedBy) === String(DRIVER_ID);
    });

    if (!match?._id) {
      setStatus("No active trip found for this delivery status.");
      return;
    }

    const otpVal = String(match?.[OTP_FIELD] || "").trim();
    if (!otpVal) {
      setStatus("Please submit OTP first.");
      setTimeout(() => wixLocation.to(PAGE4_URL(match._id)), 300);
      return;
    }

    setStatus("Delivery status page ready.");
    log(`Delivery status allowed for recordId=${match._id}`);
  } catch (e) {
    log(`validateDeliveryStatusAccess error: ${e?.message || e}`);
    setStatus("Error loading delivery status.");
  }
}

function setStatus(msg) {
  try {
    const el = $w(STATUS_TEXT);
    if (!el) return;
    el.text = msg || "";
    if (msg) el.show?.();
    else el.hide?.();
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
