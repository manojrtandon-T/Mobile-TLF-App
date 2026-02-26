// PAGE DRIVER ACTIVE TRIP (Dynamic Item)
// URL: /driveractivetrip/{ID}   <-- {ID} is MobileApp record _id
// Dataset: #dataset2 (MobileApp)

import wixData from "wix-data";
import { local, session } from "wix-storage-frontend";
import wixLocation from "wix-location";

import { setDriverAcceptedTrip } from "backend/driver.jsw";

// IDs / States
const DATASET_ID = "#dataset2";
const CLIENT_BOX = "#stateboxClient";
const ACCEPT_BTN = "#acceptBtn";
const STATE_ACCEPT = "Accept";
const STATE_ACCEPTED = "Accepted";
const MSG_TEXT = "#msgText";
const DEBUG_TEXT = "#debugText";
const CLIENT_MOBILE_TEXT = "#Cmobile";

// Collection / Fields
const MOBILEAPP_COLLECTION = "MobileApp";
const MEMBER_PROFILES = "MemberProfiles";

const STATUS_FIELD = "status"; // client lifecycle field
const DRIVER_PROFILE_FIELD = "driverProfile";
const DRIVER_LEGACY_FIELD = "driverid";
const DRIVER_STATUS_FIELD = "driverStatus"; // backend driver lifecycle field (source of truth)

const MOBILE_NO_FIELD = "mobileNo";
const DRIVER_NAME_FIELD = "driverName";
const DRIVER_MOBILE_FIELD = "driverMobile";
const VEHICLE_NUMBER_FIELD = "vehicleNumber";
const NOTIFY_TYPE_FIELD = "notifyType";
const NOTIFY_SOUND_FIELD = "notifySound";
const NOTIFY_AT_FIELD = "notifyAt";
const ISREAD_FIELD = "Isread";

const ROUTE_PAYLOAD_KEY = "routePayload";
const P4_PAYLOAD_KEY = "p4Payload";
const MEMBER_PROFILE_KEY = "memberProfileId";

let mapReady = false;
let lastRouteSentKey = "";

// Always available from URL
let URL_RECORD_ID = null;

// dataset record fallback
let RECORD_ID = null;
let JOB_ID = null;

let DRIVER_ID = null;
let ACCEPT_IN_PROGRESS = false;

function norm(v) {
  return String(v || "").trim();
}

function getDriverIdFromStorage() {
  return norm(session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY));
}

function getPhoneFromStorage() {
  return norm(session.getItem("phone") || local.getItem("phone"));
}

async function isValidMemberProfileId(id) {
  const pid = norm(id);
  if (!pid) return false;
  try {
    const p = await wixData.get(MEMBER_PROFILES, pid, { suppressAuth: true });
    return !!p?._id;
  } catch (_) {
    return false;
  }
}

async function ensureDriverMemberProfileId() {
  const stored = getDriverIdFromStorage();
  if (await isValidMemberProfileId(stored)) return stored;

  const phone = getPhoneFromStorage();
  if (!phone) return "";

  try {
    const res = await wixData
      .query(MEMBER_PROFILES)
      .eq("mobileNumber", phone)
      .limit(1)
      .find({ suppressAuth: true });

    const found = res.items?.[0];
    if (!found?._id) return "";

    session.setItem(MEMBER_PROFILE_KEY, found._id);
    local.setItem(MEMBER_PROFILE_KEY, found._id);

    return found._id;
  } catch (_) {
    return "";
  }
}

function debug(msg) {
  console.log("[DRIVER ACTIVE TRIP]", msg);
  try {
    const el = $w(DEBUG_TEXT);
    if (el) {
      const prefix = el.text ? `${el.text}\n` : "";
      el.text = `${prefix}${new Date().toLocaleTimeString()} → ${msg}`;
      el.show?.();
    }
  } catch (_) {}
}

function showMsg(message) {
  try {
    const el = $w(MSG_TEXT);
    if (!el) return;
    el.text = message || "";
    if (message) el.expand?.();
    else el.collapse?.();
  } catch (_) {}
}

function setAcceptedUI(message = "") {
  try {
    $w(CLIENT_BOX).changeState(STATE_ACCEPTED);
  } catch (_) {}
  try {
    $w(ACCEPT_BTN).disable();
  } catch (_) {}
  showMsg(message);
}

function setAcceptUI(message = "") {
  try {
    $w(CLIENT_BOX).changeState(STATE_ACCEPT);
  } catch (_) {}
  try {
    $w(ACCEPT_BTN).enable();
  } catch (_) {}
  showMsg(message);
}

function setAcceptDisabledUI(message = "") {
  try {
    $w(CLIENT_BOX).changeState(STATE_ACCEPT);
  } catch (_) {}
  try {
    $w(ACCEPT_BTN).disable();
  } catch (_) {}
  showMsg(message);
}

function setTextIfExists(selector, value) {
  try {
    const el = $w(selector);
    if (!el) return;
    el.text = value == null ? "" : String(value);
  } catch (_) {}
}

function clearClientMobile() {
  setTextIfExists(CLIENT_MOBILE_TEXT, "");
}

function parseDynamicRecordIdAsString() {
  try {
    const path = wixLocation.path || [];
    const lastSeg = decodeURIComponent(String(path[path.length - 1] || "")).trim();
    return lastSeg || null;
  } catch (_) {
    return null;
  }
}

function getStoredRoutePayload() {
  const raw = session.getItem(ROUTE_PAYLOAD_KEY) || local.getItem(ROUTE_PAYLOAD_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function getFormatted(val) {
  return (typeof val === "string" ? val : val?.formatted || "").trim();
}

function sendRouteToMap(origin, destination) {
  if (!origin || !destination) return;

  const key = `${origin}__${destination}`;
  if (key === lastRouteSentKey) return;
  lastRouteSentKey = key;

  try {
    $w("#htmlMap").postMessage({ type: "ROUTE_REQUEST", origin, destination });
  } catch (e) {
    debug(`postMessage ERROR: ${e?.message || e}`);
  }
}

function resolveRouteFromPayloadOrItem(item) {
  const route = getStoredRoutePayload();

  const originFromPayload = getFormatted(route?.origin);
  const destinationFromPayload = getFormatted(route?.destination);

  const originFromItem = getFormatted(item?.loadingPlace);
  const destinationFromItem = getFormatted(item?.deliveryPlace);

  return {
    origin: originFromPayload || originFromItem,
    destination: destinationFromPayload || destinationFromItem
  };
}

function triggerRoute(origin, destination) {
  if (!origin || !destination) return;
  if (mapReady) sendRouteToMap(origin, destination);
  else setTimeout(() => sendRouteToMap(origin, destination), 1200);
}

function storeP4Payload(item) {
  try {
    const p4Payload = {
      recordId: URL_RECORD_ID || RECORD_ID,
      jobId: JOB_ID,
      driverId: DRIVER_ID,
      loadingDate: item?.loadingDate || null,
      loadingPlace: item?.loadingPlace || "",
      deliveryPlace: item?.deliveryPlace || "",
      fromShortAdd: item?.fromShortAdd || "",
      toShortAdd: item?.toShortAdd || "",
      goodsType: item?.goodsType || null,
      vehicleType: item?.vehicleType || "",
      weightTruck: item?.weightTruck || "",
      driverRate: Number(item?.driverRate) || 0
    };

    const raw = JSON.stringify(p4Payload);
    session.setItem(P4_PAYLOAD_KEY, raw);
    local.setItem(P4_PAYLOAD_KEY, raw);
  } catch (e) {
    debug(`storeP4Payload failed: ${e?.message || e}`);
  }
}

function hasFilledValue(v) {
  if (v == null) return false;
  if (typeof v === "number") return Number.isFinite(v);
  return String(v).trim() !== "";
}

async function syncDriverProfileFieldsToTrip(recordId, driverId) {
  try {
    const profile = await wixData.get(MEMBER_PROFILES, driverId);
    if (!profile) return;

    const trip = await wixData.get(MOBILEAPP_COLLECTION, recordId);
    if (!trip) return;

    let changed = false;

    const profileName = profile?.[DRIVER_NAME_FIELD];
    const profileMobile = profile?.[DRIVER_MOBILE_FIELD];
    const profileVehicleNo = profile?.[VEHICLE_NUMBER_FIELD];

    if (hasFilledValue(profileName)) {
      trip[DRIVER_NAME_FIELD] = String(profileName).trim();
      changed = true;
    }

    if (hasFilledValue(profileMobile)) {
      trip[DRIVER_MOBILE_FIELD] = profileMobile;
      changed = true;
    }

    if (hasFilledValue(profileVehicleNo)) {
      trip[VEHICLE_NUMBER_FIELD] = String(profileVehicleNo).trim();
      changed = true;
    }

    if (changed) {
      await wixData.update(MOBILEAPP_COLLECTION, trip);
    }
  } catch (e) {
    debug(`syncDriverProfileFieldsToTrip error: ${e?.message || e}`);
  }
}

async function markTripAcceptedNotification(recordId) {
  try {
    const trip = await wixData.get(MOBILEAPP_COLLECTION, recordId);
    if (!trip) return;

    trip[NOTIFY_TYPE_FIELD] = "Driver Accepted your Trip";
    trip[NOTIFY_SOUND_FIELD] = "/audio/notifySound.mp3";
    trip[NOTIFY_AT_FIELD] = new Date();
    trip[ISREAD_FIELD] = false;

    await wixData.update(MOBILEAPP_COLLECTION, trip);
  } catch (e) {
    console.error(`markTripAcceptedNotification error: ${e?.message || e}`);
  }
}

function redirectToAllTrips() {
  wixLocation.to("/driveralltrips");
}

function getAssignedDriverIdFromItem(item) {
  const a = item?.[DRIVER_PROFILE_FIELD];
  if (a) return String(a);
  const b = item?.[DRIVER_LEGACY_FIELD];
  if (b) return String(b);
  return "";
}

async function loadTripDirect(recordId) {
  return wixData.get(MOBILEAPP_COLLECTION, recordId, { suppressAuth: true });
}

$w.onReady(async () => {
  URL_RECORD_ID = parseDynamicRecordIdAsString();
  DRIVER_ID = await ensureDriverMemberProfileId();
  console.log("✅ DRIVER_ID used for accept:", DRIVER_ID);

  clearClientMobile();
  showMsg("");

  if (!DRIVER_ID) {
    setAcceptDisabledUI("Please login again.");
    return;
  }

  if (!URL_RECORD_ID) {
    setAcceptDisabledUI("Trip not found.");
    return;
  }

  try {
    $w("#htmlMap").onMessage((event) => {
      const data = event.data;
      if (!data) return;
      if (data.type === "MAP_READY") mapReady = true;
    });
  } catch (e) {
    debug(`htmlMap.onMessage hook error: ${e?.message || e}`);
  }

  let item = null;
  try {
    item = await loadTripDirect(URL_RECORD_ID);
  } catch (e) {
    debug(`Trip load failed: ${e?.message || e}`);
  }

  if (item) {
    RECORD_ID = item?._id || null;
    JOB_ID = String(item?.jobId || "").trim();

    const clientStatusUpper = String(item?.[STATUS_FIELD] || "").trim().toUpperCase();
    const driverStatus = norm(item?.[DRIVER_STATUS_FIELD]).toLowerCase();
    const assignedDriver = getAssignedDriverIdFromItem(item);
    const mine = assignedDriver && assignedDriver === String(DRIVER_ID);

    if (clientStatusUpper === "COMPLETED" || driverStatus === "completed") {
      redirectToAllTrips();
      return;
    }

    // Backend clash resolution:
    // backend/driver.jsw uses driverStatus=Accepted as active-trip ownership source of truth.
    // So we gate/redirect on driverStatus + assignment instead of client status LOCKED.
    if (driverStatus === "accepted" && assignedDriver && !mine) {
      redirectToAllTrips();
      return;
    }

    if (driverStatus === "accepted" && mine) {
      setAcceptedUI("");
    } else {
      setAcceptUI("");
    }

    const { origin, destination } = resolveRouteFromPayloadOrItem(item);
    triggerRoute(origin, destination);

    setTextIfExists(CLIENT_MOBILE_TEXT, String(item?.[MOBILE_NO_FIELD] || "").trim());
    storeP4Payload(item);
  }

  try {
    const ds = $w(DATASET_ID);
    ds.onReady(async () => {
      const dsItem = ds.getCurrentItem();
      if (!item && dsItem?._id) {
        item = dsItem;
        RECORD_ID = dsItem._id;
        JOB_ID = String(dsItem?.jobId || "").trim();
        setTextIfExists(CLIENT_MOBILE_TEXT, String(dsItem?.[MOBILE_NO_FIELD] || "").trim());
        storeP4Payload(dsItem);
      }
    });
  } catch (_) {}

  $w(ACCEPT_BTN).onClick(async () => {
    if (ACCEPT_IN_PROGRESS) return;
    ACCEPT_IN_PROGRESS = true;
    setAcceptDisabledUI("Accepting...");

    try {
      const recId = URL_RECORD_ID || RECORD_ID;
      if (!recId) {
        setAcceptDisabledUI("Trip not found.");
        return;
      }

      const acceptRes = await setDriverAcceptedTrip(recId, DRIVER_ID);

      if (!acceptRes?.ok) {
        if (acceptRes?.reason === "trip_taken") {
          setAcceptDisabledUI("ALREADY ACCEPTED");
          return;
        }
        if (acceptRes?.reason === "driver_has_active_trip_4h") {
          setAcceptDisabledUI("You already Accepted Trip");
          return;
        }
        setAcceptUI(acceptRes?.message || "Accept failed.");
        return;
      }

      await markTripAcceptedNotification(recId);
      await syncDriverProfileFieldsToTrip(recId, DRIVER_ID);

      const after = await loadTripDirect(recId);

      const savedDriverStatus = norm(after?.[DRIVER_STATUS_FIELD]).toLowerCase();
      const savedDriver = getAssignedDriverIdFromItem(after);

      if (savedDriverStatus !== "accepted" || savedDriver !== String(DRIVER_ID)) {
        setAcceptUI("Accept not saved. Check permissions.");
        return;
      }

      storeP4Payload(after);
      setAcceptedUI("Trip Accepted ✅");
      setTextIfExists(CLIENT_MOBILE_TEXT, String(after?.[MOBILE_NO_FIELD] || "").trim());
    } catch (err) {
      console.error(err);
      setAcceptUI("Save failed. Please try again.");
    } finally {
      ACCEPT_IN_PROGRESS = false;
    }
  });
});
