(() => {
 'use strict';

 const app = document.getElementById('private-app');
 const tools = app?.querySelector('.play-tools');
 const home = document.getElementById('native-board-home');
 const account = document.getElementById('native-board-account');
 const nativeBoard = /\/(?:_mobile|app)\/?$/.test(location.pathname) ||
  new URLSearchParams(location.search).get('native') === '1';
 const supported = /\bGoCoachToolbar\/1(?:\s|$)/.test(navigator.userAgent);
 if (!nativeBoard || !supported || !tools || !home || !account) return;

 let ready = false;
 let suspended = false;
 let frame = 0;

 function bridge() {
  const target = window.ReactNativeWebView;
  return typeof target?.postMessage === 'function' ? target : null;
 }

 function post(message) {
  try {
   const target = bridge();
   if (!target) return false;
   target.postMessage(message);
   return true;
  } catch {
   return false;
  }
 }

 function visible(element) {
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && style.visibility === 'visible' &&
   style.display !== 'none' && style.pointerEvents !== 'none' && Number(style.opacity) > 0;
 }

 function actionable(button) {
  if (!visible(button) || button.disabled || button.closest('[inert]')) return false;
  const rect = button.getBoundingClientRect();
  if (rect.top < 0 || rect.left < 0 || rect.bottom > innerHeight || rect.right > innerWidth) return false;
  const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return !!target && button.contains(target);
 }

 function reset() {
  if (!ready) return;
  ready = false;
  post('board-toolbar-reset');
 }

 function update() {
  frame = 0;
  const available = !!bridge() && !suspended && !document.hidden && !app.hidden &&
   document.body.classList.contains('session-ready') && visible(app) && visible(tools);
  const wasHidden = home.hidden || account.hidden;
  document.body.toggleAttribute('data-board-toolbar', available);
  home.hidden = account.hidden = !available;
  if (!available) {
   reset();
   return;
  }
  if (wasHidden) {
   schedule();
   return;
  }
  // Check both controls after layout and a paint before asking native to remove its header.
  if (!ready && actionable(home) && actionable(account)) ready = post('board-toolbar-ready');
 }

 function schedule() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
   frame = requestAnimationFrame(update);
  });
 }

 home.addEventListener('click', () => {
  if (ready && actionable(home)) post('board-home');
 });
 account.addEventListener('click', () => {
  if (ready && actionable(account)) post('board-account');
 });

 const observer = new MutationObserver(schedule);
 observer.observe(document.body, {attributes: true, attributeFilter: ['class', 'style', 'hidden', 'data-session-checking']});
 observer.observe(app, {attributes: true, attributeFilter: ['hidden', 'class', 'style']});
 observer.observe(tools, {attributes: true, attributeFilter: ['hidden', 'class', 'style']});
 if (typeof ResizeObserver !== 'undefined') new ResizeObserver(schedule).observe(tools);
 window.addEventListener('resize', schedule);
 window.visualViewport?.addEventListener('resize', schedule);
 document.addEventListener('visibilitychange', schedule);
 document.addEventListener('DOMContentLoaded', schedule);
 window.addEventListener('load', schedule);
 window.addEventListener('pagehide', () => {
  suspended = true;
  update();
 });
 window.addEventListener('pageshow', () => {
  suspended = false;
  schedule();
 });
 schedule();
})();
