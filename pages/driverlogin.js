// ==========================================
// DRIVER LOGIN PAGE (FRONTEND) - LOCKED FINAL
// Page: /driverlogin (or your login page slug)
// Backend: backend/driver.jsw
// ==========================================

import { sendOTP } from "backend/driver";
import { session, local } from "wix-storage-frontend";
import wixLocation from "wix-location";
import wixWindow from "wix-window";

const OTP_PAGE = "/driverotp";
const VEHICLE_PAGE = "/drivervehicletype";

let sendingOtp = false;

function normalizePhone(p) {
  return (p || "").toString().trim().replace(/\s+/g, "");
}

$w.onReady(() => {
  // +971 enforcement (digits only after prefix)
  $w("#mobileInput").onInput(() => {
    let value = $w("#mobileInput").value || "";
    if (!value.startsWith("+971")) value = "+971";
    const afterPrefix = value.substring(4).replace(/\D/g, "");
    $w("#mobileInput").value = "+971" + afterPrefix;
  });

  $w("#sendOtpBtn").onClick(async () => {
    if (sendingOtp) return;
    sendingOtp = true;
    $w("#sendOtpBtn").disable();

    try {
      const phone = normalizePhone($w("#mobileInput").value);

      // Basic length check (backend does strict E.164 validation)
      if (!phone || phone.length < 8) {
        wixWindow.openLightbox("AlertBox", { message: "Please enter a valid mobile number." });
        return;
      }

      const res = await sendOTP(phone, "Driver");
      console.log("sendOTP res:", res);

      if (!res?.success) {
        wixWindow.openLightbox("AlertBox", { message: res?.error || "Failed to continue" });
        return;
      }

      // ✅ Storage-assist identity (LOCKED)
      session.setItem("phone", phone);
      if (res.memberProfileId) {
        session.setItem("memberProfileId", res.memberProfileId);
        local.setItem("memberProfileId", res.memberProfileId);
      }

      // ✅ Route based on backend decision (LOCKED)
      if (res.nextRoute === "dashboard") {
        wixLocation.to(`/driverdashboard/${encodeURIComponent(res.memberProfileId)}`);
        return;
      }

      if (res.nextRoute === "vehicle") {
        wixLocation.to(VEHICLE_PAGE);
        return;
      }

      // default: OTP page
      wixLocation.to(OTP_PAGE);
    } catch (err) {
      console.log("Login error:", err);
      wixWindow.openLightbox("AlertBox", { message: "Something went wrong. Check console." });
    } finally {
      $w("#sendOtpBtn").enable();
      sendingOtp = false;
    }
  });
});
