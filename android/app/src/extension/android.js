// Loaded first on Android, where a few browser features do not exist.
(() => {
  const none = { addListener() {}, removeListener() {} };
  const add = (name, value) => { if (!chrome[name]) try { chrome[name] = value; } catch (e) { Object.defineProperty(chrome, name, { value }); } };
  add('contextMenus', { create() {}, onClicked: none });
  add('commands', { onCommand: none });
  add('identity', { getRedirectURL: () => '', launchWebAuthFlow: () => Promise.reject(new Error('Google Drive backup is not available in the Android app yet.')) });
  if (!self.importScripts) self.importScripts = () => {}; // the manifest lists them instead
  if (location.pathname !== '/options.html') return;
  addEventListener('DOMContentLoaded', () => {
    // No Google Drive backup here yet. Saving a copy to a file works.
    document.querySelectorAll('#backup, a[href="#backup"]').forEach(e => { e.hidden = true; e.style.display = 'none'; });
    // Wording that is about a computer.
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const n = walk.currentNode;
      n.data = n.data.replace(/Shortcut: Alt\+Shift\+F fills the page you are on\. /, '').replace('Everything stays in this browser.', 'Everything stays on this phone.').replace('on your computer only', 'on your phone only');
    }
    const every = [...document.querySelectorAll('label')].find(l => /^\s*Work on every site/.test(l.textContent));
    if (every) every.style.display = 'none'; // always on in the app
  });
})();
