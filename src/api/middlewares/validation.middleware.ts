import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';

export const validatePayload = (schema: z.ZodSchema<any>) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: 'Validation failed', details: (err as z.ZodError<any>).issues });
        return;
      }
      next(err);
    }
  };
};
