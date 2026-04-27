import Ticket, { type ITicket } from '../models/Ticket.js';

const TICKET_STATUS = 'PENDING' as const;
const MAX_TICKET_ID_RETRIES = 3;

type TicketPriority = 'low' | 'medium' | 'high';

export type CreateTicketInput = {
  category?: string;
  priority?: TicketPriority;
  description?: string;
  attachments?: string[];
  allowContact?: boolean;
  contactEmail?: string | null;
  contactPhone?: string | null;
};

export class TicketServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'TicketServiceError';
    this.statusCode = statusCode;
  }
}

const normalizeString = (value: unknown) => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
};

const normalizeNullableString = (value: unknown) => {
  const normalized = normalizeString(value);
  return normalized.length > 0 ? normalized : null;
};

const normalizeAttachments = (attachments: unknown) => {
  if (!Array.isArray(attachments)) {
    return [];
  }

  return attachments
    .map((item) => normalizeString(item))
    .filter((item) => item.length > 0);
};

const validateCreateTicketInput = (data: CreateTicketInput) => {
  const category = normalizeString(data.category);
  const priority = normalizeString(data.priority) as TicketPriority;
  const description = normalizeString(data.description);
  const attachments = normalizeAttachments(data.attachments);
  const contactEmail = normalizeNullableString(data.contactEmail);
  const contactPhone = normalizeNullableString(data.contactPhone);

  if (!category) {
    throw new TicketServiceError('Category is required.', 400);
  }

  if (!priority) {
    throw new TicketServiceError('Priority is required.', 400);
  }

  if (!['low', 'medium', 'high'].includes(priority)) {
    throw new TicketServiceError('Priority must be one of: low, medium, high.', 400);
  }

  if (!description) {
    throw new TicketServiceError('Description is required.', 400);
  }

  if (typeof data.allowContact !== 'boolean') {
    throw new TicketServiceError('allowContact must be a boolean value.', 400);
  }

  if (data.allowContact && !contactEmail && !contactPhone) {
    throw new TicketServiceError(
      'At least one of contactEmail or contactPhone is required when allowContact is true.',
      400
    );
  }

  if (!data.allowContact && (contactEmail || contactPhone)) {
    throw new TicketServiceError(
      'contactEmail and contactPhone must be null when allowContact is false.',
      400
    );
  }

  return {
    category,
    priority,
    description,
    attachments,
    allowContact: data.allowContact,
    contactEmail: data.allowContact ? contactEmail : null,
    contactPhone: data.allowContact ? contactPhone : null,
    status: TICKET_STATUS,
  };
};

const isDuplicateTicketIdError = (error: unknown) => {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const mongoError = error as { code?: number; keyPattern?: Record<string, number> };
  return mongoError.code === 11000 && Boolean(mongoError.keyPattern?.ticketId);
};

const buildValidationError = (error: unknown) => {
  if (!error || typeof error !== 'object' || !('name' in error)) {
    return null;
  }

  const mongooseError = error as {
    name?: string;
    errors?: Record<string, { message?: string }>;
  };

  if (mongooseError.name !== 'ValidationError') {
    return null;
  }

  const message =
    Object.values(mongooseError.errors ?? {})
      .map((issue) => issue.message)
      .filter(Boolean)
      .join(' ') || 'Invalid ticket data.';

  return new TicketServiceError(message, 400);
};

export const createTicket = async (
  data: CreateTicketInput,
  userId: string
): Promise<ITicket> => {
  const normalizedUserId = normalizeString(userId);

  if (!normalizedUserId) {
    throw new TicketServiceError('Authenticated userId is required.', 401);
  }

  const payload = validateCreateTicketInput(data);

  for (let attempt = 0; attempt < MAX_TICKET_ID_RETRIES; attempt += 1) {
    try {
      const ticket = new Ticket({
        ...payload,
        userId: normalizedUserId,
      });

      return await ticket.save();
    } catch (error) {
      if (isDuplicateTicketIdError(error) && attempt < MAX_TICKET_ID_RETRIES - 1) {
        continue;
      }

      const validationError = buildValidationError(error);
      if (validationError) {
        throw validationError;
      }

      throw error;
    }
  }

  throw new TicketServiceError('Unable to create ticket at the moment. Please try again.', 500);
};

export const getUserTickets = async (userId: string): Promise<ITicket[]> => {
  const normalizedUserId = normalizeString(userId);

  if (!normalizedUserId) {
    throw new TicketServiceError('Authenticated userId is required.', 401);
  }

  return Ticket.find({ userId: normalizedUserId, status: TICKET_STATUS })
    .sort({ createdAt: -1 })
    .exec();
};

export const getTicketById = async (ticketId: string, userId: string): Promise<ITicket> => {
  const normalizedTicketId = normalizeString(ticketId);
  const normalizedUserId = normalizeString(userId);

  if (!normalizedTicketId) {
    throw new TicketServiceError('ticketId is required.', 400);
  }

  if (!normalizedUserId) {
    throw new TicketServiceError('Authenticated userId is required.', 401);
  }

  const ticket = await Ticket.findOne({
    ticketId: normalizedTicketId,
    userId: normalizedUserId,
    status: TICKET_STATUS,
  })
    .exec();

  if (!ticket) {
    throw new TicketServiceError('Ticket not found.', 404);
  }

  return ticket;
};
