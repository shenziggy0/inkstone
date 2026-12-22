// IPC returns the shared settings snapshot. An export must not silently adopt
// another window's editing preferences (especially autoSave).
export function syncPdfSettings(local, shared) {
  if (shared?.pdfExport) local.pdfExport = shared.pdfExport;
  if (Array.isArray(shared?.pdfPresets)) local.pdfPresets = shared.pdfPresets;
}

// Native controls are in DIPs. Zoom is per WebFrame, including when Chromium
// propagates a same-origin zoom change initiated by another window.
export function titleBarMetrics(bar, ui, factor) {
  const zoom = Number.isFinite(factor) && factor > 0 ? factor : 1;
  const height = bar.heights[ui];
  return {
    height: Math.max(height, height / zoom),
    controls: bar.controlsWidth / zoom,
    trafficLights: 91 / zoom
  };
}
