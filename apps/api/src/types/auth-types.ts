export interface RegisterInput {
    name: string;
    email: string;
    password: string;
    workspaceName: string;
}

export interface LoginInput {
    email: string;
    password: string;
}


export interface JwtPayload {
   userId: string;
   email: string;
   /** User's tokenVersion when the token was issued. Missing on tokens issued
    *  before session revocation existed; those are treated as version 0. */
   tokenVersion?: number;
   iat?: number;
   exp?: number;
}