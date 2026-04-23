import type { NextFunction, Request, Response } from 'express';

const isAllowedStatus = (value: unknown) =>
  value === 'pending' || value === 'paid';

export const validateWithdrawRequestBody = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const amount = typeof req.body?.amount === 'number' ? req.body.amount : Number(req.body?.amount);

  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({
      success: false,
      message: 'amount must be a number greater than 0.',
    });
  }

  next();
};

export const validateWithdrawListQuery = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const { status } = req.query;

  if (typeof status !== 'undefined' && !isAllowedStatus(status)) {
    return res.status(400).json({
      success: false,
      message: 'status query must be either pending or paid.',
    });
  }

  next();
};

export const validateWithdrawStatusBody = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (!isAllowedStatus(req.body?.status)) {
    return res.status(400).json({
      success: false,
      message: 'status must be either pending or paid.',
    });
  }

  next();
};
