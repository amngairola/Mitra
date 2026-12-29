declare global {
  namespace Express {
    interface Request {
      authUser?: {
        id: string;
        email: string;
        isGuest?: boolean;
      };
    }
  }
}

export {};
