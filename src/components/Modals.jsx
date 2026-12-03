import React, { useEffect, useRef, useState } from "react";
import { DEFAULT_PLANS, formatPhoneDisplay, formatRemainingTrial } from "../data/songs";

export function AuthModal({ isOpen, initialTab, otpEnabled, onClose, onSignup, onLogin, onSendOtp }) {
  const [tab, setTab] = useState(initialTab || "signup");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [signupOtp, setSignupOtp] = useState("");
  const [signupOtpState, setSignupOtpState] = useState({ sent: false, demoOtp: "", liveSms: false, cooldown: 0 });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab === "login" ? "login" : "signup");
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (signupOtpState.cooldown <= 0) return;
    const t = setInterval(() => {
      setSignupOtpState(prev => ({ ...prev, cooldown: Math.max(0, prev.cooldown - 1) }));
    }, 1000);
    return () => clearInterval(t);
  }, [signupOtpState.cooldown]);

  if (!isOpen) return null;

  async function handleSignupSendOtp() {
    setLoading(true);
    try {
      const res = await onSendOtp(phone, email, "signup");
      if (res && res.ok) {
        setSignupOtpState({
          sent: true,
          demoOtp: res.demoOtp || "",
          liveSms: Boolean(res.liveSms),
          liveEmail: Boolean(res.liveEmail),
          cooldown: 30
        });
      }
    } finally {
      setLoading(false);
    }
  }

  async function submitSignup(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const ok = await onSignup({ name, phone, otp: signupOtp, email, password });
      if (ok) {
        setName("");
        setPhone("");
        setSignupOtp("");
        setSignupOtpState({ sent: false, demoOtp: "", liveSms: false, cooldown: 0 });
        setEmail("");
        setPassword("");
      }
    } finally {
      setLoading(false);
    }
  }

  async function submitLogin(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const ok = await onLogin({ identifier, password: loginPassword });
      if (ok) {
        setIdentifier("");
        setLoginPassword("");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-header">
          <h3>
            <i className="fab fa-spotify" style={{ color: "var(--green)" }} />{" "}
            {tab === "signup" ? "Sign Up for Spotify" : "Log In to Spotify"}
          </h3>
          <button className="modal-close" onClick={onClose}><i className="fas fa-times" /></button>
        </div>
        <div className="modal-body">
          <div className="auth-tabs">
            <button type="button" className={`auth-tab ${tab === "signup" ? "active" : ""}`} onClick={() => setTab("signup")}>
              Sign Up
            </button>
            <button type="button" className={`auth-tab ${tab === "login" ? "active" : ""}`} onClick={() => setTab("login")}>
              Log In
            </button>
          </div>

          {tab === "signup" ? (
            <form className="auth-form" onSubmit={submitSignup}>
              <div className="trial-perk-banner">
                <i className="fas fa-gift" />
                <span>Sign Up karne par <strong>1 Day Free Premium Trial (24 hrs)</strong> bilkul free milega!</span>
              </div>
              <div className="form-group">
                <label htmlFor="signupName">Full Name</label>
                <input id="signupName" type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Apna naam likhein..." required />
              </div>
              <div className="form-group">
                <label htmlFor="signupEmail">Email Address <span className="label-opt">(Optional)</span></label>
                <input id="signupEmail" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" />
              </div>
              <div className="form-group">
                <label htmlFor="signupPhone">Mobile Number{otpEnabled ? " & Verification Code" : ""}</label>
                {otpEnabled ? (
                  <div className="otp-action-row">
                    <div className="phone-input-wrap" style={{ flex: 1 }}>
                      <span className="phone-prefix">+91</span>
                      <input id="signupPhone" type="tel" inputMode="numeric" maxLength={15} value={phone} onChange={e => setPhone(e.target.value)} placeholder="10-digit mobile number" required />
                    </div>
                    <button
                      type="button"
                      id="signupSendOtpBtn"
                      className="otp-send-btn"
                      disabled={loading || signupOtpState.cooldown > 0}
                      onClick={handleSignupSendOtp}
                    >
                      {signupOtpState.cooldown > 0 ? `${signupOtpState.cooldown}s` : (signupOtpState.sent ? "Resend" : "Send OTP")}
                    </button>
                  </div>
                ) : (
                  <div className="phone-input-wrap">
                    <span className="phone-prefix">+91</span>
                    <input id="signupPhone" type="tel" inputMode="numeric" maxLength={15} value={phone} onChange={e => setPhone(e.target.value)} placeholder="10-digit mobile number" required />
                  </div>
                )}
              </div>
              {otpEnabled && signupOtpState.sent && (
                <>
                  <div className="otp-info-box" id="signupOtpStatusBox">
                    {signupOtpState.liveSms ? (
                      <span>📲 +91 {phone} par 6-digit SMS OTP bhej diya gaya hai.</span>
                    ) : signupOtpState.liveEmail ? (
                      <span>📧 {email} par 6-digit verification OTP bhej diya gaya hai.</span>
                    ) : (
                      <span>🔐 Your 6-digit Verification Code: <strong>{signupOtpState.demoOtp}</strong></span>
                    )}
                  </div>
                  <div className="form-group">
                    <label htmlFor="signupOtpInput">Enter 6-Digit Verification OTP</label>
                    <input id="signupOtpInput" type="text" inputMode="numeric" maxLength={6} value={signupOtp} onChange={e => setSignupOtp(e.target.value)} placeholder="e.g. 482910" required />
                  </div>
                </>
              )}
              <div className="form-group">
                <label htmlFor="signupPassword">Password</label>
                <input id="signupPassword" type="password" minLength={6} value={password} onChange={e => setPassword(e.target.value)} placeholder="Minimum 6 characters" required />
              </div>
              <button type="submit" className="auth-submit-btn" disabled={loading}>
                {loading
                  ? (otpEnabled ? "Verifying & Creating..." : "Creating Account...")
                  : (otpEnabled ? "Verify OTP & Claim 1-Day Free Trial" : "Sign Up & Claim 1-Day Free Trial")}
              </button>
            </form>
          ) : (
            <form className="auth-form" onSubmit={submitLogin}>
              <div className="form-group">
                <label htmlFor="loginIdentifier">Mobile Number or Email</label>
                <input id="loginIdentifier" type="text" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="10-digit mobile ya email daalein" required />
              </div>
              <div className="form-group">
                <label htmlFor="loginPassword">Password</label>
                <input id="loginPassword" type="password" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} placeholder="Apna password daalein" required />
              </div>
              <button type="submit" className="auth-submit-btn" disabled={loading}>
                {loading ? "Logging In..." : "Log In"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function AccountModal({ isOpen, user, likedCount, onClose, onOpenPremium, onLogout }) {
  if (!isOpen || !user) return null;
  const initial = (user.name || user.phone || user.email || "U").trim().charAt(0).toUpperCase();
  const isActive = Boolean(user.premium && user.premium.active);
  const isTrial = Boolean(isActive && user.premium.isTrial);

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-header">
          <h3><i className="fas fa-user-circle" /> Your Account</h3>
          <button className="modal-close" onClick={onClose}><i className="fas fa-times" /></button>
        </div>
        <div className="modal-body">
          <div className="account-card">
            <div className="account-avatar">{initial}</div>
            <div className="account-meta">
              <h4>{user.name}</h4>
              <p>{formatPhoneDisplay(user.phone)}</p>
              <p>{user.email || "No email linked"}</p>
              <span className={`plan-badge ${isTrial ? "trial" : isActive ? "premium" : ""}`}>
                {isTrial ? "🎁 1-Day Free Trial" : isActive ? `👑 ${user.premium.plan} Premium` : "Free Plan"}
              </span>
            </div>
          </div>
          <div className="info-row"><span className="info-label">Mobile Auth</span><span className="info-value">{user.phone ? "✅ Mobile Verified" : "Email Account"}</span></div>
          <div className="info-row"><span className="info-label">Liked Songs</span><span className="info-value">{likedCount} songs</span></div>
          <div className="info-row">
            <span className="info-label">Subscription</span>
            <span className="info-value">
              {isTrial
                ? `1-Day Free Trial • ${formatRemainingTrial(user.premium.expiresAt)}`
                : isActive
                  ? `${user.premium.plan} (${user.premium.duration}) • Active`
                  : "Free (Basic)"}
            </span>
          </div>
          {user.pendingPayment && (
            <div className="pending-payment-banner" style={{ marginTop: 12, marginBottom: 0 }}>
              ⏳ <strong>{user.pendingPayment.plan} (₹{user.pendingPayment.price})</strong> Pending Verification • UTR: <code>{user.pendingPayment.utr}</code>
            </div>
          )}
          <div className="account-actions">
            <button type="button" className="play-featured-btn" onClick={() => { onClose(); onOpenPremium(); }} style={{ width: "100%", justifyContent: "center" }}>
              <i className="fas fa-crown" /> {isActive ? "Change / Upgrade Plan" : "Upgrade to Premium"}
            </button>
            <button type="button" className="cancel-timer-btn" onClick={onLogout}>
              <i className="fas fa-sign-out-alt" /> Log Out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function drawQrFallback(canvas, seedText) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const size = 180;
  const cells = 21;
  const cell = Math.floor(size / cells);
  const offset = Math.floor((size - cells * cell) / 2);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#000000";

  const drawFinder = (r0, c0) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        if (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)) {
          ctx.fillRect(offset + (c0 + c) * cell, offset + (r0 + r) * cell, cell, cell);
        }
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, cells - 7);
  drawFinder(cells - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      if ((r < 8 && c < 8) || (r < 8 && c >= cells - 8) || (r >= cells - 8 && c < 8)) continue;
      hash ^= (r * 31 + c * 17);
      hash = Math.imul(hash, 16777619);
      if ((hash >>> 0) % 2 === 0) ctx.fillRect(offset + c * cell, offset + r * cell, cell, cell);
    }
  }
}

export function PremiumModal({ isOpen, user, upiId, plans, onClose, onOpenSignup, onClaimTrial, onActivatePlan, onToast }) {
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [utrRef, setUtrRef] = useState("");
  const [qrFallback, setQrFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef(null);

  const planList = plans && plans.length ? plans : DEFAULT_PLANS;
  const upiUri = selectedPlan
    ? `upi://pay?pa=${upiId}&pn=Spotify%20Premium&tn=${encodeURIComponent("Spotify " + selectedPlan.name)}&am=${selectedPlan.price}&cu=INR`
    : "";

  useEffect(() => {
    if (!isOpen) {
      setSelectedPlan(null);
      setUtrRef("");
      setQrFallback(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (qrFallback && canvasRef.current && upiUri) {
      drawQrFallback(canvasRef.current, upiUri);
    }
  }, [qrFallback, upiUri]);

  if (!isOpen) return null;

  let trialDesc = "Mobile number se Sign Up karein aur 24 ghante ka Premium bilkul free paayein!";
  let trialBtnLabel = "Sign Up Free";
  let trialDisabled = false;

  if (user) {
    if (user.premium && user.premium.active && user.premium.isTrial) {
      trialDesc = `Aapka 1-Day Free Trial active hai (${formatRemainingTrial(user.premium.expiresAt)})`;
      trialBtnLabel = "Active Now";
      trialDisabled = true;
    } else if (user.premium && user.premium.active) {
      trialDesc = `Aapka ${user.premium.plan} Premium active hai!`;
      trialBtnLabel = "Subscribed";
      trialDisabled = true;
    } else if (!user.trialUsed) {
      trialDesc = "24 ghante ka 1-Day Free Trial bina payment ke turant chalu karein!";
      trialBtnLabel = "Claim 1-Day Free";
    } else {
      trialDesc = "1-Day Free Trial use ho chuka hai — neeche se plan chunein.";
      trialBtnLabel = "Trial Used";
      trialDisabled = true;
    }
  }

  async function confirmPayment() {
    if (!selectedPlan || busy) return;
    if (!user) {
      onToast("Payment submit karne ke liye pehle Sign Up / Log In karein!", "error");
      onOpenSignup();
      return;
    }
    const cleanUtr = String(utrRef || "").replace(/[^a-zA-Z0-9]/g, "");
    if (!/^[a-zA-Z0-9]{10,24}$/.test(cleanUtr)) {
      onToast("Valid 12-digit UPI UTR / Reference ID daalein!", "error");
      return;
    }
    setBusy(true);
    try {
      await onActivatePlan(selectedPlan, cleanUtr);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-wide">
        <div className="modal-header">
          <h3><i className="fas fa-crown" style={{ color: "#f5c518" }} /> Spotify Premium</h3>
          <button className="modal-close" onClick={onClose}><i className="fas fa-times" /></button>
        </div>
        <div className="modal-body">
          {!selectedPlan ? (
            <div>
              {user && user.pendingPayment && (
                <div className="pending-payment-banner">
                  ⏳ Aapka <strong>{user.pendingPayment.plan} (₹{user.pendingPayment.price})</strong> payment (UTR: <code>{user.pendingPayment.utr}</code>) owner verification ke liye pending hai!
                </div>
              )}
              <div className="trial-offer-box">
                <div className="trial-offer-text">
                  <strong><i className="fas fa-gift" /> 1-Day Free Trial</strong>
                  <p>{trialDesc}</p>
                </div>
                <button
                  type="button"
                  className="trial-cta-btn"
                  disabled={trialDisabled}
                  onClick={() => (!user ? onOpenSignup() : onClaimTrial())}
                >
                  {trialBtnLabel}
                </button>
              </div>
              <p className="modal-desc">Ya neeche apna Premium plan chunein aur UPI QR Code se turant activate karein:</p>
              <div className="plans-grid">
                {planList.map(p => (
                  <div
                    key={p.name}
                    className={`plan-card ${p.featured ? "featured" : ""}`}
                    onClick={() => { setQrFallback(false); setSelectedPlan(p); }}
                  >
                    {p.tag && <span className="plan-tag">{p.tag}</span>}
                    <div className="plan-top">
                      <span className="plan-name">{p.name}</span>
                      <span className="plan-price">₹{p.price}<small>{p.suffix}</small></span>
                    </div>
                    <p className="plan-sub">{p.desc}</p>
                    <button type="button" className="plan-select-btn">Pay via QR</button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <div className="qr-summary">
                <div>
                  <span className="qr-plan-label">Selected Plan</span>
                  <h4>{selectedPlan.name} ({selectedPlan.duration})</h4>
                </div>
                <div className="qr-amount">₹{selectedPlan.price}</div>
              </div>
              <div className="qr-box">
                {!qrFallback ? (
                  <img
                    className="qr-img"
                    alt="UPI Payment QR Code"
                    src="/upi-qr.png"
                    onError={() => setQrFallback(true)}
                  />
                ) : (
                  <canvas ref={canvasRef} className="qr-canvas" width={180} height={180} />
                )}
                <p className="qr-scan-hint">GPay, PhonePe, Paytm ya kisi bhi UPI app se scan karein</p>
                <div className="upi-controls-row">
                  <div className="upi-id-row">
                    <span>{upiId}</span>
                    <button
                      type="button"
                      className="upi-copy-btn"
                      onClick={() => {
                        if (navigator.clipboard) navigator.clipboard.writeText(upiId);
                        onToast(`UPI ID copied: ${upiId}`, "info");
                      }}
                    >
                      <i className="fas fa-copy" /> Copy
                    </button>
                  </div>
                  <a href={upiUri} className="upi-app-link">
                    <i className="fas fa-mobile-alt" /> Pay ₹{selectedPlan.price} App
                  </a>
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 12 }}>
                <label htmlFor="upiRefInput">12-Digit UPI Transaction / UTR ID</label>
                <input id="upiRefInput" type="text" value={utrRef} onChange={e => setUtrRef(e.target.value)} placeholder="e.g. 432189012345" required />
              </div>
              <p className="qr-demo-note">
                ℹ️ Upar diye QR code par ₹{selectedPlan.price} pay karne ke baad 12-digit UTR ID daalkar submit karein — verify hote hi Premium activate ho jayega.
              </p>
              <div className="qr-actions">
                <button type="button" className="outline-btn sm" onClick={() => setSelectedPlan(null)}>
                  <i className="fas fa-arrow-left" /> Back
                </button>
                <button type="button" className="play-featured-btn" disabled={busy} onClick={confirmPayment} style={{ flex: 1, justifyContent: "center", padding: "11px 18px", fontSize: 14 }}>
                  <i className="fas fa-check-circle" /> {busy ? "Submitting..." : (user ? "Submit UTR for Verification" : "Sign Up / Log In to Submit")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SleepModal({ isOpen, timerLeftSec, onSetTimer, onCancelTimer, onClose }) {
  const [customMins, setCustomMins] = useState("");
  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-header">
          <h3><i className="fas fa-moon" /> Sleep Timer</h3>
          <button className="modal-close" onClick={onClose}><i className="fas fa-times" /></button>
        </div>
        <div className="modal-body">
          <p className="modal-desc">Music automatically stop ho jaayegi:</p>
          <div className="timer-options">
            {[5, 10, 15, 30, 45, 60].map(m => (
              <button key={m} type="button" className="timer-opt" onClick={() => onSetTimer(m)}>{m} min</button>
            ))}
          </div>
          <div className="custom-timer">
            <input type="number" min={1} max={300} value={customMins} onChange={e => setCustomMins(e.target.value)} placeholder="Custom minutes..." />
            <button type="button" onClick={() => {
              const v = parseInt(customMins, 10);
              if (v > 0) { onSetTimer(v); setCustomMins(""); }
            }}>Set</button>
          </div>
          {timerLeftSec > 0 && (
            <>
              <div className="timer-status">⏱ Music stops in: {Math.floor(timerLeftSec / 60)}:{String(timerLeftSec % 60).padStart(2, "0")}</div>
              <button type="button" className="cancel-timer-btn" onClick={onCancelTimer}><i className="fas fa-times-circle" /> Cancel Timer</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function YtKeyModal({ isOpen, apiKey, onSave, onClear, onClose }) {
  const [val, setVal] = useState(apiKey || "");
  useEffect(() => { setVal(apiKey || ""); }, [apiKey, isOpen]);
  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-header">
          <h3><i className="fab fa-youtube" style={{ color: "#ff0000" }} /> Full Songs (YouTube API)</h3>
          <button className="modal-close" onClick={onClose}><i className="fas fa-times" /></button>
        </div>
        <div className="modal-body">
          <p className="modal-desc">Optional: Apni YouTube Data API v3 key save karein (ya Search bar mein direct YouTube link paste karein):</p>
          <div className="custom-timer">
            <input type="text" value={val} onChange={e => setVal(e.target.value)} placeholder="Paste YouTube Data API v3 key..." />
            <button type="button" onClick={() => onSave(val)}>Save</button>
          </div>
          {apiKey && (
            <>
              <div className="timer-status">✅ YouTube API Key active — Full songs enabled!</div>
              <button type="button" className="cancel-timer-btn" onClick={onClear} style={{ marginBottom: 14 }}>
                <i className="fas fa-trash" /> Remove Saved Key
              </button>
            </>
          )}
          <ol className="yt-modal-steps">
            <li>Google Cloud Console par jaayein aur free project banayein.</li>
            <li><strong>YouTube Data API v3</strong> enable karein.</li>
            <li>Credentials mein <strong>API Key</strong> create karke yahan paste karein.</li>
          </ol>
        </div>
      </div>
    </div>
  );
}
