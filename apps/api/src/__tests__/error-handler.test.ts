import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import jwt from 'jsonwebtoken';
import ErrorHandlerMiddleware from '../middlewares/Error_Handler';
import ApiError from '../lib/ApiError';

const req = { method: 'GET', originalUrl: '/api/v1/test' } as Request;

const run = (err: unknown) => {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  } as unknown as Response;
  ErrorHandlerMiddleware(err as any, req, res, jest.fn());
  const status = (res.status as jest.Mock).mock.calls[0][0];
  const body = (res.json as jest.Mock).mock.calls[0][0];
  return { status, body };
};

describe('ErrorHandlerMiddleware', () => {
  it('returns the message of an ApiError', () => {
    const { status, body } = run(new ApiError('Project not found', 404));
    expect(status).toBe(404);
    expect(body.message).toBe('Project not found');
  });

  it('hides the message of an unexpected 500 outside development', () => {
    const { status, body } = run(
      new Error('Invalid `prisma.task.update()` invocation: column "secret" does not exist')
    );
    expect(status).toBe(500);
    expect(body.message).toBe('Internal Server Error');
    expect(JSON.stringify(body)).not.toMatch(/prisma|secret/);
  });

  it('keeps the message of an ApiError we raised deliberately with a 500', () => {
    const { status, body } = run(new ApiError('Failed to cancel billing subscription.', 500));
    expect(status).toBe(500);
    expect(body.message).toBe('Failed to cancel billing subscription.');
  });

  it('maps a Prisma unique-constraint error to 409', () => {
    const err = new Prisma.PrismaClientKnownRequestError('Unique constraint failed on slug', {
      code: 'P2002',
      clientVersion: 'test',
    });
    const { status, body } = run(err);
    expect(status).toBe(409);
    expect(body.message).not.toMatch(/slug/);
  });

  it('maps a Prisma record-not-found error to 404', () => {
    const err = new Prisma.PrismaClientKnownRequestError('Record to update not found', {
      code: 'P2025',
      clientVersion: 'test',
    });
    expect(run(err).status).toBe(404);
  });

  it('maps an expired JWT to 401', () => {
    const err = new jwt.TokenExpiredError('jwt expired', new Date());
    expect(run(err).status).toBe(401);
  });

  it('maps a malformed JSON body to 400', () => {
    const err = Object.assign(new SyntaxError('Unexpected token'), {
      type: 'entity.parse.failed',
      status: 400,
    });
    const { status, body } = run(err);
    expect(status).toBe(400);
    expect(body.message).toMatch(/malformed json/i);
  });

  it('keeps the existing response shape', () => {
    const { body } = run(new ApiError('Nope', 403));
    expect(body).toEqual({
      success: false,
      statusCode: 403,
      message: 'Nope',
      error: { message: 'Nope' },
    });
  });
});
