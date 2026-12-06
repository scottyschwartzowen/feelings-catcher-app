# Feelings Catcher

## Description

Feelings Catcher is a feelings journal. It helps you notice an intense feeling in the moment, name it, and file it away as a journal entry, so you can look back later and see patterns in what you were doing and where you were whenever that feeling showed up.

It is designed for anyone who wants a quick, low-friction way to check in with their emotions, such as people practicing emotional awareness or tracking stress and anxiety over time.

The app is built with plain HTML, CSS, and JavaScript using Materialize CSS (hosted locally) and Firebase. You sign in with an account, your feelings are saved to Cloud Firestore, and a copy is kept on your device in IndexedDB so the app keeps working offline. Voice capture is a placeholder planned for a future update.

Live app: https://feelings-catcher-54b32.web.app

## Features

- **Accounts:** email and password sign-in with Firebase Authentication. Each person sees only their own feelings.
- **Create, read, update and delete feelings** that work online and offline.
- **Offline-first storage:** every change is saved on the device first, then synchronized to Firebase. Each feeling shows whether it is _Waiting to sync_ or _Synced_.
- **Calendar:** a month view with a colored dot for each feeling type logged that day. Tap a day to read its entries.
- **Location:** optionally add a place to a feeling, typed in or filled in with "Use my current location" (the latitude and longitude are saved with it).
- **Reminders:** an optional daily reminder and weekly check-in on the Profile page, plus an optional one-time reminder on any feeling.
- **Push notifications:** an optional notification on your devices when a feeling is added to your account, and when a feeling reminder is due.
- **Installable and offline:** a web app manifest and service worker let you install the app and open it without a connection.
- **Profile page:** shows your name and email and lets you change your display name.
- **Light and dark themes**, with dark as the default.

## Setup and Run

**Requirements:** a Firebase project, [Node.js](https://nodejs.org) 22 or later, and the Firebase CLI (`npm install -g firebase-tools`).

### 1. Set up Firebase

In the [Firebase console](https://console.firebase.google.com):

1. Create a project and add a **Web app**.
2. **Authentication:** enable the **Email/Password** sign-in method.
3. **Firestore Database:** create a database. The security rules are deployed from this project (see below).
4. **Cloud Messaging:** under Project settings → Cloud Messaging, generate a **Web Push certificate** (VAPID key pair).
5. **Cloud Functions** need the **Blaze** (pay as you go) plan.

In [Google Cloud Console](https://console.cloud.google.com), create an API key with the **Maps JavaScript API** and **Geocoding API** enabled. Restrict it to **HTTP referrers** for your site addresses, for example `https://your-project.web.app/*` and `http://127.0.0.1:5500/*`.

### 2. Required configuration

Paste your own values into these files:

| Value                       | File and name                                                         | Where to find it                                      |
| --------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------- |
| Firebase web app config     | `firebaseConfig` in `js/firebaseConfig.js`, and at the top of `sw.js` | Firebase console → Project settings → Your apps       |
| Web Push (VAPID) public key | `VAPID_PUBLIC_KEY` in `js/notifications.js`                           | Firebase console → Project settings → Cloud Messaging |
| Deployed app address        | `APP_URL` in `functions/index.js` (the full `https://` address)       | Firebase console → Hosting                            |
| Google Maps API key         | `GOOGLE_MAPS_API_KEY` in `js/location.js`                             | Google Cloud Console → APIs & Services → Credentials  |
| Firebase project ID         | `.firebaserc` (or run `firebase use --add`)                           | Firebase console → Project settings                   |

The Firebase web config, VAPID public key and Maps key are meant to be public in a browser app. Your data is protected by the security rules below, and the Maps key by its referrer restriction.

### 3. Install the function packages

```bash
cd functions
npm install
cd ..
```

### 4. Run locally

Serve the project folder from its root with any static server, because the app uses root-relative paths such as `/sw.js`. For example, use the VS Code **Live Server** extension, or:

```bash
npx serve -l 5500 .
```

Then open `http://127.0.0.1:5500` (or `http://localhost:5500`). If you use `127.0.0.1`, add it under Firebase console → Authentication → Settings → Authorized domains. The service worker and push notifications work on `localhost` and on HTTPS.

### 5. Deploy

From the project root (the folder with `firebase.json`):

```bash
firebase login
firebase deploy --only firestore,functions,hosting
```

This publishes the security rules, the Firestore index, the two Cloud Functions and the app. The first deploy of a scheduled function can take a few minutes while Google sets up Cloud Scheduler. If it fails on a permissions error, wait a few minutes and run it again. After later changes to the app files only, `firebase deploy --only hosting` is enough.

## Firestore Security Rules

These are the rules the app uses (`firebase.rules`). Ownership is enforced by the server, not only hidden in the interface: a signed-in user can read, change and delete only documents whose `ownerUid` is their own user ID.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /feelings/{id} {
      // Optional fields: place name, coordinates and a one-time reminder
      function validExtras(d) {
        return (!('location' in d) || (d.location is string && d.location.size() <= 300))
            && (!('latitude' in d) || d.latitude == null || d.latitude is number)
            && (!('longitude' in d) || d.longitude == null || d.longitude is number)
            && (!('reminderAtMs' in d) || d.reminderAtMs == null || d.reminderAtMs is number);
      }

      allow read: if request.auth != null
                  && resource.data.ownerUid == request.auth.uid;
      allow create: if request.auth != null
                    && request.resource.data.ownerUid == request.auth.uid
                    && request.resource.data.title is string
                    && request.resource.data.title.size() <= 200
                    && request.resource.data.entry is string
                    && request.resource.data.entry.size() <= 5000
                    && validExtras(request.resource.data);
      allow update: if request.auth != null
                    && resource.data.ownerUid == request.auth.uid
                    && request.resource.data.ownerUid == request.auth.uid
                    && request.resource.data.title.size() <= 200
                    && request.resource.data.entry.size() <= 5000
                    && validExtras(request.resource.data);
      allow delete: if request.auth != null
                    && (resource == null || resource.data.ownerUid == request.auth.uid);
    }

    // Reminder settings: one document per user, only that user can touch it
    match /users/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }

    // Notification registrations: a user can manage only the devices in their own account
    match /users/{userId}/notificationInstallations/{installationId} {
      allow read, create, update, delete: if request.auth != null
                                          && request.auth.uid == userId;
    }
  }
}
```

## How Firebase Is Used

**Authentication.** Users create an account and sign in on `signin.html`. Every other page checks for a signed-in user and redirects to the sign-in page if there isn't one.

**Cloud Firestore** is the online source of truth. It stores:

| Path                                         | Contents                                                      |
| -------------------------------------------- | ------------------------------------------------------------- |
| `feelings/{id}`                              | One document per feeling                                      |
| `users/{uid}`                                | The signed-in user's reminder settings                        |
| `users/{uid}/notificationInstallations/{id}` | One document per device that has push notifications turned on |

A feeling document holds its owner's user ID (`ownerUid`), title, feeling type, entry, optional place name and coordinates, an optional reminder time, and its timestamps.

**Cloud Messaging and Cloud Functions.**

- When a new `feelings` document is created, the `notifyOwnerAboutFeeling` function looks up the owner's registered devices and sends each one a push notification.
- A second function, `sendDueReminders`, runs every minute and sends a push notification for any feeling whose reminder time has passed, then marks that reminder as sent. It needs the Blaze plan and the composite index defined in `firestore.indexes.json`.

**Hosting** serves the app over HTTPS, which service workers and push notifications require.

## How IndexedDB Is Used

Each user gets a database named `feelings-catcher-local-<user id>` with two object stores:

| Store            | Purpose                                                                      |
| ---------------- | ---------------------------------------------------------------------------- |
| `feelings`       | A copy of the user's feelings, so the list loads instantly and works offline |
| `pendingChanges` | The queue of changes that have not reached Firestore yet                     |

A pending change records the feeling's ID, the action (`create`, `update` or `delete`), the data to send, when it was queued, and a unique `changeId`. A feeling has at most one pending change: the latest action wins.

Firestore also keeps its own offline cache. The app reads from IndexedDB first and then merges in what Firestore reports. Each user's data is kept in a separate database, so one person's local or pending data is never shown to another.

## Offline Support and Installing

- **Service worker (`sw.js`):** saves the app's pages, styles, scripts and icons so the app opens without a connection. Private feelings are kept in IndexedDB, never in the service worker's cache. Cache names are versioned, and old caches are deleted when a new version activates.
- **Manifest (`manifest.json`):** gives the app its name, icons, colors and standalone display so it can be installed.
- **Installing:** on desktop Chrome or Edge, use the **Install** button on the home page. On an iPhone or iPad, tap Share, then **Add to Home Screen**. On a Mac with Safari, use File → Add to Dock.
- **Notifications on iPhone and iPad** only work after the app is added to the Home Screen and opened from there.

## Using the App: CRUD Online and Offline

The steps are the same online and offline. Only what happens behind the scenes differs.

| Action     | How                                                        | Online                                                              | Offline                                                           |
| ---------- | ---------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **Create** | Tap **+**, fill in the form, tap _Catch This Feeling_      | Saved on the device and sent to Firestore within a moment           | Saved on the device and queued. A message says it will sync later |
| **Read**   | Open the home page or the Calendar                         | List loads from IndexedDB, then updates from Firestore in real time | List loads from IndexedDB                                         |
| **Update** | Tap the pencil on a feeling, change it, tap _Save Changes_ | Saved on the device and sent to Firestore                           | Saved on the device and queued                                    |
| **Delete** | Tap the trash can and confirm                              | Removed from the device and from Firestore                          | Removed from the device and queued                                |

Each feeling shows a label: **Waiting to sync** (orange) until Firestore confirms it, then **Synced** (green). The line under _Recent Feelings_ shows where the list came from and how many changes are waiting.

## How Synchronization Works

1. **Save locally first.** Every create, update or delete is written to the `feelings` store and added to `pendingChanges` in one IndexedDB transaction, so neither can be saved without the other.
2. **Send queued changes.** When the app opens, and whenever the browser comes back online, it reads the queue (oldest first) and applies each change to Firestore.
3. **Clear only what was sent.** After Firestore accepts a change, the queue entry is removed only if its `changeId` still matches. If the user edits the same feeling while it was syncing, the newer change stays queued and is sent next. If a change fails, it stays in the queue and is retried on the next connection.
4. **Merge the server's data.** When the queue is empty, the app loads the feelings from Firestore and merges them into IndexedDB. A real-time listener keeps the list current, including changes made on other devices.
5. **Unsent local changes win.** While a change is waiting in the queue, it takes priority over what the server reports, so the edit is never overwritten by an older server copy.
6. **Network handling.** The app pauses Firestore's network connection when the browser goes offline and resumes it when it returns, which avoids repeated connection errors.

**Special cases.** Editing a feeling that has never reached Firestore keeps it a `create`. Deleting a feeling replaces any earlier pending change for it. A feeling keeps the time it was caught on the device, even if it syncs hours later. If two devices change the same feeling, the change that reaches Firestore last wins.

## How Record IDs Stay Consistent

- When a feeling is created, the app generates its ID on the device (`crypto.randomUUID()`, with a fallback).
- That same ID is used as the IndexedDB key and as the Firestore document ID. Firestore never assigns a different one.
- Syncing writes to that document ID with `setDoc`. If a request is retried (for example after a dropped connection), it rewrites the same document, so no duplicate is created.
- Creates send the full record, and edits are merged into the existing document, so a retried change is safe.
- Because the IDs match everywhere, merging the server list into IndexedDB cannot produce a second copy of the same feeling.

## Reminders and Push Notifications

- **Daily and weekly reminders** (Profile page): habit nudges shown on this device while Feelings Catcher is open in a browser tab or the installed app. Settings are saved to your account.
- **Feeling reminders** (feeling form): choose a date and time and you get a push notification then, even if the app is closed. This needs notifications turned on for the device.
- **New-feeling notifications** (home page, _Enable_): registers this device so you are notified when a feeling is added to your account, even if the app is in the background or closed. A notification is not shown while the app tab is in the foreground.
- **Signing out** turns off notifications for that device, so the next person who signs in there does not receive them.

## Location and Privacy

Location is optional. If you use it, the place name and coordinates are saved with that feeling in your account, and only you can read them.
