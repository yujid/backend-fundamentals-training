import { json, type NextFunction, type Request, type Response } from 'express';
import { ApiError } from './api-error.js';

const parse = json({ limit: 8192 });

export function parseJsonBody(request: Request, response: Response, next: NextFunction) {
  parse(request, response, error => {
    if (error?.status >= 400 && error.status < 500) {
      return next(new ApiError(400, response.locals.invalidRequestCode ?? 'invalid_request'));
    }
    next(error);
  });
}
