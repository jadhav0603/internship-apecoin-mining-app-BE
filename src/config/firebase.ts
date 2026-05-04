import admin from 'firebase-admin';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const resolveServiceAccount = () => {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  }

  const configuredPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH
    ? path.resolve(process.cwd(), process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
    : path.join(__dirname, '../../serviceAccountKey.json');

  if (!fs.existsSync(configuredPath)) {
    throw new Error(
      `Firebase service account credentials were not found at ${configuredPath}. Set FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_PATH.`,
    );
  }

  return JSON.parse(fs.readFileSync(configuredPath, 'utf8'));
};

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(resolveServiceAccount()),
  });
}

export default admin;
