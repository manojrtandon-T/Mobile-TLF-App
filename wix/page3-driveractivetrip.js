// ==========================================
// PAGE 3: DRIVER ACTIVE TRIP (Dynamic)
// URL: /driveractivetrip/{jobId}
// Dataset: #dataset2 (MobileApp)
// ==========================================

import wixData from "wix-data";
import { local, session } from "wix-storage-frontend";
import wixLocation from "wix-location";
import wixUsers from "wix-users";
import { currentMember } from "wix-members-frontend";
import { acceptTripById } from "backend/drivertrips";

// -------------------------
// IDs / States
// -------------------------
const DATASET_ID = "#dataset2";
const CLIENT_BOX = "#stateboxClient";
const ACCEPT_BTN = "#acceptBtn";

const STATE_ACCEPT = "Accept";
const STATE_ACCEPTED = "Accepted";

const MSG_TEXT = "#msgText";
const DEBUG_TEXT = "#debugText";
const CLIENT_MOBILE_TEXT = "#Cmobile";

// -------------------------
// Collection / Fields
// -------------------------
const MOBILEAPP_COLLECTION = "MobileApp";
const DRIVER_STATUS_FIELD = "driverStatus";

// IMPORTANT:
// memberProfileId is CLIENT owner, not driver assignment
const CLIENT_OWNER_FIELD = "memberProfileId";

// Driver assignment field (backend writes this)
const DRIVERID_FIELD = "driverid";
const MOBILE_NO_FIELD = "mobileNo";

const ROUTE_PAYLOAD_KEY = "routePayload";
const P4_PAYLOAD_KEY = "p4Payload";
const MEMBER_PROFILE_KEY = "memberProfileId";

let mapReady = false;
let lastRouteSentKey = "";
let RECORD_ID = null;
let JOB_ID = null;
let DRIVER_ID = null;
let ACCEPT_IN_PROGRESS = false;
let CURRENT_CLIENT_ID = null;

function debug(msg) {
  console.log("[DRIVER ACTIVE TRIP]", msg);
  try {
    const el = $w(DEBUG_TEXT);
    if (el) {
      const prefix = el.text ? `${el.text}\n` : "";
      el.text = `${prefix}${new Date().toLocaleTimeString()} → ${msg}`;
      if (typeof el.show === "function") el.show();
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
  try { $w(CLIENT_BOX).changeState(STATE_ACCEPTED); } catch (_) {}
  try { $w(ACCEPT_BTN).disable(); } catch (_) {}
  showMsg(message);
}

function setAcceptUI(message = "") {
  try { $w(CLIENT_BOX).changeState(STATE_ACCEPT); } catch (_) {}
  try { $w(ACCEPT_BTN).enable(); } catch (_) {}
  showMsg(message);
}

function setAcceptDisabledUI(message = "") {
  try { $w(CLIENT_BOX).changeState(STATE_ACCEPT); } catch (_) {}
  try { $w(ACCEPT_BTN).disable(); } catch (_) {}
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

async function populateClientMobileForAcceptedTrip(recordId) {
  if (!recordId) return;

  try {
    const latest = await wixData.get(MOBILEAPP_COLLECTION, recordId);
    if (!latest) return;

    const latestStatus = String(latest?.[DRIVER_STATUS_FIELD] || "").trim();
    const latestDriver = String(latest?.[DRIVERID_FIELD] || "").trim();
    const latestJobId = Number(latest?.jobId);
    const latestClientId = String(latest?.[CLIENT_OWNER_FIELD] || "").trim();
    const latestMobile = String(latest?.[MOBILE_NO_FIELD] || "").trim();

    const sameDriver = latestDriver && String(latestDriver) === String(DRIVER_ID);
    const sameJob = Number.isFinite(JOB_ID) ? latestJobId === JOB_ID : true;
    const sameClient = CURRENT_CLIENT_ID ? latestClientId === String(CURRENT_CLIENT_ID) : true;

    if (latestStatus !== "Accepted" || !sameDriver || !sameJob || !sameClient || !latestMobile) {
      return;
    }

    setTextIfExists(CLIENT_MOBILE_TEXT, latestMobile);
    debug(`Client mobile populated from MobileApp.mobileNo for record=${recordId}`);
  } catch (e) {
    debug(`populateClientMobileForAcceptedTrip error: ${e?.message || e}`);
  }
}

function parseDynamicJobId() {
  try {
    const path = wixLocation.path || [];
    const lastSeg = path[path.length - 1];
    const jobId = Number(lastSeg);
    return Number.isFinite(jobId) ? jobId : null;
  } catch (_) {
    return null;
  }
}

function getStoredRoutePayload() {
  const raw = session.getItem(ROUTE_PAYLOAD_KEY) || local.getItem(ROUTE_PAYLOAD_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (_) { return null; }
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
    debug("ROUTE_REQUEST → htmlMap");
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
    destination: destinationFromPayload || destinationFromItem,
    source: originFromPayload ? "payload" : "dataset2"
  };
}

function triggerRoute(origin, destination) {
  if (!origin || !destination) return;
  if (mapReady) sendRouteToMap(origin, destination);
  else setTimeout(() => sendRouteToMap(origin, destination), 1200);
}

function storeP4Payload(afterItem) {
  try {
    const p4Payload = {
      recordId: RECORD_ID,
      jobId: JOB_ID,
      driverId: DRIVER_ID,
      loadingDate: afterItem?.loadingDate || null,
      loadingPlace: afterItem?.loadingPlace || "",
      deliveryPlace: afterItem?.deliveryPlace || "",
      fromShortAdd: afterItem?.fromShortAdd || "",
      toShortAdd: afterItem?.toShortAdd || "",
      goodsType: afterItem?.goodsType || null,
      vehicleType: afterItem?.vehicleType || "",
      weightTruck: afterItem?.weightTruck || "",
      shipmentRate: Number(afterItem?.shipmentRate) || 0
    };

    const raw = JSON.stringify(p4Payload);
    session.setItem(P4_PAYLOAD_KEY, raw);
    local.setItem(P4_PAYLOAD_KEY, raw);

    debug(`p4Payload saved ✅ recordId=${p4Payload.recordId}`);
  } catch (e) {
    debug(`p4Payload save failed: ${e?.message || e}`);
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
  } catch (e) {
    debug(`currentMember.getMember failed: ${e?.message || e}`);
  }

  if (wixUsers.currentUser.loggedIn && wixUsers.currentUser.id) {
    session.setItem(MEMBER_PROFILE_KEY, wixUsers.currentUser.id);
    local.setItem(MEMBER_PROFILE_KEY, wixUsers.currentUser.id);
    return wixUsers.currentUser.id;
  }

  return null;
}

$w.onReady(async () => {
  JOB_ID = parseDynamicJobId();
  DRIVER_ID = await resolveDriverId();

  debug(`onReady url=${wixLocation.url}`);
  debug(`jobId(dynamic)=${JOB_ID}`);
  debug(`DRIVER_ID=${DRIVER_ID}`);

  setAcceptUI("");
  showMsg("");
  clearClientMobile();

  if (!DRIVER_ID) {
    setAcceptDisabledUI("Please login again.");
    return;
  }

  try {
    $w("#htmlMap").onMessage((event) => {
      const data = event.data;
      if (!data) return;

      if (data.type === "MAP_READY") {
        mapReady = true;
        debug("MAP_READY ✅");
      }
      if (data.type === "ROUTE_RESULT") {
        debug(`ROUTE_RESULT ✅ km=${data.distanceKm} min=${data.durationMin}`);
      }
    });
  } catch (e) {
    debug(`htmlMap.onMessage hook error: ${e?.message || e}`);
  }

  const ds = $w(DATASET_ID);

  ds.onReady(() => {
    const item = ds.getCurrentItem();
    RECORD_ID = item?._id || null;

    debug(`dataset2 ready ✅ item=${item ? "FOUND" : "MISSING"}`);
    debug(`RECORD_ID=${RECORD_ID}`);

    if (!RECORD_ID) {
      setAcceptDisabledUI("Trip record not found.");
      return;
    }

    CURRENT_CLIENT_ID = String(item?.[CLIENT_OWNER_FIELD] || "").trim() || null;

    const status = String(item?.[DRIVER_STATUS_FIELD] || "").trim();
    const assignedDriver = String(item?.[DRIVERID_FIELD] || "").trim();
    const mine = assignedDriver && String(assignedDriver) === String(DRIVER_ID);

    if (status === "Accepted") {
      if (mine) {
        debug("Trip accepted by SAME driver -> stay on this page");
        setAcceptedUI("Trip already accepted by you.");
        populateClientMobileForAcceptedTrip(RECORD_ID);
      } else {
        debug("Trip accepted by OTHER driver -> disable");
        setAcceptDisabledUI("Trip already accepted by another driver.");
      }
    } else {
      setAcceptUI("");
    }

    const { origin, destination, source } = resolveRouteFromPayloadOrItem(item);
    debug(`route resolved from ${source}: origin=${origin ? "OK" : "MISSING"} destination=${destination ? "OK" : "MISSING"}`);
    triggerRoute(origin, destination);
  });

  $w(ACCEPT_BTN).onClick(async () => {
    if (ACCEPT_IN_PROGRESS) {
      debug("Accept ignored: already in progress");
      return;
    }

    ACCEPT_IN_PROGRESS = true;
    setAcceptDisabledUI("Accepting...");

    try {
      if (!RECORD_ID) {
        setAcceptUI("Trip not ready. Refresh.");
        ACCEPT_IN_PROGRESS = false;
        return;
      }

      // Quick latest check
      const latest = await wixData.get(MOBILEAPP_COLLECTION, RECORD_ID);
      const latestStatus = String(latest?.[DRIVER_STATUS_FIELD] || "").trim();
      const latestDriver = String(latest?.[DRIVERID_FIELD] || "").trim();
      const latestMine = latestDriver && String(latestDriver) === String(DRIVER_ID);

      if (latestStatus === "Accepted") {
        if (latestMine) {
          setAcceptedUI("Trip already accepted by you.");
          await populateClientMobileForAcceptedTrip(RECORD_ID);
        }
        else setAcceptDisabledUI("Trip already accepted by another driver.");
        ACCEPT_IN_PROGRESS = false;
        return;
      }

      // Backend strict guard + accept
      const acceptRes = await acceptTripById(RECORD_ID, DRIVER_ID);
      debug(`acceptTripById => ${JSON.stringify(acceptRes)}`);

      if (!acceptRes?.ok) {
        if (acceptRes?.reason === "already_accepted") {
          setAcceptDisabledUI("Trip already accepted by another driver.");
        } else if (acceptRes?.reason === "driver_has_active_trip_24h") {
          setAcceptDisabledUI("You can accept only one trip in 24 hours.");
        } else {
          setAcceptUI(acceptRes?.message || "Accept failed. Please try again.");
        }
        ACCEPT_IN_PROGRESS = false;
        return;
      }

      await ds.refresh();
      const after = ds.getCurrentItem();

      const savedStatus = String(after?.[DRIVER_STATUS_FIELD] || "").trim();
      const savedDriver = String(after?.[DRIVERID_FIELD] || "").trim();
      debug(`AFTER SAVE status=${savedStatus} driverid=${savedDriver}`);

      if (savedStatus !== "Accepted" || String(savedDriver) !== String(DRIVER_ID)) {
        setAcceptUI("Accept not saved. Check dataset permissions/connection.");
        ACCEPT_IN_PROGRESS = false;
        return;
      }

      storeP4Payload(after);
      setAcceptedUI("Trip Accepted ✅");
      await populateClientMobileForAcceptedTrip(RECORD_ID);
      try { $w(ACCEPT_BTN).disable(); } catch (_) {}

      debug("Accept saved: staying on this page (no OTP route)");
      ACCEPT_IN_PROGRESS = false;
    } catch (err) {
      console.error(err);
      setAcceptUI("Save failed. Please try again.");
      ACCEPT_IN_PROGRESS = false;
    }
  });

  // optional route trigger from payload
  try {
    const route = getStoredRoutePayload();
    const origin = getFormatted(route?.origin);
    const destination = getFormatted(route?.destination);
    if (origin && destination) triggerRoute(origin, destination);
  } catch (_) {}
});
