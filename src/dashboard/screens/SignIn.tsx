import { Eye, EyeOff } from 'lucide-react';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth } from '../auth.tsx';
import { errorMessage } from '../lib/format.ts';
import { ThemeToggleButton } from '../theme.tsx';

export function SignInScreen() {
  const { signIn, notice } = useAuth();
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [visible, setVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(notice);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !password) return;
    setError(null);
    setSubmitting(true);
    try {
      await signIn(password, remember);
      setPassword('');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleLabel = visible ? 'Hide password' : 'Show password';

  return (
    <main className="relative flex min-h-dvh items-center justify-center bg-background px-4 py-10">
      <div className="absolute right-4 top-4">
        <ThemeToggleButton />
      </div>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground">
              W
            </span>
            <span className="text-sm font-semibold text-foreground">Webtel</span>
          </div>
          <CardTitle className="mt-4 text-lg tracking-tight">Sign in to your inbox</CardTitle>
          <CardDescription>Enter your admin password to manage conversations.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="admin-password">Admin password</FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id="admin-password"
                  type={visible ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'signin-error' : undefined}
                />
                <InputGroupAddon align="inline-end">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <InputGroupButton
                        type="button"
                        size="icon-xs"
                        aria-label={toggleLabel}
                        onClick={() => setVisible((value) => !value)}
                      >
                        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                      </InputGroupButton>
                    </TooltipTrigger>
                    <TooltipContent>{toggleLabel}</TooltipContent>
                  </Tooltip>
                </InputGroupAddon>
              </InputGroup>
              {error && <FieldError id="signin-error">{error}</FieldError>}
            </Field>
            <Field orientation="horizontal" className="items-center">
              <FieldLabel htmlFor="remember-device" className="flex-1">
                Keep me signed in on this device
              </FieldLabel>
              <Switch id="remember-device" checked={remember} onCheckedChange={setRemember} />
            </Field>
            <Button type="submit" disabled={!password || submitting} className="w-full">
              {submitting && <Spinner className="size-4" aria-hidden="true" />}
              {submitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}

export function CheckingScreen() {
  return (
    <main className="relative flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="absolute right-4 top-4">
        <ThemeToggleButton />
      </div>
      <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" />
        Checking your session…
      </div>
    </main>
  );
}
