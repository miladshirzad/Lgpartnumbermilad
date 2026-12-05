/* LG Parts Web Push client.
   Supabase URL and anon key are public client settings.
   The VAPID private key must remain only in GitHub Actions secrets. */
const PUSH_CONFIG = {
  supabaseUrl: "https://ehiuuezmjodhoweasjfn.supabase.co",
  supabaseAnonKey: "sb_publishable_rGDlhFO3LgHIJNPx9hm-DA_NiECuNWz",
  vapidPublicKey: "BM1JWNL1vWFomRpBbkUz9BInHeZcfJrchFY0RblOTVbFvH7eRUeE9OfVuBb3iiRW9a9-80KaKAZIPwpCPJV7f-U"
};

function urlBase64ToUint8Array(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

async function getSubscriptionForCurrentVapid(registration) {
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) return null;

  const currentKey = subscription.options && subscription.options.applicationServerKey;
  const expectedKey = urlBase64ToUint8Array(PUSH_CONFIG.vapidPublicKey);
  const currentBytes = currentKey ? new Uint8Array(currentKey) : null;
  const matches = currentBytes &&
    currentBytes.length === expectedKey.length &&
    currentBytes.every((value, index) => value === expectedKey[index]);

  if (!matches) {
    await subscription.unsubscribe();
    subscription = null;
  }
  return subscription;
}

/* صدای کوتاه اعلان سایت؛ با کلیک کاربر فعال می‌شود. */
let lgPartsAudioContext = null;
let lgPartsAudioUnlocked = false;

function playLgPartsChime(unlockFromUserGesture = false) {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    if (!lgPartsAudioContext) {
      if (!unlockFromUserGesture) return false;
      lgPartsAudioContext = new AudioContextClass();
    }
    if (!lgPartsAudioUnlocked && !unlockFromUserGesture) return false;
    if (lgPartsAudioContext.state === "suspended") lgPartsAudioContext.resume();

    const ctx = lgPartsAudioContext;
    const now = ctx.currentTime;
    // صدای شماره ۳: سه نت کوتاه و دوستانه
    [659.25, 783.99, 987.77].forEach((frequency, index) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + index * 0.14;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.11, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.30);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.32);
    });
    if (unlockFromUserGesture) lgPartsAudioUnlocked = true;
    return true;
  } catch (error) {
    console.warn("پخش صدای اعلان ممکن نشد:", error);
    return false;
  }
}

window.playLgNotificationSound = playLgPartsChime;

function setPushStatus(message, color) {
  const status = document.getElementById("pushStatus");
  if (!status) return;
  status.textContent = message;
  status.style.color = color || "#777";
}

async function saveSubscription(subscription) {
  // Use a plain INSERT. PostgREST upsert (ON CONFLICT DO NOTHING)
  // requires SELECT visibility under RLS, which anonymous clients must not have
  // for this table because it contains private push endpoints and keys.
  const endpoint = PUSH_CONFIG.supabaseUrl.replace(/\/$/, "") +
    "/rest/v1/push_subscriptions";

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": PUSH_CONFIG.supabaseAnonKey,
      "Prefer": "return=minimal"
    },
    body: JSON.stringify({
      endpoint: subscription.endpoint,
      subscription: subscription.toJSON(),
      updated_at: new Date().toISOString()
    })
  });

  if (!response.ok) {
    let detail = "";
    try { detail = await response.text(); } catch (_) {}
    // An existing endpoint is already registered; treat unique conflict as success.
    let payload = null;
    try { payload = JSON.parse(detail); } catch (_) {}
    if (response.status === 409 && payload && payload.code === "23505") return;
    throw new Error("ذخیره اشتراک در سرور ناموفق بود (HTTP " +
      response.status + ")" + (detail ? ": " + detail.slice(0, 180) : ""));
  }
}

async function registerPushSubscription() {
  const button = document.getElementById("enablePushButton");
  if (!button) return;

  try {
    // همان کلیک کاربر، صدای سایت را آزاد می‌کند و صدای آزمایشی می‌زند.
    playLgPartsChime(true);
    if (lgPartsAudioContext && lgPartsAudioContext.state === "suspended") {
      await lgPartsAudioContext.resume();
    }
    if (!window.isSecureContext) throw new Error("اعلان گوشی فقط روی اتصال امن HTTPS فعال می‌شود.");
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      throw new Error("این مرورگر از اعلان Push پشتیبانی نمی‌کند.");
    }
    if (PUSH_CONFIG.supabaseUrl === "SUPABASE_PROJECT_URL" ||
        PUSH_CONFIG.supabaseAnonKey === "SUPABASE_ANON_KEY") {
      throw new Error("اتصال Supabase هنوز تنظیم نشده است؛ فعال‌سازی فعلاً کامل نیست.");
    }
    if (Notification.permission === "denied") {
      throw new Error("مجوز اعلان قبلاً رد شده است؛ از تنظیمات گوشی، اعلان این سایت را مجاز کن.");
    }

    button.disabled = true;
    setPushStatus("در حال بررسی و ثبت اشتراک اعلان...");
    const permission = Notification.permission === "granted"
      ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") throw new Error("اجازه اعلان داده نشد.");

    const registration = await navigator.serviceWorker.ready;
    let subscription = await getSubscriptionForCurrentVapid(registration);
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(PUSH_CONFIG.vapidPublicKey)
      });
    }

    await saveSubscription(subscription);
    button.disabled = false;
    setPushStatus("اعلان گوشی فعال است؛ صدای سایت هم با همین دکمه آزمایش می‌شود.", "#187a36");
  } catch (error) {
    setPushStatus(error.message || "فعال‌سازی اعلان ناموفق بود.", "#b3261e");
    button.disabled = false;
  }
}

async function showExistingPushState() {
  const button = document.getElementById("enablePushButton");
  if (!button || !("Notification" in window) || !("serviceWorker" in navigator)) return;
  if (Notification.permission === "denied") {
    setPushStatus("اعلان این سایت در تنظیمات مرورگر مسدود شده است.", "#b3261e");
    return;
  }
  if (Notification.permission !== "granted") return;

  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await getSubscriptionForCurrentVapid(registration);
    if (!subscription) return;

    setPushStatus("اشتراک گوشی پیدا شد؛ در حال تأیید ذخیره آن در سرور...");
    await saveSubscription(subscription);
    button.style.display = "";
    button.disabled = false;
    setPushStatus("اشتراک اعلان در سرور تأیید شد؛ برای فعال‌کردن صدای سایت همین دکمه را بزن.", "#187a36");
  } catch (error) {
    button.style.display = "";
    button.disabled = false;
    setPushStatus("اشتراک گوشی وجود دارد، اما ذخیره آن در سرور تأیید نشد. " +
      (error.message || ""), "#b3261e");
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const button = document.getElementById("enablePushButton");
  if (button) button.addEventListener("click", registerPushSubscription);
  showExistingPushState();
});
