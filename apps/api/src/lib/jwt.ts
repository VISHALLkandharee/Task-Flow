import jwt from 'jsonwebtoken';
import type { CookieOptions, Response } from 'express';
import { JwtPayload } from '../types/auth-types';

export const generateAccessToken = (payload: JwtPayload): string => {
  return jwt.sign(payload, process.env.JWT_SECRET as string, {
    expiresIn: '15m',
  });
};

export const generateRefreshToken = (payload: JwtPayload): string => {
  return jwt.sign(payload, process.env.JWT_REFRESH_SECRET as string, {
    expiresIn: '7d',
  });
};

export const verifyAccessToken = (token: string): JwtPayload => {
  return jwt.verify(token, process.env.JWT_SECRET as string) as JwtPayload;
};

export const verifyRefreshToken = (token: string): JwtPayload => {
  return jwt.verify(
    token,
    process.env.JWT_REFRESH_SECRET as string
  ) as JwtPayload;
};

const ACCESS_TOKEN_MAX_AGE = 15 * 60 * 1000; // 15 minutes
const REFRESH_TOKEN_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Shared cookie attributes. In production the client (Vercel) and API (Railway)
 * are on different sites, so cookies must be SameSite=None; Secure.
 * Browsers only delete a cookie when the clearing Set-Cookie carries the same
 * attributes, so set and clear must both use this.
 */
export const authCookieOptions = (): CookieOptions => {
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    path: '/',
  };
};

export const setTokenCookies = (
  res: Response,
  accessToken: string,
  refreshToken: string
) => {
  res.cookie('access_token', accessToken, {
    ...authCookieOptions(),
    maxAge: ACCESS_TOKEN_MAX_AGE,
  });

  res.cookie('refresh_token', refreshToken, {
    ...authCookieOptions(),
    maxAge: REFRESH_TOKEN_MAX_AGE,
  });
};

export const clearTokenCookies = (res: Response) => {
  res.clearCookie('access_token', authCookieOptions());
  res.clearCookie('refresh_token', authCookieOptions());
};
