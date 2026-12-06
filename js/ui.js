// Register the service worker for offline support
if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      console.log("Feelings Catcher service worker registered");
      console.log("Scope:", registration.scope);
    } catch (error) {
      console.error("Service worker registration failed:", error);
    }
  });
}

// Initializes the mobile navigation menu and feeling side panel AFTER the page loads.
document.addEventListener("DOMContentLoaded", () => {
  // initialize the mobile nav menu
  const mobileMenu = document.querySelector("#mobile-menu");
  M.Sidenav.init(mobileMenu, {
    edge: "right",
  });

  // initialize the Catch a New Feeling side form
  const feelingForm = document.querySelector("#feeling-form");
  M.Sidenav.init(feelingForm, {
    edge: "left",
    // A long form is scrolled with the thumb. With dragging on, a slightly sideways swipe slid the whole panel left and right ("swaying").
    draggable: false,
  });

  const selectFields = document.querySelectorAll("select");
  M.FormSelect.init(selectFields);
});
