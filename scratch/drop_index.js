import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/apecoin';

async function dropIndex() {
  await mongoose.connect(MONGODB_URI);
  console.log('Connected to MongoDB');

  try {
    const collection = mongoose.connection.collection('referralReward');
    await collection.dropIndex('invitee_1_referrer_1');
    console.log('Successfully dropped index invitee_1_referrer_1');
  } catch (err) {
    console.error('Failed to drop index (it might not exist):', err.message);
  }

  await mongoose.disconnect();
}

dropIndex();
