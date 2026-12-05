const GOOGLE_MAPS_API_KEY = "AIzaSyAiyWkC2BtjwRJRQpHhnlf5D3EE9vuFjlY";
let mapsLoading = null;

// Retrieves the user's current latitude and longitude using browser geolocation.
export function getCurrentCoordinates() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser does not support location"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      (error) => {
        // error.code: 1 = permission denied, 2 = position unavailable, 3 = timeout
        const messages = {
          1: "Location permission was denied. Allow it in your browser settings.",
          2: "Your location could not be determined. Check your connection or GPS.",
          3: "Finding your location took too long. Please try again.",
        };
        reject(
          new Error(messages[error.code] || "Location was not available."),
        );
      },
      { timeout: 10000, enableHighAccuracy: true, maximumAge: 60000 },
    );
  });
}

// Loads the Google Maps API, reusing it if already loaded or currently loading.
function loadGoogleMaps() {
  if (window.google?.maps?.Geocoder) return Promise.resolve();
  if (mapsLoading) return mapsLoading;
  if (!GOOGLE_MAPS_API_KEY || GOOGLE_MAPS_API_KEY.startsWith("ADD_")) {
    return Promise.reject(
      new Error("Add your google maps API key in js/location.js"),
    );
  }
  mapsLoading = new Promise((resolve, reject) => {
    window.feelingsCatcherMapsReady = () => resolve();
    const script = document.createElement("script");
    const parameters = new URLSearchParams({
      key: GOOGLE_MAPS_API_KEY,
      libraries: "geocoding",
      callback: "feelingsCatcherMapsReady",
      loading: "async",
      v: "weekly",
    });
    script.src =
      "https://maps.googleapis.com/maps/api/js?" + parameters.toString();
    script.async = true;
    script.onerror = () => {
      mapsLoading = null; // allow another try (for example once back online)
      reject(new Error("Google maps could not be loaded"));
    };
    document.head.append(script);
  });
  return mapsLoading;
}

// Converts latitude and longitude into a nearby street address using Google Maps.
export async function reverseGeocode(latitude, longitude) {
  await loadGoogleMaps();
  const geocoder = new window.google.maps.Geocoder();
  const response = await geocoder.geocode({
    location: { lat: latitude, lng: longitude },
  });

  if (!response.results.length) {
    throw new Error("Google Maps could not find a nearby address.");
  }
  return response.results[0].formatted_address;
}
