const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

initializeApp();

const database = getFirestore();

// Must be the full https:// address of the deployed app
const APP_URL = "https://feelings-catcher-54b32.web.app";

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

    // Find the notification installations saved for this user
    const registrations = await database
      .collection("users")
      .doc(userId)
      .collection("notificationInstallations")
      .get();

    // The document ID is the Firebase Installation ID (FID)
    const installationIds = registrations.docs.map(
      (registration) => registration.id,
    );

    console.log(`Found ${installationIds.length} installations`);
    if (installationIds.length === 0) {
      console.log("No installations found; no notifications sent.");
      return;
    }

    // Create one notification message for each registered device
    const messages = installationIds.map((installationId) => ({
      fid: installationId,
      notification: {
        title: "Feelings Catcher",
        body: "A new feeling was added to your account.",
      },
      webpush: {
        fcmOptions: {
          link: APP_URL,
        },
      },
    }));

    // allSettled: one dead device must not stop the others from being notified
    const results = await Promise.allSettled(
      messages.map((message) => getMessaging().send(message)),
    );

    // Send the notifications
    const sent = results.filter((result) => result.status === "fulfilled");

    // Removes stale device registrations when notification delivery fails.
    const staleCleanups = [];
    results.forEach((result, index) => {
      if (result.status !== "rejected") return;

      if (result.reason?.code === "messaging/installation-id-not-registered") {
        // The device is gone: remove its registration so we stop trying
        console.log(`Removing stale installation ${installationIds[index]}`);
        staleCleanups.push(
          database
            .collection("users")
            .doc(userId)
            .collection("notificationInstallations")
            .doc(installationIds[index])
            .delete(),
        );
      } else {
        console.error("Send failed:", result.reason);
      }
    });
    await Promise.all(staleCleanups);

    console.log(`Sent ${sent.length} of ${results.length} notifications`);
  },
);

exports.sendDueReminders = onSchedule("every 1 minutes", async () => {
  const pendingReminders = await database
    .collection("feelings")
    .where("reminderSent", "==", false)
    .get();

  const now = Date.now();
  for (const observationDoc of pendingReminders.docs) {
    const observation = observationDoc.data();
    if (!observation.reminderAtMs || observation.reminderAtMs > now) continue;

    const userId = observation.ownerUid;
    if (!userId) {
      await observationDoc.ref.update({ reminderSent: true });
      continue;
    }

    const registrations = await database
      .collection("users")
      .doc(userId)
      .collection("notificationInstallations")
      .get();

    const installationIds = registration.doc.map(
      (registrations = registrations.id),
    );

    const messages = installationIds.map((installationId) => ({
      fid: installationId,
      notification: {
        title: "Feelings Catcher reminder",
        body: (observation.title || "Your observation") + " is due",
      },
      webpush: {
        fcmOptions: {
          link: APP_URL,
        },
      },
    }));

    if (messages.length) {
      await Promise.all(
        messages.map((message) => getMessaging().send(message)),
      );
    }
    await observationDoc.ref.update({
      reminderSent: true,
      reminderSentAtMs: now,
    });
  }
});
