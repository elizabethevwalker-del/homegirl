// Source for public/vendor/blob-upload.js. Rebuild with:
//   npx esbuild tools/blob-upload.entry.js --bundle --minify --format=iife --outfile=public/vendor/blob-upload.js
import { upload } from '@vercel/blob/client'

// Sends a photo or video straight from the device to Homegirl's private file store.
window.hgUpload = (id, file, type) =>
  upload('u/' + id, file, {
    access: 'private',
    handleUploadUrl: '/api/blob/upload',
    contentType: type || file.type || 'application/octet-stream',
    multipart: file.size > 8 * 1024 * 1024,
  })
