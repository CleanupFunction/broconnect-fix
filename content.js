/**
 * Brototype Connect Grid Optimizer - Content Script
 * Automatically optimizes video tile packing and layout on connect.brototype.com/j/*
 * With Google Meet-style smooth FLIP (First, Last, Invert, Play) gliding animations
 * using the Web Animations API (position + scale) for zero-overlap transitions.
 */

(function () {
  'use strict';

  // Configuration state with default options
  let config = {
    enabled: true,
    aspectRatio: 16 / 9,
    gap: 10,
    maxCols: 0,
    animate: true
  };

  // State management
  let currentGrid = null;
  let currentVideoArea = null;
  let resizeObserver = null;
  let mutationObserver = null;
  let rafId = null;
  let lastLayoutKey = '';
  const activeAnimations = new WeakMap();

  // Load user settings if available
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
    chrome.storage.sync.get(['enabled', 'aspectRatio', 'gap', 'maxCols', 'animate'], (items) => {
      if (items.enabled !== undefined) config.enabled = items.enabled;
      if (items.aspectRatio) config.aspectRatio = parseFloat(items.aspectRatio);
      if (items.gap !== undefined) config.gap = parseInt(items.gap, 10);
      if (items.maxCols !== undefined) config.maxCols = parseInt(items.maxCols, 10);
      if (items.animate !== undefined) config.animate = items.animate;
      lastLayoutKey = '';
      scheduleUpdate();
    });

    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'sync') {
        if (changes.enabled) config.enabled = changes.enabled.newValue;
        if (changes.aspectRatio) config.aspectRatio = parseFloat(changes.aspectRatio.newValue);
        if (changes.gap) config.gap = parseInt(changes.gap.newValue, 10);
        if (changes.maxCols) config.maxCols = parseInt(changes.maxCols.newValue, 10);
        if (changes.animate) config.animate = changes.animate.newValue;
        lastLayoutKey = '';
        scheduleUpdate();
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

    // FLIP Step 1: FIRST - Record current visual rects (including any mid-flight transform)
    const firstRects = new Map();
    if (config.animate && !isInitialLayout) {
      for (const tile of tiles) {
        firstRects.set(tile, tile.getBoundingClientRect());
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

    // FLIP Step 3 & 4: INVERT & PLAY synchronously (zero 1-frame flash, zero overlap)
    if (config.animate && !isInitialLayout) {
      for (const tile of tiles) {
        const first = firstRects.get(tile);
        const last = tile.getBoundingClientRect();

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
    }
  }

  function scheduleUpdate() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(applyLayout);
  }

  function attachToGrid(gridElement) {
    if (currentGrid === gridElement) return;

    detachGrid();
    currentGrid = gridElement;
    currentVideoArea = gridElement.closest('.r-video-area') || gridElement.parentElement;
    lastLayoutKey = '';

    if (!currentVideoArea) return;

    resizeObserver = new ResizeObserver(() => {
      scheduleUpdate();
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
  }

  function initRoomWatcher() {
    const checkExisting = () => {
      const grid = document.querySelector('.r-tiles-grid');
      if (grid) {
        attachToGrid(grid);
      } else if (currentGrid) {
        detachGrid();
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
