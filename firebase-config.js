// Firebase web config. These values are public identifiers (not secrets).
// Paste yours from Firebase console -> Project settings -> Your apps -> Web app.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

export const firebaseConfig = {
  apiKey: 'AIzaSyDhDJH_dedmaJ4dGna4r7ptfEONa-m3IrI',
  authDomain: 'veeratv.firebaseapp.com',
  projectId: 'veeratv',
  storageBucket: 'veeratv.firebasestorage.app',
  messagingSenderId: '239559609890',
  appId: '1:239559609890:web:afee5184919e720b71847b'
};

export const configured = !String(firebaseConfig.apiKey).startsWith('PASTE');
export const auth = configured ? getAuth(initializeApp(firebaseConfig)) : null;
