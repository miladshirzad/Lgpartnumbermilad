import os, json, hashlib, requests
from pywebpush import webpush, WebPushException

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SERVICE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
VAPID_PRIVATE = os.environ["VAPID_PRIVATE_KEY"]
VAPID_EMAIL = os.environ.get("VAPID_CLAIMS_EMAIL") or "mailto:122708472+miladshirzad@users.noreply.github.com"
RUN_ID = os.environ.get("GITHUB_RUN_ID", "manual")
HEADERS = {"apikey": SERVICE_KEY, "Content-Type": "application/json"}
# Supabase sb_secret_* keys are API keys, not JWTs; do not send them as Bearer tokens.
if not SERVICE_KEY.startswith("sb_secret_"):
    HEADERS["Authorization"] = f"Bearer {SERVICE_KEY}"

def db_get(table, params):
    r = requests.get(f"{SUPABASE_URL}/rest/v1/{table}", headers=HEADERS, params=params, timeout=30)
    if not r.ok:
        raise RuntimeError(f"Supabase GET {table} failed ({r.status_code}): {r.text[:1000]}")
    return r.json()

def db_post(table, payload):
    h = dict(HEADERS)
    h["Prefer"] = "return=minimal"
    r = requests.post(f"{SUPABASE_URL}/rest/v1/{table}", headers=h, json=payload, timeout=30)
    r.raise_for_status()

with open("notifications.json", encoding="utf-8") as f:
    notifications = json.load(f)
subscriptions = db_get("push_subscriptions", {"select":"endpoint,subscription"})
sent = 0
failed = 0

# Send only actual SeaTable messages on every manual run; no synthetic test notification.
for item in notifications:
    if str(item.get("Push", "")).strip() != "1":
        continue
    source_title = str(item.get("Titel") or "").strip()
    message = str(item.get("Message") or "").strip()
    if not (source_title or message):
        continue
    title = "پیام از شرکت"
    body = f"{source_title} — {message}" if source_title and message else (source_title or message)
    image = str(item.get("Image") or "")
    stamp = str(item.get("Time") or "")
    canonical = json.dumps([source_title, stamp, message, image], ensure_ascii=False, separators=(",",":"))
    # Include the workflow run ID so the same SeaTable message can be sent again next run.
    notification_hash = hashlib.sha256(f"{RUN_ID}:{canonical}".encode()).hexdigest()
    for row in subscriptions:
        endpoint = row["endpoint"]
        endpoint_hash = hashlib.sha256(endpoint.encode()).hexdigest()
        payload = json.dumps({
            "title": title,
            "body": body,
            "image": image,
            "url": "https://miladshirzad.github.io/Lgpartnumbermilad/"
        }, ensure_ascii=False)
        try:
            webpush(
                subscription_info=row["subscription"],
                data=payload,
                vapid_private_key=VAPID_PRIVATE,
                vapid_claims={"sub":VAPID_EMAIL}
            )
            db_post("push_deliveries", {
                "notification_hash": notification_hash,
                "endpoint_hash": endpoint_hash
            })
            sent += 1
        except WebPushException as exc:
            failed += 1
            status = getattr(getattr(exc, "response", None), "status_code", None)
            print(f"Push failed ({status}); endpoint retained.")
        except Exception as exc:
            failed += 1
            print(f"Push error: {type(exc).__name__}: {exc}")

print(f"Push result: sent={sent}, failed={failed}, subscriptions={len(subscriptions)}")
