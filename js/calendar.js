import { requiredSignedInUser } from "./auth.js";
import {
  readAllFeelings,
  mergeServerFeelings,
  readPendingChanges,
} from "./idb-storage.js";
import { loadFeelingsFromServer } from "./feelingsService.js";
import { feelingDetails, syncBadgeHtml } from "./feelingStyles.js";
import {
  groupByDay,
  buildMonthCells,
  shiftMonth,
  distinctTags,
  localDayKey,
} from "./calendarMonth.js";

// Phones have narrow day boxes, so they get fewer dots before the "+N"
const phoneScreen = window.matchMedia?.("(max-width: 600px)");
const maxDots = () => (phoneScreen?.matches ? 2 : 3);

// Query Selectors
const title = document.querySelector("#calendar-title");
const grid = document.querySelector("#calendar-grid");
const keyList = document.querySelector("#calendar-key");
const emptyNote = document.querySelector("#calendar-empty");
const prevButton = document.querySelector("#calendar-prev");
const nextButton = document.querySelector("#calendar-next");
const todayButton = document.querySelector("#calendar-today");
const sheet = document.querySelector("#day-sheet");
const sheetTitle = document.querySelector("#day-sheet-title");
const sheetEntries = document.querySelector("#day-sheet-entries");

const today = new Date();
let viewYear = today.getFullYear();
let viewMonth = today.getMonth();
let days = {}; // "YYYY-MM-DD" -> feelings on that day
let pendingIds = new Set(); // feelings still waiting to reach Firestore
let sheetInstance = null;
let lastTrigger = null;

// Escapes special characters so a value can be safely inserted as HTML text.
function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// Converts a feeling tag into a readable, lowercase label.
function readableTag(tag) {
  return feelingDetails(tag).label.toLowerCase();
}

// Formats a calendar date as a complete, readable date string.
function longDate(year, month, day) {
  return new Date(year, month, day).toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

// Draw the month grid, dots and color key
function renderMonth() {
  if (!grid) return;

  title.textContent = new Date(viewYear, viewMonth, 1).toLocaleDateString([], {
    month: "long",
    year: "numeric",
  });

  const headings = ["S", "M", "T", "W", "T", "F", "S"]
    .map(
      (letter) =>
        `<div class="calendar-heading" aria-hidden="true">${letter}</div>`,
    )
    .join("");

  const todayKey = localDayKey(Date.now());
  const tagsThisMonth = [];

  const cells = buildMonthCells(viewYear, viewMonth)
    .map((cell) => {
      if (!cell) return '<div class="calendar-cell is-empty"></div>';

      const entries = days[cell.key] || [];
      const todayClass = cell.key === todayKey ? " is-today" : "";

      if (entries.length === 0) {
        return `<div class="calendar-cell${todayClass}">${cell.day}</div>`;
      }

      const tags = distinctTags(entries);
      tags.forEach((tag) => {
        if (!tagsThisMonth.includes(tag)) tagsThisMonth.push(tag);
      });

      const limit = maxDots();
      const dots = tags
        .slice(0, limit)
        .map(
          (tag) =>
            `<span class="calendar-dot ${feelingDetails(tag).iconClass}"></span>`,
        )
        .join("");
      const more =
        tags.length > limit
          ? `<span class="calendar-more">+${tags.length - limit}</span>`
          : "";

      const count =
        entries.length === 1 ? "1 entry" : `${entries.length} entries`;
      const label = `${longDate(viewYear, viewMonth, cell.day)}: ${count}, ${tags
        .map(readableTag)
        .join(", ")}`;

      return `<button type="button" class="calendar-cell has-entry${todayClass}"
          data-day="${cell.key}" aria-label="${escapeHtml(label)}">
          ${cell.day}<span class="calendar-dots">${dots}${more}</span>
        </button>`;
    })
    .join("");

  grid.innerHTML = headings + cells;

  // Color key: only the feelings that appear this month
  if (keyList) {
    keyList.innerHTML = tagsThisMonth
      .map((tag) => {
        const details = feelingDetails(tag);
        return `<span class="calendar-key-item"><span class="calendar-dot ${details.iconClass}"></span>${escapeHtml(details.label.charAt(0) + details.label.slice(1).toLowerCase())}</span>`;
      })
      .join("");
  }

  const isCurrentMonth =
    viewYear === today.getFullYear() && viewMonth === today.getMonth();
  if (todayButton) todayButton.hidden = isCurrentMonth;
}

// Builds the HTML card displaying a feeling entry's details and reminder state.
function entryCard(feeling) {
  const details = feelingDetails(feeling.feelingTag);
  const time = new Date(feeling.createdAtMs).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  const place = feeling.location || feeling.context;
  const where = place
    ? `<i class="material-icons tiny">place</i> ${escapeHtml(place)} &nbsp;|&nbsp; `
    : "";
  const reminder =
    typeof feeling.reminderAtMs === "number" && !feeling.reminderSent
      ? `<p class="grey-text"><i class="material-icons tiny">alarm</i> Reminder: ${new Date(
          feeling.reminderAtMs,
        ).toLocaleString([], {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })}</p>`
      : "";

  return `
    <div class="card-panel white feeling-card">
      <div class="row valign-wrapper no-margin-bottom">
        <div class="col s3 m2 center-align">
          <i class="material-icons medium ${details.iconClass}">${details.icon}</i>
        </div>
        <div class="col s9 m10">
          <span class="${details.labelClass}"><strong>${details.label}</strong></span>
          <h5 class="black-text">${escapeHtml(feeling.title)}</h5>
          <p class="grey-text text-darken-1">${escapeHtml(feeling.entry)}</p>
          <p class="grey-text">
            <i class="material-icons tiny">schedule</i> ${where}${time}
          </p>
          ${reminder}
          <p class="sync-line">${syncBadgeHtml(pendingIds.has(feeling.id))}</p>
          <a class="btn-flat edit-link"
            href="../index.html#edit=${encodeURIComponent(feeling.id)}">
            <i class="material-icons left">edit</i>Edit
          </a>
        </div>
      </div>
    </div>`;
}

// Opens a day sheet displaying all feeling entries recorded for that date.
function openDay(key) {
  const entries = days[key] || [];
  if (!entries.length || !sheet) return;

  const [year, month, day] = key.split("-").map(Number);
  sheetTitle.textContent = longDate(year, month - 1, day);
  sheetEntries.innerHTML = entries.map(entryCard).join("");

  if (!sheetInstance && typeof M !== "undefined") {
    sheetInstance = M.Modal.init(sheet, {
      onCloseEnd: () => {
        if (lastTrigger && document.contains(lastTrigger)) lastTrigger.focus();
      },
    });
  }
  if (sheetInstance) sheetInstance.open();
}

// Moves the calendar forward or backward one month and redraws it.
function goToMonth(delta) {
  ({ year: viewYear, month: viewMonth } = shiftMonth(
    viewYear,
    viewMonth,
    delta,
  ));
  renderMonth();
}

// Groups feelings by date and refreshes the calendar display.
function setFeelings(feelings) {
  days = groupByDay(feelings);
  if (emptyNote) emptyNote.hidden = feelings.length > 0;
  renderMonth();
}

// Adds calendar date selection and swipe gestures for changing months.
if (grid) {
  grid.addEventListener("click", (event) => {
    const cell = event.target.closest(".calendar-cell.has-entry");
    if (!cell) return;
    lastTrigger = cell;
    openDay(cell.dataset.day);
  });

  // Swipe left or right to change month
  let startX = 0;
  let startY = 0;
  grid.addEventListener(
    "touchstart",
    (event) => {
      startX = event.changedTouches[0].clientX;
      startY = event.changedTouches[0].clientY;
    },
    { passive: true },
  );
  grid.addEventListener(
    "touchend",
    (event) => {
      const dx = event.changedTouches[0].clientX - startX;
      const dy = event.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 60 && Math.abs(dy) < 40) goToMonth(dx < 0 ? 1 : -1);
    },
    { passive: true },
  );
}

// Redraw if the screen crosses the phone width (rotating, resizing the window)
if (phoneScreen?.addEventListener) {
  phoneScreen.addEventListener("change", renderMonth);
}

// Connects the previous, next, and today buttons to calendar navigation.
if (prevButton) prevButton.addEventListener("click", () => goToMonth(-1));
if (nextButton) nextButton.addEventListener("click", () => goToMonth(1));
if (todayButton) {
  todayButton.addEventListener("click", () => {
    viewYear = today.getFullYear();
    viewMonth = today.getMonth();
    renderMonth();
  });
}

// Show what is on this device straight away, then refresh from Firestore when
// that is safe (online, and nothing waiting to be sent).
async function loadPendingIds(userId) {
  try {
    pendingIds = new Set(
      (await readPendingChanges(userId)).map((change) => change.feelingId),
    );
  } catch (error) {
    console.error("Could not read the sync queue:", error);
  }
}

// Loads feelings from local storage, then optionally merges server updates into the calendar.
async function startCalendar(userId) {
  try {
    await loadPendingIds(userId);
    setFeelings(await readAllFeelings(userId));
  } catch (error) {
    console.error("Could not read feelings from this device:", error);
    renderMonth();
  }

  if (!navigator.onLine) return;
  try {
    if (pendingIds.size) return;
    const serverFeelings = await loadFeelingsFromServer(userId);
    setFeelings(await mergeServerFeelings(userId, serverFeelings, false));
    pendingIds = new Set();
  } catch (error) {
    console.warn("Could not refresh the calendar from Firestore yet:", error);
  }
}

// Initializes the calendar and starts loading the signed-in user's feelings.
if (grid) {
  renderMonth();
  requiredSignedInUser((user) => {
    void startCalendar(user.uid);
  });
}
