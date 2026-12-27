const cloudinary = require('cloudinary').v2;
const Message = require('../models/Message');
const WhatsAppContact = require('../models/WhatsAppContact');
const { getMediaMetadata, downloadMediaBuffer, uploadMediaBuffer } = require('./metaCloudService');
const { attachInboundMediaToCustomer } = require('./crmIntegrationService');
const { emitWhatsAppEvent } = require('../socket');

if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key:    process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

function hasCloudinary() {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}

async function uploadBufferToCloudinary(buffer, { folder, filename, mimeType }) {
  const base64Uri = `data:${mimeType};base64,${buffer.toString('base64')}`;
  const isImage = mimeType.startsWith('image/');
  return cloudinary.uploader.upload(base64Uri, {
    folder,
    resource_type: isImage ? 'image' : 'raw',
    public_id: `${Date.now()}_${(filename || 'file').replace(/[^a-zA-Z0-9._-]/g, '_')}`,
  });
}

/**
 * Download an inbound Meta WhatsApp media file and persist it safely for CRM access.
 */
async function fetchAndStoreInboundMedia({ messageId, metaMediaId, conversationId, filename, mimeType }) {
  if (!messageId || !metaMediaId) return null;

  try {
    const meta = await getMediaMetadata(metaMediaId);
    if (!meta?.url) throw new Error('Meta did not return a download URL');

    const { buffer, contentType } = await downloadMediaBuffer(meta.url);
    const effectiveMime = mimeType || meta.mime_type || contentType;
    const effectiveName = filename || `whatsapp_${metaMediaId}`;

    let url = '';
    let dataUri = '';

    if (hasCloudinary()) {
      try {
        const up = await uploadBufferToCloudinary(buffer, {
          folder: `speednet/whatsapp/${conversationId}`,
          filename: effectiveName,
          mimeType: effectiveMime,
        });
        url = up.secure_url;
      } catch (cloudErr) {
        console.warn('Cloudinary WhatsApp media upload warning:', cloudErr.message);
      }
    }

    if (!url) {
      // Store as protected inline data served only via authenticated /api/whatsapp/media/:messageId
      dataUri = `data:${effectiveMime};base64,${buffer.toString('base64')}`;
    }

    const updated = await Message.findByIdAndUpdate(
      messageId,
      {
        $set: {
          'media.mime_type': effectiveMime,
          'media.filename': effectiveName,
          'media.size': buffer.length,
          'media.url': url,
          'media.data': dataUri,
          'media.fetch_status': 'ready',
        },
      },
      { new: true }
    );

    if (updated) {
      emitWhatsAppEvent('message:updated', updated.toJSON(), conversationId);
      const contact = await WhatsAppContact.findById(updated.contact_id);
      if (contact) {
        attachInboundMediaToCustomer({
          message: { ...updated.toObject(), media: { ...updated.media.toObject(), data: dataUri } },
          contact,
        }).catch((err) => console.warn('Attach WhatsApp media to customer warning:', err.message));
      }
    }
    return updated;
  } catch (err) {
    await Message.findByIdAndUpdate(messageId, {
      $set: { 'media.fetch_status': 'failed' },
    }).catch(() => null);
    throw err;
  }
}

/**
 * Prepare an outbound media upload from base64 data URI -> Meta media ID + CRM storage URL.
 */
async function prepareOutboundMedia({ dataUrl, mimeType, filename, conversationId }) {
  if (!dataUrl || !dataUrl.startsWith('data:')) {
    throw new Error('Valid base64 data URI is required');
  }

  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error('Malformed data URI');

  const resolvedMime = mimeType || match[1];
  const buffer = Buffer.from(match[2], 'base64');

  // Upload to Meta Graph Media endpoint so Meta delivers reliably without needing public URL
  const metaUpload = await uploadMediaBuffer(buffer, {
    mimeType: resolvedMime,
    filename: filename || 'attachment',
  });

  let storedUrl = '';
  if (hasCloudinary()) {
    try {
      const up = await uploadBufferToCloudinary(buffer, {
        folder: `speednet/whatsapp/${conversationId}`,
        filename: filename || 'attachment',
        mimeType: resolvedMime,
      });
      storedUrl = up.secure_url;
    } catch (cloudErr) {
      console.warn('Cloudinary outbound store warning:', cloudErr.message);
    }
  }

  return {
    metaMediaId: metaUpload.id,
    mimeType: resolvedMime,
    size: buffer.length,
    url: storedUrl,
    dataUri: storedUrl ? '' : dataUrl,
  };
}

module.exports = {
  fetchAndStoreInboundMedia,
  prepareOutboundMedia,
};
