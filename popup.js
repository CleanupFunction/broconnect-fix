/**
 * Brototype Connect Grid Optimizer - Popup Controls
 */

document.addEventListener('DOMContentLoaded', () => {
  const enabledEl = document.getElementById('enabled');
  const highlightSpeakerEl = document.getElementById('highlightSpeaker');
  const aspectEl = document.getElementById('aspectRatio');
  const gapEl = document.getElementById('gap');
  const maxColsEl = document.getElementById('maxCols');

  // Load current values
  chrome.storage.sync.get(['enabled', 'highlightSpeaker', 'aspectRatio', 'gap', 'maxCols'], (items) => {
    if (items.enabled !== undefined) enabledEl.checked = items.enabled;
    if (items.highlightSpeaker !== undefined) highlightSpeakerEl.checked = items.highlightSpeaker;
    if (items.aspectRatio) aspectEl.value = items.aspectRatio;
    if (items.gap) gapEl.value = items.gap;
    if (items.maxCols !== undefined) maxColsEl.value = items.maxCols;
  });

  // Save on changes
  enabledEl.addEventListener('change', () => {
    chrome.storage.sync.set({ enabled: enabledEl.checked });
  });

  highlightSpeakerEl.addEventListener('change', () => {
    chrome.storage.sync.set({ highlightSpeaker: highlightSpeakerEl.checked });
  });

  aspectEl.addEventListener('change', () => {
    chrome.storage.sync.set({ aspectRatio: aspectEl.value });
  });

  gapEl.addEventListener('change', () => {
    chrome.storage.sync.set({ gap: gapEl.value });
  });

  maxColsEl.addEventListener('change', () => {
    chrome.storage.sync.set({ maxCols: maxColsEl.value });
  });
});
