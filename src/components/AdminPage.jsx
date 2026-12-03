import React, { useState } from "react";
import { apiRequest } from "../services/api";
import { formatPhoneDisplay } from "../data/songs";

export default function AdminPage() {
  const [adminKey, setAdminKey] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [actionBusyId, setActionBusyId] = useState("");

  async function handleUnlock(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await apiRequest("/api/admin/overview", {
        method: "POST",
        body: JSON.stringify({ adminKey })
      });
      setData(res);
    } catch (err) {
      setError(err.message || "Access denied");
    } finally {
      setLoading(false);
    }
  }

  async function handlePaymentAction(paymentId, action) {
    setActionBusyId(paymentId);
    setError("");
    try {
      const res = await apiRequest("/api/admin/payment-action", {
        method: "POST",
        body: JSON.stringify({ adminKey, paymentId, action })
      });
      setData(prev => ({
        ...prev,
        users: res.users || prev.users,
        payments: res.payments || prev.payments,
        events: res.events || prev.events
      }));
    } catch (err) {
      setError(err.message || "Action failed");
    } finally {
      setActionBusyId("");
    }
  }

  return (
    <div className="admin-page">
      <div className="admin-container">
        <div className="admin-topbar">
          <h2><i className="fas fa-shield-alt" style={{ color: "var(--green)" }} /> Owner Private Dashboard</h2>
          <a href="/" className="outline-btn sm"><i className="fas fa-arrow-left" /> Back to Spotify</a>
        </div>

        {!data ? (
          <div className="admin-card" style={{ maxWidth: 440 }}>
            <p className="modal-desc">Server ke <code>ADMIN_SECRET</code> environment variable se verify karein:</p>
            <form className="auth-form" onSubmit={handleUnlock}>
              <div className="form-group">
                <label htmlFor="adminSecretInput">Admin Secret Key</label>
                <input
                  id="adminSecretInput"
                  type="password"
                  value={adminKey}
                  onChange={e => setAdminKey(e.target.value)}
                  placeholder="Enter server ADMIN_SECRET"
                  required
                />
              </div>
              {error && <p style={{ color: "#ff6b6b", fontSize: 13 }}>{error}</p>}
              <button type="submit" className="auth-submit-btn" disabled={loading}>
                {loading ? "Checking..." : "Unlock Private Dashboard"}
              </button>
            </form>
          </div>
        ) : (
          <>
            <div className="admin-grid">
              <div className="admin-stat"><small>Registered Users</small><strong>{data.users.length}</strong></div>
              <div className="admin-stat"><small>Pending Payments</small><strong>{(data.payments || []).filter(p => p.status === "pending").length}</strong></div>
              <div className="admin-stat"><small>Active Paid Subscriptions</small><strong>{data.users.filter(u => u.premium && u.premium.active && !u.premium.isTrial).length}</strong></div>
              <div className="admin-stat"><small>Logged Activity Events</small><strong>{data.events.length}</strong></div>
            </div>

            {error && <p style={{ color: "#ff6b6b", fontSize: 13 }}>{error}</p>}

            <div className="admin-card">
              <h3 style={{ marginBottom: 12 }}>UPI Payment Verification Queue</h3>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr><th>User</th><th>Mobile</th><th>Plan</th><th>Amount</th><th>UTR ID</th><th>Status</th><th>Action</th></tr>
                  </thead>
                  <tbody>
                    {(data.payments || []).map(p => (
                      <tr key={p.id}>
                        <td>{p.userName}</td>
                        <td>{p.userPhone}</td>
                        <td>{p.plan}</td>
                        <td>₹{p.price}</td>
                        <td><code>{p.utr}</code></td>
                        <td><span className={`status-pill ${p.status}`}>{p.status.toUpperCase()}</span></td>
                        <td>
                          {p.status === "pending" ? (
                            <div className="admin-actions-cell">
                              <button
                                type="button"
                                className="admin-btn-approve"
                                disabled={actionBusyId === p.id}
                                onClick={() => handlePaymentAction(p.id, "approve")}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="admin-btn-reject"
                                disabled={actionBusyId === p.id}
                                onClick={() => handlePaymentAction(p.id, "reject")}
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span>—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {(data.payments || []).length === 0 && <tr><td colSpan={7}>No payment requests submitted yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="admin-card">
              <h3 style={{ marginBottom: 12 }}>Recent Events (Signups, Logins &amp; Payments)</h3>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr><th>Event</th><th>Name</th><th>Mobile</th><th>Plan</th><th>Amount</th><th>Ref</th><th>Time</th></tr>
                  </thead>
                  <tbody>
                    {data.events.map(ev => (
                      <tr key={ev.id}>
                        <td>{ev.event}</td>
                        <td>{ev.name}</td>
                        <td>{ev.phone}</td>
                        <td>{ev.plan}</td>
                        <td>{ev.amount}</td>
                        <td>{ev.ref}</td>
                        <td>{ev.time}</td>
                      </tr>
                    ))}
                    {data.events.length === 0 && <tr><td colSpan={7}>No events recorded yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="admin-card">
              <h3 style={{ marginBottom: 12 }}>Registered Users</h3>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr><th>Name</th><th>Mobile</th><th>Email</th><th>Plan Status</th></tr>
                  </thead>
                  <tbody>
                    {data.users.map(u => (
                      <tr key={u.id}>
                        <td>{u.name}</td>
                        <td>{formatPhoneDisplay(u.phone)}</td>
                        <td>{u.email || "-"}</td>
                        <td>{u.premium && u.premium.active ? u.premium.plan : "Free"}</td>
                      </tr>
                    ))}
                    {data.users.length === 0 && <tr><td colSpan={4}>No users registered yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
