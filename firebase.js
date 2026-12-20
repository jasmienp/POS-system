import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyCcvoHGoE6236JqAEAgROF7Hywc2PqBHoo",
  authDomain: "pos-system-a68c4.firebaseapp.com",
  projectId: "pos-system-a68c4",
  storageBucket: "pos-system-a68c4.firebasestorage.app",
  messagingSenderId: "543823128438",
  appId: "1:543823128438:web:e21930421f293bd8ea3c57",
  measurementId: "G-GB8ZT7R685"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();