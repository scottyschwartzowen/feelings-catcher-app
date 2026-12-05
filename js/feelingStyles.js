// Icon, colour and label for each feeling type. Shared by the home list and the calendar.
export function feelingDetails(tag) {
  const feelings = {
    anxiety: {
      icon: "psychology",
      iconClass: "purple-text text-darken-2",
      labelClass: "purple-text text-darken-2",
      label: "ANXIETY",
    },
    anger: {
      icon: "local_fire_department",
      iconClass: "red-text text-darken-2",
      labelClass: "red-text text-darken-2",
      label: "ANGER",
    },
    stress: {
      icon: "bolt",
      iconClass: "deep-orange-text text-darken-2",
      labelClass: "deep-orange-text text-darken-2",
      label: "STRESS",
    },
    fear: {
      icon: "warning",
      iconClass: "pink-text text-darken-2",
      labelClass: "pink-text text-darken-2",
      label: "FEAR",
    },
    sadness: {
      icon: "water_drop",
      iconClass: "blue-text text-darken-2",
      labelClass: "blue-text text-darken-2",
      label: "SADNESS",
    },
    calm: {
      icon: "spa",
      iconClass: "green-text text-darken-2",
      labelClass: "green-text text-darken-2",
      label: "CALM",
    },
    excitement: {
      icon: "emoji_people",
      iconClass: "deep-purple-text text-lighten-2",
      labelClass: "deep-purple-text text-lighten-2",
      label: "EXCITEMENT",
    },
    gratitude: {
      icon: "favorite",
      iconClass: "teal-text text-darken-2",
      labelClass: "teal-text text-darken-2",
      label: "GRATITUDE",
    },
    joy: {
      icon: "sentiment_satisfied",
      iconClass: "amber-text text-darken-2",
      labelClass: "amber-text text-darken-2",
      label: "JOY",
    },
    bewilderment: {
      icon: "mood",
      iconClass: "yellow-text text-darken-2",
      labelClass: "yellow-text text-darken-2",
      label: "BEWILDERMENT",
    },
    other: {
      icon: "label",
      iconClass: "grey-text text-darken-2",
      labelClass: "grey-text text-darken-2",
      label: "OTHER",
    },
  };

  return feelings[tag] || feelings.other;
}

// "Waiting to sync" / "Synced" label shown on each saved feeling
export function syncBadgeHtml(isPending) {
  return isPending
    ? '<span class="sync-badge is-pending"><i class="material-icons tiny">sync</i> Waiting to sync</span>'
    : '<span class="sync-badge is-synced"><i class="material-icons tiny">cloud_done</i> Synced</span>';
}
