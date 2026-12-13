// This script has no engine imports so a failed module fetch still leaves a way back.
const retryScene = document.getElementById('retry-scene');
retryScene.addEventListener('click', () => location.reload());
function bootFailure() {
  if (document.body.dataset.mode !== 'boot') return;
  document.getElementById('loading-text').textContent =
    'The 3D engine could not start. Check your connection and WebGL support.';
  retryScene.classList.remove('hidden');
}
window.addEventListener('error', (event) => {
  if (event.target?.id === 'engine' || event instanceof ErrorEvent) bootFailure();
}, true);
