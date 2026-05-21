declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      user?: {
        id: string;
        email: string;
        name: string;
        role: 'admin' | 'user';
      };
    }
  }
}

export {};
