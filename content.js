/**
 * Brototype Connect Grid Optimizer - Content Script
 * Automatically optimizes video tile packing and layout on connect.brototype.com/j/*
 * With Google Meet-style smooth FLIP (First, Last, Invert, Play) gliding animations
 * and uncropped Spotlight + "+N more" side strip overflow handling.
 */

(function () {
  'use strict';

  // Configuration state with default options
  let config = {
    enabled: true,
    aspectRatio: 16 / 9,
    gap: 10,
    maxCols: 0,
    animate: true,
    highlightSpeaker: true
  };

  function syncBridgeFlags() {
    document.documentElement.dataset.bcHighlightSpeaker =
      config.enabled && config.highlightSpeaker ? 'true' : 'false';
  }
  syncBridgeFlags();

  // Grid state management
  let currentGrid = null;
  let currentVideoArea = null;
  let resizeObserver = null;
  let mutationObserver = null;
  let rafId = null;
  let lastLayoutKey = '';
  let prevRects = new Map();
  const activeAnimations = new WeakMap();

  // Spotlight side-strip state management
  let currentSide = null;
  let sideResizeObserver = null;
  let sideMutationObserver = null;
  let sideSpeakObserver = null;
  let sideRafId = null;
  let sideExpanded = false;
  let ignoreSideMutation = false;

  // Load user settings if available
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
    chrome.storage.sync.get(['enabled', 'aspectRatio', 'gap', 'maxCols', 'animate', 'highlightSpeaker'], (items) => {
      if (items.enabled !== undefined) config.enabled = items.enabled;
      if (items.aspectRatio) config.aspectRatio = parseFloat(items.aspectRatio);
      if (items.gap !== undefined) config.gap = parseInt(items.gap, 10);
      if (items.maxCols !== undefined) config.maxCols = parseInt(items.maxCols, 10);
      if (items.animate !== undefined) config.animate = items.animate;
      if (items.highlightSpeaker !== undefined) config.highlightSpeaker = items.highlightSpeaker;
      syncBridgeFlags();
      lastLayoutKey = '';
      scheduleUpdate();
      scheduleSideUpdate();
    });

    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'sync') {
        if (changes.enabled) config.enabled = changes.enabled.newValue;
        if (changes.aspectRatio) config.aspectRatio = parseFloat(changes.aspectRatio.newValue);
        if (changes.gap) config.gap = parseInt(changes.gap.newValue, 10);
        if (changes.maxCols) config.maxCols = parseInt(changes.maxCols.newValue, 10);
        if (changes.animate) config.animate = changes.animate.newValue;
        if (changes.highlightSpeaker) config.highlightSpeaker = changes.highlightSpeaker.newValue;
        syncBridgeFlags();
        lastLayoutKey = '';
        scheduleUpdate();
        scheduleSideUpdate();
      }
    });
  }

  /**
   * 2D Aspect-Preserving Bounding Box Packing Algorithm
   */
  function calculateOptimalGrid(width, height, count, options) {
    const aspect = options.aspectRatio || (16 / 9);
    const gap = options.gap !== undefined ? options.gap : 10;
    const maxCols = options.maxCols || 0;

    if (count <= 0 || width <= 0 || height <= 0) {
      return { cols: 1, rows: 1, tileWidth: 0, tileHeight: 0 };
    }

    if (count === 1) {
      let w = width;
      let h = w / aspect;
      if (h > height) {
        h = height;
        w = h * aspect;
      }
      return {
        cols: 1,
        rows: 1,
        tileWidth: Math.floor(w),
        tileHeight: Math.floor(h)
      };
    }

    let bestCols = 1;
    let bestRows = count;
    let bestWidth = 0;
    let bestHeight = 0;
    let maxArea = 0;

    const colLimit = maxCols > 0 ? Math.min(count, maxCols) : count;

    for (let c = 1; c <= colLimit; c++) {
      const r = Math.ceil(count / c);

      // Width-constrained calculation
      const availW = (width - (c - 1) * gap) / c;
      const testH = availW / aspect;
      const totalH = r * testH + (r - 1) * gap;

      let w = 0;
      let h = 0;

      if (totalH <= height) {
        w = availW;
        h = testH;
      } else {
        // Height-constrained calculation
        const availH = (height - (r - 1) * gap) / r;
        const testW = availH * aspect;
        const totalW = c * testW + (c - 1) * gap;

        if (totalW <= width) {
          w = testW;
          h = availH;
        } else {
          continue;
        }
      }

      const area = w * h;
      if (area > maxArea) {
        maxArea = area;
        bestCols = c;
        bestRows = r;
        bestWidth = w;
        bestHeight = h;
      }
    }

    // Safety fallback
    if (bestWidth <= 0 || bestHeight <= 0) {
      bestCols = Math.min(colLimit, Math.ceil(Math.sqrt(count)));
      bestRows = Math.ceil(count / bestCols);
      bestWidth = Math.floor((width - (bestCols - 1) * gap) / bestCols);
      bestHeight = Math.floor(bestWidth / aspect);
    }

    return {
      cols: bestCols,
      rows: bestRows,
      tileWidth: Math.floor(bestWidth),
      tileHeight: Math.floor(bestHeight)
    };
  }

  /**
   * Applies the calculated grid variables and executes atomic FLIP animations
   * (translating AND scaling simultaneously) via Web Animations API.
   */
  function applyLayout() {
    if (!currentGrid || !currentVideoArea) return;

    if (!config.enabled) {
      currentGrid.style.removeProperty('--bc-tile-w');
      currentGrid.style.removeProperty('--bc-tile-h');
      currentGrid.style.removeProperty('--bc-cols');
      currentGrid.style.removeProperty('--bc-rows');
      currentGrid.style.removeProperty('--bc-gap');
      currentGrid.style.removeProperty('--bc-aspect');
      currentGrid.removeAttribute('data-tile-density');
      lastLayoutKey = '';
      prevRects = new Map();
      return;
    }

    const rect = currentVideoArea.getBoundingClientRect();
    const computedStyle = window.getComputedStyle(currentVideoArea);
    const paddingX = parseFloat(computedStyle.paddingLeft || '0') + parseFloat(computedStyle.paddingRight || '0');
    const paddingY = parseFloat(computedStyle.paddingTop || '0') + parseFloat(computedStyle.paddingBottom || '0');

    const availableWidth = Math.floor(rect.width - paddingX);
    const availableHeight = Math.floor(rect.height - paddingY);

    const tiles = Array.from(currentGrid.querySelectorAll('.r-tile'));
    const count = tiles.length;

    if (count === 0 || availableWidth <= 0 || availableHeight <= 0) return;

    const layoutKey = `${availableWidth}x${availableHeight}:${count}:${config.aspectRatio}:${config.gap}:${config.maxCols}`;
    if (layoutKey === lastLayoutKey) return;
    const isInitialLayout = lastLayoutKey === '';
    lastLayoutKey = layoutKey;

    // FLIP Step 1: FIRST - Use cached settled rects from the previous layout
    // so container resizes never pollute `first` with an intermediate flex-wrap reflow.
    const firstRects = new Map();
    if (config.animate && !isInitialLayout) {
      for (const tile of tiles) {
        const cached = prevRects.get(tile);
        if (cached) {
          firstRects.set(tile, cached);
        }
      }
    }

    // Cancel any in-flight WAAPI animations so `last` measures true layout geometry
    for (const tile of tiles) {
      const prevAnim = activeAnimations.get(tile);
      if (prevAnim) {
        prevAnim.cancel();
        activeAnimations.delete(tile);
      }
    }

    const result = calculateOptimalGrid(availableWidth, availableHeight, count, config);

    // FLIP Step 2: LAST - Apply new layout CSS variables
    currentGrid.style.setProperty('--bc-tile-w', `${result.tileWidth}px`);
    currentGrid.style.setProperty('--bc-tile-h', `${result.tileHeight}px`);
    currentGrid.style.setProperty('--bc-cols', `${result.cols}`);
    currentGrid.style.setProperty('--bc-rows', `${result.rows}`);
    currentGrid.style.setProperty('--bc-gap', `${config.gap}px`);
    currentGrid.style.setProperty('--bc-aspect', `${config.aspectRatio}`);

    if (result.tileHeight < 115) {
      currentGrid.setAttribute('data-tile-density', 'tiny');
    } else if (result.tileHeight < 160) {
      currentGrid.setAttribute('data-tile-density', 'compact');
    } else {
      currentGrid.setAttribute('data-tile-density', 'normal');
    }

    // Measure true settled rects and cache for the next transition
    const nextRects = new Map();
    for (const tile of tiles) {
      const last = tile.getBoundingClientRect();
      nextRects.set(tile, last);

      if (!config.animate || isInitialLayout) continue;

      const first = firstRects.get(tile);

      if (!first || first.width === 0 || first.height === 0) {
        const anim = tile.animate(
          [
            { transform: 'scale(0.85)', opacity: 0 },
            { transform: 'scale(1)', opacity: 1 }
          ],
          {
            duration: 280,
            easing: 'cubic-bezier(0.2, 0, 0, 1)'
          }
        );
        activeAnimations.set(tile, anim);
        continue;
      }

      const dx = first.left - last.left;
      const dy = first.top - last.top;
      const sx = last.width > 0 ? first.width / last.width : 1;
      const sy = last.height > 0 ? first.height / last.height : 1;

      if (
        Math.abs(dx) > 0.5 ||
        Math.abs(dy) > 0.5 ||
        Math.abs(sx - 1) > 0.01 ||
        Math.abs(sy - 1) > 0.01
      ) {
        const anim = tile.animate(
          [
            {
              transformOrigin: 'top left',
              transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`
            },
            {
              transformOrigin: 'top left',
              transform: 'translate(0px, 0px) scale(1, 1)'
            }
          ],
          {
            duration: 300,
            easing: 'cubic-bezier(0.2, 0, 0, 1)'
          }
        );
        activeAnimations.set(tile, anim);
      }
    }

    prevRects = nextRects;
  }

  /**
   * Google Meet-style Spotlight Side Strip ("+N more" overflow management)
   */
  function removeMoreTile(sideEl) {
    const existing = sideEl.querySelector('.bc-more-tile');
    if (existing) {
      ignoreSideMutation = true;
      existing.remove();
      ignoreSideMutation = false;
    }
  }

  function getOrCreateMoreTile(sideEl) {
    let btn = sideEl.querySelector('.bc-more-tile');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bc-more-tile';
      btn.addEventListener('click', () => {
        sideExpanded = !sideExpanded;
        applySpotlightLayout();
      });
      ignoreSideMutation = true;
      sideEl.appendChild(btn);
      ignoreSideMutation = false;
    }
    return btn;
  }

  function applySpotlightLayout() {
    if (!currentSide) return;

    const tiles = Array.from(currentSide.querySelectorAll(':scope > .r-tile'));

    if (!config.enabled || tiles.length === 0) {
      for (const tile of tiles) tile.classList.remove('bc-side-hidden');
      currentSide.classList.remove('bc-side-expanded', 'bc-side-2col');
      currentSide.style.removeProperty('--bc-side-w');
      removeMoreTile(currentSide);
      return;
    }

    const spotlight = currentSide.closest('.r-spotlight');
    const spotRect = spotlight ? spotlight.getBoundingClientRect() : null;
    const isDesktop = window.innerWidth > 768 && spotRect && spotRect.width > 0 && spotRect.height > 0;
    const gap = 8;

    // Check if we can expand side strip to 2 columns when there are overflow participants
    let useTwoCol = false;
    let twoColWidth = 300;
    let maxVisible = 1;

    if (isDesktop) {
      const safeSpotH = Math.max(0, spotRect.height - 4);
      const idealMainW = spotRect.height * (16 / 9);
      const spareForSide = spotRect.width - idealMainW - 10;
      const oneColTileH = 198 * (9 / 16);
      const oneColMax = Math.max(1, Math.floor((safeSpotH + gap) / (oneColTileH + gap)));

      if (tiles.length > oneColMax && spotRect.width >= 960) {
        useTwoCol = true;
        twoColWidth = spareForSide >= 300
          ? Math.min(360, Math.floor(spareForSide))
          : Math.min(320, Math.max(276, Math.floor(spotRect.width * 0.24)));
        const colW = (twoColWidth - gap - 4) / 2;
        const twoColTileH = colW * (9 / 16);
        const rowsFit = Math.max(1, Math.floor((safeSpotH + gap) / (twoColTileH + gap)));
        maxVisible = rowsFit * 2;
      } else {
        maxVisible = oneColMax;
      }
    }

    if (useTwoCol) {
      currentSide.classList.add('bc-side-2col');
      currentSide.style.setProperty('--bc-side-w', `${twoColWidth}px`);
    } else {
      currentSide.classList.remove('bc-side-2col');
      currentSide.style.removeProperty('--bc-side-w');

      const sideStyle = window.getComputedStyle(currentSide);
      const isRow = sideStyle.flexDirection === 'row';
      const actualGap = parseFloat(sideStyle.gap || '8') || 8;
      const rect = currentSide.getBoundingClientRect();
      const availSpan = (isRow ? rect.width : rect.height) - 4;
      if (availSpan <= 0) return;

      const tileSpan = isRow
        ? 140
        : (currentSide.clientWidth - parseFloat(sideStyle.paddingRight || '0')) * (9 / 16);
      maxVisible = Math.max(1, Math.floor((availSpan + actualGap) / (tileSpan + actualGap)));
    }

    if (tiles.length <= maxVisible) {
      sideExpanded = false;
      currentSide.classList.remove('bc-side-expanded');
      for (const tile of tiles) tile.classList.remove('bc-side-hidden');
      removeMoreTile(currentSide);
      return;
    }

    if (sideExpanded) {
      currentSide.classList.add('bc-side-expanded');
      for (const tile of tiles) tile.classList.remove('bc-side-hidden');

      const btn = getOrCreateMoreTile(currentSide);
      btn.className = 'bc-more-tile bc-more-tile-less';
      btn.title = 'Collapse participant strip';
      btn.innerHTML = '<span class="bc-more-label">Show less</span>';
      return;
    }

    currentSide.classList.remove('bc-side-expanded');
    const visibleCount = Math.max(1, maxVisible - 1);
    const hiddenTiles = tiles.slice(visibleCount);

    tiles.forEach((tile, index) => {
      if (index < visibleCount) {
        tile.classList.remove('bc-side-hidden');
      } else {
        tile.classList.add('bc-side-hidden');
      }
    });

    const hiddenCount = hiddenTiles.length;
    const speakingHidden = hiddenTiles.filter((t) => t.getAttribute('data-bc-speaking') === 'true');
    const getTileName = (t) =>
      t.querySelector('.r-tile-name')?.textContent?.trim() ||
      t.querySelector('.r-avatar-name')?.textContent?.trim() || '?';

    const initials = (speakingHidden.length > 0 ? speakingHidden : hiddenTiles)
      .slice(0, 3)
      .map((t) => getTileName(t).charAt(0).toUpperCase());

    const btn = getOrCreateMoreTile(currentSide);
    btn.className = speakingHidden.length > 0 ? 'bc-more-tile bc-more-speaking' : 'bc-more-tile';
    btn.title = `Show ${hiddenCount} more participants`;

    const escapeHtml = (str) =>
      str.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

    let subLabel = `+${hiddenCount} more`;
    if (speakingHidden.length === 1) {
      const firstName = escapeHtml(getTileName(speakingHidden[0]).split(/\s+/)[0]);
      subLabel = `+${hiddenCount} · ${firstName} speaking`;
    } else if (speakingHidden.length > 1) {
      subLabel = `+${hiddenCount} · ${speakingHidden.length} speaking`;
    }

    btn.innerHTML = `
      <div class="bc-more-avatars">
        ${initials.map((ch) => `<span class="bc-more-avatar">${escapeHtml(ch)}</span>`).join('')}
      </div>
      <span class="bc-more-label">${subLabel}</span>
    `;
  }

  function scheduleUpdate() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(applyLayout);
  }

  function scheduleSideUpdate() {
    if (sideRafId) cancelAnimationFrame(sideRafId);
    sideRafId = requestAnimationFrame(applySpotlightLayout);
  }

  function attachToGrid(gridElement) {
    if (currentGrid === gridElement) return;

    detachGrid();
    currentGrid = gridElement;
    currentVideoArea = gridElement.closest('.r-video-area') || gridElement.parentElement;
    lastLayoutKey = '';

    if (!currentVideoArea) return;

    resizeObserver = new ResizeObserver(() => {
      applyLayout();
    });
    resizeObserver.observe(currentVideoArea);

    mutationObserver = new MutationObserver(() => {
      scheduleUpdate();
    });
    mutationObserver.observe(currentGrid, {
      childList: true,
      subtree: false
    });

    scheduleUpdate();
  }

  function detachGrid() {
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    currentGrid = null;
    currentVideoArea = null;
    lastLayoutKey = '';
    prevRects = new Map();
  }

  function attachToSpotlightSide(sideElement) {
    if (currentSide === sideElement) return;

    detachSpotlightSide();
    currentSide = sideElement;
    sideExpanded = false;

    sideResizeObserver = new ResizeObserver(() => {
      scheduleSideUpdate();
    });
    sideResizeObserver.observe(currentSide);

    sideMutationObserver = new MutationObserver(() => {
      if (ignoreSideMutation) return;
      scheduleSideUpdate();
    });
    sideMutationObserver.observe(currentSide, {
      childList: true,
      subtree: false
    });

    sideSpeakObserver = new MutationObserver(() => {
      if (!sideExpanded) scheduleSideUpdate();
    });
    sideSpeakObserver.observe(currentSide, {
      attributes: true,
      attributeFilter: ['data-bc-speaking'],
      subtree: true
    });

    scheduleSideUpdate();
  }

  function detachSpotlightSide() {
    if (sideResizeObserver) {
      sideResizeObserver.disconnect();
      sideResizeObserver = null;
    }
    if (sideMutationObserver) {
      sideMutationObserver.disconnect();
      sideMutationObserver = null;
    }
    if (sideSpeakObserver) {
      sideSpeakObserver.disconnect();
      sideSpeakObserver = null;
    }
    if (currentSide) {
      removeMoreTile(currentSide);
    }
    currentSide = null;
    sideExpanded = false;
  }

  function initRoomWatcher() {
    const checkExisting = () => {
      const grid = document.querySelector('.r-tiles-grid');
      if (grid) {
        attachToGrid(grid);
      } else if (currentGrid) {
        detachGrid();
      }

      const side = document.querySelector('.r-spotlight-side');
      if (side) {
        attachToSpotlightSide(side);
      } else if (currentSide) {
        detachSpotlightSide();
      }
    };

    checkExisting();

    const bodyObserver = new MutationObserver(() => {
      checkExisting();
    });

    bodyObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRoomWatcher);
  } else {
    initRoomWatcher();
  }
})();
