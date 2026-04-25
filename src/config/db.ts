import mongoose from 'mongoose';
import dotenv from 'dotenv';
import dns from 'dns';

dns.setServers(['8.8.8.8', '1.1.1.1']);

dotenv.config();

const DEFAULT_LOCAL_MONGO_URI = 'mongodb://127.0.0.1:27017/apecoin';
const DEFAULT_DB_NAME = 'apecoin';

const unique = (values: string[]) => [...new Set(values)];

const sanitizeMongoUri = (mongoUri: string) =>
  mongoUri.replace(/\/\/([^:/?#]+):([^@]+)@/, '//***:***@');

const getConnectionCandidates = () => {
  const candidates: string[] = [];
  const primaryUri = process.env.MONGO_URI?.trim();
  const fallbackUri = process.env.MONGO_URI_FALLBACK?.trim();

  if (primaryUri) candidates.push(primaryUri);
  if (fallbackUri) candidates.push(fallbackUri);

  if (process.env.NODE_ENV !== 'production') {
    candidates.push(DEFAULT_LOCAL_MONGO_URI);
  }

  return unique(candidates.filter(Boolean));
};

const isSrvLookupError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);

  return (
    message.includes('querySrv') ||
    message.includes('ECONNREFUSED') ||
    message.includes('ENOTFOUND') ||
    message.includes('ETIMEOUT')
  );
};

const buildHelpfulError = (lastError: unknown, candidates: string[]) => {
  const attemptedUris = candidates.map(sanitizeMongoUri).join(', ');
  const rawMessage = lastError instanceof Error ? lastError.message : String(lastError);

  if (isSrvLookupError(lastError)) {
    return new Error(
      [
        `MongoDB SRV lookup failed while trying: ${attemptedUris}.`,
        'Check DNS / internet / firewall.',
        'You can also use fallback or local MongoDB.',
        `Original error: ${rawMessage}`,
      ].join(' ')
    );
  }

  return new Error(
    `MongoDB connection failed after trying ${attemptedUris}. Last error: ${rawMessage}`
  );
};

const connectDB = async () => {
  const candidates = getConnectionCandidates();

  console.log('[db] connectDB called');
  console.log('[db] MONGO_URI present:', Boolean(process.env.MONGO_URI?.trim()));
  console.log(
    '[db] connection candidates:',
    candidates.map(sanitizeMongoUri)
  );

  if (candidates.length === 0) {
    throw new Error('MONGO_URI is not set in environment variables');
  }

  let lastError: unknown;

  for (const mongoUri of candidates) {
    try {
      console.log('[db] attempting connection:', sanitizeMongoUri(mongoUri));
      const conn = await mongoose.connect(mongoUri, {
        dbName: process.env.MONGO_DB_NAME || DEFAULT_DB_NAME,
        family: 4, // from user1 (important for IPv4 fix)
        serverSelectionTimeoutMS: 15000,
      });

      console.log(
        `MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`
      );
      console.log('[db] readyState after connect:', conn.connection.readyState);

      if (mongoUri !== candidates[0]) {
        console.warn(
          `[db] Connected using fallback URI: ${sanitizeMongoUri(mongoUri)}`
        );
      }

      return conn;
    } catch (error) {
      lastError = error;
      console.error(
        `[db] Failed to connect with ${sanitizeMongoUri(mongoUri)}:`,
        error
      );
    }
  }

  throw buildHelpfulError(lastError, candidates);
};

export default connectDB;
