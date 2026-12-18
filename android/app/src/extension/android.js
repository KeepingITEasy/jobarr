// Loaded first on Android, where a few browser features do not exist.
(() => {
  const none = { addListener() {}, removeListener() {} };
  const add = (name, value) => { if (!chrome[name]) try { chrome[name] = value; } catch (e) { Object.defineProperty(chrome, name, { value }); } };
  add('contextMenus', { create() {}, onClicked: none });
  add('commands', { onCommand: none });
  // Google sign-in for the Drive backup: the app shows Google's own page and hands back the address it ends on.
  const REDIRECT = 'http://localhost/jobarr';
  add('identity', { getRedirectURL: () => REDIRECT, launchWebAuthFlow: async o => {
    const r = await browser.runtime.sendNativeMessage('jobarr', { auth: o.url, redirect: REDIRECT, interactive: !!o.interactive });
    if (!r || !r.url) throw new Error((r && r.error) || 'The sign-in page was closed.');
    return r.url;
  } });
  if (!self.importScripts) self.importScripts = () => {}; // the manifest lists them instead
  if (location.pathname !== '/options.html') return;
  addEventListener('DOMContentLoaded', () => {
    // Wording that is about a computer.
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const n = walk.currentNode;
      n.data = n.data.replace(/Shortcut: Alt\+Shift\+F fills the page you are on\. /, '').replace('Everything stays in this browser.', 'Everything stays on this phone.').replace('on your computer only', 'on your phone only').replace('that this browser did not make', 'that this phone did not make');
    }
    const every = [...document.querySelectorAll('label')].find(l => /^\s*Work on every site/.test(l.textContent));
    if (every) every.style.display = 'none'; // always on in the app
  });
})();
