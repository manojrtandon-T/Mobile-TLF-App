import wixLocation from "wix-location";
import wixData from "wix-data";
import { session, local } from "wix-storage-frontend";

const LOGIN_PAGE = "/client-transtruckslogin";

const DATASET_ID = "#dataset2";
const REPEATER_ID = "#tripsRepeater";
const CARD_ID = "#tripCard";

const CLIENT_FIELD = "clientId";
const STATUS_FIELD = "status";
const OTP_FIELD = "otp";
const JOBID_FIELD = "jobId";

let navigating = false;

$w.onReady(async function () {

    console.log("Client All Bookings Ready");

    const storedId = getStoredId();
    console.log("Stored userId:", storedId);

    if (!storedId) {
        wixLocation.to(LOGIN_PAGE);
        return;
    }
    if ($w(DATASET_ID)) {
        $w(DATASET_ID).onReady(async () => {

            const filter = wixData.filter()
                .eq("memberProfileId", storedId);

            await $w(DATASET_ID).setFilter(filter);
            await $w(DATASET_ID).refresh();

            const total = $w(DATASET_ID).getTotalCount();
            console.log("Filtered by memberProfileId:", storedId);
            console.log("Dataset count:", total);

            // 🔥 SHOW IT ON PAGE ALSO
            if ($w("#debugText")) {
                $w("#debugText").text = "Count: " + total;
                $w("#debugText").show();
            }
        });
    }

    setupRepeater();
});

function getStoredId() {
    return (
        session.getItem("memberProfileId") ||
        local.getItem("memberProfileId")
    );
}

function setupRepeater() {

    if (!$w(REPEATER_ID)) return;

    $w(REPEATER_ID).onItemReady(($item, itemData) => {

        const card = $item(CARD_ID);
        if (!card) return;

        card.onClick(() => {

            if (navigating) return;

            const storedId = getStoredId();
            const jobId = itemData[JOBID_FIELD];

            if (!jobId) return;

            if (itemData[CLIENT_FIELD] !== storedId) {
                console.log("Blocked unauthorized booking access");
                return;
            }

            navigating = true;
            wixLocation.to(`/cargoconfirmed/${jobId}`);
        });
    });
}
