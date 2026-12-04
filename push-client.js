/* LG Parts Web Push client.
   Configure these two public values after creating the Supabase project. */
const PUSH_CONFIG = {
  supabaseUrl: "SUPABASE_PROJECT_URL",
  supabaseAnonKey: "SUPABASE_ANON_KEY",
  vapidPublicKey: "BDLJ_reVPMPnCyVjpQJWeHvlUF3d-60UlOyjrUafDV0Zj7nBklqSoK5rl0-7BZSIk3Ks-RgwLmD68KFd5vGxkVw"
};

function urlBase64ToUint8Array(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}

async function registerPushSubscription() {
  const button = document.getElementById("enablePushButton");
  const status = document.getElementById("pushStatus");
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      throw new Error("مرورگر از Web Push پشتیبانی نمی‌کند.");
    }
    if (PUSH_CONFIG.supabaseUrl === "SUPABASE_PROJECT_URL" ||
        PUSH_CONFIG.supabaseAnonKey === "SUPABASE_ANON_KEY") {
      throw new Error("ابتدا تنظیمات Supabase در push-client.js باید تکمیل شود.");
    }
    if (Notification.permission === "denied") {
      throw new Error("مجوز اعلان قبلاً رد شده؛ آن را از تنظیمات سایت فعال کن.");
    }
    button.disabled = true;
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("مجوز اعلان داده نشد.");
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(PUSH_CONFIG.vapidPublicKey)
      });
    }
    const response = await fetch(PUSH_CONFIG.supabaseUrl.replace(/\/$/, "") +
      "/rest/v1/push_subscriptions?on_conflict=endpoint", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": PUSH_CONFIG.supabaseAnonKey,
        "Authorization": "Bearer " + PUSH_CONFIG.supabaseAnonKey,
        "Prefer": "resolution=merge-duplicates,return=minimal"
      },
      body: JSON.stringify({ endpoint: subscription.endpoint, subscription: subscription.toJSON(), updated_at: new Date().toISOString() })
    });
    if (!response.ok) throw new Error("ذخیره اشتراک ناموفق بود: HTTP " + response.status);
    status.textContent = "اعلان گوشی فعال شد.";
    status.style.color = "#187a36";
    button.textContent = "اعلان‌ها فعال است";
  } catch (error) {
    status.textContent = error.message || "فعال‌سازی اعلان ناموفق بود.";
    status.style.color = "#b3261e";
    button.disabled = false;
  }
}
window.addEventListener("DOMContentLoaded", () => {
  const button = document.getElementById("enablePushButton");
  if (button) button.addEventListener("click", registerPushSubscription);
});
