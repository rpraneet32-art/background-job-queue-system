import { Request, Response, NextFunction } from 'express';

// For this project, a simple hardcoded token is used. In production, use JWT or API Key lookup.
const VALID_TOKEN = 'secret-api-key';

export const authMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header' });
    return;
  }

  const token = authHeader.split(' ')[1];
  
  if (token !== VALID_TOKEN) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  
  // Attach user id / service info if needed
  (req as any).user = 'system-api-key';
  
  next();
};
