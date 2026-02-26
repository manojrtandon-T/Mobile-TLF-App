import wixData from "wix-data";
import { local, session } from "wix-storage-frontend";
import wixLocation from "wix-location";
import wixWindow from "wix-window";

import { logoutDriver, deleteAccountAndLogout } from "backend/driver.jsw";

const MEMBER_PROFILES = "MemberProfiles";
const TRIPS = "MobileApp";
const NOTIFS = "DriverNotifications";

const MEMBER_PROFILE_KEY = "memberProfileId";
const P4_PAYLOAD_KEY = "p4Payload";

const OTP_ENTRY_OK_KEY = "otpEntryOk";
const DELIVERY_ENTRY_OK_KEY = "deliveryEntryOk";

const MSB_ID = "#multiStateBox1";
const STATE_HOME = "state1";
const STATE_NOTIFICATION = "state2";
const STATE_ACCOUNT = "state3";

const ALL_TRIPS_PAGE = "/driveralltrips";
const OTP_LOGIN_PAGE = "/driverotp";
const LOGIN_PAGE = "/driverlogin";
const DRIVER_LOGIN_PAGE = "/driver-login";
const VEHICLE_PAGE = "/drivervehicletype";

// ✅ NOW: Delivery status uses recordId (not jobId)
const DELIVERY_STATUS_URL = (recordId) => `/delivery-status/${encodeURIComponent(recordId)}`;

const DRIVER_PROFILE_URL = (memberProfileId) => `/driverprofileupdate/${encodeURIComponent(memberProfileId)}`;
const TRIP_OTP_DYNAMIC_URL = (recordId) => `/drivertripotp/${encodeURIComponent(recordId)}`;

// ====== Booking/Trip fields ======
const DRIVER_ASSIGN_FIELD = "driverid";
const ACCEPTED_TIME_FIELD = "acceptedTime";
const JOBID_FIELD = "jobId";

// OTP fields
const LOADING_OTP_FIELD = "loadingOtp";
const DELIVERY_OTP_FIELD = "deliveryOtp";
const DELIVERY_OTP_ENTERED_FIELD = "deliveryOtpEntered";

// Notifications schema
const NOTIF_DRIVER_FIELD = "driverId";
const CREATED_AT_FIELD = "_createdAt";
const IS_READ_FIELD = "isRead";

const LOADING_DATE_FIELD = "loadingDate";
const FROM_FIELD = "fromShortAdd";
const TO_FIELD = "toShortAdd";
const VEHICLE_TYPE_FIELD = "vehicleType";

const REPEATER_ID = "#notifyrepeater";
const CARD_BOX = "#notifyCard";
const TXT_TITLE = "#txtTitle";
const TXT_LOADING_DATE = "#txtLoadingDate";
const TXT_FROM = "#txtFrom";
const TXT_TO = "#txtTo";
const TXT_TIME = "#txtTime";
const TXT_VEHICLE = "#txtVehicleType";
const UNREAD_BTN = "#btnUnread";

const NOTIF_DOT = "#notifDot";
const NOTIF_COUNT = "#notifCount";

const NOTIF_POLL_MS = 12000;
let notifTimer = null;

function log(...args) {
  console.log("[DASH]", ...args);
}

$w.onReady(async () => {
  wixWindow.scrollTo(0, 0);

  bindLogoutButton();
  bindDeleteButton();
  bindTabButtons();

  const memberProfileId = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);
  if (!memberProfileId) {
    wixLocation.to(LOGIN_PAGE);
    return;
  }

  session.setItem(MEMBER_PROFILE_KEY, memberProfileId);
  local.setItem(MEMBER_PROFILE_KEY, memberProfileId);

  try {
    const profile = await wixData.get(MEMBER_PROFILES, memberProfileId);

    if (!profile) {
      log("profile not found:", memberProfileId);
      session.clear();
      local.removeItem(MEMBER_PROFILE_KEY);
      wixLocation.to(LOGIN_PAGE);
      return;
    }

    if (profile.isLoggedIn !== true) {
      wixLocation.to(OTP_LOGIN_PAGE);
      return;
    }

    if (!profile.vehicleSize) {
      wixLocation.to(VEHICLE_PAGE);
      return;
    }

    wireDashboardButtons(memberProfileId);
    wireNotifications(memberProfileId);

    await refreshNotifications(memberProfileId);

    if (!notifTimer) {
      notifTimer = setInterval(() => refreshNotifications(memberProfileId), NOTIF_POLL_MS);
    }

    log("Dashboard allowed:", memberProfileId);
  } catch (e) {
    log("Dashboard error:", e);
    session.clear();
    local.removeItem(MEMBER_PROFILE_KEY);
    wixLocation.to(LOGIN_PAGE);
  }
});

/* =========================
   BIND CLICK + TAP
   ========================= */
function bindTapAndClick(selector, handler) {
  const el = safeElement(selector);
  if (!el) {
    log("❌ Element not found:", selector);
    return;
  }

  try { el.onClick(() => handler("click")); } catch (_) {}
  try { el.onTap(() => handler("tap")); } catch (_) {}

  log("✅ Bound handlers for", selector);
}

/* =========================
   AUTH BUTTONS
   ========================= */
function bindLogoutButton() {
  bindTapAndClick("#Logoutbtn", async () => {
    const memberProfileId = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);
    try {
      if (memberProfileId) await logoutDriver(memberProfileId);
    } finally {
      stopNotifPolling();
      session.clear();
      local.removeItem(MEMBER_PROFILE_KEY);
      wixLocation.to(DRIVER_LOGIN_PAGE);
    }
  });
}

function bindDeleteButton() {
  bindTapAndClick("#deleteBtn", async () => {
    const memberProfileId = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);

    const res = await wixWindow.openLightbox("DeleteConfirm", {
      message: "Are you sure, you want to delete your Account?",
    });
    if (res?.confirmed !== true) return;

    await deleteAccountAndLogout(memberProfileId);

    stopNotifPolling();
    session.clear();
    local.removeItem(MEMBER_PROFILE_KEY);
    wixLocation.to(DRIVER_LOGIN_PAGE);
  });
}

function stopNotifPolling() {
  if (notifTimer) {
    clearInterval(notifTimer);
    notifTimer = null;
  }
}

/* =========================
   STATES
   ========================= */
function bindTabButtons() {
  safeChangeState(STATE_HOME);

  bindTapAndClick("#homebtn", () => safeChangeState(STATE_HOME));
  bindTapAndClick("#notificationbtn", () => safeChangeState(STATE_NOTIFICATION));
  bindTapAndClick("#accountbtn", () => safeChangeState(STATE_ACCOUNT));
}

/* =========================
   DASHBOARD BUTTONS
   ========================= */
function wireDashboardButtons(memberProfileId) {
  hideError("#txtError");

  enableElement("#alltripsbtn");
  enableElement("#activeTripBtn");
  enableElement("#btnDeliveryStatus");
  enableElement("#btnProfile");

  // 1) All trips
  bindTapAndClick("#alltripsbtn", () => wixLocation.to(ALL_TRIPS_PAGE));

  // 2) Active Trip -> drivertripotp/{recordId}
  bindTapAndClick("#activeTripBtn", async (type) => {
    log("✅ activeTripBtn FIRED via", type);

    try {
      hideError("#txtError");

      const trip = await getLockedTripLoadingPhaseLast4h(memberProfileId);
      log("activeTrip query result:", trip?._id || null);

      if (!trip?._id) {
        showError("#txtError", "No Active Trip found");
        return;
      }

      storeP4Payload(trip, memberProfileId);
      session.setItem(OTP_ENTRY_OK_KEY, "1");

      const url = TRIP_OTP_DYNAMIC_URL(trip._id);
      log("Navigating to:", url);
      wixLocation.to(url);
    } catch (e) {
      log("[Dashboard] activeTripBtn error:", e);
      showError("#txtError", "Error finding active trip.");
    }
  });

  // 3) Delivery Status -> delivery-status/{recordId}
  bindTapAndClick("#btnDeliveryStatus", async (type) => {
    log("✅ btnDeliveryStatus FIRED via", type);

    try {
      hideError("#txtError");

      const trip = await getLockedTripDeliveryPhaseLast4h(memberProfileId);
      log("delivery query result:", trip?._id || null);

      if (!trip?._id) {
        showError("#txtError", "No delivery pending trip found.");
        return;
      }

      // ✅ recordId is the correct routing key now
      const recordId = String(trip._id || "").trim();
      if (!recordId) {
        showError("#txtError", "Trip found but recordId missing.");
        return;
      }

      storeP4Payload(trip, memberProfileId);
      session.setItem(DELIVERY_ENTRY_OK_KEY, "1");

      const url = DELIVERY_STATUS_URL(recordId);
      log("Navigating to:", url);
      wixLocation.to(url);
    } catch (e) {
      log("[Dashboard] btnDeliveryStatus error:", e);
      showError("#txtError", "Error finding delivery trip.");
    }
  });

  // 4) Profile
  bindTapAndClick("#btnProfile", () => wixLocation.to(DRIVER_PROFILE_URL(memberProfileId)));
}

/* =========================
   TRIP QUERIES (ISO STRING FILTER)
========================== */
async function getLockedTripLoadingPhaseLast4h(memberProfileId) {
  try {
    const sinceIso = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();
    log("LOADING-PHASE query sinceIso:", sinceIso, "driver:", memberProfileId);

    const res = await wixData
      .query(TRIPS)
      .eq(DRIVER_ASSIGN_FIELD, memberProfileId)
      .ge(ACCEPTED_TIME_FIELD, sinceIso)
      .descending(ACCEPTED_TIME_FIELD)
      .limit(50)
      .find({ suppressAuth: true });

    const items = res?.items || [];
    log("LOADING-PHASE items found:", items.length);

    return (
      items.find((x) => {
        const l = String(x?.[LOADING_OTP_FIELD] || "").trim();
        const d = String(x?.[DELIVERY_OTP_FIELD] || "").trim();
        return l !== "" && d !== "";
      }) || null
    );
  } catch (e) {
    log("getLockedTripLoadingPhaseLast4h error:", e);
    return null;
  }
}

async function getLockedTripDeliveryPhaseLast4h(memberProfileId) {
  try {
    const sinceIso = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();
    log("DELIVERY-PHASE query sinceIso:", sinceIso, "driver:", memberProfileId);

    const res = await wixData
      .query(TRIPS)
      .eq(DRIVER_ASSIGN_FIELD, memberProfileId)
      .ge(ACCEPTED_TIME_FIELD, sinceIso)
      .descending(ACCEPTED_TIME_FIELD)
      .limit(50)
      .find({ suppressAuth: true });

    const items = res?.items || [];
    log("DELIVERY-PHASE items found:", items.length);

    return (
      items.find((x) => {
        const deliveryOtp = String(x?.[DELIVERY_OTP_FIELD] || "").trim();
        const deliveryEntered = String(x?.[DELIVERY_OTP_ENTERED_FIELD] || "").trim();
        return deliveryOtp !== "" && deliveryEntered === "";
      }) || null
    );
  } catch (e) {
    log("getLockedTripDeliveryPhaseLast4h error:", e);
    return null;
  }
}

/* =========================
   NOTIFICATIONS (unchanged)
========================== */
function wireNotifications(driverId) {
  if (!safeElement(REPEATER_ID)) return;

  $w(REPEATER_ID).onItemReady(($item, itemData) => {
    safeSetText($item, TXT_TITLE, "New Trip Request");
    safeSetText($item, TXT_LOADING_DATE, itemData?.[LOADING_DATE_FIELD] ? formatDateOnly(itemData[LOADING_DATE_FIELD]) : "");
    safeSetText($item, TXT_FROM, String(itemData?.[FROM_FIELD] || ""));
    safeSetText($item, TXT_TO, String(itemData?.[TO_FIELD] || ""));
    safeSetText($item, TXT_VEHICLE, String(itemData?.[VEHICLE_TYPE_FIELD] || ""));
    safeSetText($item, TXT_TIME, itemData?.[CREATED_AT_FIELD] ? formatTimeOnly(itemData[CREATED_AT_FIELD]) : "");

    const isReadNow = Boolean(itemData?.[IS_READ_FIELD]);
    const unreadBtn = safeItem($item, UNREAD_BTN);
    if (unreadBtn) (isReadNow ? unreadBtn.hide?.() : unreadBtn.show?.());

    const card = safeItem($item, CARD_BOX);
    if (!card || typeof card.onClick !== "function") return;

    card.onClick(async () => {
      try {
        const currentlyRead = Boolean(itemData?.[IS_READ_FIELD]);
        if (!currentlyRead && itemData?._id) {
          await wixData.update(NOTIFS, { _id: itemData._id, [IS_READ_FIELD]: true }, { suppressAuth: true });
          safeItem($item, UNREAD_BTN)?.hide?.();
          await updateUnreadNotificationUI(driverId);
        }
      } catch (e) {
        log("[Notifications] mark read error:", e);
      }

      wixLocation.to(ALL_TRIPS_PAGE);
    });
  });
}

async function refreshNotifications(driverId) {
  try {
    const items = await loadDriverNotifications(driverId);
    $w(REPEATER_ID).data = items || [];
    await updateUnreadNotificationUI(driverId);
  } catch (e) {
    log("[Notifications] refresh error:", e);
  }
}

async function loadDriverNotifications(driverId) {
  try {
    const res = await wixData
      .query(NOTIFS)
      .eq(NOTIF_DRIVER_FIELD, driverId)
      .descending(CREATED_AT_FIELD)
      .limit(50)
      .find({ suppressAuth: true });

    return res.items || [];
  } catch (e) {
    log("[Notifications] load error:", e);
    return [];
  }
}

async function updateUnreadNotificationUI(driverId) {
  try {
    const unreadCount = await wixData
      .query(NOTIFS)
      .eq(NOTIF_DRIVER_FIELD, driverId)
      .ne(IS_READ_FIELD, true)
      .count({ suppressAuth: true });

    const dot = safeElement(NOTIF_DOT);
    const countEl = safeElement(NOTIF_COUNT);

    if (unreadCount > 0) {
      dot?.show?.();
      if (countEl) {
        countEl.text = `(${unreadCount})`;
        countEl.show?.();
      }
    } else {
      dot?.hide?.();
      countEl?.hide?.();
    }
  } catch (e) {
    log("[Dashboard] unread count error:", e);
  }
}

/* =========================
   PAYLOAD STORE (unchanged)
========================== */
function storeP4Payload(item, memberProfileId) {
  if (!item) return;

  try {
    const payload = {
      recordId: item?._id || null,
      jobId: item?.[JOBID_FIELD] || null,
      driverId: memberProfileId,
      loadingDate: item?.loadingDate || null,
      loadingPlace: item?.loadingPlace || "",
      deliveryPlace: item?.deliveryPlace || "",
      fromShortAdd: item?.fromShortAdd || "",
      toShortAdd: item?.toShortAdd || "",
      goodsType: item?.goodsType || null,
      vehicleType: item?.vehicleType || "",
      weightTruck: item?.weightTruck || "",
      shipmentRate: Number(item?.Shipmentrate || item?.shipmentRate) || 0,
    };

    const raw = JSON.stringify(payload);
    session.setItem(P4_PAYLOAD_KEY, raw);
    local.setItem(P4_PAYLOAD_KEY, raw);
  } catch (e) {
    log("storeP4Payload failed:", e);
  }
}

/* =========================
   SAFE UTILITIES (unchanged)
========================== */
function enableElement(selector) {
  const el = safeElement(selector);
  if (!el) return;
  try { el.enable?.(); } catch (_) {}
}

function safeChangeState(stateId) {
  try {
    const msb = $w(MSB_ID);
    if (!msb) return;
    msb.changeState(stateId);
    highlightActiveTab(stateId);
  } catch (e) {
    console.error("[Dashboard] changeState error:", e);
  }
}

function highlightActiveTab(activeState) {
  try {
    if ($w("#homebtn")) $w("#homebtn").label = activeState === STATE_HOME ? "Home ✓" : "Home";
    if ($w("#notificationbtn")) $w("#notificationbtn").label = activeState === STATE_NOTIFICATION ? "Notifications ✓" : "Notifications";
    if ($w("#accountbtn")) $w("#accountbtn").label = activeState === STATE_ACCOUNT ? "Account ✓" : "Account";
  } catch (_) {}
}

function safeElement(selector) {
  try { return $w(selector); } catch (_) { return null; }
}

function safeItem($item, selector) {
  try { return $item(selector); } catch (_) { return null; }
}

function safeSetText($item, selector, val) {
  const el = safeItem($item, selector);
  if (!el) return;
  el.text = val || "";
}

function showError(selector, message) {
  const el = safeElement(selector);
  if (!el) return;
  el.text = message;
  el.show?.();
}

function hideError(selector) {
  const el = safeElement(selector);
  if (!el) return;
  el.hide?.();
}

function formatDateOnly(d) {
  const dt = new Date(d);
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const yy = String(dt.getFullYear()).slice(-2);
  return `${dd}/${mm}/${yy}`;
}

function formatTimeOnly(d) {
  const dt = new Date(d);
  const hh = String(dt.getHours()).padStart(2, "0");
  const min = String(dt.getMinutes()).padStart(2, "0");
  return `${hh}:${min}`;
}
