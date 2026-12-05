import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import { auth } from "./firebaseConfig.js";

const signUpForm = document.querySelector("#sign-up-form");
const signInForm = document.querySelector("#sign-in-form");
const message = document.querySelector("#auth-message");

function showMessage(text) {
  message.textContent = text;
}

// Plain-language versions of Firebase's error codes
function friendlyAuthMessage(error) {
  switch (error?.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match. Check them and try again.";
    case "auth/invalid-email":
      return "That doesn't look like a valid email address.";
    case "auth/missing-password":
      return "Enter your password.";
    case "auth/email-already-in-use":
      return "An account with that email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Choose a password with at least 6 characters.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes and try again.";
    case "auth/network-request-failed":
      return "No connection. Check your internet and try again. You need to be online to sign in.";
    default:
      return "Something went wrong. Please try again.";
  }
}

// Disable the submit button while a request is running
function setBusy(form, busy) {
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = busy;
}

onAuthStateChanged(auth, (user) => {
  if (user) window.location.replace("/");
});

document.querySelector("#show-sign-up").addEventListener("click", (event) => {
  event.preventDefault();
  signInForm.hidden = true;
  signUpForm.hidden = false;
  showMessage("");
});

document.querySelector("#show-sign-in").addEventListener("click", (event) => {
  event.preventDefault();
  signInForm.hidden = false;
  signUpForm.hidden = true;
  showMessage("");
});

signUpForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.querySelector("#sign-up-email").value.trim();
  const password = document.querySelector("#sign-up-password").value;

  showMessage("");
  setBusy(signUpForm, true);
  try {
    await createUserWithEmailAndPassword(auth, email, password);
    window.location.replace("/");
  } catch (error) {
    console.error("Sign up failed:", error);
    showMessage(friendlyAuthMessage(error));
    setBusy(signUpForm, false);
  }
});

signInForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.querySelector("#sign-in-email").value.trim();
  const password = document.querySelector("#sign-in-password").value;

  showMessage("");
  setBusy(signInForm, true);
  try {
    await signInWithEmailAndPassword(auth, email, password);
    window.location.replace("/");
  } catch (error) {
    console.error("Sign in failed:", error);
    showMessage(friendlyAuthMessage(error));
    setBusy(signInForm, false);
  }
});
