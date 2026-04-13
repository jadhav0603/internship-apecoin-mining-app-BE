import dotenv from 'dotenv';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';

dotenv.config();

const run = async () => {
  try {
    await connectDB();

    const demoUser = {
      uid: 'demo-user-001',
      email: 'demo@apecoin.app',
      displayName: 'Demo Ape User',
      photoURL: 'https://i.pravatar.cc/200?img=68',
      lastLogin: new Date(),
    };

    const user = await User.findOneAndUpdate(
      { uid: demoUser.uid },
      { $set: demoUser, $setOnInsert: { createdAt: new Date() } },
      { upsert: true, returnDocument: 'after' }
    );

    console.log(
      `Demo user ready in MongoDB -> uid: ${user.uid}, email: ${user.email}, db: ${mongoose.connection.name}`
    );
  } catch (error) {
    console.error('Failed to seed demo user:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
