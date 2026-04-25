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
  console.log('[userSync] sync requested for:', {
    uid: identity.uid,
    email: normalizedEmail,
  });

  let user = await User.findOne({
    $or: [{ uid: identity.uid }, { email: normalizedEmail }],
  });

  console.log(
    '[userSync] existing user found:',
    Boolean(user),
    user ? { id: user._id, uid: user.uid, email: user.email } : null
  );

  if (!user) {
    user = new User({
      uid: identity.uid,
      email: normalizedEmail,
      displayName: identity.displayName ?? undefined,
      photoURL: identity.photoURL ?? undefined,
      lastLogin: new Date(),
    });
    console.log('[userSync] creating new user document');
  } else {
    applyFirebaseIdentity(user, identity);
    console.log('[userSync] updating existing user document');
  }

  const savedUser = await user.save();
  console.log('[userSync] user saved successfully:', {
    id: savedUser._id,
    uid: savedUser.uid,
    email: savedUser.email,
  });
  return savedUser;
};
