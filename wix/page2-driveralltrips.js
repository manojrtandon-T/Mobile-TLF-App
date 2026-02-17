// ==========================================
// PAGE 2: DRIVER ALL TRIPS (Static list page)
// URL: /driveralltrips
// Dataset: #dataset2 (MobileApp)
// Repeater: #tripsRepeater
// Pagination: #pagination1
// ==========================================

import wixData from "wix-data";
import wixLocation from "wix-location";
import wixUsers from "wix-users";
import wixWindow from "wix-window";
import { currentMember } from "wix-members-frontend";
import { session, local } from "wix-storage-frontend";

const MOBILEAPP_COLLECTION = "MobileApp";
const JOBID_FIELD = "jobId";
const DRIVER_STATUS_FIELD = "driverStatus";
const OTP_FIELD = "otp";
const STATUS_FIELD = "status";
const ACCEPTED_TIME_FIELD = "acceptedTime";

// IMPORTANT: driver assignment stored here (backend writes this)
const DRIVERID_FIELD = "driverid";

// Client ownership (do NOT use for driver checks)
const CLIENT_OWNER_FIELD = "memberProfileId";

const REPEATER_ID = "#tripsRepeater";
const DATASET_ID = "#dataset2";
const PAGINATION_ID = "#pagination1";

const CARD_ID = "#tripCard";
const REFRESH_BTN = "#refreshBtn";
const BACK_BTN = "#backBtn";
const STATUS_TEXT = "#statusText";
const DEBUG_TEXT = "#debugText";

const MEMBER_PROFILE_KEY = "memberProfileId";
const P4_PAYLOAD_KEY = "p4Payload";

const PAGE_SIZE = 8;

let DRIVER_ID = null;
let paginationBound = false;

$w.onReady(async () => {
  log("Page ready");
  log(`Device: ${wixWindow.formFactor}`);

  DRIVER_ID = await resolveDriverId();
  log(`DRIVER_ID=${DRIVER_ID}`);

  if (!DRIVER_ID) {
    setStatus("Please login again.");
    wixLocation.to("/driverlogin");
    return;
  }

  setStatus("");

  setupRepeaterItemReady();

  safeOnClick(BACK_BTN, () => wixLocation.to("/driverdashboard"));

  safeOnClick(REFRESH_BTN, async () => {
    await safeDatasetRefresh();

    // After refresh, rebuild pagination + go back to page 1
    await syncPaginationToDataset(true);
    debugDatasetCounts();
  });

  // Single dataset onReady (NO duplicates)
  if (exists(DATASET_ID)) {
    $w(DATASET_ID).onReady(async () => {
      // Set page size once dataset is ready
      try {
        $w(DATASET_ID).setPageSize(PAGE_SIZE);
      } catch (e) {
        log(`setPageSize error: ${e?.message || e}`);
      }

      // ✅ Apply driver-side dataset filter so pagination matches what is visible
      // (Removes Submitted, Confirmed+OTP, Accepted by me)
      try {
        const filter = buildDriverTripsFilter(DRIVER_ID);
        await $w(DATASET_ID).setFilter(filter);
        log("Driver dataset filter applied");
      } catch (e) {
        log(`setFilter error: ${e?.message || e}`);
      }

      // Initial refresh (optional but good if you expect live changes)
      await safeDatasetRefresh();

      // Bind pagination once + sync totals
      bindPaginationOnce();
      await syncPaginationToDataset(true);

      debugDatasetCounts();
    });
  }
});

/**
 * ✅ Dataset filter so pagination is correct
 * Exclude for drivers:
 * 1) status === "Submitted"
 * 2) status === "Confirmed" AND otp filled
 * 3) driverStatus === "Accepted" AND driverid === DRIVER_ID
 */
function buildDriverTripsFilter(driverId) {
  // Exclude Submitted
  const notSubmitted = wixData.filter().ne(STATUS_FIELD, "Submitted");

  // Exclude Confirmed + OTP filled
  // Keep rows where:
  //   status != Confirmed  OR  (status == Confirmed AND otp is empty)
  const confirmedOtpOk = wixData
    .filter()
    .ne(STATUS_FIELD, "Confirmed")
    .or(wixData.filter().eq(STATUS_FIELD, "Confirmed").isEmpty(OTP_FIELD));

  // Exclude Accepted by THIS driver
  // Keep rows where:
  //   driverStatus != Accepted  OR  (driverStatus == Accepted AND driverid != me)
  const acceptedByMeExcluded = wixData
    .filter()
    .ne(DRIVER_STATUS_FIELD, "Accepted")
    .or(
      wixData
        .filter()
        .eq(DRIVER_STATUS_FIELD, "Accepted")
        .ne(DRIVERID_FIELD, driverId)
    );

  return notSubmitted.and(confirmedOtpOk).and(acceptedByMeExcluded);
}

function bindPaginationOnce() {
  if (paginationBound) return;
  if (!exists(PAGINATION_ID) || !exists(DATASET_ID)) return;

  paginationBound = true;

  // When user changes page
  $w(PAGINATION_ID).onChange(async () => {
    try {
      const pageNumber = $w(PAGINATION_ID).currentPage; // ✅ 1-based
      await $w(DATASET_ID).loadPage(pageNumber);        // ✅ correct API
    } catch (e) {
      log(`pagination onChange error: ${e?.message || e}`);
    }
  });

  log("Pagination bound");
}

/**
 * Sync pagination totalPages + (optionally) reset to first page
 * resetToFirst=true will set:
 *  - dataset page = 1
 *  - pagination currentPage = 1
 */
async function syncPaginationToDataset(resetToFirst = false) {
  if (!exists(PAGINATION_ID) || !exists(DATASET_ID)) return;

  try {
    const totalPages = $w(DATASET_ID).getTotalPageCount() || 1;
    $w(PAGINATION_ID).totalPages = totalPages;

    if (resetToFirst) {
      $w(PAGINATION_ID).currentPage = 1;
      await $w(DATASET_ID).loadPage(1); // ✅ correct API
    }
  } catch (e) {
    log(`syncPaginationToDataset error: ${e?.message || e}`);
  }
}

function isAcceptedStatus(val) {
  return String(val || "").trim().toLowerCase() === "accepted";
}

async function resolveDriverId() {
  const fromStorage =
    session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);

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
    log(`currentMember.getMember failed: ${e?.message || e}`);
  }

  // fallback (not ideal, but keep)
  if (wixUsers.currentUser?.loggedIn && wixUsers.currentUser.id) {
    session.setItem(MEMBER_PROFILE_KEY, wixUsers.currentUser.id);
    local.setItem(MEMBER_PROFILE_KEY, wixUsers.currentUser.id);
    return wixUsers.currentUser.id;
  }

  return null;
}

// UX-only pre-check (backend still enforces the real rule)
// IMPORTANT: backend stores driver assignment in driverid, so we check driverid here.
async function hasAcceptedTripIn24h(currentRecordId) {
  try {
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const activeTripRes = await wixData
      .query(MOBILEAPP_COLLECTION)
      .eq(DRIVER_STATUS_FIELD, "Accepted")
      .ne("_id", currentRecordId)
      .ge(ACCEPTED_TIME_FIELD, sinceIso)
      .eq(DRIVERID_FIELD, DRIVER_ID)
      .limit(1)
      .find();

    return activeTripRes.items.length > 0;
  } catch (e) {
    log(`24h guard check error: ${e?.message || e}`);
    return false;
  }
}

function setupRepeaterItemReady() {
  if (!exists(REPEATER_ID)) {
    log("Repeater not found");
    return;
  }

  $w(REPEATER_ID).onItemReady(($item, itemData) => {
    const card = safeItem($item, CARD_ID);
    if (!card) return;

    const bookingStatus = String(itemData?.[STATUS_FIELD] || "").trim();
    const otpVal = String(itemData?.[OTP_FIELD] || "").trim();

    // (These collapses are now mostly redundant because of dataset filter,
    // but kept as safety net)
    if (bookingStatus === "Submitted") {
      card.collapse();
      return;
    }

    if (bookingStatus === "Confirmed" && otpVal !== "") {
      card.collapse();
      return;
    }

    // ====== Driver rule ======
    // If Accepted by this driver -> collapse (removes space)
    const statusNow = String(itemData?.[DRIVER_STATUS_FIELD] || "");
    const isAccepted = isAcceptedStatus(statusNow);

    const acceptedByDriverId = String(itemData?.[DRIVERID_FIELD] || "").trim();
    const isMine =
      acceptedByDriverId && String(acceptedByDriverId) === String(DRIVER_ID);

    if (isAccepted && isMine) {
      card.collapse();
      return;
    }
    // =========================

    card.expand();

    // Optional label
    const statusEl = safeItem($item, STATUS_TEXT);
    if (statusEl) {
      statusEl.text = "";
      statusEl.collapse?.();

      if (isAccepted && !isMine) {
        statusEl.text = "Accepted by another driver";
        statusEl.expand?.();
      }
    }

    if (typeof card.onClick === "function") {
      card.onClick(async () => {
        const itemRecordId = itemData?._id;
        const itemJobId = itemData?.[JOBID_FIELD];

        if (!itemRecordId) {
          log("Clicked trip without _id");
          return;
        }

        const acceptedClick = isAcceptedStatus(itemData?.[DRIVER_STATUS_FIELD]);
        const acceptedByClick = String(itemData?.[DRIVERID_FIELD] || "").trim();
        const mineClick =
          acceptedByClick && String(acceptedByClick) === String(DRIVER_ID);

        // Rule 1: Accepted by another driver -> DO NOT navigate
        if (acceptedClick && !mineClick) {
          setStatus("Accepted by another driver");
          return;
        }

        // Rule 2: Accepted by you -> go OTP page
        // (Normally won't happen because accepted-by-me is filtered/collapsed)
        if (acceptedClick && mineClick) {
          storeP4Payload(itemData);
          wixLocation.to(`/drivertripotp/${encodeURIComponent(itemRecordId)}`);
          return;
        }

        if (!itemJobId) {
          log("Clicked trip without jobId");
          return;
        }

        // UX-only 24h guard
        const blockedBy24hGuard = await hasAcceptedTripIn24h(itemRecordId);
        if (blockedBy24hGuard) {
          setStatus("one Trip acceptance allowed in 24 hours.");
          return;
        }

        // JobId is job number (navigate using job number)
        wixLocation.to(`/driveractivetrip/${encodeURIComponent(itemJobId)}`);
      });
    }
  });

  log("Repeater onItemReady bound");
}

function storeP4Payload(item) {
  try {
    const payload = {
      recordId: item?._id || null,
      jobId: item?.[JOBID_FIELD] || null,
      driverId: DRIVER_ID,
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
    log(`storeP4Payload failed: ${e?.message || e}`);
  }
}

async function safeDatasetRefresh() {
  if (!exists(DATASET_ID)) return;
  await new Promise((resolve) => $w(DATASET_ID).onReady(() => resolve()));

  try {
    await $w(DATASET_ID).refresh();
    log("Dataset refreshed");
  } catch (e) {
    log(`Dataset refresh error: ${e?.message || e}`);
  }
}

function debugDatasetCounts() {
  if (!exists(DATASET_ID) || !exists(REPEATER_ID)) return;
  const count = $w(DATASET_ID).getTotalCount();
  const repData = $w(REPEATER_ID).data || [];
  log(`Dataset count: ${count}`);
  log(`Repeater items: ${repData.length}`);
}

function exists(selector) {
  try {
    return !!$w(selector);
  } catch (_) {
    return false;
  }
}

function safeItem($item, selector) {
  try {
    return $item(selector);
  } catch (_) {
    return null;
  }
}

function safeOnClick(selector, handler) {
  try {
    const el = $w(selector);
    if (el && typeof el.onClick === "function") el.onClick(handler);
  } catch (_) {}
}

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
  console.log("[P2 ALL TRIPS]", msg);
  try {
    const el = $w(DEBUG_TEXT);
    if (el) {
      el.text = String(msg);
      el.show?.();
    }
  } catch (_) {}
}
