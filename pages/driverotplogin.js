// OTP PAGE (FRONTEND) - LOCKED FINAL
// Page: /driverotp
// Backend file: backend/driver.jsw
// ==========================================

import { verifyOtp, sendOTP } from "backend/driver";
import { session, local } from "wix-storage-frontend";
import wixLocation from "wix-location";

const VEHICLE_PAGE = "/drivervehicletype";

let timerInterval;
let countdown = 59;
let verifying = false;
let resending = false;

function normalizePhone(p) {
  return (p || "").toString().trim().replace(/\s+/g, "");
}

function showError(message) {
  $w("#errorText").text = message || "";
  $w("#errorText").show();
}

function hideError() {
  $w("#errorText").hide();
}

function startOtpTimer() {
  clearInterval(timerInterval);
  countdown = 59;

  $w("#resendOtpLink").hide();
  $w("#timerText").show();
  $w("#timerText").text = `Resend OTP in ${countdown}s`;

  timerInterval = setInterval(() => {
    countdown--;
    if (countdown <= 0) {
      clearInterval(timerInterval);
      $w("#timerText").hide();
      $w("#resendOtpLink").show();
    } else {
      $w("#timerText").text = `Resend OTP in ${countdown}s`;
    }
  }, 1000);
}

$w.onReady(() => {
  hideError();
  $w("#otpInput").value = "";

  // Enforce 6 digits only
  $w("#otpInput").onInput(() => {
    $w("#otpInput").value = ($w("#otpInput").value || "").replace(/\D/g, "").slice(0, 6);
  });

  startOtpTimer();

  // ------------------------
  // RESEND OTP
  // ------------------------
  $w("#resendOtpLink").onClick(async () => {
    if (resending) return;
    resending = true;
    hideError();

    try {
      const phone = normalizePhone(session.getItem("phone"));
      if (!phone) {
        showError("Session expired. Please login again.");
        return;
      }

      startOtpTimer();

      const res = await sendOTP(phone, "Driver");
      console.log("resendOTP res:", res);

      if (!res?.success) {
        showError(res?.error || "Failed to resend OTP");
        return;
      }

      // Keep identity in session/local if backend returned it
      if (res.memberProfileId) {
        session.setItem("memberProfileId", res.memberProfileId);
        local.setItem("memberProfileId", res.memberProfileId);
      }
    } catch (e) {
      console.log("Resend error:", e);
      showError("Failed to resend OTP");
    } finally {
      resending = false;
    }
  });

  // ------------------------
  // SUBMIT OTP
  // ------------------------
  $w("#submitBtn").onClick(async () => {
    if (verifying) return;
    verifying = true;

    $w("#submitBtn").disable();
    hideError();

    try {
      const phone = normalizePhone(session.getItem("phone"));
      const otp = ($w("#otpInput").value || "").replace(/\D/g, "");

      if (!phone) {
        showError("Session expired. Please login again.");
        return;
      }

      if (otp.length !== 6) {
        showError("Please enter 6-digit OTP.");
        return;
      }

      const res = await verifyOtp(phone, otp);
      console.log("verifyOtp res:", res);

      if (!res?.success) {
        showError(res?.message || "Invalid OTP");
        return;
      }

      // ✅ Store identity (LOCKED storage assist)
      session.setItem("memberProfileId", res.memberProfileId);
      local.setItem("memberProfileId", res.memberProfileId);

      // ✅ Route from backend (LOCKED)
      if (res.nextRoute === "vehicle") {
        wixLocation.to(VEHICLE_PAGE);
        return;
      }

      // default dashboard
      wixLocation.to(`/driverdashboard/${encodeURIComponent(res.memberProfileId)}`);
    } catch (e) {
      console.log("OTP error:", e);
      showError("Something went wrong. Check console.");
    } finally {
      $w("#submitBtn").enable();
      verifying = false;
    }
  });
});
