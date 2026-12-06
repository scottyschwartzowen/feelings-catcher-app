const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

initializeApp();

const database = getFirestore();

// Must be the full https:// address of the deployed app
const APP_URL = "https://feelings-catcher-54b32.web.app";

// Send one notification to every device a user has registered.
// A dead device never stops the others, and its registration is removed.
async function sendToUser(userId, title, body) {
  const installations = database
    .collection("users")
    .doc(userId)
    .collection("notificationInstallations");

  const registrations = await installations.get();

  // The document ID is the Firebase Installation ID (FID)
  const installationIds = registrations.docs.map((doc) => doc.id);

  console.log(`Found ${installationIds.length} installations`);
  if (installationIds.length === 0) return 0;

  const results = await Promise.allSettled(
    installationIds.map((installationId) =>
      getMessaging().send({
        fid: installationId,
        notification: { title, body },
        webpush: { fcmOptions: { link: APP_URL } },
      }),
    ),
  );

  // Sends a notification to all of a user's devices and removes stale registrations
  const staleCleanups = [];
  results.forEach((result, index) => {
    if (result.status !== "rejected") return;

    if (result.reason?.code === "messaging/installation-id-not-registered") {
      console.log(`Removing stale installation ${installationIds[index]}`);
      staleCleanups.push(installations.doc(installationIds[index]).delete());
    } else {
      console.error("Send failed:", result.reason);
    }
  });
  await Promise.all(staleCleanups);

  const sent = results.filter((result) => result.status === "fulfilled").length;
  console.log(`Sent ${sent} of ${results.length} notifications`);
  return sent;
}

// A new feeling was added: tell the owner's devices
exports.notifyOwnerAboutFeeling = onDocumentCreated(
  "feelings/{feelingId}",
  async (event) => {
    const feeling = event.data?.data();
    if (!feeling) {
      console.log("No feeling data was found");
      return;
    }

    const userId = feeling.ownerUid;
    if (!userId) {
      console.log("Feeling has no ownerUid");
      return;
    }

    await sendToUser(
      userId,
      "Feelings Catcher",
      "A new feeling was added to your account.",
    );
  },
);

// Every minute: send the reminders that have come due and mark them as sent
exports.sendDueReminders = onSchedule("every 1 minutes", async () => {
  const now = Date.now();

  // Needs the index in firestore.indexes.json
  const due = await database
    .collection("feelings")
    .where("reminderSent", "==", false)
    .where("reminderAtMs", "<=", now)
    .get();

  for (const feelingDoc of due.docs) {
    const feeling = feelingDoc.data();

    try {
      if (feeling.ownerUid) {
        await sendToUser(
          feeling.ownerUid,
          "Feelings Catcher reminder",
          `Time to check in on: ${feeling.title || "your feeling"}`,
        );
      }
      await feelingDoc.ref.update({ reminderSent: true, reminderSentAtMs: now });
    } catch (error) {
      // Left unsent, so the next run tries again
      console.error(`Reminder for ${feelingDoc.id} failed:`, error);
    }
  }
});
