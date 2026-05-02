import User, { type IUser } from '../models/User.js';

type FirebaseUserIdentity = {
  uid: string;
  email: string;
  displayName?: string | null | undefined;
  photoURL?: string | null | undefined;
};

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const applyFirebaseIdentity = (
  user: IUser,
  { uid, email, displayName, photoURL }: FirebaseUserIdentity
) => {
  user.uid = uid;
  user.email = normalizeEmail(email);
  user.lastLogin = new Date();

  if (displayName) {
    user.displayName = displayName;
  }

  if (photoURL) {
    user.photoURL = photoURL;
  }

  return user;
};

export const syncFirebaseUser = async (
  identity: FirebaseUserIdentity
): Promise<IUser> => {
  const normalizedEmail = normalizeEmail(identity.email);

  let user = await User.findOne({
    $or: [{ uid: identity.uid }, { email: normalizedEmail }],
  });

  if (!user) {
    user = new User({
      uid: identity.uid,
      email: normalizedEmail,
      displayName: identity.displayName ?? undefined,
      photoURL: identity.photoURL ?? undefined,
      status: 'active',
      acceptedTerms: false,
      termsAccepted: false,
      termsAcceptedAt: null,
      termsVersion: null,
      lastLogin: new Date(),
    });
  } else {
    applyFirebaseIdentity(user, identity);

    if (!user.status) {
      user.status = 'active';
    }
  }

  return user.save();
};
