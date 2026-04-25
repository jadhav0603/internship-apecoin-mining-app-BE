import type { Request, Response } from 'express';
import {
  getWithdrawById,
  getWithdrawList,
  requestWithdraw,
  updateWithdrawStatus,
  WithdrawServiceError,
} from '../services/withdrawService.js';

const getRequestUserId = (req: Request) => req.user?.uid?.trim() || '';
const getRequestEmail = (req: Request) => req.user?.email?.trim().toLowerCase() || '';

const sendErrorResponse = (res: Response, error: unknown, fallbackMessage: string) => {
  if (error instanceof WithdrawServiceError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  console.error(fallbackMessage, error);
  return res.status(500).json({
    success: false,
    message: 'Internal server error.',
  });
};

export const handleRequestWithdraw = async (req: Request, res: Response) => {
  try {
    const withdraw = await requestWithdraw({
      userId: getRequestUserId(req),
      email: getRequestEmail(req),
      amount: req.body?.amount,
    });

    return res.status(201).json({
      success: true,
      message: 'Withdraw request submitted successfully.',
      data: withdraw,
    });
  } catch (error) {
    return sendErrorResponse(res, error, '[withdraw] handleRequestWithdraw error:');
  }
};

export const handleGetWithdrawList = async (req: Request, res: Response) => {
  try {
    const rawStatus = Array.isArray(req.query?.status)
      ? req.query.status[0]
      : req.query?.status;

    const withdrawList = await getWithdrawList({
      userId: getRequestUserId(req),
      ...(rawStatus ? { status: rawStatus as 'pending' | 'paid' } : {}),
    });

    return res.status(200).json({
      success: true,
      message: 'Withdraw records fetched successfully.',
      data: withdrawList,
    });
  } catch (error) {
    return sendErrorResponse(res, error, '[withdraw] handleGetWithdrawList error:');
  }
};

export const handleGetWithdrawById = async (req: Request, res: Response) => {
  try {
    const withdrawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const withdraw = await getWithdrawById(withdrawId ?? '', getRequestUserId(req));

    return res.status(200).json({
      success: true,
      message: 'Withdraw record fetched successfully.',
      data: withdraw,
    });
  } catch (error) {
    return sendErrorResponse(res, error, '[withdraw] handleGetWithdrawById error:');
  }
};

export const handleUpdateWithdrawStatus = async (req: Request, res: Response) => {
  try {
    const withdrawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const nextStatus = Array.isArray(req.body?.status) ? req.body.status[0] : req.body?.status;

    const withdraw = await updateWithdrawStatus({
      userId: getRequestUserId(req),
      id: withdrawId ?? '',
      status: nextStatus as 'pending' | 'paid',
    });

    return res.status(200).json({
      success: true,
      message: 'Withdraw status updated successfully.',
      data: withdraw,
    });
  } catch (error) {
    return sendErrorResponse(res, error, '[withdraw] handleUpdateWithdrawStatus error:');
  }
};
