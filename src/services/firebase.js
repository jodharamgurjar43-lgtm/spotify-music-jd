import { initializeApp } from "firebase/app";
import { RecaptchaVerifier, getAuth, signInWithPhoneNumber } from "firebase/auth";

export const firebaseConfig = {
  apiKey: "AIzaSyChdjaGCmfGnViGJG-88LQAohDB2IWBfik",
  authDomain: "jd-spotify.firebaseapp.com",
  projectId: "jd-spotify",
  storageBucket: "jd-spotify.firebasestorage.app",
  messagingSenderId: "188716009637",
  appId: "1:188716009637:web:3c5cb8bb6588e4ea4b254c"
};

const firebaseApp = initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);

function mapFirebaseOtpError(err) {
  const code = (err && err.code) || "";
  if (code === "auth/operation-not-allowed") {
    return "Firebase Console -> Authentication -> Sign-in method -> Phone ko Enable karein!";
  }
  if (code === "auth/billing-not-enabled") {
    return "Firebase Phone SMS ke liye project ko Blaze Plan par upgrade karna zaroori hai!";
  }
  if (code === "auth/unauthorized-domain") {
    return `Firebase -> Authentication -> Settings -> Authorized domains me "${window.location.hostname}" add karein!`;
  }
  if (code === "auth/invalid-phone-number") {
    return "Valid 10-digit mobile number daalein!";
  }
  if (code === "auth/invalid-verification-code") {
    return "Galat OTP! SMS me aaya 6-digit code dobara check karein.";
  }
  if (code === "auth/code-expired") {
    return "OTP expire ho gaya hai — dobara Send OTP karein!";
  }
  if (code === "auth/too-many-requests") {
    return "Bahut zyada OTP requests — thodi der baad try karein!";
  }
  return (err && err.message) || "Firebase OTP error";
}

export async function sendFirebasePhoneOtp(phone10, containerId = "recaptcha-container") {
  try {
    if (window._spotifyRecaptchaVerifier) {
      try { window._spotifyRecaptchaVerifier.clear(); } catch (_) {}
      window._spotifyRecaptchaVerifier = null;
    }
    const container = document.getElementById(containerId);
    if (container) container.innerHTML = "";

    const verifier = new RecaptchaVerifier(firebaseAuth, containerId, { size: "invisible" });
    window._spotifyRecaptchaVerifier = verifier;

    const confirmationResult = await signInWithPhoneNumber(firebaseAuth, `+91${phone10}`, verifier);
    return confirmationResult;
  } catch (err) {
    if (window._spotifyRecaptchaVerifier) {
      try { window._spotifyRecaptchaVerifier.clear(); } catch (_) {}
      window._spotifyRecaptchaVerifier = null;
    }
    throw new Error(mapFirebaseOtpError(err));
  }
}

export async function verifyFirebasePhoneOtp(confirmationResult, otp6) {
  if (!confirmationResult) {
    throw new Error("Pehle Send OTP button par click karein!");
  }
  try {
    const cred = await confirmationResult.confirm(String(otp6 || "").trim());
    const idToken = await cred.user.getIdToken();
    return { idToken, phoneNumber: cred.user.phoneNumber };
  } catch (err) {
    throw new Error(mapFirebaseOtpError(err));
  }
}
