// Firebase web config. These values are public identifiers (not secrets).
// Paste yours from Firebase console -> Project settings -> Your apps -> Web app.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

export const firebaseConfig = {
  apiKey: 'PASTE_API_KEY',
  authDomain: 'PASTE_PROJECT_ID.firebaseapp.com',
  projectId: 'PASTE_PROJECT_ID',
  appId: 'PASTE_APP_ID'
};

export const configured = !String(firebaseConfig.apiKey).startsWith('PASTE');
export const auth = configured ? getAuth(initializeApp(firebaseConfig)) : null;
