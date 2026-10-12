import { signInAnonymously, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, firebaseConfigured } from './firebase';

let anonymousSignIn:Promise<User>|undefined;

export async function ensureCustomerSession(): Promise<User | undefined> {
  if (!firebaseConfigured || !auth) return undefined;
  if (auth.currentUser) return auth.currentUser;
  if(!anonymousSignIn){
    anonymousSignIn=signInAnonymously(auth).then(credential=>credential.user).finally(()=>{anonymousSignIn=undefined});
  }
  return anonymousSignIn;
}

export async function signInSalonOwner(email: string, password: string): Promise<User> {
  if (!auth || !db) throw new Error('Firebase is not configured.');
  const credential = await signInWithEmailAndPassword(auth, email, password);
  const ownerDoc = await getDoc(doc(db, 'admins', credential.user.uid));
  if (!ownerDoc.exists() || ownerDoc.data().active !== true) {
    await signOut(auth);
    throw new Error('This account is not registered as a salon owner.');
  }
  return credential.user;
}

export async function isSalonOwner(user: User): Promise<boolean> {
  if (!db || user.isAnonymous) return false;
  try {
    const ownerDoc = await getDoc(doc(db, 'admins', user.uid));
    return ownerDoc.exists() && ownerDoc.data().active === true;
  } catch (error) {
    const code=typeof error==='object'&&error!==null&&'code' in error?String((error as {code:unknown}).code):'unknown';
    console.error('[Firebase startup] Active-admin check failed',{request:'admins/{uid} get',code});
    throw new Error(`Firebase startup Firestore read failed: admins/{uid} active-admin check (${code}).`);
  }
}

export async function signOutSalonOwner(): Promise<void> {
  if (auth) await signOut(auth);
}
