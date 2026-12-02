/**
 * BroConnect Fix - Popup Controls
 */

document.addEventListener('DOMContentLoaded', () => {
  const enabledEl = document.getElementById('enabled');
  const statusBadge = document.getElementById('statusBadge');
  const statusText = document.getElementById('statusText');

  function updateBadge(isEnabled) {
    statusBadge.classList.toggle('off', !isEnabled);
    statusText.textContent = isEnabled ? 'Active' : 'Off';
  }

  chrome.storage.sync.get(['enabled'], (items) => {
    const isEnabled = items.enabled !== undefined ? items.enabled : true;
    enabledEl.checked = isEnabled;
    updateBadge(isEnabled);
  });

  enabledEl.addEventListener('change', () => {
    const isEnabled = enabledEl.checked;
    updateBadge(isEnabled);
    chrome.storage.sync.set({ enabled: isEnabled });
  });
});
