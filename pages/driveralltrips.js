import wixData from "wix-data";
import wixLocation from "wix-location";
import { currentMember } from "wix-members-frontend";
import { session, local } from "wix-storage-frontend";

const TRIPS_COLLECTION = "MobileApp";

const JOBID_FIELD = "jobId";
const STATUS_FIELD = "status"; // ✅ lifecycle status
const DRIVER_ASSIGN_FIELD = "driverid";
const DRIVER_STATUS_FIELD = "driverStatus";
const ACCEPTED_TIME_FIELD = "acceptedTime";
const OTP_FIELD = "otp";
const LOADING_OTP_FIELD = "loadingOtp";
const DELIVERY_OTP_FIELD = "deliveryOtp";

const REPEATER_ID = "#tripsRepeater";
const DATASET_ID = "#dataset2";
const PAGINATION_ID = "#pagination1";

const CARD_ID = "#tripCard";
const STATUS_TEXT = "#statusText";
const REFRESH_BTN = "#refreshBtn";
const BACK_BTN = "#backBtn";
const DEBUG_TEXT = "#debugText";

const MEMBER_PROFILE_KEY = "memberProfileId";
const P4_PAYLOAD_KEY = "p4Payload";
const ACTIVE_TRIP_PREFIX = "/driver-active-trip";
const PAGE_SIZE = 8;
const ACTIVE_TRIP_4H_MSG = "One active accepted trip allowed within 4 hours.";
const ACCEPTED_BY_YOU_MSG = "Trip already accepted by you. Continue via OTP page";

let DRIVER_ID = null;
let DRIVER_HAS_ACTIVE_TRIP = false;
let DRIVER_ACCEPTED_RECORD_ID = null;
let paginationBound = false;
let otpLockTapCount = 0;
let otpLockLastTapAt = 0;

function apply4hGuardStatus() {
    if (DRIVER_ACCEPTED_RECORD_ID) {
        setStatus(ACCEPTED_BY_YOU_MSG);
        return;
    }

    if (DRIVER_HAS_ACTIVE_TRIP) setStatus(ACTIVE_TRIP_4H_MSG);
    else setStatus("");
}

$w.onReady(async () => {
    DRIVER_ID = await resolveDriverId();
    log(`DRIVER_ID=${DRIVER_ID}`);

    if (!DRIVER_ID) {
        setStatus("Please login again.");
        wixLocation.to("/driverlogin");
        return;
    }

    setupRepeater();

    safeOnClick(BACK_BTN, () => wixLocation.to("/driverdashboard"));

    safeOnClick(REFRESH_BTN, async () => {
        await safeDatasetRefresh();
        DRIVER_ACCEPTED_RECORD_ID = await getLockedTripRecordIdIn4h();
        DRIVER_HAS_ACTIVE_TRIP = Boolean(DRIVER_ACCEPTED_RECORD_ID);
        apply4hGuardStatus();
        await syncPaginationToDataset(true);
        debugDatasetCounts();
    });

    if (!exists(DATASET_ID)) return;

    $w(DATASET_ID).onReady(async () => {
        $w(DATASET_ID).setPageSize(PAGE_SIZE);

        // Dataset filter:
        // - status === Confirmed (available)
        // - status != COMPLETED
        // - ONLY open trips OR trips assigned to this driver
        const filter = buildVisibleTripsFilter(DRIVER_ID);

        await $w(DATASET_ID).setFilter(filter);
        await safeDatasetRefresh();

        DRIVER_ACCEPTED_RECORD_ID = await getLockedTripRecordIdIn4h();
        DRIVER_HAS_ACTIVE_TRIP = Boolean(DRIVER_ACCEPTED_RECORD_ID);
        apply4hGuardStatus();

        bindPaginationOnce();
        await syncPaginationToDataset(true);
        debugDatasetCounts();
    });
});

function buildVisibleTripsFilter(driverId) {
    const confirmedNotCompleted = wixData
        .filter()
        .eq(STATUS_FIELD, "Confirmed")
        .ne(STATUS_FIELD, "COMPLETED"); // extra safety

    return confirmedNotCompleted;
}

function setupRepeater() {
    if (!exists(REPEATER_ID)) return;

    $w(REPEATER_ID).onItemReady(($item, itemData) => {
        const card = safeItem($item, CARD_ID);
        const statusEl = safeItem($item, STATUS_TEXT);
        if (!card) return;

        try {
            card.onClick(() => {});
        } catch (_) {}

        resetCardVisual(card);
        statusEl?.collapse?.();

        const status = String(itemData?.[STATUS_FIELD] || "").trim().toUpperCase();
        const assignedDriver = String(itemData?.[DRIVER_ASSIGN_FIELD] || "").trim();

        const isMine = assignedDriver && assignedDriver === DRIVER_ID;
        const isOpen = !assignedDriver;
        const driverStatus = String(itemData?.[DRIVER_STATUS_FIELD] || "").trim();
        const hasLoadingOtp = String(itemData?.[LOADING_OTP_FIELD] || "").trim() !== "";
        const hasDeliveryOtp = String(itemData?.[DELIVERY_OTP_FIELD] || "").trim() !== "";

        // hide completed flows
        if (status === "COMPLETED" || (hasLoadingOtp && hasDeliveryOtp)) {
            card.collapse?.();
            return;
        }

        // hide accepted cards when loadingOtp is generated
        if (driverStatus === "Accepted" && hasLoadingOtp) {
            card.collapse?.();
            return;
        }

        card.expand();

        // Already assigned to another driver -> disable click
        if (!isOpen && !isMine) {
            if (statusEl) {
                statusEl.text = "ALREADY ACCEPTED";
                statusEl.expand?.();
            }
            disableCard(card);
            setStatus("ALREADY ACCEPTED");
            return;
        }

        // GLOBAL LOCK RULE:
        // If this driver already has a LOCKED trip (accepted), lock all cards and route to OTP page.
        if (DRIVER_ACCEPTED_RECORD_ID) {
            // If the current card is the one already accepted by the driver:
            if (isMine) setStatus(ACCEPTED_BY_YOU_MSG);
            else setStatus(ACTIVE_TRIP_4H_MSG);

            lockCardToOtp(card, DRIVER_ACCEPTED_RECORD_ID);
            return;
        }

        // RULE A — mine already (rare in this list because list is Confirmed, but keep it)
        if (isMine) {
            if (statusEl) {
                statusEl.text = "Your trip";
                statusEl.expand?.();
            }

            enableCard(card, () => {
                const recordId = String(itemData?._id || "").trim();
                if (!recordId) return;
                wixLocation.to(`${ACTIVE_TRIP_PREFIX}/${encodeURIComponent(recordId)}`);
            });
            return;
        }

        // RULE B/C — open
        if (isOpen) {
            if (statusEl) {
                statusEl.text = "OPEN";
                statusEl.expand?.();
            }

            // RULE C — disabled if driver already has active trip
            if (DRIVER_HAS_ACTIVE_TRIP) {
                disableCard(card);
                setStatus("You already Accepted Trip");
                return;
            }

            // RULE B — clickable if no active trip
            enableCard(card, async () => {
                const blocked = await hasLockedTripIn4h(itemData?._id);
                if (blocked) {
                    setStatus("You already Accepted Trip");
                    return;
                }

                const jobId = String(itemData?.[JOBID_FIELD] || "").trim();
                if (!jobId) return;

                storeP4Payload(itemData);
                wixLocation.to(`/driveractivetrip/${encodeURIComponent(itemData._id)}`);
            });
            return;
        }

        // Fallback (should not happen due to checks)
        disableCard(card);
    });
}

function enableCard(card, handler) {
    try {
        card.style.cursor = "pointer";
        card.style.opacity = "1";
    } catch (_) {}

    try {
        card.onClick(() => handler());
    } catch (_) {}
}

function disableCard(card) {
    try {
        card.style.cursor = "not-allowed";
        card.style.opacity = "0.5";
    } catch (_) {}

    try {
        card.onClick(() => {});
    } catch (_) {}
}

function lockCardToOtp(card, acceptedRecordId) {
    try {
        card.style.cursor = "not-allowed";
        card.style.opacity = "0.5";
    } catch (_) {}

    try {
        card.onClick(() => {
            if (!acceptedRecordId) return;
            const now = Date.now();
            if (now - otpLockLastTapAt > 5000) {
                otpLockTapCount = 0;
            }
            otpLockLastTapAt = now;
            otpLockTapCount += 1;

            setStatus("You already Accepted Trip");

            if (otpLockTapCount < 2) {
                return;
            }

            otpLockTapCount = 0;
            try {
                session.setItem("otpEntryOk", "1");
            } catch (_) {}
            wixLocation.to(`/drivertripotp/${encodeURIComponent(acceptedRecordId)}`);
        });
    } catch (_) {}
}

function resetCardVisual(card) {
    try {
        card.style.cursor = "default";
        card.style.opacity = "1";
    } catch (_) {}
}

/* =========================================================
   4-HOUR GUARD now checks LOCKED trips (accepted)
========================================================= */
async function getLockedTripRecordIdIn4h() {
    try {
        const sinceIso = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();

        const res = await wixData
            .query(TRIPS_COLLECTION)
            .eq(STATUS_FIELD, "LOCKED")
            .eq(DRIVER_ASSIGN_FIELD, DRIVER_ID)
            .ge(ACCEPTED_TIME_FIELD, sinceIso)
            .descending(ACCEPTED_TIME_FIELD)
            .limit(1)
            .find();

        return res?.items?.[0]?._id || null;
    } catch (e) {
        log(`getLockedTripRecordIdIn4h error: ${e?.message || e}`);
        return null;
    }
}

async function hasLockedTripIn4h(currentRecordId) {
    try {
        const sinceIso = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();

        const res = await wixData
            .query(TRIPS_COLLECTION)
            .eq(STATUS_FIELD, "LOCKED")
            .eq(DRIVER_ASSIGN_FIELD, DRIVER_ID)
            .ne("_id", currentRecordId)
            .ge(ACCEPTED_TIME_FIELD, sinceIso)
            .limit(1)
            .find();

        return (res.items?.length || 0) > 0;
    } catch (e) {
        log(`hasLockedTripIn4h error: ${e?.message || e}`);
        return false;
    }
}

async function resolveDriverId() {
    // 1) storage assist
    const stored = session.getItem(MEMBER_PROFILE_KEY) || local.getItem(MEMBER_PROFILE_KEY);
    if (stored) {
        session.setItem(MEMBER_PROFILE_KEY, stored);
        local.setItem(MEMBER_PROFILE_KEY, stored);
        return String(stored);
    }

    // 2) wix member session
    try {
        const member = await currentMember.getMember();
        if (member?._id) {
            session.setItem(MEMBER_PROFILE_KEY, member._id);
            local.setItem(MEMBER_PROFILE_KEY, member._id);
            return member._id;
        }
    } catch (_) {}

    return null;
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
            shipmentRate: Number(item?.Shipmentrate || item?.shipmentRate) || 0,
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
    try {
        await $w(DATASET_ID).refresh();
    } catch (_) {}
}

function bindPaginationOnce() {
    if (paginationBound) return;
    if (!exists(PAGINATION_ID) || !exists(DATASET_ID)) return;

    paginationBound = true;

    $w(PAGINATION_ID).onChange(async () => {
        await $w(DATASET_ID).loadPage($w(PAGINATION_ID).currentPage);
    });
}

async function syncPaginationToDataset(resetToFirst = false) {
    if (!exists(PAGINATION_ID) || !exists(DATASET_ID)) return;

    const totalPages = $w(DATASET_ID).getTotalPageCount() || 1;
    $w(PAGINATION_ID).totalPages = totalPages;

    if (resetToFirst) {
        $w(PAGINATION_ID).currentPage = 1;
        await $w(DATASET_ID).loadPage(1);
    }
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

function debugDatasetCounts() {
    if (!exists(DATASET_ID) || !exists(REPEATER_ID)) return;
    try {
        const count = $w(DATASET_ID).getTotalCount();
        const repData = $w(REPEATER_ID).data || [];
        log(`Dataset count: ${count} | Repeater items: ${repData.length}`);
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
