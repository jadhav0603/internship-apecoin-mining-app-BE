import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import userStatusMiddleware from '../middleware/userStatusMiddleware.js';
import { sendNotificationToUser } from '../services/notificationService.js';

const router = express.Router();

const normalizeString = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';

const normalizeEmail = (value: unknown) => normalizeString(value).toLowerCase();

router.use(authMiddleware, userStatusMiddleware);

router.post('/send', async (req, res) => {
  try {
    const title = normalizeString(req.body?.title);
    const body = normalizeString(req.body?.body);

    if (!title || !body) {
      return res.status(400).json({
        success: false,
        message: 'Both title and body are required.',
      });
    }

    const requestedUid = normalizeString(req.body?.uid);
    const requestedEmail = normalizeEmail(req.body?.email);
    const currentUid = normalizeString(req.user?.uid);
    const currentEmail = normalizeEmail(req.user?.email);

    const apiKeyHeader = normalizeString(req.headers['x-notification-api-key']);
    const apiKey = normalizeString(process.env.NOTIFICATION_API_KEY);
    const hasApiKeyAccess = Boolean(apiKey && apiKeyHeader && apiKeyHeader === apiKey);

    if (
      !hasApiKeyAccess &&
      ((requestedUid && requestedUid !== currentUid) ||
        (requestedEmail && requestedEmail !== currentEmail))
    ) {
      return res.status(403).json({
        success: false,
        message:
          'You can only send test notifications to your own account without a notification API key.',
      });
    }

    const data =
      req.body?.data && typeof req.body.data === 'object' && !Array.isArray(req.body.data)
        ? Object.fromEntries(
            Object.entries(req.body.data).map(([key, value]) => [
              key,
              String(value ?? ''),
            ]),
          )
        : undefined;

    const result = await sendNotificationToUser(
      {
        uid: requestedUid || currentUid,
        email: requestedEmail || currentEmail,
      },
      {
        title,
        body,
        ...(data ? { data } : {}),
      },
    );

    return res.status(200).json({
      success: result.status === 'sent',
      message:
        result.status === 'sent'
          ? 'Notification sent successfully.'
          : result.status === 'skipped_no_tokens'
            ? 'No registered FCM tokens were found for the target user.'
            : 'Notification delivery failed.',
      result,
    });
  } catch (error) {
    console.error('[notifications] send route failed:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error while sending the notification.',
    });
  }
});

export default router;
