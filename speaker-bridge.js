/**
 * Brototype Connect Grid Optimizer - Speaker Bridge (MAIN world)
 * Reads LiveKit Participant speaking state (isSpeaking / audioLevel) from React Fiber
 * and stamps data-bc-speaking + --bc-audio-level onto .r-tile elements.
 */

(function () {
  'use strict';

  const HOLD_MS = 450;
  const POLL_MS = 120;
  const holdUntilByTile = new WeakMap();
  let cachedFiberKey = null;

  function findFiberKey(el) {
    if (cachedFiberKey && cachedFiberKey in el) return cachedFiberKey;
    const keys = Object.keys(el);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
        cachedFiberKey = k;
        return k;
      }
    }
    return null;
  }

  function getParticipantFromTile(tile) {
    const key = findFiberKey(tile);
    if (!key) return null;

    let fiber = tile[key];
    for (let depth = 0; fiber && depth < 8; depth++) {
      const props = fiber.memoizedProps;
      if (props && props.trackRef && props.trackRef.participant) {
        return props.trackRef.participant;
      }
      fiber = fiber.return;
    }
    return null;
  }

  function ensureSpeakBars(tile) {
    if (tile.querySelector(':scope > .bc-speak-bars')) return;
    const bars = document.createElement('div');
    bars.className = 'bc-speak-bars';
    bars.setAttribute('aria-hidden', 'true');
    bars.innerHTML = '<span></span><span></span><span></span>';
    tile.appendChild(bars);
  }

  function clearTile(tile) {
    if (tile.hasAttribute('data-bc-speaking')) {
      tile.removeAttribute('data-bc-speaking');
      tile.style.removeProperty('--bc-audio-level');
    }
  }

  function updateSpeakingIndicators() {
    const enabled = document.documentElement.dataset.bcHighlightSpeaker !== 'false';
    const tiles = document.querySelectorAll('.r-tile');
    if (tiles.length === 0) return;

    if (!enabled) {
      for (let i = 0; i < tiles.length; i++) {
        clearTile(tiles[i]);
      }
      return;
    }

    const now = performance.now();

    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (tile.classList.contains('r-tile-screen')) {
        clearTile(tile);
        continue;
      }

      const participant = getParticipantFromTile(tile);
      if (!participant) {
        clearTile(tile);
        continue;
      }

      const speakingNow = Boolean(participant.isSpeaking);
      const rawLevel = typeof participant.audioLevel === 'number' ? participant.audioLevel : 0;
      const level = Math.max(0, Math.min(1, speakingNow ? Math.max(rawLevel, 0.25) : rawLevel));

      if (speakingNow) {
        holdUntilByTile.set(tile, now + HOLD_MS);
      }

      const holdUntil = holdUntilByTile.get(tile) || 0;
      const isActive = speakingNow || now < holdUntil;

      if (isActive) {
        ensureSpeakBars(tile);
        if (tile.getAttribute('data-bc-speaking') !== 'true') {
          tile.setAttribute('data-bc-speaking', 'true');
        }
        tile.style.setProperty('--bc-audio-level', level.toFixed(2));
      } else {
        clearTile(tile);
      }
    }
  }

  setInterval(updateSpeakingIndicators, POLL_MS);
})();
