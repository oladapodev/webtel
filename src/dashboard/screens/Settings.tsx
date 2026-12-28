import { useQuery } from '@tanstack/react-query';
import { LogOut, Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAuth } from '../auth.tsx';
import { fetchConfig, queryKeys } from '../cache.ts';
import { ErrorAlert } from '../components/ErrorAlert.tsx';
import { errorMessage } from '../lib/format.ts';
import { playMessageSound, setSoundEnabled, soundEnabled } from '../sound.ts';
import { useTheme } from '../theme.tsx';

function UsageBar({ used, limit }: { used: number; limit: number }) {
  const percent = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  return <Progress value={percent} aria-label="Visitor activity today" className="mt-2 h-2" />;
}

export function SettingsScreen() {
  const configQuery = useQuery({
    queryKey: queryKeys.config,
    queryFn: fetchConfig,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const { preference, setPreference } = useTheme();
  const { signOut } = useAuth();
  const [sound, setSound] = useState(soundEnabled);
  const config = configQuery.data;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-8 md:py-8">
      <h1 className="text-xl font-semibold tracking-tight text-foreground">Settings</h1>

      <div className="mt-6 space-y-4">
        {configQuery.isPending && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 px-4 py-12 text-sm text-muted-foreground"
          >
            <Spinner aria-hidden="true" />
            Loading settings…
          </div>
        )}

        {configQuery.isError && (
          <ErrorAlert
            message={errorMessage(configQuery.error)}
            onRetry={() => void configQuery.refetch()}
          />
        )}

        {config && (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Telegram</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Status</dt>
                    <dd className="mt-1 flex items-center gap-2 text-sm font-medium text-foreground">
                      <span
                        aria-hidden="true"
                        className={`size-2 rounded-full ${
                          config.telegram.configured ? 'bg-success' : 'bg-muted-foreground'
                        }`}
                      />
                      {config.telegram.configured ? 'Connected' : 'Not configured'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Mode</dt>
                    <dd className="mt-1 text-sm font-medium text-foreground">
                      {config.telegram.mode === 'notify' ? 'Notify only' : 'Chat'}
                    </dd>
                  </div>
                </dl>
                <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                  {config.telegram.mode === 'notify'
                    ? 'Every visitor message is sent to Telegram with an Open chat button. Reply from this inbox.'
                    : 'Telegram messages can be answered from Telegram or from this inbox.'}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Usage and retention</CardTitle>
              </CardHeader>
              <CardContent>
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">
                      Visitor activity today
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {config.usage.visitorEventsToday.toLocaleString()} of{' '}
                      {config.usage.dailyVisitorLimit.toLocaleString()}
                    </span>
                  </div>
                  <UsageBar
                    used={config.usage.visitorEventsToday}
                    limit={config.usage.dailyVisitorLimit}
                  />
                  {config.usage.dailyVisitorLimit > 0 &&
                    config.usage.visitorEventsToday >= config.usage.dailyVisitorLimit && (
                      <p className="mt-2 text-xs text-destructive">
                        Today&apos;s visitor limit is reached. New visitor messages are paused until
                        tomorrow.
                      </p>
                    )}
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                  <span className="text-sm font-medium text-foreground">Retention</span>
                  <span className="text-xs text-muted-foreground">
                    {config.usage.retentionDays > 0
                      ? `Resolved chats are deleted after ${config.usage.retentionDays} days without activity`
                      : 'Chats are kept until you change this'}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Appearance</CardTitle>
                <CardDescription className="text-xs">
                  Choose how the inbox looks on this device.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  value={preference}
                  onValueChange={(value) => {
                    if (value === 'system' || value === 'light' || value === 'dark') {
                      setPreference(value);
                    }
                  }}
                  aria-label="Inbox theme"
                  className="w-full"
                >
                  <ToggleGroupItem value="system" className="flex-1 gap-1.5 text-xs">
                    <Monitor className="size-3.5" aria-hidden="true" />
                    System
                  </ToggleGroupItem>
                  <ToggleGroupItem value="light" className="flex-1 gap-1.5 text-xs">
                    <Sun className="size-3.5" aria-hidden="true" />
                    Light
                  </ToggleGroupItem>
                  <ToggleGroupItem value="dark" className="flex-1 gap-1.5 text-xs">
                    <Moon className="size-3.5" aria-hidden="true" />
                    Dark
                  </ToggleGroupItem>
                </ToggleGroup>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Sound</CardTitle>
                <CardDescription className="text-xs">
                  Your browser allows sound after you click anywhere in the inbox.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between gap-4">
                <Label htmlFor="message-sound">Play a sound for new visitor messages</Label>
                <Switch
                  id="message-sound"
                  checked={sound}
                  onCheckedChange={(enabled) => {
                    setSoundEnabled(enabled);
                    setSound(enabled);
                    playMessageSound();
                  }}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Account</CardTitle>
                <CardDescription className="text-xs">Sign out of this device.</CardDescription>
              </CardHeader>
              <CardContent>
                <Button type="button" variant="outline" onClick={signOut}>
                  <LogOut aria-hidden="true" />
                  Sign out
                </Button>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
