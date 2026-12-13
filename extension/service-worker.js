// Route speed changes to every YouTube embed frame, then acknowledge the
// frame that actually contains a video. A stale/empty iframe may respond first,
// so do not treat the first generic acknowledgement as the active player.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'LITETUBE_SET_RATE') return;

  const tabId = sender.tab && sender.tab.id;
  if (tabId == null) {
    sendResponse({ ok: false, reason: 'No originating browser tab.' });
    return;
  }

  const rate = Math.min(4, Math.max(0.25, Number(message.rate) || 1));
  const frameMessage = {
    type: 'LITETUBE_APPLY_RATE_IN_FRAME',
    requestId: message.requestId,
    rate
  };

  chrome.webNavigation.getAllFrames({ tabId }, frames => {
    const navError = chrome.runtime.lastError;
    if (navError) {
      sendResponse({ ok: false, reason: 'Could not inspect the YouTube player frame.' });
      return;
    }

    const targets = (frames || []).filter(frame => {
      try { return new URL(frame.url).hostname === 'www.youtube-nocookie.com'; }
      catch { return false; }
    });

    if (!targets.length) {
      sendResponse({ ok: false, reason: 'YouTube embed frame not found. Start a video and try again.' });
      return;
    }

    let pending = targets.length;
    let bestVideo = null;
    let bestAny = null;
    let lastReason = 'The YouTube frame did not respond.';

    const finishOne = (response, error, frameId) => {
      if (response && response.ok) {
        const candidate = { ...response, frameId };
        if (response.foundVideo) {
          if (!bestVideo) bestVideo = candidate;
        } else if (!bestAny) {
          bestAny = candidate;
        }
      } else if (error) {
        lastReason = 'The LiteTube frame helper did not load. Reload the extension and LiteTube.';
      } else if (response && response.reason) {
        lastReason = response.reason;
      }

      pending--;
      if (pending !== 0) return;

      // Prefer a real video frame. If the video element is still being created,
      // an acknowledged frame can still retain the requested rate via its
      // MutationObserver and apply it when the element appears.
      const chosen = bestVideo || bestAny;
      if (chosen) {
        sendResponse(chosen);
      } else {
        sendResponse({ ok: false, reason: lastReason });
      }
    };

    targets.forEach(frame => {
      chrome.tabs.sendMessage(tabId, frameMessage, { frameId: frame.frameId }, response => {
        const error = chrome.runtime.lastError;
        finishOne(response, error, frame.frameId);
      });
    });
  });

  return true;
});
