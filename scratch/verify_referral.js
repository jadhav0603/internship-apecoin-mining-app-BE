import mongoose from 'mongoose';
import dotenv from 'dotenv';
import User from '../src/models/User.js';
import Mining from '../src/models/Mining.js';
import ReferralReward from '../src/models/ReferralReward.js';
import GlobalSetting from '../src/models/GlobalSetting.js';
import { applyReferralReward } from '../src/controllers/referralController.js';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/apecoin';

async function verify() {
  await mongoose.connect(MONGODB_URI);
  console.log('Connected to MongoDB');

  const referrerEmail = 'referrer@test.com';
  const inviteeEmail = 'invitee@test.com';

  // Clean up
  await User.deleteMany({ email: { $in: [referrerEmail, inviteeEmail] } });
  await Mining.deleteMany({ email: inviteeEmail });
  await ReferralReward.deleteMany({ invitee: inviteeEmail });

  // 1. Create users
  const referrer = await User.create({
    uid: 'referrer_uid',
    email: referrerEmail,
    displayName: 'Referrer',
  });

  const invitee = await User.create({
    uid: 'invitee_uid',
    email: inviteeEmail,
    displayName: 'Invitee',
    referredBy: referrerEmail,
  });

  // 2. Set referral percentage
  await GlobalSetting.findOneAndUpdate(
    { title: 'ReferralRewardSettings' },
    { referralPercentage: 10, isActive: true },
    { upsert: true }
  );

  console.log('Setup complete');

  // 3. Simulate mining earnings (100 coins)
  const miningStartTime = new Date();
  await Mining.create({
    email: inviteeEmail,
    totalEarned: 100,
    miningStartTime,
    status: 'idle',
  });

  // 4. Apply referral reward
  console.log('Applying referral reward for 100 coins...');
  await applyReferralReward(inviteeEmail, 'mining_claim');

  // 5. Verify
  const rewardDoc = await ReferralReward.findOne({ invitee: inviteeEmail });
  console.log('ReferralReward Doc:', JSON.stringify(rewardDoc, null, 2));
  
  const updatedReferrer = await User.findOne({ email: referrerEmail });
  console.log('Referrer Earnings:', updatedReferrer?.referralEarnings);
  console.log('Referrer Count:', updatedReferrer?.referralCount);

  if (updatedReferrer?.referralEarnings === 10 && updatedReferrer?.referralCount === 1) {
    console.log('✅ First reward successful');
  } else {
    console.error('❌ First reward failed');
  }

  // 6. Simulate more mining earnings (total 250 coins, increment of 150)
  await Mining.updateOne({ email: inviteeEmail }, { $set: { totalEarned: 250 } });

  // 7. Apply referral reward again
  console.log('Applying referral reward for additional 150 coins...');
  await applyReferralReward(inviteeEmail, 'mining_claim');

  // 8. Verify delta
  const rewardDoc2 = await ReferralReward.findOne({ invitee: inviteeEmail });
  console.log('Updated ReferralReward Doc:', JSON.stringify(rewardDoc2, null, 2));

  const updatedReferrer2 = await User.findOne({ email: referrerEmail });
  console.log('Referrer Earnings (Total):', updatedReferrer2?.referralEarnings);

  if (updatedReferrer2?.referralEarnings === 25) { // 10 + (150 * 0.1) = 25
    console.log('✅ Delta reward successful');
  } else {
    console.error('❌ Delta reward failed');
  }

  // Clean up
  await User.deleteMany({ email: { $in: [referrerEmail, inviteeEmail] } });
  await Mining.deleteMany({ email: inviteeEmail });
  await ReferralReward.deleteMany({ invitee: inviteeEmail });

  await mongoose.disconnect();
}

verify().catch(err => {
  console.error(err);
  process.exit(1);
});
