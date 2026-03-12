import React, { useState } from 'react';
import { signInWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { auth, db } from '../firebase';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { Sparkles, LogIn, AlertCircle } from 'lucide-react';

export default function Login() {
  const [errorMsg, setErrorMsg] = useState<string>('');

  const handleLogin = async () => {
    try {
      setErrorMsg('');
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      const user = result.user;

      // Check if user exists in Firestore
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);

      if (!userSnap.exists()) {
        await setDoc(userRef, {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName || 'User',
          createdAt: serverTimestamp(),
        });
      }
    } catch (error: any) {
      console.error('Error logging in:', error);
      setErrorMsg(error.message || 'Failed to log in. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center p-4 text-white font-sans">
      <div className="w-full max-w-md bg-neutral-900 border border-white/10 rounded-3xl p-8 space-y-8 text-center shadow-2xl">
        <div className="w-20 h-20 bg-emerald-500/10 rounded-3xl flex items-center justify-center mx-auto">
          <Sparkles className="w-10 h-10 text-emerald-500" />
        </div>
        
        <div className="space-y-2">
          <h1 className="text-3xl font-display font-bold">Welcome to Seedream</h1>
          <p className="text-neutral-400 text-sm">Sign in to start creating and chatting with Gemini 3.1 Pro.</p>
        </div>

        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-4 rounded-xl text-sm flex items-start gap-3 text-left">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <p className="break-words">{errorMsg}</p>
          </div>
        )}

        <button
          onClick={handleLogin}
          className="w-full py-4 px-6 bg-white text-black rounded-xl font-bold hover:bg-neutral-200 transition-colors flex items-center justify-center gap-3"
        >
          <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="Google" className="w-5 h-5" />
          Continue with Google
        </button>
      </div>
    </div>
  );
}
