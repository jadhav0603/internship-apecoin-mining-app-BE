import type { Request, Response } from 'express';
import {
  TicketServiceError,
  createTicket,
  getTicketById,
  getUserTickets,
} from '../services/ticketService.js';
import {
  createSignedUploadParams,
  uploadImageBuffer,
} from '../services/cloudinaryUploadService.js';

type UploadedFile = Express.Multer.File;
type AttachmentRequest = Request & {
  files?: UploadedFile[] | { [fieldname: string]: UploadedFile[] };
};

const getAuthenticatedUserId = (req: Request) => req.user?.uid?.trim() ?? '';
const getUploadedFiles = (req: AttachmentRequest) => {
  if (Array.isArray(req.files)) {
    return req.files;
  }

  if (req.files && typeof req.files === 'object') {
    return Object.values(req.files).flat();
  }

  return [];
};

const handleTicketError = (res: Response, error: unknown, fallbackMessage: string) => {
  if (error instanceof TicketServiceError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  console.error(fallbackMessage, error);
  return res.status(500).json({
    success: false,
    message: 'Server error',
  });
};

export const createTicketController = async (req: Request, res: Response) => {
  try {
    const userId = getAuthenticatedUserId(req);
    console.log('req.body:', req.body);
    console.log('req.files:', (req as AttachmentRequest).files);

    const ticket = await createTicket(req.body, userId);

    return res.status(201).json({
      success: true,
      message: 'Ticket created successfully.',
      ticket,
    });
  } catch (error) {
    return handleTicketError(res, error, '[ticketController] createTicketController error:');
  }
};

export const uploadTicketAttachmentsController = async (
  req: Request,
  res: Response,
) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    const attachmentRequest = req as AttachmentRequest;
    const files = getUploadedFiles(attachmentRequest);

    console.log('req.body:', req.body);
    console.log('req.files:', attachmentRequest.files);

    if (!files.length) {
      return res.status(400).json({
        success: false,
        message: 'No attachment files were provided.',
      });
    }

    const attachments = await Promise.all(
      files.map(file =>
        uploadImageBuffer(file.buffer, file.originalname, {
          folder: 'apecoin/tickets',
          transformation: [{ quality: 'auto:good', fetch_format: 'auto' }],
        }),
      ),
    );

    return res.status(200).json({
      success: true,
      message: 'Attachments uploaded successfully.',
      attachments,
    });
  } catch (error) {
    console.log('upload error:', error);
    const message =
      error instanceof Error ? error.message : 'Attachment upload failed.';
    console.error(
      '[ticketController] uploadTicketAttachmentsController error:',
      error,
    );
    return res.status(500).json({
      success: false,
      message,
    });
  }
};

export const getTicketAttachmentSignatureController = async (
  req: Request,
  res: Response,
) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    return res.status(200).json({
      success: true,
      ...createSignedUploadParams('apecoin/tickets'),
    });
  } catch (error) {
    return handleTicketError(
      res,
      error,
      '[ticketController] getTicketAttachmentSignatureController error:',
    );
  }
};

export const getUserTicketsController = async (req: Request, res: Response) => {
  try {
    const userId = getAuthenticatedUserId(req);

    const tickets = await getUserTickets(userId);

    return res.status(200).json({
      success: true,
      count: tickets.length,
      tickets,
    });
  } catch (error) {
    return handleTicketError(res, error, '[ticketController] getUserTicketsController error:');
  }
};

export const getTicketByIdController = async (req: Request, res: Response) => {
  try {
    const userId = getAuthenticatedUserId(req);
    const ticketId = typeof req.params.ticketId === 'string' ? req.params.ticketId : '';

    const ticket = await getTicketById(ticketId, userId);

    return res.status(200).json({
      success: true,
      ticket,
    });
  } catch (error) {
    return handleTicketError(res, error, '[ticketController] getTicketByIdController error:');
  }
};
