// ==========================================
// PAGE 1: DRIVER DASHBOARD  (Combined + Clean)
// - Removes duplicate logic
// - Active Trips / Insert OTP -> /driveractivetrip/{JobID}
//   (driver accepted trip within last 24h, otp pending)
// ==========================================

import wixData from "wix-data";
import { local, session } from "wix-storage-frontend";
import wixLocation from "wix-location";
import wixWindow from "wix-window";
import { logoutDriver, deleteAccountAndLogout } from "backend/drivertrips";

/* =========================
   COLLECTIONS / CONSTANTS
   ========================= */
const MEMBER_PROFILES = "MemberProfiles";
const MOBILEAPP = "MobileApp";

const MEMBER_PROFILE_KEY = "memberProfileId";
const P4_PAYLOAD_KEY = "p4Payload";

const LAST_CREATED_BOOKING_ID_KEY = "lastCargoBookingId";
const LAST_JOB_ID_KEY = "lastJobId";

const MSB_ID = "#multiStateBox1";
const STATE_HOME = "state1";
const STATE_NOTIFICATION = "state2";
const STATE_ACCOUNT = "state3";

const ALL_TRIPS_PAGE = "/driveralltrips";
const OTP_PAGE = "/driverotp";
const LOGIN_PAGE = "/driverlogin";
const DRIVER_LOGIN_PAGE = "/driver-login";
const VEHICLE_PAGE = "/drivervehicletype";

// URLs
const DELIVERY_STATUS_URL = (jobId) => `/delivery-status/${encodeURIComponent(jobId)}`;
const DRIVER_PROFILE_URL = (memberProfileId) => `/driverprofileupdate/${encodeURIComponent(memberProfileId)}`;
const ACTIVE_TRIP_DYNAMIC_URL = (jobId) => `/driveractivetrip/${encodeURIComponent(jobId)}`;

// MobileApp fields
const DRIVER_STATUS_FIELD = "driverStatus";
const DRIVERID_FIELD = "driverid";
const ACCEPTED_TIME_FIELD = "acceptedTime";
const JOBID_FIELD = "jobId";
const OTP_FIELD = "otp";
const DELIVERY_OTP_FIELD = "deliveryOtp";
const CREATED_AT_FIELD = "_createdDate";
const IS_READ_FIELD = "isRead";

// Notifications repeater fields/elements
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

$w.onReady(async () => {
  wixWindow.scrollTo(0, 0);

  bindLogoutButton();
  bindDeleteButton();
  bindTabButtons();
  bindAllTripsButton();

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
      console.log("Dashboard error: profile not found for id:", memberProfileId);
      session.clear();
      local.removeItem(MEMBER_PROFILE_KEY);
      wixLocation.to(LOGIN_PAGE);
      return;
    }

    if (profile.isLoggedIn !== true) {
      wixLocation.to(OTP_PAGE);
      return;
    }

    if (!profile.vehicleSize) {
      wixLocation.to(VEHICLE_PAGE);
      return;
    }

    wireDashboardButtons(memberProfileId);
    await wireNotifications(memberProfileId);
    await updateUnreadNotificationUI(memberProfileId);

    console.log("Dashboard allowed:", memberProfileId);
  } catch (e) {
    console.log("Dashboard error:", e);
    session.clear();
    local.removeItem(MEMBER_PROFILE_KEY);
    wixLocation.to(LOGIN_PAGE);
  }
});

function bindLogoutButton() {
  safeOnClick("#Logoutbtn", async () => {
    const memberProfileId = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);

    try {
      if (memberProfileId) {
        await logoutDriver(memberProfileId);
      }
    } catch (e) {
      console.log("Logout warning:", e);
    } finally {
      session.clear();
      local.removeItem(MEMBER_PROFILE_KEY);
      wixLocation.to(DRIVER_LOGIN_PAGE);
    }
  });
}

function bindDeleteButton() {
  safeOnClick("#deleteBtn", async () => {
    const memberProfileId = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);

    const res = await wixWindow.openLightbox("DeleteConfirm", {
      message: "Are you sure, you want to delete your Account?"
    });

    if (res?.confirmed !== true) return;

    await deleteAccountAndLogout(memberProfileId);

    session.clear();
    local.removeItem(MEMBER_PROFILE_KEY);
    wixLocation.to(DRIVER_LOGIN_PAGE);
  });
}

function bindTabButtons() {
  safeChangeState(STATE_HOME);
  safeOnClick("#homebtn", () => safeChangeState(STATE_HOME));
  safeOnClick("#notificationbtn", () => safeChangeState(STATE_NOTIFICATION));
  safeOnClick("#accountbtn", () => safeChangeState(STATE_ACCOUNT));
}

function bindAllTripsButton() {
  safeOnClick("#alltripsbtn", () => {
    wixLocation.to(ALL_TRIPS_PAGE);
  });
}

function wireDashboardButtons(memberProfileId) {
  hideError("#txtError");

  safeOnClick("#activeTripBtn", async () => {
    try {
      hideError("#txtError");

      const trip = await getAcceptedTripOtpPendingLast24h(memberProfileId);
      if (!trip) {
        showError("#txtError", "No active trip found.");
        return;
      }

      const jobId = String(trip?.[JOBID_FIELD] || "").trim();
      if (!jobId) {
        showError("#txtError", "Trip found but JobID missing.");
        return;
      }

      storeP4Payload(trip, memberProfileId);
      wixLocation.to(ACTIVE_TRIP_DYNAMIC_URL(jobId));
    } catch (e) {
      console.log("[Dashboard] activeTripBtn error:", e);
      showError("#txtError", "Error finding active trip.");
    }
  });

  safeOnClick("#btnDeliveryStatus", async () => {
    try {
      hideError("#txtError");

      const trip = await getDeliveryPendingTripLast24h(memberProfileId);
      if (!trip) {
        showError("#txtError", "No delivery pending trip found.");
        return;
      }

      const jobId = String(trip?.[JOBID_FIELD] || "").trim();
      if (!jobId) {
        showError("#txtError", "Trip found but JobID missing.");
        return;
      }

      storeP4Payload(trip, memberProfileId);
      wixLocation.to(DELIVERY_STATUS_URL(jobId));
    } catch (e) {
      console.log("[Dashboard] btnDeliveryStatus error:", e);
      showError("#txtError", "Error finding delivery trip.");
    }
  });

  safeOnClick("#btnProfile", () => {
    wixLocation.to(DRIVER_PROFILE_URL(memberProfileId));
  });
}

async function getAcceptedTripOtpPendingLast24h(memberProfileId) {
  try {
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const res = await wixData
      .query(MOBILEAPP)
      .eq(DRIVER_STATUS_FIELD, "Accepted")
      .eq(DRIVERID_FIELD, memberProfileId)
      .ge(ACCEPTED_TIME_FIELD, sinceIso)
      .descending(ACCEPTED_TIME_FIELD)
      .limit(10)
      .find();

    const items = res?.items || [];
    return items.find((x) => String(x?.[OTP_FIELD] || "").trim() === "") || null;
  } catch (e) {
    console.log("getAcceptedTripOtpPendingLast24h error:", e);
    return null;
  }
}

async function getDeliveryPendingTripLast24h(memberProfileId) {
  try {
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const res = await wixData
      .query(MOBILEAPP)
      .eq(DRIVER_STATUS_FIELD, "Accepted")
      .eq(DRIVERID_FIELD, memberProfileId)
      .ge(ACCEPTED_TIME_FIELD, sinceIso)
      .descending(ACCEPTED_TIME_FIELD)
      .limit(20)
      .find();

    const items = res?.items || [];
    return (
      items.find((x) => {
        const loadingOtp = String(x?.[OTP_FIELD] || "").trim();
        const deliveryOtp = String(x?.[DELIVERY_OTP_FIELD] || "").trim();
        return loadingOtp !== "" && deliveryOtp === "";
      }) || null
    );
  } catch (e) {
    console.log("getDeliveryPendingTripLast24h error:", e);
    return null;
  }
}

async function wireNotifications(driverId) {
  if (!safeElement(REPEATER_ID)) return;

  const items = await loadDriverNotifications(driverId);
  $w(REPEATER_ID).data = items;

  $w(REPEATER_ID).onItemReady(($item, itemData) => {
    safeSetText($item, TXT_TITLE, "New Trip Request");
    safeSetText($item, TXT_LOADING_DATE, itemData?.[LOADING_DATE_FIELD] ? formatDateOnly(itemData[LOADING_DATE_FIELD]) : "");
    safeSetText($item, TXT_FROM, String(itemData?.[FROM_FIELD] || ""));
    safeSetText($item, TXT_TO, String(itemData?.[TO_FIELD] || ""));
    safeSetText($item, TXT_VEHICLE, String(itemData?.[VEHICLE_TYPE_FIELD] || ""));
    safeSetText($item, TXT_TIME, itemData?.[CREATED_AT_FIELD] ? formatTimeOnly(itemData[CREATED_AT_FIELD]) : "");

    const isRead = Boolean(itemData?.[IS_READ_FIELD]);
    const unreadBtn = safeItem($item, UNREAD_BTN);
    if (unreadBtn) isRead ? unreadBtn.hide?.() : unreadBtn.show?.();

    const card = safeItem($item, CARD_BOX);
    if (!card || typeof card.onClick !== "function") return;

    card.onClick(async () => {
      try {
        if (!isRead && itemData?._id) {
          await wixData.update(MOBILEAPP, { ...itemData, [IS_READ_FIELD]: true });
          safeItem($item, UNREAD_BTN)?.hide?.();
          await updateUnreadNotificationUI(driverId);
        }
      } catch (e) {
        console.log("[Notifications] mark read error:", e);
      }

      wixLocation.to(ALL_TRIPS_PAGE);
    });
  });
}

async function loadDriverNotifications(driverId) {
  try {
    const res = await wixData
      .query(MOBILEAPP)
      .eq(DRIVERID_FIELD, driverId)
      .descending(CREATED_AT_FIELD)
      .limit(50)
      .find();

    return res.items || [];
  } catch (e) {
    console.log("[Notifications] load error:", e);
    return [];
  }
}

async function updateUnreadNotificationUI(driverId) {
  try {
    const unreadCount = await wixData
      .query(MOBILEAPP)
      .eq(DRIVERID_FIELD, driverId)
      .eq(IS_READ_FIELD, false)
      .count();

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
    console.log("[Dashboard] unread notification count error:", e);
  }
}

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
      shipmentRate: Number(item?.shipmentRate) || 0
    };

    const raw = JSON.stringify(payload);
    session.setItem(P4_PAYLOAD_KEY, raw);
    local.setItem(P4_PAYLOAD_KEY, raw);
  } catch (e) {
    console.log("storeP4Payload failed:", e?.message || e);
  }
}

function safeOnClick(selector, handler) {
  try {
    const el = $w(selector);
    if (!el || typeof el.onClick !== "function") return;
    el.onClick(handler);
  } catch (_) {}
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
  try {
    return $w(selector);
  } catch (_) {
    return null;
  }
}

function safeItem($item, selector) {
  try {
    return $item(selector);
  } catch (_) {
    return null;
  }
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
