import {
  watchFeelings,
  loadFeelingsFromServer,
  syncFeelingChange,
  pauseFirestore,
  resumeFirestore,
} from "./feelingsService.js";

import {
  readAllFeelings,
  saveFeelingAndQueue,
  deleteFeelingAndQueue,
  readPendingChanges,
  removeSyncedChange,
  mergeServerFeelings,
} from "./idb-storage.js";

import { requiredSignedInUser, signOutUser } from "./auth.js";
import {
  enablePushNotifications,
  disablePushNotifications,
  hasPushRegistration,
} from "./notifications.js";
import { startReminders } from "./reminders.js";
import { getCurrentCoordinates, reverseGeocode } from "./location.js";
import { feelingDetails, syncBadgeHtml } from "./feelingStyles.js";

// PWA: Install logic
let installPrompt = null;
const installBtn = document.querySelector("#installApp");
const installBtnMobile = document.querySelector("#installAppMobile");
const installHeading = document.querySelector("#install-heading");
const installHint = document.querySelector("#install-hint");

// Shows app-install controls and hides the install hint.
function showInstallButtons() {
  if (installBtn) installBtn.hidden = false;
  if (installBtnMobile) installBtnMobile.hidden = false;
  if (installHeading) installHeading.hidden = false;
  if (installHint) installHint.hidden = true;
}

// Hides app-install controls after installation is complete or unavailable.
function hideInstallButtons() {
  if (installBtn) installBtn.hidden = true;
  if (installBtnMobile) installBtnMobile.hidden = true;
  if (installHeading) installHeading.hidden = true;
}

// Every browser on an iPhone or iPad (Safari, Chrome, Edge...) uses Apple's engine and installs the same way. iPadOS often pretends to be a Mac, hence the touch-points check.
const isIOS =
  /iphone|ipad|ipod/i.test(navigator.userAgent || "") ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// Running as an installed app (home screen icon / dock), not in a browser tab
const isInstalled =
  window.matchMedia("(display-mode: standalone)").matches ||
  navigator.standalone === true;

// Safari has no install prompt event, so this shows the manual steps instead (but not when the app is already installed and running on its own)
if (installHint && !("onbeforeinstallprompt" in window) && !isInstalled) {
  if (isIOS) {
    installHint.textContent =
      "On iPhone or iPad, tap the Share button, then choose Add to Home Screen.";
  }
  if (installHeading) installHeading.hidden = false;
  installHint.hidden = false;
}

// Captures the browser's install prompt and makes the app-install buttons visible.
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  showInstallButtons();
});

// Displays the browser's PWA install prompt and hides install controls afterward.
async function handleInstallClick() {
  if (!installPrompt) return;
  const result = await installPrompt.prompt();
  console.log("Install choice:", result.outcome);
  installPrompt = null;
  hideInstallButtons();
}

// Connects both install buttons to the PWA installation handler.
if (installBtn) installBtn.addEventListener("click", handleInstallClick);
if (installBtnMobile)
  installBtnMobile.addEventListener("click", handleInstallClick);

// Theme logic, dark mode is default
const THEME_KEY = "feelings-catcher-theme";

// Saves the selected theme locally when storage is available, without blocking the UI.
function setStoredTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be blocked (private mode, blocked site data) or full.
    // The theme still changes for this visit, but it won't be remembered.
  }
}

// Applies the selected theme and updates theme-toggle labels and icons.
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);

  const nextLabel =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  document.querySelectorAll(".theme-toggle-btn").forEach((btn) => {
    btn.setAttribute("aria-label", nextLabel);
  });
  document.querySelectorAll(".theme-toggle-icon").forEach((icon) => {
    icon.textContent = theme === "dark" ? "light_mode" : "dark_mode";
  });
}

// Switches between light and dark themes and saves the new selection.
function toggleTheme() {
  const current =
    document.documentElement.getAttribute("data-theme") === "light"
      ? "light"
      : "dark";
  const next = current === "dark" ? "light" : "dark";
  setStoredTheme(next);
  applyTheme(next);
}

// Sync the toggle buttons/icons to whatever theme the head script already applied
applyTheme(
  document.documentElement.getAttribute("data-theme") === "light"
    ? "light"
    : "dark",
);

// Connects every theme-toggle button to the theme switch handler.
document.querySelectorAll(".theme-toggle-btn").forEach((btn) => {
  btn.addEventListener("click", toggleTheme);
});

// Form selectors
const form = document.querySelector("#add-feeling-form");
const list = document.querySelector("#feelings-list");
const statusMessage = document.querySelector("#feeling-status");
const countBadge = document.querySelector("#feeling-count");
const formTitle = document.querySelector("#form-title");
const saveButton = document.querySelector("#save-feeling");
const cancelEditButton = document.querySelector("#cancel-edit");
const feelingFormPanel = document.querySelector("#feeling-form");
const dataSource = document.querySelector("#data-source");

let editingFeelingId = null;
let currentFeelings = [];
let pendingIds = new Set(); // feelings with a change still waiting to reach Firestore
let syncInProgress = false;
let syncAgain = false;
let currentUserId = null;
let stopWatching = null;
const signOutButtons = document.querySelectorAll(".sign-out-button");
const enablePushNotificationsButton = document.querySelector(
  "#enable-notifications",
);
const disablePushNotificationsButton = document.querySelector(
  "#disable-notifications",
);
const notificationStatus = document.querySelector("#notification-status");
const useCurrentLocationButton = document.querySelector(
  "#use-current-location",
);
const locationInput = document.querySelector("#location");
const locationStatus = document.querySelector("#location-status");
const latitudeInput = document.querySelector("#latitude");
const longitudeInput = document.querySelector("#longitude");
const locationCoordinates = document.querySelector("#location-coordinates");
const reminderDateInput = document.querySelector("#reminder-date");
const reminderTimeInput = document.querySelector("#reminder-time");

// Reminder date + time inputs -> one timestamp in milliseconds (or null)
function reminderMsFromInputs() {
  if (!reminderDateInput || !reminderDateInput.value) return null;
  const time = reminderTimeInput?.value || "09:00";
  const ms = new Date(`${reminderDateInput.value}T${time}`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

// A saved timestamp -> the date and time inputs (empty when there is none)
function fillReminderInputs(ms) {
  if (!reminderDateInput || !reminderTimeInput) return;
  if (typeof ms !== "number") {
    reminderDateInput.value = "";
    reminderTimeInput.value = "";
    return;
  }
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  reminderDateInput.value = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  reminderTimeInput.value = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Updates the coordinate display with formatted latitude and longitude values.
function updateCoordinateDisplay() {
  if (!locationCoordinates || !latitudeInput || !longitudeInput) return;

  if (latitudeInput.value === "" || longitudeInput.value === "") {
    locationCoordinates.hidden = true;
    locationCoordinates.textContent = "";
    return;
  }

  // Show coordinates
  locationCoordinates.textContent =
    "Coordinates: " +
    Number(latitudeInput.value).toFixed(5) +
    ", " +
    Number(longitudeInput.value).toFixed(5);
  locationCoordinates.hidden = false;
}

// If place changes caches clears the coordinates
if (locationInput) {
  // A manually changed place name no longer matches the saved coordinates.
  locationInput.addEventListener("input", () => {
    if (latitudeInput) latitudeInput.value = "";
    if (longitudeInput) longitudeInput.value = "";
    updateCoordinateDisplay();
  });
}

// Show coordinates if found with message and button hidden or shown
if (useCurrentLocationButton) {
  useCurrentLocationButton.addEventListener("click", async () => {
    useCurrentLocationButton.disabled = true;
    locationStatus.textContent = "Finding your location...";

    try {
      const { latitude, longitude } = await getCurrentCoordinates();
      latitudeInput.value = latitude;
      longitudeInput.value = longitude;
      locationInput.value =
        Number(latitude).toFixed(5) + ", " + Number(longitude).toFixed(5);
      updateCoordinateDisplay();

      try {
        locationInput.value = await reverseGeocode(latitude, longitude);
        locationStatus.textContent =
          "Address found. You can edit it if needed.";
      } catch (error) {
        locationStatus.textContent =
          "Coordinates saved. Address lookup failed, so you can enter a place name yourself.";
        console.warn("Reverse geocoding failed:", error);
      }
    } catch (error) {
      locationStatus.textContent = error.message;
    } finally {
      useCurrentLocationButton.disabled = false;
      if (typeof M !== "undefined") M.updateTextFields();
    }
  });
}

// Event Listener for sign out button
signOutButtons.forEach((button) => {
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      // Stop push notifications for this account on this device before leaving,
      // so the next person who signs in here doesn't receive them.
      if (
        currentUserId &&
        navigator.onLine &&
        hasPushRegistration(currentUserId)
      ) {
        await Promise.race([
          disablePushNotifications(currentUserId).catch((error) =>
            console.warn("Could not turn off notifications:", error),
          ),
          new Promise((resolve) => setTimeout(resolve, 5000)),
        ]);
      }
      await signOutUser();
    } catch (error) {
      showToast(error.message);
      button.disabled = false;
    }
  });
});

// Updates notification controls and status, including iPhone/iPad Home Screen guidance.
function showNotificationState(userId) {
  if (!enablePushNotificationsButton || !notificationStatus) return;

  if (!("Notification" in window)) {
    // iPhone and iPad only allow notifications for apps added to the Home Screen
    notificationStatus.textContent =
      isIOS && !isInstalled
        ? "On iPhone and iPad, notifications work after you add Feelings Catcher to your Home Screen. Open it from there to turn them on."
        : "This browser does not support notifications.";
    return;
  }

  const enabled =
    Notification.permission === "granted" && hasPushRegistration(userId);
  enablePushNotificationsButton.hidden = enabled;
  disablePushNotificationsButton.hidden = !enabled;
  notificationStatus.textContent = enabled
    ? "Notifications are enabled on this device."
    : "Get a notification on your devices when a feeling is added.";
}

// Handles enabling push notifications and updates the status and controls on success or failure.
if (enablePushNotificationsButton) {
  enablePushNotificationsButton.addEventListener("click", async () => {
    enablePushNotificationsButton.disabled = true;
    try {
      const enabled = await enablePushNotifications(currentUserId);
      if (enabled) {
        notificationStatus.textContent =
          "Notifications are enabled on this device.";
        enablePushNotificationsButton.hidden = true;
        disablePushNotificationsButton.hidden = false;
      } else {
        notificationStatus.textContent =
          "Permission was not granted. You can change it in your browser settings.";
      }
    } catch (error) {
      notificationStatus.textContent = error.message;
      console.error("Could not enable notifications:", error);
    } finally {
      enablePushNotificationsButton.disabled = false;
    }
  });
}

// Handles disabling push notifications and updates the status and controls afterward.
if (disablePushNotificationsButton) {
  disablePushNotificationsButton.addEventListener("click", async () => {
    disablePushNotificationsButton.disabled = true;
    try {
      await disablePushNotifications(currentUserId);
      notificationStatus.textContent = "Notifications are off on this device.";
      disablePushNotificationsButton.hidden = true;
      enablePushNotificationsButton.hidden = false;
    } catch (error) {
      notificationStatus.textContent = error.message;
      console.error("Could not disable notifications:", error);
    } finally {
      disablePushNotificationsButton.disabled = false;
    }
  });
}

// Updates the displayed data-source status message.
function showDataSource(message) {
  if (dataSource) dataSource.textContent = message;
}

// Toast message
function showToast(message) {
  if (typeof M !== "undefined") {
    M.toast({ html: message });
  } else {
    console.log(message);
  }
}

// Helper function (clean data)
function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// Stable ID made on this device, reused when the change syncs to Firestore
function makeLocalId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return `feeling-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// Format timestamp
// Takes milliseconds (createdAtMs), so it works for Firebase and IndexedDB data
function formatTimestamp(ms) {
  if (typeof ms !== "number") {
    return "Saving...";
  }
  return new Date(ms).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// Render Feelings
function renderFeelings(feelings) {
  currentFeelings = feelings;
  if (!list || !statusMessage) return;

  if (countBadge) {
    countBadge.textContent = feelings.length;
    countBadge.setAttribute(
      "data-badge-caption",
      feelings.length === 1 ? "entry" : "entries",
    );
  }

  if (feelings.length === 0) {
    list.innerHTML = `
      <div class="card-panel white center-align">
        <p class="grey-text text-darken-1">
          No feelings caught yet. Tap + to add your first one.
        </p>
      </div>`;
    statusMessage.textContent = "";
    return;
  }

  list.innerHTML = feelings
    .map((feeling) => {
      const details = feelingDetails(feeling.feelingTag);
      const place = feeling.location || feeling.context;
      const where = place
        ? `<i class="material-icons tiny">place</i> ${escapeHtml(place)} &nbsp;|&nbsp; `
        : "";
      const reminder =
        typeof feeling.reminderAtMs === "number" && !feeling.reminderSent
          ? `<p class="grey-text">
                <i class="material-icons tiny">alarm</i>
                Reminder: ${formatTimestamp(feeling.reminderAtMs)}
              </p>`
          : "";

      return `
        <div class="card-panel white feeling-card">
          <div class="row valign-wrapper no-margin-bottom">
            <div class="col s3 m2 center-align">
              <i class="material-icons medium ${details.iconClass}">${details.icon}</i>
            </div>
            <div class="col s7 m8">
              <span class="${details.labelClass}"><strong>${details.label}</strong></span>
              <h5 class="black-text">${escapeHtml(feeling.title)}</h5>
              <p class="grey-text text-darken-1">${escapeHtml(feeling.entry)}</p>
              <p class="grey-text">
                <i class="material-icons tiny">schedule</i>
                ${where}${formatTimestamp(feeling.createdAtMs)}
              </p>
              ${reminder}
              <p class="sync-line">${syncBadgeHtml(pendingIds.has(feeling.id))}</p>
            </div>
            <div class="col s2 m2 right-align">
              <button
                class="btn-flat edit-feeling"
                type="button"
                data-id="${escapeHtml(feeling.id)}"
                aria-label="Edit ${escapeHtml(feeling.title)} entry"
              >
                <i class="material-icons grey-text text-darken-1">edit</i>
              </button>
              <button
                class="btn-flat delete-feeling"
                type="button"
                data-id="${escapeHtml(feeling.id)}"
                aria-label="Delete ${escapeHtml(feeling.title)} entry"
              >
                <i class="material-icons grey-text text-darken-1">delete_outline</i>
              </button>
            </div>
          </div>
        </div>`;
    })
    .join("");

  statusMessage.textContent = "";
}

// Click listener for both buttons with confirm before delete
if (list) {
  list.addEventListener("click", async (event) => {
    const editButton = event.target.closest(".edit-feeling");
    if (editButton) {
      startEdit(editButton.dataset.id);
      return;
    }

    const deleteButton = event.target.closest(".delete-feeling");
    if (!deleteButton) return;

    const id = deleteButton.dataset.id;
    const feeling = currentFeelings.find((item) => item.id === id);
    const title = feeling?.title || "this feeling";

    if (!window.confirm(`Delete ${title}?`)) return;

    try {
      deleteButton.disabled = true;
      // Remove it from this device and queue the delete for Firestore
      await deleteFeelingAndQueue(currentUserId, id);
      await refreshLocalList();
      await updateSyncMessage();
      showToast(
        navigator.onLine
          ? "Feeling deleted."
          : "Deleted on this device. It will sync when you are back online.",
      );
      void synchronizePendingChanges();
    } catch (error) {
      console.error("Could not delete feeling:", error);
      showToast("Could not delete the feeling.");
      deleteButton.disabled = false;
    }
  });
}

// Edit
function startEdit(id) {
  const feeling = currentFeelings.find((item) => item.id === id);
  if (!feeling || !form) return;

  editingFeelingId = id;

  form.querySelector("#title").value = feeling.title || "";
  form.querySelector("#feeling-tag").value = feeling.feelingTag || "";
  form.querySelector("#entry").value = feeling.entry || "";
  form.querySelector("#location").value = feeling.location || "";
  latitudeInput.value = feeling.latitude ?? "";
  longitudeInput.value = feeling.longitude ?? "";
  fillReminderInputs(feeling.reminderAtMs);
  updateCoordinateDisplay();

  if (formTitle) formTitle.textContent = "Edit Feeling";
  if (saveButton)
    saveButton.innerHTML =
      'Save Changes <i class="material-icons right">save</i>';
  if (cancelEditButton) cancelEditButton.hidden = false;

  if (typeof M !== "undefined") {
    M.updateTextFields();
    M.textareaAutoResize(form.querySelector("#entry"));

    const tagSelect = form.querySelector("#feeling-tag");
    const selectInstance = M.FormSelect.getInstance(tagSelect);
    if (selectInstance) selectInstance.destroy();
    M.FormSelect.init(tagSelect);

    const panel = M.Sidenav.getInstance(feelingFormPanel);
    if (panel) panel.open();
  }
}

// Form reset
function resetFormState() {
  editingFeelingId = null;
  if (!form) return;
  form.reset();
  fillReminderInputs(null);
  if (locationStatus) locationStatus.textContent = "";
  updateCoordinateDisplay();

  if (formTitle) formTitle.textContent = "Catch a New Feeling";
  if (saveButton)
    saveButton.innerHTML =
      'Catch This Feeling<i class="material-icons right">check</i>';
  if (cancelEditButton) cancelEditButton.hidden = true;

  if (typeof M !== "undefined") {
    M.updateTextFields();

    const tagSelect = form.querySelector("#feeling-tag");
    const selectInstance = M.FormSelect.getInstance(tagSelect);
    if (selectInstance) selectInstance.destroy();
    M.FormSelect.init(tagSelect);

    const panel = M.Sidenav.getInstance(feelingFormPanel);
    if (panel) panel.close();
  }
}

// Connects the cancel-edit button to the form reset handler.
if (cancelEditButton) {
  cancelEditButton.addEventListener("click", resetFormState);
}

// Save (create or update)
if (form) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const existing = currentFeelings.find(
      (item) => item.id === editingFeelingId,
    );
    const now = Date.now();

    // Optional reminder: it has to be in the future
    const reminderAtMs = reminderMsFromInputs();
    if (reminderAtMs !== null && reminderAtMs <= now) {
      showToast("Choose a reminder time in the future.");
      return;
    }
    // A changed reminder time is sent again; an unchanged one keeps its status
    const reminderSent =
      reminderAtMs !== null &&
      existing?.reminderAtMs === reminderAtMs &&
      existing?.reminderSent === true;

    const feeling = {
      id: editingFeelingId || makeLocalId(),
      title: document.querySelector("#title").value.trim(),
      feelingTag: document.querySelector("#feeling-tag").value,
      entry: document.querySelector("#entry").value.trim(),
      context: existing?.context || "",
      location: locationInput ? locationInput.value.trim() : "",
      latitude:
        latitudeInput && latitudeInput.value !== ""
          ? Number(latitudeInput.value)
          : null,
      longitude:
        longitudeInput && longitudeInput.value !== ""
          ? Number(longitudeInput.value)
          : null,
      reminderAtMs,
      reminderSent,
      status: "active",
      createdAtMs: existing?.createdAtMs || now,
      updatedAtMs: now,
    };

    try {
      if (saveButton) saveButton.disabled = true;

      // Save to this device first. The queue sends the change to Firestore.
      await saveFeelingAndQueue(
        currentUserId,
        feeling,
        editingFeelingId ? "update" : "create",
      );
      await refreshLocalList();
      await updateSyncMessage();
      showToast(
        navigator.onLine
          ? "Feeling saved."
          : "Saved on this device. It will sync when you are back online.",
      );

      resetFormState();
      void synchronizePendingChanges();
    } catch (error) {
      console.error("Could not save feeling:", error);
      showToast("Could not save the feeling on this device.");
    } finally {
      if (saveButton) saveButton.disabled = false;
    }
  });
}

// Sync status line under the list heading
async function updateSyncMessage(message) {
  if (!currentUserId) return;

  let count = 0;
  try {
    count = (await readPendingChanges(currentUserId)).length;
  } catch (error) {
    console.error("Could not read the sync queue:", error);
  }

  // While offline, always say so (other messages, like Firestore's cached snapshot, would otherwise hide that the device is offline).
  const base = !navigator.onLine
    ? "Offline: showing feelings saved on this device."
    : message || "Showing feelings from this device.";

  showDataSource(
    count
      ? `${base} ${count} change${count === 1 ? "" : "s"} waiting to sync.`
      : base,
  );
}

// Draw the list, marking each feeling as waiting to sync or synced
async function showFeelings(feelings) {
  try {
    pendingIds = new Set(
      (await readPendingChanges(currentUserId)).map(
        (change) => change.feelingId,
      ),
    );
  } catch (error) {
    console.error("Could not read the sync queue:", error);
  }
  renderFeelings(feelings);
}

// Re-draw the list from IndexedDB (includes unsent changes)
async function refreshLocalList() {
  await showFeelings(await readAllFeelings(currentUserId));
}

// Synchronizes pending offline changes with Firestore and retries any failed changes.
async function synchronizePendingChanges() {
  if (!currentUserId) return;
  if (!navigator.onLine) {
    await updateSyncMessage();
    return;
  }

  // If a sync is already running, ask it to run once more when it finishes
  if (syncInProgress) {
    syncAgain = true;
    return;
  }

  syncInProgress = true;
  try {
    do {
      syncAgain = false;
      let failed = false;
      const changes = await readPendingChanges(currentUserId);

      for (const change of changes) {
        if (!navigator.onLine) break;

        try {
          await syncFeelingChange(currentUserId, change);
          await removeSyncedChange(
            currentUserId,
            change.feelingId,
            change.changeId,
          );
        } catch (error) {
          // Keep this change in IndexedDB. The next connection can retry it.
          console.error("Could not sync a feeling:", error);
          failed = true;
          break;
        }
      }

      const remaining = await readPendingChanges(currentUserId);
      if (!remaining.length && navigator.onLine) {
        try {
          const serverFeelings = await loadFeelingsFromServer(currentUserId);
          const merged = await mergeServerFeelings(
            currentUserId,
            serverFeelings,
            false,
          );
          await showFeelings(merged);
        } catch (error) {
          console.warn("Could not refresh the server list yet:", error);
        }
      }

      await updateSyncMessage();
      if (failed || !navigator.onLine) break;
    } while (syncAgain);
  } catch (error) {
    console.error("Could not read the local sync queue:", error);
    await updateSyncMessage("Could not check the sync queue on this device.");
  } finally {
    syncInProgress = false;
    await updateSyncMessage();
    // Redraw so each card's "Waiting to sync" label becomes "Synced"
    try {
      await refreshLocalList();
    } catch (error) {
      console.error("Could not refresh the list:", error);
    }
  }
}

// The calendar links here as index.html#edit=<id>. Open that feeling in the form.
// (A #hash rather than ?query so the offline cache still matches the page.)
function openEditFromLink() {
  const match = window.location.hash.match(/^#edit=(.+)$/);
  if (!match) return;
  history.replaceState(
    null,
    "",
    window.location.pathname + window.location.search,
  );
  startEdit(decodeURIComponent(match[1]));
}

// Show the local list immediately, then merge Firestore data as it arrives.
async function startApp(userId) {
  currentUserId = userId;
  if (stopWatching) stopWatching(); // never run two listeners at once
  try {
    await refreshLocalList();
    await updateSyncMessage();
    openEditFromLink();
  } catch (error) {
    console.error("Could not open the local database:", error);
    showDataSource("Local storage could not be opened on this device.");
  }

  try {
    stopWatching = watchFeelings(
      currentUserId,
      async (remoteFeelings, metadata) => {
        try {
          const possiblyIncomplete =
            metadata.fromCache || metadata.hasPendingWrites;
          const merged = await mergeServerFeelings(
            currentUserId,
            remoteFeelings,
            possiblyIncomplete,
          );
          await showFeelings(merged);
          await updateSyncMessage(
            metadata.fromCache
              ? "Showing saved feelings while Firestore checks for updates."
              : "Showing the latest Firestore feelings and local changes.",
          );
        } catch (error) {
          console.error(
            "Could not combine local and Firestore feelings:",
            error,
          );
        }
      },
      (error) => {
        console.error("Could not listen to Firestore:", error);
        void updateSyncMessage(
          "Firestore is not available. Your saved feelings are still on this device.",
        );
      },
    );
  } catch (error) {
    console.error("Could not start the Firestore listener:", error);
    showDataSource(
      "Firestore is unavailable. Showing feelings from this device.",
    );
  }

  // Send anything queued while we were offline or closed
  void synchronizePendingChanges();
}

// Only run on pages that have the feelings list
if (list && statusMessage) {
  window.addEventListener("online", async () => {
    await resumeFirestore();
    void synchronizePendingChanges();
  });
  window.addEventListener("offline", () => {
    void pauseFirestore();
    void updateSyncMessage();
  });

  if (!navigator.onLine) void pauseFirestore();
}

// Initializes signed-in page features, including reminders, notifications, and the feelings list when present.
requiredSignedInUser((user) => {
  document.body.classList.remove("auth-pending");
  signOutButtons.forEach((button) => {
    button.hidden = false;
  });
  // Daily and weekly reminders run on every page while the app is open
  startReminders(user.uid);

  // currentUserId is needed by the notification buttons on the home page
  currentUserId = user.uid;
  showNotificationState(user.uid);

  // Only the home page has a feelings list to load and sync
  if (list && statusMessage) void startApp(user.uid);
});
