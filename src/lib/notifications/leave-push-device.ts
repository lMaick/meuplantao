/** Release this browser's push subscription before discarding the sign-in session. */
export async function leavePushDevice() {
  try {
    if (!("serviceWorker" in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return;
    // Either action stops future deliveries. Try both even if one service is offline.
    await Promise.allSettled([
      subscription.unsubscribe(),
      fetch("/api/notifications/push", {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: subscription.endpoint }), signal: AbortSignal.timeout(3000),
      }),
    ]);
  } catch {
    // A browser that disallows notifications must still allow sign-out.
  } finally {
    try { localStorage.removeItem("meuplantao.push.owner"); } catch { /* Storage disabled. */ }
  }
}
