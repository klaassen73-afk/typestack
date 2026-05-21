export interface AccessTokenPayload {
  sub: string;          // user id
  role: 'admin' | 'user';
  machineId: string;    // ties the access token back to a refresh_tokens row
  iat: number;
  exp: number;
}
