import mongoose, { Schema, Document } from 'mongoose';

export interface IUser extends Document {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;

  // ✅ keep both
  usdBalance: number;
  plan: string;

  lastLogin: Date;
  createdAt: Date;
}

const UserSchema: Schema = new Schema({
  uid: { type: String, required: true, unique: true, trim: true },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  displayName: { type: String },
  photoURL: { type: String },

  // ✅ keep both fields
  plan: { type: String, default: 'Free' },
  usdBalance: { type: Number, default: 0 },

  lastLogin: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.model<IUser>('User', UserSchema);