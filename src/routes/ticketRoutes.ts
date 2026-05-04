import express from 'express';
import multer from 'multer';
import authMiddleware from '../middleware/authMiddleware.js';
import {
  createTicketController,
  getTicketAttachmentSignatureController,
  getTicketByIdController,
  getUserTicketsController,
  uploadTicketAttachmentsController,
} from '../controllers/ticketController.js';
import { upload } from '../controllers/uploadController.js';

const router = express.Router();
const MAX_TICKET_ATTACHMENTS = 5;

router.post('/attachments', authMiddleware, (req, res) => {
  upload.array('attachments', MAX_TICKET_ATTACHMENTS)(req, res, error => {
    if (error) {
      console.log('upload error:', error);

      const message =
        error instanceof multer.MulterError
          ? error.code === 'LIMIT_FILE_SIZE'
            ? 'Each attachment must be 10MB or smaller.'
            : 'Attachment upload failed. Please try again.'
          : error instanceof Error
            ? error.message
            : 'Attachment upload failed.';

      return res.status(400).json({
        success: false,
        message,
      });
    }

    void uploadTicketAttachmentsController(req, res);
  });
});
router.get('/attachments/signature', authMiddleware, getTicketAttachmentSignatureController);

router.post('/create', authMiddleware, createTicketController);
router.get('/', authMiddleware, getUserTicketsController);
router.get('/:ticketId', authMiddleware, getTicketByIdController);

export default router;
