import type { NextFunction, Request, Response } from 'express';

const isAllowedStatus = (value: unknown) =>
  value === 'pending' || value === 'paid';
const UPI_ID_REGEX = /^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,63}$/i;

export const validateWithdrawRequestBody = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const upiId =
    typeof req.body?.upiId === 'string' ? req.body.upiId.trim().toLowerCase() : '';

  if (!upiId) {
    return res.status(400).json({
      success: false,
      message: 'UPI ID is required.',
    });
  }

  if (!UPI_ID_REGEX.test(upiId)) {
    return res.status(400).json({
      success: false,
      message: 'UPI ID must be in a valid format like yourname@bank.',
    });
  }

  req.body.upiId = upiId;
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
