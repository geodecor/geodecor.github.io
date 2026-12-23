import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Layers, LogIn, Mail } from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';

type AuthMode = 'login' | 'reset' | 'register';

function mapFirebaseAuthError(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'ელ-ფოსტა ან პაროლი არასწორია. შეამოწმეთ მონაცემები ან გამოიყენეთ „პაროლის გახსენება“.';
    case 'auth/invalid-email':
      return 'ელ-ფოსტის ფორმატი არასწორია.';
    case 'auth/weak-password':
      return 'პაროლი უნდა შედგებოდეს მინიმუმ 6 სიმბოლოსგან.';
    case 'auth/email-already-in-use':
      return 'ეს ელ-ფოსტა უკვე დარეგისტრირებულია. შედით არსებული პაროლით ან აღადგინეთ იგი.';
    case 'auth/too-many-requests':
      return 'ზედმეტად ბევრი მცდელობაა. გთხოვთ სცადოთ რამდენიმე წუთში.';
    case 'auth/operation-not-allowed':
      return 'ელ-ფოსტით/პაროლით შესვლა ჯერ არ არის ჩართული Firebase Console-ში. დროებით გამოიყენეთ „Google-ით შესვლა“ ან ჩართეთ Email/Password პროვაიდერი.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return '';
    case 'auth/popup-blocked':
      return 'ბრაუზერმა დაბლოკა შესვლის ფანჯარა (Pop-up). დაუშვით pop-up ფანჯრები ამ საიტისთვის ან გამოიყენეთ ელ-ფოსტით შესვლა.';
    case 'auth/unauthorized-domain':
      return `დომენი (${typeof window !== 'undefined' ? window.location.hostname : ''}) არ არის დამატებული Firebase Authentication → Settings → Authorized domains სიაში.`;
    case 'auth/network-request-failed':
      return 'ინტერნეტთან კავშირის შეცდომა. შეამოწმეთ ქსელი და სცადეთ თავიდან.';
    default:
      return 'ავტორიზაცია ვერ შესრულდა. გთხოვთ სცადოთ თავიდან.';
  }
}

export const AuthScreen: React.FC = () => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg('');
    setSuccessMsg('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return;

    setBusy(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, cleanEmail);
        setSuccessMsg(
          'პაროლის აღდგენის ბმული გამოგზავნილია თქვენს ელ-ფოსტაზე. შეამოწმეთ Inbox და Spam საქაღალდე.'
        );
      } else if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await sendEmailVerification(cred.user);
        setSuccessMsg(
          'ანგარიში შეიქმნა. დამადასტურებელი წერილი გაიგზავნა თქვენს ელ-ფოსტაზე.'
        );
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const friendly = mapFirebaseAuthError(code);
      if (friendly) setErrorMsg(friendly);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (busy) return;
    setErrorMsg('');
    setSuccessMsg('');
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const friendly = mapFirebaseAuthError(code);
      if (friendly) setErrorMsg(friendly);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-[400px] border border-border shadow-sm">
        <CardHeader className="space-y-3 pb-3">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-lg brand-logo-box flex items-center justify-center shrink-0">
              <Layers className="size-4" />
            </div>
            <div>
              <CardTitle className="text-base font-bold tracking-tight text-foreground">
                GEODECOR CNC
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                {mode === 'login' && 'შედით თქვენს სამუშაო ანგარიშში'}
                {mode === 'reset' && 'პაროლის აღდგენა ელ-ფოსტით'}
                {mode === 'register' && 'პაროლის დაყენება მოწვეული ელ-ფოსტისთვის'}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border px-3 py-2.5 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger)',
              }}
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="rounded-lg border px-3 py-2.5 text-xs leading-relaxed flex items-start gap-2"
              style={{
                backgroundColor: 'var(--status-success-bg)',
                borderColor: 'var(--status-success-border)',
                color: 'var(--status-success)',
              }}
            >
              <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="auth-email" className="text-xs font-medium text-foreground">
                ელ-ფოსტა
              </Label>
              <Input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.ge"
                className="h-9 text-sm"
              />
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="auth-password" className="text-xs font-medium text-foreground">
                    პაროლი
                  </Label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      პაროლის გახსენება
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="შეიყვანეთ პაროლი"
                    className="h-9 text-sm pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'პაროლის დამალვა' : 'პაროლის ჩვენება'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 size-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>
            )}

            <Button type="submit" disabled={busy} className="w-full h-9 text-sm font-medium gap-2">
              {mode === 'reset' ? <Mail className="size-4" /> : <LogIn className="size-4" />}
              <span>
                {busy
                  ? 'გთხოვთ დაელოდოთ...'
                  : mode === 'reset'
                    ? 'აღდგენის ბმულის გაგზავნა'
                    : mode === 'register'
                      ? 'პაროლის დაყენება'
                      : 'სისტემაში შესვლა'}
              </span>
            </Button>
          </form>

          {mode === 'login' ? (
            <>
              <div className="relative flex items-center py-0.5">
                <Separator className="flex-1" />
                <span className="px-2.5 text-xs text-muted-foreground">ან</span>
                <Separator className="flex-1" />
              </div>

              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                className="w-full h-9 text-sm font-medium gap-2"
              >
                <svg className="size-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>Google ანგარიშით შესვლა</span>
              </Button>

              <div className="text-center pt-0.5">
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
                >
                  პირველად შედიხართ ელ-ფოსტით? პაროლის დაყენება
                </button>
              </div>
            </>
          ) : (
            <Button
              type="button"
              variant="ghost"
              onClick={() => switchMode('login')}
              className="w-full h-9 text-xs font-medium gap-1.5"
            >
              <ArrowLeft className="size-3.5" />
              <span>შესვლის გვერდზე დაბრუნება</span>
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
