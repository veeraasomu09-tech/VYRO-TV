// Serves the static site from ./ and proxies Firebase Auth helper pages so
// Google sign-in runs on veeraplay.in instead of veeratv.firebaseapp.com.
const FIREBASE_HOST = 'https://veeratv.firebaseapp.com';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/__/auth/') || url.pathname.startsWith('/__/firebase/')) {
      const target = new URL(url.pathname + url.search, FIREBASE_HOST);
      return fetch(new Request(target, request), { redirect: 'manual' });
    }
    return env.ASSETS.fetch(request);
  }
};
