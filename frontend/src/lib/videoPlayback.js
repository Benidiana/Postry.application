/** Ensure only one Viral feed video plays at a time. */
let current = null;

export function claimPlayback(video) {
  if (!video) return;
  if (current && current !== video) {
    try { current.pause(); } catch (_) { /* ignore */ }
  }
  current = video;
}

export function releasePlayback(video) {
  if (current === video) current = null;
}
