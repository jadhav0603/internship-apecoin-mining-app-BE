import type { Request, Response } from 'express';
import {
  TicketServiceError,
  createTicket,
  getTicketById,
  getUserTickets,
} from '../services/ticketService.js';

const getAuthenticatedUserId = (req: Request) => req.user?.uid?.trim() ?? '';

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
