import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore } from 'firebase/firestore';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
const required = Object.values(config);
export const firebaseConfigured = required.every((value) => typeof value === 'string' && value.trim().length > 0);
export const firebaseConfigIncomplete = required.some((value) => Boolean(value?.trim())) && !firebaseConfigured;

const app = firebaseConfigured ? (getApps().length ? getApp() : initializeApp(config)) : undefined;
export const auth = app ? getAuth(app) : undefined;
export const db = app ? initializeFirestore(app, { ignoreUndefinedProperties: true }) : undefined;
