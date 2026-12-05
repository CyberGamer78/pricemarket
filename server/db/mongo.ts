import mongoose from 'mongoose';

export type DbConnectionStatus = 'connected' | 'connecting' | 'disconnected' | 'unconfigured' | 'error';

let lastConnectionError: string | null = null;

export async function connectMongoDB(): Promise<boolean> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    return false;
  }

  if (mongoose.connection.readyState === 1) {
    return true;
  }

  try {
    lastConnectionError = null;
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 8000,
      maxPoolSize: 10,
    });
    return true;
  } catch (err) {
    lastConnectionError = err instanceof Error ? err.message : 'MongoDB connection failed';
    console.error('[mongodb] Connection error:', lastConnectionError);
    return false;
  }
}

export function isMongoConnected(): boolean {
  return Boolean(process.env.MONGODB_URI?.trim()) && mongoose.connection.readyState === 1;
}

export function getDbStatus(): {
  status: DbConnectionStatus;
  configured: boolean;
  error: string | null;
} {
  const configured = Boolean(process.env.MONGODB_URI?.trim());
  if (!configured) {
    return { status: 'unconfigured', configured: false, error: null };
  }

  switch (mongoose.connection.readyState) {
    case 1:
      return { status: 'connected', configured: true, error: null };
    case 2:
      return { status: 'connecting', configured: true, error: null };
    default:
      return {
        status: lastConnectionError ? 'error' : 'disconnected',
        configured: true,
        error: lastConnectionError,
      };
  }
}
