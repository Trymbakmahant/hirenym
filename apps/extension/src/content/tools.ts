import { applyFills, capturePage } from './page-fields.js';
import { previewDescriptions } from './tools/description.js';
import { discoverThumbnailTargets, preferredThumbnailTarget, prepareThumbnail, uploadThumbnail } from './tools/thumbnail.js';

// The extension owns these capabilities. Agents provide data, never executable DOM actions.
export const browserTools = {
  fillForm: { id: 'fill_form', label: 'Fill form', inspect: capturePage, execute: applyFills },
  previewDescription: { id: 'preview_description', label: 'Preview description', execute: previewDescriptions },
  uploadThumbnail: {
    id: 'upload_thumbnail', label: 'Upload thumbnail',
    inspect: discoverThumbnailTargets, preferred: preferredThumbnailTarget,
    prepare: prepareThumbnail, execute: uploadThumbnail
  }
} as const;
